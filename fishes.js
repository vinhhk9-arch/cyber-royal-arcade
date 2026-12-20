/**
 * MODULE 1: HỆ THỐNG ĐÀN CÁ, 4 ĐẠI BOSS & 3 CÁ ĐẶC BIỆT ĐỒNG BỘ THỜI GIAN MÁY CHỦ (fishes.js v10)
 * - Khung bàn chuẩn cố định 1200x600 trên mọi thiết bị (PC, iPhone, iPad, Android).
 * - Chỉ duy nhất máy Chủ phòng (đã được Postgres xác nhận) sinh cá và phát tọa độ.
 * - Mọi cá bơi theo thời gian thực (delta-time + đồng hồ máy chủ getServerNowMs),
 *   đảm bảo màn hình 30Hz, 60Hz, 120Hz hay 144Hz đều hiển thị cá khớp vị trí nhau.
 */

const WORLD_W = 1200;
const WORLD_H = 600;

const activeDrills = [];
const activeTimeBombs = [];
let nextFishUid = 1;

function getRoomServerMs() {
    return window.BancaMultiplayer ? window.BancaMultiplayer.getServerNowMs() : Date.now();
}

function isAuthoritativeHost() {
    if (!window.BancaMultiplayer) return true;
    return window.BancaMultiplayer.isRoleConfirmed() && window.BancaMultiplayer.isHost();
}

// 1. DANH SÁCH CÁ THƯỜNG, CÁ LỚN & 3 CÁ ĐẶC BIỆT
const FISH_CATALOG = [
    {
        id: 'clown',
        name: 'Cá Hề Nemo',
        tier: 'small',
        size: 19,
        speed: 2.55,
        hp: 25,
        armor: 0.05,
        reward: 15,
        exp: 8,
        primary: '#ff7b00',
        secondary: '#ffffff',
        accent: '#1e293b',
        weight: 19
    },
    {
        id: 'angel',
        name: 'Cá Thần Tiên Neon',
        tier: 'small',
        size: 26,
        speed: 2.15,
        hp: 55,
        armor: 0.08,
        reward: 30,
        exp: 14,
        primary: '#00f2fe',
        secondary: '#3b82f6',
        accent: '#e0f2fe',
        weight: 15
    },
    {
        id: 'puffer',
        name: 'Cá Nóc Gai Đỏ',
        tier: 'medium',
        size: 34,
        speed: 1.72,
        hp: 110,
        armor: 0.12,
        reward: 65,
        exp: 22,
        primary: '#f43f5e',
        secondary: '#fb7185',
        accent: '#fef08a',
        weight: 11
    },
    {
        id: 'drill_crab',
        name: 'BOSS PHỤ: CUA MÁY KHOAN',
        tier: 'special',
        size: 62,
        speed: 1.18,
        hp: 1550,
        armor: 0.25,
        reward: 360,
        exp: 130,
        primary: '#f97316',
        secondary: '#38bdf8',
        accent: '#fef08a',
        weight: 4.2
    },
    {
        id: 'lightning_fish',
        name: 'Lươn Điện Cao Áp',
        tier: 'special',
        size: 50,
        speed: 1.52,
        hp: 620,
        armor: 0.20,
        reward: 220,
        exp: 75,
        primary: '#00f2fe',
        secondary: '#0284c7',
        accent: '#fef08a',
        weight: 7
    },
    {
        id: 'nuke_fish',
        name: 'Cá Bom Hạt Nhân',
        tier: 'special',
        size: 56,
        speed: 1.04,
        hp: 1250,
        armor: 0.30,
        reward: 450,
        exp: 130,
        primary: '#ef4444',
        secondary: '#1e293b',
        accent: '#facc15',
        weight: 2.5
    },
    {
        id: 'manta_gold',
        name: 'Cá Đuối Điện Hoàng Kim',
        tier: 'large',
        size: 54,
        speed: 1.48,
        hp: 220,
        armor: 0.15,
        reward: 120,
        exp: 38,
        primary: '#f59e0b',
        secondary: '#b45309',
        accent: '#fef08a',
        weight: 11
    },
    {
        id: 'swordfish',
        name: 'Cá Kiếm Neon',
        tier: 'large',
        size: 58,
        speed: 2.0,
        hp: 270,
        armor: 0.18,
        reward: 150,
        exp: 45,
        primary: '#06b6d4',
        secondary: '#1d4ed8',
        accent: '#67e8f9',
        weight: 10
    },
    {
        id: 'hammerhead',
        name: 'Cá Mập Đầu Búa',
        tier: 'large',
        size: 64,
        speed: 1.38,
        hp: 340,
        armor: 0.2,
        reward: 190,
        exp: 55,
        primary: '#6366f1',
        secondary: '#312e81',
        accent: '#a5b4fc',
        weight: 9
    },
    {
        id: 'jelly_emperor',
        name: 'Sứa Hoàng Đế Phát Quang',
        tier: 'large',
        size: 56,
        speed: 1.15,
        hp: 390,
        armor: 0.22,
        reward: 220,
        exp: 60,
        primary: '#ec4899',
        secondary: '#831843',
        accent: '#fbcfe8',
        weight: 8
    },
    {
        id: 'jade_turtle',
        name: 'Rùa Giáp Ngọc',
        tier: 'large',
        size: 62,
        speed: 1.08,
        hp: 480,
        armor: 0.28,
        reward: 260,
        exp: 70,
        primary: '#10b981',
        secondary: '#064e3b',
        accent: '#6ee7b7',
        weight: 8
    }
];

// 2. DANH SÁCH 4 ĐẠI BOSS
const BOSS_CATALOG = [
    {
        id: 'boss_kraken',
        name: 'KRAKEN VỰC THẲM',
        tier: 'boss',
        size: 86,
        speed: 0.85,
        hp: 1850,
        armor: 0.25,
        reward: 4500,
        exp: 200,
        primary: '#d946ef',
        secondary: '#581c87',
        accent: '#f0abfc'
    },
    {
        id: 'boss_megalodon',
        name: 'CÁ MẬP BẠO CHÚA MEGALODON',
        tier: 'boss',
        size: 96,
        speed: 0.98,
        hp: 2700,
        armor: 0.28,
        reward: 6800,
        exp: 280,
        primary: '#ef4444',
        secondary: '#7f1d1d',
        accent: '#fca5a5'
    },
    {
        id: 'boss_leviathan_turtle',
        name: 'KIM QUY THẦN THÚ',
        tier: 'boss',
        size: 94,
        speed: 0.75,
        hp: 3800,
        armor: 0.35,
        reward: 10000,
        exp: 360,
        primary: '#f59e0b',
        secondary: '#78350f',
        accent: '#fde047'
    },
    {
        id: 'boss_sea_dragon',
        name: 'HẢI VƯƠNG RỒNG VÀNG',
        tier: 'boss',
        size: 102,
        speed: 1.04,
        hp: 5400,
        armor: 0.32,
        reward: 18000,
        exp: 520,
        primary: '#ffd700',
        secondary: '#991b1b',
        accent: '#fef9c3'
    }
];

// Đồng bộ HP nội bộ & Hệ số thưởng (Multiplier) từ file cấu hình tập trung banca-rtp-config.js
if (window.BANCA_RTP_CONFIG && window.BANCA_RTP_CONFIG.species) {
    const refCost = (window.BANCA_RTP_CONFIG.weapons && window.BANCA_RTP_CONFIG.weapons.referenceBossBulletCost) || 80;
    FISH_CATALOG.forEach((item) => {
        const sc = window.BANCA_RTP_CONFIG.species[item.id];
        if (sc) {
            item.hp = sc.baseHp;
            item.multiplier = sc.multiplier;
            item.directMultiplier = sc.directMultiplier;
            item.blastMultiplier = sc.blastMultiplier || 0;
            item.reward = Math.round(refCost * sc.directMultiplier);
            if (typeof sc.weight === 'number') item.weight = sc.weight;
        }
    });
    BOSS_CATALOG.forEach((item) => {
        const sc = window.BANCA_RTP_CONFIG.species[item.id];
        if (sc) {
            item.hp = sc.baseHp;
            item.multiplier = sc.multiplier;
            item.directMultiplier = sc.directMultiplier;
            item.reward = sc.jackpot || Math.round(refCost * sc.multiplier);
        }
    });
}

// Hằng số giới hạn đàn cá đồng nhất 100% giữa PC & Mobile
const MAX_ACTIVE_LIVE_FISH = 21;
const MAX_TOTAL_FISH = 32;
const SPAWN_FISH_INTERVAL_MS = 700;
const SPAWN_BOSS_INTERVAL_MS = 11000;

function formatFishReward(val) {
    return window.ArcadeCoins
        ? window.ArcadeCoins.format(val, { compactFrom: 10000 })
        : Math.round(Number(val) || 0).toLocaleString('vi-VN');
}

function countActiveBosses() {
    let count = 0;
    for (let i = 0; i < fishes.length; i++) {
        if (fishes[i].tier === 'boss') count++;
    }
    return count;
}

function normalizeAngleRad(a) {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
}

function advanceArcBase(baseX, baseY, heading, turnRate, baseSpeedPx, effDt) {
    const nextHeading = normalizeAngleRad(heading + turnRate * effDt);
    if (Math.abs(turnRate) > 0.0005) {
        const radius = baseSpeedPx / turnRate;
        return {
            baseX: baseX + radius * (Math.sin(nextHeading) - Math.sin(heading)),
            baseY: baseY - radius * (Math.cos(nextHeading) - Math.cos(heading)),
            heading: nextHeading
        };
    }
    return {
        baseX: baseX + Math.cos(heading) * baseSpeedPx * effDt,
        baseY: baseY + Math.sin(heading) * baseSpeedPx * effDt,
        heading: nextHeading
    };
}

function computeFishPoseFromBase(baseX, baseY, heading, speed, waveAmp, waveFreq, waveOffset, isFreeSwim, dir, moveFactor, roomNowMs) {
    const wavePhase = roomNowMs * waveFreq + waveOffset;
    const baseSpeedPx = speed * 60;
    const fwdSpeed = baseSpeedPx * moveFactor;
    const rippleVel = Math.cos(wavePhase) * waveAmp * waveFreq * 1000 * moveFactor;

    if (isFreeSwim) {
        const cosH = Math.cos(heading);
        const sinH = Math.sin(heading);
        const nx = -sinH;
        const ny = cosH;
        const ripple = Math.sin(wavePhase) * waveAmp;
        const x = baseX + nx * ripple;
        const y = baseY + ny * ripple;
        const vx = cosH * fwdSpeed + nx * rippleVel;
        const vy = sinH * fwdSpeed + ny * rippleVel;
        const velAngle = (Math.abs(vx) + Math.abs(vy) > 0.001) ? Math.atan2(vy, vx) : heading;
        return { x, y, vx, vy, velAngle };
    }

    const x = baseX;
    const y = baseY + Math.sin(wavePhase) * waveAmp;
    const vx = fwdSpeed * dir;
    const vy = rippleVel;
    const velAngle = (Math.abs(vx) + Math.abs(vy) > 0.001) ? Math.atan2(vy, vx) : (dir === -1 ? Math.PI : 0);
    return { x, y, vx, vy, velAngle };
}

// Quỹ đạo 3 pha đồng bộ 100% của Boss Phụ Cua Máy Khoan:
// Pha 1 (0..3.6s): Bò từ mép bàn vào khu vực giữa bàn.
// Pha 2 (3.6..14.6s): Đi tuần ngang/vòng số 8 quanh giữa bàn trong 11 giây, xoay tháp khoan trên lưng.
// Pha 3 (>14.6s): Rời giữa bàn và bò thẳng ra khỏi khung hình.
function computeDrillCrabPose(fid, startX, startY, ageSec) {
    const seed = Math.abs(Number(fid) || 1);
    const centerX = 390 + ((seed * 173) % 420); // 390..810 (giữa bàn)
    const centerY = 200 + ((seed * 137) % 200); // 200..400 (giữa bàn)
    const orbitSign = (seed % 2 === 0) ? 1 : -1;
    const enterDur = 3.6;
    const stayDur = 11.0;

    const patrolOffset = (tMid) => ({
        ox: Math.sin(tMid * 0.82 * orbitSign) * 86,
        oy: Math.sin(tMid * 1.64) * 40
    });

    const p0 = patrolOffset(0);
    const entryTargetX = centerX + p0.ox;
    const entryTargetY = centerY + p0.oy;
    const inAngle = Math.atan2(entryTargetY - startY, entryTargetX - startX);
    const exitAngle = inAngle + (((seed % 3) - 1) * 0.38);

    const evalPos = (t) => {
        if (t < enterDur) {
            const u = Math.max(0, t / enterDur);
            const e = 1 - Math.pow(1 - u, 2.15);
            return {
                x: startX + (entryTargetX - startX) * e,
                y: startY + (entryTargetY - startY) * e
            };
        }
        if (t < enterDur + stayDur) {
            const off = patrolOffset(t - enterDur);
            return { x: centerX + off.ox, y: centerY + off.oy };
        }
        const endOff = patrolOffset(stayDur);
        const endX = centerX + endOff.ox;
        const endY = centerY + endOff.oy;
        const tOut = t - (enterDur + stayDur);
        const dist = 62 * tOut + 15 * Math.min(tOut, 3.5) * tOut;
        return {
            x: endX + Math.cos(exitAngle) * dist,
            y: endY + Math.sin(exitAngle) * dist
        };
    };

    const cur = evalPos(ageSec);
    const nxt = evalPos(ageSec + 0.05);
    const vx = (nxt.x - cur.x) / 0.05;
    const vy = (nxt.y - cur.y) / 0.05;
    const velAngle = (Math.abs(vx) + Math.abs(vy) > 0.2) ? Math.atan2(vy, vx) : inAngle;
    return { x: cur.x, y: cur.y, vx, vy, velAngle, dir: Math.cos(velAngle) >= 0 ? 1 : -1 };
}

