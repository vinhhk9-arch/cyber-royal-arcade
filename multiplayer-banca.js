/* Cyber Royal Arcade - 4-Player Realtime Multiplayer Engine for Bắn Cá (Supabase Presence + Broadcast) */
(() => {
    'use strict';

    const MAX_SEATS = 4;
    const PUBLIC_ROOMS = ['PHONG-1', 'PHONG-2', 'PHONG-3', 'PHONG-4'];

    const SEAT_COLORS = ['#00f2fe', '#facc15', '#34d399', '#fb7185'];
    const SEAT_NAMES = ['GHẾ 1 (DƯỚI TRÁI)', 'GHẾ 2 (DƯỚI PHẢI)', 'GHẾ 3 (TRÊN TRÁI)', 'GHẾ 4 (TRÊN PHẢI)'];

    let channel = null;
    let currentRoom = 'PHONG-1';
    let isSoloMode = false;
    let joinedAt = Date.now();
    let myProfile = null;
    let mySeat = 0;
    let isHost = true;

    // Map<userId, { userId, nickname, coins, level, seat, joinedAt, angle, targetAngle, recoil, muzzleFlash, isElectric, lastSeen }>
    const peers = new Map();
    const handlers = {};

    let lastAimSentAt = 0;
    let lastAimAngleSent = -999;
    let heartbeatTimer = null;
    let presenceTrackedPayload = '';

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

    function sortMembersDeterministically(list) {
        return list.slice().sort((a, b) => {
            const dt = (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0);
            if (dt !== 0) return dt;
            return String(a.userId).localeCompare(String(b.userId));
        });
    }

    function recomputeSeatsAndHost(presenceState) {
        if (isSoloMode || !myProfile) {
            isHost = true;
            mySeat = 0;
            peers.clear();
            emitLocalRoomUpdate();
            return { overflow: false };
        }

        const rawMembers = [];
        Object.keys(presenceState || {}).forEach((key) => {
            const metas = presenceState[key];
            if (!Array.isArray(metas) || metas.length === 0) return;
            // Pick latest presence meta for this userId
            const latest = metas[metas.length - 1];
            if (latest && latest.userId) {
                rawMembers.push(latest);
            }
        });

        const sorted = sortMembersDeterministically(rawMembers);
        const myIdx = sorted.findIndex((m) => m.userId === myProfile.id);

        // Room capacity check: max 4 players seated per room
        if (myIdx >= MAX_SEATS) {
            return { overflow: true, totalCount: sorted.length };
        }

        const activeFour = sorted.slice(0, MAX_SEATS);
        const nextHostId = activeFour.length > 0 ? activeFour[0].userId : myProfile.id;
        const wasHost = isHost;
        isHost = (nextHostId === myProfile.id);

        // Assign deterministic non-overlapping seats 0..3, honoring preferredSeat when conflict-free
        const takenSeats = new Set();
        const assignedSeatByUser = new Map();

        for (const m of activeFour) {
            const pref = Number.isInteger(m.preferredSeat) ? m.preferredSeat : -1;
            if (pref >= 0 && pref < MAX_SEATS && !takenSeats.has(pref)) {
                takenSeats.add(pref);
                assignedSeatByUser.set(m.userId, pref);
            }
        }
        for (const m of activeFour) {
            if (assignedSeatByUser.has(m.userId)) continue;
            for (let s = 0; s < MAX_SEATS; s++) {
                if (!takenSeats.has(s)) {
                    takenSeats.add(s);
                    assignedSeatByUser.set(m.userId, s);
                    break;
                }
            }
        }

        const newMySeat = assignedSeatByUser.has(myProfile.id) ? assignedSeatByUser.get(myProfile.id) : 0;
        const seatChanged = newMySeat !== mySeat;
        mySeat = newMySeat;

        // Sync peers map (excluding self)
        const activeIds = new Set();
        for (const m of activeFour) {
            if (m.userId === myProfile.id) continue;
            activeIds.add(m.userId);
            const seat = assignedSeatByUser.get(m.userId) ?? 0;
            const defaultAngle = seat >= 2 ? Math.PI / 2 : -Math.PI / 2;
            const existing = peers.get(m.userId);
            if (existing) {
                existing.nickname = m.nickname || 'Người Chơi';
                existing.coins = Number(m.coins) || 0;
                existing.level = Math.max(1, Math.min(5, Number(m.level) || 5));
                if (existing.seat !== seat) {
                    existing.seat = seat;
                    existing.angle = defaultAngle;
                    existing.targetAngle = defaultAngle;
                }
                existing.joinedAt = m.joinedAt;
            } else {
                peers.set(m.userId, {
                    userId: m.userId,
                    nickname: m.nickname || 'Người Chơi',
                    coins: Number(m.coins) || 0,
                    level: Math.max(1, Math.min(5, Number(m.level) || 5)),
                    seat,
                    joinedAt: m.joinedAt || Date.now(),
                    angle: defaultAngle,
                    targetAngle: defaultAngle,
                    recoil: 0,
                    muzzleFlash: 0,
                    electricFrames: 0,
                    lastSeen: performance.now()
                });
            }
        }

        for (const uid of Array.from(peers.keys())) {
            if (!activeIds.has(uid)) peers.delete(uid);
        }

        if (seatChanged) {
            trackMyPresence(true);
            if (handlers.onSeatChange) handlers.onSeatChange(mySeat, isHost);
        } else if (!wasHost && isHost) {
            if (handlers.onHostPromoted) handlers.onHostPromoted();
        }

        emitLocalRoomUpdate(activeFour, nextHostId);
        return { overflow: false };
    }

    function emitLocalRoomUpdate(activeFour = null, hostId = null) {
        const list = [];
        if (myProfile) {
            list.push({
                userId: myProfile.id,
                nickname: myProfile.nickname || 'Người Chơi',
                coins: handlers.getLocalCoins ? handlers.getLocalCoins() : (Number(myProfile.coins) || 0),
                level: handlers.getLocalLevel ? handlers.getLocalLevel() : 5,
                seat: mySeat,
                isSelf: true,
                isHost
            });
        }
        peers.forEach((p) => {
            list.push({
                userId: p.userId,
                nickname: p.nickname,
                coins: p.coins,
                level: p.level,
                seat: p.seat,
                isSelf: false,
                isHost: hostId ? p.userId === hostId : false
            });
        });
        list.sort((a, b) => a.seat - b.seat);

        if (handlers.onRoomState) {
            handlers.onRoomState({
                room: isSoloMode ? 'SOLO' : currentRoom,
                isSolo: isSoloMode,
                isHost,
                mySeat,
                playerCount: list.length,
                maxSeats: MAX_SEATS,
                members: list
            });
        }
    }

    function trackMyPresence(force = false) {
        if (!channel || isSoloMode || !myProfile) return;
        const payloadObj = {
            userId: myProfile.id,
            nickname: myProfile.nickname || 'Người Chơi',
            coins: handlers.getLocalCoins ? handlers.getLocalCoins() : (Number(myProfile.coins) || 0),
            level: handlers.getLocalLevel ? handlers.getLocalLevel() : 5,
            preferredSeat: mySeat,
            joinedAt
        };
        const sig = JSON.stringify(payloadObj);
        if (!force && sig === presenceTrackedPayload) return;
        presenceTrackedPayload = sig;
        channel.track(payloadObj).catch(() => {});
    }

    function sendBroadcast(event, payload) {
        if (!channel || isSoloMode) return;
        channel.send({
            type: 'broadcast',
            event,
            payload
        }).catch(() => {});
    }

    async function leaveChannel() {
        if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
        }
        presenceTrackedPayload = '';
        if (channel && window.ArcadeDB) {
            try {
                await channel.untrack();
            } catch (_) {}
            try {
                window.ArcadeDB.getClient().removeChannel(channel);
            } catch (_) {}
        }
        channel = null;
        peers.clear();
    }

    async function joinRoom(roomCode, autoOverflowIdx = 0) {
        await leaveChannel();

        if (!myProfile) {
            isSoloMode = true;
            currentRoom = 'SOLO';
            isHost = true;
            mySeat = 0;
            emitLocalRoomUpdate();
            return;
        }

        if (roomCode === 'SOLO') {
            isSoloMode = true;
            currentRoom = 'SOLO';
            isHost = true;
            mySeat = 0;
            if (handlers.onSeatChange) handlers.onSeatChange(0, true);
            if (handlers.onRoomResetWorld) handlers.onRoomResetWorld(true);
            emitLocalRoomUpdate();
            return;
        }

        isSoloMode = false;
        currentRoom = sanitizeRoomCode(roomCode);
        joinedAt = Date.now();
        mySeat = 0;
        isHost = false;

        if (handlers.onRoomResetWorld) handlers.onRoomResetWorld(false);

        const sb = window.ArcadeDB.getClient();
        channel = sb.channel('banca-room-' + currentRoom, {
            config: {
                broadcast: { self: false, ack: false },
                presence: { key: myProfile.id }
            }
        });

        channel
            .on('presence', { event: 'sync' }, () => {
                if (!channel) return;
                const state = channel.presenceState();
                const res = recomputeSeatsAndHost(state);
                if (res && res.overflow) {
                    // Auto-hop to next public room if joining public rooms, else notify full
                    const pubIdx = PUBLIC_ROOMS.indexOf(currentRoom);
                    if (pubIdx !== -1 && autoOverflowIdx < PUBLIC_ROOMS.length - 1) {
                        const nextRoom = PUBLIC_ROOMS[(pubIdx + 1) % PUBLIC_ROOMS.length];
                        joinRoom(nextRoom, autoOverflowIdx + 1);
                    } else {
                        if (handlers.onRoomFull) handlers.onRoomFull(currentRoom);
                        joinRoom('SOLO');
                    }
                }
            })
            .on('presence', { event: 'join' }, () => {
                // If we are Host, send an immediate world snapshot so newcomers see current fish/bosses right away
                if (isHost && handlers.onRequestWorldSnapshot) {
                    setTimeout(() => {
                        if (isHost && handlers.onRequestWorldSnapshot) {
                            const snap = handlers.onRequestWorldSnapshot();
                            if (snap) sendBroadcast('world_sync', snap);
                        }
                    }, 180);
                }
            })
            .on('broadcast', { event: 'world_sync' }, ({ payload }) => {
                if (!isHost && payload && handlers.onWorldSync) {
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
                if (!payload || payload.u === myProfile.id) return;
                const p = peers.get(payload.u);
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
                if (!payload || payload.u === myProfile.id) return;
                const p = peers.get(payload.u);
                if (p) {
                    p.targetAngle = payload.a;
                    if (payload.lv) p.level = payload.lv;
                    if (typeof payload.c === 'number') p.coins = payload.c;
                    p.lastSeen = performance.now();
                }
            })
            .on('broadcast', { event: 'skill' }, ({ payload }) => {
                if (!payload || payload.u === myProfile.id) return;
                const p = peers.get(payload.u);
                if (p && payload.type === 'electric') {
                    p.electricFrames = 1200;
                }
                if (handlers.onRemoteSkill) handlers.onRemoteSkill(payload, p);
            })
            .on('broadcast', { event: 'req_boss' }, ({ payload }) => {
                if (isHost && handlers.onHostSpawnBossRequest) {
                    handlers.onHostSpawnBossRequest(payload);
                }
            })
            .subscribe(async (status) => {
                if (status === 'SUBSCRIBED') {
                    trackMyPresence(true);
                }
            });

        // Host broadcasts compact world heartbeat every 2.2s; all clients refresh presence coins every 4.4s
        let tick = 0;
        heartbeatTimer = setInterval(() => {
            if (document.hidden || isSoloMode) return;
            tick++;
            if (isHost && handlers.onRequestWorldSnapshot) {
                const snap = handlers.onRequestWorldSnapshot();
                if (snap) sendBroadcast('world_sync', snap);
            }
            if (tick % 2 === 0) {
                trackMyPresence(false);
                emitLocalRoomUpdate();
            }
        }, 2200);
    }

    function broadcastAim(angle, level, coins) {
        if (isSoloMode || !channel || !myProfile) return;
        const now = performance.now();
        if (now - lastAimSentAt < 175) return;
        if (Math.abs(angle - lastAimAngleSent) < 0.035) return;
        lastAimSentAt = now;
        lastAimAngleSent = angle;
        sendBroadcast('aim', {
            u: myProfile.id,
            s: mySeat,
            a: Number(angle.toFixed(3)),
            lv: level,
            c: Math.round(coins)
        });
    }

    function broadcastShot(shotData) {
        if (isSoloMode || !channel || !myProfile) return;
        lastAimSentAt = performance.now();
        lastAimAngleSent = shotData.angle;
        sendBroadcast('shot', {
            u: myProfile.id,
            s: mySeat,
            a: Number(shotData.angle.toFixed(3)),
            lv: shotData.level,
            el: shotData.isElectric ? 1 : 0,
            tf: shotData.targetFid || 0,
            c: Math.round(shotData.coins)
        });
    }

    function broadcastSkill(skillPayload) {
        if (isSoloMode || !channel || !myProfile) return;
        sendBroadcast('skill', {
            u: myProfile.id,
            nick: myProfile.nickname || 'Người Chơi',
            s: mySeat,
            ...skillPayload
        });
    }

    function broadcastFishSpawn(fishPayload) {
        if (isSoloMode || !isHost || !channel) return;
        sendBroadcast('fish_spawn', fishPayload);
    }

    function broadcastFishKill(killPayload) {
        if (isSoloMode || !isHost || !channel) return;
        sendBroadcast('fish_kill', killPayload);
    }

    function requestSpawnBoss() {
        if (isSoloMode || isHost) return false; // Host handles locally
        if (!channel || !myProfile) return false;
        sendBroadcast('req_boss', { u: myProfile.id, nick: myProfile.nickname || 'Người Chơi' });
        return true;
    }

    function stepPeersFrame() {
        peers.forEach((p) => {
            // Shortest angular interpolation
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
        await joinRoom(startRoom, 0);
    }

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
            if (!p) return;
            myProfile = { ...myProfile, ...p };
            trackMyPresence(false);
        },
        getPeers: () => peers,
        isHost: () => isHost,
        isSolo: () => isSoloMode,
        getMySeat: () => mySeat,
        getMyUserId: () => (myProfile ? myProfile.id : 'local'),
        getMyNickname: () => (myProfile ? (myProfile.nickname || 'Người Chơi') : 'Người Chơi'),
        getRoomCode: () => (isSoloMode ? 'SOLO' : currentRoom)
    };
})();
