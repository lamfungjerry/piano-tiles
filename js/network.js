(function () {
  const WEBRTC_FALLBACK_MS = 3500;
  const ALL_PLAYERS = [1, 2, 3, 4];

  function normalizeMode(mode) {
    return (mode === "1p" || mode === "2p" || mode === "3p" || mode === "4p") ? mode : "2p";
  }

  function getAllowedPlayers(mode) {
    const m = normalizeMode(mode);
    if (m === "1p") return [1];
    if (m === "3p") return [1, 2, 3];
    if (m === "4p") return [1, 2, 3, 4];
    return [1, 2];
  }

  function tsNow() {
    const d = new Date();
    const pad = (n, w) => String(n).padStart(w, "0");
    return `${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}:${pad(d.getSeconds(), 2)}.${pad(d.getMilliseconds(), 3)}`;
  }

  function extractCandSummary(candidateStr) {
    if (!candidateStr) return "end";
    const typ = (candidateStr.match(/typ\s+(\w+)/) || [])[1] || "unknown";
    const proto = (candidateStr.match(/candidate:\S+\s+\d+\s+(\w+)/) || [])[1] || "?";
    const isMdns = candidateStr.includes(".local") ? " mdns" : "";
    return `${proto}/${typ}${isMdns}`;
  }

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
      2: createEmptySlot(2),
      3: createEmptySlot(3),
      4: createEmptySlot(4)
    };
    const joinListeners = [];

    function log(player, msg) {
      const line = `[${tsNow()}][HOST-P${player}] ${msg}`;
      console.log(line);
      if (callbacks.onLog) callbacks.onLog(player, line);
    }

    function setSlotStateInDb(player, state) {
      roomRef.child(`slots/p${player}/state`).set(state);
    }

    function createEmptySlot(p) {
      return {
        player: p,
        clientId: null,
        pc: null,
        dc: null,
        signalRef: null,
        fbRef: null,
        transport: "none", // "webrtc" | "firebase" | "none"
        connected: false,
        lastSeen: 0,
        lastKeySeq: 0,
        lastCmdSeq: 0,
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
      if (slot.transport === "firebase") {
        callbacks.onDebug(slot.player, `通道: Firebase 備援 | 延遲: ${slot.oneWayMs || "--"} ms`);
        return;
      }
      const ice = slot.pc ? slot.pc.iceConnectionState : "idle";
      const sig = slot.pc ? slot.pc.signalingState : "idle";
      callbacks.onDebug(
        slot.player,
        `ICE: ${ice} | SIG: ${sig} | 候選送/收: ${slot.sentCands}/${slot.recvCands}`
      );
    }

    function closeWebRtcOnly(slot) {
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
        slot.pc.onicegatheringstatechange = null;
        try { slot.pc.close(); } catch (_) {}
        slot.pc = null;
      }
    }

    function switchSlotToFirebase(slot, player, reason) {
      closeWebRtcOnly(slot);
      const wasFirebase = slot.transport === "firebase";
      slot.transport = "firebase";
      slot.connected = true;
      slot.lastSeen = Date.now();
      slot.connType = "Firebase 即時備援";
      setSlotStateInDb(player, "occupied");
      if (!wasFirebase) {
        log(player, `FB_FALLBACK_ACTIVE (${reason})`);
        if (callbacks.onStatus) {
          callbacks.onStatus(player, "connected", "已連線（備援）");
        }
        emitDebug(slot);
        runLatencyProbe(player);
      }
    }

    function teardownSlot(slot, notifyStatus, statusText) {
      if (slot.signalRef) {
        slot.signalRef.off();
        slot.signalRef = null;
      }
      if (slot.fbRef) {
        slot.fbRef.off();
        slot.fbRef = null;
      }
      closeWebRtcOnly(slot);
      const wasConnected = slot.connected;
      slot.connected = false;
      slot.transport = "none";
      slot.clientId = null;
      slot.lastKeySeq = 0;
      slot.lastCmdSeq = 0;
      slot.remoteDescSet = false;
      slot.pendingCandidates = [];
      slot.sentCands = 0;
      slot.recvCands = 0;
      slot.pingPending.clear();
      slot.rttSamples = [];
      setSlotStateInDb(slot.player, "open");
      emitDebug(slot);
      if (notifyStatus) {
        roomRef.child(`slots/p${slot.player}/profile`).remove();
        if (callbacks.onProfile) callbacks.onProfile(slot.player, null);
      }
      if (notifyStatus && wasConnected && callbacks.onStatus) {
        log(slot.player, `SLOT_RELEASED (${statusText || "disconnected"})`);
        callbacks.onStatus(
          slot.player,
          statusText === "等待掃碼" ? "waiting" : "disconnected",
          statusText || "已斷線（可重整手機重連）"
        );
      }
    }

    async function handleJoin(player, joinData) {
      if (!joinData || !joinData.clientId) return;
      const slot = slots[player];
      const incomingId = joinData.clientId;
      const now = Date.now();
      log(player, `JOIN_RECEIVED clientId=${incomingId}`);

      const isActiveOther =
        slot.connected &&
        slot.clientId &&
        slot.clientId !== incomingId &&
        now - slot.lastSeen < 4500;

      if (isActiveOther) {
        log(player, `JOIN_REJECTED occupied by ${slot.clientId}`);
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
      const fbRef = roomRef.child(`slots/p${player}/fb/${incomingId}`);
      slot.signalRef = signalRef;
      slot.fbRef = fbRef;
      await Promise.all([signalRef.remove(), fbRef.remove()]);

      // Always honor controller's Firebase fallback or leave signal to prevent WebRTC/Firebase split-brain
      fbRef.child("status").on("value", (snap) => {
        const st = snap.val();
        if (!st || slot.clientId !== incomingId) return;
        if (st.mode === "leave") {
          log(player, "FB_PLAYER_LEFT_VOLUNTARILY");
          teardownSlot(slot, true, "等待掃碼");
          return;
        }
        if (st.mode === "firebase") {
          switchSlotToFirebase(slot, player, "controller_requested");
        }
      });

      fbRef.child("hb").on("value", (snap) => {
        if (snap.val() && slot.clientId === incomingId) {
          slot.lastSeen = Date.now();
        }
      });

      fbRef.child("key").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || slot.clientId !== incomingId) return;
        if (msg.seq <= slot.lastKeySeq) return;
        slot.lastKeySeq = msg.seq;
        slot.lastSeen = Date.now();
        if (slot.transport !== "firebase") {
          switchSlotToFirebase(slot, player, "key_arrived_on_fb");
        }
        if (callbacks.onKey) callbacks.onKey(player, msg.k, msg.s);
      });

      fbRef.child("cmd").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || slot.clientId !== incomingId) return;
        if (msg.seq <= slot.lastCmdSeq) return;
        slot.lastCmdSeq = msg.seq;
        slot.lastSeen = Date.now();
        if (slot.transport !== "firebase") {
          switchSlotToFirebase(slot, player, "cmd_arrived_on_fb");
        }
        if (callbacks.onCommand) callbacks.onCommand(player, msg);
      });

      fbRef.child("pong").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || slot.clientId !== incomingId) return;
        const sentAt = slot.pingPending.get(msg.id);
        if (sentAt !== undefined) {
          slot.pingPending.delete(msg.id);
          const rtt = performance.now() - sentAt;
          slot.rttSamples.push(rtt);
          if (slot.rttSamples.length >= 5) {
            const avgRtt =
              slot.rttSamples.reduce((a, b) => a + b, 0) / slot.rttSamples.length;
            slot.oneWayMs = Math.max(1, Math.round(avgRtt / 2));
            slot.connType = "Firebase 即時備援";
            log(player, `FB_LATENCY oneWay=${slot.oneWayMs}ms rtt=${Math.round(avgRtt)}ms`);
            emitDebug(slot);
            if (callbacks.onLatency) {
              callbacks.onLatency(player, slot.oneWayMs, Math.round(avgRtt), slot.connType);
            }
            fbRef.child("lat").set({ oneWay: slot.oneWayMs, connType: slot.connType });
          }
        }
      });

      // Primary: WebRTC DataChannel (LAN P2P)
      const pc = new RTCPeerConnection({ iceServers });
      slot.pc = pc;
      emitDebug(slot);

      const dc = pc.createDataChannel("input", {
        ordered: false,
        maxRetransmits: 0
      });
      slot.dc = dc;

      dc.onopen = () => {
        if (slot.clientId !== incomingId || slot.transport === "firebase") return;
        slot.transport = "webrtc";
        slot.connected = true;
        slot.lastSeen = Date.now();
        setSlotStateInDb(player, "occupied");
        log(player, "DC_OPEN");
        if (callbacks.onStatus) {
          callbacks.onStatus(player, "connected", "已連線");
        }
        emitDebug(slot);
        runLatencyProbe(player);
      };

      dc.onclose = () => {
        log(player, "DC_CLOSE");
        if (slot.dc === dc && slot.transport === "webrtc") {
          teardownSlot(slot, true, "已斷線（可重整手機重連）");
        }
      };

      dc.onmessage = (ev) => {
        if (slot.clientId !== incomingId) return;
        slot.lastSeen = Date.now();
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }

        if (msg.t === "key") {
          if (callbacks.onKey) callbacks.onKey(player, msg.k, msg.s);
        } else if (msg.t === "ctrl_cmd") {
          if (callbacks.onCommand) callbacks.onCommand(player, msg);
        } else if (msg.t === "hb") {
          // Heartbeat updates lastSeen
        } else if (msg.t === "leave") {
          log(player, "PLAYER_LEFT_VOLUNTARILY");
          teardownSlot(slot, true, "等待掃碼");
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
                log(player, `LATENCY oneWay=${slot.oneWayMs}ms rtt=${Math.round(avgRtt)}ms type=${connType}`);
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
          log(player, `ICE_SENT #${slot.sentCands} ${extractCandSummary(ev.candidate.candidate)}`);
          emitDebug(slot);
          signalRef.child("hostCandidates").push(ev.candidate.toJSON());
        } else {
          log(player, "ICE_GATHER_DONE");
        }
      };

      pc.onicegatheringstatechange = () => {
        log(player, `GATHER_STATE=${pc.iceGatheringState}`);
      };

      pc.onsignalingstatechange = () => {
        log(player, `SIG_STATE=${pc.signalingState}`);
        emitDebug(slot);
      };

      pc.oniceconnectionstatechange = () => {
        log(player, `ICE_STATE=${pc.iceConnectionState}`);
        emitDebug(slot);
        const st = pc.iceConnectionState;
        if ((st === "failed" || st === "closed") && slot.transport === "webrtc") {
          if (slot.pc === pc) {
            teardownSlot(slot, true, "已斷線（可重整手機重連）");
          }
        }
      };

      signalRef.child("clientCandidates").on("child_added", async (snap) => {
        const cand = snap.val();
        if (!cand || slot.pc !== pc) return;
        slot.recvCands += 1;
        const summary = extractCandSummary(cand.candidate);
        emitDebug(slot);
        if (!slot.remoteDescSet) {
          slot.pendingCandidates.push(cand);
          log(player, `ICE_QUEUED #${slot.recvCands} ${summary}`);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
          log(player, `ICE_ADDED #${slot.recvCands} ${summary}`);
        } catch (err) {
          log(player, `ICE_ADD_ERR ${err.message}`);
        }
      });

      signalRef.child("answer").on("value", async (snap) => {
        const ans = snap.val();
        if (!ans || slot.pc !== pc || slot.remoteDescSet) return;
        log(player, "ANSWER_RECEIVED");
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ans));
          slot.remoteDescSet = true;
          emitDebug(slot);
          log(player, `REMOTE_DESC_SET flushing ${slot.pendingCandidates.length} queued candidates`);
          while (slot.pendingCandidates.length > 0) {
            const c = slot.pendingCandidates.shift();
            try {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            } catch (err) {
              log(player, `ICE_FLUSH_ERR ${err.message}`);
            }
          }
        } catch (err) {
          log(player, `REMOTE_DESC_ERR ${err.message}`);
        }
      });

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        log(player, "OFFER_SENT");
        emitDebug(slot);
        await signalRef.child("offer").set({
          type: offer.type,
          sdp: offer.sdp
        });
      } catch (err) {
        log(player, `OFFER_ERR ${err.message}`);
      }
    }

    function runLatencyProbe(player) {
      const slot = slots[player];
      slot.rttSamples = [];
      slot.pingPending.clear();

      if (slot.transport === "webrtc" && slot.dc && slot.dc.readyState === "open") {
        for (let i = 0; i < 5; i++) {
          setTimeout(() => {
            if (!slot.dc || slot.dc.readyState !== "open") return;
            const id = `${Date.now()}_${i}`;
            slot.pingPending.set(id, performance.now());
            slot.dc.send(JSON.stringify({ t: "ping", id }));
          }, i * 80);
        }
      } else if (slot.transport === "firebase" && slot.fbRef) {
        for (let i = 0; i < 5; i++) {
          setTimeout(() => {
            if (slot.transport !== "firebase" || !slot.fbRef) return;
            const id = `${Date.now()}_${i}`;
            slot.pingPending.set(id, performance.now());
            slot.fbRef.child("ping").set({ id, ts: Date.now() });
          }, i * 160);
        }
      }
    }

    const watchdogTimer = setInterval(() => {
      const now = Date.now();
      ALL_PLAYERS.forEach((p) => {
        const slot = slots[p];
        const timeoutMs = slot.transport === "firebase" ? 5000 : 3500;
        if (slot.connected && now - slot.lastSeen > timeoutMs) {
          log(p, "HEARTBEAT_TIMEOUT");
          teardownSlot(slot, true, "已斷線（可重整手機重連）");
        }
      });
    }, 1000);

    roomRef.set({
      createdAt: Date.now(),
      mode: normalizeMode(callbacks.initialMode),
      slots: {
        p1: { state: "open" },
        p2: { state: "open" },
        p3: { state: "open" },
        p4: { state: "open" }
      }
    });
    roomRef.onDisconnect().remove();
    log(1, `ROOM_READY room=${roomId}`);

    ALL_PLAYERS.forEach((p) => {
      const joinRef = roomRef.child(`slots/p${p}/join`);
      const handler = (snap) => handleJoin(p, snap.val());
      joinRef.on("value", handler);
      joinListeners.push({ ref: joinRef, handler });

      const profileRef = roomRef.child(`slots/p${p}/profile`);
      const profileHandler = (snap) => {
        if (callbacks.onProfile) callbacks.onProfile(p, snap.val() || null);
      };
      profileRef.on("value", profileHandler);
      joinListeners.push({ ref: profileRef, handler: profileHandler });
    });

    function setRoomMode(mode) {
      roomRef.child("mode").set(normalizeMode(mode));
    }

    function sendGameEventToPlayer(player, payload) {
      const slot = slots[player];
      if (!slot || !slot.connected) return;
      const packet = Object.assign({ ts: Date.now() }, payload);
      if (slot.transport === "webrtc" && slot.dc && slot.dc.readyState === "open") {
        try { slot.dc.send(JSON.stringify(packet)); } catch (_) {}
      } else if (slot.transport === "firebase" && slot.fbRef) {
        slot.fbRef.child("game").set(packet);
      }
    }

    function broadcastGameEvent(payload) {
      ALL_PLAYERS.forEach((p) => sendGameEventToPlayer(p, payload));
    }

    function sendLobbyStateToPlayer(player, payload) {
      const slot = slots[player];
      if (!slot || !slot.connected) return;
      const packet = Object.assign({ t: "lobby_state", ts: Date.now() }, payload);
      if (slot.transport === "webrtc" && slot.dc && slot.dc.readyState === "open") {
        try { slot.dc.send(JSON.stringify(packet)); } catch (_) {}
      } else if (slot.transport === "firebase" && slot.fbRef) {
        slot.fbRef.child("lobby").set(packet);
      }
    }

    function broadcastLobbyState(payload) {
      ALL_PLAYERS.forEach((p) => sendLobbyStateToPlayer(p, payload));
    }

    function kickPlayer(player) {
      const slot = slots[player];
      if (!slot) return;
      log(player, "HOST_KICKED_PLAYER");
      sendGameEventToPlayer(player, { t: "kicked", reason: "host_kicked" });
      teardownSlot(slot, true, "等待掃碼");
    }

    function isSlotConnected(player) {
      const slot = slots[player];
      return Boolean(slot && slot.connected);
    }

    function destroy() {
      broadcastGameEvent({ t: "host_closed" });
      clearInterval(watchdogTimer);
      joinListeners.forEach(({ ref, handler }) => ref.off("value", handler));
      ALL_PLAYERS.forEach((p) => teardownSlot(slots[p], false));
      roomRef.remove();
    }

    return {
      roomId,
      setRoomMode,
      probeLatency: runLatencyProbe,
      broadcastGameEvent,
      sendGameEventToPlayer,
      sendLobbyStateToPlayer,
      broadcastLobbyState,
      kickPlayer,
      isSlotConnected,
      getLatency(player) {
        const slot = slots[player];
        if (!slot || !slot.connected || typeof slot.oneWayMs !== "number") return 0;
        return slot.oneWayMs;
      },
      destroy
    };
  }

  function joinAsController(db, roomId, player, callbacks) {
    const roomsPath = ConfigGuard.getConfig("DB_PATHS.ROOMS");
    const iceServers = ConfigGuard.getConfig("WEBRTC.ICE_SERVERS");
    const clientId = getOrCreateClientId();
    const roomRef = db.ref(`${roomsPath}/${roomId}`);
    const roomCreatedRef = roomRef.child("createdAt");
    const slotBase = roomRef.child(`slots/p${player}`);
    const signalRef = slotBase.child(`signal/${clientId}`);
    const fbRef = slotBase.child(`fb/${clientId}`);
    const rejectRef = slotBase.child(`reject/${clientId}`);

    let pc = null;
    let dc = null;
    let hbTimer = null;
    let fallbackTimer = null;
    let destroyed = false;
    let roomWasAlive = false;
    let transport = "none"; // "webrtc" | "firebase" | "none"
    let keySeq = 0;
    let cmdSeq = 0;
    let remoteDescSet = false;
    let pendingCandidates = [];
    let sentCands = 0;
    let recvCands = 0;
    let currentProfile = callbacks.initialProfile || null;

    function pushProfileToRoom() {
      if (!roomWasAlive || destroyed || !currentProfile || !currentProfile.name) return;
      slotBase.child("profile").set({
        id: currentProfile.id || "",
        name: currentProfile.name,
        avatarType: currentProfile.avatarType || "emoji",
        avatarValue: currentProfile.avatarValue || "🎹",
        color: currentProfile.color || "#334155",
        ts: Date.now()
      });
    }

    function log(msg) {
      const line = `[${tsNow()}][CTRL-P${player}] ${msg}`;
      console.log(line);
      if (callbacks.onLog) callbacks.onLog(line);
    }

    function emitDebug() {
      if (!callbacks.onDebug) return;
      if (transport === "firebase") {
        callbacks.onDebug("通道: Firebase 即時備援（已自動繞過 mDNS/NAT 阻隔）");
        return;
      }
      const ice = pc ? pc.iceConnectionState : "idle";
      const sig = pc ? pc.signalingState : "idle";
      callbacks.onDebug(`ICE: ${ice} | SIG: ${sig} | 候選送/收: ${sentCands}/${recvCands}`);
    }

    function cleanup() {
      if (hbTimer) {
        clearInterval(hbTimer);
        hbTimer = null;
      }
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      roomCreatedRef.off();
      signalRef.off();
      fbRef.off();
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
        pc.onicegatheringstatechange = null;
        try { pc.close(); } catch (_) {}
        pc = null;
      }
      transport = "none";
      roomWasAlive = false;
      remoteDescSet = false;
      pendingCandidates = [];
      sentCands = 0;
      recvCands = 0;
      emitDebug();
    }

    function handleHostClosed(reason) {
      if (destroyed) return;
      log(`HOST_CLOSED (${reason})`);
      cleanup();
      if (callbacks.onGameEvent) callbacks.onGameEvent({ t: "game_stop" });
      if (callbacks.onStatus) {
        callbacks.onStatus("host_closed", "主機已重新開房或關閉，請輸入新房號或重新掃碼");
      }
    }

    function handleKicked(reason) {
      if (destroyed) return;
      log(`KICKED (${reason})`);
      cleanup();
      if (callbacks.onGameEvent) callbacks.onGameEvent({ t: "game_stop" });
      if (callbacks.onStatus) {
        callbacks.onStatus("kicked", "主機已斷開此手掣連線，請重新掃碼或輸入房號");
      }
    }

    function activateFirebaseFallback(reason) {
      if (destroyed || transport === "webrtc" || transport === "firebase") return;
      log(`WEBRTC_FALLBACK_TO_FIREBASE reason=${reason}`);
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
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
        pc.onicegatheringstatechange = null;
        try { pc.close(); } catch (_) {}
        pc = null;
      }
      transport = "firebase";
      emitDebug();
      if (callbacks.onStatus) callbacks.onStatus("connected", "已連線（備援）");

      fbRef.child("ping").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || transport !== "firebase") return;
        fbRef.child("pong").set({ id: msg.id, ts: Date.now() });
      });

      fbRef.child("lat").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || transport !== "firebase") return;
        log(`FB_LATENCY oneWay=${msg.oneWay}ms type=${msg.connType}`);
        if (callbacks.onLatency) callbacks.onLatency(msg.oneWay, msg.connType);
      });

      fbRef.child("game").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || transport !== "firebase") return;
        if (msg.t === "host_closed") {
          handleHostClosed("fb_signal");
          return;
        }
        if (msg.t === "kicked") {
          handleKicked("fb_kicked");
          return;
        }
        if (callbacks.onGameEvent) callbacks.onGameEvent(msg);
      });

      fbRef.child("lobby").on("value", (snap) => {
        const msg = snap.val();
        if (!msg || transport !== "firebase") return;
        if (callbacks.onLobbyState) callbacks.onLobbyState(msg);
      });

      fbRef.child("status").set({ mode: "firebase", clientId, ts: Date.now() });
      hbTimer = setInterval(() => {
        if (transport === "firebase") {
          fbRef.child("hb").set(Date.now());
        }
      }, 1500);
    }

    async function connect() {
      cleanup();
      if (destroyed) return;
      log(`CONNECT_START room=${roomId} clientId=${clientId} ua=${navigator.userAgent.slice(0, 70)}`);
      if (callbacks.onStatus) callbacks.onStatus("connecting", "配對連線中...");

      const roomSnap = await roomCreatedRef.once("value");
      if (!roomSnap.exists()) {
        log("ROOM_NOT_FOUND");
        if (callbacks.onStatus) callbacks.onStatus("error", "找不到房間，請輸入正確房號或重新掃碼");
        return;
      }
      roomWasAlive = true;
      pushProfileToRoom();

      // Watch room existence in real time so closing the host page immediately notifies the phone
      roomCreatedRef.on("value", (snap) => {
        if (roomWasAlive && !snap.exists()) {
          handleHostClosed("room_removed");
        }
      });

      await rejectRef.remove();

      rejectRef.on("value", (snap) => {
        if (snap.val() && snap.val().reason === "occupied") {
          log("SLOT_OCCUPIED");
          cleanup();
          if (callbacks.onStatus) {
            callbacks.onStatus("occupied", `${player}P 位置已被其他手機佔用，可按「退出換房」揀另一邊`);
          }
        }
      });

      signalRef.child("hostCandidates").on("child_added", async (cSnap) => {
        const cand = cSnap.val();
        if (!cand || transport === "firebase") return;
        recvCands += 1;
        const summary = extractCandSummary(cand.candidate);
        emitDebug();
        if (!pc || !remoteDescSet) {
          pendingCandidates.push(cand);
          log(`ICE_QUEUED #${recvCands} ${summary}`);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
          log(`ICE_ADDED #${recvCands} ${summary}`);
        } catch (err) {
          log(`ICE_ADD_ERR ${err.message}`);
        }
      });

      signalRef.child("offer").on("value", async (snap) => {
        const offer = snap.val();
        if (!offer || pc || transport === "firebase") return;
        log("OFFER_RECEIVED");

        fallbackTimer = setTimeout(() => {
          activateFirebaseFallback("ice_timeout_3500ms");
        }, WEBRTC_FALLBACK_MS);

        pc = new RTCPeerConnection({ iceServers });
        emitDebug();

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sentCands += 1;
            log(`ICE_SENT #${sentCands} ${extractCandSummary(ev.candidate.candidate)}`);
            emitDebug();
            signalRef.child("clientCandidates").push(ev.candidate.toJSON());
          } else {
            log("ICE_GATHER_DONE");
          }
        };

        pc.onicegatheringstatechange = () => {
          log(`GATHER_STATE=${pc ? pc.iceGatheringState : "null"}`);
        };

        pc.onsignalingstatechange = () => {
          log(`SIG_STATE=${pc ? pc.signalingState : "null"}`);
          emitDebug();
        };

        pc.oniceconnectionstatechange = () => {
          const st = pc ? pc.iceConnectionState : "closed";
          log(`ICE_STATE=${st}`);
          emitDebug();
          if (st === "failed" && transport === "none") {
            activateFirebaseFallback("ice_failed");
          } else if ((st === "failed" || st === "closed") && transport === "webrtc") {
            if (callbacks.onStatus) callbacks.onStatus("disconnected", "已斷線，請按重連");
          }
        };

        pc.ondatachannel = (ev) => {
          dc = ev.channel;
          dc.onopen = () => {
            if (transport === "firebase") return;
            if (fallbackTimer) {
              clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            transport = "webrtc";
            log("DC_OPEN");
            if (callbacks.onStatus) callbacks.onStatus("connected", "已連線");
            emitDebug();
            hbTimer = setInterval(() => {
              if (dc && dc.readyState === "open") {
                dc.send(JSON.stringify({ t: "hb", ts: Date.now() }));
              }
            }, 1000);
          };
          dc.onclose = () => {
            log("DC_CLOSE");
            if (transport === "webrtc" && callbacks.onStatus) {
              callbacks.onStatus("disconnected", "已斷線，請按重連");
            }
          };
          dc.onmessage = (msgEv) => {
            let msg;
            try { msg = JSON.parse(msgEv.data); } catch (_) { return; }
            if (msg.t === "ping") {
              if (dc && dc.readyState === "open") {
                dc.send(JSON.stringify({ t: "pong", id: msg.id }));
              }
            } else if (msg.t === "lat") {
              log(`LATENCY oneWay=${msg.oneWay}ms type=${msg.connType}`);
              if (callbacks.onLatency) callbacks.onLatency(msg.oneWay, msg.connType);
            } else if (msg.t === "host_closed") {
              handleHostClosed("dc_signal");
            } else if (msg.t === "kicked") {
              handleKicked("dc_kicked");
            } else if (msg.t === "lobby_state") {
              if (callbacks.onLobbyState) callbacks.onLobbyState(msg);
            } else if (msg.t === "game_start" || msg.t === "game_sync" || msg.t === "game_stop" || msg.t === "game_result") {
              if (callbacks.onGameEvent) callbacks.onGameEvent(msg);
            }
          };
        };

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          remoteDescSet = true;
          emitDebug();
          log(`REMOTE_DESC_SET flushing ${pendingCandidates.length} queued candidates`);

          while (pendingCandidates.length > 0) {
            const c = pendingCandidates.shift();
            try {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            } catch (err) {
              log(`ICE_FLUSH_ERR ${err.message}`);
            }
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          log("ANSWER_SENT");
          emitDebug();
          await signalRef.child("answer").set({
            type: answer.type,
            sdp: answer.sdp
          });
        } catch (err) {
          log(`HANDSHAKE_ERR ${err.message}`);
          activateFirebaseFallback("handshake_err");
        }
      });

      await slotBase.child("join").set({
        clientId,
        ts: Date.now()
      });
      log("JOIN_SENT");
    }

    connect();

    return {
      sendKey(lane, state) {
        if (transport === "webrtc" && dc && dc.readyState === "open") {
          dc.send(JSON.stringify({ t: "key", k: lane, s: state }));
          return true;
        }
        if (transport === "firebase") {
          keySeq += 1;
          fbRef.child("key").set({ k: lane, s: state, seq: keySeq, ts: Date.now() });
          return true;
        }
        return false;
      },
      sendCommand(cmdPayload) {
        const payload = Object.assign({ t: "ctrl_cmd", ts: Date.now() }, cmdPayload || {});
        if (transport === "webrtc" && dc && dc.readyState === "open") {
          dc.send(JSON.stringify(payload));
          return true;
        }
        if (transport === "firebase") {
          cmdSeq += 1;
          payload.seq = cmdSeq;
          fbRef.child("cmd").set(payload);
          return true;
        }
        return false;
      },
      setProfile(profile) {
        currentProfile = profile || null;
        pushProfileToRoom();
      },
      reconnect() {
        connect();
      },
      leave() {
        log("LEAVING_ROOM");
        slotBase.child("profile").remove();
        if (transport === "webrtc" && dc && dc.readyState === "open") {
          try { dc.send(JSON.stringify({ t: "leave" })); } catch (_) {}
        } else if (transport === "firebase") {
          fbRef.child("status").set({ mode: "leave", ts: Date.now() });
        }
        destroyed = true;
        cleanup();
      },
      destroy() {
        destroyed = true;
        cleanup();
      }
    };
  }

  async function resolveAutoSlot(db, roomId, preferredPlayer) {
    const roomsPath = ConfigGuard.getConfig("DB_PATHS.ROOMS");
    const snap = await db.ref(`${roomsPath}/${roomId}`).once("value");
    if (!snap.exists()) {
      return { status: "not_found", mode: "2p" };
    }
    const val = snap.val() || {};
    const mode = normalizeMode(val.mode);
    const slots = val.slots || {};
    const states = {
      1: (slots.p1 && slots.p1.state) || "open",
      2: (slots.p2 && slots.p2.state) || "open",
      3: (slots.p3 && slots.p3.state) || "open",
      4: (slots.p4 && slots.p4.state) || "open"
    };
    const allowed = getAllowedPlayers(mode);
    const pref = Number(preferredPlayer);
    if (allowed.includes(pref) && states[pref] === "open") {
      return { status: "ok", player: pref, switched: false, mode };
    }
    for (let i = 0; i < allowed.length; i++) {
      const candidate = allowed[i];
      if (states[candidate] === "open") {
        return {
          status: "ok",
          player: candidate,
          switched: Boolean(pref && pref !== candidate),
          mode
        };
      }
    }
    return { status: "full", mode };
  }

  function watchRoomSlots(db, roomId, callback) {
    const roomsPath = ConfigGuard.getConfig("DB_PATHS.ROOMS");
    const roomRef = db.ref(`${roomsPath}/${roomId}`);
    const handler = (snap) => {
      if (!snap.exists()) {
        callback({ exists: false, mode: "2p", p1: "unknown", p2: "unknown", p3: "unknown", p4: "unknown" });
        return;
      }
      const val = snap.val() || {};
      const mode = normalizeMode(val.mode);
      const slots = val.slots || {};
      const p1State = (slots.p1 && slots.p1.state) || "open";
      const p2State = (slots.p2 && slots.p2.state) || "open";
      const p3State = (slots.p3 && slots.p3.state) || "open";
      const p4State = (slots.p4 && slots.p4.state) || "open";
      callback({ exists: true, mode, p1: p1State, p2: p2State, p3: p3State, p4: p4State });
    };
    roomRef.on("value", handler);
    return () => roomRef.off("value", handler);
  }

  window.PianoNetwork = {
    ALL_PLAYERS,
    getAllowedPlayers,
    randomRoomCode,
    createHostSession,
    joinAsController,
    resolveAutoSlot,
    watchRoomSlots
  };
})();