function stepFishMotion(f, dtSec, roomNowMs) {
    const isFrozen = f.frozenUntilMs > roomNowMs;
    const freezeFactor = isFrozen ? 0.08 : 1.0;
    const stunFactor = f.stunFrames > 0 ? 0.25 : 1.0;
    const bossEnrageBoost = (f.tier === 'boss' && f.hp < f.maxHp * 0.4) ? 1.35 : 1.0;
    const moveFactor = freezeFactor * stunFactor * bossEnrageBoost;
    const effDt = dtSec * moveFactor;

    if (f.type === 'drill_crab') {
        if (typeof f.crabStartX !== 'number') f.crabStartX = typeof f.baseX === 'number' ? f.baseX : f.x;
        if (typeof f.crabStartY !== 'number') f.crabStartY = typeof f.baseY === 'number' ? f.baseY : f.y;
        f.crabAgeSec = (typeof f.crabAgeSec === 'number' ? f.crabAgeSec : 0) + effDt;
        const cp = computeDrillCrabPose(f.fid, f.crabStartX, f.crabStartY, f.crabAgeSec);
        f.baseX = cp.x;
        f.baseY = cp.y;
        f.x = cp.x;
        f.y = cp.y;
        f.vx = cp.vx;
        f.vy = cp.vy;
        f.dir = cp.dir;
        f.heading = cp.velAngle;
        if (typeof f.renderAngle !== 'number') {
            f.renderAngle = cp.velAngle;
        } else {
            const diff = normalizeAngleRad(cp.velAngle - f.renderAngle);
            f.renderAngle = normalizeAngleRad(f.renderAngle + diff * Math.min(1, dtSec * 8));
        }
        if (!f.hasEnteredArena && f.x >= 20 && f.x <= WORLD_W - 20 && f.y >= 20 && f.y <= WORLD_H - 20) {
            f.hasEnteredArena = true;
        }
        return;
    }

    const baseSpeedPx = f.speed * 60;

    if (typeof f.baseX !== 'number') f.baseX = f.x;
    if (typeof f.heading !== 'number') f.heading = f.dir === -1 ? Math.PI : 0;
    if (typeof f.turnRate !== 'number') f.turnRate = 0;

    if (f.isFreeSwim) {
        const next = advanceArcBase(f.baseX, f.baseY, f.heading, f.turnRate, baseSpeedPx, effDt);
        f.baseX = next.baseX;
        f.baseY = next.baseY;
        f.heading = next.heading;
        f.dir = Math.cos(f.heading) >= 0 ? 1 : -1;
    } else {
        f.baseX += baseSpeedPx * effDt * f.dir;
        f.heading = f.dir === -1 ? Math.PI : 0;
    }

    const pose = computeFishPoseFromBase(
        f.baseX, f.baseY, f.heading, f.speed,
        f.waveAmp, f.waveFreq, f.waveOffset,
        Boolean(f.isFreeSwim), f.dir, moveFactor, roomNowMs
    );

    f.x = pose.x;
    f.y = pose.y;
    f.vx = pose.vx;
    f.vy = pose.vy;

    if (typeof f.renderAngle !== 'number') {
        f.renderAngle = pose.velAngle;
    } else {
        const diff = normalizeAngleRad(pose.velAngle - f.renderAngle);
        const blend = Math.min(1, dtSec * 14);
        f.renderAngle = normalizeAngleRad(f.renderAngle + diff * blend);
    }

    if (!f.hasEnteredArena && f.x >= 0 && f.x <= WORLD_W && f.y >= 0 && f.y <= WORLD_H) {
        f.hasEnteredArena = true;
    }
}

function serializeFishPacket(f, nowMs = getRoomServerMs()) {
    const bx = typeof f.baseX === 'number' ? f.baseX : f.x;
    const by = typeof f.baseY === 'number' ? f.baseY : f.y;
    const ang = typeof f.heading === 'number' ? f.heading : (f.dir === -1 ? Math.PI : 0);
    const trt = typeof f.turnRate === 'number' ? f.turnRate : 0;
    return {
        fid: f.fid,
        boss: f.tier === 'boss' ? 1 : 0,
        idx: f.catIdx || 0,
        x: Number(bx.toFixed(1)),
        by: Number(by.toFixed(1)),
        d: f.dir,
        fs: f.isFreeSwim ? 1 : 0,
        ang: Number(ang.toFixed(4)),
        trt: Number(trt.toFixed(4)),
        sp: Number(f.speed.toFixed(3)),
        hp: Math.max(1, Math.round(f.hp)),
        mhp: Math.round(f.maxHp),
        rw: f.reward,
        exp: f.exp,
        wa: Number(f.waveAmp.toFixed(1)),
        wf: Number(f.waveFreq.toFixed(5)),
        wo: Number(f.waveOffset.toFixed(3)),
        tr: f.turnsRemaining || 0,
        fm: f.frozenUntilMs > nowMs ? Math.round(f.frozenUntilMs - nowMs) : 0,
        ...(f.type === 'drill_crab' ? {
            ca: Number((f.crabAgeSec || 0).toFixed(3)),
            sx: Number((typeof f.crabStartX === 'number' ? f.crabStartX : bx).toFixed(1)),
            sy: Number((typeof f.crabStartY === 'number' ? f.crabStartY : by).toFixed(1))
        } : {}),
        at: nowMs
    };
}

function computePredictedFishState(pkt, nowMs) {
    const sentAt = Number(pkt.at) || nowMs;
    const elapsedSec = Math.max(0, Math.min(2.8, (nowMs - sentAt) / 1000));
    const freezeMul = (Number(pkt.fm) || 0) > 0 ? 0.08 : 1.0;
    const enrageMul = (pkt.boss === 1 && pkt.hp < pkt.mhp * 0.4) ? 1.35 : 1.0;
    const moveFactor = freezeMul * enrageMul;
    const effDt = elapsedSec * moveFactor;

    const catalogItem = pkt.boss === 1 ? null : FISH_CATALOG[(pkt.idx || 0) % FISH_CATALOG.length];
    if (catalogItem && catalogItem.id === 'drill_crab') {
        const sx = typeof pkt.sx === 'number' ? pkt.sx : (Number(pkt.x) || 0);
        const sy = typeof pkt.sy === 'number' ? pkt.sy : (Number(pkt.by) || WORLD_H / 2);
        const crabAgeSec = (Number(pkt.ca) || 0) + effDt;
        const cp = computeDrillCrabPose(pkt.fid, sx, sy, crabAgeSec);
        return {
            baseX: cp.x,
            baseY: cp.y,
            heading: cp.velAngle,
            turnRate: 0,
            isFreeSwim: true,
            dir: cp.dir,
            x: cp.x,
            y: cp.y,
            vx: cp.vx,
            vy: cp.vy,
            velAngle: cp.velAngle,
            crabAgeSec,
            crabStartX: sx,
            crabStartY: sy
        };
    }

    const speed = Number(pkt.sp) || 1.2;
    const dir = Number(pkt.d) === -1 ? -1 : 1;
    const isFreeSwim = pkt.fs === 1 && pkt.boss !== 1;
    const startBaseX = Number(pkt.x) || 0;
    const startBaseY = Number(pkt.by) || (WORLD_H / 2);
    const startHeading = typeof pkt.ang === 'number' ? pkt.ang : (dir === -1 ? Math.PI : 0);
    const turnRate = isFreeSwim ? (Number(pkt.trt) || 0) : 0;

    let baseX = startBaseX;
    let baseY = startBaseY;
    let heading = startHeading;

    if (isFreeSwim) {
        const next = advanceArcBase(startBaseX, startBaseY, startHeading, turnRate, speed * 60, effDt);
        baseX = next.baseX;
        baseY = next.baseY;
        heading = next.heading;
    } else {
        baseX = startBaseX + (speed * 60 * effDt) * dir;
        heading = dir === -1 ? Math.PI : 0;
    }

    const wa = Number(pkt.wa) || 12;
    const wf = Number(pkt.wf) || 0.002;
    const wo = Number(pkt.wo) || 0;
    const pose = computeFishPoseFromBase(
        baseX, baseY, heading, speed, wa, wf, wo, isFreeSwim,
        isFreeSwim ? (Math.cos(heading) >= 0 ? 1 : -1) : dir,
        moveFactor, nowMs
    );

    return {
        baseX,
        baseY,
        heading,
        turnRate,
        isFreeSwim,
        dir: isFreeSwim ? (Math.cos(heading) >= 0 ? 1 : -1) : dir,
        x: pose.x,
        y: pose.y,
        vx: pose.vx,
        vy: pose.vy,
        velAngle: pose.velAngle
    };
}

function computePredictedFishX(pkt, nowMs) {
    return computePredictedFishState(pkt, nowMs).x;
}

function spawnFishFromNetwork(pkt, silentBossBanner = false, snapTimestampMs = 0) {
    if (!pkt || !pkt.fid) return null;
    const nowMs = getRoomServerMs();
    if (!pkt.at && snapTimestampMs) pkt.at = snapTimestampMs;

    for (let i = 0; i < fishes.length; i++) {
        if (fishes[i].fid === pkt.fid) return fishes[i];
    }
    if (pkt.fid >= nextFishUid) nextFishUid = pkt.fid + 1;

    const pred = computePredictedFishState(pkt, nowMs);
    const frozenUntilMs = (Number(pkt.fm) || 0) > 0 ? (nowMs + Number(pkt.fm)) : 0;
    const inArena = pred.x >= 0 && pred.x <= WORLD_W && pred.y >= 0 && pred.y <= WORLD_H;

    if (pkt.boss === 1) {
        const chosen = BOSS_CATALOG[(pkt.idx || 0) % BOSS_CATALOG.length];
        const formattedReward = formatFishReward(pkt.rw || chosen.reward);
        const bossObj = {
            fid: pkt.fid,
            catIdx: pkt.idx || 0,
            type: chosen.id,
            name: chosen.name,
            tier: 'boss',
            x: pred.x,
            y: pred.y,
            baseX: pred.baseX,
            baseY: pred.baseY,
            dir: pred.dir,
            heading: pred.heading,
            turnRate: 0,
            isFreeSwim: false,
            vx: pred.vx,
            vy: pred.vy,
            renderAngle: pred.velAngle,
            hasEnteredArena: inArena,
            size: chosen.size,
            speed: pkt.sp || chosen.speed,
            hp: pkt.hp,
            maxHp: pkt.mhp,
            armor: chosen.armor || 0.3,
            reward: pkt.rw || chosen.reward,
            rewardFormatted: formattedReward,
            bossTagText: `👑 ${chosen.name}`,
            exp: pkt.exp || chosen.exp,
            primary: chosen.primary,
            secondary: chosen.secondary,
            accent: chosen.accent,
            waveAmp: pkt.wa,
            waveFreq: pkt.wf,
            waveOffset: pkt.wo,
            hitFlash: 0,
            stunFrames: 0,
            frozenUntilMs,
            turnsRemaining: typeof pkt.tr === 'number' ? pkt.tr : 2,
            spawnedLocalAt: performance.now(),
            isDead: false,
            lastHitBy: null,
            lastHitNick: ''
        };
        fishes.push(bossObj);
        if (!silentBossBanner) {
            sound.playBossSpawn();
            bossWarningBanner = {
                alpha: 1.0,
                text: `⚠️ ĐẠI BOSS XUẤT HIỆN: ${chosen.name} ⚠️`,
                subtext: `THƯỞNG NGẪU NHIÊN THEO MỨC ĐẠN • ĐỈNH KHUNG NỔ MƯA XU TRÀN BÀN!`,
                color: chosen.primary
            };
        }
        return bossObj;
    }

    const chosen = FISH_CATALOG[(pkt.idx || 0) % FISH_CATALOG.length];
    const scaledReward = pkt.rw || chosen.reward;
    const fishObj = {
        fid: pkt.fid,
        catIdx: pkt.idx || 0,
        type: chosen.id,
        name: chosen.name,
        tier: chosen.tier,
        x: pred.x,
        y: pred.y,
        baseX: pred.baseX,
        baseY: pred.baseY,
        dir: pred.dir,
        heading: pred.heading,
        turnRate: pred.turnRate,
        isFreeSwim: pred.isFreeSwim,
        vx: pred.vx,
        vy: pred.vy,
        renderAngle: pred.velAngle,
        hasEnteredArena: inArena,
        size: chosen.size,
        speed: pkt.sp || chosen.speed,
        hp: pkt.hp,
        maxHp: pkt.mhp,
        armor: chosen.armor || 0.1,
        reward: scaledReward,
        rewardFormatted: formatFishReward(scaledReward),
        specialTag: chosen.tier === 'special'
            ? (chosen.id === 'drill_crab' ? '🦀 BOSS PHỤ • CUA MÁY KHOAN' : `★ ${chosen.name.toUpperCase()} ★`)
            : '',
        crabAgeSec: pred.crabAgeSec || 0,
        crabStartX: typeof pred.crabStartX === 'number' ? pred.crabStartX : pred.baseX,
        crabStartY: typeof pred.crabStartY === 'number' ? pred.crabStartY : pred.baseY,
        exp: pkt.exp || chosen.exp,
        primary: chosen.primary,
        secondary: chosen.secondary,
        accent: chosen.accent,
        waveAmp: pkt.wa,
        waveFreq: pkt.wf,
        waveOffset: pkt.wo,
        hitFlash: 0,
        stunFrames: 0,
        frozenUntilMs,
        turnsRemaining: 0,
        spawnedLocalAt: performance.now(),
        isDead: false,
        lastHitBy: null,
        lastHitNick: ''
    };
    fishes.push(fishObj);
    return fishObj;
}

