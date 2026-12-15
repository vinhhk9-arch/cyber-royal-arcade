/**
 * MODULE 2: BỘ MÁY GAME, VŨ KHÍ, KỸ NĂNG & ĐỒNG BỘ VÍ XU (game.js)
 * - Đồng bộ Ví Xu ('ARCADE_WALLET_COINS') với sanhcho.html & doden.html
 * - Cơ chế mới: Bắn đạn càng nhanh, toàn bộ cá và Boss càng được buff thêm Giáp (rapidFireArmorBuff tối đa +45%)
 * - Tích hợp cập nhật Bom Hẹn Giờ 3 Giây (updateAndDrawTimeBombs) và Mũi Khoan (updateAndDrawActiveDrills)
 */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });

const bgCacheCanvas = document.createElement('canvas');
const bgCacheCtx = bgCacheCanvas.getContext('2d');

// HUD DOM Elements
const stageLevelBadgeEl = document.getElementById('stageLevelBadge');
const stageNameTextEl = document.getElementById('stageNameText');
const stageBonusTextEl = document.getElementById('stageBonusText');
const expBarFillEl = document.getElementById('expBarFill');
const expTextEl = document.getElementById('expText');
const fpsCounterEl = document.getElementById('fpsCounter');

// ==========================================
// 1. ĐỒNG BỘ VÍ XU TOÀN SẢNH
// ==========================================
const WALLET_KEY = 'ARCADE_WALLET_COINS';
const DEFAULT_WALLET_COINS = 2500;
const walletChannel = ('BroadcastChannel' in window) ? new BroadcastChannel('ARCADE_WALLET_SYNC') : null;

let score = DEFAULT_WALLET_COINS;
let formattedScore = '2.500';
let pendingScore = 0;

function updateFormattedScore() {
    formattedScore = score.toLocaleString('vi-VN');
}

function loadWalletFromStorage() {
    try {
        const raw = localStorage.getItem(WALLET_KEY);
        if (raw === null || isNaN(parseInt(raw, 10))) {
            localStorage.setItem(WALLET_KEY, String(DEFAULT_WALLET_COINS));
            return DEFAULT_WALLET_COINS;
        }
        return Math.max(0, parseInt(raw, 10));
    } catch (e) {
        return DEFAULT_WALLET_COINS;
    }
}

function saveWalletToStorage(newScore, broadcast = true, reason = 'game') {
    const nextVal = Math.max(0, Math.round(newScore));
    const delta = nextVal - score;
    score = nextVal;
    updateFormattedScore();
    try {
        localStorage.setItem(WALLET_KEY, String(score));
        if (broadcast && walletChannel) {
            walletChannel.postMessage({ type: 'WALLET_UPDATE', coins: score, source: 'banca' });
        }
    } catch (e) {}
    if (window.ArcadeDB && delta !== 0) {
        window.ArcadeDB.queueCoinDelta(delta, reason, reason === 'free_topup');
    }
}

function flushPendingCoinsToWallet() {
    if (pendingScore > 0) {
        const added = pendingScore;
        pendingScore = 0;
        flyingCoins.length = 0;
        saveWalletToStorage(score + added, true, 'game');
    }
}

async function navigateWithWalletSync(targetFile) {
    flushPendingCoinsToWallet();
    if (window.BancaMultiplayer) {
        await window.BancaMultiplayer.leaveChannel();
    }
    if (window.ArcadeDB) {
        await window.ArcadeDB.flushCoinDelta();
    }
    window.location.href = targetFile;
}

score = loadWalletFromStorage();
updateFormattedScore();

window.addEventListener('storage', (e) => {
    if (e.key === WALLET_KEY && e.newValue !== null) {
        const incoming = parseInt(e.newValue, 10);
        if (!isNaN(incoming)) {
            score = Math.max(0, incoming);
            updateFormattedScore();
            coinBoxPulse = 1.0;
        }
    }
});

if (walletChannel) {
    walletChannel.onmessage = (event) => {
        if (event.data && event.data.type === 'WALLET_UPDATE' && typeof event.data.coins === 'number') {
            score = Math.max(0, Math.round(event.data.coins));
            updateFormattedScore();
            coinBoxPulse = 1.0;
        }
    };
}

window.addEventListener('pageshow', () => {
    score = loadWalletFromStorage();
    updateFormattedScore();
});

window.addEventListener('beforeunload', () => {
    flushPendingCoinsToWallet();
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushPendingCoinsToWallet();
});

document.getElementById('backLobbyBtn').addEventListener('click', () => navigateWithWalletSync('sanhcho.html'));
document.getElementById('goDoDenBtn').addEventListener('click', () => navigateWithWalletSync('doden.html'));

// ==========================================
// 2. BỘ TỔNG HỢP ÂM THANH (WEB AUDIO API)
// ==========================================
class SoundManager {
    constructor() {
        this.enabled = true;
        this.ctx = null;
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    playShoot(level, isElectric = false) {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();

            if (isElectric) {
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(920, now);
                osc.frequency.exponentialRampToValueAtTime(180, now + 0.11);
                gain.gain.setValueAtTime(0.11, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
            } else if (level === 5) {
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(240, now);
                osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
                gain.gain.setValueAtTime(0.16, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
            } else {
                const types = ['triangle', 'square', 'sawtooth', 'sawtooth'];
                osc.type = types[(level - 1) % types.length];
                const baseFreq = 540 - level * 65;
                osc.frequency.setValueAtTime(baseFreq, now);
                osc.frequency.exponentialRampToValueAtTime(65, now + 0.12);
                gain.gain.setValueAtTime(0.08 + level * 0.012, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            }
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.22);
        } catch (e) {}
    }

    playFreezeSkill() {
        if (!this.enabled || !this.ctx) return;
        try {
            const notes = [1046.5, 1318.5, 1567.98];
            notes.forEach((f, i) => {
                const now = this.ctx.currentTime + i * 0.05;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(f, now);
                gain.gain.setValueAtTime(0.12, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(now);
                osc.stop(now + 0.3);
            });
        } catch (e) {}
    }

    playLaserAimReady() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(440, now);
            osc.frequency.linearRampToValueAtTime(880, now + 0.18);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.2);
        } catch (e) {}
    }

    playLaserBlast() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(720, now);
            osc.frequency.linearRampToValueAtTime(95, now + 0.8);
            gain.gain.setValueAtTime(0.2, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.85);
        } catch (e) {}
    }

    playElectricZap() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'square';
            osc.frequency.setValueAtTime(1250, now);
            osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.08);
        } catch (e) {}
    }

    playBounce() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(820, now);
            osc.frequency.exponentialRampToValueAtTime(1350, now + 0.035);
            gain.gain.setValueAtTime(0.03, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.035);
        } catch (e) {}
    }

    playNetHit(level) {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = level === 5 ? 'sawtooth' : 'triangle';
            const startF = level === 5 ? 150 : 220;
            const dur = level === 5 ? 0.16 : 0.09;
            osc.frequency.setValueAtTime(startF, now);
            osc.frequency.exponentialRampToValueAtTime(35, now + dur);
            gain.gain.setValueAtTime(level === 5 ? 0.11 : 0.06, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + dur);
        } catch (e) {}
    }

    playCoinCollect() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(1046.5, now);
            osc.frequency.setValueAtTime(1318.5, now + 0.04);
            gain.gain.setValueAtTime(0.06, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.13);
        } catch (e) {}
    }

    playSwitchLevel() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(440, now);
            osc.frequency.exponentialRampToValueAtTime(740, now + 0.07);
            gain.gain.setValueAtTime(0.07, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.07);
        } catch (e) {}
    }

    playBossSpawn() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(130, now);
            osc.frequency.linearRampToValueAtTime(65, now + 0.55);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.6);
        } catch (e) {}
    }

    playJackpotExplosion() {
        if (!this.enabled || !this.ctx) return;
        try {
            const t0 = this.ctx.currentTime;
            const boom = this.ctx.createOscillator();
            const boomGain = this.ctx.createGain();
            boom.type = 'sine';
            boom.frequency.setValueAtTime(120, t0);
            boom.frequency.exponentialRampToValueAtTime(28, t0 + 0.7);
            boomGain.gain.setValueAtTime(0.35, t0);
            boomGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.7);
            boom.connect(boomGain);
            boomGain.connect(this.ctx.destination);
            boom.start(t0);
            boom.stop(t0 + 0.7);

            [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093, 2637].forEach((freq, idx) => {
                const t = t0 + 0.12 + idx * 0.09;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'square';
                osc.frequency.setValueAtTime(freq, t);
                gain.gain.setValueAtTime(0.06, t);
                gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(t);
                osc.stop(t + 0.35);
            });
        } catch (e) {}
    }

    playBossJackpot() {
        if (!this.enabled || !this.ctx) return;
        try {
            const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
            notes.forEach((freq, idx) => {
                const now = this.ctx.currentTime + idx * 0.07;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(freq, now);
                gain.gain.setValueAtTime(0.12, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(now);
                osc.stop(now + 0.3);
            });
        } catch (e) {}
    }

    playLevelUp() {
        if (!this.enabled || !this.ctx) return;
        try {
            const notes = [440, 554.37, 659.25, 880, 1108.73];
            notes.forEach((freq, idx) => {
                const now = this.ctx.currentTime + idx * 0.065;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, now);
                gain.gain.setValueAtTime(0.14, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(now);
                osc.stop(now + 0.35);
            });
        } catch (e) {}
    }
}

const sound = new SoundManager();

// ==========================================
// 3. TRẠNG THÁI GAME, BUFF GIÁP THEO TỐC ĐỘ BẮN & 3 KỸ NĂNG
// ==========================================
let coinBoxPulse = 0;
let autoFire = false;
let lockBoss = false;
let isMouseDown = false;
let lastShotTime = 0;
let screenShake = 0;
let bossWarningBanner = { alpha: 0, text: '', subtext: '', color: '#fbbf24' };

// CƠ CHẾ MỚI: Bắn càng nhanh, giáp của toàn bộ cá càng tăng (tối đa +45% giáp)
let rapidFireArmorBuff = 0;

const SKILLS_CONFIG = {
    freeze: {
        key: 'Q',
        name: 'ĐÓNG BĂNG',
        cost: 300,
        cooldown: 8000,
        lastUsed: -99999,
        color: '#38bdf8',
        icon: '❄️'
    },
    laser: {
        key: 'W',
        name: 'NGẮM LAZE',
        cost: 600,
        cooldown: 5000,
        lastUsed: -99999,
        color: '#ec4899',
        icon: '🎯'
    },
    electric: {
        key: 'E',
        name: 'ĐẠN ĐIỆN 20S',
        cost: 1200,
        cooldown: 20000,
        lastUsed: -99999,
        color: '#facc15',
        icon: '⚡'
    }
};

const skillInventory = {
    freeze: 0,
    laser: 0,
    electric: 0
};

function syncSkillInventoryFromProfile(profile, showGiftToast = false) {
    if (!profile) return;
    const nextFreeze = Math.max(0, Number(profile.freeze_qty) || 0);
    const nextLaser = Math.max(0, Number(profile.laser_qty) || 0);
    const nextElectric = Math.max(0, Number(profile.electric_qty) || 0);

    if (showGiftToast) {
        const dF = nextFreeze - skillInventory.freeze;
        const dL = nextLaser - skillInventory.laser;
        const dE = nextElectric - skillInventory.electric;
        const parts = [];
        if (dF > 0) parts.push(`+${dF} ❄️ Đóng Băng`);
        if (dL > 0) parts.push(`+${dL} 🔴 Laze`);
        if (dE > 0) parts.push(`+${dE} ⚡ Đạn Điện`);
        if (parts.length > 0 && typeof addFloatingText === 'function') {
            addFloatingText(canvas.width / 2, canvas.height / 2 - 80, `🎁 NHẬN QUÀ ADMIN: ${parts.join(' • ')}`, '#4ade80', 1.15);
        }
    }

    skillInventory.freeze = nextFreeze;
    skillInventory.laser = nextLaser;
    skillInventory.electric = nextElectric;
}

let freezeFramesRemaining = 0;
const FREEZE_DURATION_FRAMES = 360;
// Tỉ lệ đóng băng theo loại cá (cá càng to, boss càng dễ kháng băng)
const FREEZE_CHANCE = { small: 0.75, medium: 0.65, large: 0.5, special: 0.4, boss: 0.25 };
// Sát thương mỗi nhịp laze (cũ: 52) – Đại Boss còn bị thêm 1.2% máu tối đa mỗi nhịp
const LASER_TICK_DAMAGE = 150;
let laserAimMode = false;
let isDraggingLaserAim = false;
let electricPinFramesRemaining = 0;
let pinnedElectricTarget = null;

const OCEAN_STAGES = [
    { name: 'VỊNH SAN HÔ', topColor: '#072a4f', midColor: '#03152c', botColor: '#010712' },
    { name: 'VỰC THẲM ÁNH SAO', topColor: '#1e1b4b', midColor: '#0f172a', botColor: '#020617' },
    { name: 'LÃNH ĐỊA THỦY QUÁI', topColor: '#064e3b', midColor: '#022c22', botColor: '#010d0a' },
    { name: 'LONG CUNG HOÀNG KIM', topColor: '#451a03', midColor: '#1c1917', botColor: '#090705' },
    { name: 'ĐẠI DƯƠNG VÔ CỰC', topColor: '#3b0764', midColor: '#170529', botColor: '#05010a' }
];

