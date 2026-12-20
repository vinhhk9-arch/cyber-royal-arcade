/**
 * MODULE 2: BỘ MÁY BÀN BẮN CÁ 4 NGƯỜI ĐỒNG BỘ & GIAO DIỆN MỚI (game.js v10)
 * - Khung bàn chuẩn 1200x600 đồng bộ 100% tọa độ cá, đạn, laze và 4 trụ súng giữa PC & Mobile.
 * - Vật lý theo thời gian thực (dtSec + đồng hồ máy chủ getServerNowMs): khớp mọi tần số màn hình.
 * - Bố cục cạnh dưới mới:
 *   + Góc dưới trái: Khay Ví Xu + nút +1K gọn trong khay.
 *   + Trụ Ghế 1 (Dưới trái) & Trụ Ghế 2 (Dưới phải) đối xứng.
 *   + Chính giữa cạnh dưới (vừa khít giữa 2 trụ súng): Khay 3 Kỹ Năng (Đóng Băng, Ngắm Laze, Đạn Điện).
 *   + Góc dưới phải: Khay Kho Vật Phẩm (Đóng băng / Laze / Đạn điện) + Tự Bắn / Khóa Boss.
 */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });

const bgCacheCanvas = document.createElement('canvas');
const bgCacheCtx = bgCacheCanvas.getContext('2d');
const prevBgCacheCanvas = document.createElement('canvas');
const prevBgCacheCtx = prevBgCacheCanvas.getContext('2d');

// HUD DOM Elements
const stageLevelBadgeEl = document.getElementById('stageLevelBadge');
const stageNameTextEl = document.getElementById('stageNameText');
const stageBonusTextEl = document.getElementById('stageBonusText');
const expBarFillEl = document.getElementById('expBarFill');
const expTextEl = document.getElementById('expText');

// ==========================================
// 1. ĐỒNG BỘ VÍ XU SERVER-AUTHORITATIVE VỚI SUPABASE
// ==========================================
const WALLET_KEY = 'ARCADE_WALLET_COINS';
const DEFAULT_WALLET_COINS = 2500;
const walletChannel = ('BroadcastChannel' in window) ? new BroadcastChannel('ARCADE_WALLET_SYNC') : null;

let serverVerifiedCoins = DEFAULT_WALLET_COINS;
let inFlightWagerCoins = 0;
let deferredRealtimeCoins = null;
let score = DEFAULT_WALLET_COINS;
let formattedScore = '2.500';
let pendingScore = 0;

function clampCoinValue(val) {
    return window.ArcadeCoins
        ? window.ArcadeCoins.clamp(val)
        : Math.max(0, Math.round(Number(val) || 0));
}

function fmtArcadeCoin(val, compactFrom = 10000) {
    return window.ArcadeCoins
        ? window.ArcadeCoins.format(val, { compactFrom })
        : Math.round(Number(val) || 0).toLocaleString('vi-VN');
}

function updateFormattedScore() {
    formattedScore = fmtArcadeCoin(score);
}

function loadWalletFromStorage() {
    if (window.ArcadeCoins) {
        return window.ArcadeCoins.loadStoredWallet(DEFAULT_WALLET_COINS);
    }
    try {
        const raw = localStorage.getItem(WALLET_KEY);
        if (raw === null || raw.trim() === '' || !isFinite(Number(raw))) {
            localStorage.setItem(WALLET_KEY, String(DEFAULT_WALLET_COINS));
            return DEFAULT_WALLET_COINS;
        }
        return Math.max(0, Math.round(Number(raw)));
    } catch (_) {
        return DEFAULT_WALLET_COINS;
    }
}

function persistDisplayedScoreToStorage(broadcast = true) {
    try {
        const storedStr = window.ArcadeCoins ? window.ArcadeCoins.toDbIntString(score) : String(score);
        localStorage.setItem(WALLET_KEY, storedStr);
        if (broadcast && walletChannel) {
            walletChannel.postMessage({ type: 'WALLET_UPDATE', coins: score, source: 'banca' });
        }
    } catch (_) {}
}

function recomputeDisplayedWalletScore(broadcast = false) {
    if (inFlightWagerCoins <= 0 && deferredRealtimeCoins !== null) {
        serverVerifiedCoins = clampCoinValue(deferredRealtimeCoins);
        deferredRealtimeCoins = null;
    }
    const rawAvailable = serverVerifiedCoins - inFlightWagerCoins - pendingScore;
    score = clampCoinValue(Math.max(0, rawAvailable));
    updateFormattedScore();
    if (broadcast) {
        persistDisplayedScoreToStorage(true);
    }
}

function settleAllMidAirLocalBullets() {
    if (typeof bullets === 'undefined' || !Array.isArray(bullets)) return;
    for (let i = 0; i < bullets.length; i++) {
        const b = bullets[i];
        if (b && !b.isRemoteVisual && !b.serverReported) {
            reportLocalBulletToServer(b, []);
        }
    }
}

function flushPendingCoinsToWallet() {
    if (pendingScore > 0 || (typeof flyingCoins !== 'undefined' && flyingCoins.length > 0)) {
        pendingScore = 0;
        if (typeof flyingCoins !== 'undefined') flyingCoins.length = 0;
        recomputeDisplayedWalletScore(true);
    }
}

async function navigateWithWalletSync(targetFile) {
    settleAllMidAirLocalBullets();
    flushPendingCoinsToWallet();
    if (window.BancaMultiplayer) {
        await window.BancaMultiplayer.leaveChannel(true);
    }
    if (window.ArcadeDB) {
        await window.ArcadeDB.flushCoinDelta();
    }
    window.location.href = targetFile;
}

serverVerifiedCoins = loadWalletFromStorage();
recomputeDisplayedWalletScore(false);

window.addEventListener('storage', (e) => {
    if (e.key === WALLET_KEY && e.newValue !== null && inFlightWagerCoins <= 0) {
        const incoming = Number(e.newValue);
        if (isFinite(incoming) && !isNaN(incoming)) {
            serverVerifiedCoins = clampCoinValue(incoming);
            recomputeDisplayedWalletScore(false);
            coinBoxPulse = 1.0;
        }
    }
});

if (walletChannel) {
    walletChannel.onmessage = (event) => {
        if (
            event.data &&
            event.data.type === 'WALLET_UPDATE' &&
            event.data.source !== 'banca' &&
            typeof event.data.coins === 'number' &&
            inFlightWagerCoins <= 0
        ) {
            serverVerifiedCoins = clampCoinValue(event.data.coins);
            recomputeDisplayedWalletScore(false);
            coinBoxPulse = 1.0;
        }
    };
}

window.addEventListener('pageshow', () => {
    if (inFlightWagerCoins <= 0) {
        serverVerifiedCoins = loadWalletFromStorage();
        recomputeDisplayedWalletScore(false);
    }
});

window.addEventListener('beforeunload', () => {
    settleAllMidAirLocalBullets();
    flushPendingCoinsToWallet();
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushPendingCoinsToWallet();
});

const backLobbyBtnEl = document.getElementById('backLobbyBtn');
const lobbyConfirmModalEl = document.getElementById('lobbyConfirmModal');
const confirmLobbyYesBtnEl = document.getElementById('confirmLobbyYesBtn');
const closeLobbyConfirmBtnEl = document.getElementById('closeLobbyConfirmBtn');

function closeLobbyConfirmModal() {
    if (lobbyConfirmModalEl) lobbyConfirmModalEl.classList.remove('is-open');
}

if (backLobbyBtnEl) {
    backLobbyBtnEl.addEventListener('click', () => {
        if (lobbyConfirmModalEl) {
            isMouseDown = false;
            activeGameTouchId = null;
            lobbyConfirmModalEl.classList.add('is-open');
        } else {
            navigateWithWalletSync('sanhcho.html');
        }
    });
}
if (confirmLobbyYesBtnEl) {
    confirmLobbyYesBtnEl.addEventListener('click', () => {
        closeLobbyConfirmModal();
        navigateWithWalletSync('sanhcho.html');
    });
}
if (closeLobbyConfirmBtnEl) {
    closeLobbyConfirmBtnEl.addEventListener('click', closeLobbyConfirmModal);
}
if (lobbyConfirmModalEl) {
    lobbyConfirmModalEl.addEventListener('click', (e) => {
        if (e.target === lobbyConfirmModalEl) closeLobbyConfirmModal();
    });
}

// ==========================================
// 2. BỘ TỔNG HỢP ÂM THANH (WEB AUDIO API)
// ==========================================
class SoundManager {
    constructor() {
        this.enabled = true;
        this.ctx = null;
        this.shootBus = null;
        this.puffNoiseBuffer = null;
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                this.ctx = new AudioCtx();
                // Limiter dùng chung cho tiếng súng thường để bắn liên thanh không vỡ/dội ồn
                try {
                    const comp = this.ctx.createDynamicsCompressor();
                    comp.threshold.value = -14;
                    comp.knee.value = 12;
                    comp.ratio.value = 6;
                    comp.attack.value = 0.004;
                    comp.release.value = 0.12;
                    const master = this.ctx.createGain();
                    master.gain.value = 0.85;
                    comp.connect(master);
                    master.connect(this.ctx.destination);
                    this.shootBus = comp;
                } catch (_) {
                    this.shootBus = this.ctx.destination;
                }
                // Buffer white noise ngắn 0.06s tái sử dụng cho lớp hơi gió (air puff)
                try {
                    const len = Math.max(1, Math.floor(this.ctx.sampleRate * 0.06));
                    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
                    const data = buf.getChannelData(0);
                    for (let i = 0; i < len; i++) {
                        data[i] = Math.random() * 2 - 1;
                    }
                    this.puffNoiseBuffer = buf;
                } catch (_) {
                    this.puffNoiseBuffer = null;
                }
            }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
    }

    playShoot(level, isElectric = false) {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();

            if (isElectric) {
                // Âm bắn đạn điện: triangle + sine qua lọc low-pass, soft attack 5ms (êm, không gắt)
                const bus = this.shootBus || this.ctx.destination;
                const eFilter = this.ctx.createBiquadFilter();
                eFilter.type = 'lowpass';
                eFilter.frequency.setValueAtTime(1200, now);
                eFilter.frequency.exponentialRampToValueAtTime(340, now + 0.095);
                eFilter.Q.setValueAtTime(1.0, now);
                eFilter.connect(bus);

                osc.type = 'triangle';
                osc.frequency.setValueAtTime(680, now);
                osc.frequency.exponentialRampToValueAtTime(230, now + 0.05);
                osc.frequency.exponentialRampToValueAtTime(390, now + 0.095);
                gain.gain.setValueAtTime(0.001, now);
                gain.gain.linearRampToValueAtTime(0.068, now + 0.005);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
                osc.connect(gain);
                gain.connect(eFilter);
                osc.start(now);
                osc.stop(now + 0.1);

                const sub = this.ctx.createOscillator();
                const subGain = this.ctx.createGain();
                sub.type = 'sine';
                sub.frequency.setValueAtTime(340, now);
                sub.frequency.exponentialRampToValueAtTime(140, now + 0.09);
                subGain.gain.setValueAtTime(0.001, now);
                subGain.gain.linearRampToValueAtTime(0.025, now + 0.005);
                subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
                sub.connect(subGain);
                subGain.connect(eFilter);
                sub.start(now);
                sub.stop(now + 0.095);
                return;
            }

            // 5 cấp súng thường: kiểu súng hơi / giảm thanh ("pụp" trầm ấm, soft attack 5ms, lọc low-pass)
            const lvIdx = Math.max(0, Math.min(4, (Number(level) || 1) - 1));
            const presets = [
                { type: 'sine',     fStart: 290, fEnd: 95, cutoff: 750, dur: 0.085, bodyGain: 0.085, puffGain: 0.022, puffDur: 0.025 },
                { type: 'sine',     fStart: 250, fEnd: 82, cutoff: 640, dur: 0.095, bodyGain: 0.092, puffGain: 0.025, puffDur: 0.030 },
                { type: 'triangle', fStart: 215, fEnd: 70, cutoff: 520, dur: 0.110, bodyGain: 0.098, puffGain: 0.028, puffDur: 0.035 },
                { type: 'triangle', fStart: 180, fEnd: 58, cutoff: 410, dur: 0.125, bodyGain: 0.105, puffGain: 0.032, puffDur: 0.040 },
                { type: 'sine',     fStart: 145, fEnd: 44, cutoff: 300, dur: 0.145, bodyGain: 0.115, puffGain: 0.036, puffDur: 0.045, subPunch: true }
            ];
            const p = presets[lvIdx];
            const bus = this.shootBus || this.ctx.destination;
            const attack = 0.005;

            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(p.cutoff, now);
            filter.Q.setValueAtTime(0.9, now);
            filter.connect(bus);

            // Thân âm trầm ("pụp")
            osc.type = p.type;
            osc.frequency.setValueAtTime(p.fStart, now);
            osc.frequency.exponentialRampToValueAtTime(p.fEnd, now + p.dur);

            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(p.bodyGain, now + attack);
            gain.gain.exponentialRampToValueAtTime(0.001, now + p.dur);

            osc.connect(gain);
            gain.connect(filter);
            osc.start(now);
            osc.stop(now + p.dur + 0.01);

            // Lớp trầm phụ nhẹ riêng cho pháo cấp 5 để tăng độ đầm tay
            if (p.subPunch) {
                const subOsc = this.ctx.createOscillator();
                const subGain = this.ctx.createGain();
                subOsc.type = 'triangle';
                subOsc.frequency.setValueAtTime(p.fStart * 0.65, now);
                subOsc.frequency.exponentialRampToValueAtTime(34, now + p.dur);
                subGain.gain.setValueAtTime(0.001, now);
                subGain.gain.linearRampToValueAtTime(0.055, now + attack);
                subGain.gain.exponentialRampToValueAtTime(0.001, now + p.dur);
                subOsc.connect(subGain);
                subGain.connect(filter);
                subOsc.start(now);
                subOsc.stop(now + p.dur + 0.01);
            }

            // Lớp hơi gió cực ngắn (filtered white noise nhẹ)
            if (this.puffNoiseBuffer) {
                const noise = this.ctx.createBufferSource();
                noise.buffer = this.puffNoiseBuffer;
                const nGain = this.ctx.createGain();
                nGain.gain.setValueAtTime(0.001, now);
                nGain.gain.linearRampToValueAtTime(p.puffGain, now + 0.004);
                nGain.gain.exponentialRampToValueAtTime(0.001, now + p.puffDur);
                noise.connect(nGain);
                nGain.connect(filter);
                noise.start(now);
                noise.stop(now + p.puffDur + 0.01);
            }
        } catch (_) {}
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
        } catch (_) {}
    }

    playLaserAimReady() {
        if (!this.enabled || !this.ctx) return;
        try {
            // Tiếng tụ khí Kamehameha: sine + triangle dâng trầm ấm qua lọc lowpass
            const now = this.ctx.currentTime;
            const bus = this.shootBus || this.ctx.destination;
            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(1100, now);
            filter.Q.setValueAtTime(1.1, now);
            filter.connect(bus);

            const osc1 = this.ctx.createOscillator();
            const g1 = this.ctx.createGain();
            osc1.type = 'sine';
            osc1.frequency.setValueAtTime(220, now);
            osc1.frequency.exponentialRampToValueAtTime(620, now + 0.42);
            g1.gain.setValueAtTime(0.001, now);
            g1.gain.linearRampToValueAtTime(0.095, now + 0.06);
            g1.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
            osc1.connect(g1);
            g1.connect(filter);
            osc1.start(now);
            osc1.stop(now + 0.46);

            const osc2 = this.ctx.createOscillator();
            const g2 = this.ctx.createGain();
            osc2.type = 'triangle';
            osc2.frequency.setValueAtTime(330, now);
            osc2.frequency.exponentialRampToValueAtTime(760, now + 0.42);
            g2.gain.setValueAtTime(0.001, now);
            g2.gain.linearRampToValueAtTime(0.042, now + 0.08);
            g2.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
            osc2.connect(g2);
            g2.connect(filter);
            osc2.start(now);
            osc2.stop(now + 0.45);
        } catch (_) {}
    }

    playLaserBlast() {
        if (!this.enabled || !this.ctx) return;
        try {
            // Tiếng phóng Kamehameha oai phong: sub-bass trầm hùng + luồng năng lượng lọc lowpass + hơi nổ
            const now = this.ctx.currentTime;
            const bus = this.shootBus || this.ctx.destination;
            const dur = 1.1;

            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(1500, now);
            filter.frequency.exponentialRampToValueAtTime(380, now + dur);
            filter.Q.setValueAtTime(1.0, now);
            filter.connect(bus);

            // Sub-bass trầm hùng
            const sub = this.ctx.createOscillator();
            const subG = this.ctx.createGain();
            sub.type = 'sine';
            sub.frequency.setValueAtTime(110, now);
            sub.frequency.exponentialRampToValueAtTime(42, now + dur);
            subG.gain.setValueAtTime(0.001, now);
            subG.gain.linearRampToValueAtTime(0.22, now + 0.015);
            subG.gain.exponentialRampToValueAtTime(0.001, now + dur);
            sub.connect(subG);
            subG.connect(filter);
            sub.start(now);
            sub.stop(now + dur + 0.02);

            // Luồng năng lượng (triangle mượt thay sawtooth thô)
            const beam = this.ctx.createOscillator();
            const beamG = this.ctx.createGain();
            beam.type = 'triangle';
            beam.frequency.setValueAtTime(520, now);
            beam.frequency.exponentialRampToValueAtTime(160, now + dur);
            beamG.gain.setValueAtTime(0.001, now);
            beamG.gain.linearRampToValueAtTime(0.11, now + 0.012);
            beamG.gain.exponentialRampToValueAtTime(0.001, now + dur);
            beam.connect(beamG);
            beamG.connect(filter);
            beam.start(now);
            beam.stop(now + dur + 0.02);

            // Hơi nổ năng lượng đầu chưởng (tái sử dụng puffNoiseBuffer)
            if (this.puffNoiseBuffer) {
                const noise = this.ctx.createBufferSource();
                noise.buffer = this.puffNoiseBuffer;
                const nG = this.ctx.createGain();
                nG.gain.setValueAtTime(0.001, now);
                nG.gain.linearRampToValueAtTime(0.075, now + 0.008);
                nG.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
                noise.connect(nG);
                nG.connect(filter);
                noise.start(now);
                noise.stop(now + 0.065);
            }
        } catch (_) {}
    }

    playElectricZap() {
        if (!this.enabled || !this.ctx) return;
        try {
            const now = this.ctx.currentTime;
            const bus = this.shootBus || this.ctx.destination;
            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(1350, now);
            filter.frequency.exponentialRampToValueAtTime(360, now + 0.09);
            filter.Q.setValueAtTime(1.0, now);
            filter.connect(bus);

            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(960, now);
            osc.frequency.exponentialRampToValueAtTime(280, now + 0.09);
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.062, now + 0.005);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
            osc.connect(gain);
            gain.connect(filter);
            osc.start(now);
            osc.stop(now + 0.095);

            const core = this.ctx.createOscillator();
            const coreGain = this.ctx.createGain();
            core.type = 'sine';
            core.frequency.setValueAtTime(480, now);
            core.frequency.exponentialRampToValueAtTime(160, now + 0.085);
            coreGain.gain.setValueAtTime(0.001, now);
            coreGain.gain.linearRampToValueAtTime(0.022, now + 0.005);
            coreGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
            core.connect(coreGain);
            coreGain.connect(filter);
            core.start(now);
            core.stop(now + 0.09);
        } catch (_) {}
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
            gain.gain.setValueAtTime(0.025, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.035);
        } catch (_) {}
    }

    playNetHit(level) {
        if (!this.enabled || !this.ctx) return;
        // Đã xoá tiếng sawtooth chói tai của đạn cấp 5 khi chạm cá
        if (level === 5) return;
        try {
            const now = this.ctx.currentTime;
            const bus = this.shootBus || this.ctx.destination;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'triangle';
            const dur = 0.085;
            osc.frequency.setValueAtTime(210, now);
            osc.frequency.exponentialRampToValueAtTime(42, now + dur);
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.055, now + 0.004);
            gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
            osc.connect(gain);
            gain.connect(bus);
            osc.start(now);
            osc.stop(now + dur + 0.01);
        } catch (_) {}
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
        } catch (_) {}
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
        } catch (_) {}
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
        } catch (_) {}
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
        } catch (_) {}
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
        } catch (_) {}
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
        } catch (_) {}
    }
}