function reconstructFishStubFromKillPacket(pkt) {
    if (pkt.boss === 1) {
        const chosen = BOSS_CATALOG[(pkt.idx || 0) % BOSS_CATALOG.length];
        const rw = pkt.reward || chosen.reward;
        return {
            fid: pkt.fid,
            type: chosen.id,
            name: chosen.name,
            tier: 'boss',
            x: typeof pkt.x === 'number' ? pkt.x : WORLD_W / 2,
            y: typeof pkt.y === 'number' ? pkt.y : WORLD_H / 2,
            size: chosen.size,
            reward: rw,
            rewardFormatted: formatFishReward(rw),
            exp: pkt.exp || chosen.exp,
            primary: chosen.primary
        };
    }
    const chosen = FISH_CATALOG[(pkt.idx || 0) % FISH_CATALOG.length];
    const rw = pkt.reward || chosen.reward;
    return {
        fid: pkt.fid,
        type: chosen.id,
        name: chosen.name,
        tier: chosen.tier,
        x: typeof pkt.x === 'number' ? pkt.x : WORLD_W / 2,
        y: typeof pkt.y === 'number' ? pkt.y : WORLD_H / 2,
        size: chosen.size,
        reward: rw,
        rewardFormatted: formatFishReward(rw),
        exp: pkt.exp || chosen.exp,
        primary: chosen.primary
    };
}

function pickFreeSwimSpawn(size, tier, spreadAcrossScreen = false) {
    const margin = size * 1.95;
    let startX;
    let startY;
    let heading;

    if (spreadAcrossScreen) {
        startX = 110 + Math.random() * (WORLD_W - 220);
        startY = 100 + Math.random() * (WORLD_H - 200);
        heading = normalizeAngleRad((Math.random() * 2 - 1) * Math.PI);
    } else {
        // Phân bổ 4 cạnh (trái 28%, phải 28%, trên 14%, dưới 14%) và 4 góc (16%)
        const r = Math.random();
        if (r < 0.28) {
            startX = -margin;
            startY = 95 + Math.random() * (WORLD_H - 190);
        } else if (r < 0.56) {
            startX = WORLD_W + margin;
            startY = 95 + Math.random() * (WORLD_H - 190);
        } else if (r < 0.70) {
            startX = 140 + Math.random() * (WORLD_W - 280);
            startY = -margin;
        } else if (r < 0.84) {
            startX = 140 + Math.random() * (WORLD_W - 280);
            startY = WORLD_H + margin;
        } else {
            const corner = Math.floor(Math.random() * 4);
            const cOff = margin * 0.72;
            if (corner === 0) { startX = -cOff; startY = -cOff; }
            else if (corner === 1) { startX = WORLD_W + cOff; startY = -cOff; }
            else if (corner === 2) { startX = -cOff; startY = WORLD_H + cOff; }
            else { startX = WORLD_W + cOff; startY = WORLD_H + cOff; }
        }

        // Luôn hướng vào vùng trung tâm để cả 4 trụ súng đều dễ bắn
        const targetX = 250 + Math.random() * (WORLD_W - 500);
        const targetY = 145 + Math.random() * (WORLD_H - 290);
        heading = normalizeAngleRad(Math.atan2(targetY - startY, targetX - startX) + (Math.random() - 0.5) * 0.2);
    }

    const maxTurn = (tier === 'large' || tier === 'special') ? 0.085 : 0.145;
    const turnRate = Number(((Math.random() * 2 - 1) * maxTurn).toFixed(4));
    return { startX, startY, heading, turnRate };
}

function spawnRegularOrLargeFish(spreadAcrossScreen = false) {
    if (!isAuthoritativeHost()) return;
    if (document.hidden) return;

    const nowMs = getRoomServerMs();
    let liveFish = 0;
    for (let i = 0; i < fishes.length; i++) {
        if (!(fishes[i].frozenUntilMs > nowMs)) liveFish++;
    }
    if (liveFish >= MAX_ACTIVE_LIVE_FISH || fishes.length >= MAX_TOTAL_FISH) return;

    const totalWeight = FISH_CATALOG.reduce((acc, f) => acc + f.weight, 0);
    let rand = Math.random() * totalWeight;
    let chosen = FISH_CATALOG[0];
    let chosenIdx = 0;
    for (let i = 0; i < FISH_CATALOG.length; i++) {
        const item = FISH_CATALOG[i];
        if (rand < item.weight) {
            chosen = item;
            chosenIdx = i;
            break;
        }
        rand -= item.weight;
    }

    const spawn = pickFreeSwimSpawn(chosen.size, chosen.tier, spreadAcrossScreen);
    // Độ khó & máu cá chuẩn hóa theo bảng cấu hình Server để đồng bộ 100% với Server
    const scaledReward = chosen.reward;
    const scaledHp = Math.round(chosen.hp);
    const speedVal = Number((chosen.speed * (0.92 + Math.random() * 0.22)).toFixed(3));
    const waveAmp = chosen.tier === 'large' || chosen.tier === 'special' ? (8 + Math.random() * 10) : (10 + Math.random() * 13);
    const waveFreq = 0.0018 + Math.random() * 0.0013;
    const waveOffset = Math.random() * Math.PI * 2;
    const dir = Math.cos(spawn.heading) >= 0 ? 1 : -1;
    const isDrillCrab = chosen.id === 'drill_crab';
    const initCrabAge = isDrillCrab ? (spreadAcrossScreen ? 4.2 : 0) : 0;
    const pose = isDrillCrab
        ? computeDrillCrabPose(nextFishUid, spawn.startX, spawn.startY, initCrabAge)
        : computeFishPoseFromBase(
            spawn.startX, spawn.startY, spawn.heading, speedVal,
            waveAmp, waveFreq, waveOffset, true, dir, 1.0, nowMs
        );

    const newFish = {
        fid: nextFishUid++,
        catIdx: chosenIdx,
        type: chosen.id,
        name: chosen.name,
        tier: chosen.tier,
        x: pose.x,
        y: pose.y,
        baseX: isDrillCrab ? pose.x : spawn.startX,
        baseY: isDrillCrab ? pose.y : spawn.startY,
        crabStartX: spawn.startX,
        crabStartY: spawn.startY,
        crabAgeSec: initCrabAge,
        dir: isDrillCrab ? pose.dir : dir,
        heading: isDrillCrab ? pose.velAngle : spawn.heading,
        turnRate: isDrillCrab ? 0 : spawn.turnRate,
        isFreeSwim: true,
        vx: pose.vx,
        vy: pose.vy,
        renderAngle: pose.velAngle,
        hasEnteredArena: Boolean(spreadAcrossScreen),
        size: chosen.size,
        speed: speedVal,
        hp: scaledHp,
        maxHp: scaledHp,
        armor: chosen.armor || 0.1,
        reward: scaledReward,
        rewardFormatted: formatFishReward(scaledReward),
        specialTag: chosen.tier === 'special'
            ? (isDrillCrab ? '🦀 BOSS PHỤ • CUA MÁY KHOAN' : `★ ${chosen.name.toUpperCase()} ★`)
            : '',
        exp: chosen.exp,
        primary: chosen.primary,
        secondary: chosen.secondary,
        accent: chosen.accent,
        waveAmp,
        waveFreq,
        waveOffset,
        hitFlash: 0,
        stunFrames: 0,
        frozenUntilMs: 0,
        turnsRemaining: 0,
        spawnedLocalAt: performance.now(),
        isDead: false,
        lastHitBy: null,
        lastHitNick: ''
    };
    fishes.push(newFish);
    if (!spreadAcrossScreen && window.BancaMultiplayer) {
        window.BancaMultiplayer.broadcastFishSpawn(serializeFishPacket(newFish, nowMs));
    }
}

function spawnBoss(forceSpecificIndex = null, fromHostRequest = false, customStartX = null) {
    if (!isAuthoritativeHost() && !fromHostRequest) {
        if (window.BancaMultiplayer && window.BancaMultiplayer.requestSpawnBoss()) {
            addFloatingText(WORLD_W / 2, 115, '📡 ĐÃ GỬI LỆNH TRIỆU HỒI ĐẠI BOSS!', '#38bdf8', 0.95);
        }
        return null;
    }

    if (countActiveBosses() >= 4) {
        addFloatingText(WORLD_W / 2, 115, 'ĐÃ CÓ TỐI ĐA 4 ĐẠI BOSS TRÊN BÀN!', '#fbbf24', 1.0);
        return null;
    }

    const chosenIdx = forceSpecificIndex !== null
        ? (forceSpecificIndex % BOSS_CATALOG.length)
        : Math.floor(Math.random() * BOSS_CATALOG.length);
    const chosen = BOSS_CATALOG[chosenIdx];

    const fromLeft = Math.random() < 0.5;
    const margin = chosen.size * 2.0;
    const yPos = 135 + Math.random() * (WORLD_H - 280);
    const startX = customStartX !== null ? customStartX : (fromLeft ? -margin : WORLD_W + margin);
    const dir = fromLeft ? 1 : -1;
    const heading = dir === 1 ? 0 : Math.PI;
    const scaledHp = Math.round(chosen.hp);
    const scaledReward = Math.round(chosen.reward);
    const formattedReward = formatFishReward(scaledReward);
    const nowMs = getRoomServerMs();
    const isDragon = chosen.id === 'boss_sea_dragon';
    // Hải Vương Rồng Vàng lượn đường chữ S uyển chuyển, rộng & oai phong hơn hẳn các Boss khác
    const waveAmp = isDragon ? (50 + Math.random() * 12) : (16 + Math.random() * 12);
    const waveFreq = isDragon ? 0.00115 : 0.0014;
    const waveOffset = Math.random() * Math.PI * 2;
    const pose = computeFishPoseFromBase(
        startX, yPos, heading, chosen.speed,
        waveAmp, waveFreq, waveOffset, false, dir, 1.0, nowMs
    );

    const newBoss = {
        fid: nextFishUid++,
        catIdx: chosenIdx,
        type: chosen.id,
        name: chosen.name,
        tier: 'boss',
        x: pose.x,
        y: pose.y,
        baseX: startX,
        baseY: yPos,
        dir,
        heading,
        turnRate: 0,
        isFreeSwim: false,
        vx: pose.vx,
        vy: pose.vy,
        renderAngle: pose.velAngle,
        hasEnteredArena: customStartX !== null,
        size: chosen.size,
        speed: chosen.speed,
        hp: scaledHp,
        maxHp: scaledHp,
        armor: chosen.armor || 0.3,
        reward: scaledReward,
        rewardFormatted: formattedReward,
        bossTagText: `👑 ${chosen.name}`,
        exp: chosen.exp,
        primary: chosen.primary,
        secondary: chosen.secondary,
        accent: chosen.accent,
        waveAmp,
        waveFreq,
        waveOffset,
        hitFlash: 0,
        stunFrames: 0,
        frozenUntilMs: 0,
        turnsRemaining: 2,
        spawnedLocalAt: performance.now(),
        isDead: false,
        lastHitBy: null,
        lastHitNick: ''
    };
    fishes.push(newBoss);

    if (customStartX === null) {
        sound.playBossSpawn();
        bossWarningBanner = {
            alpha: 1.0,
            text: `⚠️ ĐẠI BOSS XUẤT HIỆN: ${chosen.name} ⚠️`,
            subtext: `THƯỞNG NGẪU NHIÊN THEO MỨC ĐẠN • ĐỈNH KHUNG NỔ MƯA XU TRÀN BÀN!`,
            color: chosen.primary
        };
    }

    if (customStartX === null && window.BancaMultiplayer) {
        window.BancaMultiplayer.broadcastFishSpawn(serializeFishPacket(newBoss, nowMs));
    }
    return newBoss;
}

function seedInitialOceanForHost() {
    if (!isAuthoritativeHost()) return;
    if (fishes.length > 0) return;
    for (let i = 0; i < 15; i++) {
        spawnRegularOrLargeFish(true);
    }
    if (countActiveBosses() === 0) {
        spawnBoss(0, true, WORLD_W * 0.30);
        spawnBoss(3, true, WORLD_W * 0.70);
    }
    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.pushWorldStateOverWs();
    }
}

let stageFormationActiveUntilMs = 0;
let stageFormationTimers = [];

function clearPendingFormationTimers() {
    for (let i = 0; i < stageFormationTimers.length; i++) {
        clearTimeout(stageFormationTimers[i]);
    }
    stageFormationTimers = [];
}

// Khi chuyển màn: đẩy cá thường cũ bơi nhanh ra khỏi khung (giữ nguyên Đại Boss & Boss Phụ Cua Máy Khoan đang tuần giữa bàn)
function beginStageTransitionFishClear(roomNowMs = getRoomServerMs()) {
    for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        if (!f || f.isDead || f.tier === 'boss' || f.type === 'drill_crab') continue;
        f.turnRate = 0;
        f.waveAmp = 0;
        f.hasEnteredArena = true;
        f.speed = Math.max((f.speed || 1.5) * 2.7, 5.4);
        f.frozenUntilMs = 0;
        f.stunFrames = 0;
    }
    stageFormationActiveUntilMs = Math.max(stageFormationActiveUntilMs, roomNowMs + 5600);
}

