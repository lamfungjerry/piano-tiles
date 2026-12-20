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
        connType: "-",
        remoteDescSet: false,
        pendingCandidates: [],
        sentCands: 0,
        recvCands: 0
      };
    }

    function emitDebug(slot) {
      if (!callbacks.onDebug) return;
      const ice = slot.pc ? slot.pc.iceConnectionState : "idle";
      const sig = slot.pc ? slot.pc.signalingState : "idle";
      callbacks.onDebug(
        slot.player,
        `ICE: ${ice} | SIG: ${sig} | 候選送/收: ${slot.sentCands}/${slot.recvCands}`
      );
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
        slot.pc.onsignalingstatechange = null;
        try { slot.pc.close(); } catch (_) {}
        slot.pc = null;
      }
      const wasConnected = slot.connected;
      slot.connected = false;
      slot.clientId = null;
      slot.remoteDescSet = false;
      slot.pendingCandidates = [];
      slot.sentCands = 0;
      slot.recvCands = 0;
      slot.pingPending.clear();
      slot.rttSamples = [];
      emitDebug(slot);
      if (notifyDisconnect && wasConnected && callbacks.onStatus) {
        callbacks.onStatus(slot.player, "disconnected", "已斷線（可重整手機重連）");
      }
    }

    async function handleJoin(player, joinData) {
      if (!joinData || !joinData.clientId) return;
      const slot = slots[player];
      const incomingId = joinData.clientId;
      const now = Date.now();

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
      emitDebug(slot);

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
        emitDebug(slot);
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
          slot.sentCands += 1;
          emitDebug(slot);
          signalRef.child("hostCandidates").push(ev.candidate.toJSON());
        }
      };

      pc.onsignalingstatechange = () => emitDebug(slot);

      pc.oniceconnectionstatechange = () => {
        emitDebug(slot);
        const st = pc.iceConnectionState;
        if (st === "failed" || st === "closed") {
          if (slot.pc === pc) {
            teardownSlot(slot, true);
          }
        }
      };

      // Queue ICE candidates until remote description is applied
      signalRef.child("clientCandidates").on("child_added", async (snap) => {
        const cand = snap.val();
        if (!cand || slot.pc !== pc) return;
        slot.recvCands += 1;
        emitDebug(slot);
        if (!slot.remoteDescSet) {
          slot.pendingCandidates.push(cand);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch (err) {
          console.warn("Host addIceCandidate warn:", err);
        }
      });

      signalRef.child("answer").on("value", async (snap) => {
        const ans = snap.val();
        if (!ans || slot.pc !== pc || slot.remoteDescSet) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ans));
          slot.remoteDescSet = true;
          emitDebug(slot);
          while (slot.pendingCandidates.length > 0) {
            const c = slot.pendingCandidates.shift();
            try {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            } catch (err) {
              console.warn("Host flush candidate warn:", err);
            }
          }
        } catch (err) {
          console.error("Host setRemoteDescription error:", err);
          if (callbacks.onStatus) {
            callbacks.onStatus(player, "disconnected", `握手錯誤：${err.message}`);
          }
        }
      });

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        emitDebug(slot);
        await signalRef.child("offer").set({
          type: offer.type,
          sdp: offer.sdp
        });
      } catch (err) {
        if (callbacks.onStatus) {
          callbacks.onStatus(player, "disconnected", `建立 Offer 失敗：${err.message}`);
        }
      }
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

    const watchdogTimer = setInterval(() => {
      const now = Date.now();
      [1, 2].forEach((p) => {
        const slot = slots[p];
        if (slot.connected && now - slot.lastSeen > 3500) {
          teardownSlot(slot, true);
        }
      });
    }, 1000);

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
    let remoteDescSet = false;
    let pendingCandidates = [];
    let sentCands = 0;
    let recvCands = 0;

    function emitDebug() {
      if (!callbacks.onDebug) return;
      const ice = pc ? pc.iceConnectionState : "idle";
      const sig = pc ? pc.signalingState : "idle";
      callbacks.onDebug(`ICE: ${ice} | SIG: ${sig} | 候選送/收: ${sentCands}/${recvCands}`);
    }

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
        pc.onsignalingstatechange = null;
        try { pc.close(); } catch (_) {}
        pc = null;
      }
      remoteDescSet = false;
      pendingCandidates = [];
      sentCands = 0;
      recvCands = 0;
      emitDebug();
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

      signalRef.child("hostCandidates").on("child_added", async (cSnap) => {
        const cand = cSnap.val();
        if (!cand) return;
        recvCands += 1;
        emitDebug();
        if (!pc || !remoteDescSet) {
          pendingCandidates.push(cand);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch (err) {
          console.warn("Controller addIceCandidate warn:", err);
        }
      });

      signalRef.child("offer").on("value", async (snap) => {
        const offer = snap.val();
        if (!offer || pc) return;

        pc = new RTCPeerConnection({ iceServers });
        emitDebug();

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sentCands += 1;
            emitDebug();
            signalRef.child("clientCandidates").push(ev.candidate.toJSON());
          }
        };

        pc.onsignalingstatechange = () => emitDebug();

        pc.oniceconnectionstatechange = () => {
          emitDebug();
          const st = pc ? pc.iceConnectionState : "closed";
          if (st === "failed" || st === "closed") {
            if (callbacks.onStatus) callbacks.onStatus("disconnected", "已斷線，請按重連");
          }
        };

        pc.ondatachannel = (ev) => {
          dc = ev.channel;
          dc.onopen = () => {
            if (callbacks.onStatus) callbacks.onStatus("connected", "已連線");
            emitDebug();
            hbTimer = setInterval(() => {
              if (dc && dc.readyState === "open") {
                dc.send(JSON.stringify({ t: "hb", ts: Date.now() }));
              }
            }, 1000);
          };
          dc.onclose = () => {
            if (callbacks.onStatus) callbacks.onStatus("disconnected", "已斷線，請按重連");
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

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          remoteDescSet = true;
          emitDebug();

          while (pendingCandidates.length > 0) {
            const c = pendingCandidates.shift();
            try {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            } catch (err) {
              console.warn("Controller flush candidate warn:", err);
            }
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          emitDebug();
          await signalRef.child("answer").set({
            type: answer.type,
            sdp: answer.sdp
          });
        } catch (err) {
          if (callbacks.onStatus) {
            callbacks.onStatus("error", `WebRTC 握手失敗：${err.message}`);
          }
        }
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