const sound = new SoundManager();

// ==========================================
// 3. TRẠNG THÁI GAME, KHO VẬT PHẨM & 3 KỸ NĂNG
// ==========================================
let coinBoxPulse = 0;
let itemRackPulse = 0;
let autoFire = false;
let lockBoss = false;
let isMouseDown = false;
let lastShotTime = 0;
let screenShake = 0;
let bossWarningBanner = { alpha: 0, text: '', subtext: '', color: '#fbbf24' };

const SKILLS_CONFIG = {
    freeze: {
        key: 'Q',
        name: 'ĐÓNG BĂNG',
        cost: 500,
        cooldown: 0,
        lastUsed: -99999,
        color: '#38bdf8',
        icon: '❄️'
    },
    laser: {
        key: 'W',
        name: 'KAMEHAMEHA',
        cost: 1200,
        cooldown: 5000,
        lastUsed: -99999,
        color: '#0ea5e9',
        icon: '💥'
    },
    electric: {
        key: 'E',
        name: 'ĐẠN ĐIỆN',
        cost: 1800,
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
        if (dL > 0) parts.push(`+${dL} 🎯 Laze`);
        if (dE > 0) parts.push(`+${dE} ⚡ Đạn Điện`);
        if (parts.length > 0 && typeof addFloatingText === 'function') {
            itemRackPulse = 1.35;
            addFloatingText(WORLD_W / 2, WORLD_H / 2 - 75, `🎁 NHẬN VẬT PHẨM ADMIN: ${parts.join(' • ')}`, '#4ade80', 1.15);
        }
    }

    skillInventory.freeze = nextFreeze;
    skillInventory.laser = nextLaser;
    skillInventory.electric = nextElectric;
}

const FREEZE_DURATION_MS = 6000;
const FREEZE_CHANCE = { small: 0.98, medium: 0.95, large: 0.90, special: 0.85, boss: 0.78 };
const LASER_TICK_DAMAGE = 150;

let oceanFreezeVisualUntilMs = 0;
let laserAimMode = false;
let isDraggingLaserAim = false;
let electricActiveUntilMs = 0;
let pinnedElectricTarget = null;

// ==========================================
// CẤU HÌNH CHUYỂN MÀN ĐỒNG BỘ THEO ĐỒNG HỒ PHÒNG
// - Đổi STAGE_DURATION_MS để chỉnh thời gian mỗi màn (mặc định 90 giây).
// - Muốn thêm màn mới sau này chỉ cần thêm 1 object vào mảng STAGES bên dưới.
// ==========================================
const STAGE_DURATION_MS = 90000;
const STAGE_TRANSITION_MS = 2200;

const STAGES = [
    {
        id: 'vinh-san-ho',
        name: 'VỊNH SAN HÔ',
        bgImage: 'images/bg-banca.webp',
        topColor: '#072a4f',
        midColor: '#03152c',
        botColor: '#010712',
        tintAlpha: 0.14,
        rayColor: 'rgba(56, 189, 248, 0.042)',
        waveColor: '#38bdf8',
        accentColor: '#38bdf8',
        formation: 'parallel_lanes',
        bossIds: [0, 2]
    },
    {
        id: 'hai-vuc-dung-nham',
        name: 'HẢI VỰC DUNG NHAM',
        bgImage: 'images/bg-stage-lava.webp',
        topColor: '#450a0a',
        midColor: '#240606',
        botColor: '#100202',
        tintAlpha: 0.12,
        rayColor: 'rgba(251, 146, 60, 0.055)',
        waveColor: '#fb923c',
        accentColor: '#f97316',
        formation: 'v_assault',
        bossIds: [1, 3]
    }
];
const OCEAN_STAGES = STAGES;

let currentStageIndex = -1;
let lastStageSlot = -1;
let lastStageCountdownSec = -1;
let stageTransition = {
    active: false,
    startMs: 0,
    durMs: STAGE_TRANSITION_MS,
    stageIndex: 0,
    bubbles: []
};

function getCurrentRoomStageState(roomNowMs) {
    const now = typeof roomNowMs === 'number' ? roomNowMs : (typeof getRoomServerMs === 'function' ? getRoomServerMs() : Date.now());
    const slot = Math.floor(now / STAGE_DURATION_MS);
    const index = ((slot % STAGES.length) + STAGES.length) % STAGES.length;
    const elapsedMs = ((now % STAGE_DURATION_MS) + STAGE_DURATION_MS) % STAGE_DURATION_MS;
    const remainMs = Math.max(0, STAGE_DURATION_MS - elapsedMs);
    const nextIndex = (index + 1) % STAGES.length;
    return { slot, index, nextIndex, elapsedMs, remainMs, stage: STAGES[index], nextStage: STAGES[nextIndex] };
}

function getActiveStageConfig() {
    const idx = currentStageIndex >= 0 ? currentStageIndex : 0;
    return STAGES[idx] || STAGES[0];
}

let oceanLevel = 1;
let currentExp = 0;
let expToNextLevel = 450;
let rewardMultiplier = 1.0;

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
        barrelLen: 56,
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
        barrelLen: 60,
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
        barrelLen: 64,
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
        barrelLen: 70,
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
        caliber: 30,
        barrelLen: 74,
        recoilForce: 25,
        color: '#ffd700',
        coreColor: '#ffffff',
        secondary: '#dc2626'
    }
};

// Đồng bộ giá đạn & giá kỹ năng trực tiếp từ file cấu hình trung tâm banca-rtp-config.js
if (window.BANCA_RTP_CONFIG && window.BANCA_RTP_CONFIG.weapons) {
    const wCfg = window.BANCA_RTP_CONFIG.weapons;
    if (wCfg.turretCosts) {
        Object.keys(TURRET_SPECS).forEach((lvKey) => {
            const c = Number(wCfg.turretCosts[lvKey]);
            if (isFinite(c) && c > 0) {
                TURRET_SPECS[lvKey].cost = c;
                TURRET_SPECS[lvKey].damage = c;
            }
        });
    }
    if (wCfg.skillCosts) {
        Object.keys(SKILLS_CONFIG).forEach((skKey) => {
            const sc = Number(wCfg.skillCosts[skKey]);
            if (isFinite(sc) && sc > 0) {
                SKILLS_CONFIG[skKey].cost = sc;
            }
        });
    }
}

const cannon = {
    x: 0,
    y: 0,
    angle: -Math.PI / 2,
    level: 5,
    recoil: 0,
    muzzleFlash: 0,
    gearAngle: 0,
    minusBtn: { x: 0, y: 0, r: 20, hover: false },
    plusBtn: { x: 0, y: 0, r: 20, hover: false },
    coinBox: { x: 0, y: 0, w: 202, h: 56, coinTargetX: 0, coinTargetY: 0 },
    rechargeBtn: { x: 0, y: 0, w: 42, h: 40, hover: false },
    skillTray: { x: 0, y: 0, w: 384, h: 58 },
    skillBtns: {
        freeze: { x: 0, y: 0, w: 118, h: 48, hover: false },
        laser: { x: 0, y: 0, w: 118, h: 48, hover: false },
        electric: { x: 0, y: 0, w: 118, h: 48, hover: false }
    },
    itemRack: { x: 0, y: 0, w: 202, h: 27 },
    itemSlots: {
        freeze: { x: 0, y: 0, w: 50, h: 25 },
        laser: { x: 0, y: 0, w: 50, h: 25 },
        electric: { x: 0, y: 0, w: 50, h: 25 }
    },
    autoBtn: { x: 0, y: 0, w: 98, h: 27, hover: false },
    lockBtn: { x: 0, y: 0, w: 98, h: 27, hover: false }
};

const mouse = { x: WORLD_W / 2, y: WORLD_H / 3 };

const bullets = [];
const fishes = [];
const nets = [];
const shockwaves = [];
const particles = [];
const flyingCoins = [];
const floatingTexts = [];
let jackpotShow = null;
const jackpotCoinRain = [];
const bubbles = [];
const lightRays = [];
const activeLasers = [];
const lightningArcs = [];
const teammateVisualCoins = [];

// ==========================================
// 4. BỐ CỤC BÀN BẮN CÁ 4 NGƯỜI ĐỐI XỨNG CHUẨN 1200x600
// - Ghế 1 (Dưới trái: x=306) & Ghế 2 (Dưới phải: x=894)
// - Chính giữa cạnh dưới (x=408..792): Khay 3 Kỹ năng (vừa khít giữa 2 trụ súng!)
// - Góc dưới trái (x=10..212): Khay Ví Xu + nút +1K
// - Góc dưới phải (x=988..1190): Khay Kho Vật Phẩm + Tự Bắn / Khóa Boss
// - Ghế 3 (Trên trái: x=306) & Ghế 4 (Trên phải: x=894) không bị HUD trên che
// ==========================================
const SEAT_POSITIONS = [
    { x: 306, y: WORLD_H - 38, isTop: false, label: 'GHẾ 1' },
    { x: 894, y: WORLD_H - 38, isTop: false, label: 'GHẾ 2' },
    // Ghế trên dời vào x=380/820 để không đè cụm nút HUD (trái: Sảnh/Phòng, phải: Boss/Phóng to/Âm thanh) và thanh Cấp độ giữa
    { x: 380, y: 42,           isTop: true,  label: 'GHẾ 3' },
    { x: 820, y: 42,           isTop: true,  label: 'GHẾ 4' }
];

function getMySeatIndex() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getMySeat() : 0;
}

function getMyUserId() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getMyClientId() : 'local';
}

function getMyNickname() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getMyNickname() : 'Người Chơi';
}

function isElectricActive(nowMs = getRoomServerMs()) {
    return electricActiveUntilMs > nowMs;
}

function clientToOcean(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: WORLD_W / 2, y: WORLD_H / 2 };
    return {
        x: (clientX - rect.left) * (WORLD_W / rect.width),
        y: (clientY - rect.top) * (WORLD_H / rect.height)
    };
}

const stageBgImages = STAGES.map((st) => {
    if (!st.bgImage) return null;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
        if (typeof rebuildBackgroundCache === 'function') rebuildBackgroundCache();
    };
    img.src = `${st.bgImage}?v=23`;
    return img;
});

function renderStageToCanvas(targetCtx, stageIdx) {
    const safeIdx = ((stageIdx % STAGES.length) + STAGES.length) % STAGES.length;
    const stage = STAGES[safeIdx];
    const bgImg = stageBgImages[safeIdx];

    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        const iw = bgImg.naturalWidth;
        const ih = bgImg.naturalHeight;
        const scale = Math.max(WORLD_W / iw, WORLD_H / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        const dx = (WORLD_W - dw) * 0.5;
        const dy = (WORLD_H - dh) * 0.5;
        targetCtx.drawImage(bgImg, dx, dy, dw, dh);

        targetCtx.save();
        targetCtx.globalAlpha = typeof stage.tintAlpha === 'number' ? stage.tintAlpha : 0.14;
        targetCtx.fillStyle = stage.midColor;
        targetCtx.fillRect(0, 0, WORLD_W, WORLD_H);
        targetCtx.restore();

        const vig = targetCtx.createRadialGradient(
            WORLD_W * 0.5, WORLD_H * 0.5, WORLD_H * 0.32,
            WORLD_W * 0.5, WORLD_H * 0.5, WORLD_W * 0.62
        );
        vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(1, 'rgba(2, 10, 26, 0.36)');
        targetCtx.fillStyle = vig;
        targetCtx.fillRect(0, 0, WORLD_W, WORLD_H);
        return;
    }

    const bgGrad = targetCtx.createLinearGradient(0, 0, 0, WORLD_H);
    bgGrad.addColorStop(0, stage.topColor);
    bgGrad.addColorStop(0.55, stage.midColor);
    bgGrad.addColorStop(1, stage.botColor);
    targetCtx.fillStyle = bgGrad;
    targetCtx.fillRect(0, 0, WORLD_W, WORLD_H);

    targetCtx.strokeStyle = 'rgba(56, 189, 248, 0.032)';
    targetCtx.lineWidth = 1;
    const step = 100;
    targetCtx.beginPath();
    for (let x = 0; x < WORLD_W; x += step) {
        targetCtx.moveTo(x, 0);
        targetCtx.lineTo(x, WORLD_H);
    }
    for (let y = 0; y < WORLD_H; y += step) {
        targetCtx.moveTo(0, y);
        targetCtx.lineTo(WORLD_W, y);
    }
    targetCtx.stroke();
}

function rebuildBackgroundCache() {
    bgCacheCanvas.width = WORLD_W;
    bgCacheCanvas.height = WORLD_H;
    const stageIdx = currentStageIndex >= 0 ? currentStageIndex : 0;
    renderStageToCanvas(bgCacheCtx, stageIdx);
}

function formatStageCountdown(remainMs) {
    const totalSec = Math.max(0, Math.ceil(remainMs / 1000));
    const mm = Math.floor(totalSec / 60);
    const ss = totalSec % 60;
    return `${mm}:${ss < 10 ? '0' : ''}${ss}`;
}

function syncRoomStageClock(roomNowMs) {
    const state = getCurrentRoomStageState(roomNowMs);
    if (currentStageIndex === -1) {
        currentStageIndex = state.index;
        lastStageSlot = state.slot;
        rebuildBackgroundCache();
        updateProgressionHUD(state.remainMs);
        return state;
    }

    if (state.slot !== lastStageSlot || state.index !== currentStageIndex) {
        prevBgCacheCanvas.width = WORLD_W;
        prevBgCacheCanvas.height = WORLD_H;
        prevBgCacheCtx.drawImage(bgCacheCanvas, 0, 0);

        currentStageIndex = state.index;
        lastStageSlot = state.slot;
        rebuildBackgroundCache();

        const waveBubbles = [];
        for (let i = 0; i < 42; i++) {
            waveBubbles.push({
                offsetX: (Math.random() - 0.5) * 95,
                y: Math.random() * WORLD_H,
                r: 3 + Math.random() * 11,
                wobble: Math.random() * Math.PI * 2
            });
        }
        stageTransition = {
            active: true,
            startMs: roomNowMs,
            durMs: STAGE_TRANSITION_MS,
            stageIndex: state.index,
            bubbles: waveBubbles
        };

        screenShake = Math.max(screenShake, 8);
        if (typeof sound !== 'undefined' && sound.playLevelUp) {
            sound.playLevelUp();
        }
        bossWarningBanner = {
            alpha: 1.45,
            text: `🌊 CHUYỂN MÀN: ${state.stage.name} • CÁ RA TRẬN! 🌊`,
            subtext: `ĐỘI HÌNH CÁ ĐANG ĐỔ BỘ — SẴN SÀNG XẢ ĐẠN!`,
            color: state.stage.accentColor || '#38bdf8'
        };

        if (typeof beginStageTransitionFishClear === 'function') {
            beginStageTransitionFishClear(roomNowMs);
        }
        if (typeof triggerStageFormationWave === 'function' && isAuthoritativeHost()) {
            triggerStageFormationWave(state.stage, roomNowMs);
        }
        updateProgressionHUD(state.remainMs);
        return state;
    }

    const secNow = Math.ceil(state.remainMs / 1000);
    if (secNow !== lastStageCountdownSec) {
        lastStageCountdownSec = secNow;
        if (stageBonusTextEl) {
            stageBonusTextEl.textContent = `⏱ ${formatStageCountdown(state.remainMs)}`;
        }
    }
    return state;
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

    // Nút −/+ ôm gọn sát 2 bên trụ súng của người chơi (x ± 64, r = 20 -> tổng ngang 168px)
    const stepOffsetY = seatPos.isTop ? -2 : 2;
    cannon.minusBtn.x = cannon.x - 64;
    cannon.minusBtn.y = cannon.y + stepOffsetY;
    cannon.plusBtn.x = cannon.x + 64;
    cannon.plusBtn.y = cannon.y + stepOffsetY;

    // 1. GÓC DƯỚI TRÁI (x = 10..212): Chỗ để tiền (Khay Ví Xu + Nút +1K gọn bên trong)
    cannon.coinBox.w = 202;
    cannon.coinBox.h = 58;
    cannon.coinBox.x = 10;
    cannon.coinBox.y = WORLD_H - cannon.coinBox.h - 6; // y = 536..594

    cannon.coinBox.coinTargetX = cannon.coinBox.x + 24;
    cannon.coinBox.coinTargetY = cannon.coinBox.y + cannon.coinBox.h / 2;

    cannon.rechargeBtn.w = 42;
    cannon.rechargeBtn.h = 42;
    cannon.rechargeBtn.x = cannon.coinBox.x + cannon.coinBox.w - cannon.rechargeBtn.w - 7;
    cannon.rechargeBtn.y = cannon.coinBox.y + 8;

    // 2. CHÍNH GIỮA CẠNH DƯỚI: Thanh Dynamic Island viên thuốc ôm gọn 3 nút kỹ năng tròn (Ø 44px)
    cannon.skillTray.w = 236;
    cannon.skillTray.h = 58;
    cannon.skillTray.x = (WORLD_W - cannon.skillTray.w) / 2;
    cannon.skillTray.y = WORLD_H - cannon.skillTray.h - 6;  // y = 536..594

    const skD = 42;
    const skGap = 24;
    const skStartX = cannon.skillTray.x + (cannon.skillTray.w - (skD * 3 + skGap * 2)) / 2;
    const skY = cannon.skillTray.y + 4;

    cannon.skillBtns.freeze = { x: skStartX, y: skY, w: skD, h: skD, r: skD / 2, hover: false };
    cannon.skillBtns.laser = { x: skStartX + skD + skGap, y: skY, w: skD, h: skD, r: skD / 2, hover: false };
    cannon.skillBtns.electric = { x: skStartX + (skD + skGap) * 2, y: skY, w: skD, h: skD, r: skD / 2, hover: false };

    // 3. GÓC DƯỚI PHẢI (x = 988..1190): Chỗ để Vật Phẩm (ngăn trên) + Tự Bắn / Khóa Boss (ngăn dưới)
    const rightX = WORLD_W - 202 - 10; // 988
    cannon.itemRack.x = rightX;
    cannon.itemRack.y = WORLD_H - 64;  // 536..563
    cannon.itemRack.w = 202;
    cannon.itemRack.h = 27;

    const slotStartX = rightX + 47;
    const slotW = 49;
    const slotGap = 3;
    cannon.itemSlots.freeze = { x: slotStartX, y: cannon.itemRack.y + 1, w: slotW, h: 25 };
    cannon.itemSlots.laser = { x: slotStartX + slotW + slotGap, y: cannon.itemRack.y + 1, w: slotW, h: 25 };
    cannon.itemSlots.electric = { x: slotStartX + (slotW + slotGap) * 2, y: cannon.itemRack.y + 1, w: slotW, h: 25 };

    cannon.autoBtn.x = rightX;
    cannon.autoBtn.y = WORLD_H - 33;   // 567..594
    cannon.autoBtn.w = 98;
    cannon.autoBtn.h = 27;

    cannon.lockBtn.x = rightX + 98 + 6; // 1092
    cannon.lockBtn.y = WORLD_H - 33;
    cannon.lockBtn.w = 98;
    cannon.lockBtn.h = 27;
}