function spawnFormationFish(speciesId, x, y, heading, speed, waveAmp, waveFreq, nowMs) {
    const chosen = FISH_CATALOG.find((c) => c.id === speciesId) || FISH_CATALOG[0];
    if (!chosen) return null;
    const isSpecial = chosen.tier === 'special';
    const scaledReward = chosen.reward;
    const scaledMaxHp = chosen.hp;
    const dir = Math.cos(heading) >= 0 ? 1 : -1;
    const waveOffset = Math.random() * Math.PI * 2;
    const pose = computeFishPoseFromBase(x, y, heading, speed, waveAmp, waveFreq, waveOffset, true, dir, 1.0, nowMs);

    const newFish = {
        fid: nextFishUid++,
        uid: nextFishUid,
        type: chosen.id,
        name: chosen.name,
        tier: chosen.tier,
        size: chosen.size,
        speed,
        hp: scaledMaxHp,
        maxHp: scaledMaxHp,
        armor: chosen.armor,
        reward: scaledReward,
        rewardFormatted: formatFishReward(scaledReward),
        exp: chosen.exp,
        primary: chosen.primary,
        secondary: chosen.secondary,
        accent: chosen.accent,
        dir,
        isFreeSwim: true,
        heading,
        turnRate: 0,
        renderAngle: pose.velAngle,
        baseX: x,
        baseY: y,
        x: pose.x,
        y: pose.y,
        vx: pose.vx,
        vy: pose.vy,
        hasEnteredArena: false,
        waveAmp,
        waveFreq,
        waveOffset,
        hitFlash: 0,
        stunFrames: 0,
        frozenUntilMs: 0,
        isDead: false,
        spawnedLocalAt: performance.now(),
        specialTag: isSpecial
            ? (chosen.id === 'drill_crab' ? '🦀 BOSS PHỤ • CUA MÁY KHOAN' : (chosen.id === 'lightning_fish' ? '⚡ LƯƠN ĐIỆN CAO ÁP' : '☢️ BOM TOÀN BÀN'))
            : ''
    };
    fishes.push(newFish);
    if (window.BancaMultiplayer) {
        window.BancaMultiplayer.broadcastFishSpawn(serializeFishPacket(newFish, nowMs));
    }
    return newFish;
}

// Đợt "Cá Ra Trận" đồng bộ 4 máy ngay sau khi sóng chuyển màn quét qua (chỉ máy chủ phòng gọi)
function triggerStageFormationWave(stage, roomNowMs = getRoomServerMs()) {
    if (!isAuthoritativeHost()) return;
    clearPendingFormationTimers();
    stageFormationActiveUntilMs = Math.max(stageFormationActiveUntilMs, roomNowMs + 6000);

    const formation = (stage && stage.formation) || 'parallel_lanes';
    const spawnBatch = (fn, delayMs) => {
        const tid = setTimeout(() => {
            if (document.hidden || window.arcadeIsPortraitLocked || !isAuthoritativeHost()) return;
            fn(getRoomServerMs());
        }, delayMs);
        stageFormationTimers.push(tid);
    };

    if (formation === 'v_assault') {
        // Màn 2 (Hải Vực Dung Nham): Đội hình mũi tên chữ V 2 cánh + áp tải cá lớn
        for (let wave = 0; wave < 3; wave++) {
            spawnBatch((nowMs) => {
                const leadIds = ['swordfish', 'hammerhead', 'manta_gold'];
                const wingIds = ['clown', 'angel', 'puffer'];
                const cy = 220 + wave * 80;
                // Mũi tên trái -> phải
                spawnFormationFish(leadIds[wave % leadIds.length], -55, cy, 0, 2.15, 0, 0.002, nowMs);
                for (let k = 1; k <= 3; k++) {
                    const spId = wingIds[(wave + k) % wingIds.length];
                    spawnFormationFish(spId, -55 - k * 46, cy - k * 36, 0, 2.15, 0, 0.002, nowMs);
                    spawnFormationFish(spId, -55 - k * 46, cy + k * 36, 0, 2.15, 0, 0.002, nowMs);
                }
                // Cánh phụ đối diện phải -> trái
                spawnFormationFish(wingIds[wave % wingIds.length], WORLD_W + 55, WORLD_H - cy, Math.PI, 2.25, 10, 0.003, nowMs);
                spawnFormationFish(wingIds[(wave + 1) % wingIds.length], WORLD_W + 105, WORLD_H - cy - 38, Math.PI, 2.25, 10, 0.003, nowMs);
                spawnFormationFish(wingIds[(wave + 1) % wingIds.length], WORLD_W + 105, WORLD_H - cy + 38, Math.PI, 2.25, 10, 0.003, nowMs);
            }, 1250 + wave * 1250);
        }
        // Gọi Boss đặc trưng màn Dung Nham (Megalodon / Hải Vương Rồng Vàng) nếu bàn chưa đông Boss
        spawnBatch(() => {
            if (countActiveBosses() < 2) {
                const pool = (stage && Array.isArray(stage.bossIds) && stage.bossIds.length) ? stage.bossIds : [1, 3];
                const pick = pool[Math.floor(Math.random() * pool.length)];
                spawnBoss(pick, true);
            }
        }, 4200);
    } else {
        // Màn 1 (Vịnh San Hô): 2 hàng ngang song song trái->phải + hàng giữa ngược chiều phải->trái
        for (let wave = 0; wave < 3; wave++) {
            spawnBatch((nowMs) => {
                const topRow = ['clown', 'angel', 'puffer'];
                const midRow = ['manta_gold', 'jade_turtle', 'jelly_emperor'];
                for (let k = 0; k < 4; k++) {
                    const id1 = topRow[(wave + k) % topRow.length];
                    spawnFormationFish(id1, -45 - k * 56, 130 + wave * 18, 0, 2.2, 8, 0.003, nowMs);
                    spawnFormationFish(id1, -45 - k * 56, 470 - wave * 18, 0, 2.2, 8, 0.003, nowMs);
                }
                const midId = midRow[wave % midRow.length];
                spawnFormationFish(midId, WORLD_W + 65, 300, Math.PI, 1.75, 14, 0.0025, nowMs);
                spawnFormationFish('angel', WORLD_W + 125, 252, Math.PI, 1.75, 14, 0.0025, nowMs);
                spawnFormationFish('angel', WORLD_W + 125, 348, Math.PI, 1.75, 14, 0.0025, nowMs);
            }, 1250 + wave * 1250);
        }
    }
}

let fishSpawnersStarted = false;
function initFishSpawners() {
    if (fishSpawnersStarted) return;
    fishSpawnersStarted = true;

    setInterval(() => {
        if (!document.hidden && !window.arcadeIsPortraitLocked && isAuthoritativeHost()) {
            if (getRoomServerMs() < stageFormationActiveUntilMs) return;
            spawnRegularOrLargeFish(false);
        }
    }, SPAWN_FISH_INTERVAL_MS);

    setInterval(() => {
        if (!document.hidden && !window.arcadeIsPortraitLocked && isAuthoritativeHost() && countActiveBosses() < 3) {
            const st = typeof getActiveStageConfig === 'function' ? getActiveStageConfig() : null;
            if (st && Array.isArray(st.bossIds) && st.bossIds.length > 0 && Math.random() < 0.7) {
                const pick = st.bossIds[Math.floor(Math.random() * st.bossIds.length)];
                spawnBoss(pick);
            } else {
                spawnBoss();
            }
        }
    }, SPAWN_BOSS_INTERVAL_MS);
}

// =========================================================
// 4. CƠ CHẾ KÍCH HOẠT CỦA 3 LOÀI CÁ ĐẶC BIỆT (SERVER-AUTHORITATIVE BLAST)
// =========================================================
function sendSpecialBlastToServer(parentFid, hitTargets) {
    if (!parentFid || !Array.isArray(hitTargets) || hitTargets.length === 0) return;
    if (!window.BancaMultiplayer) return;
    const lv = (typeof cannon === 'object' && cannon && cannon.level) ? cannon.level : 5;
    window.BancaMultiplayer.queueServerCombatEvent({
        kind: 'special_blast',
        parentFid,
        lv,
        targets: hitTargets.slice(0, 8)
    }, true);
}

function triggerSpecialFishMechanic(fish, ownerId = null, ownerNick = '') {
    const myCid = window.BancaMultiplayer ? window.BancaMultiplayer.getMyClientId() : 'local';
    // Chỉ đúng người hạ gục cá đặc biệt mới gửi danh sách mục tiêu nổ lan lên Server để Server xét thưởng từ blast_budget
    const ownsDamage = Boolean(fish && fish.fid) && (!ownerId || ownerId === myCid);

    if (fish.type === 'drill_crab') {
        sound.playLaserBlast();
        screenShake = Math.max(screenShake, 10);

        const bossTarget = getLockedTarget();
        const aimAngle = bossTarget
            ? Math.atan2(bossTarget.y - fish.y, bossTarget.x - fish.x)
            : Math.atan2(WORLD_H / 2 - fish.y, WORLD_W / 2 - fish.x);

        const speed = 21;
        activeDrills.push({
            parentFid: fish.fid,
            x: fish.x,
            y: fish.y,
            vx: Math.cos(aimAngle) * speed,
            vy: Math.sin(aimAngle) * speed,
            angle: aimAngle,
            radius: 22,
            lifeMs: 4000,
            tickAccumMs: 0,
            trail: [],
            ownerId,
            ownerNick,
            ownsDamage,
            struckMap: new Map(),
            blastSent: false
        });

        addFloatingText(fish.x, fish.y - 25, '🦀 PHÓNG MŨI KHOAN CƠ KHÍ!', '#38bdf8', 1.15);

    } else if (fish.type === 'lightning_fish') {
        sound.playElectricZap();
        screenShake = Math.max(screenShake, 11);

        shockwaves.push({
            x: fish.x,
            y: fish.y,
            radius: 15,
            maxRadius: 300,
            color: '#00f2fe',
            alpha: 0.95,
            lineWidth: 5
        });

        let struckCount = 0;
        const maxChainDistSq = 400 * 400;
        let prevX = fish.x;
        let prevY = fish.y;
        const blastTargets = [];

        for (let i = fishes.length - 1; i >= 0; i--) {
            const target = fishes[i];
            if (target.isDead || target === fish) continue;

            const dx = target.x - fish.x;
            const dy = target.y - fish.y;
            if (dx * dx + dy * dy <= maxChainDistSq) {
                target.hitFlash = 8;
                target.stunFrames = 75;
                target.hp = Math.max(1, target.hp - 60);
                if (target.fid) {
                    blastTargets.push({
                        fid: target.fid,
                        boss: target.tier === 'boss' ? 1 : 0,
                        idx: target.catIdx || 0
                    });
                }

                lightningArcs.push({
                    x1: prevX,
                    y1: prevY,
                    x2: target.x,
                    y2: target.y,
                    life: 16
                });

                prevX = target.x;
                prevY = target.y;
                struckCount++;
                if (struckCount >= 8) break;
            }
        }

        if (ownsDamage && blastTargets.length > 0) {
            sendSpecialBlastToServer(fish.fid, blastTargets);
        }

        addFloatingText(fish.x, fish.y - 25, `⚡ LƯƠN ĐIỆN PHÓNG SÉT (${struckCount} MỤC TIÊU)!`, '#facc15', 1.15);

    } else if (fish.type === 'nuke_fish') {
        sound.playSwitchLevel();
        screenShake = Math.max(screenShake, 8);

        activeTimeBombs.push({
            parentFid: fish.fid,
            x: Math.max(120, Math.min(WORLD_W - 120, fish.x)),
            y: Math.max(110, Math.min(WORLD_H - 140, fish.y)),
            radius: 520,
            msLeft: 3000,
            maxMs: 3000,
            damage: 1800,
            lastBeepSec: 4,
            ownerId,
            ownerNick,
            ownsDamage
        });

        addFloatingText(fish.x, fish.y - 35, '💣 BOM HẸN GIỜ (NỔ SAU 3 GIÂY)!', '#ef4444', 1.2);
    }
}

function updateAndDrawTimeBombs(dtMs = 16.67) {
    if (activeTimeBombs.length === 0) return;

    for (let i = activeTimeBombs.length - 1; i >= 0; i--) {
        const b = activeTimeBombs[i];
        b.msLeft -= dtMs;

        const secLeft = Math.max(0, Math.ceil(b.msLeft / 1000));
        if (secLeft < b.lastBeepSec && secLeft > 0) {
            b.lastBeepSec = secLeft;
            sound.playSwitchLevel();
        }

        const progress = Math.min(1, Math.max(0, 1 - b.msLeft / b.maxMs));
        const animPhase = (b.maxMs - b.msLeft) * 0.012;

        ctx.save();
        ctx.translate(b.x, b.y);

        const pulseAlpha = 0.07 + Math.abs(Math.sin(animPhase)) * 0.08;
        ctx.fillStyle = `rgba(239, 68, 68, ${pulseAlpha})`;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = Math.floor(b.msLeft / 130) % 2 === 0 ? '#ef4444' : '#facc15';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([18, 12]);
        ctx.beginPath();
        ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius * (1 - progress), 0, Math.PI * 2);
        ctx.stroke();

        const coreScale = 1 + Math.sin(animPhase * 2) * 0.14;
        ctx.scale(coreScale, coreScale);

        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(0, 0, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#ef4444';
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = '900 28px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(secLeft), 0, 2);
        ctx.restore();

        ctx.save();
        ctx.font = '800 13px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fef08a';
        ctx.fillText(`💣 VÙNG NỔ HẠT NHÂN • PHÁT NỔ SAU ${secLeft} GIÂY!`, b.x, b.y - 52);
        ctx.restore();

        if (b.msLeft <= 0) {
            sound.playLaserBlast();
            screenShake = 30;

            const blastRadiusSq = b.radius * b.radius;
            shockwaves.push({
                x: b.x,
                y: b.y,
                radius: 25,
                maxRadius: b.radius,
                color: '#facc15',
                alpha: 1.0,
                lineWidth: 14
            });
            shockwaves.push({
                x: b.x,
                y: b.y,
                radius: 10,
                maxRadius: b.radius * 0.75,
                color: '#ef4444',
                alpha: 1.0,
                lineWidth: 9
            });

            for (let p = 0; p < 20; p++) {
                const ang = (p * Math.PI * 2) / 20;
                const spd = 5 + Math.random() * 8;
                addParticle(b.x, b.y, Math.cos(ang) * spd, Math.sin(ang) * spd, 4.5, p % 2 === 0 ? '#fef08a' : '#ef4444', 0.025);
            }

            let hitCount = 0;
            const blastTargets = [];
            for (let k = fishes.length - 1; k >= 0; k--) {
                const target = fishes[k];
                if (target.isDead) continue;
                const dx = target.x - b.x;
                const dy = target.y - b.y;
                if (dx * dx + dy * dy <= blastRadiusSq) {
                    target.hitFlash = 14;
                    target.hp = Math.max(1, target.hp - 120);
                    hitCount++;
                    if (target.fid && blastTargets.length < 8) {
                        blastTargets.push({
                            fid: target.fid,
                            boss: target.tier === 'boss' ? 1 : 0,
                            idx: target.catIdx || 0
                        });
                    }
                }
            }

            if (b.ownsDamage && blastTargets.length > 0) {
                sendSpecialBlastToServer(b.parentFid, blastTargets);
            }

            addFloatingText(b.x, b.y, `💥 ĐẠI NỔ HẠT NHÂN (${hitCount} MỤC TIÊU)!`, '#fde047', 1.3);
            activeTimeBombs.splice(i, 1);
        }
    }
}