let oceanLevel = 1;
let currentExp = 0;
let expToNextLevel = 450;
let rewardMultiplier = 1.0;

let frameCount = 0;
let lastFpsUpdate = performance.now();

const TURRET_SPECS = {
    1: {
        name: 'PHÁO PLASMA HẠNG NHẸ',
        cost: 5,
        damage: 6,
        fireDelay: 130,
        speed: 15.5,
        bulletRadius: 7,
        netRadius: 68,
        caliber: 14,
        barrelLen: 58,
        recoilForce: 10,
        color: '#00f2fe',
        coreColor: '#e0f2fe',
        secondary: '#0284c7'
    },
    2: {
        name: 'PHÁO XUNG KÍCH TỪ TRƯỜNG',
        cost: 12,
        damage: 14,
        fireDelay: 125,
        speed: 16.5,
        bulletRadius: 9,
        netRadius: 85,
        caliber: 18,
        barrelLen: 62,
        recoilForce: 13,
        color: '#ff2a85',
        coreColor: '#fce7f3',
        secondary: '#be185d'
    },
    3: {
        name: 'PHÁO LÕI HƯ KHÔNG',
        cost: 25,
        damage: 28,
        fireDelay: 118,
        speed: 17.5,
        bulletRadius: 11.5,
        netRadius: 105,
        caliber: 22,
        barrelLen: 66,
        recoilForce: 16,
        color: '#a855f7',
        coreColor: '#f3e8ff',
        secondary: '#6b21a8'
    },
    4: {
        name: 'SIÊU PHÁO ĐIỆN TỪ RAILGUN',
        cost: 45,
        damage: 52,
        fireDelay: 110,
        speed: 19,
        bulletRadius: 14,
        netRadius: 130,
        caliber: 26,
        barrelLen: 72,
        recoilForce: 20,
        color: '#22c55e',
        coreColor: '#dcfce7',
        secondary: '#15803d'
    },
    5: {
        name: 'SIÊU PHÁO HẠT NHÂN LONG HỒN',
        cost: 80,
        damage: 95,
        fireDelay: 105,
        speed: 20.5,
        bulletRadius: 18.5,
        netRadius: 165,
        caliber: 32,
        barrelLen: 78,
        recoilForce: 26,
        color: '#ffd700',
        coreColor: '#ffffff',
        secondary: '#dc2626'
    }
};

const cannon = {
    x: 0,
    y: 0,
    angle: -Math.PI / 2,
    level: 5,
    recoil: 0,
    muzzleFlash: 0,
    gearAngle: 0,
    minusBtn: { x: 0, y: 0, r: 21, hover: false },
    plusBtn: { x: 0, y: 0, r: 21, hover: false },
    coinBox: { x: 0, y: 0, w: 210, h: 66, coinTargetX: 0, coinTargetY: 0 },
    rechargeBtn: { x: 0, y: 0, w: 210, h: 30, hover: false },
    autoBtn: { x: 0, y: 0, w: 105, h: 30, hover: false },
    lockBtn: { x: 0, y: 0, w: 105, h: 30, hover: false },
    summonBtn: { x: 0, y: 0, w: 216, h: 32, hover: false },
    skillBtns: {
        freeze: { x: 0, y: 0, w: 68, h: 52, hover: false },
        laser: { x: 0, y: 0, w: 68, h: 52, hover: false },
        electric: { x: 0, y: 0, w: 68, h: 52, hover: false }
    }
};

const mouse = { x: 0, y: 0 };

const bullets = [];
const fishes = [];
const nets = [];
const shockwaves = [];
const particles = [];
const flyingCoins = [];
const floatingTexts = [];
const jackpotBadges = [];
let jackpotShow = null;        // Màn hình NỔ HŨ toàn màn khi hạ Đại Boss
const jackpotCoinRain = [];    // Mưa xu rơi (chỉ là hiệu ứng, xu thật bay về ví)
const bubbles = [];
const lightRays = [];
const activeLasers = [];
const lightningArcs = [];

// ==========================================
// 4. BỐ CỤC BÀN BẮN CÁ 4 NGƯỜI (1152x576 CHUẨN ĐỒNG BỘ MỌI THIẾT BỊ)
// ==========================================
const WORLD_W = 1152;
const WORLD_H = 576;

const SEAT_POSITIONS = [
    { x: 345, y: WORLD_H - 42, isTop: false, label: 'GHẾ 1' },
    { x: 750, y: WORLD_H - 42, isTop: false, label: 'GHẾ 2' },
    { x: 345, y: 84,           isTop: true,  label: 'GHẾ 3' },
    { x: 750, y: 84,           isTop: true,  label: 'GHẾ 4' }
];

const teammateVisualCoins = [];

function getMySeatIndex() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getMySeat() : 0;
}

function getMyUserId() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getMyClientId() : 'local';
}

function getMyNickname() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getMyNickname() : 'Người Chơi';
}

function clientToOcean(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: WORLD_W / 2, y: WORLD_H / 2 };
    return {
        x: (clientX - rect.left) * (WORLD_W / rect.width),
        y: (clientY - rect.top) * (WORLD_H / rect.height)
    };
}

function rebuildBackgroundCache() {
    bgCacheCanvas.width = canvas.width;
    bgCacheCanvas.height = canvas.height;

    const stage = OCEAN_STAGES[(oceanLevel - 1) % OCEAN_STAGES.length];
    const bgGrad = bgCacheCtx.createLinearGradient(0, 0, 0, canvas.height);
    bgGrad.addColorStop(0, stage.topColor);
    bgGrad.addColorStop(0.55, stage.midColor);
    bgGrad.addColorStop(1, stage.botColor);
    bgCacheCtx.fillStyle = bgGrad;
    bgCacheCtx.fillRect(0, 0, canvas.width, canvas.height);

    bgCacheCtx.strokeStyle = 'rgba(56, 189, 248, 0.03)';
    bgCacheCtx.lineWidth = 1;
    const step = 96;
    bgCacheCtx.beginPath();
    for (let x = 0; x < canvas.width; x += step) {
        bgCacheCtx.moveTo(x, 0);
        bgCacheCtx.lineTo(x, canvas.height);
    }
    for (let y = 0; y < canvas.height; y += step) {
        bgCacheCtx.moveTo(0, y);
        bgCacheCtx.lineTo(canvas.width, y);
    }
    bgCacheCtx.stroke();
}

function updateLayout() {
    if (canvas.width !== WORLD_W || canvas.height !== WORLD_H) {
        canvas.width = WORLD_W;
        canvas.height = WORLD_H;
        rebuildBackgroundCache();
    }

    const seatIdx = getMySeatIndex();
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    cannon.x = seatPos.x;
    cannon.y = seatPos.y;

    const btnOffsetY = seatPos.isTop ? -6 : 6;
    cannon.minusBtn.x = cannon.x - 68;
    cannon.minusBtn.y = cannon.y + btnOffsetY;
    cannon.plusBtn.x = cannon.x + 68;
    cannon.plusBtn.y = cannon.y + btnOffsetY;

    // Khay Ví Xu cố định góc dưới trái (không bao giờ đụng 4 ghế pháo)
    cannon.coinBox.w = 188;
    cannon.coinBox.h = 60;
    cannon.coinBox.x = 12;
    cannon.coinBox.y = WORLD_H - cannon.coinBox.h - 8;

    cannon.coinBox.coinTargetX = cannon.coinBox.x + 25;
    cannon.coinBox.coinTargetY = cannon.coinBox.y + cannon.coinBox.h / 2;

    cannon.rechargeBtn.w = cannon.coinBox.w;
    cannon.rechargeBtn.h = 27;
    cannon.rechargeBtn.x = cannon.coinBox.x;
    cannon.rechargeBtn.y = cannon.coinBox.y - 31;

    // Khay Kỹ năng cố định góc dưới phải (thuận tay ngón cái trên cả PC & Mobile)
    const rightDockW = 206;
    const rightDockX = WORLD_W - rightDockW - 12;
    const halfW = (rightDockW - 6) / 2;

    cannon.autoBtn.w = halfW;
    cannon.autoBtn.h = 27;
    cannon.autoBtn.x = rightDockX;
    cannon.autoBtn.y = WORLD_H - 68;

    cannon.lockBtn.w = halfW;
    cannon.lockBtn.h = 27;
    cannon.lockBtn.x = rightDockX + halfW + 6;
    cannon.lockBtn.y = WORLD_H - 68;

    cannon.summonBtn.w = rightDockW;
    cannon.summonBtn.h = 27;
    cannon.summonBtn.x = rightDockX;
    cannon.summonBtn.y = WORLD_H - 35;

    const skillGap = 5;
    const skillW = (rightDockW - skillGap * 2) / 3;
    const skillH = 52;
    const skillY = WORLD_H - 126;

    cannon.skillBtns.freeze = { x: rightDockX, y: skillY, w: skillW, h: skillH, hover: false };
    cannon.skillBtns.laser = { x: rightDockX + skillW + skillGap, y: skillY, w: skillW, h: skillH, hover: false };
    cannon.skillBtns.electric = { x: rightDockX + (skillW + skillGap) * 2, y: skillY, w: skillW, h: skillH, hover: false };
}

window.addEventListener('resize', updateLayout);
window.addEventListener('arcadestagechange', updateLayout);
updateLayout();
mouse.x = canvas.width / 2;
mouse.y = canvas.height / 3;

for (let i = 0; i < (window.arcadeIsMobileGame ? 3 : 5); i++) {
    lightRays.push({
        x: Math.random() * canvas.width,
        width: 85 + Math.random() * 100,
        angle: 0.16 + Math.random() * 0.1,
        speed: 0.0007 + Math.random() * 0.0005,
        phase: Math.random() * Math.PI * 2
    });
}

for (let i = 0; i < (window.arcadeIsMobileGame ? 9 : 16); i++) {
    bubbles.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: 2 + Math.random() * 4.5,
        speed: 0.5 + Math.random() * 1.0,
        wobble: Math.random() * Math.PI * 2
    });
}

// ==========================================
// 5. HỆ THỐNG LÊN CẤP ĐẠI DƯƠNG
// ==========================================
function updateProgressionHUD() {
    const stage = OCEAN_STAGES[(oceanLevel - 1) % OCEAN_STAGES.length];
    stageLevelBadgeEl.textContent = `CẤP ${oceanLevel}`;
    stageNameTextEl.textContent = stage.name;
    const bonusPct = Math.round((rewardMultiplier - 1) * 100);
    stageBonusTextEl.textContent = `+${bonusPct}% THƯỞNG XU`;
    const pct = Math.min(100, Math.round((currentExp / expToNextLevel) * 100));
    expBarFillEl.style.width = `${pct}%`;
    expTextEl.textContent = `${Math.floor(currentExp)}/${expToNextLevel} EXP`;
}

function addOceanExp(amount) {
    currentExp += amount;
    while (currentExp >= expToNextLevel) {
        currentExp -= expToNextLevel;
        oceanLevel++;
        expToNextLevel = Math.round(450 * Math.pow(1.32, oceanLevel - 1));
        rewardMultiplier = 1 + (oceanLevel - 1) * 0.10;
        triggerOceanLevelUp();
    }
    updateProgressionHUD();
}

function triggerOceanLevelUp() {
    sound.playLevelUp();
    rebuildBackgroundCache();
    screenShake = 14;

    const stage = OCEAN_STAGES[(oceanLevel - 1) % OCEAN_STAGES.length];
    const levelBonusCoins = 1500;

    shockwaves.push({
        x: cannon.x,
        y: cannon.y,
        radius: 25,
        maxRadius: Math.max(canvas.width, canvas.height) * 0.65,
        color: '#ffd700',
        alpha: 0.95,
        lineWidth: 8
    });

    for (let i = 0; i < 15; i++) {
        spawnFlyingCoin(
            canvas.width / 2 + (Math.random() - 0.5) * 240,
            canvas.height / 2 + (Math.random() - 0.5) * 110,
            100,
            i * 2
        );
    }

    bossWarningBanner = {
        alpha: 1.35,
        text: `🌟 THĂNG CẤP ĐẠI DƯƠNG: CẤP ${oceanLevel} - ${stage.name} 🌟`,
        subtext: `THƯỞNG LÊN CẤP +${levelBonusCoins.toLocaleString('vi-VN')} XU • ĐỘ KHÓ & MÁU CÁ TĂNG CAO!`,
        color: '#4ade80'
    };

    if (countActiveBosses() < 4) {
        spawnBoss();
    }
}

updateProgressionHUD();