window.addEventListener('resize', updateLayout);
window.addEventListener('arcadestagechange', updateLayout);
updateLayout();

for (let i = 0; i < 4; i++) {
    lightRays.push({
        x: (i + 0.5) * (WORLD_W / 4),
        width: 90 + i * 18,
        angle: 0.16 + (i % 2) * 0.06,
        speed: 0.0007 + i * 0.00012,
        phase: i * 1.4
    });
}

for (let i = 0; i < 12; i++) {
    bubbles.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * WORLD_H,
        r: 2 + Math.random() * 4,
        speed: 0.55 + Math.random() * 0.85,
        wobble: Math.random() * Math.PI * 2
    });
}

// ==========================================
// 5. HỆ THỐNG LÊN CẤP ĐẠI DƯƠNG
// ==========================================
function updateProgressionHUD(overrideRemainMs = null) {
    const stage = getActiveStageConfig();
    if (stageLevelBadgeEl) stageLevelBadgeEl.textContent = `CẤP ${oceanLevel}`;
    if (stageNameTextEl) stageNameTextEl.textContent = stage.name;
    const remainMs = typeof overrideRemainMs === 'number'
        ? overrideRemainMs
        : getCurrentRoomStageState().remainMs;
    if (stageBonusTextEl) stageBonusTextEl.textContent = `⏱ ${formatStageCountdown(remainMs)}`;
    const pct = Math.min(100, Math.round((currentExp / expToNextLevel) * 100));
    if (expBarFillEl) expBarFillEl.style.width = `${pct}%`;
    if (expTextEl) expTextEl.textContent = `${Math.floor(currentExp)}/${expToNextLevel}`;
}

function addOceanExp(amount) {
    currentExp += amount;
    while (currentExp >= expToNextLevel) {
        currentExp -= expToNextLevel;
        oceanLevel++;
        expToNextLevel = Math.round(450 * Math.pow(1.32, oceanLevel - 1));
        rewardMultiplier = 1.0;
        triggerOceanLevelUp();
    }
    updateProgressionHUD();
}

function triggerOceanLevelUp() {
    sound.playLevelUp();
    rebuildBackgroundCache();
    screenShake = 14;

    const stage = getActiveStageConfig();

    shockwaves.push({
        x: cannon.x,
        y: cannon.y,
        radius: 25,
        maxRadius: WORLD_W * 0.65,
        color: '#ffd700',
        alpha: 0.95,
        lineWidth: 8
    });

    bossWarningBanner = {
        alpha: 1.35,
        text: `🌟 THĂNG CẤP ĐẠI DƯƠNG: CẤP ${oceanLevel} - ${stage.name} 🌟`,
        subtext: `MỞ KHÓA VÙNG BIỂN MỚI & TRIỆU HỒI ĐẠI BOSS LÊN BÀN!`,
        color: '#4ade80'
    };

    if (isAuthoritativeHost() && countActiveBosses() < 4) {
        spawnBoss();
    }
}

updateProgressionHUD();

// ==========================================
// 6. KÍCH HOẠT 3 KỸ NĂNG & TRỪ VẬT PHẨM / XU SERVER-AUTHORITATIVE
// ==========================================
function activateSupportSkill(skillId) {
    sound.init();
    const now = performance.now();
    const roomNowMs = getRoomServerMs();
    const cfg = SKILLS_CONFIG[skillId];
    if (!cfg) return;

    if (skillId === 'laser' && laserAimMode) {
        laserAimMode = false;
        const tipY = cannon.y < 200 ? cannon.y + 85 : cannon.y - 85;
        addFloatingText(cannon.x, tipY, 'ĐÃ HỦY NGẮM LAZE', '#94a3b8', 0.9);
        return;
    }

    if (cfg.cooldown > 0 && now - cfg.lastUsed < cfg.cooldown) {
        const remainSec = ((cfg.cooldown - (now - cfg.lastUsed)) / 1000).toFixed(1);
        addFloatingText(WORLD_W / 2, WORLD_H - 92, `⏳ HỒI CHIÊU ${cfg.name}: ${remainSec}s`, '#94a3b8', 0.9);
        return;
    }

    const hasStock = (skillInventory[skillId] || 0) > 0;
    if (!hasStock && score < cfg.cost) {
        coinBoxPulse = 1.4;
        addFloatingText(
            cannon.coinBox.x + cannon.coinBox.w / 2 + 20,
            cannon.coinBox.y - 24,
            `⚠️ HẾT VẬT PHẨM & CẦN ${fmtArcadeCoin(cfg.cost)} XU!`,
            '#f43f5e',
            0.95
        );
        return;
    }

    if (skillId === 'freeze') {
        let costLabel = `-${fmtArcadeCoin(cfg.cost)} XU`;
        if (hasStock) {
            skillInventory.freeze = Math.max(0, skillInventory.freeze - 1);
            itemRackPulse = 1.0;
            costLabel = `DÙNG VẬT PHẨM • CÒN x${skillInventory.freeze}`;
            if (window.ArcadeDB) window.ArcadeDB.consumeSkillItem('freeze');
        } else {
            inFlightWagerCoins += cfg.cost;
            recomputeDisplayedWalletScore(true);
            if (window.BancaMultiplayer) {
                window.BancaMultiplayer.queueServerCombatEvent({
                    kind: 'paid_skill',
                    skill: 'freeze',
                    _localWager: cfg.cost,
                    targets: []
                }, true);
            }
        }
        cfg.lastUsed = now;
        sound.playFreezeSkill();
        const freezeUntil = roomNowMs + FREEZE_DURATION_MS;
        oceanFreezeVisualUntilMs = freezeUntil;
        screenShake = 10;

        const freezeResult = applyFreezeChance(null, freezeUntil);
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.broadcastSkill({
                type: 'freeze',
                fids: freezeResult.frozenFids,
                durMs: FREEZE_DURATION_MS
            });
        }

        shockwaves.push({
            x: cannon.x,
            y: cannon.y,
            radius: 20,
            maxRadius: WORLD_W,
            color: '#38bdf8',
            alpha: 1.0,
            lineWidth: 10
        });

        addFloatingText(WORLD_W / 2, WORLD_H / 2 - 40, `❄️ ĐÓNG BĂNG ${freezeResult.frozen}/${freezeResult.total} CÁ (${costLabel}) ❄️`, '#38bdf8', 1.1);

    } else if (skillId === 'laser') {
        sound.playLaserAimReady();
        laserAimMode = true;
        isMouseDown = false;
        addFloatingText(
            WORLD_W / 2,
            WORLD_H / 2 - 40,
            hasStock
                ? `🎯 NGẮM LAZE (VẬT PHẨM x${skillInventory.laser}) • CHẠM / NHẢ TAY ĐỂ BẮN!`
                : '🎯 CHẠM VUỐT ĐỂ NGẮM ĐƯỜNG LAZE • NHẢ TAY / ẤN ĐỂ BẮN!',
            '#f472b6',
            1.02
        );

    } else if (skillId === 'electric') {
        let costLabel = `-${fmtArcadeCoin(cfg.cost)} XU`;
        if (hasStock) {
            skillInventory.electric = Math.max(0, skillInventory.electric - 1);
            itemRackPulse = 1.0;
            costLabel = `DÙNG VẬT PHẨM • CÒN x${skillInventory.electric}`;
            if (window.ArcadeDB) window.ArcadeDB.consumeSkillItem('electric');
        } else {
            inFlightWagerCoins += cfg.cost;
            recomputeDisplayedWalletScore(true);
            if (window.BancaMultiplayer) {
                window.BancaMultiplayer.queueServerCombatEvent({
                    kind: 'paid_skill',
                    skill: 'electric',
                    _localWager: cfg.cost,
                    targets: []
                }, true);
            }
        }
        cfg.lastUsed = now;
        sound.playElectricZap();
        electricActiveUntilMs = roomNowMs + 20000;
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
            WORLD_W / 2,
            WORLD_H / 2 - 45,
            `⚡ ĐẠN ĐIỆN GHIM TÂM 20 GIÂY (${costLabel}) • CHẠM VÀO CÁ ĐỂ KHÓA!`,
            '#facc15',
            1.05
        );
    }
}

const KAMEHAMEHA_BEAM_WIDTH = 140;

function collectLaserBeamTargets(originX, originY, angle, beamWidth = KAMEHAMEHA_BEAM_WIDTH) {
    const beamLen = WORLD_W * 1.4;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const candidates = [];

    for (let k = 0; k < fishes.length; k++) {
        const f = fishes[k];
        if (!f || f.isDead || !f.fid) continue;
        const dx = f.x - originX;
        const dy = f.y - originY;
        const proj = dx * cosA + dy * sinA;
        if (proj > 0 && proj < beamLen) {
            const perpDist = Math.abs(-dx * sinA + dy * cosA);
            if (perpDist < f.size * 0.9 + beamWidth * 0.55) {
                const priority = f.tier === 'boss' ? 0 : (f.tier === 'special' ? 1 : (f.tier === 'large' ? 2 : 3));
                candidates.push({ fish: f, priority, proj });
            }
        }
    }

    candidates.sort((a, b) => (a.priority - b.priority) || (a.proj - b.proj));
    return candidates.slice(0, 8).map((c) => c.fish);
}