function updateAndDrawActiveDrills(dtMs = 16.67, step60 = 1) {
    if (activeDrills.length === 0) return;

    for (let i = activeDrills.length - 1; i >= 0; i--) {
        const d = activeDrills[i];
        d.lifeMs -= dtMs;
        d.tickAccumMs += dtMs;

        d.trail.push({ x: d.x, y: d.y });
        if (d.trail.length > 6) d.trail.shift();

        d.x += d.vx * step60;
        d.y += d.vy * step60;

        let bounced = false;
        if (d.x <= d.radius) {
            d.x = d.radius;
            d.vx = Math.abs(d.vx);
            bounced = true;
        } else if (d.x >= WORLD_W - d.radius) {
            d.x = WORLD_W - d.radius;
            d.vx = -Math.abs(d.vx);
            bounced = true;
        }
        if (d.y <= d.radius) {
            d.y = d.radius;
            d.vy = Math.abs(d.vy);
            bounced = true;
        } else if (d.y >= WORLD_H - d.radius) {
            d.y = WORLD_H - d.radius;
            d.vy = -Math.abs(d.vy);
            bounced = true;
        }

        if (bounced) {
            d.angle = Math.atan2(d.vy, d.vx);
            sound.playBounce();
            screenShake = Math.max(screenShake, 3);
        }

        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let t = 0; t < d.trail.length; t++) {
            const pt = d.trail[t];
            if (t === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();

        ctx.translate(d.x, d.y);
        ctx.rotate(d.angle);

        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(-22, -9);
        ctx.lineTo(-42 - (Math.floor(d.lifeMs / 40) % 3) * 6, 0);
        ctx.lineTo(-22, 9);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#facc15';
        ctx.fillRect(-22, -11, 18, 22);

        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(-4, -14);
        ctx.lineTo(32, 0);
        ctx.lineTo(-4, 14);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(10, 10);
        ctx.moveTo(10, -7);
        ctx.lineTo(18, 7);
        ctx.stroke();
        ctx.restore();

        if (d.tickAccumMs >= 50) {
            d.tickAccumMs = 0;
            for (let k = fishes.length - 1; k >= 0; k--) {
                const f = fishes[k];
                if (f.isDead) continue;
                const dx = d.x - f.x;
                const dy = d.y - f.y;
                const hitR = f.size * 0.9 + d.radius;
                if (dx * dx + dy * dy <= hitR * hitR) {
                    f.hitFlash = 4;
                    f.hp = Math.max(1, f.hp - 18);
                    if (d.ownsDamage && f.fid && d.struckMap && !d.struckMap.has(f.fid) && d.struckMap.size < 8) {
                        d.struckMap.set(f.fid, {
                            fid: f.fid,
                            boss: f.tier === 'boss' ? 1 : 0,
                            idx: f.catIdx || 0
                        });
                        if (!d.blastSent && d.struckMap.size >= 6) {
                            d.blastSent = true;
                            sendSpecialBlastToServer(d.parentFid, Array.from(d.struckMap.values()));
                        }
                    }
                }
            }
        }

        if (d.lifeMs <= 0) {
            shockwaves.push({
                x: d.x,
                y: d.y,
                radius: 12,
                maxRadius: 170,
                color: '#38bdf8',
                alpha: 0.95,
                lineWidth: 5
            });
            for (let k = fishes.length - 1; k >= 0; k--) {
                const f = fishes[k];
                if (f.isDead) continue;
                const dx = d.x - f.x;
                const dy = d.y - f.y;
                if (dx * dx + dy * dy <= 170 * 170) {
                    f.hitFlash = 7;
                    f.hp = Math.max(1, f.hp - 45);
                    if (d.ownsDamage && f.fid && d.struckMap && !d.struckMap.has(f.fid) && d.struckMap.size < 8) {
                        d.struckMap.set(f.fid, {
                            fid: f.fid,
                            boss: f.tier === 'boss' ? 1 : 0,
                            idx: f.catIdx || 0
                        });
                    }
                }
            }
            if (d.ownsDamage && !d.blastSent && d.struckMap && d.struckMap.size > 0) {
                d.blastSent = true;
                sendSpecialBlastToServer(d.parentFid, Array.from(d.struckMap.values()));
            }
            activeDrills.splice(i, 1);
        }
    }
}

// =========================================================
// 4B. SPRITE SHEET CÁ 2D TOP-DOWN (images/fish_sprites/)
// - Khung xếp dọc: y = frameIndex * h, đầu cá quay sang phải (+X).
// - Tâm vẽ (cx, cy) = tâm thân cá đo trực tiếp từ PNG để thân cá nằm đúng giữa hitbox tròn (f.x, f.y).
// - fit: chiều dài hiển thị = f.size * fit (hitbox vẫn là f.size * 0.88 như cũ).
// =========================================================
const FISH_SPRITE_BASE = 'images/fish_sprites/';
const FISH_SPRITE_VERSION = '25';
const FISH_SPRITE_DEFS = {
    fish1:  { w: 55,  h: 37,  swim: [0, 3], capture: [4, 7],  regX: 35,  regY: 12,  cx: 30,    cy: 13,    len: 48,  fit: 2.2 },
    fish2:  { w: 78,  h: 64,  swim: [0, 3], capture: [4, 7],  regX: 58,  regY: 20,  cx: 42.5,  cy: 23,    len: 69,  fit: 2.2 },
    fish3:  { w: 72,  h: 56,  swim: [0, 3], capture: [4, 7],  regX: 52,  regY: 18,  cx: 38,    cy: 17,    len: 64,  fit: 2.2 },
    fish4:  { w: 77,  h: 59,  swim: [0, 3], capture: [4, 7],  regX: 57,  regY: 18,  cx: 40.5,  cy: 16.5,  len: 71,  fit: 2.2 },
    fish5:  { w: 107, h: 122, swim: [0, 3], capture: [4, 7],  regX: 67,  regY: 50,  cx: 58,    cy: 52,    len: 86,  fit: 2.0 },
    fish6:  { w: 105, h: 79,  swim: [0, 7], capture: [8, 11], regX: 65,  regY: 25,  cx: 59,    cy: 29,    len: 84,  fit: 2.1 },
    fish7:  { w: 92,  h: 151, swim: [0, 5], capture: [6, 9],  regX: 40,  regY: 50,  cx: 49,    cy: 58.5,  len: 109, fit: 2.0, rot: 1.15 },
    fish8:  { w: 174, h: 126, swim: [0, 7], capture: [8, 11], regX: 90,  regY: 50,  cx: 83.5,  cy: 46,    len: 149, fit: 2.2 },
    fish9:  { w: 166, h: 183, swim: [0, 7], capture: [8, 11], regX: 120, regY: 70,  cx: 93,    cy: 76,    len: 140, fit: 2.0 },
    fish10: { w: 178, h: 187, swim: [0, 5], capture: [6, 9],  regX: 100, regY: 80,  cx: 95.5,  cy: 75,    len: 159, fit: 2.0 },
    shark1: { w: 509, h: 270, swim: [0, 7], capture: [8, 11], regX: 350, regY: 130, cx: 259.5, cy: 125,   len: 495, fit: 2.6 },
    boss_kraken:           { w: 620, h: 311, swim: [0, 0], capture: [0, 0], cx: 310, cy: 155.5, len: 620, fit: 2.85, undulate: true, undulateStyle: 'kraken', waveAmp: 24, waveFreq: 3.4, waveSpeed: 0.0058 },
    boss_megalodon:        { w: 600, h: 351, swim: [0, 0], capture: [0, 0], cx: 300, cy: 175.5, len: 600, fit: 2.75, undulate: true, undulateStyle: 'shark',  waveAmp: 22, waveFreq: 3.1, waveSpeed: 0.0058 },
    boss_leviathan_turtle: { w: 600, h: 427, swim: [0, 0], capture: [0, 0], cx: 300, cy: 213.5, len: 600, fit: 2.58, undulate: true, undulateStyle: 'turtle', waveAmp: 10, waveFreq: 2.4, waveSpeed: 0.0046 },
    boss_sea_dragon:       { w: 640, h: 399, swim: [0, 0], capture: [0, 0], cx: 320, cy: 199.5, len: 640, fit: 3.15, undulate: true, undulateStyle: 'dragon', waveAmp: 31, waveFreq: 4.6, waveSpeed: 0.0049 }
};

// Map id loài -> sprite (phần tử thứ 2 là biến thể, chọn cố định theo fid để 4 máy thấy giống nhau)
const FISH_SPRITE_MAP = {
    clown: ['fish2', 'fish1'],
    angel: ['fish4', 'fish3'],
    puffer: ['fish5', 'fish6'],
    manta_gold: ['fish9'],
    swordfish: ['fish8'],
    hammerhead: ['shark1'],
    jelly_emperor: ['fish7'],
    jade_turtle: ['fish10'],
    boss_kraken: ['boss_kraken'],
    boss_megalodon: ['boss_megalodon'],
    boss_leviathan_turtle: ['boss_leviathan_turtle'],
    boss_sea_dragon: ['boss_sea_dragon']
    // drill_crab (Boss Phụ Cua Máy Khoan), lightning_fish (Lươn Điện), nuke_fish: vẽ cơ khí / lươn điện động trực tiếp
};

function loadFishSpriteImage(file) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `${FISH_SPRITE_BASE}${file}?v=${FISH_SPRITE_VERSION}`;
    return img;
}

Object.keys(FISH_SPRITE_DEFS).forEach((key) => {
    FISH_SPRITE_DEFS[key].img = loadFishSpriteImage(`${key}.webp`);
});

// Hiệu ứng dùng chung cho game.js (xu xoay & lưới)
window.FISH_FX_SPRITES = {
    coinSilver: loadFishSpriteImage('coinAni1.webp'),
    coinGold: loadFishSpriteImage('coinAni2.webp'),
    web: loadFishSpriteImage('web.webp'),
    coinFrames: 10,
    coinSize: 60,
    webRects: [
        [319, 355, 116, 118], [0, 399, 137, 142], [163, 355, 156, 162], [242, 181, 180, 174],
        [0, 244, 163, 155], [242, 0, 191, 181], [0, 0, 242, 244]
    ]
};

function isSpriteImageReady(img) {
    return !!(img && img.complete && img.naturalWidth > 0);
}

function getFishSpriteDef(f) {
    if (f._spriteKey === undefined) {
        const list = FISH_SPRITE_MAP[f.type];
        if (!list) {
            f._spriteKey = null;
        } else {
            const seed = Math.abs(Number(f.fid) || Number(f.uid) || 0);
            f._spriteKey = (list.length > 1 && seed % 3 === 2) ? list[1] : list[0];
        }
    }
    if (!f._spriteKey) return null;
    const def = FISH_SPRITE_DEFS[f._spriteKey];
    return (def && isSpriteImageReady(def.img)) ? def : null;
}

function getFishRenderAngle(f) {
    if (typeof f.renderAngle === 'number') return f.renderAngle;
    if (typeof f.vx === 'number' && typeof f.vy === 'number') return Math.atan2(f.vy, f.vx);
    return f.dir === -1 ? Math.PI : 0;
}

function drawCreatureLabels(f) {
    // Nhãn tên & thưởng cho Boss / Cá đặc biệt (đã bỏ vĩnh viễn thanh máu trên đầu Boss)
    if (f.tier === 'boss') {
        const by = f.y - f.size * 0.82 - 12;
        ctx.font = '800 11px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fef08a';
        ctx.fillText(f.bossTagText, f.x, by);
    } else if (f.tier === 'special') {
        const by = f.y - f.size * 0.95 - 8;
        ctx.font = '800 10px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = f.type === 'nuke_fish' ? '#f87171' : f.accent;
        ctx.fillText(f.specialTag, f.x, by);
    }
}

