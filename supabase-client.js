/* Cyber Royal Arcade - Shared Supabase Auth, Profile & Realtime Wallet Client */
(() => {
    'use strict';

    const SUPABASE_URL = 'https://fakycdqrjnleuzefatvy.supabase.co';
    const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_DQ9mHsX1HeN6hBOsg3sDKg_Lyh2HsXE';

    const WALLET_KEY = 'ARCADE_WALLET_COINS';
    const PROFILE_KEY = 'ARCADE_PLAYER_PROFILE';

    const listeners = new Set();
    let client = null;
    let currentUser = null;
    let currentProfile = null;
    let realtimeChannel = null;

    let pendingDelta = 0;
    let pendingReason = 'game';
    let flushTimer = null;
    let flushInFlight = null;

    async function syncRealtimeToken(sb, session) {
        if (sb && sb.realtime && session && session.access_token) {
            try {
                await sb.realtime.setAuth(session.access_token);
            } catch (_) {}
        }
    }

    function getClient() {
        if (client) return client;
        if (!window.supabase || typeof window.supabase.createClient !== 'function') {
            throw new Error('Không thể tải thư viện Supabase SDK. Vui lòng kiểm tra kết nối mạng.');
        }
        client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            },
            realtime: {
                params: {
                    eventsPerSecond: 20
                }
            }
        });
        client.auth.onAuthStateChange((_event, session) => {
            currentUser = session ? session.user : null;
            syncRealtimeToken(client, session);
        });
        return client;
    }

    function persistLocalCache(profile) {
        if (!profile) return;
        const effectiveCoins = Math.max(0, Math.round((Number(profile.coins) || 0) + pendingDelta));
        try {
            localStorage.setItem(WALLET_KEY, String(effectiveCoins));
            localStorage.setItem(PROFILE_KEY, JSON.stringify({
                id: profile.id,
                email: profile.email || '',
                nickname: profile.nickname || 'Người Chơi',
                role: profile.role || 'user',
                coins: effectiveCoins,
                freeze_qty: Number(profile.freeze_qty) || 0,
                laser_qty: Number(profile.laser_qty) || 0,
                electric_qty: Number(profile.electric_qty) || 0,
                updatedAt: Date.now()
            }));
        } catch (_) {}
    }

    function notifyListeners(source = 'sync') {
        if (!currentProfile) return;
        const snapshot = {
            ...currentProfile,
            coins: Math.max(0, Math.round((Number(currentProfile.coins) || 0) + pendingDelta))
        };
        listeners.forEach((fn) => {
            try { fn(snapshot, source); } catch (_) {}
        });
    }

    function translateAuthError(error) {
        const msg = String(error?.message || error || '').toLowerCase();
        if (msg.includes('invalid login credentials')) return 'Sai email hoặc mật khẩu. Vui lòng kiểm tra lại.';
        if (msg.includes('email not confirmed')) return 'Tài khoản chưa xác nhận email. Vui lòng mở hộp thư Gmail để bấm link xác nhận.';
        if (msg.includes('user already registered') || msg.includes('already been registered')) return 'Email này đã được đăng ký. Hãy chuyển sang tab Đăng nhập.';
        if (msg.includes('password should be at least')) return 'Mật khẩu phải có ít nhất 6 ký tự.';
        if (msg.includes('unable to validate email') || msg.includes('invalid format')) return 'Địa chỉ email không hợp lệ.';
        if (msg.includes('rate limit') || msg.includes('too many requests')) return 'Bạn thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.';
        if (msg.includes('network') || msg.includes('fetch')) return 'Lỗi kết nối mạng tới máy chủ Supabase.';
        return error?.message || 'Đã xảy ra lỗi. Vui lòng thử lại.';
    }

    async function getSession() {
        const sb = getClient();
        const { data, error } = await sb.auth.getSession();
        if (error) throw error;
        currentUser = data.session ? data.session.user : null;
        await syncRealtimeToken(sb, data.session);
        return { session: data.session, user: currentUser };
    }

    async function loadProfile() {
        const sb = getClient();
        const { user } = await getSession();
        if (!user) {
            currentProfile = null;
            return null;
        }

        const { data, error } = await sb
            .from('players')
            .select('id, email, nickname, role, coins, freeze_qty, laser_qty, electric_qty, updated_at')
            .eq('id', user.id)
            .single();

        if (error) throw error;

        currentProfile = {
            ...data,
            coins: Number(data.coins) || 0,
            freeze_qty: Number(data.freeze_qty) || 0,
            laser_qty: Number(data.laser_qty) || 0,
            electric_qty: Number(data.electric_qty) || 0
        };
        persistLocalCache(currentProfile);
        notifyListeners('load');
        return { ...currentProfile };
    }

    function startRealtime(userId) {
        if (!userId) return;
        const sb = getClient();
        if (realtimeChannel) {
            try { sb.removeChannel(realtimeChannel); } catch (_) {}
            realtimeChannel = null;
        }
        realtimeChannel = sb
            .channel('player-profile-' + userId)
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'players',
                    filter: 'id=eq.' + userId
                },
                (payload) => {
                    if (!payload || !payload.new) return;
                    currentProfile = {
                        ...currentProfile,
                        ...payload.new,
                        coins: Number(payload.new.coins) || 0,
                        freeze_qty: Number(payload.new.freeze_qty) || 0,
                        laser_qty: Number(payload.new.laser_qty) || 0,
                        electric_qty: Number(payload.new.electric_qty) || 0
                    };
                    persistLocalCache(currentProfile);
                    notifyListeners('realtime');
                }
            )
            .subscribe();
    }

    async function requireAuth(redirectUrl = 'index.html') {
        try {
            const { session, user } = await getSession();
            if (!session || !user) {
                window.location.replace(redirectUrl);
                return null;
            }
            await syncRealtimeToken(getClient(), session);
            const profile = await loadProfile();
            startRealtime(user.id);
            return profile;
        } catch (err) {
            console.error('[ArcadeDB] requireAuth error:', err);
            window.location.replace(redirectUrl);
            return null;
        }
    }

    async function signUp(email, password, nickname) {
        const sb = getClient();
        const cleanNick = String(nickname || '').trim().slice(0, 18) || 'Người Chơi';
        const redirectTo = window.location.origin + window.location.pathname;
        const { data, error } = await sb.auth.signUp({
            email: String(email || '').trim(),
            password: String(password || ''),
            options: {
                data: { nickname: cleanNick },
                emailRedirectTo: redirectTo
            }
        });
        if (error) throw error;
        if (data.session && data.user) {
            currentUser = data.user;
            syncRealtimeToken(sb, data.session);
            await loadProfile();
            startRealtime(data.user.id);
        }
        return data;
    }

    async function signIn(email, password) {
        const sb = getClient();
        const { data, error } = await sb.auth.signInWithPassword({
            email: String(email || '').trim(),
            password: String(password || '')
        });
        if (error) throw error;
        currentUser = data.user;
        syncRealtimeToken(sb, data.session);
        await loadProfile();
        startRealtime(data.user.id);
        return data;
    }

    async function signOut() {
        await flushCoinDelta();
        const sb = getClient();
        if (realtimeChannel) {
            try { sb.removeChannel(realtimeChannel); } catch (_) {}
            realtimeChannel = null;
        }
        currentUser = null;
        currentProfile = null;
        pendingDelta = 0;
        const { error } = await sb.auth.signOut();
        if (error) throw error;
    }

    async function updateNickname(nextNickname) {
        const sb = getClient();
        if (!currentUser) {
            await getSession();
        }
        if (!currentUser) throw new Error('Chưa đăng nhập.');
        const clean = String(nextNickname || '').trim().slice(0, 18) || 'Người Chơi';
        const { data, error } = await sb
            .from('players')
            .update({ nickname: clean })
            .eq('id', currentUser.id)
            .select('id, email, nickname, role, coins, freeze_qty, laser_qty, electric_qty, updated_at')
            .single();
        if (error) throw error;
        currentProfile = {
            ...data,
            coins: Number(data.coins) || 0,
            freeze_qty: Number(data.freeze_qty) || 0,
            laser_qty: Number(data.laser_qty) || 0,
            electric_qty: Number(data.electric_qty) || 0
        };
        persistLocalCache(currentProfile);
        notifyListeners('nickname');
        return { ...currentProfile };
    }

    function isTransientNetworkError(err) {
        const code = String(err?.code || '');
        // Do NOT infinitely retry permanent Postgres business/permission errors
        if (code === '22023' || code === '42501' || code === 'P0001' || code === 'P0002') {
            return false;
        }
        const msg = String(err?.message || err || '').toLowerCase();
        return msg.includes('fetch') || msg.includes('network') || msg.includes('timeout') || !code;
    }

    async function flushCoinDelta() {
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
        }
        if (flushInFlight) {
            await flushInFlight;
        }
        if (!pendingDelta) return currentProfile ? currentProfile.coins : null;
        if (!currentUser) {
            try { await getSession(); } catch (_) {}
        }
        if (!currentUser) return null;

        const deltaToSend = pendingDelta;
        const reasonToSend = pendingReason;
        pendingDelta = 0;
        pendingReason = 'game';

        const sb = getClient();
        flushInFlight = (async () => {
            try {
                const { data, error } = await sb.rpc('apply_coin_delta', {
                    p_delta: deltaToSend,
                    p_reason: reasonToSend
                });
                if (error) throw error;
                if (currentProfile && typeof data !== 'undefined' && data !== null) {
                    currentProfile.coins = Math.max(0, Number(data) || 0);
                    persistLocalCache(currentProfile);
                    notifyListeners('flush');
                }
                return currentProfile ? currentProfile.coins : Number(data);
            } catch (err) {
                console.warn('[ArcadeDB] flushCoinDelta failed:', err);
                if (isTransientNetworkError(err)) {
                    pendingDelta += deltaToSend;
                } else {
                    // Permanent DB rejection -> resync true DB balance so UI never shows fake coins
                    loadProfile().catch(() => {});
                }
                return null;
            } finally {
                flushInFlight = null;
                if (pendingDelta !== 0) {
                    scheduleFlush(1200);
                }
            }
        })();

        return flushInFlight;
    }

    /**
     * Strictly commits an immediate coin transaction to Postgres and returns the new verified DB balance.
     * Throws if offline or rejected by DB (used by Đỏ Đen so bets/All-In are 100% committed before spinning).
     */
    async function commitImmediateDelta(delta, reason = 'game') {
        const d = Math.round(Number(delta) || 0);
        await flushCoinDelta();
        if (!currentUser) {
            await getSession();
        }
        if (!currentUser) {
            throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        }
        if (d === 0) {
            return currentProfile ? currentProfile.coins : 0;
        }
        const sb = getClient();
        const { data, error } = await sb.rpc('apply_coin_delta', {
            p_delta: d,
            p_reason: reason
        });
        if (error) throw error;
        const verifiedCoins = Math.max(0, Number(data) || 0);
        if (currentProfile) {
            currentProfile.coins = verifiedCoins;
            persistLocalCache(currentProfile);
            notifyListeners('commit');
        } else {
            try { localStorage.setItem(WALLET_KEY, String(verifiedCoins)); } catch (_) {}
        }
        return verifiedCoins;
    }

    function scheduleFlush(delayMs = 750) {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => {
            flushTimer = null;
            flushCoinDelta();
        }, delayMs);
    }

    function queueCoinDelta(delta, reason = 'game', immediate = false) {
        const d = Math.round(Number(delta) || 0);
        if (!d) return Promise.resolve(currentProfile ? currentProfile.coins : null);
        pendingDelta += d;
        if (reason === 'free_topup' && pendingDelta > 0 && pendingDelta <= 2000) {
            pendingReason = 'free_topup';
        } else {
            pendingReason = 'game';
        }
        if (currentProfile) {
            persistLocalCache(currentProfile);
        }
        if (immediate) {
            return flushCoinDelta();
        }
        scheduleFlush(750);
        return Promise.resolve(null);
    }

    async function consumeSkillItem(skillId) {
        const sb = getClient();
        if (!currentUser) {
            await getSession();
        }
        if (!currentUser) return { consumed: false, remaining: 0 };
        const { data, error } = await sb.rpc('consume_skill_item', { p_skill: skillId });
        if (error) {
            console.warn('[ArcadeDB] consumeSkillItem failed:', error);
            return { consumed: false, remaining: 0 };
        }
        const colMap = { freeze: 'freeze_qty', laser: 'laser_qty', electric: 'electric_qty' };
        const col = colMap[skillId];
        if (currentProfile && col && data && typeof data.remaining === 'number') {
            currentProfile[col] = Math.max(0, data.remaining);
            persistLocalCache(currentProfile);
            notifyListeners('skill');
        }
        return data || { consumed: false, remaining: 0 };
    }

    function subscribeProfile(callback) {
        if (typeof callback !== 'function') return () => {};
        listeners.add(callback);
        return () => listeners.delete(callback);
    }

    window.addEventListener('pagehide', () => {
        if (pendingDelta !== 0) flushCoinDelta();
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && pendingDelta !== 0) flushCoinDelta();
    });

    window.ArcadeDB = {
        url: SUPABASE_URL,
        publishableKey: SUPABASE_PUBLISHABLE_KEY,
        getClient,
        getSession,
        loadProfile,
        requireAuth,
        signUp,
        signIn,
        signOut,
        updateNickname,
        queueCoinDelta,
        commitImmediateDelta,
        flushCoinDelta,
        consumeSkillItem,
        subscribeProfile,
        translateAuthError,
        getProfile: () => (currentProfile ? {
            ...currentProfile,
            coins: Math.max(0, Math.round((Number(currentProfile.coins) || 0) + pendingDelta))
        } : null)
    };
})();