// ==========================================
// 6. KÍCH HOẠT 3 KỸ NĂNG HỖ TRỢ
// ==========================================
function activateSupportSkill(skillId) {
    sound.init();
    const now = performance.now();
    const cfg = SKILLS_CONFIG[skillId];
    if (!cfg) return;

    if (skillId === 'laser' && laserAimMode) {
        laserAimMode = false;
        addFloatingText(cannon.x, cannon.y - 90, 'ĐÃ HỦY NGẮM LAZE', '#94a3b8', 0.9);
        return;
    }

    if (now - cfg.lastUsed < cfg.cooldown) {
        const remainSec = ((cfg.cooldown - (now - cfg.lastUsed)) / 1000).toFixed(1);
        addFloatingText(cannon.x, cannon.y - 90, `⏳ HỒI CHIÊU ${cfg.name}: ${remainSec}s`, '#94a3b8', 0.9);
        return;
    }

    const hasStock = (skillInventory[skillId] || 0) > 0;
    if (!hasStock && score < cfg.cost) {
        coinBoxPulse = 1.4;
        addFloatingText(
            cannon.coinBox.x + cannon.coinBox.w / 2,
            cannon.coinBox.y - 50,
            `⚠️ HẾT LƯỢT & CẦN ${cfg.cost.toLocaleString('vi-VN')} XU!`,
            '#f43f5e',
            1.0
        );
        return;
    }

    if (skillId === 'freeze') {
        let costLabel = `-${cfg.cost} XU`;
        if (hasStock) {
            skillInventory.freeze = Math.max(0, skillInventory.freeze - 1);
            costLabel = `MIỄN PHÍ • CÒN x${skillInventory.freeze}`;
            if (window.ArcadeDB) window.ArcadeDB.consumeSkillItem('freeze');
        } else {
            saveWalletToStorage(score - cfg.cost, true);
        }
        cfg.lastUsed = now;
        sound.playFreezeSkill();
        freezeFramesRemaining = FREEZE_DURATION_FRAMES;
        screenShake = 10;
        const freezeResult = applyFreezeChance();
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.broadcastSkill({
                type: 'freeze',
                fids: freezeResult.frozenFids
            });
        }

        shockwaves.push({
            x: cannon.x,
            y: cannon.y,
            radius: 20,
            maxRadius: Math.max(canvas.width, canvas.height),
            color: '#38bdf8',
            alpha: 1.0,
            lineWidth: 10
        });

        addFloatingText(canvas.width / 2, canvas.height / 2 - 40, `❄️ ĐÓNG BĂNG ${freezeResult.frozen}/${freezeResult.total} CÁ (${costLabel}) ❄️`, '#38bdf8', 1.15);

    } else if (skillId === 'laser') {
        sound.playLaserAimReady();
        laserAimMode = true;
        isMouseDown = false;
        addFloatingText(
            cannon.x,
            cannon.y - 110,
            hasStock
                ? `🎯 NGẮM LAZE (DÙNG KHO x${skillInventory.laser}) • NHẢ TAY / ẤN ĐỂ KHAI HỎA!`
                : '🎯 CHẠM VUỐT ĐỂ NGẮM ĐƯỜNG LAZE • NHẢ TAY / ẤN ĐỂ KHAI HỎA!',
            '#f472b6',
            1.05
        );

    } else if (skillId === 'electric') {
        let costLabel = `-1.200 XU`;
        if (hasStock) {
            skillInventory.electric = Math.max(0, skillInventory.electric - 1);
            costLabel = `MIỄN PHÍ • CÒN x${skillInventory.electric}`;
            if (window.ArcadeDB) window.ArcadeDB.consumeSkillItem('electric');
        } else {
            saveWalletToStorage(score - cfg.cost, true);
        }
        cfg.lastUsed = now;
        sound.playElectricZap();
        electricPinFramesRemaining = 1200;
        screenShake = 12;

        pinnedElectricTarget = getLockedTarget();
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.broadcastSkill({
                type: 'electric',
                tf: pinnedElectricTarget ? pinnedElectricTarget.fid : 0
            });
        }

        shockwaves.push({
            x: cannon.x,
            y: cannon.y,
            radius: 15,
            maxRadius: 340,
            color: '#facc15',
            alpha: 1.0,
            lineWidth: 8
        });

        addFloatingText(
            canvas.width / 2,
            canvas.height / 2 - 50,
            `⚡ BẬT ĐẠN ĐIỆN GHIM TÂM 20 GIÂY (${costLabel}) • ẤN VÀO CÁ ĐỂ KHÓA MỤC TIÊU!`,
            '#facc15',
            1.1
        );
    }
}

function fireAimedLaser() {
    if (!laserAimMode) return;
    const cfg = SKILLS_CONFIG.laser;
    const now = performance.now();
    const hasStock = skillInventory.laser > 0;

    if (!hasStock && score < cfg.cost) {
        laserAimMode = false;
        coinBoxPulse = 1.4;
        addFloatingText(cannon.x, cannon.y - 90, '⚠️ HẾT LƯỢT & KHÔNG ĐỦ 600 XU ĐỂ BẮN LAZE!', '#f43f5e', 1.0);
        return;
    }

    let costLabel = `-${cfg.cost} XU`;
    if (hasStock) {
        skillInventory.laser = Math.max(0, skillInventory.laser - 1);
        costLabel = `MIỄN PHÍ • CÒN x${skillInventory.laser}`;
        if (window.ArcadeDB) window.ArcadeDB.consumeSkillItem('laser');
    } else {
        saveWalletToStorage(score - cfg.cost, true);
    }
    cfg.lastUsed = now;
    laserAimMode = false;
    isDraggingLaserAim = false;

    sound.playLaserBlast();
    cannon.recoil = 30;
    screenShake = 16;

    activeLasers.push({
        x: cannon.x,
        y: cannon.y,
        angle: cannon.angle,
        life: 65,
        maxLife: 65,
        width: 78,
        tickCounter: 0,
        ownerId: getMyUserId(),
        ownerNick: getMyNickname()
    });

    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.broadcastSkill({
            type: 'laser',
            a: Number(cannon.angle.toFixed(3))
        });
    }

    addFloatingText(
        cannon.x + Math.cos(cannon.angle) * 140,
        cannon.y + Math.sin(cannon.angle) * 140,
        `⚡ KHAI HỎA LAZE XUYÊN THẤU (${costLabel})! ⚡`,
        '#f472b6',
        1.2
    );
}

function findFishAtPoint(px, py) {
    let bestFish = null;
    let minDistSq = Infinity;
    for (let i = fishes.length - 1; i >= 0; i--) {
        const f = fishes[i];
        const dx = px - f.x;
        const dy = py - f.y;
        const hitR = f.size * 1.25 + 18;
        const dSq = dx * dx + dy * dy;
        if (dSq <= hitR * hitR && dSq < minDistSq) {
            minDistSq = dSq;
            bestFish = f;
        }
    }
    return bestFish;
}

// ==========================================
// 7. NGẮM BẮN, ĐẠN ĐIỆN GHIM TÂM & VA CHẠM
// ==========================================
function clampTurretAngleForSeat(rawAngle, seatIdx = getMySeatIndex()) {
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    if (seatPos.isTop) {
        // Ghế trên (Seat 2, 3) bắn hướng xuống lòng đại dương [0.10 .. PI - 0.10]
        if (rawAngle < 0) {
            return rawAngle > -Math.PI / 2 ? 0.10 : Math.PI - 0.10;
        }
        return Math.max(0.10, Math.min(Math.PI - 0.10, rawAngle));
    }
    if (rawAngle > -0.10 && rawAngle < Math.PI / 2) return -0.10;
    if (rawAngle >= Math.PI / 2 || rawAngle < -Math.PI + 0.10) return -Math.PI + 0.10;
    return rawAngle;
}

function clampTurretAngle(rawAngle) {
    return clampTurretAngleForSeat(rawAngle, getMySeatIndex());
}

function updateAimAngle(clientX, clientY) {
    mouse.x = clientX;
    mouse.y = clientY;
    if (laserAimMode || (!lockBoss && electricPinFramesRemaining <= 0)) {
        cannon.angle = clampTurretAngle(Math.atan2(mouse.y - cannon.y, mouse.x - cannon.x));
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.broadcastAim(cannon.angle, cannon.level, score);
        }
    }
}

function getLockedTarget() {
    let best = null;
    let bestPriority = -1;
    for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        if (f.isDead || f.x < 10 || f.x > canvas.width - 10 || f.y < 10 || f.y > canvas.height - 70) continue;
        const tierWeight = f.tier === 'boss' ? 10000 : (f.tier === 'special' ? 2000 : 0);
        const priority = tierWeight + f.reward;
        if (priority > bestPriority) {
            bestPriority = priority;
            best = f;
        }
    }
    return best;
}

function changeTurretLevel(deltaOrExact, isExact = false) {
    sound.init();
    const oldLevel = cannon.level;
    if (isExact) {
        cannon.level = Math.max(1, Math.min(5, deltaOrExact));
    } else {
        cannon.level += deltaOrExact;
        if (cannon.level > 5) cannon.level = 1;
        if (cannon.level < 1) cannon.level = 5;
    }
    if (cannon.level !== oldLevel) {
        sound.playSwitchLevel();
        cannon.recoil = 10;
    }
}

function triggerFreeRecharge() {
    sound.init();
    for (let i = 0; i < 10; i++) {
        spawnFlyingCoin(
            cannon.coinBox.x + cannon.coinBox.w / 2 + (Math.random() - 0.5) * 90,
            cannon.coinBox.y - 65 - Math.random() * 45,
            100,
            i * 2
        );
    }
    addFloatingText(cannon.coinBox.x + cannon.coinBox.w / 2, cannon.coinBox.y - 45, '+1.000 XU TIẾP TẾ!', '#4ade80', 1.1);
}

function addParticle(x, y, vx, vy, radius, color, decay) {
    if (particles.length >= (window.arcadeIsMobileGame ? 30 : 52)) particles.shift();
    particles.push({ x, y, vx, vy, radius, color, alpha: 1, decay });
}

function addFloatingText(x, y, text, color, scale = 1.0) {
    if (floatingTexts.length >= 16) floatingTexts.shift();
    floatingTexts.push({ x, y, text, color, alpha: 1, scale });
}

function spawnTurretBullet({ seatIdx, angle, level, isElectricMode, lockedFish, ownerId, ownerNick }) {
    const spec = TURRET_SPECS[level] || TURRET_SPECS[5];
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    const barrelTipDist = spec.barrelLen + 6;
    const spawnX = seatPos.x + Math.cos(angle) * barrelTipDist;
    const spawnY = seatPos.y + Math.sin(angle) * barrelTipDist;

    if (bullets.length >= 72) {
        bullets.shift();
    }

    bullets.push({
        x: spawnX,
        y: spawnY,
        vx: Math.cos(angle) * (isElectricMode ? 24 : spec.speed),
        vy: Math.sin(angle) * (isElectricMode ? 24 : spec.speed),
        radius: spec.bulletRadius,
        power: spec.damage,
        netRadius: spec.netRadius,
        level,
        color: isElectricMode ? '#00f2fe' : spec.color,
        coreColor: spec.coreColor,
        secondary: spec.secondary,
        bounces: 0,
        maxBounces: 10,
        spin: 0,
        isElectric: isElectricMode,
        lockedFish: isElectricMode ? lockedFish : null,
        ownerId,
        ownerNick,
        seat: seatIdx
    });

    const sparkCount = window.arcadeIsMobileGame ? 2 : (isElectricMode ? 3 : (level === 5 ? 4 : 2));
    for (let i = 0; i < sparkCount; i++) {
        const spread = angle + (Math.random() - 0.5) * 0.8;
        const spd = 3 + Math.random() * 4.5;
        addParticle(
            spawnX,
            spawnY,
            Math.cos(spread) * spd,
            Math.sin(spread) * spd,
            2.3,
            isElectricMode ? '#fef08a' : spec.color,
            0.11
        );
    }
}

function tryShoot(now) {
    if (laserAimMode) return;

    const spec = TURRET_SPECS[cannon.level];
    const isElectricMode = electricPinFramesRemaining > 0;
    const effectiveDelay = isElectricMode ? spec.fireDelay * 0.8 : spec.fireDelay;

    if (now - lastShotTime < effectiveDelay) return;

    if (score < spec.cost) {
        coinBoxPulse = 1.3;
        return;
    }

    sound.init();
    saveWalletToStorage(score - spec.cost, true);
    lastShotTime = now;

    rapidFireArmorBuff = Math.min(0.45, rapidFireArmorBuff + 0.032);

    cannon.recoil = spec.recoilForce;
    cannon.muzzleFlash = 1.0;
    sound.playShoot(cannon.level, isElectricMode);

    const lockedTarget = isElectricMode ? pinnedElectricTarget : null;
    spawnTurretBullet({
        seatIdx: getMySeatIndex(),
        angle: cannon.angle,
        level: cannon.level,
        isElectricMode,
        lockedFish: lockedTarget,
        ownerId: getMyUserId(),
        ownerNick: getMyNickname()
    });

    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.broadcastShot({
            angle: cannon.angle,
            level: cannon.level,
            isElectric: isElectricMode,
            targetFid: lockedTarget ? lockedTarget.fid : 0,
            coins: score
        });
    }
}

function applyBulletDamage(target, dmg, ownerId, ownerNick) {
    if (!target || target.isDead) return;
    if (ownerId) {
        target.lastHitBy = ownerId;
        target.lastHitNick = ownerNick || '';
    }
    target.hp -= dmg;
    if (window.BancaMultiplayer && !window.BancaMultiplayer.isHost() && target.hp <= 0) {
        target.hp = 1;
    }
}