// Cắt dọc sprite tĩnh thành nhiều lát theo trục X với chuyển động riêng cho từng Đại Boss:
// - 'dragon' (Hải Vương Rồng Vàng): đầu rồng & sừng uy nghi giữ vững, toàn thân uốn lượn sóng chữ S truyền dọc sống lưng kèm phồng vảy 3D oai phong.
// - 'turtle' (Kim Quy Thần Thú): mai vàng nguyên khối cứng cáp không bị méo, đầu rồng gật nhẹ & đuôi lửa phe phẩy.
// - 'kraken' (Kraken Mực Tím): đầu giáp vững, dàn xúc tu phía sau uốn sóng mềm mại.
// - 'shark' (Megalodon): thân trước chắc, đuôi quẫy lực mạnh.
function drawUndulatingBossSlices(def, sc, phase, bank, ampOverride) {
    const style = def.undulateStyle || 'shark';
    const slices = style === 'dragon'
        ? (window.arcadeIsMobileGame ? 14 : 22)
        : (window.arcadeIsMobileGame ? 10 : 14);
    const sw = def.w / slices;
    const dwSlice = sw * sc;
    const dhBase = def.h * sc;
    const amp = typeof ampOverride === 'number' ? ampOverride : (def.waveAmp || 20);
    const freq = def.waveFreq || 3.2;
    const dxBase = -def.cx * sc;

    for (let i = 0; i < slices; i++) {
        // t = 0 ở mũi đầu (+X), t = 1 ở chóp đuôi (trái, x = 0)
        const t = 1 - (i + 0.5) / slices;
        let waveY = 0;
        let turnBendY = 0;
        let scaleH = 1.0;

        if (style === 'dragon') {
            // Đầu rồng (t < 0.18) giữ vững oai vệ, chỉ nâng hạ nhẹ; từ cổ -> thân -> đuôi cuộn sóng chữ S dài uyển chuyển
            const neckGate = t <= 0.16 ? 0 : (t >= 0.42 ? 1 : ((t - 0.16) / 0.26));
            const smoothNeck = neckGate * neckGate * (3 - 2 * neckGate);
            const dragonEnv = smoothNeck * (0.68 + 0.42 * t);
            const headGlide = Math.sin(phase) * (amp * 0.16) * (1 - smoothNeck);
            waveY = headGlide + Math.sin(phase - t * freq) * (amp * dragonEnv);
            turnBendY = bank * 22 * smoothNeck * t;
            // Co giãn khối lưng-bụng nhẹ theo pha sóng tạo chiều sâu cuộn mình 3D
            scaleH = 1 + Math.cos(phase - t * freq) * 0.045 * smoothNeck;
        } else if (style === 'turtle') {
            // Mai rùa ở giữa (0.24..0.76) giữ cứng nguyên khối; chỉ gật nhẹ cổ/đầu và vẫy đuôi lửa
            let env = 0;
            if (t < 0.24) {
                const u = (0.24 - t) / 0.24;
                env = u * u * 0.45;
            } else if (t > 0.76) {
                const u = (t - 0.76) / 0.24;
                env = u * u * 1.1;
            }
            waveY = Math.sin(phase - t * freq) * (amp * env);
            // Nhịp bơi 4 chân chèo co giãn nhẹ ở vùng vây
            if (t > 0.18 && t < 0.82) {
                scaleH = 1 + Math.sin(phase * 1.15) * 0.024;
            }
        } else if (style === 'kraken') {
            // Thân/đầu mực (t < 0.38) đầm chắc, dàn xúc tu (t >= 0.38) uốn dẻo mạnh dần về chóp
            const tentGate = t <= 0.34 ? (t * 0.15) : (0.05 + Math.pow((t - 0.34) / 0.66, 1.45) * 1.15);
            waveY = Math.sin(phase - t * freq) * (amp * tentGate);
            turnBendY = bank * 16 * tentGate;
            scaleH = t < 0.38 ? (1 + Math.sin(phase * 1.1) * 0.025) : 1;
        } else {
            const envelope = t * t;
            waveY = Math.sin(phase - t * freq) * (amp * envelope);
            turnBendY = bank * 18 * envelope;
        }

        const dh = dhBase * scaleH;
        const dyBase = -def.cy * sc * scaleH;
        const overlap = i < slices - 1 ? 1.25 : 0;
        ctx.drawImage(
            def.img,
            i * sw, 0, sw, def.h,
            dxBase + i * dwSlice, dyBase + waveY + turnBendY, dwSlice + overlap, dh
        );
    }
}

