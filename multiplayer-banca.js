/* Cyber Royal Arcade - Authoritative 4-Player Multiplayer Engine v10 (Bắn Cá)
   - Authoritative Seat & Sticky Host Allocation via Postgres RPC (`public.sync_banca_room`):
     guarantees PC, iPhone & Android ALWAYS see the exact same players & turrets (Seats 0..3).
   - Server Clock Synchronization (`getServerNowMs`): locks all devices to Postgres server time
     regardless of 30Hz/60Hz/120Hz/144Hz refresh rates or phone clock skew.
   - Dual-Path Ocean Sync: Fast Realtime WebSocket Broadcast (700ms world_state + instant spawn/hit/kill/shot)
     backed by Postgres Ocean Snapshot fallback every 2.5s so mobile networks never desync. */
(() => {
    'use strict';

    const MAX_SEATS = 4;
    const PUBLIC_ROOMS = ['PHONG-1', 'PHONG-2', 'PHONG-3', 'PHONG-4'];
    const SEAT_COLORS = ['#00f2fe', '#facc15', '#34d399', '#fb7185'];
    const SEAT_NAMES = [
        'GHẾ 1 (DƯỚI TRÁI)',
        'GHẾ 2 (DƯỚI PHẢI)',
        'GHẾ 3 (TRÊN TRÁI)',
        'GHẾ 4 (TRÊN PHẢI)'
    ];

    const CID_STORAGE_KEY = 'ARCADE_BANCA_CID_V10';
    function getOrCreateClientId() {
        try {
            const saved = sessionStorage.getItem(CID_STORAGE_KEY);
            if (saved && /^c_[a-z0-9_]{8,42}$/i.test(saved)) return saved;
        } catch (_) {}
        const fresh = 'c_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36).slice(-5);
        try {
            sessionStorage.setItem(CID_STORAGE_KEY, fresh);
        } catch (_) {}
        return fresh;
    }

    const myClientId = getOrCreateClientId();

    let myProfile = null;
    let currentRoom = 'PHONG-1';
    let isSoloMode = false;
    let mySeat = 0;
    let hostCid = null;
    let isHost = false;
    let roleConfirmed = false;
    let connState = 'connecting'; // 'connecting' | 'connected' | 'reconnecting' | 'solo'

    // Server clock offset: serverNowMs = performance.now() + serverClockOffset
    let serverClockOffset = Date.now() - performance.now();
    let hasClockCalibration = false;

    // Active Realtime channel & timers
    let channel = null;
    let isChannelSubscribed = false;
    let intentionalLeave = false;
    let roomGeneration = 0;

    let pgSyncTimer = null;
    let wsWorldTimer = null;
    let wsReconnectTimer = null;
    let syncInFlight = false;
    let syncQueued = false;
    let lastWsWorldSyncAt = 0;

    // Micro-batched Server-Authoritative Combat Queue (resolve_banca_shots)
    const combatQueue = [];
    let combatFlushTimer = null;
    let combatInFlight = null;
    const processedKillFids = new Set();

    // Remote teammates Map<cid, PeerState>
    const peers = new Map();
    const handlers = {};

    let lastAimSentAt = 0;
    let lastAimAngleSent = -999;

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

    function getServerNowMs() {
        return Math.round(performance.now() + serverClockOffset);
    }

    function calibrateServerClock(serverMs, rttMs = 0) {
        const sMs = Number(serverMs);
        if (!sMs || !isFinite(sMs)) return;
        const estimatedNow = sMs + Math.min(250, Math.max(0, rttMs * 0.5));
        const nextOffset = estimatedNow - performance.now();
        if (!hasClockCalibration || Math.abs(nextOffset - serverClockOffset) > 350) {
            serverClockOffset = nextOffset;
            hasClockCalibration = true;
        } else {
            serverClockOffset += (nextOffset - serverClockOffset) * 0.3;
        }
    }

    function getLocalCoins() {
        const raw = handlers.getLocalCoins ? handlers.getLocalCoins() : (myProfile?.coins || 0);
        return window.ArcadeCoins ? window.ArcadeCoins.clamp(raw) : Math.round(Number(raw) || 0);
    }

    function getLocalLevel() {
        return handlers.getLocalLevel ? handlers.getLocalLevel() : 5;
    }

    function getLocalAngle() {
        return handlers.getLocalAngle ? handlers.getLocalAngle() : (mySeat >= 2 ? Math.PI / 2 : -Math.PI / 2);
    }

    function sendBroadcast(event, payload) {
        if (!channel || !isChannelSubscribed || isSoloMode) return;
        channel.send({
            type: 'broadcast',
            event,
            payload
        }).catch(() => {});
    }

    function buildWakePayload() {
        return {
            cid: myClientId,
            uid: myProfile ? myProfile.id : myClientId,
            nick: myProfile ? (myProfile.nickname || 'Người Chơi') : 'Người Chơi',
            seat: mySeat,
            lv: getLocalLevel(),
            a: Number(getLocalAngle().toFixed(3)),
            c: getLocalCoins(),
            isHost
        };
    }

    function emitLocalRoomUpdate() {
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
                isHost: hostCid ? p.cid === hostCid : Boolean(p.isHost)
            });
        });
        list.sort((a, b) => a.seat - b.seat);

        if (handlers.onRoomState) {
            handlers.onRoomState({
                room: isSoloMode ? 'SOLO' : currentRoom,
                isSolo: isSoloMode,
                isHost,
                roleConfirmed,
                mySeat,
                connState,
                playerCount: list.length,
                maxSeats: MAX_SEATS,
                members: list
            });
        }
    }

    function applyAuthoritativeMembers(membersList, nextHostCid, nextMySeat) {
        const now = performance.now();
        const prevSeat = mySeat;
        const wasHost = isHost;
        const wasConfirmed = roleConfirmed;

        mySeat = typeof nextMySeat === 'number' ? nextMySeat : 0;
        hostCid = nextHostCid || myClientId;
        isHost = (hostCid === myClientId);
        roleConfirmed = true;

        const seenCids = new Set();
        if (Array.isArray(membersList)) {
            for (const m of membersList) {
                if (!m || !m.cid || m.cid === myClientId) continue;
                seenCids.add(m.cid);
                const seatNum = Math.max(0, Math.min(3, Number(m.seat) || 0));
                const defAngle = typeof m.a === 'number' ? m.a : (seatNum >= 2 ? Math.PI / 2 : -Math.PI / 2);
                const existing = peers.get(m.cid);

                if (!existing) {
                    peers.set(m.cid, {
                        cid: m.cid,
                        userId: m.uid || m.cid,
                        nickname: m.nick || 'Người Chơi',
                        coins: Number(m.coins) || 0,
                        level: Math.max(1, Math.min(5, Number(m.lv) || 5)),
                        seat: seatNum,
                        isHost: Boolean(m.is_host),
                        angle: defAngle,
                        targetAngle: defAngle,
                        recoil: 0,
                        muzzleFlash: 0,
                        electricFrames: 0,
                        lastWsAt: 0,
                        lastSeen: now
                    });
                } else {
                    const oldTop = existing.seat >= 2;
                    const newTop = seatNum >= 2;
                    existing.seat = seatNum;
                    existing.nickname = m.nick || existing.nickname;
                    existing.isHost = Boolean(m.is_host);
                    existing.lastSeen = now;
                    // Only overwrite aim/coins/level from DB if we haven't had a fresher <1.4s WebSocket packet
                    if (now - existing.lastWsAt > 1400) {
                        existing.coins = Number(m.coins) || 0;
                        existing.level = Math.max(1, Math.min(5, Number(m.lv) || existing.level));
                        if (typeof m.a === 'number') {
                            existing.targetAngle = m.a;
                            if (oldTop !== newTop) existing.angle = m.a;
                        }
                    } else if (oldTop !== newTop) {
                        existing.angle = defAngle;
                        existing.targetAngle = defAngle;
                    }
                }
            }
        }

        // Remove any peer no longer seated in Postgres
        for (const cid of Array.from(peers.keys())) {
            if (!seenCids.has(cid)) {
                peers.delete(cid);
            }
        }

        if ((!wasConfirmed || prevSeat !== mySeat) && handlers.onSeatChange) {
            handlers.onSeatChange(mySeat, isHost);
        }

        if (isHost && (!wasHost || !wasConfirmed)) {
            if (handlers.onHostReady) {
                handlers.onHostReady();
            }
            pushWorldStateOverWs();
        }

        emitLocalRoomUpdate();
    }

    async function pullPostgresRoomSync(includeHostSnapshot = false, autoOverflowIdx = 0, gen = roomGeneration) {
        if (isSoloMode || !myProfile || !window.ArcadeDB || intentionalLeave) return null;
        if (gen !== roomGeneration) return null;

        if (syncInFlight) {
            syncQueued = true;
            return null;
        }

        syncInFlight = true;
        try {
            const sb = window.ArcadeDB.getClient();
            let snapshotPayload = null;
            if (includeHostSnapshot && isHost && roleConfirmed && handlers.onRequestWorldSnapshot) {
                snapshotPayload = handlers.onRequestWorldSnapshot();
            }

            const t0 = performance.now();
            const { data, error } = await sb.rpc('sync_banca_room', {
                p_room: currentRoom,
                p_client_id: myClientId,
                p_turret_level: getLocalLevel(),
                p_turret_angle: Number(getLocalAngle().toFixed(3)),
                p_ocean_snapshot: snapshotPayload
            });
            const t1 = performance.now();

            if (gen !== roomGeneration || isSoloMode || intentionalLeave) return null;
            if (error) {
                console.warn('[BancaMultiplayer] sync_banca_room error:', error);
                if (window.ArcadeDB && window.ArcadeDB.maybeHandleDeletedRpcError) {
                    window.ArcadeDB.maybeHandleDeletedRpcError(error);
                }
                return null;
            }
            if (!data) return null;

            calibrateServerClock(data.server_ms, t1 - t0);

            if (data.room_full) {
                const pubIdx = PUBLIC_ROOMS.indexOf(currentRoom);
                if (pubIdx !== -1 && autoOverflowIdx < PUBLIC_ROOMS.length - 1) {
                    const nextRoom = PUBLIC_ROOMS[(pubIdx + 1) % PUBLIC_ROOMS.length];
                    setTimeout(() => joinRoom(nextRoom, autoOverflowIdx + 1), 10);
                } else {
                    if (handlers.onRoomFull) handlers.onRoomFull(currentRoom);
                    setTimeout(() => joinRoom('SOLO', 0), 10);
                }
                return data;
            }

            if (connState === 'connecting') {
                connState = 'connected';
            }

            applyAuthoritativeMembers(data.members, data.host_cid, data.my_seat);

            // Apply Postgres ocean snapshot immediately on join OR whenever WS broadcast hasn't updated in >1.3s
            if (!data.is_host && data.snapshot && handlers.onWorldSync) {
                const wsAge = performance.now() - lastWsWorldSyncAt;
                if (lastWsWorldSyncAt === 0 || wsAge > 1300) {
                    handlers.onWorldSync(data.snapshot, Number(data.snapshot_ms) || getServerNowMs());
                }
            }

            return data;
        } catch (err) {
            console.warn('[BancaMultiplayer] pullPostgresRoomSync exception:', err);
            return null;
        } finally {
            syncInFlight = false;
            if (syncQueued && !isSoloMode && !intentionalLeave && gen === roomGeneration) {
                syncQueued = false;
                setTimeout(() => pullPostgresRoomSync(isHost, 0, gen), 120);
            }
        }
    }

    function pushWorldStateOverWs() {
        if (isSoloMode || !isHost || !roleConfirmed || !isChannelSubscribed) return;
        if (!handlers.onRequestWorldSnapshot) return;
        const snap = handlers.onRequestWorldSnapshot();
        if (!snap) return;
        snap.hcid = myClientId;
        snap.ms = getServerNowMs();
        sendBroadcast('world_state', snap);
    }

    async function flushServerCombatQueue() {
        if (combatFlushTimer) {
            clearTimeout(combatFlushTimer);
            combatFlushTimer = null;
        }
        if (combatInFlight) {
            try { await combatInFlight; } catch (_) {}
        }
        if (combatQueue.length === 0 || !window.ArcadeDB || !myProfile) return null;

        const batch = combatQueue.splice(0, 20);
        let localWagerSum = 0;
        const cleanEvents = batch.map((item) => {
            localWagerSum += Number(item._localWager) || 0;
            const copy = { ...item };
            delete copy._localWager;
            return copy;
        });

        const activeRoomCode = isSoloMode ? 'SOLO' : currentRoom;
        const activeNick = myProfile.nickname || 'Người Chơi';

        combatInFlight = (async () => {
            try {
                const sb = window.ArcadeDB.getClient();
                const { data, error } = await sb.rpc('resolve_banca_shots', {
                    p_room: activeRoomCode,
                    p_client_id: myClientId,
                    p_nickname: activeNick,
                    p_events: cleanEvents
                });
                if (error) throw error;

                if (data) {
                    if (handlers.onServerCombatResolved) {
                        handlers.onServerCombatResolved(data, localWagerSum);
                    }
                    // Đồng bộ tức thì kết quả cá chết & HP từ Server xuống toàn bộ đồng đội trong phòng
                    if (!isSoloMode && isChannelSubscribed) {
                        if (Array.isArray(data.kills) && data.kills.length > 0) {
                            sendBroadcast('server_kills', {
                                cid: myClientId,
                                kills: data.kills
                            });
                        }
                        if (Array.isArray(data.hp_sync) && data.hp_sync.length > 0) {
                            sendBroadcast('server_hp_sync', {
                                cid: myClientId,
                                list: data.hp_sync
                            });
                        }
                    }
                }
                return data;
            } catch (err) {
                console.warn('[BancaMultiplayer] resolve_banca_shots error:', err);
                if (window.ArcadeDB && window.ArcadeDB.maybeHandleDeletedRpcError) {
                    window.ArcadeDB.maybeHandleDeletedRpcError(err);
                }
                if (handlers.onServerCombatError) {
                    handlers.onServerCombatError(err, localWagerSum);
                }
                return null;
            } finally {
                combatInFlight = null;
                if (combatQueue.length > 0 && !combatFlushTimer) {
                    combatFlushTimer = setTimeout(flushServerCombatQueue, 75);
                }
            }
        })();

        return combatInFlight;
    }

    function queueServerCombatEvent(ev, immediate = false) {
        if (!ev) return;
        combatQueue.push(ev);
        if (immediate || combatQueue.length >= 10) {
            flushServerCombatQueue();
            return;
        }
        if (!combatFlushTimer) {
            combatFlushTimer = setTimeout(flushServerCombatQueue, 85);
        }
    }

    function markKillProcessedOnce(fid) {
        if (!fid) return false;
        if (processedKillFids.has(fid)) return false;
        processedKillFids.add(fid);
        if (processedKillFids.size > 400) {
            const first = processedKillFids.values().next().value;
            processedKillFids.delete(first);
        }
        return true;
    }

    function clearTimersAndSocket() {
        isChannelSubscribed = false;
        if (pgSyncTimer) {
            clearInterval(pgSyncTimer);
            pgSyncTimer = null;
        }
        if (wsWorldTimer) {
            clearInterval(wsWorldTimer);
            wsWorldTimer = null;
        }
        if (wsReconnectTimer) {
            clearTimeout(wsReconnectTimer);
            wsReconnectTimer = null;
        }
        if (combatFlushTimer) {
            clearTimeout(combatFlushTimer);
            combatFlushTimer = null;
        }

        if (channel && window.ArcadeDB) {
            const oldCh = channel;
            channel = null;
            try {
                window.ArcadeDB.getClient().removeChannel(oldCh);
            } catch (_) {}
        }
        channel = null;
    }

    async function leaveChannel(notifyServer = true) {
        try {
            await flushServerCombatQueue();
        } catch (_) {}
        intentionalLeave = true;
        roomGeneration++;
        if (notifyServer && channel && isChannelSubscribed && !isSoloMode) {
            sendBroadcast('seat_leave', { cid: myClientId });
        }
        clearTimersAndSocket();
        peers.clear();

        if (notifyServer && myProfile && window.ArcadeDB && !isSoloMode) {
            try {
                await window.ArcadeDB.getClient().rpc('leave_banca_room', {
                    p_client_id: myClientId
                });
            } catch (_) {}
        }
    }

    function connectRealtimeBroadcastSocket(gen) {
        if (isSoloMode || intentionalLeave || gen !== roomGeneration || !window.ArcadeDB) return;

        if (channel) {
            const oldCh = channel;
            channel = null;
            isChannelSubscribed = false;
            try { window.ArcadeDB.getClient().removeChannel(oldCh); } catch (_) {}
        }

        const sb = window.ArcadeDB.getClient();
        const activeChannel = sb.channel('banca-v10-' + currentRoom, {
            config: {
                broadcast: { self: false, ack: false }
            }
        });
        channel = activeChannel;

        activeChannel
            .on('broadcast', { event: 'seat_wake' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                // Optimistically add peer turret in <50ms if seat is free, then confirm via Postgres
                if (typeof payload.seat === 'number' && payload.seat !== mySeat && !peers.has(payload.cid)) {
                    const seatUsed = Array.from(peers.values()).some((p) => p.seat === payload.seat);
                    if (!seatUsed) {
                        const defA = typeof payload.a === 'number' ? payload.a : (payload.seat >= 2 ? Math.PI / 2 : -Math.PI / 2);
                        peers.set(payload.cid, {
                            cid: payload.cid,
                            userId: payload.uid || payload.cid,
                            nickname: payload.nick || 'Người Chơi',
                            coins: Number(payload.c) || 0,
                            level: Math.max(1, Math.min(5, Number(payload.lv) || 5)),
                            seat: payload.seat,
                            isHost: Boolean(payload.isHost),
                            angle: defA,
                            targetAngle: defA,
                            recoil: 0,
                            muzzleFlash: 0,
                            electricFrames: 0,
                            lastWsAt: performance.now(),
                            lastSeen: performance.now()
                        });
                        emitLocalRoomUpdate();
                    }
                }
                pullPostgresRoomSync(isHost, 0, gen);
                if (isHost && roleConfirmed) {
                    pushWorldStateOverWs();
                }
            })
            .on('broadcast', { event: 'seat_leave' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || !payload.cid) return;
                if (peers.delete(payload.cid)) {
                    emitLocalRoomUpdate();
                }
                pullPostgresRoomSync(isHost, 0, gen);
            })
            .on('broadcast', { event: 'world_state' }, ({ payload }) => {
                if (channel !== activeChannel || !payload) return;
                if (payload.ms) calibrateServerClock(payload.ms, 20);
                if (!isHost && roleConfirmed && handlers.onWorldSync) {
                    lastWsWorldSyncAt = performance.now();
                    handlers.onWorldSync(payload, payload.ms || getServerNowMs());
                }
            })
            .on('broadcast', { event: 'fish_spawn' }, ({ payload }) => {
                if (channel !== activeChannel || !payload) return;
                if (!isHost && roleConfirmed && handlers.onRemoteFishSpawn) {
                    handlers.onRemoteFishSpawn(payload);
                }
            })
            .on('broadcast', { event: 'server_kills' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || !Array.isArray(payload.kills)) return;
                if (handlers.onRemoteServerKills) {
                    handlers.onRemoteServerKills(payload.kills);
                }
            })
            .on('broadcast', { event: 'server_hp_sync' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || !Array.isArray(payload.list)) return;
                if (handlers.onRemoteServerHpSync) {
                    handlers.onRemoteServerHpSync(payload.list);
                }
            })
            .on('broadcast', { event: 'fish_kill' }, ({ payload }) => {
                if (channel !== activeChannel || !payload) return;
                if (handlers.onRemoteFishKill) {
                    handlers.onRemoteFishKill(payload);
                }
            })
            .on('broadcast', { event: 'aim' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                const p = peers.get(payload.cid);
                if (p) {
                    p.targetAngle = payload.a;
                    if (payload.lv) p.level = payload.lv;
                    if (typeof payload.c === 'number') p.coins = payload.c;
                    p.lastWsAt = performance.now();
                    p.lastSeen = p.lastWsAt;
                } else {
                    pullPostgresRoomSync(false, 0, gen);
                }
            })
            .on('broadcast', { event: 'shot' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                const p = peers.get(payload.cid);
                if (p) {
                    p.angle = payload.a;
                    p.targetAngle = payload.a;
                    if (payload.lv) p.level = payload.lv;
                    if (typeof payload.c === 'number') p.coins = payload.c;
                    p.recoil = 18;
                    p.muzzleFlash = 1.0;
                    p.lastWsAt = performance.now();
                    p.lastSeen = p.lastWsAt;
                } else {
                    pullPostgresRoomSync(false, 0, gen);
                }
                if (handlers.onRemoteShot) {
                    handlers.onRemoteShot(payload, p);
                }
            })
            .on('broadcast', { event: 'skill' }, ({ payload }) => {
                if (channel !== activeChannel || !payload || payload.cid === myClientId) return;
                const p = peers.get(payload.cid);
                if (p) {
                    p.lastWsAt = performance.now();
                    p.lastSeen = p.lastWsAt;
                    if (payload.type === 'electric') p.electricFrames = 1200;
                }
                if (handlers.onRemoteSkill) {
                    handlers.onRemoteSkill(payload, p);
                }
            })
            .on('broadcast', { event: 'req_boss' }, ({ payload }) => {
                if (channel !== activeChannel || !isHost || !roleConfirmed) return;
                if (handlers.onHostSpawnBossRequest) {
                    handlers.onHostSpawnBossRequest(payload);
                }
            })
            .subscribe((status) => {
                if (channel !== activeChannel || gen !== roomGeneration) return;
                if (status === 'SUBSCRIBED') {
                    isChannelSubscribed = true;
                    connState = 'connected';
                    emitLocalRoomUpdate();

                    // Announce wake so all room peers immediately refresh seats & Host sends live ocean
                    sendBroadcast('seat_wake', buildWakePayload());
                    setTimeout(() => {
                        if (channel === activeChannel && isChannelSubscribed && gen === roomGeneration) {
                            sendBroadcast('seat_wake', buildWakePayload());
                            if (isHost && roleConfirmed) pushWorldStateOverWs();
                        }
                    }, 480);
                } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                    isChannelSubscribed = false;
                    if (!intentionalLeave && !isSoloMode && gen === roomGeneration && !wsReconnectTimer) {
                        wsReconnectTimer = setTimeout(() => {
                            wsReconnectTimer = null;
                            connectRealtimeBroadcastSocket(gen);
                        }, 1500);
                    }
                }
            });
    }

    async function joinRoom(roomCode, autoOverflowIdx = 0) {
        const previousRoom = currentRoom;
        const wasOnline = !isSoloMode && roleConfirmed;

        intentionalLeave = true;
        const gen = ++roomGeneration;
        if (wasOnline && channel && isChannelSubscribed) {
            sendBroadcast('seat_leave', { cid: myClientId });
        }
        clearTimersAndSocket();
        peers.clear();

        if (wasOnline && previousRoom !== roomCode && window.ArcadeDB && myProfile) {
            try {
                await window.ArcadeDB.getClient().rpc('leave_banca_room', {
                    p_client_id: myClientId
                });
            } catch (_) {}
        }

        intentionalLeave = false;
        lastWsWorldSyncAt = 0;
        processedKillFids.clear();

        if (!myProfile || roomCode === 'SOLO') {
            isSoloMode = true;
            currentRoom = 'SOLO';
            connState = 'solo';
            mySeat = 0;
            hostCid = myClientId;
            isHost = true;
            roleConfirmed = true;
            if (handlers.onRoomResetWorld) handlers.onRoomResetWorld(true);
            if (handlers.onSeatChange) handlers.onSeatChange(0, true);
            if (handlers.onHostReady) handlers.onHostReady();
            emitLocalRoomUpdate();
            return;
        }

        isSoloMode = false;
        currentRoom = sanitizeRoomCode(roomCode);
        connState = 'connecting';
        mySeat = 0;
        hostCid = null;
        isHost = false;
        roleConfirmed = false;

        if (handlers.onRoomResetWorld) {
            handlers.onRoomResetWorld(false);
        }
        emitLocalRoomUpdate();

        // Ensure latest session token is attached before opening RPC & Realtime socket
        try {
            await window.ArcadeDB.getSession();
        } catch (_) {}
        if (gen !== roomGeneration) return;

        // 1. Authoritative Postgres Seat & Snapshot Sync FIRST (0ms turret & ocean hydration!)
        const initialData = await pullPostgresRoomSync(false, autoOverflowIdx, gen);
        if (gen !== roomGeneration || isSoloMode || (initialData && initialData.room_full)) {
            return;
        }

        // 2. Connect fast Realtime Broadcast socket
        connectRealtimeBroadcastSocket(gen);

        // 3. Fast Host -> Guest ocean broadcast every 700ms over WebSocket
        wsWorldTimer = setInterval(() => {
            if (document.hidden || isSoloMode || intentionalLeave || gen !== roomGeneration) return;
            if (isHost && roleConfirmed && isChannelSubscribed) {
                pushWorldStateOverWs();
            }
        }, 700);

        // 4. Authoritative Postgres seat heartbeat + snapshot backup every 2.4s
        pgSyncTimer = setInterval(() => {
            if (isSoloMode || intentionalLeave || gen !== roomGeneration) return;
            pullPostgresRoomSync(isHost, 0, gen);
        }, 2400);

        // Push Host's initial freshly-seeded ocean snapshot to Postgres right after seeding
        if (isHost && roleConfirmed) {
            setTimeout(() => {
                if (gen === roomGeneration && isHost && !isSoloMode) {
                    pullPostgresRoomSync(true, 0, gen);
                    pushWorldStateOverWs();
                }
            }, 320);
        }
    }

    function broadcastAim(angle, level, coins) {
        if (isSoloMode || !isChannelSubscribed || !myProfile) return;
        const now = performance.now();
        if (now - lastAimSentAt < 115) return;
        if (Math.abs(angle - lastAimAngleSent) < 0.028) return;
        lastAimSentAt = now;
        lastAimAngleSent = angle;
        sendBroadcast('aim', {
            cid: myClientId,
            s: mySeat,
            a: Number(angle.toFixed(3)),
            lv: level,
            c: window.ArcadeCoins ? window.ArcadeCoins.clamp(coins) : Math.round(coins)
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
            s: mySeat,
            a: Number(shotData.angle.toFixed(3)),
            lv: shotData.level,
            el: shotData.isElectric ? 1 : 0,
            tf: shotData.targetFid || 0,
            c: window.ArcadeCoins ? window.ArcadeCoins.clamp(shotData.coins) : Math.round(shotData.coins)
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
        if (isSoloMode || !isHost || !roleConfirmed || !isChannelSubscribed) return;
        sendBroadcast('fish_spawn', fishPayload);
    }

    function broadcastFishKill(killPayload) {
        if (isSoloMode || !isHost || !roleConfirmed || !isChannelSubscribed) return;
        sendBroadcast('fish_kill', killPayload);
    }

    function requestSpawnBoss() {
        if (isSoloMode || isHost) return false;
        if (!isChannelSubscribed || !myProfile) return false;
        sendBroadcast('req_boss', {
            cid: myClientId,
            u: myProfile.id,
            nick: myProfile.nickname || 'Người Chơi'
        });
        return true;
    }

    function stepPeersFrame(step60 = 1) {
        const blend = Math.min(0.75, 0.32 * step60);
        const recoilDecay = Math.pow(0.82, step60);
        const flashDecay = Math.pow(0.78, step60);
        peers.forEach((p) => {
            let diff = p.targetAngle - p.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            p.angle += diff * blend;
            p.recoil *= recoilDecay;
            p.muzzleFlash *= flashDecay;
            if (p.electricFrames > 0) p.electricFrames = Math.max(0, p.electricFrames - step60);
        });
    }

    async function init(profile, callbacks) {
        myProfile = profile;
        Object.assign(handlers, callbacks || {});
        const startRoom = getInitialRoomFromUrl();
        await joinRoom(startRoom, 0);
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && myProfile && !isSoloMode && !intentionalLeave) {
            pullPostgresRoomSync(isHost, 0, roomGeneration);
            if (!isChannelSubscribed) {
                connectRealtimeBroadcastSocket(roomGeneration);
            }
        }
    });

    window.addEventListener('pagehide', () => {
        leaveChannel(true);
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
        queueServerCombatEvent,
        flushServerCombatQueue,
        markKillProcessedOnce,
        pushWorldStateOverWs,
        requestSpawnBoss,
        stepPeersFrame,
        getServerNowMs,
        updateMyProfile: (p) => {
            if (!p) return;
            myProfile = { ...myProfile, ...p };
        },
        getPeers: () => peers,
        isHost: () => isHost,
        isRoleConfirmed: () => roleConfirmed,
        isSolo: () => isSoloMode,
        getMySeat: () => mySeat,
        getMyClientId: () => myClientId,
        getMyUserId: () => (myProfile ? myProfile.id : 'local'),
        getMyNickname: () => (myProfile ? (myProfile.nickname || 'Người Chơi') : 'Người Chơi'),
        getRoomCode: () => (isSoloMode ? 'SOLO' : currentRoom)
    };
})();