function triggerElectricShockHit(hitFish, basePower, bullet = null) {
    sound.playElectricZap();

    const ownerId = bullet ? bullet.ownerId : getMyUserId();
    const ownerNick = bullet ? bullet.ownerNick : getMyNickname();
    const seatPos = SEAT_POSITIONS[bullet ? bullet.seat : getMySeatIndex()] || cannon;
    const rapidPenalty = 1 - rapidFireArmorBuff * 0.65;

    hitFish.stunFrames = 25;
    applyBulletDamage(hitFish, basePower * 1.25 * rapidPenalty, ownerId, ownerNick);
    hitFish.hitFlash = 6;

    let chainCount = 0;
    const maxChainDistSq = 220 * 220;

    for (let i = fishes.length - 1; i >= 0; i--) {
        const other = fishes[i];
        if (other === hitFish || other.isDead) continue;
        const dx = other.x - hitFish.x;
        const dy = other.y - hitFish.y;
        if (dx * dx + dy * dy <= maxChainDistSq) {
            applyBulletDamage(other, basePower * 0.55 * rapidPenalty, ownerId, ownerNick);
            other.hitFlash = 5;
            other.stunFrames = 18;

            if (lightningArcs.length < 16) {
                lightningArcs.push({
                    x1: hitFish.x,
                    y1: hitFish.y,
                    x2: other.x,
                    y2: other.y,
                    life: 10
                });
            }

            chainCount++;
            if (chainCount >= 3) break;
        }
    }

    if (Math.random() < 0.4 && lightningArcs.length < 16) {
        lightningArcs.push({
            x1: seatPos.x,
            y1: seatPos.y,
            x2: hitFish.x,
            y2: hitFish.y,
            life: 8
        });
    }
}

// ==========================================
// 8. ĐIỀU KHIỂN CHUỘT, PHÍM & CHẠM VUỐT DI ĐỘNG
// ==========================================
function pointInRect(px, py, rect) {
    return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

function isUIButtonTap(clientX, clientY) {
    if (pointInRect(clientX, clientY, cannon.skillBtns.freeze)) {
        activateSupportSkill('freeze');
        return true;
    }
    if (pointInRect(clientX, clientY, cannon.skillBtns.laser)) {
        activateSupportSkill('laser');
        return true;
    }
    if (pointInRect(clientX, clientY, cannon.skillBtns.electric)) {
        activateSupportSkill('electric');
        return true;
    }
    const hitBonus = window.arcadeIsTouchDevice ? 10 : 6;
    if (Math.hypot(clientX - cannon.minusBtn.x, clientY - cannon.minusBtn.y) <= cannon.minusBtn.r + hitBonus) {
        changeTurretLevel(-1);
        return true;
    }
    if (Math.hypot(clientX - cannon.plusBtn.x, clientY - cannon.plusBtn.y) <= cannon.plusBtn.r + hitBonus) {
        changeTurretLevel(1);
        return true;
    }
    if (pointInRect(clientX, clientY, cannon.rechargeBtn)) {
        triggerFreeRecharge();
        return true;
    }
    if (pointInRect(clientX, clientY, cannon.autoBtn)) {
        autoFire = !autoFire;
        sound.playSwitchLevel();
        return true;
    }
    if (pointInRect(clientX, clientY, cannon.lockBtn)) {
        lockBoss = !lockBoss;
        sound.playSwitchLevel();
        return true;
    }
    if (pointInRect(clientX, clientY, cannon.summonBtn)) {
        spawnBoss();
        return true;
    }
    return false;
}

canvas.addEventListener('mousemove', (e) => {
    const {x, y} = clientToOcean(e.clientX, e.clientY);
    updateAimAngle(x, y);
    cannon.minusBtn.hover = Math.hypot(x - cannon.minusBtn.x, y - cannon.minusBtn.y) <= cannon.minusBtn.r + 4;
    cannon.plusBtn.hover = Math.hypot(x - cannon.plusBtn.x, y - cannon.plusBtn.y) <= cannon.plusBtn.r + 4;
    cannon.rechargeBtn.hover = pointInRect(x, y, cannon.rechargeBtn);
    cannon.autoBtn.hover = pointInRect(x, y, cannon.autoBtn);
    cannon.lockBtn.hover = pointInRect(x, y, cannon.lockBtn);
    cannon.summonBtn.hover = pointInRect(x, y, cannon.summonBtn);
    cannon.skillBtns.freeze.hover = pointInRect(x, y, cannon.skillBtns.freeze);
    cannon.skillBtns.laser.hover = pointInRect(x, y, cannon.skillBtns.laser);
    cannon.skillBtns.electric.hover = pointInRect(x, y, cannon.skillBtns.electric);
});

canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const {x, y} = clientToOcean(e.clientX, e.clientY);
    sound.init();
    if (isUIButtonTap(x, y)) return;
    if (laserAimMode) {
        updateAimAngle(x, y);
        fireAimedLaser();
        return;
    }
    if (electricPinFramesRemaining > 0) {
        const clickedFish = findFishAtPoint(x, y);
        if (clickedFish) {
            pinnedElectricTarget = clickedFish;
            sound.playSwitchLevel();
            addFloatingText(clickedFish.x, clickedFish.y - 25, '⚡ ĐÃ GHIM TÂM!', '#facc15', 0.95);
        }
    }
    updateAimAngle(x, y);
    isMouseDown = true;
    tryShoot(performance.now());
});
window.addEventListener('mouseup', () => { isMouseDown = false; });
window.addEventListener('blur', () => { isMouseDown = false; });
window.addEventListener('arcadeorientationlock', () => {
    isMouseDown = false;
    activeGameTouchId = null;
    isDraggingLaserAim = false;
});

let activeGameTouchId = null;
canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (activeGameTouchId !== null || e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];
    const {x, y} = clientToOcean(t.clientX, t.clientY);
    sound.init();
    if (isUIButtonTap(x, y)) return;
    activeGameTouchId = t.identifier;
    if (laserAimMode) {
        isDraggingLaserAim = true;
        updateAimAngle(x, y);
        return;
    }
    if (electricPinFramesRemaining > 0) {
        const tappedFish = findFishAtPoint(x, y);
        if (tappedFish) {
            pinnedElectricTarget = tappedFish;
            sound.playSwitchLevel();
            addFloatingText(tappedFish.x, tappedFish.y - 25, '⚡ ĐÃ GHIM TÂM!', '#facc15', 0.95);
        }
    }
    updateAimAngle(x, y);
    isMouseDown = true;
    tryShoot(performance.now());
}, {passive: false});
canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (activeGameTouchId === null) return;
    const t = Array.from(e.touches).find(t => t.identifier === activeGameTouchId);
    if (!t) return;
    const {x, y} = clientToOcean(t.clientX, t.clientY);
    updateAimAngle(x, y);
}, {passive: false});
function finishGameTouch(e) {
    e.preventDefault();
    if (activeGameTouchId === null) return;
    if (!Array.from(e.changedTouches).some(t => t.identifier === activeGameTouchId)) return;
    activeGameTouchId = null;
    isMouseDown = false;
    if (laserAimMode && isDraggingLaserAim) {
        isDraggingLaserAim = false;
        fireAimedLaser();
    }
}
canvas.addEventListener('touchend', finishGameTouch, {passive: false});
canvas.addEventListener('touchcancel', finishGameTouch, {passive: false});

window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (['1', '2', '3', '4', '5'].includes(key)) {
        changeTurretLevel(parseInt(key), true);
    } else if (key === '-' || key === '_') {
        changeTurretLevel(-1);
    } else if (key === '=' || key === '+') {
        changeTurretLevel(1);
    } else if (key === 'b') {
        spawnBoss();
    } else if (key === 'q') {
        activateSupportSkill('freeze');
    } else if (key === 'w') {
        activateSupportSkill('laser');
    } else if (key === 'e') {
        activateSupportSkill('electric');
    }
});

document.getElementById('spawnBossTopBtn').addEventListener('click', () => {
    sound.init();
    spawnBoss();
});

document.getElementById('soundBtn').addEventListener('click', () => {
    sound.init();
    sound.enabled = !sound.enabled;
    document.getElementById('soundText').textContent = sound.enabled ? 'BẬT' : 'TẮT';
});

// ==========================================
// 9. THƯỞNG XU BAY VÀO KHAY, NỔ DÂY CHUYỀN & NỔ HŨ BOSS
// ==========================================
function spawnFlyingCoin(startX, startY, value, delayFrames = 0) {
    if (flyingCoins.length >= 36) {
        saveWalletToStorage(score + value, true);
        return;
    }
    pendingScore += value;
    const cpX = (startX + cannon.coinBox.coinTargetX) / 2 + (Math.random() - 0.5) * 150;
    const cpY = Math.min(startY, cannon.coinBox.coinTargetY) - 85 - Math.random() * 70;

    flyingCoins.push({
        startX,
        startY,
        cpX,
        cpY,
        x: startX,
        y: startY,
        t: 0,
        speed: 0.026 + Math.random() * 0.01,
        delay: delayFrames,
        value,
        spinPhase: Math.random() * Math.PI * 2
    });
}

// Đóng băng theo tỉ lệ: mỗi con cá tự "quay số" – con kháng băng vẫn bơi bình thường,
// cá mới sinh ra sau đó cũng không bị đóng băng
function applyFreezeChance(explicitFids = null) {
    let frozen = 0;
    let total = 0;
    const frozenFids = [];
    const fidSet = Array.isArray(explicitFids) ? new Set(explicitFids) : null;

    for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        if (f.isDead) continue;
        total++;
        let shouldFreeze = false;
        if (fidSet) {
            shouldFreeze = fidSet.has(f.fid);
        } else {
            const chance = FREEZE_CHANCE[f.tier] !== undefined ? FREEZE_CHANCE[f.tier] : 0.6;
            shouldFreeze = Math.random() < chance;
        }
        if (shouldFreeze) {
            f.frozenFrames = FREEZE_DURATION_FRAMES;
            frozen++;
            if (f.fid) frozenFids.push(f.fid);
            for (let k = 0; k < 2; k++) {
                addParticle(f.x, f.y, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 2.5, '#bae6fd', 0.05);
            }
        } else if (f.tier === 'boss' || f.tier === 'special') {
            addFloatingText(f.x, f.y - f.size, '🛡️ KHÁNG BĂNG', '#fde047', 0.85);
        }
    }
    return { frozen, total, frozenFids };
}

// ==========================================
// NỔ HŨ ĐẠI BOSS: sóng nổ vàng + mưa xu + màn hình chữ NỔ HŨ đếm tiền
// ==========================================
function triggerBossJackpot(fish) {
    sound.playJackpotExplosion();
    screenShake = 34;

    const rings = [
        { max: 260, color: '#ffd700', w: 9 },
        { max: 420, color: '#ffffff', w: 6 },
        { max: 600, color: '#f97316', w: 4 }
    ];
    rings.forEach(r => shockwaves.push({
        x: fish.x, y: fish.y, radius: 20, maxRadius: r.max, color: r.color, alpha: 1.0, lineWidth: r.w
    }));

    for (let c = 0; c < 55; c++) {
        jackpotCoinRain.push({
            x: Math.random() * canvas.width,
            y: -20 - Math.random() * canvas.height * 0.7,
            vx: (Math.random() - 0.5) * 1.6,
            vy: 4 + Math.random() * 5,
            r: 8 + Math.random() * 7,
            phase: Math.random() * Math.PI * 2
        });
    }
    if (jackpotCoinRain.length > 140) jackpotCoinRain.splice(0, jackpotCoinRain.length - 140);

    if (jackpotShow && jackpotShow.life > 0) {
        // Hạ nhiều boss liên tiếp -> cộng dồn thành COMBO
        jackpotShow.total += fish.reward;
        jackpotShow.count++;
        jackpotShow.name = `COMBO ${jackpotShow.count} ĐẠI BOSS`;
        jackpotShow.life = jackpotShow.maxLife;
        jackpotShow.age = 0;
    } else {
        jackpotShow = { total: fish.reward, shown: 0, count: 1, name: fish.name, life: 210, maxLife: 210, age: 0 };
    }
}

function drawJackpotShow(time) {
    for (let i = jackpotCoinRain.length - 1; i >= 0; i--) {
        const c = jackpotCoinRain[i];
        c.x += c.vx;
        c.y += c.vy;
        if (c.y > canvas.height + 30) {
            jackpotCoinRain.splice(i, 1);
            continue;
        }
        if (c.y > -c.r) drawSpinningCoin(c.x, c.y, c.r, time * 0.02 + c.phase);
    }

    const js = jackpotShow;
    if (!js) return;
    js.life--;
    js.age++;
    if (js.life <= 0) {
        jackpotShow = null;
        return;
    }
    js.shown = Math.min(js.total, js.shown + Math.max(js.total / 70, (js.total - js.shown) * 0.08));

    const fade = Math.min(1, js.life / 30, js.age / 10);
    const cx = canvas.width / 2;
    const cy = canvas.height * 0.36;
    const pop = Math.min(1, js.age / 14);
    const scale = (0.4 + 0.6 * (1 - Math.pow(1 - pop, 3))) * (1 + Math.sin(time * 0.012) * 0.04) * Math.min(1, canvas.width / 760);

    ctx.save();
    ctx.globalAlpha = fade * 0.4;
    const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(canvas.width, canvas.height) * 0.6);
    glow.addColorStop(0, 'rgba(255, 215, 0, 0.85)');
    glow.addColorStop(1, 'rgba(255, 140, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.translate(cx, cy);
    ctx.globalAlpha = fade * 0.28;
    ctx.fillStyle = '#fde047';
    const rayLen = Math.max(canvas.width, canvas.height);
    for (let k = 0; k < 14; k++) {
        const a = time * 0.0006 + (k * Math.PI * 2) / 14;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a - 0.07) * rayLen, Math.sin(a - 0.07) * rayLen);
        ctx.lineTo(Math.cos(a + 0.07) * rayLen, Math.sin(a + 0.07) * rayLen);
        ctx.closePath();
        ctx.fill();
    }

    ctx.globalAlpha = fade;
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';

    ctx.font = '900 96px Orbitron, sans-serif';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#7c2d12';
    ctx.strokeText('NỔ HŨ!', 0, 0);
    const grad = ctx.createLinearGradient(0, -80, 0, 20);
    grad.addColorStop(0, '#fff7ae');
    grad.addColorStop(0.5, '#ffd700');
    grad.addColorStop(1, '#f97316');
    ctx.fillStyle = grad;
    ctx.fillText('NỔ HŨ!', 0, 0);

    const nameText = '👑 ' + js.name + ' 👑';
    ctx.font = '800 26px Chakra Petch, sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#1e1b4b';
    ctx.strokeText(nameText, 0, 48);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(nameText, 0, 48);

    const amountText = '+' + Math.round(js.shown).toLocaleString('vi-VN') + ' XU';
    ctx.font = '900 54px Orbitron, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#422006';
    ctx.strokeText(amountText, 0, 112);
    ctx.fillStyle = '#fde047';
    ctx.fillText(amountText, 0, 112);
    ctx.restore();

    if (js.age < 10) {
        ctx.save();
        ctx.globalAlpha = (1 - js.age / 10) * 0.55;
        ctx.fillStyle = '#fff7d6';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
    }
}