// Vẽ cá bằng sprite. Trả về false nếu loài chưa có sprite hoặc ảnh chưa tải xong (=> dùng vector fallback)
function drawCreatureSprite(f, roomNowMs) {
    const def = getFishSpriteDef(f);
    if (!def) return false;

    const isFrozen = f.frozenUntilMs > roomNowMs;
    const isStunned = f.stunFrames > 0;

    if (typeof f._spriteLastMs !== 'number') {
        f._spriteLastMs = roomNowMs;
        f._spriteAnimT = ((f.waveOffset || 0) * 3) % 8;
        f._bossWavePhase = f.waveOffset || 0;
    }
    const dt = Math.min(100, Math.max(0, roomNowMs - f._spriteLastMs));
    f._spriteLastMs = roomNowMs;

    const sc = (f.size * def.fit) / def.len;
    const dw = def.w * sc;
    const dh = def.h * sc;
    const dx = -def.cx * sc;
    const dy = -def.cy * sc;

    ctx.save();
    ctx.translate(f.x, f.y);

    if (f.tier === 'boss') {
        const lowHpWarning = f.hp < f.maxHp * 0.35;
        ctx.fillStyle = lowHpWarning ? '#ef4444' : f.primary;
        ctx.globalAlpha = lowHpWarning
            ? (0.20 + Math.abs(Math.sin(roomNowMs * 0.008)) * 0.14)
            : (f.type === 'boss_sea_dragon' ? 0.17 : 0.13);
        ctx.beginPath();
        ctx.arc(0, 0, f.size * 1.18, 0, Math.PI * 2);
        ctx.fill();

        // Vòng long khí hoàng kim xoay quanh Hải Vương Rồng Vàng tăng vẻ uy nghiêm Trùm Cuối
        if (f.type === 'boss_sea_dragon') {
            ctx.globalAlpha = 0.42;
            ctx.strokeStyle = lowHpWarning ? '#fca5a5' : '#fde08d';
            ctx.lineWidth = 2.0;
            const orbR = f.size * 1.14;
            const spinA = roomNowMs * 0.0016;
            for (let k = 0; k < 3; k++) {
                const a0 = spinA + (k * Math.PI * 2) / 3;
                ctx.beginPath();
                ctx.arc(0, 0, orbR, a0, a0 + 0.85);
                ctx.stroke();
                const px = Math.cos(a0 + 0.85) * orbR;
                const py = Math.sin(a0 + 0.85) * orbR;
                ctx.fillStyle = '#fffbeb';
                ctx.beginPath();
                ctx.arc(px, py, 3.6, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // Top-down: chỉ xoay theo atan2(vy, vx), không cần lật dọc nên không bao giờ lộn bụng
    ctx.rotate(getFishRenderAngle(f) + (def.rot || 0));

    if (def.undulate) {
        const speedMult = isFrozen ? 0 : (isStunned ? 0.3 : (0.85 + Math.min(2.2, f.speed || 1) * 0.25));
        f._bossWavePhase += dt * (def.waveSpeed || 0.0056) * speedMult;
        const bank = Math.max(-1, Math.min(1, (f.turnRate || 0) * 3.8));
        const perspY = 1 + Math.sin(f._bossWavePhase) * 0.02 + Math.abs(bank) * 0.025;
        ctx.scale(1, perspY);

        drawUndulatingBossSlices(def, sc, f._bossWavePhase, bank);

        if (f.hitFlash > 0) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.min(0.8, 0.22 + f.hitFlash * 0.1);
            drawUndulatingBossSlices(def, sc, f._bossWavePhase, bank);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1.0;
        }
    } else {
        // Tốc độ đổi frame tỉ lệ tốc độ bơi; đứng yên khi đóng băng, chậm lại khi bị choáng
        const fps = isFrozen ? 0 : (6 + Math.min(3.2, f.speed || 1.2) * 2.6) * (isStunned ? 0.3 : 1);
        f._spriteAnimT += dt * fps / 1000;
        const swimCount = def.swim[1] - def.swim[0] + 1;
        const frame = def.swim[0] + (Math.floor(f._spriteAnimT) % swimCount);

        ctx.drawImage(def.img, 0, frame * def.h, def.w, def.h, dx, dy, dw, dh);

        if (f.hitFlash > 0) {
            // Nháy sáng bằng phép cộng màu GPU (không dùng ctx.filter để không lag mobile)
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.min(0.75, 0.2 + f.hitFlash * 0.1);
            ctx.drawImage(def.img, 0, frame * def.h, def.w, def.h, dx, dy, dw, dh);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1.0;
        }
    }

    if (isFrozen) {
        const rx = def.len * sc * 0.5;
        ctx.fillStyle = 'rgba(125, 211, 252, 0.3)';
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, rx * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }

    ctx.restore();
    return true;
}

// Hiệu ứng giãy (frame capture) ngay tại chỗ khi cá bị hạ — chỉ là hình ảnh, không ảnh hưởng hitbox/thưởng
const capturingFishes = [];

function startFishCaptureAnim(f) {
    if (!f || typeof f.x !== 'number' || typeof f.y !== 'number') return;
    const def = getFishSpriteDef(f);
    if (!def) return;
    if (capturingFishes.length >= 24) capturingFishes.shift();
    capturingFishes.push({
        def,
        x: f.x,
        y: f.y,
        angle: getFishRenderAngle(f) + (def.rot || 0),
        sc: (f.size * def.fit) / def.len,
        wavePhase: f._bossWavePhase || 0,
        startMs: performance.now(),
        durMs: f.tier === 'boss' ? 1200 : (f.tier === 'large' ? 850 : 650)
    });
}

function updateAndDrawCapturingFishes() {
    if (capturingFishes.length === 0) return;
    const now = performance.now();
    for (let i = capturingFishes.length - 1; i >= 0; i--) {
        const c = capturingFishes[i];
        const elapsed = now - c.startMs;
        if (elapsed >= c.durMs) {
            capturingFishes.splice(i, 1);
            continue;
        }
        const def = c.def;
        const fadeStart = c.durMs * 0.65;
        const alpha = elapsed > fadeStart ? Math.max(0, 1 - (elapsed - fadeStart) / (c.durMs - fadeStart)) : 1;

        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.angle);
        ctx.globalAlpha = alpha;

        if (def.undulate) {
            const p = c.wavePhase + elapsed * 0.028;
            drawUndulatingBossSlices(def, c.sc, p, 0, (def.waveAmp || 22) * 1.45);
            if (elapsed < 220) {
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = 0.7 * (1 - elapsed / 220);
                drawUndulatingBossSlices(def, c.sc, p, 0, (def.waveAmp || 22) * 1.45);
            }
        } else {
            const count = def.capture[1] - def.capture[0] + 1;
            const frame = def.capture[0] + (Math.floor(elapsed / 80) % count);
            const dw = def.w * c.sc;
            const dh = def.h * c.sc;
            const dx = -def.cx * c.sc;
            const dy = -def.cy * c.sc;
            ctx.drawImage(def.img, 0, frame * def.h, def.w, def.h, dx, dy, dw, dh);
            if (elapsed < 140) {
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = 0.6 * (1 - elapsed / 140);
                ctx.drawImage(def.img, 0, frame * def.h, def.w, def.h, dx, dy, dw, dh);
            }
        }
        ctx.restore();
    }
}

// =========================================================
// 5. VẼ ĐỒ HỌA VECTOR GIẢ 3D CHO TỪNG LOÀI CÁ (TỐI ƯU ANTI-LAG MOBILE)
// =========================================================
function drawCreature(f, roomNowMs) {
    if (drawCreatureSprite(f, roomNowMs)) {
        drawCreatureLabels(f);
        return;
    }
    const isFrozen = f.frozenUntilMs > roomNowMs;
    const isStunned = f.stunFrames > 0;
    ctx.save();
    ctx.translate(f.x, f.y);

    // Xoay chuẩn theo vector vận tốc thực atan2(vy, vx)
    // Riêng Cua Máy Khoan & Lươn Điện vẽ góc nhìn Top-Down đối xứng nên không lật dọc (xoay 360 độ tự nhiên)
    const velAngle = typeof f.renderAngle === 'number'
        ? f.renderAngle
        : (typeof f.vx === 'number' && typeof f.vy === 'number'
            ? Math.atan2(f.vy, f.vx)
            : (f.dir === -1 ? Math.PI : 0));
    const isTopDownSpecial = (f.type === 'drill_crab' || f.type === 'lightning_fish' || f.type === 'nuke_fish');
    const isFlippedY = !isTopDownSpecial && Math.abs(velAngle) > Math.PI * 0.5;
    ctx.rotate(velAngle);
    if (isFlippedY) ctx.scale(1, -1);

    const s = f.size;
    const isFlashing = f.hitFlash > 0;
    const animTime = (isFrozen || isStunned) ? roomNowMs * 0.14 : roomNowMs;

    // Sóng sin truyền 3 pha từ đầu → thân → đuôi tạo cảm giác bơi 3D mượt
    const swimSpeed = 0.0105 + Math.min(3.2, f.speed || 1.2) * 0.0024;
    const phase = animTime * swimSpeed + f.waveOffset;
    const headW = Math.sin(phase);
    const midW = Math.sin(phase - 1.15);
    const tailW = Math.sin(phase - 2.25);
    const finW = Math.sin(phase - 0.65);

    const bank = Math.max(-1, Math.min(1, (f.turnRate || 0) * 3.8)) * (isFlippedY ? -1 : 1);
    const perspX = 1 - Math.abs(midW) * 0.042;
    const perspY = 1 + headW * 0.032 + bank * 0.045;
    ctx.scale(perspX, perspY);

    const headNod = headW * (s * 0.055);
    const bodyBend = midW * (s * 0.14);
    const tailSwing = tailW * (s * 0.29);
    const finBeat = finW * (s * 0.16);
    const highDetail3D = !(window.arcadeIsMobileGame && fishes.length > 26);

    if (f.tier === 'boss') {
        const lowHpWarning = f.hp < f.maxHp * 0.35;
        ctx.fillStyle = lowHpWarning ? '#ef4444' : f.primary;
        ctx.globalAlpha = lowHpWarning ? 0.22 : 0.12;
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
    } else if (f.tier === 'special') {
        ctx.strokeStyle = f.accent;
        ctx.lineWidth = f.type === 'nuke_fish' ? 2.8 : 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    if (f.type === 'drill_crab') {
        // =====================================================
        // BOSS PHỤ: CUA MÁY KHOAN HẠNG NẶNG (VÁC THÁP KHOAN TRÊN LƯNG - TOP DOWN)
        // =====================================================
        // Hào quang Boss phụ dưới chân cua
        ctx.fillStyle = '#f97316';
        ctx.globalAlpha = 0.14;
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // 1) 8 chân cua cơ khí 2 khớp bước nhịp nhàng hai bên sườn
        for (const side of [-1, 1]) {
            for (let leg = 0; leg < 4; leg++) {
                const baseX = (0.28 - leg * 0.21) * s;
                const baseY = side * s * 0.42;
                const step = Math.sin(phase * 1.85 + leg * 1.55 + (side === 1 ? 0 : Math.PI)) * (s * 0.09);
                const kneeX = baseX - leg * s * 0.04 + step * 0.6;
                const kneeY = side * s * 0.78;
                const tipX = kneeX - s * 0.14 + step;
                const tipY = side * s * 0.98;

                ctx.strokeStyle = isFlashing ? '#ffffff' : '#ea580c';
                ctx.lineWidth = 4.6;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(baseX, baseY);
                ctx.lineTo(kneeX, kneeY);
                ctx.stroke();

                ctx.strokeStyle = isFlashing ? '#ffffff' : '#facc15';
                ctx.lineWidth = 3.0;
                ctx.beginPath();
                ctx.moveTo(kneeX, kneeY);
                ctx.lineTo(tipX, tipY);
                ctx.stroke();
            }
        }

        // 2) 2 Càng Cua Bọc Giáp (Heavy Pincer Claws) kẹp phía trước (+X)
        const pinch = Math.abs(Math.sin(phase * 1.2)) * 0.18;
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(s * 0.46, side * s * 0.46);
            ctx.rotate(side * (0.32 - pinch));
            // Cánh tay càng
            ctx.fillStyle = isFlashing ? '#ffffff' : '#c2410c';
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.ellipse(s * 0.14, 0, s * 0.22, s * 0.13, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Mỏ càng trên & dưới
            ctx.fillStyle = isFlashing ? '#ffffff' : '#f97316';
            ctx.beginPath();
            ctx.moveTo(s * 0.22, -side * s * 0.12);
            ctx.quadraticCurveTo(s * 0.50, -side * s * 0.22, s * 0.56, -side * s * 0.03);
            ctx.lineTo(s * 0.30, -side * s * 0.02);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(s * 0.22, side * s * 0.10);
            ctx.quadraticCurveTo(s * 0.46, side * s * 0.16, s * 0.50, side * s * 0.03);
            ctx.lineTo(s * 0.28, side * s * 0.02);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        // 3) Mai Cua Bọc Thép Lục Giác (Armored Crab Carapace)
        ctx.fillStyle = isFlashing ? '#ffffff' : '#9a3412';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(s * 0.56, -s * 0.28);
        ctx.lineTo(s * 0.24, -s * 0.64);
        ctx.lineTo(-s * 0.34, -s * 0.58);
        ctx.lineTo(-s * 0.58, -s * 0.24);
        ctx.lineTo(-s * 0.58, s * 0.24);
        ctx.lineTo(-s * 0.34, s * 0.58);
        ctx.lineTo(s * 0.24, s * 0.64);
        ctx.lineTo(s * 0.56, s * 0.28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (!isFlashing) {
            ctx.fillStyle = '#ea580c';
            ctx.beginPath();
            ctx.ellipse(-s * 0.02, 0, s * 0.42, s * 0.46, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        // 2 Mắt Cua cơ khí phát sáng xanh cyan ở mép trước mai
        for (const side of [-1, 1]) {
            ctx.fillStyle = '#0f172a';
            ctx.beginPath();
            ctx.arc(s * 0.54, side * s * 0.17, s * 0.08, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(s * 0.56, side * s * 0.17, s * 0.045, 0, Math.PI * 2);
            ctx.fill();
        }

        // 4) THÁP MÁY KHOAN HẠNG NẶNG GẮN TRỰC TIẾP TRÊN LƯNG CUA (Swiveling Back-Mounted Drill)
        const turretSwivel = Math.sin(animTime * 0.0024 + (f.waveOffset || 0)) * 0.30;
        ctx.save();
        ctx.rotate(turretSwivel);

        // Đế xoay tròn bắt ốc vào giữa lưng cua
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(-s * 0.04, 0, s * 0.30, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Thân động cơ máy khoan phía sau trên lưng
        ctx.fillStyle = isFlashing ? '#ffffff' : '#334155';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.rect(-s * 0.38, -s * 0.20, s * 0.52, s * 0.40);
        ctx.fill();
        ctx.stroke();

        // Lõi năng lượng plasma phát sáng trên thân khoan
        ctx.fillStyle = '#00f2fe';
        ctx.fillRect(-s * 0.28, -s * 0.08, s * 0.28, s * 0.16);
        // Vạch cảnh báo vàng-đen
        ctx.fillStyle = '#facc15';
        ctx.fillRect(s * 0.04, -s * 0.22, s * 0.12, s * 0.44);

        // Mũi khoan xoắn ốc khổng lồ nhô vượt ra phía trước lưng cua & xoay liên tục
        const spinOffset = (animTime * 0.018) % 1;
        ctx.fillStyle = isFlashing ? '#ffffff' : '#e2e8f0';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(s * 0.16, -s * 0.23);
        ctx.lineTo(s * 0.98, 0);
        ctx.lineTo(s * 0.16, s * 0.23);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Các rãnh xoắn ốc chạy dọc mũi khoan tạo hiệu ứng xoay 3D
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
            const u = (k + spinOffset) / 4;
            const x1 = s * (0.18 + u * 0.66);
            const hw = s * 0.21 * (1 - u * 0.85);
            ctx.moveTo(x1 - s * 0.06, -hw);
            ctx.lineTo(x1 + s * 0.06, hw);
        }
        ctx.stroke();
        ctx.restore();

    } else if (f.type === 'lightning_fish') {
        // =====================================================
        // LƯƠN ĐIỆN CAO ÁP (SLITHERING ELECTRIC EEL - TOP DOWN)
        // =====================================================
        const segCount = window.arcadeIsMobileGame ? 11 : 15;
        const eelLen = s * 2.55;
        const headX = s * 1.15;
        const spine = [];
        for (let i = 0; i <= segCount; i++) {
            const t = i / segCount; // 0 = đầu (+X), 1 = chóp đuôi (-X)
            const px = headX - t * eelLen;
            const amp = s * 0.32 * (0.12 + 0.88 * Math.pow(t, 1.15));
            const py = Math.sin(phase * 1.45 - t * 5.2) * amp;
            // Độ dày thân lươn thon dài từ đầu tới chóp đuôi nhọn
            const radius = s * 0.23 * (t < 0.14 ? (0.72 + t * 2.0) : Math.max(0.08, 1 - Math.pow((t - 0.14) / 0.86, 1.25)));
            spine.push({ x: px, y: py, r: radius, t });
        }

        // 1) Vây dải lụa (Ribbon Fin) mờ chạy dọc nửa sau thân lươn
        ctx.fillStyle = isFlashing ? '#ffffff' : 'rgba(56, 189, 248, 0.38)';
        ctx.beginPath();
        for (let i = 2; i <= segCount; i++) {
            const pt = spine[i];
            const finW = pt.r * 1.75 + Math.sin(phase * 2.2 - i * 0.6) * 2.2;
            if (i === 2) ctx.moveTo(pt.x, pt.y - finW);
            else ctx.lineTo(pt.x, pt.y - finW);
        }
        for (let i = segCount; i >= 2; i--) {
            const pt = spine[i];
            const finW = pt.r * 1.75 - Math.sin(phase * 2.2 - i * 0.6) * 2.2;
            ctx.lineTo(pt.x, pt.y + finW);
        }
        ctx.closePath();
        ctx.fill();

        // 2) Thân Lươn Điện uốn lượn mềm mại
        ctx.fillStyle = isFlashing ? '#ffffff' : '#0369a1';
        ctx.strokeStyle = isFlashing ? '#ffffff' : '#00f2fe';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (let i = 0; i <= segCount; i++) {
            const pt = spine[i];
            if (i === 0) ctx.moveTo(pt.x + pt.r * 0.9, pt.y);
            ctx.lineTo(pt.x, pt.y - pt.r);
        }
        ctx.lineTo(spine[segCount].x - 4, spine[segCount].y);
        for (let i = segCount; i >= 0; i--) {
            const pt = spine[i];
            ctx.lineTo(pt.x, pt.y + pt.r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 3) Sống lưng phát quang cyan + hàng tế bào phát điện vàng-trắng dọc thân
        if (!isFlashing) {
            ctx.strokeStyle = '#67e8f9';
            ctx.lineWidth = s * 0.10;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (let i = 0; i <= segCount - 1; i++) {
                if (i === 0) ctx.moveTo(spine[i].x, spine[i].y);
                else ctx.lineTo(spine[i].x, spine[i].y);
            }
            ctx.stroke();

            ctx.fillStyle = '#fef08a';
            for (let i = 1; i < segCount - 1; i += 2) {
                const pt = spine[i];
                ctx.beginPath();
                ctx.arc(pt.x, pt.y - pt.r * 0.52, Math.max(1.4, pt.r * 0.24), 0, Math.PI * 2);
                ctx.arc(pt.x, pt.y + pt.r * 0.52, Math.max(1.4, pt.r * 0.24), 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // 4) Đầu lươn + 2 mắt sáng & râu cảm biến điện
        const hd = spine[0];
        ctx.fillStyle = '#fef08a';
        for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.arc(hd.x + hd.r * 0.15, hd.y + side * hd.r * 0.58, s * 0.055, 0, Math.PI * 2);
            ctx.fill();
        }

        // 5) Hồ quang tia sét zích-zắc nhảy dọc sống lưng Lươn Điện
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= segCount; i += 2) {
            const pt = spine[i];
            const jitter = ((i % 4 === 0) ? 1 : -1) * Math.sin(animTime * 0.03 + i) * (pt.r * 1.15 + 3);
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y + jitter);
        }
        ctx.stroke();

    } else if (f.type === 'nuke_fish') {
        const spin = animTime * 0.0022;
        ctx.strokeStyle = isFlashing ? '#ffffff' : '#facc15';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = spin + (i * Math.PI * 2) / 8;
            ctx.moveTo(Math.cos(a) * s * 0.5, Math.sin(a) * s * 0.5);
            ctx.lineTo(Math.cos(a) * s * 0.94, Math.sin(a) * s * 0.94);
        }
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.secondary;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#ef4444';
        ctx.stroke();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.beginPath();
            ctx.arc(-s * 0.18, -s * 0.22, s * 0.22, 0, Math.PI * 2);
            ctx.fill();
        }

        const pulseCore = 0.24 + Math.abs(Math.sin(animTime * 0.012)) * 0.15;
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(0, 0, s * pulseCore, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'boss_kraken') {
        ctx.strokeStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.lineCap = 'round';
        ctx.lineWidth = s * 0.13;
        ctx.beginPath();
        for (let t = 0; t < 8; t++) {
            const spreadY = ((t - 3.5) / 3.5) * s * 0.65;
            const wave1 = Math.sin(phase * 0.85 + t * 0.85) * (s * 0.26);
            const wave2 = Math.cos(phase * 0.85 + t * 0.85) * (s * 0.34);
            ctx.moveTo(-s * 0.2, spreadY * 0.5 + bodyBend * 0.3);
            ctx.bezierCurveTo(
                -s * 0.7, spreadY + wave1,
                -s * 1.15, spreadY + wave2,
                -s * 1.6, spreadY * 1.2 + wave1 + tailSwing * 0.3
            );
        }
        ctx.stroke();

        const mantlePulse = 1 + headW * 0.06;
        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 1.08 * mantlePulse, headNod);
        ctx.quadraticCurveTo(s * 0.4, -s * 0.76 + bodyBend * 0.3, -s * 0.35, -s * 0.52 + bodyBend * 0.4);
        ctx.lineTo(-s * 0.25, s * 0.52 + bodyBend * 0.4);
        ctx.quadraticCurveTo(s * 0.4, s * 0.76 + bodyBend * 0.3, s * 1.08 * mantlePulse, headNod);
        ctx.closePath();
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.beginPath();
            ctx.ellipse(s * 0.32, -s * 0.24 + bodyBend * 0.2, s * 0.42, s * 0.14, -0.18, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.fillStyle = isFlashing ? '#ffffff' : f.accent;
        ctx.beginPath();
        ctx.ellipse(s * 0.25, bodyBend * 0.2, s * 0.42, s * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(s * 0.25, -s * 0.2 + headNod * 0.4, s * 0.14, 0, Math.PI * 2);
        ctx.arc(s * 0.25, s * 0.2 + headNod * 0.4, s * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(s * 0.29, -s * 0.2 + headNod * 0.4, s * 0.06, 0, Math.PI * 2);
        ctx.arc(s * 0.29, s * 0.2 + headNod * 0.4, s * 0.06, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'boss_megalodon') {
        // Đuôi cá mập vẫy mạnh lệch pha
        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.85, bodyBend * 0.8);
        ctx.lineTo(-s * 1.58, -s * 0.74 + tailSwing);
        ctx.lineTo(-s * 1.24, tailSwing * 0.45);
        ctx.lineTo(-s * 1.58, s * 0.74 + tailSwing);
        ctx.closePath();
        ctx.fill();

        // Vây lưng & vây ngực đập nhịp 3D
        ctx.fillStyle = isFlashing ? '#fff' : '#991b1b';
        ctx.beginPath();
        ctx.moveTo(s * 0.12, -s * 0.42 + bodyBend * 0.35);
        ctx.lineTo(-s * 0.35, -s * 1.08 + bodyBend * 0.5 - finBeat * 0.45);
        ctx.lineTo(-s * 0.55, -s * 0.4 + bodyBend * 0.5);
        ctx.moveTo(s * 0.16, s * 0.38 + bodyBend * 0.35);
        ctx.lineTo(-s * 0.24, s * 1.0 + bodyBend * 0.5 + finBeat * 0.55);
        ctx.lineTo(-s * 0.45, s * 0.36 + bodyBend * 0.5);
        ctx.closePath();
        ctx.fill();

        // Thân uốn cong theo sóng sống lưng
        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 1.22, headNod);
        ctx.quadraticCurveTo(s * 0.42, -s * 0.66 + bodyBend * 0.5, -s * 0.96, -s * 0.22 + bodyBend * 0.82);
        ctx.lineTo(-s * 0.96, s * 0.22 + bodyBend * 0.82);
        ctx.quadraticCurveTo(s * 0.42, s * 0.66 + bodyBend * 0.5, s * 1.22, headNod);
        ctx.closePath();
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.beginPath();
            ctx.ellipse(s * 0.22, -s * 0.22 + bodyBend * 0.35, s * 0.56, s * 0.14, -0.08, 0, Math.PI * 2);
            ctx.fill();
            if (highDetail3D) {
                ctx.fillStyle = 'rgba(2, 6, 23, 0.2)';
                ctx.beginPath();
                ctx.ellipse(s * 0.1, s * 0.24 + bodyBend * 0.45, s * 0.55, s * 0.14, 0.06, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let g = -1; g <= 1; g++) {
            const byOff = bodyBend * (0.35 - g * 0.1);
            ctx.moveTo(g * s * 0.22, -s * 0.36 + byOff);
            ctx.lineTo(g * s * 0.22 - 12, s * 0.36 + byOff);
        }
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(s * 0.68, -s * 0.15 + headNod * 0.6, s * 0.11, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'boss_leviathan_turtle') {
        const flap = finW * 0.34;
        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(s * 0.32, side * s * 0.55);
            ctx.rotate(side * (0.42 + flap));
            ctx.beginPath();
            ctx.ellipse(0, side * s * 0.2, s * 0.22, s * 0.4, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.beginPath();
        ctx.ellipse(s * 0.88, headNod * 0.7, s * 0.28, s * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : '#f59e0b';
        ctx.beginPath();
        ctx.ellipse(0, bodyBend * 0.2, s * 0.78, s * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#fff' : '#fef08a';
        ctx.beginPath();
        ctx.ellipse(0, bodyBend * 0.2, s * 0.42, s * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.beginPath();
            ctx.ellipse(s * 0.1, -s * 0.22 + bodyBend * 0.15, s * 0.34, s * 0.14, -0.15, 0, Math.PI * 2);
            ctx.fill();
        }

    } else if (f.type === 'boss_sea_dragon') {
        for (let seg = 8; seg >= 1; seg--) {
            const segX = -seg * s * 0.21;
            const segPhase = phase - seg * 0.55;
            const segY = Math.sin(segPhase) * (s * (0.16 + seg * 0.022));
            const segR = s * (0.37 - seg * 0.026);

            ctx.fillStyle = isFlashing ? '#fff' : '#dc2626';
            ctx.beginPath();
            ctx.arc(segX, segY - segR * 0.92, segR * 0.45, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isFlashing ? '#fff' : (seg % 2 === 0 ? '#facc15' : '#eab308');
            ctx.beginPath();
            ctx.arc(segX, segY, segR, 0, Math.PI * 2);
            ctx.fill();

            if (!isFlashing && highDetail3D && seg % 2 === 0) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
                ctx.beginPath();
                ctx.arc(segX + segR * 0.15, segY - segR * 0.32, segR * 0.35, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        ctx.fillStyle = isFlashing ? '#fff' : '#ffd700';
        ctx.beginPath();
        ctx.ellipse(s * 0.26, headNod * 0.8, s * 0.48, s * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#dc2626';
        ctx.stroke();

        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(s * 0.46, -s * 0.1 + headNod * 0.8, s * 0.08, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'manta_gold') {
        const wingFlap = finW * (s * 0.28);
        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 0.96, headNod);
        ctx.quadraticCurveTo(s * 0.25, -s * 1.08 + wingFlap, -s * 0.4, -s * 0.86 + wingFlap + bodyBend * 0.4);
        ctx.quadraticCurveTo(-s * 0.72, -s * 0.22 + bodyBend * 0.6, -s * 1.42, tailSwing * 0.55);
        ctx.quadraticCurveTo(-s * 0.72, s * 0.22 + bodyBend * 0.6, -s * 0.4, s * 0.86 - wingFlap + bodyBend * 0.4);
        ctx.quadraticCurveTo(s * 0.25, s * 1.08 - wingFlap, s * 0.96, headNod);
        ctx.closePath();
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
            ctx.beginPath();
            ctx.ellipse(s * 0.16, -s * 0.15 + bodyBend * 0.2, s * 0.46, s * 0.14, 0, 0, Math.PI * 2);
            ctx.fill();
        }

    } else if (f.type === 'swordfish') {
        ctx.strokeStyle = isFlashing ? '#fff' : '#67e8f9';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(s * 0.7, headNod * 0.7);
        ctx.lineTo(s * 1.65, headNod * 1.15);
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.75, bodyBend * 0.7);
        ctx.lineTo(-s * 1.38, -s * 0.58 + tailSwing);
        ctx.lineTo(-s * 1.14, tailSwing * 0.45);
        ctx.lineTo(-s * 1.38, s * 0.58 + tailSwing);
        ctx.closePath();
        ctx.fill();

        // Vây lưng cao đặc trưng cá kiếm
        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.beginPath();
        ctx.moveTo(s * 0.25, -s * 0.28 + bodyBend * 0.3);
        ctx.lineTo(-s * 0.2, -s * 0.72 + bodyBend * 0.45 - finBeat * 0.4);
        ctx.lineTo(-s * 0.45, -s * 0.26 + bodyBend * 0.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 0.94, headNod * 0.8);
        ctx.quadraticCurveTo(s * 0.08, -s * 0.4 + bodyBend * 0.5, -s * 0.86, bodyBend * 0.75);
        ctx.quadraticCurveTo(s * 0.08, s * 0.4 + bodyBend * 0.5, s * 0.94, headNod * 0.8);
        ctx.closePath();
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
            ctx.beginPath();
            ctx.ellipse(s * 0.16, -s * 0.13 + bodyBend * 0.35, s * 0.46, s * 0.09, 0, 0, Math.PI * 2);
            ctx.fill();
        }

    } else if (f.type === 'hammerhead') {
        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.8, bodyBend * 0.75);
        ctx.lineTo(-s * 1.44, -s * 0.62 + tailSwing);
        ctx.lineTo(-s * 1.16, tailSwing * 0.4);
        ctx.lineTo(-s * 1.44, s * 0.62 + tailSwing);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(s * 0.1, -s * 0.36 + bodyBend * 0.35);
        ctx.lineTo(-s * 0.24, -s * 0.82 + bodyBend * 0.45 - finBeat * 0.45);
        ctx.lineTo(-s * 0.42, -s * 0.32 + bodyBend * 0.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 0.88, headNod);
        ctx.quadraticCurveTo(s * 0.05, -s * 0.46 + bodyBend * 0.5, -s * 0.88, bodyBend * 0.75);
        ctx.quadraticCurveTo(s * 0.05, s * 0.46 + bodyBend * 0.5, s * 0.88, headNod);
        ctx.closePath();
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.beginPath();
            ctx.ellipse(s * 0.1, -s * 0.16 + bodyBend * 0.35, s * 0.42, s * 0.1, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.fillRect(s * 0.62, -s * 0.56 + headNod, s * 0.26, s * 1.12);

    } else if (f.type === 'jelly_emperor') {
        const bellPulse = 1 + headW * 0.11;
        ctx.strokeStyle = isFlashing ? '#fff' : f.accent;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (let t = -2; t <= 2; t++) {
            const ty = t * s * 0.16;
            const wave = Math.sin(phase * 0.9 + t * 0.8) * (s * 0.22);
            ctx.moveTo(-s * 0.08, ty);
            ctx.quadraticCurveTo(-s * 0.65, ty + wave, -s * 1.3, ty - wave + tailSwing * 0.25);
        }
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(s * 0.12, 0, s * 0.64 * bellPulse, s * 0.62 / Math.sqrt(bellPulse), 0, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
            ctx.beginPath();
            ctx.arc(s * 0.32, -s * 0.18, s * 0.18, 0, Math.PI * 2);
            ctx.fill();
        }

    } else if (f.type === 'jade_turtle') {
        const flap = finW * (s * 0.24);
        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.beginPath();
        ctx.ellipse(s * 0.2, -s * 0.62 + flap, s * 0.16, s * 0.3, 0.3 + finW * 0.22, 0, Math.PI * 2);
        ctx.ellipse(s * 0.2, s * 0.62 - flap, s * 0.16, s * 0.3, -0.3 - finW * 0.22, 0, Math.PI * 2);
        ctx.ellipse(s * 0.78, headNod * 0.6, s * 0.22, s * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, bodyBend * 0.2, s * 0.68, s * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();

        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.beginPath();
            ctx.ellipse(s * 0.08, -s * 0.18 + bodyBend * 0.15, s * 0.34, s * 0.14, -0.15, 0, Math.PI * 2);
            ctx.fill();
        }

    } else {
        // Cá thường / cá trung: sóng 3 pha đầu → thân uốn cong → đuôi vẫy + vây phân lớp 3D + highlight lưng
        const bodyH = s * (f.type === 'puffer' ? 0.78 : 0.58);

        // 1) Vây lưng (lớp sau)
        ctx.fillStyle = isFlashing ? '#ffffff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(s * 0.28, -bodyH * 0.78 + bodyBend * 0.3);
        ctx.quadraticCurveTo(-s * 0.08, -bodyH * 1.38 + bodyBend * 0.45 - finBeat * 0.4, -s * 0.44, -bodyH * 0.7 + bodyBend * 0.55);
        ctx.closePath();
        ctx.fill();

        // 2) Đuôi vẫy lệch pha mạnh nhất
        ctx.beginPath();
        ctx.moveTo(-s * 0.74, bodyBend * 0.75);
        ctx.lineTo(-s * 1.44, -s * 0.58 + tailSwing);
        ctx.lineTo(-s * 1.16, tailSwing * 0.42);
        ctx.lineTo(-s * 1.44, s * 0.58 + tailSwing);
        ctx.closePath();
        ctx.fill();

        // 3) Thân cá uốn cong theo midW
        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 0.98, headNod);
        ctx.quadraticCurveTo(s * 0.12, -bodyH * 1.12 + bodyBend * 0.5, -s * 0.86, bodyBend * 0.75);
        ctx.quadraticCurveTo(s * 0.12, bodyH * 1.12 + bodyBend * 0.5, s * 0.98, headNod);
        ctx.closePath();
        ctx.fill();

        // 4) Sọc cá hề (nếu là clown)
        if (f.type === 'clown' && !isFlashing) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(-s * 0.15, -bodyH * 0.86 + bodyBend * 0.35, s * 0.22, bodyH * 1.72);
            ctx.fillRect(s * 0.32, -bodyH * 0.68 + headNod * 0.4, s * 0.18, bodyH * 1.36);
        }

        // 5) Ánh sáng lưng & bóng bụng tạo khối 3D không tốn gradient/shadowBlur
        if (!isFlashing) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
            ctx.beginPath();
            ctx.ellipse(s * 0.18, -bodyH * 0.34 + bodyBend * 0.32, s * 0.46, bodyH * 0.22, -0.06, 0, Math.PI * 2);
            ctx.fill();

            if (highDetail3D) {
                ctx.fillStyle = 'rgba(2, 6, 23, 0.18)';
                ctx.beginPath();
                ctx.ellipse(s * 0.05, bodyH * 0.36 + bodyBend * 0.42, s * 0.48, bodyH * 0.2, 0.05, 0, Math.PI * 2);
                ctx.fill();
            }

            // 6) Vây ngực (lớp trước) đập nhịp nhàng
            ctx.fillStyle = f.accent || f.secondary;
            ctx.globalAlpha = 0.85;
            ctx.beginPath();
            ctx.ellipse(s * 0.08, bodyH * 0.22 + bodyBend * 0.35 + finBeat * 0.32, s * 0.24, bodyH * 0.16, 0.35 + finW * 0.32, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1.0;
        }

        // 7) Mắt có đồng tử đen tăng chiều sâu
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(s * 0.52, -s * 0.14 + headNod * 0.7, s * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(s * 0.56, -s * 0.14 + headNod * 0.7, s * 0.075, 0, Math.PI * 2);
        ctx.fill();
    }

    if (isFrozen) {
        ctx.fillStyle = 'rgba(125, 211, 252, 0.32)';
        ctx.fillRect(-s * 0.95, -s * 0.55, s * 1.9, s * 1.1);
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-s * 0.95, -s * 0.55, s * 1.9, s * 1.1);
    }

    ctx.restore();

    drawCreatureLabels(f);
}