function fireAimedLaser() {
    if (!laserAimMode) return;
    const cfg = SKILLS_CONFIG.laser;
    const now = performance.now();
    const hasStock = skillInventory.laser > 0;

    if (!hasStock && score < cfg.cost) {
        laserAimMode = false;
        coinBoxPulse = 1.4;
        addFloatingText(WORLD_W / 2, WORLD_H - 92, `⚠️ HẾT VẬT PHẨM & KHÔNG ĐỦ ${fmtArcadeCoin(cfg.cost)} XU TỤ KAMEHAMEHA!`, '#f43f5e', 1.0);
        return;
    }

    const hitFishes = collectLaserBeamTargets(cannon.x, cannon.y, cannon.angle, KAMEHAMEHA_BEAM_WIDTH);
    const serverTargets = hitFishes.map((f) => buildServerTargetEntry(f)).filter(Boolean);
    const perTargetChip = serverTargets.length > 0 ? (cfg.cost / serverTargets.length) : 0;
    for (let i = 0; i < hitFishes.length; i++) {
        applyVisualDamagePreview(hitFishes[i], i === 0 ? cfg.cost * 0.68 : perTargetChip * 0.45);
    }

    let costLabel = `-${fmtArcadeCoin(cfg.cost)} XU`;
    if (hasStock) {
        skillInventory.laser = Math.max(0, skillInventory.laser - 1);
        itemRackPulse = 1.0;
        costLabel = `DÙNG VẬT PHẨM • CÒN x${skillInventory.laser}`;
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.queueServerCombatEvent({
                kind: 'free_laser_item',
                targets: serverTargets
            }, true);
        } else if (window.ArcadeDB) {
            window.ArcadeDB.consumeSkillItem('laser');
        }
    } else {
        inFlightWagerCoins += cfg.cost;
        recomputeDisplayedWalletScore(true);
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.queueServerCombatEvent({
                kind: 'paid_skill',
                skill: 'laser',
                _localWager: cfg.cost,
                targets: serverTargets
            }, true);
        }
    }
    cfg.lastUsed = now;
    laserAimMode = false;
    isDraggingLaserAim = false;

    sound.playLaserBlast();
    cannon.recoil = 28;
    screenShake = 16;

    activeLasers.push({
        x: cannon.x,
        y: cannon.y,
        angle: cannon.angle,
        lifeMs: 1180,
        maxLifeMs: 1180,
        width: KAMEHAMEHA_BEAM_WIDTH,
        tickAccumMs: 0,
        ownerId: getMyUserId(),
        ownerNick: getMyNickname(),
        isRemoteVisual: false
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
        `⚡ LAZE XUYÊN THẤU (${costLabel})!`,
        '#f472b6',
        1.15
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
// 7. NGẮM BẮN, ĐẠN ĐIỆN & XỬ LÝ SÁT THƯƠNG ĐỒNG BỘ
// ==========================================
function clampTurretAngleForSeat(rawAngle, seatIdx = getMySeatIndex()) {
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    if (seatPos.isTop) {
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

function updateAimAngle(worldX, worldY) {
    mouse.x = worldX;
    mouse.y = worldY;
    if (laserAimMode || (!lockBoss && !isElectricActive())) {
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
        if (f.isDead || f.x < 15 || f.x > WORLD_W - 15 || f.y < 52 || f.y > WORLD_H - 72) continue;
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
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.broadcastAim(cannon.angle, cannon.level, score);
        }
    }
}

let freeRechargeInFlight = false;
async function triggerFreeRecharge() {
    sound.init();
    if (freeRechargeInFlight) return;
    freeRechargeInFlight = true;
    try {
        if (window.ArcadeDB) {
            const nextCoins = await window.ArcadeDB.commitImmediateDelta(1000, 'free_topup');
            serverVerifiedCoins = clampCoinValue(nextCoins);
        } else {
            serverVerifiedCoins = clampCoinValue(serverVerifiedCoins + 1000);
        }
        recomputeDisplayedWalletScore(true);
        coinBoxPulse = 1.25;
        addFloatingText(cannon.coinBox.x + cannon.coinBox.w / 2, cannon.coinBox.y - 18, '🎁 +1.000 XU TIẾP TẾ!', '#4ade80', 1.05);
    } catch (err) {
        addFloatingText(cannon.coinBox.x + cannon.coinBox.w / 2 + 20, cannon.coinBox.y - 18, '⚠️ LỖI KẾT NỐI NẠP TIẾP TẾ!', '#f43f5e', 0.9);
        console.warn('[Banca] triggerFreeRecharge failed:', err);
    } finally {
        freeRechargeInFlight = false;
    }
}

function addParticle(x, y, vx, vy, radius, color, decay) {
    const maxParticles = window.arcadeIsMobileGame ? 26 : 44;
    if (particles.length >= maxParticles) particles.shift();
    particles.push({ x, y, vx, vy, radius, color, alpha: 1, decay });
}

function addFloatingText(x, y, text, color, scale = 1.0) {
    if (floatingTexts.length >= 16) floatingTexts.shift();
    floatingTexts.push({ x, y, text, color, alpha: 1, scale });
}

function buildServerTargetEntry(fish) {
    if (!fish || !fish.fid) return null;
    return {
        fid: fish.fid,
        boss: fish.tier === 'boss' ? 1 : 0,
        idx: fish.catIdx || 0
    };
}

function applyVisualDamagePreview(target, stakeAlloc) {
    if (!target || target.isDead || stakeAlloc <= 0) return;
    target.hitFlash = Math.max(target.hitFlash || 0, 5);
    // Phản hồi HP trực quan làm cá yếu dần (luôn giữ >= 1 HP trên client; kết liễu chỉ do Server quyết định)
    target.hp = Math.max(1, target.hp - stakeAlloc);
}

function reportLocalBulletToServer(bullet, targets = []) {
    if (!bullet || bullet.isRemoteVisual || bullet.serverReported) return;
    bullet.serverReported = true;
    const cost = Number(bullet.wagerCost) || (TURRET_SPECS[bullet.level] ? TURRET_SPECS[bullet.level].cost : 5);
    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.queueServerCombatEvent({
            kind: 'bullet',
            lv: bullet.level || 1,
            _localWager: cost,
            targets: Array.isArray(targets) ? targets.slice(0, 4) : []
        }, false);
    } else {
        inFlightWagerCoins = Math.max(0, inFlightWagerCoins - cost);
        recomputeDisplayedWalletScore(false);
    }
}

function spawnTurretBullet({ seatIdx, angle, level, isElectricMode, lockedFish, ownerId, ownerNick, isRemoteVisual = false, wagerCost = 0 }) {
    const spec = TURRET_SPECS[level] || TURRET_SPECS[5];
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    const barrelTipDist = spec.barrelLen + 4;
    const spawnX = seatPos.x + Math.cos(angle) * barrelTipDist;
    const spawnY = seatPos.y + Math.sin(angle) * barrelTipDist;

    if (bullets.length >= 76) {
        const evicted = bullets.shift();
        if (evicted && !evicted.isRemoteVisual && !evicted.serverReported) {
            reportLocalBulletToServer(evicted, []);
        }
    }

    bullets.push({
        x: spawnX,
        y: spawnY,
        vx: Math.cos(angle) * (isElectricMode ? 24 : spec.speed),
        vy: Math.sin(angle) * (isElectricMode ? 24 : spec.speed),
        radius: spec.bulletRadius,
        power: spec.damage,
        wagerCost: isRemoteVisual ? 0 : (wagerCost || spec.cost),
        serverReported: Boolean(isRemoteVisual),
        netRadius: spec.netRadius,
        level,
        color: isElectricMode ? '#00f2fe' : spec.color,
        coreColor: spec.coreColor,
        secondary: spec.secondary,
        bounces: 0,
        maxBounces: 10,
        isElectric: isElectricMode,
        lockedFish: isElectricMode ? lockedFish : null,
        ownerId,
        ownerNick,
        seat: seatIdx,
        isRemoteVisual
    });

    const sparkCount = isRemoteVisual ? 2 : (level === 5 ? 3 : 2);
    for (let i = 0; i < sparkCount; i++) {
        const spread = angle + (Math.random() - 0.5) * (isElectricMode ? 1.05 : 0.8);
        const spd = (isElectricMode ? 4.2 : 3) + Math.random() * 4;
        addParticle(
            spawnX,
            spawnY,
            Math.cos(spread) * spd,
            Math.sin(spread) * spd,
            isElectricMode ? 2.4 : 2.2,
            isElectricMode ? (i % 2 === 0 ? '#ffffff' : '#38bdf8') : spec.color,
            isElectricMode ? 0.14 : 0.12
        );
    }
}

function tryShoot(perfNow) {
    if (laserAimMode) return;

    const spec = TURRET_SPECS[cannon.level];
    const isElectricMode = isElectricActive();
    const effectiveDelay = isElectricMode ? spec.fireDelay * 0.8 : spec.fireDelay;

    if (perfNow - lastShotTime < effectiveDelay) return;

    if (score < spec.cost) {
        coinBoxPulse = 1.3;
        return;
    }

    sound.init();
    inFlightWagerCoins += spec.cost;
    recomputeDisplayedWalletScore(true);
    lastShotTime = perfNow;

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
        ownerNick: getMyNickname(),
        isRemoteVisual: false,
        wagerCost: spec.cost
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

function applyRemoteHitsOnHost(_pkt) {
    // Đã chuyển hoàn toàn sang Server-Authoritative (resolve_banca_shots): không tin sát thương từ client
}

function triggerElectricShockHit(hitFish, basePower, bullet = null) {
    const isVisualOnly = Boolean(bullet && bullet.isRemoteVisual);
    if (!isVisualOnly) sound.playElectricZap();

    const seatPos = SEAT_POSITIONS[bullet ? bullet.seat : getMySeatIndex()] || cannon;
    const bulletCost = bullet && bullet.wagerCost ? bullet.wagerCost : basePower;
    const hitTargets = [];

    hitFish.stunFrames = 25;
    hitFish.hitFlash = 6;
    if (!isVisualOnly) {
        const primaryEntry = buildServerTargetEntry(hitFish);
        if (primaryEntry) hitTargets.push(primaryEntry);
        applyVisualDamagePreview(hitFish, bulletCost * 0.68);
    }

    let chainCount = 0;
    const maxChainDistSq = 220 * 220;

    for (let i = fishes.length - 1; i >= 0; i--) {
        const other = fishes[i];
        if (other === hitFish || other.isDead) continue;
        const dx = other.x - hitFish.x;
        const dy = other.y - hitFish.y;
        if (dx * dx + dy * dy <= maxChainDistSq) {
            other.hitFlash = 5;
            other.stunFrames = 18;
            if (!isVisualOnly) {
                const secEntry = buildServerTargetEntry(other);
                if (secEntry) hitTargets.push(secEntry);
                applyVisualDamagePreview(other, bulletCost * 0.11);
            }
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

    if (!isVisualOnly && bullet) {
        reportLocalBulletToServer(bullet, hitTargets);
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

function isUIButtonTap(worldX, worldY) {
    // 1. Khay 3 Kỹ Năng Trung Tâm (giữa 2 trụ súng dưới)
    if (pointInRect(worldX, worldY, cannon.skillBtns.freeze)) {
        activateSupportSkill('freeze');
        return true;
    }
    if (pointInRect(worldX, worldY, cannon.skillBtns.laser)) {
        activateSupportSkill('laser');
        return true;
    }
    if (pointInRect(worldX, worldY, cannon.skillBtns.electric)) {
        activateSupportSkill('electric');
        return true;
    }

    // 2. Bấm nhanh vào 3 ô trong Khay Kho Vật Phẩm góc phải cũng dùng ngay vật phẩm đó
    if (pointInRect(worldX, worldY, cannon.itemSlots.freeze)) {
        activateSupportSkill('freeze');
        return true;
    }
    if (pointInRect(worldX, worldY, cannon.itemSlots.laser)) {
        activateSupportSkill('laser');
        return true;
    }
    if (pointInRect(worldX, worldY, cannon.itemSlots.electric)) {
        activateSupportSkill('electric');
        return true;
    }

    // 3. Nút giảm / tăng cấp súng − / +
    const hitBonus = window.arcadeIsTouchDevice ? 10 : 6;
    if (Math.hypot(worldX - cannon.minusBtn.x, worldY - cannon.minusBtn.y) <= cannon.minusBtn.r + hitBonus) {
        changeTurretLevel(-1);
        return true;
    }
    if (Math.hypot(worldX - cannon.plusBtn.x, worldY - cannon.plusBtn.y) <= cannon.plusBtn.r + hitBonus) {
        changeTurretLevel(1);
        return true;
    }

    // 4. Nút +1K trong Khay Ví Xu góc dưới trái
    if (pointInRect(worldX, worldY, cannon.rechargeBtn)) {
        triggerFreeRecharge();
        return true;
    }

    // 5. Nút Tự Bắn & Khóa Boss góc dưới phải
    if (pointInRect(worldX, worldY, cannon.autoBtn)) {
        autoFire = !autoFire;
        sound.playSwitchLevel();
        return true;
    }
    if (pointInRect(worldX, worldY, cannon.lockBtn)) {
        lockBoss = !lockBoss;
        sound.playSwitchLevel();
        return true;
    }

    // Tránh bắn đạn nhầm khi bấm vào nền của Khay Tiền, Khay Kỹ Năng hoặc Khay Vật Phẩm
    if (pointInRect(worldX, worldY, cannon.coinBox) ||
        pointInRect(worldX, worldY, cannon.skillTray) ||
        pointInRect(worldX, worldY, cannon.itemRack)) {
        return true;
    }

    return false;
}

canvas.addEventListener('mousemove', (e) => {
    const { x, y } = clientToOcean(e.clientX, e.clientY);
    updateAimAngle(x, y);
    cannon.minusBtn.hover = Math.hypot(x - cannon.minusBtn.x, y - cannon.minusBtn.y) <= cannon.minusBtn.r + 4;
    cannon.plusBtn.hover = Math.hypot(x - cannon.plusBtn.x, y - cannon.plusBtn.y) <= cannon.plusBtn.r + 4;
    cannon.rechargeBtn.hover = pointInRect(x, y, cannon.rechargeBtn);
    cannon.autoBtn.hover = pointInRect(x, y, cannon.autoBtn);
    cannon.lockBtn.hover = pointInRect(x, y, cannon.lockBtn);
    cannon.skillBtns.freeze.hover = pointInRect(x, y, cannon.skillBtns.freeze);
    cannon.skillBtns.laser.hover = pointInRect(x, y, cannon.skillBtns.laser);
    cannon.skillBtns.electric.hover = pointInRect(x, y, cannon.skillBtns.electric);
});

canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const { x, y } = clientToOcean(e.clientX, e.clientY);
    sound.init();
    if (isUIButtonTap(x, y)) return;
    if (laserAimMode) {
        updateAimAngle(x, y);
        fireAimedLaser();
        return;
    }
    if (isElectricActive()) {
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
    const { x, y } = clientToOcean(t.clientX, t.clientY);
    sound.init();
    if (isUIButtonTap(x, y)) return;
    activeGameTouchId = t.identifier;
    if (laserAimMode) {
        isDraggingLaserAim = true;
        updateAimAngle(x, y);
        return;
    }
    if (isElectricActive()) {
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
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (activeGameTouchId === null) return;
    const t = Array.from(e.touches).find((pt) => pt.identifier === activeGameTouchId);
    if (!t) return;
    const { x, y } = clientToOcean(t.clientX, t.clientY);
    updateAimAngle(x, y);
}, { passive: false });

function finishGameTouch(e) {
    e.preventDefault();
    if (activeGameTouchId === null) return;
    if (!Array.from(e.changedTouches).some((pt) => pt.identifier === activeGameTouchId)) return;
    activeGameTouchId = null;
    isMouseDown = false;
    if (laserAimMode && isDraggingLaserAim) {
        isDraggingLaserAim = false;
        fireAimedLaser();
    }
}
canvas.addEventListener('touchend', finishGameTouch, { passive: false });
canvas.addEventListener('touchcancel', finishGameTouch, { passive: false });

window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const key = e.key.toLowerCase();
    if (['1', '2', '3', '4', '5'].includes(key)) {
        changeTurretLevel(parseInt(key, 10), true);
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

const spawnBossTopBtnEl = document.getElementById('spawnBossTopBtn');
if (spawnBossTopBtnEl) {
    spawnBossTopBtnEl.addEventListener('click', () => {
        sound.init();
        spawnBoss();
    });
}

const soundBtnEl = document.getElementById('soundBtn');
if (soundBtnEl) {
    soundBtnEl.addEventListener('click', () => {
        sound.init();
        sound.enabled = !sound.enabled;
        const st = document.getElementById('soundText');
        if (st) st.textContent = sound.enabled ? 'BẬT' : 'TẮT';
    });
}

// ==========================================
// 9. THƯỞNG XU BAY VÀO KHAY, ĐÓNG BĂNG & NỔ HŨ BOSS
// ==========================================
function spawnFlyingCoin(startX, startY, value, delayFrames = 0) {
    if (!value || value <= 0) return;
    if (flyingCoins.length >= 36) {
        coinBoxPulse = 1.0;
        recomputeDisplayedWalletScore(true);
        return;
    }
    pendingScore += value;
    const cpX = (startX + cannon.coinBox.coinTargetX) / 2 + (Math.random() - 0.5) * 140;
    const cpY = Math.min(startY, cannon.coinBox.coinTargetY) - 80 - Math.random() * 65;

    flyingCoins.push({
        startX,
        startY,
        cpX,
        cpY,
        x: startX,
        y: startY,
        t: 0,
        speed: 0.028 + Math.random() * 0.01,
        delay: delayFrames,
        value,
        spinPhase: Math.random() * Math.PI * 2
    });
}

function applyFreezeChance(explicitFids = null, freezeUntilMs = getRoomServerMs() + FREEZE_DURATION_MS) {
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
            f.frozenUntilMs = freezeUntilMs;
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

function triggerBossJackpot(fish, killMeta = null) {
    sound.playJackpotExplosion();

    const rewardVal = Math.max(1, Math.round(Number(fish.reward) || 0));
    const rollRatio = (killMeta && typeof killMeta.rollRatio === 'number')
        ? Math.max(0, Math.min(1, killMeta.rollRatio))
        : 0.5;
    // Khi số xu nằm trong khoảng dao động cao nhất của Boss (>= 70% biên độ): kích hoạt MƯA XU TRÀN MÀN HÌNH
    const isMaxTier = rollRatio >= 0.70;
    // Quy mô hiệu ứng co giãn theo cả giá tiền trúng thực tế lẫn bậc dao động
    const valueScale = Math.max(0.76, Math.min(1.22, 0.74 + Math.log10(Math.max(100, rewardVal) / 100) * 0.20));
    screenShake = isMaxTier ? 42 : Math.round(20 * valueScale);

    const ringDefs = isMaxTier
        ? [
            { max: 320, color: '#ffffff', w: 11 },
            { max: 520, color: '#ffd700', w: 8 },
            { max: 760, color: '#f97316', w: 5 },
            { max: 980, color: '#38bdf8', w: 3.5 }
        ]
        : (rewardVal >= 1800
            ? [
                { max: 250, color: '#ffd700', w: 8 },
                { max: 410, color: '#ffffff', w: 5.5 },
                { max: 560, color: '#f97316', w: 3.5 }
            ]
            : [
                { max: 190, color: '#ffd700', w: 6.5 },
                { max: 320, color: '#fde047', w: 4 }
            ]);
    ringDefs.forEach((r) => shockwaves.push({
        x: fish.x, y: fish.y, radius: 18, maxRadius: r.max, color: r.color, alpha: 1.0, lineWidth: r.w
    }));

    const mobileCap = window.arcadeIsMobileGame ? 0.68 : 1.0;

    if (isMaxTier) {
        // MƯA XU TRÀN LÊN MÀN HÌNH: sóng tiền vàng dâng trào từ đáy bàn bắn phun tràn lên đỉnh màn hình + bung từ tâm Boss
        const floodCount = Math.round(135 * mobileCap);
        for (let c = 0; c < floodCount; c++) {
            const fromBoss = c < Math.round(floodCount * 0.24);
            const ang = Math.random() * Math.PI * 2;
            const spd = 3.5 + Math.random() * 8.5;
            jackpotCoinRain.push({
                x: fromBoss ? (fish.x + (Math.random() - 0.5) * 70) : (20 + Math.random() * (WORLD_W - 40)),
                y: fromBoss ? (fish.y + (Math.random() - 0.5) * 50) : (WORLD_H + 14 + Math.random() * 260),
                vx: fromBoss ? (Math.cos(ang) * spd) : ((Math.random() - 0.5) * 3.4),
                vy: fromBoss ? (Math.sin(ang) * spd - 3.5) : -(12.5 + Math.random() * 7.8),
                gravity: 0.22 + Math.random() * 0.05,
                r: 9.5 + Math.random() * 7.5,
                phase: Math.random() * Math.PI * 2,
                silver: (c % 6 === 0)
            });
        }
    } else {
        // Nổ Boss thường / trung bình: lượng xu tỉ lệ mượt theo số xu nhận được
        const rainCount = Math.round(Math.min(72, Math.max(22, 18 + Math.sqrt(rewardVal) * 0.52)) * mobileCap);
        for (let c = 0; c < rainCount; c++) {
            const burst = c < Math.round(rainCount * 0.45);
            const ang = Math.random() * Math.PI * 2;
            const spd = 2.5 + Math.random() * 6.0;
            jackpotCoinRain.push({
                x: burst ? fish.x : Math.random() * WORLD_W,
                y: burst ? fish.y : (-20 - Math.random() * WORLD_H * 0.55),
                vx: burst ? Math.cos(ang) * spd : (Math.random() - 0.5) * 1.6,
                vy: burst ? (Math.sin(ang) * spd - 2.2) : (4.2 + Math.random() * 4.6),
                gravity: burst ? 0.20 : 0,
                r: (7.5 + Math.random() * 5.5) * Math.min(1.1, valueScale),
                phase: Math.random() * Math.PI * 2,
                silver: (rewardVal < 1200 && c % 3 === 0)
            });
        }
    }

    const maxCoinsOnScreen = window.arcadeIsMobileGame ? 130 : 190;
    if (jackpotCoinRain.length > maxCoinsOnScreen) {
        jackpotCoinRain.splice(0, jackpotCoinRain.length - maxCoinsOnScreen);
    }

    const showDur = isMaxTier ? 4500 : Math.round(2500 + 800 * Math.min(1.2, valueScale));
    const titleText = isMaxTier ? 'SIÊU NỔ HŨ!' : (rewardVal >= 2500 ? 'NỔ HŨ BOSS!' : 'HẠ ĐẠI BOSS!');
    const tierBadge = isMaxTier ? '🔥 ĐỈNH KHUNG DAO ĐỘNG • MƯA XU TRÀN BÀN! 🔥' : '';

    if (jackpotShow && jackpotShow.lifeMs > 0) {
        jackpotShow.total += rewardVal;
        jackpotShow.count++;
        jackpotShow.isMaxTier = jackpotShow.isMaxTier || isMaxTier;
        jackpotShow.valueScale = Math.max(jackpotShow.valueScale || 1, valueScale);
        jackpotShow.titleText = jackpotShow.isMaxTier ? 'SIÊU NỔ HŨ!' : titleText;
        jackpotShow.tierBadge = jackpotShow.isMaxTier ? '🔥 ĐỈNH KHUNG DAO ĐỘNG • MƯA XU TRÀN BÀN! 🔥' : tierBadge;
        jackpotShow.name = `COMBO ${jackpotShow.count} ĐẠI BOSS`;
        jackpotShow.lifeMs = Math.max(jackpotShow.lifeMs, showDur);
        jackpotShow.maxLifeMs = Math.max(jackpotShow.maxLifeMs, showDur);
        jackpotShow.ageMs = 0;
    } else {
        jackpotShow = {
            total: rewardVal,
            shown: 0,
            count: 1,
            name: fish.name,
            titleText,
            tierBadge,
            isMaxTier,
            valueScale,
            lifeMs: showDur,
            maxLifeMs: showDur,
            ageMs: 0
        };
    }
}

function drawJackpotShow(roomNowMs, dtMs, step60) {
    // Sóng ánh kim dâng lên từ đáy bàn khi trúng khoảng cao nhất (tràn xu)
    if (jackpotShow && jackpotShow.isMaxTier && jackpotShow.lifeMs > 0) {
        const surgeFade = Math.min(1, jackpotShow.lifeMs / 700, jackpotShow.ageMs / 220);
        const surgeH = WORLD_H * (0.46 + Math.sin(roomNowMs * 0.008) * 0.06);
        ctx.save();
        if (!drawJackpotShow._floodGrad) {
            const fg = ctx.createLinearGradient(0, WORLD_H, 0, WORLD_H * 0.42);
            fg.addColorStop(0, 'rgba(250, 204, 21, 0.36)');
            fg.addColorStop(0.55, 'rgba(245, 158, 11, 0.14)');
            fg.addColorStop(1, 'rgba(245, 158, 11, 0)');
            drawJackpotShow._floodGrad = fg;
        }
        ctx.globalAlpha = surgeFade;
        ctx.fillStyle = drawJackpotShow._floodGrad;
        ctx.fillRect(0, WORLD_H - surgeH, WORLD_W, surgeH);
        ctx.restore();
    }

    for (let i = jackpotCoinRain.length - 1; i >= 0; i--) {
        const c = jackpotCoinRain[i];
        c.x += c.vx * step60;
        c.y += c.vy * step60;
        if (c.gravity) {
            c.vy += c.gravity * step60;
        }
        // Chỉ xóa khi xu đã rơi xuống qua đáy (cho phép xu ở dưới đáy lúc mới sinh đang lao ngược lên!)
        if ((c.vy >= 0 && c.y > WORLD_H + 45) || c.x < -60 || c.x > WORLD_W + 60) {
            jackpotCoinRain.splice(i, 1);
            continue;
        }
        if (c.y > -c.r * 2 && c.y < WORLD_H + c.r * 2) {
            drawSpinningCoin(c.x, c.y, c.r, roomNowMs * 0.024 + c.phase, Boolean(c.silver));
        }
    }

    const js = jackpotShow;
    if (!js) return;
    js.lifeMs -= dtMs;
    js.ageMs += dtMs;
    if (js.lifeMs <= 0) {
        jackpotShow = null;
        return;
    }
    js.shown = Math.min(js.total, js.shown + Math.max(js.total / 60, (js.total - js.shown) * 0.10) * step60);

    const fade = Math.min(1, js.lifeMs / 500, js.ageMs / 170);
    const cx = WORLD_W / 2;
    const cy = WORLD_H * 0.35;
    const pop = Math.min(1, js.ageMs / 230);
    const vScale = js.valueScale || 1.0;
    const scale = vScale * (0.42 + 0.58 * (1 - Math.pow(1 - pop, 3))) * (1 + Math.sin(roomNowMs * 0.013) * (js.isMaxTier ? 0.05 : 0.03));

    ctx.save();
    ctx.globalAlpha = fade * (js.isMaxTier ? 0.52 : 0.34);
    if (!drawJackpotShow._glowGrad) {
        const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, WORLD_W * 0.55);
        g.addColorStop(0, 'rgba(255, 215, 0, 0.85)');
        g.addColorStop(1, 'rgba(255, 140, 0, 0)');
        drawJackpotShow._glowGrad = g;
    }
    ctx.fillStyle = drawJackpotShow._glowGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    ctx.translate(cx, cy);
    ctx.globalAlpha = fade * (js.isMaxTier ? 0.34 : 0.22);
    ctx.fillStyle = js.isMaxTier ? '#fef08a' : '#fde047';
    const rayCount = js.isMaxTier ? 16 : 10;
    const rayLen = WORLD_W;
    for (let k = 0; k < rayCount; k++) {
        const a = roomNowMs * (js.isMaxTier ? 0.001 : 0.0006) + (k * Math.PI * 2) / rayCount;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a - 0.065) * rayLen, Math.sin(a - 0.065) * rayLen);
        ctx.lineTo(Math.cos(a + 0.065) * rayLen, Math.sin(a + 0.065) * rayLen);
        ctx.closePath();
        ctx.fill();
    }

    ctx.globalAlpha = fade;
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';

    if (js.tierBadge) {
        ctx.font = '900 18px Chakra Petch, sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#450a0a';
        ctx.strokeText(js.tierBadge, 0, -78);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(js.tierBadge, 0, -78);
    }

    const headerLabel = js.titleText || 'NỔ HŨ!';
    ctx.font = js.isMaxTier ? '900 84px Orbitron, sans-serif' : '900 72px Orbitron, sans-serif';
    ctx.lineWidth = 13;
    ctx.strokeStyle = js.isMaxTier ? '#7f1d1d' : '#7c2d12';
    ctx.strokeText(headerLabel, 0, 0);
    const grad = ctx.createLinearGradient(0, -80, 0, 20);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, '#ffd700');
    grad.addColorStop(1, js.isMaxTier ? '#ef4444' : '#f97316');
    ctx.fillStyle = grad;
    ctx.fillText(headerLabel, 0, 0);

    const nameText = '👑 ' + js.name + ' 👑';
    ctx.font = '800 24px Chakra Petch, sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#1e1b4b';
    ctx.strokeText(nameText, 0, 44);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(nameText, 0, 44);

    const amountText = '+' + fmtArcadeCoin(Math.round(js.shown)) + ' XU';
    ctx.font = '900 50px Orbitron, sans-serif';
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#422006';
    ctx.strokeText(amountText, 0, 106);
    ctx.fillStyle = '#fde047';
    ctx.fillText(amountText, 0, 106);
    ctx.restore();
}

function spawnTeammateVisualCoins(startX, startY, targetSeatIdx, count) {
    const dest = SEAT_POSITIONS[targetSeatIdx] || SEAT_POSITIONS[0];
    for (let c = 0; c < count; c++) {
        if (teammateVisualCoins.length >= 24) break;
        const cpX = (startX + dest.x) / 2 + (Math.random() - 0.5) * 110;
        const cpY = (startY + dest.y) / 2 - 55 - Math.random() * 45;
        teammateVisualCoins.push({
            startX,
            startY,
            cpX,
            cpY,
            destX: dest.x,
            destY: dest.y,
            t: 0,
            speed: 0.032 + Math.random() * 0.01,
            delay: c * 2,
            spinPhase: Math.random() * Math.PI * 2
        });
    }
}

function findSeatByUserId(cid) {
    if (cid === getMyUserId()) return getMySeatIndex();
    if (window.BancaMultiplayer) {
        const peer = window.BancaMultiplayer.getPeers().get(cid);
        if (peer) return peer.seat;
    }
    return 0;
}

function sweepDeadFishes() {
    // Server-Authoritative Mode: Client không bao giờ tự quyết định hạ cá hay tự cộng thưởng.
}

function applyServerHpSync(hpList) {
    if (!Array.isArray(hpList) || hpList.length === 0) return;
    for (let h = 0; h < hpList.length; h++) {
        const item = hpList[h];
        if (!Array.isArray(item) || item.length < 2) continue;
        const fid = Number(item[0]);
        const nextHp = Number(item[1]);
        const nextMaxHp = Number(item[2]);
        if (!fid || !isFinite(nextHp)) continue;
        for (let i = 0; i < fishes.length; i++) {
            const f = fishes[i];
            if (f.fid === fid && !f.isDead) {
                if (isFinite(nextMaxHp) && nextMaxHp > 0) {
                    f.maxHp = nextMaxHp;
                }
                f.hp = Math.max(1, Math.min(f.maxHp, nextHp));
                break;
            }
        }
    }
}

function processServerKillsList(kills) {
    if (!Array.isArray(kills) || kills.length === 0) return;
    for (let kIdx = 0; kIdx < kills.length; kIdx++) {
        const pkt = kills[kIdx];
        if (!pkt || !pkt.fid) continue;
        if (window.BancaMultiplayer && !window.BancaMultiplayer.markKillProcessedOnce(pkt.fid)) {
            continue;
        }

        let deadFish = null;
        for (let i = fishes.length - 1; i >= 0; i--) {
            if (fishes[i].fid === pkt.fid) {
                deadFish = fishes[i];
                deadFish.isDead = true;
                fishes.splice(i, 1);
                break;
            }
        }
        if (!deadFish) {
            deadFish = reconstructFishStubFromKillPacket(pkt);
        }
        if (typeof pkt.x === 'number') deadFish.x = pkt.x;
        if (typeof pkt.y === 'number') deadFish.y = pkt.y;
        const finisherReward = Math.max(0, Math.round(Number(pkt.reward) || 0));
        deadFish.reward = finisherReward;
        deadFish.rewardFormatted = fmtArcadeCoin(finisherReward);

        onFishDefeated(deadFish, pkt.killerId, pkt.killerNick, pkt);
    }
}

function handleRemoteFishKill(pkt) {
    if (!pkt || !pkt.fid) return;
    processServerKillsList([pkt]);
}

function spawnRewardCoinsToPlayerBox(originX, originY, spreadSize, totalAmount, coinCount) {
    if (!totalAmount || totalAmount <= 0) return;
    const count = Math.max(1, coinCount);
    const baseVal = Math.floor(totalAmount / count);
    const remainder = totalAmount - baseVal * count;

    for (let c = 0; c < count; c++) {
        const coinValue = baseVal + (c === 0 ? remainder : 0);
        if (coinValue > 0) {
            spawnFlyingCoin(
                originX + (Math.random() - 0.5) * spreadSize,
                originY + (Math.random() - 0.5) * spreadSize,
                coinValue,
                c * 2
            );
        }
    }
}

function onFishDefeated(fish, killerId = getMyUserId(), killerNick = getMyNickname(), killMeta = null) {
    if (typeof startFishCaptureAnim === 'function') startFishCaptureAnim(fish);
    if (fish === pinnedElectricTarget) {
        pinnedElectricTarget = null;
    }

    if (fish.tier === 'special' && typeof triggerSpecialFishMechanic === 'function') {
        triggerSpecialFishMechanic(fish, killerId, killerNick);
    }

    const myCid = getMyUserId();
    const isMine = (killerId === myCid);
    const isBoss = fish.tier === 'boss';
    const isSpecial = fish.tier === 'special';

    const assistCid = killMeta && killMeta.assistCid ? killMeta.assistCid : null;
    const assistNick = killMeta && killMeta.assistNick ? killMeta.assistNick : 'Đồng Đội';
    const assistReward = killMeta ? Math.max(0, Math.round(Number(killMeta.assistReward) || 0)) : 0;

    if (isMine) {
        const isMaxBossRoll = isBoss && killMeta && Number(killMeta.rollRatio) >= 0.70;
        const coinCount = isBoss
            ? (isMaxBossRoll ? 36 : Math.min(30, Math.max(12, Math.round(fish.reward / 220))))
            : (isSpecial ? 12 : (fish.tier === 'large' ? 6 : 3));
        spawnRewardCoinsToPlayerBox(fish.x, fish.y, fish.size, fish.reward, coinCount);
        addOceanExp(fish.exp || 15);

        if (isBoss) {
            sound.playBossJackpot();
            triggerBossJackpot(fish, killMeta);
            if (assistReward > 0 && assistCid) {
                spawnTeammateVisualCoins(fish.x, fish.y, findSeatByUserId(assistCid), 10);
                bossWarningBanner = {
                    alpha: 1.25,
                    text: `👑 BẠN KẾT LIỄU ${fish.name} (+${fish.rewardFormatted} XU)!`,
                    subtext: `PHỤ TRỢ SÁT THƯƠNG (15%): ${assistNick.toUpperCase()} NHẬN +${fmtArcadeCoin(assistReward)} XU`,
                    color: '#facc15'
                };
            }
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
        const killerSeat = findSeatByUserId(killerId);
        spawnTeammateVisualCoins(fish.x, fish.y, killerSeat, isBoss ? 16 : (isSpecial ? 7 : 3));

        if (isBoss) {
            sound.playBossJackpot();
            if (assistReward > 0 && assistCid === myCid) {
                // Server đã cộng trực tiếp +assistReward vào tài khoản người gây sát thương cao nhất trên DB
                serverVerifiedCoins = clampCoinValue(serverVerifiedCoins + assistReward);
                spawnRewardCoinsToPlayerBox(fish.x, fish.y, fish.size * 0.85, assistReward, 14);
                recomputeDisplayedWalletScore(false);
                addOceanExp(Math.round((fish.exp || 120) * 0.35));
                addFloatingText(
                    fish.x,
                    fish.y - 24,
                    `🛡️ PHỤ TRỢ BOSS +${fmtArcadeCoin(assistReward)} XU!`,
                    '#4ade80',
                    1.2
                );
                bossWarningBanner = {
                    alpha: 1.3,
                    text: `👑 ${(killerNick || 'ĐỒNG ĐỘI').toUpperCase()} KẾT LIỄU ${fish.name} (+${fish.rewardFormatted} XU)!`,
                    subtext: `🛡️ THƯỞNG PHỤ TRỢ SÁT THƯƠNG BOSS (15%): BẠN NHẬN +${fmtArcadeCoin(assistReward)} XU!`,
                    color: '#4ade80'
                };
            } else {
                if (assistReward > 0 && assistCid) {
                    spawnTeammateVisualCoins(fish.x, fish.y, findSeatByUserId(assistCid), 9);
                }
                bossWarningBanner = {
                    alpha: 1.2,
                    text: `👑 ${(killerNick || 'ĐỒNG ĐỘI').toUpperCase()} KẾT LIỄU ${fish.name}!`,
                    subtext: assistReward > 0
                        ? `KẾT LIỄU +${fish.rewardFormatted} XU • PHỤ TRỢ ${assistNick.toUpperCase()} +${fmtArcadeCoin(assistReward)} XU!`
                        : `NHẬN TRỌN +${fish.rewardFormatted || fish.reward} XU NỔ HŨ ĐẠI BOSS!`,
                    color: '#facc15'
                };
            }
        } else {
            addFloatingText(
                fish.x,
                fish.y - 12,
                `${killerNick || 'Đồng Đội'} +${fish.rewardFormatted || fish.reward}`,
                '#cbd5e1',
                0.85
            );
        }
    }

    const pCount = isBoss ? 16 : (isSpecial ? 10 : (fish.tier === 'large' ? 6 : 4));
    for (let p = 0; p < pCount; p++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2 + Math.random() * (isBoss ? 6.5 : 4);
        addParticle(
            fish.x,
            fish.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            isBoss ? 3.4 : 2.4,
            p % 2 === 0 ? '#ffd700' : (fish.primary || '#38bdf8'),
            isBoss ? 0.032 : 0.058
        );
    }
}

// ==========================================
// 10. VẼ NỀN ĐẠI DƯƠNG, ĐẠN, LAZE, 4 TRỤ SÚNG & BỐ CỤC CẠNH DƯỚI MỚI
// ==========================================
function roundRectPath(context, x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + w - r, y);
    context.quadraticCurveTo(x + w, y, x + w, y + r);
    context.lineTo(x + w, y + h - r);
    context.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    context.lineTo(x + r, y + h);
    context.quadraticCurveTo(x, y + h, x, y + h - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
}

function drawSpinningCoin(x, y, radius, spinPhase, silver = false) {
    const fx = window.FISH_FX_SPRITES;
    const coinImg = fx ? (silver ? fx.coinSilver : fx.coinGold) : null;
    if (coinImg && coinImg.complete && coinImg.naturalWidth > 0) {
        const turns = spinPhase / (Math.PI * 2);
        const frame = ((Math.floor(turns * fx.coinFrames) % fx.coinFrames) + fx.coinFrames) % fx.coinFrames;
        const size = radius * 2.3;
        ctx.drawImage(coinImg, 0, frame * fx.coinSize, fx.coinSize, fx.coinSize, x - size / 2, y - size / 2, size, size);
        return;
    }
    ctx.save();
    ctx.translate(x, y);
    const scaleX = Math.max(0.24, Math.abs(Math.cos(spinPhase)));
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

function drawOceanBackground(roomNowMs, step60) {
    const isIcy = oceanFreezeVisualUntilMs > roomNowMs;
    const activeStage = getActiveStageConfig();

    if (stageTransition.active && prevBgCacheCanvas.width === WORLD_W) {
        const rawT = (roomNowMs - stageTransition.startMs) / stageTransition.durMs;
        if (rawT >= 1) {
            stageTransition.active = false;
            ctx.drawImage(bgCacheCanvas, 0, 0);
        } else {
            const p = Math.max(0, Math.min(1, rawT));
            // Ease-in-out mượt cho mặt sóng quét ngang từ trái -> phải
            const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            const waveX = -80 + ease * (WORLD_W + 180);

            // Bên phải mặt sóng: nền màn cũ; Bên trái mặt sóng: nền màn mới
            ctx.drawImage(prevBgCacheCanvas, 0, 0);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(waveX, 0);
            for (let y = 0; y <= WORLD_H; y += 30) {
                const ripple = Math.sin(y * 0.025 + p * 12) * 26;
                ctx.lineTo(waveX + ripple, y);
            }
            ctx.lineTo(0, WORLD_H);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(bgCacheCanvas, 0, 0);
            ctx.restore();

            // Dải sóng thủy triều phát sáng & bọt biển quét ngang
            ctx.save();
            const crestW = 130;
            const grad = ctx.createLinearGradient(waveX - crestW, 0, waveX + crestW * 0.65, 0);
            const wc = activeStage.waveColor || '#38bdf8';
            grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
            grad.addColorStop(0.55, wc);
            grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.85)');
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.globalAlpha = 0.68 * Math.sin(p * Math.PI);
            ctx.fillStyle = grad;
            ctx.fillRect(waveX - crestW, 0, crestW * 1.65, WORLD_H);

            ctx.globalAlpha = 0.85 * Math.sin(p * Math.PI);
            ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
            ctx.beginPath();
            for (let i = 0; i < stageTransition.bubbles.length; i++) {
                const sb = stageTransition.bubbles[i];
                const bx = waveX + sb.offsetX + Math.sin(roomNowMs * 0.01 + sb.wobble) * 14;
                const by = sb.y;
                ctx.moveTo(bx + sb.r, by);
                ctx.arc(bx, by, sb.r, 0, Math.PI * 2);
            }
            ctx.fill();
            ctx.restore();
        }
    } else {
        ctx.drawImage(bgCacheCanvas, 0, 0);
    }

    ctx.fillStyle = isIcy ? 'rgba(125, 211, 252, 0.08)' : (activeStage.rayColor || 'rgba(56, 189, 248, 0.038)');
    for (let i = 0; i < lightRays.length; i++) {
        const ray = lightRays[i];
        const sway = Math.sin(roomNowMs * ray.speed + ray.phase) * 38;
        const topX = ray.x + sway;
        const botX = topX + Math.tan(ray.angle) * WORLD_H;

        ctx.beginPath();
        ctx.moveTo(topX - ray.width / 2, 0);
        ctx.lineTo(topX + ray.width / 2, 0);
        ctx.lineTo(botX + ray.width * 1.15, WORLD_H * 0.85);
        ctx.lineTo(botX - ray.width * 1.15, WORLD_H * 0.85);
        ctx.closePath();
        ctx.fill();
    }

    if (isIcy) {
        ctx.fillStyle = 'rgba(14, 165, 233, 0.09)';
        ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    }

    ctx.fillStyle = 'rgba(186, 230, 253, 0.14)';
    ctx.beginPath();
    for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        b.y -= b.speed * step60 * (isIcy ? 0.2 : 1);
        b.x += Math.sin(roomNowMs * 0.003 + b.wobble) * 0.28 * step60;
        if (b.y < -15) {
            b.y = WORLD_H + 15;
            b.x = Math.random() * WORLD_W;
        }
        ctx.moveTo(b.x + b.r, b.y);
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    }
    ctx.fill();
}

function drawBullet(b) {
    if (b.isElectric) {
        const angle = Math.atan2(b.vy, b.vx);

        // Tia sét zích-zắc 5 đoạn kéo từ đuôi đạn tới đầu đạn (không dùng shadowBlur để mượt FPS mobile)
        const tailLen = 34;
        const tipLen = 10;
        const segs = 5;
        const pts = [];
        for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const lx = -tailLen + (tailLen + tipLen) * t;
            const ly = (i === 0 || i === segs) ? 0 : (Math.random() - 0.5) * 14;
            pts.push([lx, ly]);
        }

        const strokeZigZag = (color, width, alpha) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
            ctx.stroke();
        };

        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(angle);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        strokeZigZag('#0ea5e9', 7.2, 0.32);
        strokeZigZag('#38bdf8', 3.4, 0.9);
        strokeZigZag('#ffffff', 1.7, 1.0);

        // Chớp sáng gọn ở mũi đạn
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(tipLen, 0, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(tipLen, 0, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Khi khóa mục tiêu và áp sát cá (< 150px): kéo thêm 1 tia sét mảnh bám về phía con cá
        const target = b.lockedFish;
        if (target && !target.isDead && fishes.includes(target)) {
            const dx = target.x - b.x;
            const dy = target.y - b.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 36 && distSq < 150 * 150) {
                const startX = b.x + Math.cos(angle) * tipLen;
                const startY = b.y + Math.sin(angle) * tipLen;
                const tx = target.x;
                const ty = target.y;
                const m1x = startX + (tx - startX) * 0.33 + (Math.random() - 0.5) * 14;
                const m1y = startY + (ty - startY) * 0.33 + (Math.random() - 0.5) * 14;
                const m2x = startX + (tx - startX) * 0.66 + (Math.random() - 0.5) * 14;
                const m2y = startY + (ty - startY) * 0.66 + (Math.random() - 0.5) * 14;

                ctx.save();
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.strokeStyle = '#38bdf8';
                ctx.lineWidth = 3.0;
                ctx.globalAlpha = 0.6;
                ctx.beginPath();
                ctx.moveTo(startX, startY);
                ctx.lineTo(m1x, m1y);
                ctx.lineTo(m2x, m2y);
                ctx.lineTo(tx, ty);
                ctx.stroke();

                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.3;
                ctx.globalAlpha = 0.95;
                ctx.stroke();
                ctx.restore();
            }
        }
        return;
    }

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

function drawLaserAimPreview(roomNowMs) {
    if (!laserAimMode) return;
    const beamLen = WORLD_W * 1.35;
    const previewW = KAMEHAMEHA_BEAM_WIDTH;

    ctx.save();
    ctx.translate(cannon.x, cannon.y);
    ctx.rotate(cannon.angle);

    // Đường ngắm năng lượng xanh dương–cyan khớp đúng độ rộng Kamehameha
    ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
    ctx.fillRect(68, -previewW / 2, beamLen, previewW);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(68, -previewW * 0.18, beamLen, previewW * 0.36);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([14, 9]);
    ctx.lineDashOffset = -roomNowMs * 0.075;
    ctx.beginPath();
    ctx.moveTo(68, -previewW / 2);
    ctx.lineTo(beamLen, -previewW / 2);
    ctx.moveTo(68, previewW / 2);
    ctx.lineTo(beamLen, previewW / 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(68, 0);
    ctx.lineTo(beamLen, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // Quả cầu năng lượng Kamehameha đang tụ & xoáy ở đầu nòng pháo
    const pulse = 1 + Math.sin(roomNowMs * 0.018) * 0.14;
    const orbX = 64;
    ctx.fillStyle = 'rgba(14, 165, 233, 0.32)';
    ctx.beginPath();
    ctx.arc(orbX, 0, 32 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.beginPath();
    ctx.arc(orbX, 0, 21 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(orbX, 0, 11 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // 4 tia khí hội tụ xoay quanh quả cầu năng lượng
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    const spin = roomNowMs * 0.008;
    for (let k = 0; k < 4; k++) {
        const a = spin + k * (Math.PI * 0.5);
        ctx.beginPath();
        ctx.arc(orbX, 0, 27 * pulse, a, a + 0.75);
        ctx.stroke();
    }
    ctx.restore();

    const hintY = cannon.y < 200 ? cannon.y + 84 : cannon.y - 98;
    ctx.save();
    ctx.fillStyle = 'rgba(5, 10, 24, 0.92)';
    roundRectPath(ctx, WORLD_W / 2 - 205, hintY, 410, 30, 15);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = '800 11.5px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('💥 VUỐT CHỈNH HƯỚNG KAMEHAMEHA • NHẢ TAY / ẤN ĐỂ PHÓNG!', WORLD_W / 2, hintY + 15);
    ctx.restore();
}

function drawAndUpdateLasers(dtMs) {
    for (let i = activeLasers.length - 1; i >= 0; i--) {
        const lz = activeLasers[i];
        lz.lifeMs -= dtMs;
        lz.tickAccumMs += dtMs;

        const ratio = Math.max(0, lz.lifeMs / lz.maxLifeMs);
        const age = 1 - ratio;
        const beamLen = WORLD_W * 1.4;
        const wobble = 1 + Math.sin(lz.lifeMs * 0.042) * 0.1;
        const curW = lz.width * wobble * (ratio > 0.25 ? 1 : ratio / 0.25);

        ctx.save();
        ctx.translate(lz.x, lz.y);
        ctx.rotate(lz.angle);

        // 1) Hào quang xanh dương cực đại (không dùng shadowBlur để mượt trên mobile)
        ctx.fillStyle = 'rgba(14, 165, 233, 0.28)';
        ctx.fillRect(54, -curW * 0.72, beamLen, curW * 1.44);

        // 2) Lớp chưởng xanh cyan phát sáng
        ctx.fillStyle = 'rgba(0, 242, 254, 0.72)';
        ctx.fillRect(54, -curW * 0.50, beamLen, curW * 1.0);

        // 3) Lõi trắng rực ở tâm
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(54, -curW * 0.28, beamLen, curW * 0.56);

        // 4) Quả cầu năng lượng bùng nổ quanh nòng pháo
        const muzzleR = curW * 0.62;
        ctx.fillStyle = 'rgba(14, 165, 233, 0.36)';
        ctx.beginPath();
        ctx.arc(60, 0, muzzleR * 1.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.beginPath();
        ctx.arc(60, 0, muzzleR * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(60, 0, muzzleR * 0.54, 0, Math.PI * 2);
        ctx.fill();

        // 5) 4 vòng sóng xung kích lan dọc theo luồng Kamehameha
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
        ctx.lineWidth = 3.2;
        for (let r = 0; r < 4; r++) {
            const p = (age * 2.4 + r * 0.25) % 1;
            const ringX = 72 + p * (WORLD_W * 1.12);
            const ringRx = 14 + p * 22;
            const ringRy = curW * (0.62 + p * 0.16);
            ctx.globalAlpha = Math.max(0, (1 - p) * 0.75 * ratio);
            ctx.beginPath();
            ctx.ellipse(ringX, 0, ringRx, ringRy, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        if (lz.tickAccumMs >= 84) {
            lz.tickAccumMs = 0;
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
                        f.hitFlash = 4;
                    }
                }
            }
        }

        if (lz.lifeMs <= 0) {
            activeLasers.splice(i, 1);
        }
    }
}

function drawAndUpdateLightningArcs(step60) {
    if (lightningArcs.length === 0) return;
    ctx.save();
    for (let i = lightningArcs.length - 1; i >= 0; i--) {
        const arc = lightningArcs[i];
        arc.life -= step60;
        if (arc.life <= 0) {
            lightningArcs.splice(i, 1);
            continue;
        }
        ctx.strokeStyle = Math.floor(arc.life) % 2 === 0 ? '#00f2fe' : '#fef08a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(arc.x1, arc.y1);
        const steps = 4;
        for (let s = 1; s < steps; s++) {
            const t = s / steps;
            const mx = arc.x1 + (arc.x2 - arc.x1) * t + (Math.random() - 0.5) * 26;
            const my = arc.y1 + (arc.y2 - arc.y1) * t + (Math.random() - 0.5) * 26;
            ctx.lineTo(mx, my);
        }
        ctx.lineTo(arc.x2, arc.y2);
        ctx.stroke();
    }
    ctx.restore();
}

// Cấp pháo 1..5 -> ô lưới trong web.png (từ nhỏ/xám tới lớn/vàng)
const NET_SPRITE_BY_LEVEL = { 1: 1, 2: 2, 3: 3, 4: 5, 5: 6 };

function drawNet(n) {
    const fx = window.FISH_FX_SPRITES;
    if (fx && fx.web && fx.web.complete && fx.web.naturalWidth > 0) {
        const rect = fx.webRects[NET_SPRITE_BY_LEVEL[n.level] ?? 1] || fx.webRects[1];
        const scale = (n.radius * 2) / Math.max(rect[2], rect[3]);
        const dw = rect[2] * scale;
        const dh = rect[3] * scale;
        ctx.save();
        ctx.translate(n.x, n.y);
        ctx.rotate(n.rotation);
        ctx.globalAlpha = Math.max(0, Math.min(1, n.alpha * 1.25));
        ctx.drawImage(fx.web, rect[0], rect[1], rect[2], rect[3], -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
        return;
    }
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.rotate(n.rotation);

    ctx.fillStyle = n.color;
    ctx.globalAlpha = n.alpha * 0.16;
    ctx.beginPath();
    ctx.arc(0, 0, n.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = n.alpha;
    ctx.strokeStyle = n.color;
    ctx.lineWidth = 2.1;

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

function drawTurretStepButton(btn, symbol) {
    ctx.save();
    ctx.translate(btn.x, btn.y);

    const r = btn.r;
    ctx.fillStyle = btn.hover ? '#0284c7' : '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = btn.hover ? '#fef08a' : '#eab308';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 20px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, 0, 1);
    ctx.restore();
}

function drawSingleTurretUnit({ seatIdx, angle, level, recoil, muzzleFlash, isElectricMode, isSelf, nickname, coins }) {
    const seatPos = SEAT_POSITIONS[seatIdx] || SEAT_POSITIONS[0];
    const spec = TURRET_SPECS[level] || TURRET_SPECS[5];
    const seatAccent = (window.BancaMultiplayer && window.BancaMultiplayer.SEAT_COLORS[seatIdx]) || '#00f2fe';
    const mainGlow = isElectricMode ? '#00f2fe' : spec.color;
    const trimColor = isElectricMode ? '#38bdf8' : (level === 5 ? '#ffd700' : (isSelf ? '#facc15' : seatAccent));

    // 1) BỆ PHÁO CƠ KHÍ ĐA LỚP (Armored Pedestal Base)
    ctx.save();
    const dockW = 170;
    const dockH = 46;
    const dockY = seatPos.isTop ? 2 : (WORLD_H - dockH - 2);

    // Khung giáp nền tối + viền kim loại
    ctx.fillStyle = isSelf ? 'rgba(10, 18, 36, 0.97)' : 'rgba(7, 13, 27, 0.92)';
    roundRectPath(ctx, seatPos.x - dockW / 2, dockY, dockW, dockH, 14);
    ctx.fill();
    ctx.lineWidth = isSelf ? 2.4 : 1.7;
    ctx.strokeStyle = trimColor;
    ctx.stroke();

    // Khe tản nhiệt năng lượng 2 bên bệ pháo
    ctx.fillStyle = mainGlow;
    ctx.globalAlpha = 0.28;
    for (const side of [-1, 1]) {
        const vx = seatPos.x + side * 56 - 14;
        const vy = seatPos.isTop ? (dockY + 26) : (dockY + 8);
        roundRectPath(ctx, vx, vy, 28, 8, 4);
        ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 4 đinh tán góc cơ khí
    ctx.fillStyle = '#94a3b8';
    for (const sx of [-74, 74]) {
        for (const sy of [dockY + 8, dockY + dockH - 8]) {
            ctx.beginPath();
            ctx.arc(seatPos.x + sx, sy, 2.1, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.restore();

    // 2) CỤM NÒNG PHÁO CYBER-MECH TIẾN HÓA THEO CẤP 1..5
    ctx.save();
    ctx.translate(seatPos.x, seatPos.y);
    ctx.rotate(angle);
    const rec = Math.min(18, recoil || 0);

    const bLen = spec.barrelLen * 0.96;
    const bCal = spec.caliber * 0.92;

    // Tia lửa đầu nòng dạng sao 4 cánh sắc nét (thay hình tròn đơn điệu)
    if (muzzleFlash > 0.05) {
        ctx.save();
        ctx.translate(bLen - rec + 6, 0);
        const mf = muzzleFlash;
        ctx.fillStyle = mainGlow;
        ctx.globalAlpha = mf * 0.55;
        ctx.beginPath();
        ctx.arc(0, 0, 22 * mf, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = Math.min(1, mf * 0.95);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(28 * mf, 0);
        ctx.lineTo(7 * mf, 5 * mf);
        ctx.lineTo(2 * mf, 16 * mf);
        ctx.lineTo(-4 * mf, 4 * mf);
        ctx.lineTo(-10 * mf, 0);
        ctx.lineTo(-4 * mf, -4 * mf);
        ctx.lineTo(2 * mf, -16 * mf);
        ctx.lineTo(7 * mf, -5 * mf);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    // Piston giảm giật hai bên thân súng (cố định phần gốc, co giãn theo recoil)
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3.2;
    for (const side of [-1, 1]) {
        const py = side * (bCal * 0.62 + 3);
        ctx.beginPath();
        ctx.moveTo(4, py);
        ctx.lineTo(26 - rec * 0.55, py);
        ctx.stroke();
    }

    ctx.translate(-rec, 0);

    // Cánh giáp vai (Shoulder Wings) cho súng cấp 2..5
    if (level >= 2) {
        const wingSpan = bCal * (0.72 + level * 0.14);
        const wingBack = 8;
        const wingMid = 22 + level * 2.5;
        const wingTip = bLen * (level === 5 ? 0.82 : 0.68);
        ctx.fillStyle = level === 5 ? '#991b1b' : (level === 4 ? '#064e3b' : '#1e293b');
        ctx.strokeStyle = level === 5 ? '#ffd700' : mainGlow;
        ctx.lineWidth = level === 5 ? 1.8 : 1.3;
        for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(wingBack, side * (bCal * 0.40));
            ctx.lineTo(wingMid, side * wingSpan);
            ctx.lineTo(wingTip, side * (bCal * 0.56));
            ctx.lineTo(wingTip - 6, side * (bCal * 0.36));
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
    }

    // Vẽ thân nòng chính: Cấp 2 & Cấp 4 là pháo nòng đôi / Railgun, Cấp 1/3/5 là đại pháo lõi năng lượng
    if (level === 2 || level === 4) {
        const offset = bCal * 0.30;
        const subH = bCal * 0.38;
        for (const side of [-1, 1]) {
            const cy = side * offset;
            ctx.fillStyle = '#1e293b';
            roundRectPath(ctx, 10, cy - subH / 2, bLen - 6, subH, 3.5);
            ctx.fill();
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = mainGlow;
            ctx.stroke();

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(16, cy - 1.1, bLen - 16, 2.2);

            // Đầu chụp hãm nảy (Muzzle tip)
            ctx.fillStyle = level === 4 ? '#22c55e' : mainGlow;
            roundRectPath(ctx, bLen - 2, cy - subH * 0.62, 8, subH * 1.24, 2);
            ctx.fill();
        }
        // Cầu nối năng lượng giữa 2 nòng
        ctx.fillStyle = mainGlow;
        roundRectPath(ctx, 18, -offset * 0.55, bLen * 0.55, offset * 1.1, 2);
        ctx.fill();
    } else {
        // Thân nòng bọc thép chính
        ctx.fillStyle = level === 5 ? '#451a03' : '#1e293b';
        roundRectPath(ctx, 8, -bCal / 2, bLen - 4, bCal, 5);
        ctx.fill();
        ctx.lineWidth = level === 5 ? 2.1 : 1.7;
        ctx.strokeStyle = level === 5 ? '#ffd700' : mainGlow;
        ctx.stroke();

        // Rãnh dẫn plasma phát sáng ở tâm nòng
        ctx.fillStyle = mainGlow;
        roundRectPath(ctx, 14, -bCal * 0.26, bLen - 12, bCal * 0.52, 3);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(17, -1.7, bLen - 16, 3.4);

        // Vòng cuộn từ trường (Energy Coils) ôm ngang thân nòng cho Cấp 3 & Cấp 5
        const ringCount = level === 5 ? 3 : (level === 3 ? 2 : 1);
        ctx.fillStyle = level === 5 ? '#fde047' : '#e0f2fe';
        for (let rIdx = 0; rIdx < ringCount; rIdx++) {
            const rx = 24 + rIdx * ((bLen - 34) / Math.max(1, ringCount));
            roundRectPath(ctx, rx, -bCal * 0.58, 4.5, bCal * 1.16, 2);
            ctx.fill();
        }

        // Đầu loa hãm nảy (Muzzle Brake) hầm hố ở mũi súng
        const mzW = level === 5 ? 12 : 8;
        const mzH = bCal * (level === 5 ? 1.32 : 1.16);
        ctx.fillStyle = level === 5 ? '#dc2626' : '#0f172a';
        roundRectPath(ctx, bLen - 3, -mzH / 2, mzW, mzH, 3);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = level === 5 ? '#ffd700' : mainGlow;
        ctx.stroke();
    }

    // Vòng hồ quang điện bao quanh nòng khi bật chế độ Đạn Điện
    if (isElectricMode) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(18, -bCal * 0.55);
        ctx.lineTo(30, bCal * 0.55);
        ctx.lineTo(42, -bCal * 0.50);
        ctx.lineTo(bLen - 4, 0);
        ctx.stroke();
    }
    ctx.restore();

    // 3) THÁP XOAY TRUNG TÂM CÓ BÁNH RĂNG CƠ KHÍ & LÕI NĂNG LƯỢNG
    ctx.save();
    ctx.translate(seatPos.x, seatPos.y);

    // Vành ngoài cùng + 8 khấc cơ khí
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = trimColor;
    ctx.stroke();

    ctx.fillStyle = trimColor;
    for (let k = 0; k < 8; k++) {
        const ka = (k * Math.PI) / 4;
        ctx.beginPath();
        ctx.arc(Math.cos(ka) * 28.5, Math.sin(ka) * 28.5, 2.0, 0, Math.PI * 2);
        ctx.fill();
    }

    // Vòng phản ứng phát sáng bên trong
    ctx.fillStyle = '#050b1a';
    ctx.beginPath();
    ctx.arc(0, 0, 23.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = mainGlow;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 10.5px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`CẤP ${level}`, 0, -3.5);

    ctx.fillStyle = isElectricMode ? '#00f2fe' : '#fde047';
    ctx.font = '800 8.5px Chakra Petch, sans-serif';
    ctx.fillText(`-${spec.cost} XU`, 0, 8.5);
    ctx.restore();

    // 4) BẢNG TÊN NGƯỜI CHƠI GẮN GỌN Ở CHÂN BỆ PHÁO
    ctx.save();
    const tagW = 150;
    const tagH = 18;
    const tagY = seatPos.isTop ? 4 : (WORLD_H - 21);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.94)';
    roundRectPath(ctx, seatPos.x - tagW / 2, tagY, tagW, tagH, 6);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = isSelf ? '#fde047' : seatAccent;
    ctx.stroke();

    ctx.fillStyle = isSelf ? '#fde047' : '#e2e8f0';
    ctx.font = '800 9.8px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shortName = String(nickname || 'Người Chơi').slice(0, 11);
    const labelText = isSelf
        ? `⭐ BẠN: ${shortName}`
        : `${shortName} • ${fmtArcadeCoin(coins)}`;
    ctx.fillText(labelText, seatPos.x, tagY + tagH / 2 + 0.5, tagW - 8);
    ctx.restore();
}

function drawEmptySeatSlot(seatIdx) {
    const seatPos = SEAT_POSITIONS[seatIdx];
    const dockW = 148;
    const dockH = 26;
    const dockY = seatPos.isTop ? 8 : (WORLD_H - dockH - 8);
    ctx.save();
    ctx.globalAlpha = 0.46;
    ctx.fillStyle = '#091122';
    roundRectPath(ctx, seatPos.x - dockW / 2, dockY, dockW, dockH, 9);
    ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 9.8px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🪑 ${seatPos.label} • TRỐNG`, seatPos.x, dockY + dockH / 2 + 0.5);
    ctx.restore();
}

// 1. Góc dưới trái: Chỗ để tiền (Khay Ví Xu + nút +1K gọn bên trong)
function drawBottomLeftWalletDock(roomNowMs) {
    const box = cannon.coinBox;
    ctx.save();

    const centerX = box.x + box.w / 2;
    const centerY = box.y + box.h / 2;
    const scale = 1 + coinBoxPulse * 0.06;
    ctx.translate(centerX, centerY);
    ctx.scale(scale, scale);
    ctx.translate(-centerX, -centerY);

    ctx.fillStyle = 'rgba(11, 19, 43, 0.96)';
    roundRectPath(ctx, box.x, box.y, box.w, box.h, 14);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = score < 80 ? '#f43f5e' : '#facc15';
    ctx.stroke();

    ctx.fillStyle = '#030712';
    roundRectPath(ctx, box.x + 5, box.y + 5, box.w - 58, box.h - 10, 10);
    ctx.fill();

    drawSpinningCoin(box.coinTargetX, box.coinTargetY, 14, roomNowMs * 0.005);

    ctx.fillStyle = '#67e8f9';
    ctx.font = '800 9px Chakra Petch, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('VÍ XU CỦA BẠN', box.x + 44, box.y + 10);

    const len = formattedScore.length;
    const coinFontSize = len >= 9 ? 15 : (len >= 7 ? 17 : 19);
    ctx.fillStyle = score < 80 ? '#fb7185' : '#ffd700';
    ctx.font = `900 ${coinFontSize}px Orbitron, monospace`;
    ctx.textBaseline = 'bottom';
    ctx.fillText(formattedScore, box.x + 44, box.y + box.h - 10, 108);

    // Nút +1K tích hợp gọn bên phải trong khay ví
    const rb = cannon.rechargeBtn;
    ctx.fillStyle = (score < 200 || rb.hover) ? '#059669' : '#065f46';
    roundRectPath(ctx, rb.x, rb.y, rb.w, rb.h, 10);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#6ee7b7';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 11px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+1K', rb.x + rb.w / 2, rb.y + rb.h / 2 - 5);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '800 8.5px Chakra Petch, sans-serif';
    ctx.fillText('FREE', rb.x + rb.w / 2, rb.y + rb.h / 2 + 8);

    ctx.restore();
}

// 2. Chính giữa cạnh dưới: Thanh Dynamic Island viên thuốc ôm gọn 3 nút chiêu hình tròn
function drawBottomCenterSkillDock(perfNow, roomNowMs) {
    const tray = cannon.skillTray;
    const pillR = tray.h / 2;

    ctx.save();
    // Bóng đổ nhẹ phía dưới viên thuốc (không dùng shadowBlur để nhẹ GPU mobile)
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    roundRectPath(ctx, tray.x - 2, tray.y + 4, tray.w + 4, tray.h, pillR);
    ctx.fill();

    // Nền kính tối Dynamic Island + viền neon mảnh
    ctx.fillStyle = 'rgba(5, 10, 24, 0.88)';
    roundRectPath(ctx, tray.x, tray.y, tray.w, tray.h, pillR);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.stroke();

    // Đường sáng mảnh phía trên tạo cảm giác mặt kính nổi
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tray.x + pillR, tray.y + 2);
    ctx.lineTo(tray.x + tray.w - pillR, tray.y + 2);
    ctx.stroke();
    ctx.restore();

    drawCenterSkillCard(cannon.skillBtns.freeze, 'freeze', perfNow, roomNowMs);
    drawCenterSkillCard(cannon.skillBtns.laser, 'laser', perfNow, roomNowMs);
    drawCenterSkillCard(cannon.skillBtns.electric, 'electric', perfNow, roomNowMs);
}

function drawCenterSkillCard(btn, skillId, perfNow, roomNowMs) {
    const cfg = SKILLS_CONFIG[skillId];
    const elapsed = perfNow - cfg.lastUsed;
    const onCooldown = cfg.cooldown > 0 && elapsed < cfg.cooldown;
    const cdRatio = onCooldown ? Math.max(0, 1 - elapsed / cfg.cooldown) : 0;
    const isLaserWaiting = (skillId === 'laser' && laserAimMode);
    const isElecOn = (skillId === 'electric' && electricActiveUntilMs > roomNowMs);
    const isActive = isLaserWaiting || isElecOn;
    const stockQty = skillInventory[skillId] || 0;

    const r = (btn.r || btn.w / 2);
    const cx = btn.x + btn.w / 2;
    const cy = btn.y + btn.h / 2;

    ctx.save();
    // Vòng hào quang ngoài khi chiêu đang kích hoạt
    if (isActive) {
        const glowR = r + 4 + Math.sin(roomNowMs * 0.012) * 1.5;
        ctx.fillStyle = isLaserWaiting ? 'rgba(56, 189, 248, 0.28)' : 'rgba(250, 204, 21, 0.28)';
        ctx.beginPath();
        ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
        ctx.fill();
    }

    // Nền tròn nút
    ctx.fillStyle = isLaserWaiting
        ? '#0369a1'
        : (isElecOn ? '#854d0e' : (btn.hover ? '#1e3a8a' : '#0f172a'));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Icon rõ nét cho từng chiêu
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (skillId === 'laser') {
        // Biểu tượng cầu năng lượng + tia Kamehameha
        ctx.fillStyle = 'rgba(14, 165, 233, 0.55)';
        ctx.beginPath();
        ctx.arc(cx - 4, cy - 1, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#00f2fe';
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 5);
        ctx.lineTo(cx + 13, cy - 8);
        ctx.lineTo(cx + 13, cy + 6);
        ctx.lineTo(cx - 2, cy + 3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx - 4, cy - 1, 6, 0, Math.PI * 2);
        ctx.fill();
    } else if (skillId === 'electric') {
        // Biểu tượng tia sét zích-zắc rõ nét
        ctx.fillStyle = isElecOn ? '#ffffff' : '#facc15';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + 2, cy - 12);
        ctx.lineTo(cx - 7, cy + 1);
        ctx.lineTo(cx - 1, cy + 1);
        ctx.lineTo(cx - 3, cy + 11);
        ctx.lineTo(cx + 7, cy - 2);
        ctx.lineTo(cx + 1, cy - 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    } else {
        // Biểu tượng Đóng Băng
        ctx.font = '19px sans-serif';
        ctx.fillText('❄️', cx, cy);
    }

    // Lớp cooldown phủ theo hình quạt tròn
    if (onCooldown && !isElecOn) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + cdRatio * Math.PI * 2);
        ctx.closePath();
        ctx.fill();

        const cdSec = Math.max(1, Math.ceil((cfg.cooldown - elapsed) / 1000));
        ctx.fillStyle = '#f8fafc';
        ctx.font = '900 10px Orbitron, sans-serif';
        ctx.fillText(`${cdSec}s`, cx, cy + 1);
    }

    // Viền tròn
    ctx.lineWidth = isActive ? 2.6 : 1.8;
    ctx.strokeStyle = (onCooldown && !isElecOn) ? '#475569' : (isLaserWaiting ? '#ffffff' : cfg.color);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Huy hiệu gọn dưới đáy vòng tròn: xN (xanh lá) / đang bật / giá xu rút gọn
    let badgeText = '';
    let badgeBg = '#0f172a';
    let badgeColor = '#fde047';
    let badgeBorder = cfg.color;

    if (isElecOn) {
        badgeText = `${Math.max(1, Math.ceil((electricActiveUntilMs - roomNowMs) / 1000))}s`;
        badgeBg = '#14532d';
        badgeColor = '#4ade80';
        badgeBorder = '#4ade80';
    } else if (stockQty > 0) {
        badgeText = `x${stockQty}`;
        badgeBg = '#059669';
        badgeColor = '#ffffff';
        badgeBorder = '#a7f3d0';
    } else {
        badgeText = cfg.cost >= 1000 ? `${(cfg.cost / 1000).toFixed(cfg.cost % 1000 === 0 ? 0 : 1)}K` : `${cfg.cost}`;
    }

    const bw = Math.max(30, badgeText.length * 6.4 + 10);
    const bh = 14;
    const bx = cx - bw / 2;
    const by = cy + r - 9;
    ctx.fillStyle = badgeBg;
    roundRectPath(ctx, bx, by, bw, bh, 7);
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = badgeBorder;
    ctx.stroke();

    ctx.fillStyle = badgeColor;
    ctx.font = '900 8.5px Orbitron, sans-serif';
    ctx.fillText(badgeText, cx, by + bh / 2 + 0.5);

    ctx.restore();
}

// 3. Góc dưới phải: Chỗ để Vật Phẩm (Khay Kho Vật Phẩm) + 2 nút Tự Bắn / Khóa Boss
function drawBottomRightInventoryAndTacticalDock() {
    const rack = cannon.itemRack;
    ctx.save();

    const pulseScale = 1 + itemRackPulse * 0.05;
    const rcx = rack.x + rack.w / 2;
    const rcy = rack.y + rack.h / 2;
    ctx.translate(rcx, rcy);
    ctx.scale(pulseScale, pulseScale);
    ctx.translate(-rcx, -rcy);

    ctx.fillStyle = 'rgba(11, 19, 43, 0.95)';
    roundRectPath(ctx, rack.x, rack.y, rack.w, rack.h, 9);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = itemRackPulse > 0.1 ? '#4ade80' : 'rgba(167, 243, 208, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#a7f3d0';
    ctx.font = '800 9.5px Chakra Petch, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('🎒 KHO:', rack.x + 6, rack.y + rack.h / 2 + 0.5);

    const items = [
        { id: 'freeze', icon: '❄️', color: '#38bdf8', slot: cannon.itemSlots.freeze },
        { id: 'laser', icon: '🎯', color: '#f472b6', slot: cannon.itemSlots.laser },
        { id: 'electric', icon: '⚡', color: '#facc15', slot: cannon.itemSlots.electric }
    ];

    items.forEach((it) => {
        const qty = skillInventory[it.id] || 0;
        const sl = it.slot;
        ctx.fillStyle = qty > 0 ? 'rgba(6, 95, 70, 0.72)' : 'rgba(2, 6, 23, 0.78)';
        roundRectPath(ctx, sl.x, sl.y + 2, sl.w, sl.h - 4, 6);
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = qty > 0 ? '#34d399' : 'rgba(148, 163, 184, 0.25)';
        ctx.stroke();

        ctx.font = '800 10px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = qty > 0 ? '#4ade80' : '#94a3b8';
        ctx.fillText(`${it.icon}${qty}`, sl.x + sl.w / 2, sl.y + sl.h / 2 + 0.5, sl.w - 4);
    });
    ctx.restore();

    // Nút Tự Bắn
    const ab = cannon.autoBtn;
    ctx.save();
    ctx.fillStyle = autoFire ? '#059669' : (ab.hover ? '#1e293b' : '#0f172a');
    roundRectPath(ctx, ab.x, ab.y, ab.w, ab.h, 8);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = autoFire ? '#6ee7b7' : '#38bdf8';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 10.5px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(autoFire ? '⚡ TỰ BẮN: BẬT' : '⚡ TỰ BẮN', ab.x + ab.w / 2, ab.y + ab.h / 2 + 0.5);
    ctx.restore();

    // Nút Khóa Boss
    const lb = cannon.lockBtn;
    ctx.save();
    ctx.fillStyle = lockBoss ? '#be123c' : (lb.hover ? '#1e293b' : '#0f172a');
    roundRectPath(ctx, lb.x, lb.y, lb.w, lb.h, 8);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = lockBoss ? '#fda4af' : '#f59e0b';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 10.5px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lockBoss ? '🎯 KHÓA: BẬT' : '🎯 KHÓA BOSS', lb.x + lb.w / 2, lb.y + lb.h / 2 + 0.5);
    ctx.restore();
}

function drawTurretsAndBottomHUD(perfNow, roomNowMs, activeLockTarget) {
    const mySeatIdx = getMySeatIndex();
    const spec = TURRET_SPECS[cannon.level];
    const isElectricMode = isElectricActive(roomNowMs);

    // 1. Vẽ toàn bộ đồng đội & ghế trống trên 4 vị trí bàn bắn cá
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

    // 2. Đường ngắm & tâm khóa mục tiêu của người chơi
    drawLaserAimPreview(roomNowMs);

    if (!laserAimMode) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([7, 7]);
        ctx.lineDashOffset = -roomNowMs * 0.05;
        ctx.moveTo(cannon.x + Math.cos(cannon.angle) * 58, cannon.y + Math.sin(cannon.angle) * 58);
        const aimLen = activeLockTarget ? Math.hypot(activeLockTarget.x - cannon.x, activeLockTarget.y - cannon.y) : 230;
        ctx.lineTo(cannon.x + Math.cos(cannon.angle) * aimLen, cannon.y + Math.sin(cannon.angle) * aimLen);
        ctx.strokeStyle = isElectricMode ? '#00f2fe' : (activeLockTarget ? '#ef4444' : spec.color);
        ctx.globalAlpha = 0.62;
        ctx.lineWidth = isElectricMode ? 2.6 : 1.9;
        ctx.stroke();
        ctx.restore();
    }

    if (activeLockTarget) {
        ctx.save();
        ctx.translate(activeLockTarget.x, activeLockTarget.y);
        ctx.rotate(roomNowMs * (isElectricMode ? 0.008 : 0.004));
        ctx.strokeStyle = isElectricMode ? '#00f2fe' : '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, Math.PI * 2);
        ctx.moveTo(-42, 0); ctx.lineTo(-18, 0);
        ctx.moveTo(18, 0); ctx.lineTo(42, 0);
        ctx.moveTo(0, -42); ctx.lineTo(0, -18);
        ctx.moveTo(0, 18); ctx.lineTo(0, 42);
        ctx.stroke();

        if (isElectricMode) {
            ctx.rotate(-roomNowMs * 0.008);
            const secLeft = Math.max(1, Math.ceil((electricActiveUntilMs - roomNowMs) / 1000));
            ctx.fillStyle = '#fef08a';
            ctx.font = '800 10.5px Orbitron, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`⚡ GHIM (${secLeft}s)`, 0, 44);
        }
        ctx.restore();
    }

    // 3. Vẽ trụ súng của chính người chơi & nút −/+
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

    // 4. Vẽ 3 cụm cạnh dưới: Trái (Tiền) • Giữa (3 Kỹ năng) • Phải (Kho vật phẩm + Tác chiến)
    drawBottomLeftWalletDock(roomNowMs);
    drawBottomCenterSkillDock(perfNow, roomNowMs);
    drawBottomRightInventoryAndTacticalDock();
}

// ==========================================
// 11. VÒNG LẶP GAME ĐỒNG BỘ THEO DELTA-TIME & ĐỒNG HỒ MÁY CHỦ
// ==========================================
let lastFramePerfNow = performance.now();

function gameLoop(perfNow) {
    if (document.hidden || window.arcadeIsPortraitLocked) {
        lastFramePerfNow = perfNow;
        isMouseDown = false;
        activeGameTouchId = null;
        requestAnimationFrame(gameLoop);
        return;
    }

    const dtMs = Math.min(50, Math.max(1, perfNow - lastFramePerfNow));
    lastFramePerfNow = perfNow;
    const dtSec = dtMs / 1000;
    const step60 = dtSec * 60;
    const roomNowMs = getRoomServerMs();
    const roomStageState = syncRoomStageClock(roomNowMs);

    ctx.save();
    if (screenShake > 0.5) {
        const dx = (Math.random() - 0.5) * screenShake;
        const dy = (Math.random() - 0.5) * screenShake;
        ctx.translate(dx, dy);
        screenShake *= Math.pow(0.85, step60);
    } else {
        screenShake = 0;
    }

    drawOceanBackground(roomNowMs, step60);

    const elecOn = isElectricActive(roomNowMs);
    let activeLockTarget = null;
    if (elecOn) {
        if (!pinnedElectricTarget || pinnedElectricTarget.isDead || !fishes.includes(pinnedElectricTarget) ||
            pinnedElectricTarget.x < 0 || pinnedElectricTarget.x > WORLD_W ||
            pinnedElectricTarget.y < 0 || pinnedElectricTarget.y > WORLD_H) {
            pinnedElectricTarget = getLockedTarget();
        }
        activeLockTarget = pinnedElectricTarget;
    } else if (lockBoss) {
        activeLockTarget = getLockedTarget();
    }

    if (activeLockTarget && !laserAimMode) {
        cannon.angle = clampTurretAngle(Math.atan2(activeLockTarget.y - cannon.y, activeLockTarget.x - cannon.x));
        if (window.BancaMultiplayer) {
            window.BancaMultiplayer.broadcastAim(cannon.angle, cannon.level, score);
        }
    }

    if (!laserAimMode && (isMouseDown || autoFire || (elecOn && activeLockTarget) || (lockBoss && activeLockTarget))) {
        tryShoot(perfNow);
    }

    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.stepPeersFrame(step60);
    }
    cannon.recoil *= Math.pow(0.82, step60);
    cannon.muzzleFlash *= Math.pow(0.78, step60);
    coinBoxPulse *= Math.pow(0.85, step60);
    itemRackPulse *= Math.pow(0.90, step60);

    // Cập nhật & vẽ đàn cá bằng dtSec và roomNowMs (đồng nhất 100% trên mọi tần số 30/60/120/144Hz!)
    for (let i = fishes.length - 1; i >= 0; i--) {
        const f = fishes[i];
        if (f.stunFrames > 0) f.stunFrames = Math.max(0, f.stunFrames - step60);
        if (f.hitFlash > 0) f.hitFlash = Math.max(0, f.hitFlash - step60);

        stepFishMotion(f, dtSec, roomNowMs);
        drawCreature(f, roomNowMs);

        const offMargin = f.size * 2.5;
        if (f.tier === 'boss') {
            if (f.dir === 1 && f.x > WORLD_W + offMargin * 0.6) {
                if (f.turnsRemaining > 0) {
                    f.dir = -1;
                    f.heading = Math.PI;
                    f.turnsRemaining--;
                } else if (isAuthoritativeHost()) {
                    addFloatingText(WORLD_W - 180, f.y, `💨 ${f.name} ĐÃ LẶN TRỐN MẤT!`, '#f43f5e', 1.0);
                    fishes.splice(i, 1);
                }
            } else if (f.dir === -1 && f.x < -offMargin * 0.6) {
                if (f.turnsRemaining > 0) {
                    f.dir = 1;
                    f.heading = 0;
                    f.turnsRemaining--;
                } else if (isAuthoritativeHost()) {
                    addFloatingText(180, f.y, `💨 ${f.name} ĐÃ LẶN TRỐN MẤT!`, '#f43f5e', 1.0);
                    fishes.splice(i, 1);
                }
            }
        } else {
            const isOutside =
                f.x < -offMargin || f.x > WORLD_W + offMargin ||
                f.y < -offMargin || f.y > WORLD_H + offMargin;
            const readyToDespawn = f.type === 'drill_crab'
                ? ((f.crabAgeSec || 0) > 15.0)
                : (f.hasEnteredArena || (perfNow - (f.spawnedLocalAt || 0) > 2600));
            if (isOutside && readyToDespawn) {
                fishes.splice(i, 1);
            }
        }
    }

    if (typeof updateAndDrawCapturingFishes === 'function') updateAndDrawCapturingFishes();

    drawAndUpdateLasers(dtMs);
    drawAndUpdateLightningArcs(step60);
    updateAndDrawActiveDrills(dtMs, step60);
    updateAndDrawTimeBombs(dtMs);

    // Cập nhật & va chạm đạn
    for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];

        if (b.isElectric && b.lockedFish && !b.lockedFish.isDead && fishes.includes(b.lockedFish)) {
            const ang = Math.atan2(b.lockedFish.y - b.y, b.lockedFish.x - b.x);
            b.vx = Math.cos(ang) * 25;
            b.vy = Math.sin(ang) * 25;
        }

        b.x += b.vx * step60;
        b.y += b.vy * step60;

        let bounced = false;
        if (b.x <= b.radius) {
            b.x = b.radius;
            b.vx = Math.abs(b.vx);
            bounced = true;
        } else if (b.x >= WORLD_W - b.radius) {
            b.x = WORLD_W - b.radius;
            b.vx = -Math.abs(b.vx);
            bounced = true;
        }

        if (b.y <= b.radius) {
            b.y = b.radius;
            b.vy = Math.abs(b.vy);
            bounced = true;
        } else if (b.y >= WORLD_H - b.radius) {
            b.y = WORLD_H - b.radius;
            b.vy = -Math.abs(b.vy);
            bounced = true;
        }

        if (bounced) {
            b.bounces++;
            if (!b.isRemoteVisual) sound.playBounce();
            if (b.bounces > b.maxBounces) {
                if (!b.isRemoteVisual) {
                    reportLocalBulletToServer(b, []);
                }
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
                        if (!b.isRemoteVisual) sound.playNetHit(b.level);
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

                        const netFishes = [f];
                        for (let k = fishes.length - 1; k >= 0; k--) {
                            const target = fishes[k];
                            if (target.isDead || target === f) continue;
                            const tdx = b.x - target.x;
                            const tdy = b.y - target.y;
                            const aoeR = b.netRadius + target.size * 0.55;
                            if (tdx * tdx + tdy * tdy <= aoeR * aoeR) {
                                target.hitFlash = 5;
                                if (netFishes.length < 4) {
                                    netFishes.push(target);
                                }
                            }
                        }
                        f.hitFlash = 5;

                        if (!b.isRemoteVisual) {
                            const bulletCost = b.wagerCost || b.power;
                            const serverTargets = [];
                            const totalHit = netFishes.length;
                            for (let tIdx = 0; tIdx < totalHit; tIdx++) {
                                const tf = netFishes[tIdx];
                                const entry = buildServerTargetEntry(tf);
                                if (entry) serverTargets.push(entry);
                                const weight = totalHit === 1 ? 1.0 : (tIdx === 0 ? 0.68 : 0.32 / (totalHit - 1));
                                applyVisualDamagePreview(tf, bulletCost * weight);
                            }
                            reportLocalBulletToServer(b, serverTargets);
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

    for (let i = nets.length - 1; i >= 0; i--) {
        const n = nets[i];
        n.radius += (n.maxRadius - n.radius) * Math.min(0.8, 0.25 * step60);
        n.alpha -= 0.048 * step60;
        n.rotation += 0.018 * step60;
        drawNet(n);
        if (n.alpha <= 0) nets.splice(i, 1);
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.radius += (sw.maxRadius - sw.radius) * Math.min(0.7, 0.18 * step60);
        sw.alpha -= 0.045 * step60;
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
            p.x += p.vx * step60;
            p.y += p.vy * step60;
            p.alpha -= p.decay * step60;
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

    drawTurretsAndBottomHUD(perfNow, roomNowMs, activeLockTarget);

    for (let i = teammateVisualCoins.length - 1; i >= 0; i--) {
        const vc = teammateVisualCoins[i];
        if (vc.delay > 0) {
            vc.delay -= step60;
            continue;
        }
        vc.t += vc.speed * step60;
        const t = Math.min(1, vc.t);
        const invT = 1 - t;
        const vx = invT * invT * vc.startX + 2 * invT * t * vc.cpX + t * t * vc.destX;
        const vy = invT * invT * vc.startY + 2 * invT * t * vc.cpY + t * t * vc.destY;
        drawSpinningCoin(vx, vy, 8.5, roomNowMs * 0.018 + vc.spinPhase, true);
        if (vc.t >= 1) teammateVisualCoins.splice(i, 1);
    }

    for (let i = flyingCoins.length - 1; i >= 0; i--) {
        const fc = flyingCoins[i];
        if (fc.delay > 0) {
            fc.delay -= step60;
            continue;
        }
        fc.t += fc.speed * step60;
        const t = Math.min(1, fc.t);
        const invT = 1 - t;
        fc.x = invT * invT * fc.startX + 2 * invT * t * fc.cpX + t * t * cannon.coinBox.coinTargetX;
        fc.y = invT * invT * fc.startY + 2 * invT * t * fc.cpY + t * t * cannon.coinBox.coinTargetY;

        drawSpinningCoin(fc.x, fc.y, 10.5, roomNowMs * 0.018 + fc.spinPhase);

        if (fc.t >= 1) {
            pendingScore = Math.max(0, pendingScore - fc.value);
            recomputeDisplayedWalletScore(true);
            coinBoxPulse = 1.0;
            sound.playCoinCollect();
            flyingCoins.splice(i, 1);
        }
    }

    drawJackpotShow(roomNowMs, dtMs, step60);

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        const ft = floatingTexts[i];
        ft.y -= 1.3 * step60;
        ft.alpha -= 0.026 * step60;
        if (ft.alpha <= 0) {
            floatingTexts.splice(i, 1);
            continue;
        }
        ctx.save();
        ctx.globalAlpha = ft.alpha;
        ctx.font = `900 ${Math.round(17 * ft.scale)}px Orbitron, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
    }

    if (bossWarningBanner.alpha > 0.01) {
        bossWarningBanner.alpha -= 0.008 * step60;
        ctx.save();
        ctx.globalAlpha = Math.min(1, bossWarningBanner.alpha * 1.4);
        const bw = Math.min(600, WORLD_W - 40);
        const bx = (WORLD_W - bw) / 2;
        const by = 64;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        roundRectPath(ctx, bx, by, bw, 48, 12);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = bossWarningBanner.color;
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = '800 13.5px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bossWarningBanner.text, WORLD_W / 2, by + 19);

        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 11px Chakra Petch, sans-serif';
        ctx.fillText(bossWarningBanner.subtext, WORLD_W / 2, by + 36);
        ctx.restore();
    } else if (roomStageState && roomStageState.remainMs > 0 && roomStageState.remainMs <= 5000) {
        const secLeft = Math.max(1, Math.ceil(roomStageState.remainMs / 1000));
        const nextSt = roomStageState.nextStage;
        ctx.save();
        ctx.globalAlpha = 0.85 + Math.sin(roomNowMs * 0.014) * 0.15;
        const pw = 340;
        const px = (WORLD_W - pw) / 2;
        const py = 66;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        roundRectPath(ctx, px, py, pw, 30, 10);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = nextSt.accentColor || '#38bdf8';
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.font = '800 12px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`⏳ SẮP CHUYỂN MÀN: ${nextSt.name} (${secLeft}s)`, WORLD_W / 2, py + 15);
        ctx.restore();
    }

    ctx.restore();
    requestAnimationFrame(gameLoop);
}

// ==========================================
// 12. ĐỒNG BỘ SNAPSHOT ĐẠI DƯƠNG & MODAL PHÒNG 4 NGƯỜI
// ==========================================
function buildHostWorldSnapshot() {
    const nowMs = getRoomServerMs();
    return {
        ms: nowMs,
        lv: oceanLevel,
        exp: Math.round(currentExp),
        list: fishes
            .filter((f) => !f.isDead)
            .map((f) => serializeFishPacket(f, nowMs))
    };
}

function applyRemoteWorldSnapshot(snap, snapTimestampMs = 0) {
    if (!snap || !Array.isArray(snap.list)) return;
    const nowMs = getRoomServerMs();
    const effectiveSnapMs = Number(snap.ms) || Number(snapTimestampMs) || nowMs;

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
        if (!pkt || !pkt.fid) continue;
        aliveIds.add(pkt.fid);
        if (!pkt.at) pkt.at = effectiveSnapMs;

        const existing = byFid.get(pkt.fid);
        if (existing) {
            const pred = computePredictedFishState(pkt, nowMs);
            if (typeof existing.baseX !== 'number') existing.baseX = existing.x;
            const errBx = pred.baseX - existing.baseX;
            const errBy = pred.baseY - existing.baseY;
            if (Math.hypot(errBx, errBy) > 42) {
                existing.baseX = pred.baseX;
                existing.baseY = pred.baseY;
                existing.x = pred.x;
                existing.y = pred.y;
            } else {
                existing.baseX += errBx * 0.58;
                existing.baseY += errBy * 0.58;
            }
            existing.isFreeSwim = pred.isFreeSwim;
            existing.heading = pred.heading;
            existing.turnRate = pred.turnRate;
            existing.dir = pred.dir;
            if (existing.type === 'drill_crab' && typeof pred.crabAgeSec === 'number') {
                existing.crabStartX = pred.crabStartX;
                existing.crabStartY = pred.crabStartY;
                existing.crabAgeSec = typeof existing.crabAgeSec === 'number'
                    ? (existing.crabAgeSec + (pred.crabAgeSec - existing.crabAgeSec) * 0.5)
                    : pred.crabAgeSec;
            }
            existing.speed = pkt.sp || existing.speed;
            existing.maxHp = pkt.mhp || existing.maxHp;
            if (typeof pkt.hp === 'number' && isFinite(pkt.hp)) {
                existing.hp = Math.max(1, Math.min(existing.hp, pkt.hp));
            }
            existing.turnsRemaining = pkt.tr || 0;
            existing.frozenUntilMs = (Number(pkt.fm) || 0) > 0 ? (nowMs + Number(pkt.fm)) : 0;
        } else {
            spawnFishFromNetwork(pkt, true, effectiveSnapMs);
        }
    }

    const localPerf = performance.now();
    for (let i = fishes.length - 1; i >= 0; i--) {
        const f = fishes[i];
        // Xóa cá đã bơi khỏi bàn hoặc đã nổ trên máy Host (trừ cá vừa mới nhận <450ms)
        if (f.fid && !aliveIds.has(f.fid) && (localPerf - (f.spawnedLocalAt || 0) > 450)) {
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
        getLocalAngle: () => cannon.angle,
        onSeatChange: (newSeat) => {
            updateLayout();
            const sp = SEAT_POSITIONS[newSeat] || SEAT_POSITIONS[0];
            cannon.angle = sp.isTop ? Math.PI / 2 : -Math.PI / 2;
        },
        onHostReady: () => {
            if (fishes.length === 0) seedInitialOceanForHost();
        },
        onRoomResetWorld: () => {
            settleAllMidAirLocalBullets();
            fishes.length = 0;
            bullets.length = 0;
            activeLasers.length = 0;
            activeDrills.length = 0;
            activeTimeBombs.length = 0;
            updateLayout();
        },
        onRoomFull: (fullCode) => {
            addFloatingText(WORLD_W / 2, WORLD_H / 2 - 40, `⚠️ PHÒNG ${fullCode} ĐÃ ĐỦ 4/4 NGƯỜI!`, '#f43f5e', 1.1);
        },
        onRequestWorldSnapshot: () => buildHostWorldSnapshot(),
        onWorldSync: (snap, snapMs) => applyRemoteWorldSnapshot(snap, snapMs),
        onRemoteFishSpawn: (pkt) => spawnFishFromNetwork(pkt, false),
        onHostApplyRemoteHits: (pkt) => applyRemoteHitsOnHost(pkt),
        onRemoteFishKill: (pkt) => handleRemoteFishKill(pkt),
        onRemoteServerKills: (kills) => processServerKillsList(kills),
        onRemoteServerHpSync: (hpList) => applyServerHpSync(hpList),
        onServerCombatResolved: (data, localWagerSum) => {
            inFlightWagerCoins = Math.max(0, inFlightWagerCoins - (Number(localWagerSum) || 0));
            if (data && typeof data.coins !== 'undefined' && data.coins !== null) {
                serverVerifiedCoins = clampCoinValue(data.coins);
                deferredRealtimeCoins = null;
            }
            if (data && typeof data.laser_qty === 'number') {
                skillInventory.laser = Math.max(0, Math.round(data.laser_qty));
            }
            if (data && Array.isArray(data.hp_sync)) {
                applyServerHpSync(data.hp_sync);
            }
            if (data && Array.isArray(data.kills)) {
                processServerKillsList(data.kills);
            }
            recomputeDisplayedWalletScore(true);
        },
        onServerCombatError: (_err, localWagerSum) => {
            inFlightWagerCoins = Math.max(0, inFlightWagerCoins - (Number(localWagerSum) || 0));
            recomputeDisplayedWalletScore(true);
            if (window.ArcadeDB) {
                window.ArcadeDB.loadProfile().then((p) => {
                    if (p) {
                        serverVerifiedCoins = clampCoinValue(p.coins);
                        recomputeDisplayedWalletScore(true);
                    }
                }).catch(() => {});
            }
        },
        onRemoteShot: (pkt, peer) => {
            let locked = null;
            if (pkt.el && pkt.tf) {
                locked = fishes.find((f) => f.fid === pkt.tf) || null;
            }
            spawnTurretBullet({
                seatIdx: typeof pkt.s === 'number' ? pkt.s : (peer ? peer.seat : 0),
                angle: pkt.a,
                level: pkt.lv || 5,
                isElectricMode: Boolean(pkt.el),
                lockedFish: locked,
                ownerId: pkt.cid || pkt.u,
                ownerNick: pkt.nick || (peer ? peer.nickname : 'Đồng Đội'),
                isRemoteVisual: true
            });
        },
        onRemoteSkill: (pkt, peer) => {
            const sIdx = typeof pkt.s === 'number' ? pkt.s : (peer ? peer.seat : 0);
            const seatPos = SEAT_POSITIONS[sIdx] || SEAT_POSITIONS[0];
            const actorName = pkt.nick || (peer ? peer.nickname : 'Đồng Đội');
            const nowMs = getRoomServerMs();

            if (pkt.type === 'freeze') {
                sound.playFreezeSkill();
                const freezeUntil = nowMs + (Number(pkt.durMs) || FREEZE_DURATION_MS);
                oceanFreezeVisualUntilMs = freezeUntil;
                applyFreezeChance(pkt.fids || [], freezeUntil);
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
                    lifeMs: 1180,
                    maxLifeMs: 1180,
                    width: KAMEHAMEHA_BEAM_WIDTH,
                    tickAccumMs: 0,
                    ownerId: pkt.cid || pkt.u,
                    ownerNick: actorName,
                    isRemoteVisual: true
                });
            } else if (pkt.type === 'electric') {
                sound.playElectricZap();
                shockwaves.push({
                    x: seatPos.x,
                    y: seatPos.y,
                    radius: 15,
                    maxRadius: 260,
                    color: '#facc15',
                    alpha: 0.9,
                    lineWidth: 6
                });
                addFloatingText(seatPos.x, seatPos.isTop ? 100 : WORLD_H - 95, `⚡ ${actorName}: ĐẠN ĐIỆN 20S!`, '#facc15', 0.9);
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
                    roomStatusText.textContent = `NỐI LẠI ${st.room}...`;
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
                        const tags = `${m.isSelf ? '⭐ Bạn' : ''}${m.isHost ? ' 👑Chủ bàn' : ''}`.trim();
                        html.push(`
                            <div class="seat-card" style="border-color:${window.BancaMultiplayer.SEAT_COLORS[s]}66">
                                <div class="seat-card-label">${sName} ${tags ? '• ' + tags : ''}</div>
                                <div class="seat-card-player">${safeNick} • ${fmtArcadeCoin(m.coins)} XU</div>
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
        }
    });
}

window.onload = async function () {
    serverVerifiedCoins = loadWalletFromStorage();
    recomputeDisplayedWalletScore(false);
    updateLayout();
    lastFramePerfNow = performance.now();
    requestAnimationFrame(gameLoop);

    if (window.ArcadeDB) {
        const profile = await window.ArcadeDB.requireAuth('index.html');
        if (!profile) return;
        serverVerifiedCoins = clampCoinValue(profile.coins);
        recomputeDisplayedWalletScore(true);
        syncSkillInventoryFromProfile(profile, false);
        initFishSpawners();
        await bindMultiplayerRoomUI(profile);

        window.ArcadeDB.subscribeProfile((p, src) => {
            if (src === 'realtime') {
                if (inFlightWagerCoins <= 0) {
                    serverVerifiedCoins = clampCoinValue(p.coins);
                    recomputeDisplayedWalletScore(true);
                    coinBoxPulse = 1.0;
                } else {
                    deferredRealtimeCoins = clampCoinValue(p.coins);
                }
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
        seedInitialOceanForHost();
    }
};
