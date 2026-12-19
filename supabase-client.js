/* Cyber Royal Arcade - Shared Supabase Auth, Profile, Realtime Wallet & Coin Unit System (v11) */
(() => {
    'use strict';

    const SUPABASE_URL = 'https://fakycdqrjnleuzefatvy.supabase.co';
    const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_DQ9mHsX1HeN6hBOsg3sDKg_Lyh2HsXE';

    const WALLET_KEY = 'ARCADE_WALLET_COINS';
    const PROFILE_KEY = 'ARCADE_PLAYER_PROFILE';

    // =========================================================================
    // HỆ THỐNG ĐƠN VỊ XU CHUẨN GAME BẮN CÁ (K / M / B / T / Qa / Qi / Sx / Sp / Oc)
    // Giới hạn lưu trữ: tối đa 999 Oc (10^30 - 1), tương thích numeric(36, 0) trên Postgres
    // =========================================================================
    const MAX_COINS_STR = '999999999999999999999999999999'; // 999 Oc
    const MAX_COINS_NUM = 9.99999999999999e29;

    const COIN_TIERS = [
        { sym: 'Oc', val: 1e27, vi: 'tỷ tỷ tỷ' },
        { sym: 'Sp', val: 1e24, vi: 'triệu tỷ tỷ' },
        { sym: 'Sx', val: 1e21, vi: 'nghìn tỷ tỷ' },
        { sym: 'Qi', val: 1e18, vi: 'tỷ tỷ' },
        { sym: 'Qa', val: 1e15, vi: 'triệu tỷ' },
        { sym: 'T',  val: 1e12, vi: 'nghìn tỷ' },
        { sym: 'B',  val: 1e9,  vi: 'tỷ' },
        { sym: 'M',  val: 1e6,  vi: 'triệu' },
        { sym: 'K',  val: 1e3,  vi: 'nghìn' }
    ];

    const UNIT_MULT_MAP = {
        '': 1,
        'xu': 1,
        'k': 1e3,
        'nghin': 1e3,
        'm': 1e6,
        'tr': 1e6,
        'trieu': 1e6,
        'b': 1e9,
        'ty': 1e9,
        't': 1e12,
        'qa': 1e15,
        'qi': 1e18,
        'sx': 1e21,
        'sp': 1e24,
        'oc': 1e27
    };

    function clampCoins(val) {
        if (val === null || val === undefined || val === '') return 0;
        const n = typeof val === 'bigint' ? Number(val) : Number(val);
        if (!isFinite(n) || isNaN(n) || n <= 0) return 0;
        if (n >= MAX_COINS_NUM) return MAX_COINS_NUM;
        return n >= 1e15 ? Math.floor(n) : Math.round(n);
    }

    function toDbIntString(val) {
        if (typeof val === 'bigint') {
            return val.toString();
        }
        const n = Number(val);
        if (!isFinite(n) || isNaN(n) || n === 0) return '0';
        const sign = n < 0 ? '-' : '';
        const abs = Math.abs(n);
        if (abs >= 1e30) return sign + MAX_COINS_STR;
        const whole = abs >= 1e15 ? Math.floor(abs) : Math.round(abs);
        try {
            return sign + BigInt(whole).toString();
        } catch (_) {
            return sign + whole.toFixed(0);
        }
    }

    function formatCoins(val, opts = {}) {
        const raw = Number(val);
        if (!isFinite(raw) || isNaN(raw)) return '0';
        const sign = raw < 0 ? '-' : '';
        const abs = Math.abs(raw);
        const compactFrom = typeof opts.compactFrom === 'number' ? opts.compactFrom : 10000;

        if (abs < compactFrom) {
            return sign + Math.round(abs).toLocaleString('vi-VN');
        }

        for (let i = 0; i < COIN_TIERS.length; i++) {
            const tier = COIN_TIERS[i];
            if (abs >= tier.val) {
                const scaled = abs / tier.val;
                // Làm tròn xuống 2 chữ số thập phân để không hiển thị quá số dư thật (vd 999.999 -> 999.99K)
                const floored = Math.floor(scaled * 100 + 1e-9) / 100;
                const str = floored
                    .toFixed(2)
                    .replace(/\.00$/, '')
                    .replace(/(\.\d)0$/, '$1');
                return sign + str + tier.sym;
            }
        }
        return sign + Math.round(abs).toLocaleString('vi-VN');
    }

    function formatExactCoins(val) {
        const digits = toDbIntString(clampCoins(val));
        return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }

    function describeCoins(val) {
        const c = clampCoins(val);
        if (c < 10000) return `${c.toLocaleString('vi-VN')} XU`;
        for (let i = 0; i < COIN_TIERS.length; i++) {
            const tier = COIN_TIERS[i];
            if (c >= tier.val) {
                const compact = formatCoins(c);
                return `${compact} XU (~${(Math.floor((c / tier.val) * 100) / 100)} ${tier.vi})`;
            }
        }
        return `${c.toLocaleString('vi-VN')} XU`;
    }

    function parseCoinInput(rawInput, defaultUnit = '', allowNegative = false) {
        if (typeof rawInput === 'number') {
            if (!isFinite(rawInput) || isNaN(rawInput)) return 0;
            const capped = Math.min(MAX_COINS_NUM, Math.max(allowNegative ? -MAX_COINS_NUM : 0, rawInput));
            return Math.abs(capped) >= 1e15 ? Math.trunc(capped) : Math.round(capped);
        }

        let s = String(rawInput || '').trim();
        if (!s) return 0;

        let sign = 1;
        if (s.startsWith('-')) {
            if (allowNegative) sign = -1;
            s = s.slice(1).trim();
        } else if (s.startsWith('+')) {
            s = s.slice(1).trim();
        }

        // Tách phần chữ đơn vị ở cuối (VD: "50.5M", "2,5B", "100T", "10Qa", "500K")
        const match = s.match(/^([0-9.,\s]+)\s*([a-zA-Z]*)$/);
        if (!match) return 0;

        let numPart = match[1].replace(/\s+/g, '');
        const typedUnit = (match[2] || '').toLowerCase();
        const effectiveUnit = typedUnit || String(defaultUnit || '').trim().toLowerCase();
        const mult = UNIT_MULT_MAP[effectiveUnit] || 1;

        // Phân biệt dấu chấm phân tách hàng nghìn (50.000.000) vs dấu thập phân (1.5M / 2,5B)
        if (mult > 1) {
            // Có đơn vị K/M/B/T... -> dấu ',' hoặc '.' đơn là dấu thập phân
            numPart = numPart.replace(/,/g, '.');
            const dotParts = numPart.split('.');
            if (dotParts.length > 2) {
                const dec = dotParts.pop();
                numPart = dotParts.join('') + '.' + dec;
            }
        } else {
            // Đơn vị Xu nguyên: "50.000.000" hoặc "50,000,000" -> bỏ dấu phân tách hàng nghìn
            const dots = (numPart.match(/\./g) || []).length;
            const commas = (numPart.match(/,/g) || []).length;
            if (dots > 1 || (dots === 1 && /\.\d{3}$/.test(numPart))) {
                numPart = numPart.replace(/\./g, '');
            }
            if (commas > 1 || (commas === 1 && /,\d{3}$/.test(numPart))) {
                numPart = numPart.replace(/,/g, '');
            }
            numPart = numPart.replace(/,/g, '.');
        }

        const base = Number(numPart);
        if (!isFinite(base) || isNaN(base) || base < 0) return 0;

        const total = base * mult;
        const clamped = Math.min(MAX_COINS_NUM, total >= 1e15 ? Math.floor(total) : Math.round(total));
        return sign * clamped;
    }

    function loadStoredWallet(defaultCoins = 2500) {
        try {
            const raw = localStorage.getItem(WALLET_KEY);
            if (raw === null || raw.trim() === '') {
                localStorage.setItem(WALLET_KEY, toDbIntString(defaultCoins));
                return defaultCoins;
            }
            const parsed = Number(raw);
            if (!isFinite(parsed) || isNaN(parsed)) {
                return defaultCoins;
            }
            return clampCoins(parsed);
        } catch (_) {
            return defaultCoins;
        }
    }

    window.ArcadeCoins = {
        MAX_COINS_STR,
        MAX_COINS_NUM,
        TIERS: COIN_TIERS,
        clamp: clampCoins,
        toDbIntString,
        format: formatCoins,
        formatExact: formatExactCoins,
        describe: describeCoins,
        parse: parseCoinInput,
        loadStoredWallet
    };

    // =========================================================================
    // SUPABASE AUTH, PROFILE & REALTIME WALLET CLIENT
    // =========================================================================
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
        const effectiveCoins = clampCoins(clampCoins(profile.coins) + pendingDelta);
        try {
            localStorage.setItem(WALLET_KEY, toDbIntString(effectiveCoins));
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
            coins: clampCoins(clampCoins(currentProfile.coins) + pendingDelta)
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
            coins: clampCoins(data.coins),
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
                        coins: clampCoins(payload.new.coins),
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
            await syncRealtimeToken(sb, data.session);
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
        await syncRealtimeToken(sb, data.session);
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
            coins: clampCoins(data.coins),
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
                    p_delta: toDbIntString(deltaToSend),
                    p_reason: reasonToSend
                });
                if (error) throw error;
                if (currentProfile && typeof data !== 'undefined' && data !== null) {
                    currentProfile.coins = clampCoins(data);
                    persistLocalCache(currentProfile);
                    notifyListeners('flush');
                }
                return currentProfile ? currentProfile.coins : clampCoins(data);
            } catch (err) {
                console.warn('[ArcadeDB] flushCoinDelta failed:', err);
                if (isTransientNetworkError(err)) {
                    pendingDelta += deltaToSend;
                } else {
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

    async function commitImmediateDelta(delta, reason = 'game') {
        const d = Number(delta) || 0;
        await flushCoinDelta();
        if (!currentUser) {
            await getSession();
        }
        if (!currentUser) {
            throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        }
        if (!isFinite(d) || d === 0) {
            return currentProfile ? currentProfile.coins : 0;
        }
        const sb = getClient();
        const { data, error } = await sb.rpc('apply_coin_delta', {
            p_delta: toDbIntString(d),
            p_reason: reason
        });
        if (error) throw error;
        const verifiedCoins = clampCoins(data);
        if (currentProfile) {
            currentProfile.coins = verifiedCoins;
            persistLocalCache(currentProfile);
            notifyListeners('commit');
        } else {
            try { localStorage.setItem(WALLET_KEY, toDbIntString(verifiedCoins)); } catch (_) {}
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
        const d = Number(delta) || 0;
        if (!isFinite(d) || d === 0) return Promise.resolve(currentProfile ? currentProfile.coins : null);
        pendingDelta += (Math.abs(d) >= 1e15 ? Math.trunc(d) : Math.round(d));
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

    async function adminAdjustPlayer(playerId, mode, coinsVal, freezeQty, laserQty, electricQty) {
        const sb = getClient();
        const { data, error } = await sb.rpc('admin_adjust_player_resources', {
            p_player_id: playerId,
            p_mode: mode === 'add' ? 'add' : 'set',
            p_coins: toDbIntString(coinsVal),
            p_freeze: Math.round(Number(freezeQty) || 0),
            p_laser: Math.round(Number(laserQty) || 0),
            p_electric: Math.round(Number(electricQty) || 0)
        });
        if (error) throw error;
        return data;
    }

    async function adminGiftAll(addCoins, addFreeze, addLaser, addElectric) {
        const sb = getClient();
        const { data, error } = await sb.rpc('admin_gift_all_players', {
            p_add_coins: toDbIntString(Math.max(0, Number(addCoins) || 0)),
            p_add_freeze: Math.max(0, Math.round(Number(addFreeze) || 0)),
            p_add_laser: Math.max(0, Math.round(Number(addLaser) || 0)),
            p_add_electric: Math.max(0, Math.round(Number(addElectric) || 0))
        });
        if (error) throw error;
        return Number(data) || 0;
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
        adminAdjustPlayer,
        adminGiftAll,
        subscribeProfile,
        translateAuthError,
        getProfile: () => (currentProfile ? {
            ...currentProfile,
            coins: clampCoins(clampCoins(currentProfile.coins) + pendingDelta)
        } : null)
    };
})();