function spawnTeammateVisualCoins(startX, startY, targetSeatIdx, count) {
    const dest = SEAT_POSITIONS[targetSeatIdx] || SEAT_POSITIONS[0];
    for (let c = 0; c < count; c++) {
        if (teammateVisualCoins.length >= 24) break;
        const cpX = (startX + dest.x) / 2 + (Math.random() - 0.5) * 120;
        const cpY = (startY + dest.y) / 2 - 60 - Math.random() * 50;
        teammateVisualCoins.push({
            startX,
            startY,
            cpX,
            cpY,
            destX: dest.x,
            destY: dest.y,
            t: 0,
            speed: 0.03 + Math.random() * 0.01,
            delay: c * 2,
            spinPhase: Math.random() * Math.PI * 2
        });
    }
}

function findSeatByUserId(uid) {
    if (uid === getMyUserId()) return getMySeatIndex();
    if (window.BancaMultiplayer) {
        const peer = window.BancaMultiplayer.getPeers().get(uid);
        if (peer) return peer.seat;
    }
    return 0;
}

function sweepDeadFishes() {
    // Non-host waits for Host's authoritative fish_kill event to avoid duplicate/split rewards
    if (window.BancaMultiplayer && !window.BancaMultiplayer.isHost()) return;

    let foundDead = true;
    let safety = 0;
    while (foundDead && safety < 8) {
        foundDead = false;
        safety++;
        for (let i = fishes.length - 1; i >= 0; i--) {
            const f = fishes[i];
            if (f.hp <= 0 && !f.isDead) {
                f.isDead = true;
                fishes.splice(i, 1);
                const killerId = f.lastHitBy || getMyUserId();
                const killerNick = f.lastHitNick || getMyNickname();
                if (window.BancaMultiplayer) {
                    window.BancaMultiplayer.broadcastFishKill({
                        fid: f.fid,
                        killerId,
                        killerNick,
                        reward: f.reward,
                        exp: f.exp,
                        x: Math.round(f.x),
                        y: Math.round(f.y)
                    });
                }
                onFishDefeated(f, killerId, killerNick);
                foundDead = true;
            }
        }
    }
}

function onFishDefeated(fish, killerId = getMyUserId(), killerNick = getMyNickname()) {
    if (fish === pinnedElectricTarget) {
        pinnedElectricTarget = null;
    }

    if (fish.tier === 'special' && typeof triggerSpecialFishMechanic === 'function') {
        triggerSpecialFishMechanic(fish, killerId, killerNick);
    }

    const isMine = (killerId === getMyUserId());
    const isBoss = fish.tier === 'boss';
    const isSpecial = fish.tier === 'special';

    if (isMine) {
        const coinCount = isBoss ? 32 : (isSpecial ? 10 : (fish.tier === 'large' ? 6 : 3));
        const baseVal = Math.floor(fish.reward / coinCount);
        let remainder = fish.reward - baseVal * coinCount;

        for (let c = 0; c < coinCount; c++) {
            const coinValue = baseVal + (c === 0 ? remainder : 0);
            spawnFlyingCoin(
                fish.x + (Math.random() - 0.5) * fish.size,
                fish.y + (Math.random() - 0.5) * fish.size,
                coinValue,
                c * 2
            );
        }

        addOceanExp(fish.exp || 15);

        if (isBoss) {
            sound.playBossJackpot();
            triggerBossJackpot(fish);
        } else {
            addFloatingText(
                fish.x,
                fish.y - 12,
                `+${fish.rewardFormatted || fish.reward} XU`,
                (fish.tier === 'large' || isSpecial) ? '#fde047' : '#38bdf8',
                (fish.tier === 'large' || isSpecial) ? 1.15 : 0.95
            );
        }
    } else {
        // Đồng đội kết liễu cá/Boss -> xu hiệu ứng bay về ghế đồng đội, không cộng nhầm ví mình
        const killerSeat = findSeatByUserId(killerId);
        spawnTeammateVisualCoins(fish.x, fish.y, killerSeat, isBoss ? 16 : (isSpecial ? 7 : 3));
        if (isBoss) {
            sound.playBossJackpot();
            bossWarningBanner = {
                alpha: 1.2,
                text: `👑 ${killerNick.toUpperCase()} KẾT LIỄU ${fish.name}!`,
                subtext: `HÚP TRỌN +${fish.rewardFormatted || fish.reward} XU NỔ HŨ ĐẠI BOSS!`,
                color: '#facc15'
            };
        } else {
            addFloatingText(
                fish.x,
                fish.y - 12,
                `${killerNick} +${fish.rewardFormatted || fish.reward}`,
                '#cbd5e1',
                0.85
            );
        }
    }

    const pCount = isBoss ? 18 : (isSpecial ? 10 : (fish.tier === 'large' ? 7 : 4));
    for (let p = 0; p < pCount; p++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2 + Math.random() * (isBoss ? 7 : 4);
        addParticle(
            fish.x,
            fish.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            isBoss ? 3.5 : 2.5,
            p % 2 === 0 ? '#ffd700' : fish.primary,
            isBoss ? 0.03 : 0.055
        );
    }
}

// ==========================================
// 10. VẼ NỀN ĐẠI DƯƠNG, ĐẠN, LAZE, TIA SÉT & TRỤ SÚNG
// ==========================================
function drawOceanBackground(time) {
    ctx.drawImage(bgCacheCanvas, 0, 0);

    ctx.fillStyle = freezeFramesRemaining > 0 ? 'rgba(125, 211, 252, 0.08)' : 'rgba(56, 189, 248, 0.04)';
    for (let i = 0; i < lightRays.length; i++) {
        const ray = lightRays[i];
        const sway = Math.sin(time * ray.speed + ray.phase) * 40;
        const topX = ray.x + sway;
        const botX = topX + Math.tan(ray.angle) * canvas.height;

        ctx.beginPath();
        ctx.moveTo(topX - ray.width / 2, 0);
        ctx.lineTo(topX + ray.width / 2, 0);
        ctx.lineTo(botX + ray.width * 1.2, canvas.height * 0.85);
        ctx.lineTo(botX - ray.width * 1.2, canvas.height * 0.85);
        ctx.closePath();
        ctx.fill();
    }

    if (freezeFramesRemaining > 0) {
        ctx.fillStyle = 'rgba(14, 165, 233, 0.1)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.fillStyle = 'rgba(186, 230, 253, 0.15)';
    ctx.beginPath();
    for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        b.y -= b.speed * (freezeFramesRemaining > 0 ? 0.2 : 1);
        b.x += Math.sin(time * 0.003 + b.wobble) * 0.3;
        if (b.y < -15) {
            b.y = canvas.height + 15;
            b.x = Math.random() * canvas.width;
        }
        ctx.moveTo(b.x + b.r, b.y);
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    }
    ctx.fill();
}

