(function () {
  function randomId(len) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < len; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function randomRoomCode() {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  function getOrCreateClientId() {
    const key = ConfigGuard.getStorageKey("client_id");
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = "c_" + randomId(8);
      sessionStorage.setItem(key, id);
    }
    return id;
  }

  async function detectConnectionType(pc) {
    try {
      const stats = await pc.getStats();
      let selectedPair = null;
      stats.forEach((report) => {
        if (report.type === "transport" && report.selectedCandidatePairId) {
          selectedPair = stats.get(report.selectedCandidatePairId);
        }
      });
      if (!selectedPair) {
        stats.forEach((report) => {
          if (report.type === "candidate-pair" && report.state === "succeeded" && report.nominated) {
            selectedPair = report;
          }
        });
      }
      if (!selectedPair) return "unknown";
      const local = stats.get(selectedPair.localCandidateId);
      const remote = stats.get(selectedPair.remoteCandidateId);
      const localType = local ? local.candidateType : "?";
      const remoteType = remote ? remote.candidateType : "?";
      if (localType === "host" && remoteType === "host") return "LAN 直連 (host)";
      if (localType === "relay" || remoteType === "relay") return "中轉 (relay)";
      return `${localType} / ${remoteType}`;
    } catch (_) {
      return "unknown";
    }
  }

  function createHostSession(db, roomId, callbacks) {
    const roomsPath = ConfigGuard.getConfig("DB_PATHS.ROOMS");
    const iceServers = ConfigGuard.getConfig("WEBRTC.ICE_SERVERS");
    const roomRef = db.ref(`${roomsPath}/${roomId}`);
    const slots = {
      1: createEmptySlot(1),
      2: createEmptySlot(2)
    };
    const joinListeners = [];

    function createEmptySlot(p) {
      return {
        player: p,
        clientId: null,
        pc: null,
        dc: null,
        signalRef: null,
        connected: false,
        lastSeen: 0,
        pingPending: new Map(),
        rttSamples: [],
        oneWayMs: null,
        connType: "-"
      };
    }

    function teardownSlot(slot, notifyDisconnect) {
      if (slot.signalRef) {
        slot.signalRef.off();
        slot.signalRef = null;
      }
      if (slot.dc) {
        slot.dc.onopen = null;
        slot.dc.onclose = null;
        slot.dc.onmessage = null;
        try { slot.dc.close(); } catch (_) {}
        slot.dc = null;
      }
      if (slot.pc) {
        slot.pc.onicecandidate = null;
        slot.pc.oniceconnectionstatechange = null;
        try { slot.pc.close(); } catch (_) {}
        slot.pc = null;
      }
      const wasConnected = slot.connected;
      slot.connected = false;
      slot.clientId = null;
      slot.pingPending.clear();
      slot.rttSamples = [];
      if (notifyDisconnect && wasConnected && callbacks.onStatus) {
        callbacks.onStatus(slot.player, "disconnected", "已斷線（可重整手機重連）");
      }
    }

    async function handleJoin(player, joinData) {
      if (!joinData || !joinData.clientId) return;
      const slot = slots[player];
      const incomingId = joinData.clientId;
      const now = Date.now();

      // Prevent 3rd phone from kicking an active player
      const isActiveOther =
        slot.connected &&
        slot.clientId &&
        slot.clientId !== incomingId &&
        now - slot.lastSeen < 3500;

      if (isActiveOther) {
        await roomRef.child(`slots/p${player}/reject/${incomingId}`).set({
          reason: "occupied",
          ts: now
        });
        return;
      }

      teardownSlot(slot, false);
      slot.clientId = incomingId;
      slot.lastSeen = now;
      if (callbacks.onStatus) {
        callbacks.onStatus(player, "connecting", "握手中...");
      }

      const signalRef = roomRef.child(`slots/p${player}/signal/${incomingId}`);
      slot.signalRef = signalRef;
      await signalRef.remove();

      const pc = new RTCPeerConnection({ iceServers });
      slot.pc = pc;

      const dc = pc.createDataChannel("input", {
        ordered: false,
        maxRetransmits: 0
      });
      slot.dc = dc;

      dc.onopen = () => {
        slot.connected = true;
        slot.lastSeen = Date.now();
        if (callbacks.onStatus) {
          callbacks.onStatus(player, "connected", "已連線");
        }
        runLatencyProbe(player);
      };

      dc.onclose = () => {
        if (slot.dc === dc) {
          teardownSlot(slot, true);
        }
      };

      dc.onmessage = (ev) => {
        slot.lastSeen = Date.now();
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }

        if (msg.t === "key") {
          if (callbacks.onKey) callbacks.onKey(player, msg.k, msg.s);
        } else if (msg.t === "hb") {
          // Heartbeat updates lastSeen
        } else if (msg.t === "pong") {
          const sentAt = slot.pingPending.get(msg.id);
          if (sentAt !== undefined) {
            slot.pingPending.delete(msg.id);
            const rtt = performance.now() - sentAt;
            slot.rttSamples.push(rtt);
            if (slot.rttSamples.length >= 5) {
              const avgRtt =
                slot.rttSamples.reduce((a, b) => a + b, 0) / slot.rttSamples.length;
              slot.oneWayMs = Math.max(1, Math.round(avgRtt / 2));
              detectConnectionType(pc).then((connType) => {
                slot.connType = connType;
                if (callbacks.onLatency) {
                  callbacks.onLatency(player, slot.oneWayMs, Math.round(avgRtt), connType);
                }
                if (dc.readyState === "open") {
                  dc.send(JSON.stringify({ t: "lat", oneWay: slot.oneWayMs, connType }));
                }
              });
            }
          }
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          signalRef.child("hostCandidates").push(ev.candidate.toJSON());
        }
      };

      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        if (st === "failed" || st === "closed" || st === "disconnected") {
          if (slot.pc === pc) {
            teardownSlot(slot, true);
          }
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await signalRef.child("offer").set({
        type: offer.type,
        sdp: offer.sdp
      });

      signalRef.child("answer").on("value", async (snap) => {
        const ans = snap.val();
        if (!ans || !slot.pc || slot.pc.currentRemoteDescription) return;
        try {
          await slot.pc.setRemoteDescription(new RTCSessionDescription(ans));
        } catch (err) {
          console.error("Host setRemoteDescription error:", err);
        }
      });

      signalRef.child("clientCandidates").on("child_added", async (snap) => {
        const cand = snap.val();
        if (!cand || !slot.pc) return;
        try {
          await slot.pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch (_) {}
      });
    }

    function runLatencyProbe(player) {
      const slot = slots[player];
      if (!slot.dc || slot.dc.readyState !== "open") return;
      slot.rttSamples = [];
      slot.pingPending.clear();
      for (let i = 0; i < 5; i++) {
        setTimeout(() => {
          if (!slot.dc || slot.dc.readyState !== "open") return;
          const id = `${Date.now()}_${i}`;
          slot.pingPending.set(id, performance.now());
          slot.dc.send(JSON.stringify({ t: "ping", id }));
        }, i * 80);
      }
    }

    // Heartbeat watchdog
    const watchdogTimer = setInterval(() => {
      const now = Date.now();
      [1, 2].forEach((p) => {
        const slot = slots[p];
        if (slot.connected && now - slot.lastSeen > 3500) {
          teardownSlot(slot, true);
        }
      });
    }, 1000);

    // Initialize room node in Firebase
    roomRef.set({
      createdAt: Date.now()
    });
    roomRef.onDisconnect().remove();

    [1, 2].forEach((p) => {
      const joinRef = roomRef.child(`slots/p${p}/join`);
      const handler = (snap) => handleJoin(p, snap.val());
      joinRef.on("value", handler);
      joinListeners.push({ ref: joinRef, handler });
    });

    return {
      roomId,
      probeLatency: runLatencyProbe,
      destroy() {
        clearInterval(watchdogTimer);
        joinListeners.forEach(({ ref, handler }) => ref.off("value", handler));
        teardownSlot(slots[1], false);
        teardownSlot(slots[2], false);
        roomRef.remove();
      }
    };
  }

  function joinAsController(db, roomId, player, callbacks) {
    const roomsPath = ConfigGuard.getConfig("DB_PATHS.ROOMS");
    const iceServers = ConfigGuard.getConfig("WEBRTC.ICE_SERVERS");
    const clientId = getOrCreateClientId();
    const roomRef = db.ref(`${roomsPath}/${roomId}`);
    const slotBase = roomRef.child(`slots/p${player}`);
    const signalRef = slotBase.child(`signal/${clientId}`);
    const rejectRef = slotBase.child(`reject/${clientId}`);

    let pc = null;
    let dc = null;
    let hbTimer = null;
    let destroyed = false;

    function cleanup() {
      if (hbTimer) {
        clearInterval(hbTimer);
        hbTimer = null;
      }
      signalRef.off();
      rejectRef.off();
      if (dc) {
        dc.onopen = null;
        dc.onclose = null;
        dc.onmessage = null;
        try { dc.close(); } catch (_) {}
        dc = null;
      }
      if (pc) {
        pc.onicecandidate = null;
        pc.ondatachannel = null;
        pc.oniceconnectionstatechange = null;
        try { pc.close(); } catch (_) {}
        pc = null;
      }
    }

    async function connect() {
      cleanup();
      if (destroyed) return;
      if (callbacks.onStatus) callbacks.onStatus("connecting", "配對連線中...");

      const roomSnap = await roomRef.child("createdAt").once("value");
      if (!roomSnap.exists()) {
        if (callbacks.onStatus) callbacks.onStatus("error", "找不到房間，請重新掃描電腦 QR Code");
        return;
      }

      await rejectRef.remove();

      rejectRef.on("value", (snap) => {
        if (snap.val() && snap.val().reason === "occupied") {
          cleanup();
          if (callbacks.onStatus) {
            callbacks.onStatus("occupied", `${player}P 位置已被其他手機佔用`);
          }
        }
      });

      signalRef.child("offer").on("value", async (snap) => {
        const offer = snap.val();
        if (!offer || pc) return;

        pc = new RTCPeerConnection({ iceServers });

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            signalRef.child("clientCandidates").push(ev.candidate.toJSON());
          }
        };

        pc.oniceconnectionstatechange = () => {
          const st = pc ? pc.iceConnectionState : "closed";
          if (st === "failed" || st === "closed" || st === "disconnected") {
            if (callbacks.onStatus) callbacks.onStatus("disconnected", "已斷線，請按重新連線");
          }
        };

        pc.ondatachannel = (ev) => {
          dc = ev.channel;
          dc.onopen = () => {
            if (callbacks.onStatus) callbacks.onStatus("connected", "已連線");
            hbTimer = setInterval(() => {
              if (dc && dc.readyState === "open") {
                dc.send(JSON.stringify({ t: "hb", ts: Date.now() }));
              }
            }, 1000);
          };
          dc.onclose = () => {
            if (callbacks.onStatus) callbacks.onStatus("disconnected", "已斷線，請按重新連線");
          };
          dc.onmessage = (msgEv) => {
            let msg;
            try { msg = JSON.parse(msgEv.data); } catch (_) { return; }
            if (msg.t === "ping") {
              if (dc && dc.readyState === "open") {
                dc.send(JSON.stringify({ t: "pong", id: msg.id }));
              }
            } else if (msg.t === "lat") {
              if (callbacks.onLatency) callbacks.onLatency(msg.oneWay, msg.connType);
            }
          };
        };

        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await signalRef.child("answer").set({
          type: answer.type,
          sdp: answer.sdp
        });

        signalRef.child("hostCandidates").on("child_added", async (cSnap) => {
          const cand = cSnap.val();
          if (!cand || !pc) return;
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch (_) {}
        });
      });

      await slotBase.child("join").set({
        clientId,
        ts: Date.now()
      });
    }

    connect();

    return {
      sendKey(lane, state) {
        if (dc && dc.readyState === "open") {
          dc.send(JSON.stringify({ t: "key", k: lane, s: state }));
          return true;
        }
        return false;
      },
      reconnect() {
        connect();
      },
      destroy() {
        destroyed = true;
        cleanup();
      }
    };
  }

  window.PianoNetwork = {
    randomRoomCode,
    createHostSession,
    joinAsController
  };
})();
