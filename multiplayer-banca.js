/* Cyber Royal Arcade - 4-Player Realtime Multiplayer Engine for Bắn Cá
   - Zero Presence spam: channel.track() is called ONLY ONCE upon WebSocket SUBSCRIBED
     (eliminates Supabase ClientPresenceRateLimitReached WebSocket disconnects).
   - Dual Peer Discovery: combines Supabase Presence + Broadcast handshake (peer_hello / peer_ack / peer_ping).
   - Unique per-device clientId (cid) so iPhone & PC always see each other (even if testing on the same account).
   - Automatic WebSocket reconnect on mobile wake / network hiccup. */
(() => {
    'use strict';

    const MAX_SEATS = 4;
    const PUBLIC_ROOMS = ['PHONG-1', 'PHONG-2', 'PHONG-3', 'PHONG-4'];

    const SEAT_COLORS = ['#00f2fe', '#facc15', '#34d399', '#fb7185'];
    const SEAT_NAMES = ['GHẾ 1 (DƯỚI TRÁI)', 'GHẾ 2 (DƯỚI PHẢI)', 'GHẾ 3 (TRÊN TRÁI)', 'GHẾ 4 (TRÊN PHẢI)'];

    const myClientId = 'c_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36).slice(-4);

    let channel = null;
    let isChannelSubscribed = false;
    let intentionalLeave = false;
    let reconnectTimer = null;

    let currentRoom = 'PHONG-1';
    let isSoloMode = false;
    let joinedAt = Date.now();
    let myProfile = null;
    let mySeat = 0;
    let isHost = false;
    let connState = 'connecting'; // 'connecting' | 'connected' | 'reconnecting' | 'solo'

    // Map<cid, { cid, userId, nickname, coins, level, seat, joinedAt, angle, targetAngle, recoil, muzzleFlash, electricFrames, lastSeen }>
    const peers = new Map();
    const handlers = {};

    let lastAimSentAt = 0;
    let lastAimAngleSent = -999;
    let heartbeatTimer = null;
    let hostSeedTimer = null;

    function sanitizeRoomCode(raw) {
        const cleaned = String(raw || '')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '')
            .slice(0, 14);
        return cleaned || 'PHONG-1';
    }

    function getInitialRoomFromUrl() {
        try {
            const params = new URLSearchParams(window.location.search);
            const r = params.get('room');
            if (r === 'SOLO') return 'SOLO';
            if (r) return sanitizeRoomCode(r);
        } catch (_) {}
        return 'PHONG-1';
    }

    function getLocalCoins() {
        return handlers.getLocalCoins ? handlers.getLocalCoins() : (Number(myProfile?.coins) || 0);
    }

    function getLocalLevel() {
        return handlers.getLocalLevel ? handlers.getLocalLevel() : 5;
    }

    function buildSelfHelloPayload() {
        return {
            cid: myClientId,
            uid: myProfile ? myProfile.id : myClientId,
            nick: myProfile ? (myProfile.nickname || 'Người Chơi') : 'Người Chơi',
            c: Math.round(getLocalCoins()),
            lv: getLocalLevel(),
            j: joinedAt
        };
    }

    function sortMembersDeterministically(list) {
        return list.slice().sort((a, b) => {
            const dt = (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0);
            if (dt !== 0) return dt;
            return String(a.cid).localeCompare(String(b.cid));
        });
    }

    function upsertPeerFromPacket(pkt) {
        if (!pkt || !pkt.cid || pkt.cid === myClientId) return null;
        const now = performance.now();
        let p = peers.get(pkt.cid);
        if (!p) {
            p = {
                cid: pkt.cid,
                userId: pkt.uid || pkt.cid,
                nickname: pkt.nick || 'Người Chơi',
                coins: Number(pkt.c) || 0,
                level: Math.max(1, Math.min(5, Number(pkt.lv) || 5)),
                seat: 0,
                joinedAt: Number(pkt.j) || Date.now(),
                angle: -Math.PI / 2,
                targetAngle: -Math.PI / 2,
                recoil: 0,
                muzzleFlash: 0,
                electricFrames: 0,
                lastSeen: now
            };
            peers.set(pkt.cid, p);
            recomputeTopology();
        } else {
            if (pkt.nick) p.nickname = pkt.nick;
            if (typeof pkt.c === 'number') p.coins = pkt.c;
            if (pkt.lv) p.level = Math.max(1, Math.min(5, Number(pkt.lv) || 5));
            if (pkt.j && pkt.j < p.joinedAt) {
                p.joinedAt = pkt.j;
                recomputeTopology();
            }
            p.lastSeen = now;
        }
        return p;
    }

    function mergePresenceMembers(presenceState) {
        if (!presenceState || isSoloMode) return { overflow: false };
        const now = performance.now();
        const presentCids = new Set();

        Object.keys(presenceState).forEach((key) => {
            const metas = presenceState[key];
            if (!Array.isArray(metas) || metas.length === 0) return;
            const latest = metas[metas.length - 1];
            const cid = latest?.cid || key;
            if (!cid) return;
            presentCids.add(cid);
            if (cid === myClientId) return;

            const existing = peers.get(cid);
            if (!existing) {
                peers.set(cid, {
                    cid,
                    userId: latest.uid || cid,
                    nickname: latest.nick || 'Người Chơi',
                    coins: Number(latest.c) || 0,
                    level: Math.max(1, Math.min(5, Number(latest.lv) || 5)),
                    seat: 0,
                    joinedAt: Number(latest.j) || Date.now(),
                    angle: -Math.PI / 2,
                    targetAngle: -Math.PI / 2,
                    recoil: 0,
                    muzzleFlash: 0,
                    electricFrames: 0,
                    lastSeen: now
                });
            } else {
                if (latest.nick) existing.nickname = latest.nick;
                if (latest.j) existing.joinedAt = Number(latest.j);
                existing.lastSeen = now;
            }
        });

        // Remove peers that explicitly left Presence (unless heard via Broadcast within last 2.5s)
        if (presentCids.size > 0) {
            for (const [cid, p] of Array.from(peers.entries())) {
                if (!presentCids.has(cid) && (now - p.lastSeen > 3500)) {
                    peers.delete(cid);
                }
            }
        }

        return recomputeTopology();
    }

    function recomputeTopology() {
        if (isSoloMode || !myProfile) {
            isHost = true;
            mySeat = 0;
            peers.clear();
            emitLocalRoomUpdate();
            return { overflow: false };
        }

        const allMembers = [
            {
                cid: myClientId,
                userId: myProfile.id,
                nickname: myProfile.nickname || 'Người Chơi',
                joinedAt
            }
        ];
        peers.forEach((p) => {
            allMembers.push({
                cid: p.cid,
                userId: p.userId,
                nickname: p.nickname,
                joinedAt: p.joinedAt
            });
        });

        const sorted = sortMembersDeterministically(allMembers);
        const myRank = sorted.findIndex((m) => m.cid === myClientId);
        if (myRank >= MAX_SEATS) {
            return { overflow: true, totalCount: sorted.length };
        }

        const activeFour = sorted.slice(0, MAX_SEATS);
        const activeCids = new Set(activeFour.map((m) => m.cid));

        // Trim overflow peers beyond 4 seats
        for (const cid of Array.from(peers.keys())) {
            if (!activeCids.has(cid)) peers.delete(cid);
        }

        const hostCid = activeFour[0].cid;
        const wasHost = isHost;
        isHost = (hostCid === myClientId);

        // Deterministic seat index = rank 0..3 by (joinedAt, cid) — zero Presence re-track needed!
        let nextMySeat = 0;
        activeFour.forEach((m, idx) => {
            if (m.cid === myClientId) {
                nextMySeat = idx;
            } else {
                const peer = peers.get(m.cid);
                if (peer && peer.seat !== idx) {
                    const wasTop = peer.seat >= 2;
                    const nowTop = idx >= 2;
                    peer.seat = idx;
                    if (wasTop !== nowTop) {
                        const defAng = nowTop ? Math.PI / 2 : -Math.PI / 2;
                        peer.angle = defAng;
                        peer.targetAngle = defAng;
                    }
                }
            }
        });

        const seatChanged = nextMySeat !== mySeat;
        mySeat = nextMySeat;

        if (seatChanged && handlers.onSeatChange) {
            handlers.onSeatChange(mySeat, isHost);
        }
        if (!wasHost && isHost && handlers.onHostPromoted) {
            handlers.onHostPromoted();
        }

        emitLocalRoomUpdate(hostCid);
        return { overflow: false };
    }

    function emitLocalRoomUpdate(hostCid = null) {
        const effectiveHostCid = hostCid || (isHost ? myClientId : null);
        const list = [];
        if (myProfile) {
            list.push({
                cid: myClientId,
                userId: myProfile.id,
                nickname: myProfile.nickname || 'Người Chơi',
                coins: getLocalCoins(),
                level: getLocalLevel(),
                seat: mySeat,
                isSelf: true,
                isHost
            });
        }
        peers.forEach((p) => {
            list.push({
                cid: p.cid,
                userId: p.userId,
                nickname: p.nickname,
                coins: p.coins,
                level: p.level,
                seat: p.seat,
                isSelf: false,
                isHost: effectiveHostCid ? p.cid === effectiveHostCid : false
            });
        });
        list.sort((a, b) => a.seat - b.seat);

        if (handlers.onRoomState) {
            handlers.onRoomState({
                room: isSoloMode ? 'SOLO' : currentRoom,
                isSolo: isSoloMode,
                isHost,
                mySeat,
                connState,
                playerCount: list.length,
                maxSeats: MAX_SEATS,
                members: list
            });
        }
    }

    function sendBroadcast(event, payload) {
        // Strictly send over active WebSocket ONLY — never spam HTTP REST fallback
        if (!channel || !isChannelSubscribed || isSoloMode) return;
        channel.send({
            type: 'broadcast',
            event,
            payload
        }).catch(() => {});
    }

    async function leaveChannel() {
        intentionalLeave = true;
        isChannelSubscribed = false;
        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }
        if (hostSeedTimer) {
            clearTimeout(hostSeedTimer);
            hostSeedTimer = null;
        }
        if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
        }
        if (channel && window.ArcadeDB) {
            const oldCh = channel;
            channel = null;
            try { await oldCh.untrack(); } catch (_) {}
            try { window.ArcadeDB.getClient().removeChannel(oldCh); } catch (_) {}
        }
        channel = null;
        peers.clear();
    }

    function scheduleReconnect() {
        if (intentionalLeave || isSoloMode || reconnectTimer) return;
        connState = 'reconnecting';
        emitLocalRoomUpdate();
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (!intentionalLeave && !isSoloMode) {
                joinRoom(currentRoom, 0, true);
            }
        }, 1600);
    }

    async function joinRoom(roomCode, autoOverflowIdx = 0, preserveWorldOnReconnect = false) {
        await leaveChannel();
        intentionalLeave = false;

        if (!myProfile) {
            isSoloMode = true;
            currentRoom = 'SOLO';
            connState = 'solo';
            isHost = true;
            mySeat = 0;
            emitLocalRoomUpdate();
            return;
        }

        if (roomCode === 'SOLO') {
            isSoloMode = true;
            currentRoom = 'SOLO';
            connState = 'solo';
            isHost = true;
            mySeat = 0;
            if (handlers.onSeatChange) handlers.onSeatChange(0, true);
            if (handlers.onRoomResetWorld) handlers.onRoomResetWorld(true);
            emitLocalRoomUpdate();
            return;
        }

        isSoloMode = false;
        currentRoom = sanitizeRoomCode(roomCode);
        connState = 'connecting';
        if (!preserveWorldOnReconnect) {
            joinedAt = Date.now();
            mySeat = 0;
            isHost = false;
            if (handlers.onRoomResetWorld) handlers.onRoomResetWorld(false);
        }
        emitLocalRoomUpdate();

        // Ensure Realtime socket carries latest Auth JWT before creating channel
        try {
            await window.ArcadeDB.getSession();
        } catch (_) {}

        const sb = window.ArcadeDB.getClient();
        const activeChannel = sb.channel('banca-room-' + currentRoom, {
            config: {
                broadcast: { self: false, ack: false },
                presence: { key: myClientId }
            }
        });
        channel = activeChannel;

        activeChannel
            .on('presence', { event: 'sync' }, () => {
                if (channel !== activeChannel) return;
                const res = mergePresenceMembers(activeChannel.presenceState());
                if (res && res.overflow) {
                    const pubIdx = PUBLIC_ROOMS.indexOf(currentRoom);
                    if (pubIdx !== -1 && autoOverflowIdx < PUBLIC_ROOMS.length - 1) {
                        const nextRoom = PUBLIC_ROOMS[(pubIdx + 1) % PUBLIC_ROOMS.length];
                        joinRoom(nextRoom, autoOverflowIdx + 1, false);
                    } else {
                        if (handlers.onRoomFull) handlers.onRoomFull(currentRoom);
                        joinRoom('SOLO', 0, false);
                    }
                }
            })
            .on('presence', { event: 'leave' }, ({ key }) => {
                if (channel !== activeChannel || !key) return;
                if (peers.has(key)) {
                    peers.delete(key);
                    recomputeTopology();
                }
            })
            .on('broadcast', { event: 'peer_hello' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                upsertPeerFromPacket(payload);
                // Reply immediately so newcomer discovers us even before Presence sync settles
                sendBroadcast('peer_ack', buildSelfHelloPayload());
                if (isHost && handlers.onRequestWorldSnapshot) {
                    const snap = handlers.onRequestWorldSnapshot();
                    if (snap) sendBroadcast('world_sync', snap);
                }
                emitLocalRoomUpdate();
            })
            .on('broadcast', { event: 'peer_ack' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                upsertPeerFromPacket(payload);
                emitLocalRoomUpdate();
            })
            .on('broadcast', { event: 'peer_ping' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                upsertPeerFromPacket(payload);
            })
            .on('broadcast', { event: 'world_sync' }, ({ payload }) => {
                if (channel !== activeChannel || !payload) return;
                if (payload.hcid && payload.hcid !== myClientId) {
                    upsertPeerFromPacket({ cid: payload.hcid, uid: payload.huid, nick: payload.hnick, j: payload.hj });
                }
                if (!isHost && handlers.onWorldSync) {
                    handlers.onWorldSync(payload);
                }
            })
            .on('broadcast', { event: 'fish_spawn' }, ({ payload }) => {
                if (!isHost && payload && handlers.onRemoteFishSpawn) {
                    handlers.onRemoteFishSpawn(payload);
                }
            })
            .on('broadcast', { event: 'fish_kill' }, ({ payload }) => {
                if (payload && handlers.onRemoteFishKill) {
                    handlers.onRemoteFishKill(payload);
                }
            })
            .on('broadcast', { event: 'shot' }, ({ payload }) => {
                if (!payload || payload.cid === myClientId) return;
                let p = peers.get(payload.cid);
                if (!p && payload.cid) {
                    p = upsertPeerFromPacket({ cid: payload.cid, uid: payload.u, nick: payload.nick, c: payload.c, lv: payload.lv, j: payload.j });
                }
                if (p) {
                    p.angle = payload.a;
                    p.targetAngle = payload.a;
                    p.level = payload.lv || p.level;
                    if (typeof payload.c === 'number') p.coins = payload.c;
                    p.recoil = 18;
                    p.muzzleFlash = 1.0;
                    p.lastSeen = performance.now();
                }
                if (handlers.onRemoteShot) handlers.onRemoteShot(payload, p);
            })
            .on('broadcast', { event: 'aim' }, ({ payload }) => {
                if (!payload || payload.cid === myClientId) return;
                let p = peers.get(payload.cid);
                if (!p && payload.cid) {
                    p = upsertPeerFromPacket({ cid: payload.cid, uid: payload.u, nick: payload.nick, c: payload.c, lv: payload.lv });
                }
                if (p) {
                    p.targetAngle = payload.a;
                    if (payload.lv) p.level = payload.lv;
                    if (typeof payload.c === 'number') p.coins = payload.c;
                    p.lastSeen = performance.now();
                }
            })
            .on('broadcast', { event: 'skill' }, ({ payload }) => {
                if (!payload || payload.cid === myClientId) return;
                const p = peers.get(payload.cid);
                if (p) {
                    p.lastSeen = performance.now();
                    if (payload.type === 'electric') p.electricFrames = 1200;
                }
                if (handlers.onRemoteSkill) handlers.onRemoteSkill(payload, p);
            })
            .on('broadcast', { event: 'req_boss' }, ({ payload }) => {
                if (isHost && handlers.onHostSpawnBossRequest) {
                    handlers.onHostSpawnBossRequest(payload);
                }
            })
            .subscribe((status) => {
                if (channel !== activeChannel) return;
                if (status === 'SUBSCRIBED') {
                    isChannelSubscribed = true;
                    connState = 'connected';

                    // Track presence ONCE on join — NEVER loop or spam track()!
                    activeChannel.track({
                        cid: myClientId,
                        uid: myProfile.id,
                        nick: myProfile.nickname || 'Người Chơi',
                        j: joinedAt
                    }).catch(() => {});

                    // Broadcast handshake immediately & once more at 650ms for simultaneous joiners
                    sendBroadcast('peer_hello', buildSelfHelloPayload());
                    setTimeout(() => {
                        if (channel === activeChannel && isChannelSubscribed) {
                            sendBroadcast('peer_hello', buildSelfHelloPayload());
                        }
                    }, 650);

                    // Wait 420ms for peer_ack / presence sync before seeding initial ocean as Host
                    hostSeedTimer = setTimeout(() => {
                        if (channel !== activeChannel) return;
                        recomputeTopology();
                        if (isHost && handlers.onHostReadyToSeed) {
                            handlers.onHostReadyToSeed();
                        }
                    }, 420);
                } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                    isChannelSubscribed = false;
                    scheduleReconnect();
                }
            });

        // Lightweight WebSocket heartbeat (no channel.track calls!)
        let tick = 0;
        heartbeatTimer = setInterval(() => {
            if (document.hidden || isSoloMode || !isChannelSubscribed) return;
            tick++;
            sendBroadcast('peer_ping', buildSelfHelloPayload());

            // Prune silent stale peers (> 14s without ping/presence)
            const now = performance.now();
            let pruned = false;
            for (const [cid, p] of Array.from(peers.entries())) {
                if (now - p.lastSeen > 14000) {
                    peers.delete(cid);
                    pruned = true;
                }
            }
            if (pruned) recomputeTopology();

            if (isHost && handlers.onRequestWorldSnapshot) {
                const snap = handlers.onRequestWorldSnapshot();
                if (snap) {
                    snap.hcid = myClientId;
                    snap.huid = myProfile.id;
                    snap.hnick = myProfile.nickname || 'Người Chơi';
                    snap.hj = joinedAt;
                    sendBroadcast('world_sync', snap);
                }
            }
            if (tick % 2 === 0) {
                emitLocalRoomUpdate();
            }
        }, 2500);
    }

    function broadcastAim(angle, level, coins) {
        if (isSoloMode || !isChannelSubscribed || !myProfile) return;
        const now = performance.now();
        if (now - lastAimSentAt < 185) return;
        if (Math.abs(angle - lastAimAngleSent) < 0.04) return;
        lastAimSentAt = now;
        lastAimAngleSent = angle;
        sendBroadcast('aim', {
            cid: myClientId,
            u: myProfile.id,
            nick: myProfile.nickname || 'Người Chơi',
            s: mySeat,
            a: Number(angle.toFixed(3)),
            lv: level,
            c: Math.round(coins)
        });
    }

    function broadcastShot(shotData) {
        if (isSoloMode || !isChannelSubscribed || !myProfile) return;
        lastAimSentAt = performance.now();
        lastAimAngleSent = shotData.angle;
        sendBroadcast('shot', {
            cid: myClientId,
            u: myProfile.id,
            nick: myProfile.nickname || 'Người Chơi',
            j: joinedAt,
            s: mySeat,
            a: Number(shotData.angle.toFixed(3)),
            lv: shotData.level,
            el: shotData.isElectric ? 1 : 0,
            tf: shotData.targetFid || 0,
            c: Math.round(shotData.coins)
        });
    }

    function broadcastSkill(skillPayload) {
        if (isSoloMode || !isChannelSubscribed || !myProfile) return;
        sendBroadcast('skill', {
            cid: myClientId,
            u: myProfile.id,
            nick: myProfile.nickname || 'Người Chơi',
            s: mySeat,
            ...skillPayload
        });
    }

    function broadcastFishSpawn(fishPayload) {
        if (isSoloMode || !isHost || !isChannelSubscribed) return;
        sendBroadcast('fish_spawn', fishPayload);
    }

    function broadcastFishKill(killPayload) {
        if (isSoloMode || !isHost || !isChannelSubscribed) return;
        sendBroadcast('fish_kill', killPayload);
    }

    function requestSpawnBoss() {
        if (isSoloMode || isHost) return false;
        if (!isChannelSubscribed || !myProfile) return false;
        sendBroadcast('req_boss', { cid: myClientId, u: myProfile.id, nick: myProfile.nickname || 'Người Chơi' });
        return true;
    }

    function stepPeersFrame() {
        peers.forEach((p) => {
            let diff = p.targetAngle - p.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            p.angle += diff * 0.28;
            p.recoil *= 0.82;
            p.muzzleFlash *= 0.78;
            if (p.electricFrames > 0) p.electricFrames--;
        });
    }

    async function init(profile, callbacks) {
        myProfile = profile;
        Object.assign(handlers, callbacks || {});
        const startRoom = getInitialRoomFromUrl();
        await joinRoom(startRoom, 0, false);
    }

    // Reconnect automatically if iPhone Safari suspended WebSocket while backgrounded
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && myProfile && !isSoloMode && !intentionalLeave && !isChannelSubscribed) {
            scheduleReconnect();
        }
    });

    window.addEventListener('pagehide', () => {
        leaveChannel();
    });

    window.BancaMultiplayer = {
        MAX_SEATS,
        PUBLIC_ROOMS,
        SEAT_COLORS,
        SEAT_NAMES,
        init,
        joinRoom,
        leaveChannel,
        broadcastAim,
        broadcastShot,
        broadcastSkill,
        broadcastFishSpawn,
        broadcastFishKill,
        requestSpawnBoss,
        stepPeersFrame,
        updateMyProfile: (p) => {
            // Update local metadata WITHOUT calling channel.track() (coins sync via broadcast!)
            if (!p) return;
            myProfile = { ...myProfile, ...p };
        },
        getPeers: () => peers,
        isHost: () => isHost,
        isSolo: () => isSoloMode,
        getMySeat: () => mySeat,
        getMyClientId: () => myClientId,
        getMyUserId: () => (myProfile ? myProfile.id : 'local'),
        getMyNickname: () => (myProfile ? (myProfile.nickname || 'Người Chơi') : 'Người Chơi'),
        getRoomCode: () => (isSoloMode ? 'SOLO' : currentRoom)
    };
})();