function drawBullet(b) {
    if (b.isElectric) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.fillStyle = '#00f2fe';
        ctx.beginPath();
        ctx.arc(0, 0, b.radius * 1.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(0, 0, b.radius * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
    }

    // Vector motion tail (replaces 6-circle trail array for 80% faster 4-player rendering)
    const angle = Math.atan2(b.vy, b.vx);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(angle);

    ctx.fillStyle = b.color;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(-b.radius * 1.55, 0, b.radius * 1.9, b.radius * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (b.level === 5) {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.ellipse(0, 0, b.radius * 1.45, b.radius * 0.96, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(b.radius * 0.2, 0, b.radius * 0.88, b.radius * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
    } else {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, b.radius * 1.7, b.radius * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(b.radius * 0.3, 0, b.radius * 0.92, b.radius * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.restore();
}

function drawLaserAimPreview(time) {
    if (!laserAimMode) return;
    const beamLen = Math.max(canvas.width, canvas.height) * 1.35;
    const previewW = 62;

    ctx.save();
    ctx.translate(cannon.x, cannon.y);
    ctx.rotate(cannon.angle);

    ctx.fillStyle = 'rgba(236, 72, 153, 0.16)';
    ctx.fillRect(65, -previewW / 2, beamLen, previewW);

    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([12, 8]);
    ctx.lineDashOffset = -time * 0.06;
    ctx.beginPath();
    ctx.moveTo(65, -previewW / 2);
    ctx.lineTo(beamLen, -previewW / 2);
    ctx.moveTo(65, previewW / 2);
    ctx.lineTo(beamLen, previewW / 2);
    ctx.stroke();

    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(65, 0);
    ctx.lineTo(beamLen, 0);
    ctx.stroke();

    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    roundRectPath(ctx, cannon.x - 190, cannon.y - 125, 380, 32, 8);
    ctx.fill();
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.font = '800 12px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🎯 VUỐT ĐỂ CHỈNH ĐƯỜNG LAZE • NHẢ TAY / ẤN ĐỂ BẮN!', cannon.x, cannon.y - 109);
    ctx.restore();
}

function drawAndUpdateLasers() {
    for (let i = activeLasers.length - 1; i >= 0; i--) {
        const lz = activeLasers[i];
        lz.life--;
        lz.tickCounter++;

        const ratio = lz.life / lz.maxLife;
        const beamLen = Math.max(canvas.width, canvas.height) * 1.4;
        const curW = lz.width * (0.7 + Math.sin(lz.life * 0.6) * 0.2) * ratio;

        ctx.save();
        ctx.translate(lz.x, lz.y);
        ctx.rotate(lz.angle);

        ctx.fillStyle = 'rgba(236, 72, 153, 0.42)';
        ctx.fillRect(60, -curW * 0.85, beamLen, curW * 1.7);

        ctx.fillStyle = 'rgba(0, 242, 254, 0.78)';
        ctx.fillRect(60, -curW * 0.45, beamLen, curW * 0.9);

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(60, -curW * 0.2, beamLen, curW * 0.4);

        ctx.restore();

        if (lz.tickCounter % 5 === 0) {
            const cosA = Math.cos(lz.angle);
            const sinA = Math.sin(lz.angle);

            for (let k = fishes.length - 1; k >= 0; k--) {
                const f = fishes[k];
                if (f.isDead) continue;
                const dx = f.x - lz.x;
                const dy = f.y - lz.y;
                const proj = dx * cosA + dy * sinA;
                if (proj > 0 && proj < beamLen) {
                    const perpDist = Math.abs(-dx * sinA + dy * cosA);
                    if (perpDist < f.size * 0.9 + curW * 0.6) {
                        const lzDmg = LASER_TICK_DAMAGE + (f.tier === 'boss' ? f.maxHp * 0.012 : 0);
                        applyBulletDamage(f, lzDmg, lz.ownerId, lz.ownerNick);
                        f.hitFlash = 4;
                    }
                }
            }
        }

        if (lz.life <= 0) {
            activeLasers.splice(i, 1);
        }
    }
}

function drawAndUpdateLightningArcs() {
    if (lightningArcs.length === 0) return;
    ctx.save();
    for (let i = lightningArcs.length - 1; i >= 0; i--) {
        const arc = lightningArcs[i];
        arc.life--;
        if (arc.life <= 0) {
            lightningArcs.splice(i, 1);
            continue;
        }

        ctx.strokeStyle = arc.life % 2 === 0 ? '#00f2fe' : '#fef08a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(arc.x1, arc.y1);
        const steps = 4;
        for (let s = 1; s < steps; s++) {
            const t = s / steps;
            const mx = arc.x1 + (arc.x2 - arc.x1) * t + (Math.random() - 0.5) * 28;
            const my = arc.y1 + (arc.y2 - arc.y1) * t + (Math.random() - 0.5) * 28;
            ctx.lineTo(mx, my);
        }
        ctx.lineTo(arc.x2, arc.y2);
        ctx.stroke();
    }
    ctx.restore();
}

function drawNet(n) {
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.rotate(n.rotation);
    ctx.globalAlpha = n.alpha;

    ctx.fillStyle = n.color;
    ctx.globalAlpha = n.alpha * 0.16;
    ctx.beginPath();
    ctx.arc(0, 0, n.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = n.alpha;
    ctx.strokeStyle = n.color;
    ctx.lineWidth = 2.2;

    const sides = 8;
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
        const a = (i * Math.PI * 2) / sides;
        const px = Math.cos(a) * n.radius;
        const py = Math.sin(a) * n.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    for (let i = 0; i < sides; i += 2) {
        const a = (i * Math.PI * 2) / sides;
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * n.radius, Math.sin(a) * n.radius);
    }
    ctx.stroke();
    ctx.restore();
}

function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function drawSpinningCoin(x, y, radius, spinPhase) {
    ctx.save();
    ctx.translate(x, y);
    const scaleX = Math.max(0.22, Math.abs(Math.cos(spinPhase)));
    ctx.scale(scaleX, 1);

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#fef9c3';
    ctx.stroke();
    ctx.restore();
}

function drawTurretStepButton(btn, symbol) {
    ctx.save();
    ctx.translate(btn.x, btn.y);

    const r = btn.r;
    ctx.fillStyle = btn.hover ? '#0284c7' : '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 2.2;
    ctx.strokeStyle = btn.hover ? '#fef08a' : '#eab308';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 22px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, 0, 1);
    ctx.restore();
}

function drawSingleTurretUnit({ seatIdx, angle, level, recoil, muzzleFlash, isElectricMode, isSelf, nickname, coins }) {
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    const spec = TURRET_SPECS[level] || TURRET_SPECS[5];
    const seatAccent = (window.BancaMultiplayer && window.BancaMultiplayer.SEAT_COLORS[seatIdx]) || '#00f2fe';

    // Dock base plate
    ctx.save();
    const dockW = 176;
    const dockH = 48;
    const dockY = seatPos.isTop ? 44 : (canvas.height - dockH);
    ctx.fillStyle = isSelf ? 'rgba(15, 23, 42, 0.95)' : 'rgba(9, 15, 29, 0.88)';
    roundRectPath(ctx, seatPos.x - dockW / 2, dockY, dockW, dockH, 16);
    ctx.fill();
    ctx.lineWidth = isSelf ? 2.4 : 1.7;
    ctx.strokeStyle = isElectricMode ? '#00f2fe' : (isSelf ? '#facc15' : seatAccent);
    ctx.stroke();
    ctx.restore();

    // Rotating Barrel
    ctx.save();
    ctx.translate(seatPos.x, seatPos.y);
    ctx.rotate(angle);
    ctx.translate(-recoil, 0);

    const bLen = spec.barrelLen * 0.92;
    const bCaliber = spec.caliber * 0.92;

    if (muzzleFlash > 0.05) {
        ctx.save();
        ctx.translate(bLen + 5, 0);
        ctx.fillStyle = isElectricMode ? '#00f2fe' : spec.color;
        ctx.globalAlpha = muzzleFlash * 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, 22 * muzzleFlash, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    if (level >= 3) {
        ctx.fillStyle = level === 5 ? '#991b1b' : spec.secondary;
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.3;
        for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(10, side * (bCaliber * 0.45));
            ctx.lineTo(24, side * (bCaliber * 0.9));
            ctx.lineTo(bLen - 9, side * (bCaliber * 0.6));
            ctx.lineTo(bLen - 5, side * (bCaliber * 0.45));
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
    }

    ctx.fillStyle = level === 5 ? '#78350f' : '#334155';
    roundRectPath(ctx, 8, -bCaliber / 2, bLen, bCaliber, 5);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isElectricMode ? '#00f2fe' : spec.color;
    ctx.stroke();

    ctx.fillStyle = isElectricMode ? '#00f2fe' : spec.color;
    roundRectPath(ctx, 15, -bCaliber * 0.24, bLen - 10, bCaliber * 0.48, 3);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(19, -1.8, bLen - 16, 3.6);
    ctx.restore();

    // Turret Hub
    ctx.save();
    ctx.translate(seatPos.x, seatPos.y);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, 33, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = isSelf ? '#facc15' : seatAccent;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#091326';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 11px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`CẤP ${level}`, 0, -3);

    ctx.fillStyle = isElectricMode ? '#00f2fe' : '#fde047';
    ctx.font = '700 9px Chakra Petch, sans-serif';
    ctx.fillText(`-${spec.cost} XU`, 0, 9);
    ctx.restore();

    // Player Nameplate Tag
    ctx.save();
    const tagW = 148;
    const tagH = 20;
    const tagY = seatPos.isTop ? 46 : (canvas.height - 22);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
    roundRectPath(ctx, seatPos.x - tagW / 2, tagY, tagW, tagH, 6);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = isSelf ? '#fde047' : seatAccent;
    ctx.stroke();

    ctx.fillStyle = isSelf ? '#fde047' : '#e2e8f0';
    ctx.font = '800 10px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shortName = String(nickname || 'Người Chơi').slice(0, 11);
    const labelText = isSelf
        ? `⭐ BẠN: ${shortName}`
        : `${shortName} • ${(Number(coins) || 0).toLocaleString('vi-VN')}`;
    ctx.fillText(labelText, seatPos.x, tagY + tagH / 2 + 0.5);
    ctx.restore();
}

function drawEmptySeatSlot(seatIdx) {
    const seatPos = SEAT_POSITIONS[seatIdx];
    const dockW = 152;
    const dockH = 30;
    const dockY = seatPos.isTop ? 46 : (canvas.height - dockH - 4);
    ctx.save();
    ctx.globalAlpha = 0.48;
    ctx.fillStyle = '#091122';
    roundRectPath(ctx, seatPos.x - dockW / 2, dockY, dockW, dockH, 10);
    ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 10px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🪑 ${seatPos.label} • TRỐNG`, seatPos.x, dockY + dockH / 2 + 1);
    ctx.restore();
}

function drawTurretAndDocks(time, activeLockTarget) {
    const mySeatIdx = getMySeatIndex();
    const spec = TURRET_SPECS[cannon.level];
    const isElectricMode = electricPinFramesRemaining > 0;
    cannon.gearAngle += isElectricMode ? 0.06 : 0.025;

    // 1. Draw remote teammates & empty seats across all 4 positions
    const occupiedSeats = new Map();
    occupiedSeats.set(mySeatIdx, { isSelf: true });
    if (window.BancaMultiplayer && !window.BancaMultiplayer.isSolo()) {
        window.BancaMultiplayer.getPeers().forEach((peer) => {
            occupiedSeats.set(peer.seat, { isSelf: false, peer });
        });
    }

    for (let s = 0; s < SEAT_POSITIONS.length; s++) {
        if (s === mySeatIdx) continue;
        const entry = occupiedSeats.get(s);
        if (entry && entry.peer) {
            const p = entry.peer;
            drawSingleTurretUnit({
                seatIdx: s,
                angle: p.angle,
                level: p.level,
                recoil: p.recoil,
                muzzleFlash: p.muzzleFlash,
                isElectricMode: p.electricFrames > 0,
                isSelf: false,
                nickname: p.nickname,
                coins: p.coins
            });
        } else if (!window.BancaMultiplayer || !window.BancaMultiplayer.isSolo()) {
            drawEmptySeatSlot(s);
        }
    }

    // 2. Local aiming preview & lock reticle
    drawLaserAimPreview(time);

    if (!laserAimMode) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([7, 7]);
        ctx.lineDashOffset = -time * 0.05;
        ctx.moveTo(cannon.x + Math.cos(cannon.angle) * 62, cannon.y + Math.sin(cannon.angle) * 62);
        const aimLen = activeLockTarget ? Math.hypot(activeLockTarget.x - cannon.x, activeLockTarget.y - cannon.y) : 250;
        ctx.lineTo(cannon.x + Math.cos(cannon.angle) * aimLen, cannon.y + Math.sin(cannon.angle) * aimLen);
        ctx.strokeStyle = isElectricMode ? '#00f2fe' : (activeLockTarget ? '#ef4444' : spec.color);
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = isElectricMode ? 2.8 : 2;
        ctx.stroke();
        ctx.restore();
    }

    if (activeLockTarget) {
        ctx.save();
        ctx.translate(activeLockTarget.x, activeLockTarget.y);
        ctx.rotate(time * (isElectricMode ? 0.008 : 0.004));
        ctx.strokeStyle = isElectricMode ? '#00f2fe' : '#ef4444';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.moveTo(-44, 0); ctx.lineTo(-20, 0);
        ctx.moveTo(20, 0); ctx.lineTo(44, 0);
        ctx.moveTo(0, -44); ctx.lineTo(0, -20);
        ctx.moveTo(0, 20); ctx.lineTo(0, 44);
        ctx.stroke();

        if (isElectricMode) {
            ctx.rotate(-time * 0.008);
            const secLeft = Math.ceil(electricPinFramesRemaining / 60);
            ctx.fillStyle = '#fef08a';
            ctx.font = '800 11px Orbitron, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`⚡ GHIM TÂM (${secLeft}s)`, 0, 46);
        }
        ctx.restore();
    }

    if (rapidFireArmorBuff > 0.03) {
        const buffPct = Math.round(rapidFireArmorBuff * 100);
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        roundRectPath(ctx, WORLD_W / 2 - 110, WORLD_H - 30, 220, 20, 6);
        ctx.fill();
        ctx.strokeStyle = buffPct > 28 ? '#ef4444' : '#f59e0b';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.fillStyle = buffPct > 28 ? '#fca5a5' : '#fde047';
        ctx.font = '800 10px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`🛡️ BẮN NHANH: GIÁP CÁ +${buffPct}%`, WORLD_W / 2, WORLD_H - 20);
        ctx.restore();
    }

    // 3. Draw local player's turret & +/- step buttons
    drawSingleTurretUnit({
        seatIdx: mySeatIdx,
        angle: cannon.angle,
        level: cannon.level,
        recoil: cannon.recoil,
        muzzleFlash: cannon.muzzleFlash,
        isElectricMode,
        isSelf: true,
        nickname: getMyNickname(),
        coins: score
    });

    drawTurretStepButton(cannon.minusBtn, '−');
    drawTurretStepButton(cannon.plusBtn, '+');

    drawAdjacentCoinBox(time);
    drawRightTacticalDock(time);
}

function drawAdjacentCoinBox(time) {
    const box = cannon.coinBox;
    ctx.save();

    const centerX = box.x + box.w / 2;
    const centerY = box.y + box.h / 2;
    const scale = 1 + coinBoxPulse * 0.08;
    ctx.translate(centerX, centerY);
    ctx.scale(scale, scale);
    ctx.translate(-centerX, -centerY);

    ctx.fillStyle = '#0f172a';
    roundRectPath(ctx, box.x, box.y, box.w, box.h, 14);
    ctx.fill();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = score < 80 ? '#f43f5e' : '#facc15';
    ctx.stroke();

    ctx.fillStyle = '#030712';
    roundRectPath(ctx, box.x + 6, box.y + 6, box.w - 12, box.h - 12, 10);
    ctx.fill();

    drawSpinningCoin(box.coinTargetX, box.coinTargetY, 16, time * 0.005);

    ctx.fillStyle = '#34d399';
    ctx.font = '700 9.5px Chakra Petch, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('VÍ XU ĐỒNG BỘ SẢNH', box.x + 52, box.y + 10);

    ctx.fillStyle = score < 80 ? '#fb7185' : '#ffd700';
    ctx.font = '900 22px Orbitron, monospace';
    ctx.textBaseline = 'bottom';
    ctx.fillText(formattedScore, box.x + 52, box.y + box.h - 9);
    ctx.restore();

    const rb = cannon.rechargeBtn;
    ctx.save();
    ctx.fillStyle = (score < 200 || rb.hover) ? '#059669' : '#0f172a';
    roundRectPath(ctx, rb.x, rb.y, rb.w, rb.h, 8);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = score < 200 ? '#6ee7b7' : '#38bdf8';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🎁 +NẠP 1.000 XU MIỄN PHÍ', rb.x + rb.w / 2, rb.y + rb.h / 2 + 1);
    ctx.restore();
}

function drawSkillButton(btn, skillId, now) {
    const cfg = SKILLS_CONFIG[skillId];
    const elapsed = now - cfg.lastUsed;
    const onCooldown = elapsed < cfg.cooldown;
    const cdRatio = onCooldown ? Math.max(0, 1 - elapsed / cfg.cooldown) : 0;
    const isLaserWaiting = (skillId === 'laser' && laserAimMode);
    const isElectricActive = (skillId === 'electric' && electricPinFramesRemaining > 0);

    ctx.save();
    ctx.fillStyle = isLaserWaiting ? '#831843' : (isElectricActive ? '#713f12' : (btn.hover ? '#1e293b' : '#090f1d'));
    roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 10);
    ctx.fill();

    if (onCooldown && !isElectricActive) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        roundRectPath(ctx, btn.x, btn.y + btn.h * (1 - cdRatio), btn.w, btn.h * cdRatio, 8);
        ctx.fill();
    }

    ctx.lineWidth = (isLaserWaiting || isElectricActive) ? 2.5 : 1.6;
    ctx.strokeStyle = (onCooldown && !isElectricActive) ? '#475569' : cfg.color;
    roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 10);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 12px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${cfg.icon} [${cfg.key}]`, btn.x + btn.w / 2, btn.y + 16);

    ctx.fillStyle = cfg.color;
    ctx.font = '800 9.5px Chakra Petch, sans-serif';
    ctx.fillText(isLaserWaiting ? 'ĐANG NGẮM' : cfg.name, btn.x + btn.w / 2, btn.y + 31);

    const stockQty = skillInventory[skillId] || 0;
    ctx.fillStyle = isElectricActive ? '#4ade80' : (onCooldown ? '#94a3b8' : (stockQty > 0 ? '#4ade80' : '#fef08a'));
    ctx.font = '900 10px Orbitron, sans-serif';
    if (isElectricActive) {
        ctx.fillText(`${Math.ceil(electricPinFramesRemaining / 60)}s`, btn.x + btn.w / 2, btn.y + 45);
    } else if (onCooldown) {
        ctx.fillText(`${((cfg.cooldown - elapsed) / 1000).toFixed(0)}s`, btn.x + btn.w / 2, btn.y + 45);
    } else if (stockQty > 0) {
        ctx.fillText(`KHO x${stockQty}`, btn.x + btn.w / 2, btn.y + 45);
    } else {
        ctx.fillText(`-${cfg.cost}`, btn.x + btn.w / 2, btn.y + 45);
    }

    // Highlight stock badge in top-right corner when player has free DB skill items
    if (stockQty > 0) {
        const badgeText = `x${stockQty}`;
        const bw = Math.max(20, badgeText.length * 7 + 8);
        const bx = btn.x + btn.w - bw + 3;
        const by = btn.y - 6;
        ctx.fillStyle = '#059669';
        roundRectPath(ctx, bx, by, bw, 15, 7);
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#a7f3d0';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 9px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + bw / 2, by + 8);
    }

    ctx.restore();
}

function drawRightTacticalDock(now) {
    drawSkillButton(cannon.skillBtns.freeze, 'freeze', now);
    drawSkillButton(cannon.skillBtns.laser, 'laser', now);
    drawSkillButton(cannon.skillBtns.electric, 'electric', now);

    const ab = cannon.autoBtn;
    ctx.save();
    ctx.fillStyle = autoFire ? '#059669' : (ab.hover ? '#1e293b' : '#0f172a');
    roundRectPath(ctx, ab.x, ab.y, ab.w, ab.h, 8);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = autoFire ? '#34d399' : '#38bdf8';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(autoFire ? '⚡ TỰ BẮN: BẬT' : '⚡ TỰ BẮN: TẮT', ab.x + ab.w / 2, ab.y + ab.h / 2 + 1);
    ctx.restore();

    const lb = cannon.lockBtn;
    ctx.save();
    ctx.fillStyle = lockBoss ? '#be123c' : (lb.hover ? '#1e293b' : '#0f172a');
    roundRectPath(ctx, lb.x, lb.y, lb.w, lb.h, 8);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = lockBoss ? '#fda4af' : '#f59e0b';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lockBoss ? '🎯 KHÓA BOSS: BẬT' : '🎯 KHÓA BOSS', lb.x + lb.w / 2, lb.y + lb.h / 2 + 1);
    ctx.restore();

    const sb = cannon.summonBtn;
    ctx.save();
    ctx.fillStyle = sb.hover ? '#f43f5e' : '#e11d48';
    roundRectPath(ctx, sb.x, sb.y, sb.w, sb.h, 8);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#fef08a';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 11px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🐉 TRIỆU HỒI BOSS NGAY', sb.x + sb.w / 2, sb.y + sb.h / 2 + 1);
    ctx.restore();
}

// ==========================================
// 11. VÒNG LẶP CHÍNH 60 FPS (GAME LOOP)
// ==========================================
function gameLoop(time) {
    if (document.hidden || window.arcadeIsPortraitLocked) {
        isMouseDown = false;
        activeGameTouchId = null;
        requestAnimationFrame(gameLoop);
        return;
    }
    frameCount++;
    if (time - lastFpsUpdate >= 500) {
        const currentFps = Math.min(60, Math.round((frameCount * 1000) / (time - lastFpsUpdate)));
        fpsCounterEl.textContent = currentFps;
        frameCount = 0;
        lastFpsUpdate = time;
    }

    if (freezeFramesRemaining > 0) freezeFramesRemaining--;
    if (electricPinFramesRemaining > 0) electricPinFramesRemaining--;

    // Giảm dần buff giáp khi ngừng bắn hoặc bắn chậm lại
    if (rapidFireArmorBuff > 0) {
        rapidFireArmorBuff = Math.max(0, rapidFireArmorBuff - 0.0018);
    }

    ctx.save();
    if (screenShake > 0.5) {
        const dx = (Math.random() - 0.5) * screenShake;
        const dy = (Math.random() - 0.5) * screenShake;
        ctx.translate(dx, dy);
        screenShake *= 0.85;
    } else {
        screenShake = 0;
    }

    drawOceanBackground(time);

    let activeLockTarget = null;
    if (electricPinFramesRemaining > 0) {
        if (!pinnedElectricTarget || pinnedElectricTarget.isDead || !fishes.includes(pinnedElectricTarget) ||
            pinnedElectricTarget.x < 0 || pinnedElectricTarget.x > canvas.width) {
            pinnedElectricTarget = getLockedTarget();
        }
        activeLockTarget = pinnedElectricTarget;
    } else if (lockBoss) {
        activeLockTarget = getLockedTarget();
    }

    if (activeLockTarget && !laserAimMode) {
        cannon.angle = clampTurretAngle(Math.atan2(activeLockTarget.y - cannon.y, activeLockTarget.x - cannon.x));
    }

    if (!laserAimMode && (isMouseDown || autoFire || (electricPinFramesRemaining > 0 && activeLockTarget) || (lockBoss && activeLockTarget))) {
        tryShoot(time);
    }

    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.stepPeersFrame();
    }
    cannon.recoil *= 0.82;
    cannon.muzzleFlash *= 0.78;
    coinBoxPulse *= 0.85;

    for (let i = fishes.length - 1; i >= 0; i--) {
        const f = fishes[i];
        if (f.stunFrames > 0) f.stunFrames--;
        if (f.frozenFrames > 0) f.frozenFrames--;
        const freezeFactor = f.frozenFrames > 0 ? 0.08 : 1.0;
        const stunFactor = f.stunFrames > 0 ? 0.25 : 1.0;
        const bossEnrageBoost = (f.tier === 'boss' && f.hp < f.maxHp * 0.4) ? 1.35 : 1.0;

        f.x += f.speed * freezeFactor * stunFactor * bossEnrageBoost * f.dir;
        f.y = f.baseY + Math.sin(time * f.waveFreq + f.waveOffset) * f.waveAmp;
        if (f.hitFlash > 0) f.hitFlash--;

        drawCreature(f, time);

        const offMargin = f.size * 2.6;
        if (f.tier === 'boss') {
            if (f.dir === 1 && f.x > canvas.width + offMargin * 0.6) {
                if (f.turnsRemaining > 0) {
                    f.dir = -1;
                    f.turnsRemaining--;
                } else {
                    addFloatingText(canvas.width - 180, f.y, `💨 ${f.name} ĐÃ LẶN TRỐN MẤT!`, '#f43f5e', 1.05);
                    fishes.splice(i, 1);
                }
            } else if (f.dir === -1 && f.x < -offMargin * 0.6) {
                if (f.turnsRemaining > 0) {
                    f.dir = 1;
                    f.turnsRemaining--;
                } else {
                    addFloatingText(180, f.y, `💨 ${f.name} ĐÃ LẶN TRỐN MẤT!`, '#f43f5e', 1.05);
                    fishes.splice(i, 1);
                }
            }
        } else {
            if ((f.dir === 1 && f.x > canvas.width + offMargin) || (f.dir === -1 && f.x < -offMargin)) {
                fishes.splice(i, 1);
            }
        }
    }

    drawAndUpdateLasers();
    drawAndUpdateLightningArcs();
    if (typeof updateAndDrawActiveDrills === 'function') {
        updateAndDrawActiveDrills();
    }
    if (typeof updateAndDrawTimeBombs === 'function') {
        updateAndDrawTimeBombs();
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];

        if (b.isElectric && b.lockedFish && !b.lockedFish.isDead && fishes.includes(b.lockedFish)) {
            const ang = Math.atan2(b.lockedFish.y - b.y, b.lockedFish.x - b.x);
            b.vx = Math.cos(ang) * 25;
            b.vy = Math.sin(ang) * 25;
        }

        b.x += b.vx;
        b.y += b.vy;

        let bounced = false;
        if (b.x <= b.radius) {
            b.x = b.radius;
            b.vx = Math.abs(b.vx);
            bounced = true;
        } else if (b.x >= canvas.width - b.radius) {
            b.x = canvas.width - b.radius;
            b.vx = -Math.abs(b.vx);
            bounced = true;
        }

        if (b.y <= b.radius) {
            b.y = b.radius;
            b.vy = Math.abs(b.vy);
            bounced = true;
        } else if (b.y >= canvas.height - b.radius) {
            b.y = canvas.height - b.radius;
            b.vy = -Math.abs(b.vy);
            bounced = true;
        }

        if (bounced) {
            b.bounces++;
            sound.playBounce();
            if (b.bounces > b.maxBounces) {
                bullets.splice(i, 1);
                continue;
            }
        }

        drawBullet(b);

        let hitFish = false;

        if (b.isElectric && b.lockedFish && !b.lockedFish.isDead && fishes.includes(b.lockedFish)) {
            const f = b.lockedFish;
            const dx = b.x - f.x;
            const dy = b.y - f.y;
            const hitR = f.size * 0.85 + b.radius;
            if (dx * dx + dy * dy < hitR * hitR) {
                hitFish = true;
                triggerElectricShockHit(f, b.power, b);
            }
        } else {
            for (let j = fishes.length - 1; j >= 0; j--) {
                const f = fishes[j];
                if (f.isDead) continue;
                const dx = b.x - f.x;
                const dy = b.y - f.y;
                const hitR = f.size * 0.88 + b.radius;
                if (dx * dx + dy * dy < hitR * hitR) {
                    hitFish = true;
                    if (b.isElectric) {
                        triggerElectricShockHit(f, b.power, b);
                    } else {
                        sound.playNetHit(b.level);
                        if (nets.length >= 18) nets.shift();
                        nets.push({
                            x: b.x,
                            y: b.y,
                            radius: 16,
                            maxRadius: b.netRadius,
                            color: b.color,
                            level: b.level,
                            alpha: 1,
                            rotation: Math.random() * Math.PI
                        });

                        for (let k = fishes.length - 1; k >= 0; k--) {
                            const target = fishes[k];
                            if (target.isDead) continue;
                            const tdx = b.x - target.x;
                            const tdy = b.y - target.y;
                            const aoeR = b.netRadius + target.size * 0.55;
                            if (tdx * tdx + tdy * tdy <= aoeR * aoeR) {
                                const effectiveArmor = Math.min(0.82, (target.armor || 0) + rapidFireArmorBuff);
                                const isIced = target.frozenFrames > 0;
                                const armorFactor = isIced
                                    ? (1 - rapidFireArmorBuff * 0.5)
                                    : (1 - effectiveArmor);

                                const dmg = b.power * armorFactor * (isIced ? 1.25 : 1.0);
                                applyBulletDamage(target, dmg, b.ownerId, b.ownerNick);
                                target.hitFlash = 5;
                            }
                        }
                    }
                    break;
                }
            }
        }

        if (hitFish) {
            bullets.splice(i, 1);
        }
    }

    // Quét tất cả cá bị tiêu diệt (bởi Đạn, Laze, Sét, Mũi Khoan hoặc Bom Hẹn Giờ 3 Giây)
    sweepDeadFishes();

    for (let i = nets.length - 1; i >= 0; i--) {
        const n = nets[i];
        n.radius += (n.maxRadius - n.radius) * 0.25;
        n.alpha -= 0.048;
        n.rotation += 0.018;
        drawNet(n);
        if (n.alpha <= 0) nets.splice(i, 1);
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.radius += (sw.maxRadius - sw.radius) * 0.18;
        sw.alpha -= 0.045;
        if (sw.alpha <= 0) {
            shockwaves.splice(i, 1);
            continue;
        }
        ctx.save();
        ctx.globalAlpha = sw.alpha;
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = sw.lineWidth;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    if (particles.length > 0) {
        ctx.save();
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.alpha -= p.decay;

            if (p.alpha <= 0) {
                particles.splice(i, 1);
                continue;
            }

            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    drawTurretAndDocks(time, activeLockTarget);

    for (let i = teammateVisualCoins.length - 1; i >= 0; i--) {
        const vc = teammateVisualCoins[i];
        if (vc.delay > 0) {
            vc.delay--;
            continue;
        }
        vc.t += vc.speed;
        const t = Math.min(1, vc.t);
        const invT = 1 - t;
        const vx = invT * invT * vc.startX + 2 * invT * t * vc.cpX + t * t * vc.destX;
        const vy = invT * invT * vc.startY + 2 * invT * t * vc.cpY + t * t * vc.destY;
        drawSpinningCoin(vx, vy, 8.5, time * 0.018 + vc.spinPhase);
        if (vc.t >= 1) teammateVisualCoins.splice(i, 1);
    }

    for (let i = flyingCoins.length - 1; i >= 0; i--) {
        const fc = flyingCoins[i];
        if (fc.delay > 0) {
            fc.delay--;
            continue;
        }

        fc.t += fc.speed;
        const t = Math.min(1, fc.t);
        const invT = 1 - t;

        fc.x = invT * invT * fc.startX + 2 * invT * t * fc.cpX + t * t * cannon.coinBox.coinTargetX;
        fc.y = invT * invT * fc.startY + 2 * invT * t * fc.cpY + t * t * cannon.coinBox.coinTargetY;

        drawSpinningCoin(fc.x, fc.y, 11, time * 0.018 + fc.spinPhase);

        if (fc.t >= 1) {
            pendingScore = Math.max(0, pendingScore - fc.value);
            saveWalletToStorage(score + fc.value, true);
            coinBoxPulse = 1.0;
            sound.playCoinCollect();
            flyingCoins.splice(i, 1);
        }
    }

    for (let i = jackpotBadges.length - 1; i >= 0; i--) {
        const jb = jackpotBadges[i];
        jb.life--;
        jb.scale = Math.min(1.0, jb.scale + 0.08);
        jb.rotation += 0.025;

        ctx.save();
        ctx.translate(jb.x, jb.y);
        ctx.scale(jb.scale, jb.scale);
        ctx.globalAlpha = Math.min(1, jb.life / 25);

        ctx.fillStyle = '#78350f';
        ctx.beginPath();
        ctx.arc(0, 0, 58, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = '800 12px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🎉 NỔ HŨ ĐẠI BOSS 🎉', 0, -20);

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 11px Chakra Petch, sans-serif';
        ctx.fillText(jb.bossName, 0, -4);

        ctx.fillStyle = '#ffd700';
        ctx.font = '900 22px Orbitron, sans-serif';
        ctx.fillText(jb.rewardText, 0, 22);
        ctx.restore();

        if (jb.life <= 0) jackpotBadges.splice(i, 1);
    }

    drawJackpotShow(time);

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        const ft = floatingTexts[i];
        ft.y -= 1.3;
        ft.alpha -= 0.026;

        if (ft.alpha <= 0) {
            floatingTexts.splice(i, 1);
            continue;
        }

        ctx.save();
        ctx.globalAlpha = ft.alpha;
        ctx.font = `900 ${Math.round(18 * ft.scale)}px Orbitron, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
    }

    if (bossWarningBanner.alpha > 0.01) {
        bossWarningBanner.alpha -= 0.008;
        ctx.save();
        ctx.globalAlpha = Math.min(1, bossWarningBanner.alpha * 1.4);
        const bw = Math.min(620, canvas.width - 30);
        const bx = (canvas.width - bw) / 2;
        const by = 58;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        roundRectPath(ctx, bx, by, bw, 50, 12);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = bossWarningBanner.color;
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = '800 14px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bossWarningBanner.text, canvas.width / 2, by + 20);

        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 11px Chakra Petch, sans-serif';
        ctx.fillText(bossWarningBanner.subtext, canvas.width / 2, by + 38);
        ctx.restore();
    }

    ctx.restore();
    requestAnimationFrame(gameLoop);
}

function buildHostWorldSnapshot() {
    return {
        lv: oceanLevel,
        exp: Math.round(currentExp),
        list: fishes
            .filter((f) => !f.isDead)
            .map((f) => ({
                ...serializeFishPacket(f),
                fr: Math.round(f.frozenFrames || 0)
            }))
    };
}

function applyRemoteWorldSnapshot(snap) {
    if (!snap || !Array.isArray(snap.list)) return;
    if (typeof snap.lv === 'number' && snap.lv !== oceanLevel) {
        oceanLevel = snap.lv;
        expToNextLevel = Math.round(450 * Math.pow(1.32, oceanLevel - 1));
        rewardMultiplier = 1 + (oceanLevel - 1) * 0.10;
        rebuildBackgroundCache();
    }
    if (typeof snap.exp === 'number') {
        currentExp = snap.exp;
    }
    updateProgressionHUD();

    const byFid = new Map();
    for (let i = 0; i < fishes.length; i++) {
        if (fishes[i].fid) byFid.set(fishes[i].fid, fishes[i]);
    }

    const aliveIds = new Set();
    for (const pkt of snap.list) {
        aliveIds.add(pkt.fid);
        const existing = byFid.get(pkt.fid);
        if (existing) {
            existing.x += (pkt.x - existing.x) * 0.35;
            existing.dir = pkt.d;
            existing.hp = pkt.hp;
            existing.turnsRemaining = pkt.tr;
            if (typeof pkt.fr === 'number') existing.frozenFrames = pkt.fr;
        } else {
            spawnFishFromNetwork(pkt, true);
        }
    }

    for (let i = fishes.length - 1; i >= 0; i--) {
        const f = fishes[i];
        if (f.fid && !aliveIds.has(f.fid)) {
            fishes.splice(i, 1);
        }
    }
}

async function bindMultiplayerRoomUI(profile) {
    const roomBtn = document.getElementById('roomPickerBtn');
    const roomStatusText = document.getElementById('roomStatusText');
    const roomModal = document.getElementById('roomModal');
    const closeRoomBtn = document.getElementById('closeRoomModalBtn');
    const seatsGrid = document.getElementById('roomSeatsGrid');
    const customForm = document.getElementById('customRoomForm');
    const customInput = document.getElementById('customRoomInput');
    const soloBtn = document.getElementById('playSoloRoomBtn');

    if (!window.BancaMultiplayer) return;

    const openModal = () => roomModal && roomModal.classList.add('is-open');
    const closeModal = () => roomModal && roomModal.classList.remove('is-open');

    if (roomBtn) roomBtn.addEventListener('click', openModal);
    if (closeRoomBtn) closeRoomBtn.addEventListener('click', closeModal);
    if (roomModal) {
        roomModal.addEventListener('click', (e) => {
            if (e.target === roomModal) closeModal();
        });
    }

    document.querySelectorAll('[data-room]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const targetRoom = btn.getAttribute('data-room');
            closeModal();
            await window.BancaMultiplayer.joinRoom(targetRoom, 0);
        });
    });

    if (customForm) {
        customForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const code = (customInput.value || '').trim();
            if (!code) return;
            closeModal();
            await window.BancaMultiplayer.joinRoom(code, 99);
        });
    }

    if (soloBtn) {
        soloBtn.addEventListener('click', async () => {
            closeModal();
            await window.BancaMultiplayer.joinRoom('SOLO', 0);
        });
    }

    return window.BancaMultiplayer.init(profile, {
        getLocalCoins: () => score,
        getLocalLevel: () => cannon.level,
        onSeatChange: (newSeat) => {
            updateLayout();
            const sp = SEAT_POSITIONS[newSeat] || SEAT_POSITIONS[0];
            cannon.angle = sp.isTop ? Math.PI / 2 : -Math.PI / 2;
        },
        onHostPromoted: () => {
            if (fishes.length === 0) seedInitialOceanForHost();
        },
        onHostReadyToSeed: () => {
            if (fishes.length === 0) seedInitialOceanForHost();
        },
        onRoomResetWorld: (isSolo) => {
            fishes.length = 0;
            bullets.length = 0;
            activeLasers.length = 0;
            activeDrills.length = 0;
            activeTimeBombs.length = 0;
            updateLayout();
            if (isSolo) seedInitialOceanForHost();
        },
        onRoomFull: (fullCode) => {
            addFloatingText(WORLD_W / 2, WORLD_H / 2 - 40, `⚠️ PHÒNG ${fullCode} ĐÃ ĐỦ 4/4 NGƯỜI!`, '#f43f5e', 1.1);
        },
        onRequestWorldSnapshot: () => buildHostWorldSnapshot(),
        onWorldSync: (snap) => applyRemoteWorldSnapshot(snap),
        onRemoteFishSpawn: (pkt) => spawnFishFromNetwork(pkt, false),
        onRemoteFishKill: (pkt) => {
            let deadFish = null;
            for (let i = fishes.length - 1; i >= 0; i--) {
                if (fishes[i].fid === pkt.fid) {
                    deadFish = fishes[i];
                    deadFish.isDead = true;
                    fishes.splice(i, 1);
                    break;
                }
            }
            if (deadFish) {
                if (typeof pkt.x === 'number') deadFish.x = pkt.x;
                if (typeof pkt.y === 'number') deadFish.y = pkt.y;
                onFishDefeated(deadFish, pkt.killerId, pkt.killerNick);
            }
        },
        onRemoteShot: (pkt, peer) => {
            let locked = null;
            if (pkt.el && pkt.tf) {
                locked = fishes.find((f) => f.fid === pkt.tf) || null;
            }
            spawnTurretBullet({
                seatIdx: pkt.s,
                angle: pkt.a,
                level: pkt.lv || 5,
                isElectricMode: Boolean(pkt.el),
                lockedFish: locked,
                ownerId: pkt.cid || pkt.u,
                ownerNick: pkt.nick || (peer ? peer.nickname : 'Đồng Đội')
            });
        },
        onRemoteSkill: (pkt, peer) => {
            const seatPos = SEAT_POSITIONS[pkt.s] || SEAT_POSITIONS[0];
            const actorName = pkt.nick || (peer ? peer.nickname : 'Đồng Đội');
            if (pkt.type === 'freeze') {
                sound.playFreezeSkill();
                freezeFramesRemaining = FREEZE_DURATION_FRAMES;
                applyFreezeChance(pkt.fids || []);
                shockwaves.push({
                    x: seatPos.x,
                    y: seatPos.y,
                    radius: 20,
                    maxRadius: WORLD_W,
                    color: '#38bdf8',
                    alpha: 0.9,
                    lineWidth: 8
                });
                addFloatingText(WORLD_W / 2, WORLD_H / 2 - 40, `❄️ ${actorName.toUpperCase()} KÍCH HOẠT ĐÓNG BĂNG!`, '#38bdf8', 1.05);
            } else if (pkt.type === 'laser') {
                sound.playLaserBlast();
                screenShake = Math.max(screenShake, 10);
                activeLasers.push({
                    x: seatPos.x,
                    y: seatPos.y,
                    angle: pkt.a,
                    life: 65,
                    maxLife: 65,
                    width: 72,
                    tickCounter: 0,
                    ownerId: pkt.cid || pkt.u,
                    ownerNick: actorName
                });
            } else if (pkt.type === 'electric') {
                sound.playElectricZap();
                shockwaves.push({
                    x: seatPos.x,
                    y: seatPos.y,
                    radius: 15,
                    maxRadius: 280,
                    color: '#facc15',
                    alpha: 0.9,
                    lineWidth: 6
                });
                addFloatingText(seatPos.x, seatPos.isTop ? 130 : WORLD_H - 110, `⚡ ${actorName}: ĐẠN ĐIỆN 20S!`, '#facc15', 0.9);
            }
        },
        onHostSpawnBossRequest: () => {
            spawnBoss(null, true);
        },
        onRoomState: (st) => {
            const dotEl = roomBtn ? roomBtn.querySelector('.room-dot') : null;
            if (dotEl) {
                if (st.connState === 'connecting' || st.connState === 'reconnecting') {
                    dotEl.style.background = '#facc15';
                    dotEl.style.boxShadow = '0 0 8px #facc15';
                } else {
                    dotEl.style.background = '#4ade80';
                    dotEl.style.boxShadow = '0 0 8px #4ade80';
                }
            }
            if (roomStatusText) {
                if (st.isSolo) {
                    roomStatusText.textContent = 'CHƠI ĐƠN (1/1)';
                } else if (st.connState === 'connecting') {
                    roomStatusText.textContent = `ĐANG NỐI ${st.room}...`;
                } else if (st.connState === 'reconnecting') {
                    roomStatusText.textContent = `KẾT NỐI LẠI ${st.room}...`;
                } else {
                    roomStatusText.textContent = `${st.room} (${st.playerCount}/${st.maxSeats})`;
                }
            }
            document.querySelectorAll('[data-room]').forEach((btn) => {
                btn.classList.toggle('is-current', !st.isSolo && btn.getAttribute('data-room') === st.room);
            });
            if (seatsGrid) {
                const bySeat = new Map();
                st.members.forEach((m) => bySeat.set(m.seat, m));
                const html = [];
                for (let s = 0; s < 4; s++) {
                    const m = bySeat.get(s);
                    const sName = window.BancaMultiplayer.SEAT_NAMES[s];
                    if (m) {
                        const safeNick = String(m.nickname || 'Người Chơi')
                            .replace(/&/g, '&amp;')
                            .replace(/</g, '&lt;')
                            .replace(/>/g, '&gt;');
                        const tags = `${m.isSelf ? '⭐ Bạn' : ''}${m.isHost ? ' 👑Host' : ''}`.trim();
                        html.push(`
                            <div class="seat-card" style="border-color:${window.BancaMultiplayer.SEAT_COLORS[s]}66">
                                <div class="seat-card-label">${sName} ${tags ? '• ' + tags : ''}</div>
                                <div class="seat-card-player">${safeNick} • ${(Number(m.coins) || 0).toLocaleString('vi-VN')} XU</div>
                            </div>
                        `);
                    } else {
                        html.push(`
                            <div class="seat-card">
                                <div class="seat-card-label">${sName}</div>
                                <div class="seat-card-player" style="color:#64748b;">Ghế trống — Đang chờ...</div>
                            </div>
                        `);
                    }
                }
                seatsGrid.innerHTML = html.join('');
            }
            if (st.isHost && st.connState === 'solo' && fishes.length === 0) {
                seedInitialOceanForHost();
            }
        }
    });
}

window.onload = async function () {
    score = loadWalletFromStorage();
    updateFormattedScore();
    updateLayout();
    requestAnimationFrame(gameLoop);

    if (window.ArcadeDB) {
        const profile = await window.ArcadeDB.requireAuth('index.html');
        if (!profile) return;
        score = Math.max(0, Math.round(Number(profile.coins) || 0));
        updateFormattedScore();
        syncSkillInventoryFromProfile(profile, false);
        await bindMultiplayerRoomUI(profile);
        initFishSpawners();

        window.ArcadeDB.subscribeProfile((p, src) => {
            if (src === 'realtime') {
                score = Math.max(0, Math.round(Number(p.coins) || 0));
                updateFormattedScore();
                coinBoxPulse = 1.0;
                syncSkillInventoryFromProfile(p, true);
            } else if (src === 'skill' || src === 'load') {
                syncSkillInventoryFromProfile(p, false);
            }
            if (window.BancaMultiplayer) {
                window.BancaMultiplayer.updateMyProfile(p);
            }
        });
    } else {
        initFishSpawners();
    }
};