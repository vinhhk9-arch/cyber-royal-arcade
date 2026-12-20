/* Cyber Royal Arcade - Shared Supabase Auth, Guest Login, Deleted-Account Guard, Realtime Wallet & Coin Unit System (v13) */
(() => {
    'use strict';

    const SUPABASE_URL = 'https://fakycdqrjnleuzefatvy.supabase.co';
    const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_DQ9mHsX1HeN6hBOsg3sDKg_Lyh2HsXE';

    const WALLET_KEY = 'ARCADE_WALLET_COINS';
    const PROFILE_KEY = 'ARCADE_PLAYER_PROFILE';
    const DELETED_NOTICE_KEY = 'ARCADE_DELETED_ACCOUNT_NOTICE';
    const AUTH_STORAGE_KEY = 'sb-fakycdqrjnleuzefatvy-auth-token';

    // Bộ nhớ đệm an toàn cho Android WebView / chế độ ẩn danh bị chặn localStorage
    const memoryStorage = new Map();
    const safeStorage = {
        getItem(key) {
            try {
                return window.localStorage.getItem(key);
            } catch (_) {
                return memoryStorage.has(key) ? memoryStorage.get(key) : null;
            }
        },
        setItem(key, value) {
            try {
                window.localStorage.setItem(key, String(value));
            } catch (_) {
                memoryStorage.set(key, String(value));
            }
        },
        removeItem(key) {
            try {
                window.localStorage.removeItem(key);
            } catch (_) {}
            memoryStorage.delete(key);
        }
    };

    // Khoá tuần tự trong bộ nhớ (KHÔNG dùng navigator.locks vì supabase-js@2.49.x dễ deadlock trên Android Chrome/WebView)
    const lockQueues = new Map();
    async function safeAuthLock(name, acquireTimeout, fn) {
        const key = String(name || 'auth');
        const prev = lockQueues.get(key) || Promise.resolve();
        let release = null;
        const gate = new Promise((resolve) => { release = resolve; });
        lockQueues.set(key, prev.then(() => gate, () => gate));

        const timeoutMs = (typeof acquireTimeout === 'number' && acquireTimeout > 0)
            ? Math.min(acquireTimeout, 4000)
            : 4000;

        try {
            await Promise.race([
                prev.catch(() => {}),
                new Promise((resolve) => setTimeout(resolve, timeoutMs))
            ]);
            return await fn();
        } finally {
            if (release) release();
            if (lockQueues.get(key) === gate) {
                lockQueues.delete(key);
            }
        }
    }

    function withTimeout(promise, ms, timeoutMessage) {
        let timer = null;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => {
                const err = new Error(timeoutMessage || 'Kết nối máy chủ quá lâu. Vui lòng thử lại.');
                err.code = 'TIMEOUT';
                reject(err);
            }, ms);
        });
        return Promise.race([promise, timeout]).finally(() => {
            if (timer) clearTimeout(timer);
        });
    }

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
    let kickChannel = null;
    let accountHeartbeatTimer = null;
    let deletedModalShown = false;
    let accountDeletedHandled = false;

    let pendingDelta = 0;
    let pendingReason = 'game';
    let flushTimer = null;
    let flushInFlight = null;

    function syncRealtimeToken(sb, session) {
        if (sb && sb.realtime && session && session.access_token) {
            try {
                const p = sb.realtime.setAuth(session.access_token);
                if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (_) {}
        }
    }

    function getClient() {
        if (client) return client;
        if (!window.supabase || typeof window.supabase.createClient !== 'function') {
            throw new Error('Không thể tải thư viện Supabase SDK. Vui lòng kiểm tra kết nối mạng (hoặc thử đổi Wi-Fi / 4G).');
        }
        client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
            auth: {
                storage: safeStorage,
                storageKey: AUTH_STORAGE_KEY,
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true,
                lock: safeAuthLock
            },
            realtime: {
                params: {
                    eventsPerSecond: 20
                }
            }
        });
        client.auth.onAuthStateChange((_event, session) => {
            currentUser = session ? session.user : null;
            // Tránh gọi tác vụ bất đồng bộ trực tiếp bên trong callback onAuthStateChange (gây kẹt trên mobile)
            setTimeout(() => syncRealtimeToken(client, session), 0);
        });
        return client;
    }

    function persistLocalCache(profile) {
        if (!profile) return;
        const effectiveCoins = clampCoins(clampCoins(profile.coins) + pendingDelta);
        safeStorage.setItem(WALLET_KEY, toDbIntString(effectiveCoins));
        safeStorage.setItem(PROFILE_KEY, JSON.stringify({
            id: profile.id,
            email: profile.email || '',
            nickname: profile.nickname || 'Người Chơi',
            role: profile.role || 'user',
            is_guest: Boolean(profile.is_guest),
            guest_username: profile.guest_username || '',
            coins: effectiveCoins,
            freeze_qty: Number(profile.freeze_qty) || 0,
            laser_qty: Number(profile.laser_qty) || 0,
            electric_qty: Number(profile.electric_qty) || 0,
            updatedAt: Date.now()
        }));
    }

    function clearLocalAccountCache() {
        safeStorage.removeItem(WALLET_KEY);
        safeStorage.removeItem(PROFILE_KEY);
        safeStorage.removeItem(AUTH_STORAGE_KEY);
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
        if (error && error.isDeleted) {
            return 'Tài khoản của bạn đã bị xoá vĩnh viễn.';
        }
        const msg = String(error?.message || error || '').toLowerCase();
        if (msg.includes('account_deleted') || msg.includes('bị xoá vĩnh viễn') || msg.includes('bị xóa vĩnh viễn')) {
            return 'Tài khoản của bạn đã bị xoá vĩnh viễn.';
        }
        if (msg.includes('invalid login credentials')) return 'Sai email / tên tài khoản hoặc mật khẩu. Vui lòng kiểm tra lại.';
        if (msg.includes('email not confirmed')) return 'Tài khoản chưa xác nhận email. Vui lòng mở hộp thư Gmail bấm link xác nhận (hoặc dùng tab Khách để chơi ngay không cần Gmail).';
        if (msg.includes('user already registered') || msg.includes('already been registered')) return 'Email này đã được đăng ký. Hãy chuyển sang tab Đăng nhập.';
        if (msg.includes('password should be at least')) return 'Mật khẩu phải có ít nhất 6 ký tự.';
        if (msg.includes('unable to validate email') || msg.includes('invalid format')) return 'Địa chỉ email không hợp lệ.';
        if (msg.includes('anonymous sign-ins are disabled')) return 'Đăng nhập ẩn danh mặc định đang tắt. Vui lòng dùng tab Khách.';
        if (msg.includes('rate limit') || msg.includes('too many requests')) return 'Bạn thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.';
        if (msg.includes('timeout') || msg.includes('quá lâu')) return 'Kết nối máy chủ quá lâu. Vui lòng kiểm tra mạng Wi-Fi / 4G rồi thử lại.';
        if (msg.includes('network') || msg.includes('fetch') || msg.includes('load failed')) return 'Lỗi kết nối mạng tới máy chủ Supabase. Vui lòng kiểm tra Wi-Fi / 4G hoặc tắt VPN / chặn quảng cáo.';
        return error?.message || 'Đã xảy ra lỗi. Vui lòng thử lại.';
    }

    function stopRealtimeAndHeartbeat() {
        if (accountHeartbeatTimer) {
            clearInterval(accountHeartbeatTimer);
            accountHeartbeatTimer = null;
        }
        if (client) {
            if (realtimeChannel) {
                try { client.removeChannel(realtimeChannel); } catch (_) {}
                realtimeChannel = null;
            }
            if (kickChannel) {
                try { client.removeChannel(kickChannel); } catch (_) {}
                kickChannel = null;
            }
        }
    }

    function showAccountDeletedModal(customMessage) {
        if (deletedModalShown && document.getElementById('arcadeAccountDeletedOverlay')) {
            return;
        }
        deletedModalShown = true;

        const message = String(customMessage || 'Tài khoản của bạn đã bị xoá vĩnh viễn bởi Quản trị viên. Vui lòng chuyển sang trang đầu để đăng nhập tài khoản khác hoặc đăng ký mới.');

        const mount = () => {
            let overlay = document.getElementById('arcadeAccountDeletedOverlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'arcadeAccountDeletedOverlay';
                overlay.setAttribute('role', 'alertdialog');
                overlay.setAttribute('aria-modal', 'true');
                overlay.setAttribute('aria-label', 'Thông báo tài khoản bị xoá vĩnh viễn');
                overlay.style.cssText =
                    'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;' +
                    'padding:20px;background:rgba(3,7,18,0.94);font-family:"Chakra Petch",system-ui,-apple-system,sans-serif;' +
                    'touch-action:manipulation;';

                overlay.innerHTML =
                    '<div style="width:min(430px,100%);background:linear-gradient(160deg,#1a0a14,#0b1120);' +
                    'border:2px solid rgba(244,63,94,0.85);border-radius:22px;padding:24px 22px;text-align:center;' +
                    'box-shadow:0 24px 70px rgba(0,0,0,0.85),0 0 36px rgba(244,63,94,0.28);color:#f8fafc;">' +
                    '<div style="font-size:44px;line-height:1;margin-bottom:10px;">⛔</div>' +
                    '<h2 style="margin:0 0 10px;font-size:19px;font-weight:900;color:#fda4af;letter-spacing:0.03em;text-transform:uppercase;">' +
                    'TÀI KHOẢN CỦA BẠN ĐÃ BỊ XOÁ VĨNH VIỄN</h2>' +
                    '<p id="arcadeDeletedModalDesc" style="margin:0 0 18px;font-size:13.5px;line-height:1.55;color:#e2e8f0;font-weight:600;"></p>' +
                    '<button id="arcadeDeletedGoHomeBtn" type="button" style="width:100%;padding:12px 16px;' +
                    'border:1.5px solid #fef08a;border-radius:13px;' +
                    'background:linear-gradient(90deg,#facc15,#f59e0b,#f97316);color:#090d16;' +
                    'font-family:inherit;font-size:14px;font-weight:900;cursor:pointer;' +
                    'box-shadow:0 8px 24px rgba(245,158,11,0.35);">' +
                    '🏠 Về trang đầu Đăng nhập / Đăng ký</button>' +
                    '</div>';
                document.body.appendChild(overlay);
            }
            const descEl = overlay.querySelector('#arcadeDeletedModalDesc');
            if (descEl) descEl.textContent = message;

            const btn = overlay.querySelector('#arcadeDeletedGoHomeBtn');
            if (btn && !btn.dataset.bound) {
                btn.dataset.bound = '1';
                btn.addEventListener('click', () => {
                    try { sessionStorage.removeItem(DELETED_NOTICE_KEY); } catch (_) {}
                    const path = (window.location.pathname || '').toLowerCase();
                    const onHome = path === '/' || path.endsWith('/index.html') || path.endsWith('index.html');
                    if (onHome) {
                        overlay.remove();
                        deletedModalShown = false;
                        accountDeletedHandled = false;
                        window.dispatchEvent(new CustomEvent('arcade:deleted-ack'));
                    } else {
                        window.location.replace('index.html?deleted=1');
                    }
                });
            }
        };

        if (document.body) mount();
        else window.addEventListener('DOMContentLoaded', mount, { once: true });
    }

    async function handleAccountDeleted(customMessage) {
        if (accountDeletedHandled) {
            showAccountDeletedModal(customMessage);
            return;
        }
        accountDeletedHandled = true;
        pendingDelta = 0;
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
        }
        stopRealtimeAndHeartbeat();

        if (window.BancaMultiplayer && typeof window.BancaMultiplayer.leaveChannel === 'function') {
            try { window.BancaMultiplayer.leaveChannel(false); } catch (_) {}
        }

        currentUser = null;
        currentProfile = null;
        clearLocalAccountCache();
        try {
            sessionStorage.setItem(DELETED_NOTICE_KEY, '1');
        } catch (_) {}

        try {
            const sb = getClient();
            await withTimeout(sb.auth.signOut({ scope: 'local' }), 3000);
        } catch (_) {}

        showAccountDeletedModal(customMessage);
    }

    async function checkAccountAlive() {
        if (accountDeletedHandled || !currentUser) return true;
        try {
            const sb = getClient();
            const { data, error } = await withTimeout(sb.rpc('check_my_account_status'), 6000);
            if (error) {
                const code = String(error.code || '');
                if (code === 'P0002' || code === 'PGRST116') {
                    await handleAccountDeleted();
                    return false;
                }
                return true;
            }
            if (data && data.status === 'deleted') {
                await handleAccountDeleted();
                return false;
            }
        } catch (_) {}
        return true;
    }

    function maybeHandleDeletedRpcError(err) {
        if (!err || accountDeletedHandled) return false;
        const code = String(err.code || '');
        const msg = String(err.message || '').toLowerCase();
        if (code === 'P0002' || code === '23503' || msg.includes('không tìm thấy hồ sơ người chơi') || msg.includes('account_deleted')) {
            checkAccountAlive();
            return true;
        }
        return false;
    }

    async function getSession() {
        const sb = getClient();
        const { data, error } = await withTimeout(
            sb.auth.getSession(),
            7000,
            'Kiểm tra phiên đăng nhập quá lâu. Vui lòng thử lại.'
        );
        if (error) throw error;
        currentUser = data.session ? data.session.user : null;
        if (data.session) syncRealtimeToken(sb, data.session);
        return { session: data.session, user: currentUser };
    }

    async function loadProfile() {
        const sb = getClient();
        const { user } = await getSession();
        if (!user) {
            currentProfile = null;
            return null;
        }

        const { data, error } = await withTimeout(
            sb
                .from('players')
                .select('id, email, nickname, role, is_guest, guest_username, coins, freeze_qty, laser_qty, electric_qty, updated_at')
                .eq('id', user.id)
                .maybeSingle(),
            8000,
            'Tải hồ sơ người chơi quá lâu. Vui lòng thử lại.'
        );

        if (error) {
            maybeHandleDeletedRpcError(error);
            throw error;
        }

        if (!data) {
            await handleAccountDeleted();
            const delErr = new Error('ACCOUNT_DELETED');
            delErr.isDeleted = true;
            throw delErr;
        }

        currentProfile = {
            ...data,
            is_guest: Boolean(data.is_guest),
            guest_username: data.guest_username || '',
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
        if (!userId || accountDeletedHandled) return;
        const sb = getClient();
        stopRealtimeAndHeartbeat();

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
                    if (!payload || !payload.new || accountDeletedHandled) return;
                    currentProfile = {
                        ...currentProfile,
                        ...payload.new,
                        is_guest: Boolean(payload.new.is_guest),
                        guest_username: payload.new.guest_username || '',
                        coins: clampCoins(payload.new.coins),
                        freeze_qty: Number(payload.new.freeze_qty) || 0,
                        laser_qty: Number(payload.new.laser_qty) || 0,
                        electric_qty: Number(payload.new.electric_qty) || 0
                    };
                    persistLocalCache(currentProfile);
                    notifyListeners('realtime');
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'DELETE',
                    schema: 'public',
                    table: 'players',
                    filter: 'id=eq.' + userId
                },
                () => {
                    handleAccountDeleted();
                }
            )
            .subscribe();

        // Kênh nhận lệnh đá tài khoản tức thì từ Admin khi bị xoá vĩnh viễn (<200ms)
        kickChannel = sb
            .channel('player-kick-' + userId)
            .on('broadcast', { event: 'account_deleted' }, () => {
                handleAccountDeleted();
            })
            .subscribe();

        // Kiểm tra định kỳ phòng trường hợp máy rớt WebSocket hoặc đang mở tab nền
        accountHeartbeatTimer = setInterval(() => {
            if (!document.hidden && currentUser && !accountDeletedHandled) {
                checkAccountAlive();
            }
        }, 15000);
    }

    async function requireAuth(redirectUrl = 'index.html') {
        try {
            const { session, user } = await getSession();
            if (!session || !user) {
                window.location.replace(redirectUrl);
                return null;
            }
            syncRealtimeToken(getClient(), session);
            const profile = await loadProfile();
            if (!profile) return null;
            startRealtime(user.id);
            return profile;
        } catch (err) {
            if (err && err.isDeleted) {
                return null;
            }
            console.error('[ArcadeDB] requireAuth error:', err);
            window.location.replace(redirectUrl);
            return null;
        }
    }

    async function checkIdentifierDeleted(identifier) {
        const clean = String(identifier || '').trim().toLowerCase();
        if (!clean) return false;
        try {
            const sb = getClient();
            const { data } = await withTimeout(
                sb.rpc('is_identifier_deleted', { p_identifier: clean }),
                5000
            );
            return data === true;
        } catch (_) {
            return false;
        }
    }

    async function signUp(email, password, nickname) {
        const sb = getClient();
        const cleanNick = String(nickname || '').trim().slice(0, 18) || 'Người Chơi';
        const cleanEmail = String(email || '').trim().toLowerCase();
        const redirectTo = (window.location.protocol === 'http:' || window.location.protocol === 'https:')
            ? (window.location.origin + window.location.pathname)
            : undefined;
        const { data, error } = await withTimeout(
            sb.auth.signUp({
                email: cleanEmail,
                password: String(password || ''),
                options: {
                    data: { nickname: cleanNick },
                    ...(redirectTo ? { emailRedirectTo: redirectTo } : {})
                }
            }),
            15000,
            'Đăng ký quá lâu. Vui lòng kiểm tra kết nối mạng rồi thử lại.'
        );
        if (error) throw error;
        if (data.session && data.user) {
            accountDeletedHandled = false;
            deletedModalShown = false;
            currentUser = data.user;
            syncRealtimeToken(sb, data.session);
            await loadProfile();
            startRealtime(data.user.id);
        }
        return data;
    }

    async function signIn(email, password) {
        const sb = getClient();
        const cleanEmail = String(email || '').trim().toLowerCase();
        const { data, error } = await withTimeout(
            sb.auth.signInWithPassword({
                email: cleanEmail,
                password: String(password || '')
            }),
            12000,
            'Đăng nhập quá lâu. Vui lòng kiểm tra kết nối mạng rồi thử lại.'
        );
        if (error) {
            const msg = String(error.message || '').toLowerCase();
            if (msg.includes('invalid login credentials')) {
                const isDel = await checkIdentifierDeleted(cleanEmail);
                if (isDel) {
                    const delErr = new Error('ACCOUNT_DELETED');
                    delErr.isDeleted = true;
                    showAccountDeletedModal();
                    throw delErr;
                }
            }
            throw error;
        }
        accountDeletedHandled = false;
        deletedModalShown = false;
        try { sessionStorage.removeItem(DELETED_NOTICE_KEY); } catch (_) {}
        currentUser = data.user;
        syncRealtimeToken(sb, data.session);
        await loadProfile();
        startRealtime(data.user.id);
        return data;
    }

    async function callGuestAuthEdge(payload) {
        const url = SUPABASE_URL + '/functions/v1/guest-auth';
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 16000) : null;
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: {
                    apikey: SUPABASE_PUBLISHABLE_KEY,
                    Authorization: 'Bearer ' + SUPABASE_PUBLISHABLE_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload),
                signal: ctrl ? ctrl.signal : undefined
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const err = new Error(data.message || data.error || 'Không thể kết nối máy chủ tài khoản khách.');
                if (data.deleted === true || data.error === 'ACCOUNT_DELETED') {
                    err.isDeleted = true;
                    showAccountDeletedModal();
                }
                throw err;
            }
            return data;
        } catch (err) {
            if (err && err.name === 'AbortError') {
                throw new Error('Kết nối máy chủ quá lâu. Vui lòng thử lại.');
            }
            throw err;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async function signUpGuest({ nickname = '', username = '', password = '' } = {}) {
        const data = await callGuestAuthEdge({
            action: 'register',
            nickname: String(nickname || '').trim(),
            username: String(username || '').trim().toLowerCase(),
            password: String(password || '')
        });
        if (!data || !data.session) {
            throw new Error('Không nhận được phiên đăng nhập Khách từ máy chủ.');
        }
        const sb = getClient();
        const { error: setErr } = await withTimeout(
            sb.auth.setSession({
                access_token: data.session.access_token,
                refresh_token: data.session.refresh_token
            }),
            8000,
            'Lưu phiên đăng nhập Khách quá lâu.'
        );
        if (setErr) throw setErr;

        accountDeletedHandled = false;
        deletedModalShown = false;
        try { sessionStorage.removeItem(DELETED_NOTICE_KEY); } catch (_) {}
        currentUser = data.user || data.session.user;
        syncRealtimeToken(sb, data.session);
        await loadProfile();
        if (currentUser) startRealtime(currentUser.id);
        return data;
    }

    async function signInGuest(username, password) {
        const data = await callGuestAuthEdge({
            action: 'login',
            username: String(username || '').trim().toLowerCase(),
            password: String(password || '')
        });
        if (!data || !data.session) {
            throw new Error('Không nhận được phiên đăng nhập Khách từ máy chủ.');
        }
        const sb = getClient();
        const { error: setErr } = await withTimeout(
            sb.auth.setSession({
                access_token: data.session.access_token,
                refresh_token: data.session.refresh_token
            }),
            8000,
            'Lưu phiên đăng nhập Khách quá lâu.'
        );
        if (setErr) throw setErr;

        accountDeletedHandled = false;
        deletedModalShown = false;
        try { sessionStorage.removeItem(DELETED_NOTICE_KEY); } catch (_) {}
        currentUser = data.user || data.session.user;
        syncRealtimeToken(sb, data.session);
        await loadProfile();
        if (currentUser) startRealtime(currentUser.id);
        return data;
    }

    async function signInIdentifier(identifier, password) {
        const idClean = String(identifier || '').trim();
        if (!idClean) {
            throw new Error('Vui lòng nhập email hoặc tên tài khoản khách.');
        }
        if (idClean.includes('@')) {
            return signIn(idClean, password);
        }
        return signInGuest(idClean, password);
    }

    async function signOut() {
        try { await flushCoinDelta(); } catch (_) {}
        const sb = getClient();
        stopRealtimeAndHeartbeat();
        currentUser = null;
        currentProfile = null;
        pendingDelta = 0;
        accountDeletedHandled = false;
        deletedModalShown = false;
        try { sessionStorage.removeItem(DELETED_NOTICE_KEY); } catch (_) {}
        const { error } = await withTimeout(sb.auth.signOut(), 6000);
        clearLocalAccountCache();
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
            .select('id, email, nickname, role, is_guest, guest_username, coins, freeze_qty, laser_qty, electric_qty, updated_at')
            .single();
        if (error) {
            maybeHandleDeletedRpcError(error);
            throw error;
        }
        currentProfile = {
            ...data,
            is_guest: Boolean(data.is_guest),
            guest_username: data.guest_username || '',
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
                if (maybeHandleDeletedRpcError(err)) {
                    return null;
                }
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
        if (error) {
            maybeHandleDeletedRpcError(error);
            throw error;
        }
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
            maybeHandleDeletedRpcError(error);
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

    async function broadcastAccountDeletedKick(playerId) {
        if (!playerId) return;
        try {
            const sb = getClient();
            const ch = sb.channel('player-kick-' + playerId, {
                config: { broadcast: { self: false, ack: false } }
            });
            await new Promise((resolve) => {
                let done = false;
                const finish = () => {
                    if (done) return;
                    done = true;
                    resolve();
                };
                const t = setTimeout(finish, 1800);
                ch.subscribe((status) => {
                    if (status === 'SUBSCRIBED') {
                        ch.send({
                            type: 'broadcast',
                            event: 'account_deleted',
                            payload: { id: playerId, at: Date.now() }
                        }).catch(() => {}).finally(() => {
                            clearTimeout(t);
                            setTimeout(finish, 250);
                        });
                    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                        clearTimeout(t);
                        finish();
                    }
                });
            });
            try { sb.removeChannel(ch); } catch (_) {}
        } catch (_) {}
    }

    async function adminDeletePlayer(playerId) {
        const { session } = await getSession();
        if (!session || !session.access_token) {
            throw new Error('Phiên đăng nhập Admin đã hết hạn. Vui lòng đăng nhập lại.');
        }
        const res = await withTimeout(
            fetch(SUPABASE_URL + '/functions/v1/admin-delete-user', {
                method: 'POST',
                headers: {
                    apikey: SUPABASE_PUBLISHABLE_KEY,
                    Authorization: 'Bearer ' + session.access_token,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ player_id: playerId })
            }),
            15000,
            'Yêu cầu xoá tài khoản quá lâu. Vui lòng thử lại.'
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || data.message || 'Không thể xoá tài khoản người chơi.');
        }
        broadcastAccountDeletedKick(playerId);
        return data;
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
        else if (!document.hidden && currentUser && !accountDeletedHandled) checkAccountAlive();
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
        signUpGuest,
        signInGuest,
        signInIdentifier,
        checkIdentifierDeleted,
        checkAccountAlive,
        maybeHandleDeletedRpcError,
        handleAccountDeleted,
        showAccountDeletedModal,
        signOut,
        updateNickname,
        queueCoinDelta,
        commitImmediateDelta,
        flushCoinDelta,
        consumeSkillItem,
        adminAdjustPlayer,
        adminGiftAll,
        adminDeletePlayer,
        subscribeProfile,
        translateAuthError,
        getProfile: () => (currentProfile ? {
            ...currentProfile,
            coins: clampCoins(clampCoins(currentProfile.coins) + pendingDelta)
        } : null)
    };
})();
