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
        name: 'Cua Máy Khoan',
        tier: 'special',
        size: 48,
        speed: 1.32,
        hp: 680,
        armor: 0.22,
        reward: 240,
        exp: 80,
        primary: '#f97316',
        secondary: '#38bdf8',
        accent: '#fef08a',
        weight: 6.5
    },
    {
        id: 'lightning_fish',
        name: 'Cá Sét Cao Áp',
        tier: 'special',
        size: 48,
        speed: 1.48,
        hp: 620,
        armor: 0.20,
        reward: 220,
        exp: 75,
        primary: '#00f2fe',
        secondary: '#facc15',
        accent: '#ffffff',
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

function serializeFishPacket(f, nowMs = getRoomServerMs()) {
    return {
        fid: f.fid,
        boss: f.tier === 'boss' ? 1 : 0,
        idx: f.catIdx || 0,
        x: Number(f.x.toFixed(1)),
        by: Math.round(f.baseY),
        d: f.dir,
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
        at: nowMs
    };
}

function computePredictedFishX(pkt, nowMs) {
    const sentAt = Number(pkt.at) || nowMs;
    const elapsedSec = Math.max(0, Math.min(2.8, (nowMs - sentAt) / 1000));
    const freezeMul = (Number(pkt.fm) || 0) > 0 ? 0.08 : 1.0;
    const enrageMul = (pkt.boss === 1 && pkt.hp < pkt.mhp * 0.4) ? 1.35 : 1.0;
    return Number(pkt.x) + (Number(pkt.sp) * 60 * freezeMul * enrageMul * Number(pkt.d)) * elapsedSec;
}

function spawnFishFromNetwork(pkt, silentBossBanner = false, snapTimestampMs = 0) {
    if (!pkt || !pkt.fid) return null;
    const nowMs = getRoomServerMs();
    if (!pkt.at && snapTimestampMs) pkt.at = snapTimestampMs;

    for (let i = 0; i < fishes.length; i++) {
        if (fishes[i].fid === pkt.fid) return fishes[i];
    }
    if (pkt.fid >= nextFishUid) nextFishUid = pkt.fid + 1;

    const startX = computePredictedFishX(pkt, nowMs);
    const frozenUntilMs = (Number(pkt.fm) || 0) > 0 ? (nowMs + Number(pkt.fm)) : 0;
    const startY = pkt.by + Math.sin(nowMs * pkt.wf + pkt.wo) * pkt.wa;

    if (pkt.boss === 1) {
        const chosen = BOSS_CATALOG[(pkt.idx || 0) % BOSS_CATALOG.length];
        const formattedReward = formatFishReward(pkt.rw || chosen.reward);
        const bossObj = {
            fid: pkt.fid,
            catIdx: pkt.idx || 0,
            type: chosen.id,
            name: chosen.name,
            tier: 'boss',
            x: startX,
            y: startY,
            baseY: pkt.by,
            dir: pkt.d,
            size: chosen.size,
            speed: pkt.sp || chosen.speed,
            hp: pkt.hp,
            maxHp: pkt.mhp,
            armor: chosen.armor || 0.3,
            reward: pkt.rw || chosen.reward,
            rewardFormatted: formattedReward,
            bossTagText: `👑 ${chosen.name} (+${formattedReward} XU)`,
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
                subtext: `BÀN 4 NGƯỜI • AI HẠ GỤC BOSS NHẬN TRỌN +${formattedReward} XU!`,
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
        x: startX,
        y: startY,
        baseY: pkt.by,
        dir: pkt.d,
        size: chosen.size,
        speed: pkt.sp || chosen.speed,
        hp: pkt.hp,
        maxHp: pkt.mhp,
        armor: chosen.armor || 0.1,
        reward: scaledReward,
        rewardFormatted: formatFishReward(scaledReward),
        specialTag: chosen.tier === 'special' ? `★ ${chosen.name.toUpperCase()} ★` : '',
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

    const fromLeft = Math.random() < 0.5;
    const margin = chosen.size * 2.1;
    // Vùng bơi an toàn y = 96..494, không chạm 2 trụ trên (y=42) và khay dưới (y=534)
    const yPos = 96 + Math.random() * (WORLD_H - 202);
    // Độ khó & máu cá chuẩn hóa theo bảng cấu hình Server để thanh HP hiển thị khớp 100% với Server
    const scaledReward = chosen.reward;
    const scaledHp = Math.round(chosen.hp);

    const newFish = {
        fid: nextFishUid++,
        catIdx: chosenIdx,
        type: chosen.id,
        name: chosen.name,
        tier: chosen.tier,
        x: spreadAcrossScreen ? (100 + Math.random() * (WORLD_W - 200)) : (fromLeft ? -margin : WORLD_W + margin),
        y: yPos,
        baseY: yPos,
        dir: fromLeft ? 1 : -1,
        size: chosen.size,
        speed: Number((chosen.speed * (0.92 + Math.random() * 0.22)).toFixed(3)),
        hp: scaledHp,
        maxHp: scaledHp,
        armor: chosen.armor || 0.1,
        reward: scaledReward,
        rewardFormatted: formatFishReward(scaledReward),
        specialTag: chosen.tier === 'special' ? `★ ${chosen.name.toUpperCase()} ★` : '',
        exp: chosen.exp,
        primary: chosen.primary,
        secondary: chosen.secondary,
        accent: chosen.accent,
        waveAmp: chosen.tier === 'large' || chosen.tier === 'special' ? (10 + Math.random() * 12) : (13 + Math.random() * 16),
        waveFreq: 0.0018 + Math.random() * 0.0013,
        waveOffset: Math.random() * Math.PI * 2,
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
    const scaledHp = Math.round(chosen.hp);
    const scaledReward = Math.round(chosen.reward);
    const formattedReward = formatFishReward(scaledReward);
    const nowMs = getRoomServerMs();

    const newBoss = {
        fid: nextFishUid++,
        catIdx: chosenIdx,
        type: chosen.id,
        name: chosen.name,
        tier: 'boss',
        x: customStartX !== null ? customStartX : (fromLeft ? -margin : WORLD_W + margin),
        y: yPos,
        baseY: yPos,
        dir: fromLeft ? 1 : -1,
        size: chosen.size,
        speed: chosen.speed,
        hp: scaledHp,
        maxHp: scaledHp,
        armor: chosen.armor || 0.3,
        reward: scaledReward,
        rewardFormatted: formattedReward,
        bossTagText: `👑 ${chosen.name} (+${formattedReward} XU)`,
        exp: chosen.exp,
        primary: chosen.primary,
        secondary: chosen.secondary,
        accent: chosen.accent,
        waveAmp: 15 + Math.random() * 12,
        waveFreq: 0.0014,
        waveOffset: Math.random() * Math.PI * 2,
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
            subtext: `GIÁP CỨNG • AI KẾT LIỄU BOSS NHẬN TRỌN +${formattedReward} XU!`,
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

let fishSpawnersStarted = false;
function initFishSpawners() {
    if (fishSpawnersStarted) return;
    fishSpawnersStarted = true;

    setInterval(() => {
        if (!document.hidden && !window.arcadeIsPortraitLocked && isAuthoritativeHost()) {
            spawnRegularOrLargeFish(false);
        }
    }, SPAWN_FISH_INTERVAL_MS);

    setInterval(() => {
        if (!document.hidden && !window.arcadeIsPortraitLocked && isAuthoritativeHost() && countActiveBosses() < 3) {
            spawnBoss();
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

        addFloatingText(fish.x, fish.y - 25, `⚡ SÉT LAN (${struckCount} MỤC TIÊU)!`, '#facc15', 1.15);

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
// 5. VẼ ĐỒ HỌA VECTOR CHO TỪNG LOÀI CÁ (TỐI ƯU ANTI-LAG)
// =========================================================
function drawCreature(f, roomNowMs) {
    const isFrozen = f.frozenUntilMs > roomNowMs;
    ctx.save();
    ctx.translate(f.x, f.y);

    const vy = Math.cos(roomNowMs * f.waveFreq + f.waveOffset) * f.waveAmp * f.waveFreq * 14;
    const tilt = Math.atan2(vy, f.speed) * 0.32;
    if (f.dir === -1) ctx.scale(-1, 1);
    ctx.rotate(tilt);

    const s = f.size;
    const isFlashing = f.hitFlash > 0;
    const animTime = (isFrozen || f.stunFrames > 0) ? roomNowMs * 0.15 : roomNowMs;
    const tailSwing = Math.sin(animTime * 0.014 * f.speed + f.waveOffset) * (s * 0.22);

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
        ctx.strokeStyle = isFlashing ? '#ffffff' : '#facc15';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        for (const side of [-1, 1]) {
            for (let leg = -1; leg <= 1; leg++) {
                const ly = side * s * 0.48;
                const lx = leg * s * 0.26;
                ctx.moveTo(lx, ly * 0.5);
                ctx.lineTo(lx - 6, ly + side * Math.sin(animTime * 0.02 + leg) * 5);
            }
        }
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.72, s * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#ffffff' : '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(s * 0.5, -s * 0.28);
        ctx.lineTo(s * 1.28, 0);
        ctx.lineTo(s * 0.5, s * 0.28);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(s * 0.65, -s * 0.18);
        ctx.lineTo(s * 0.85, s * 0.18);
        ctx.moveTo(s * 0.9, -s * 0.1);
        ctx.lineTo(s * 1.05, s * 0.1);
        ctx.stroke();

    } else if (f.type === 'lightning_fish') {
        ctx.fillStyle = isFlashing ? '#ffffff' : '#facc15';
        ctx.beginPath();
        ctx.moveTo(-s * 0.75, 0);
        ctx.lineTo(-s * 1.38, -s * 0.52 + tailSwing);
        ctx.lineTo(-s * 1.15, 0);
        ctx.lineTo(-s * 1.38, s * 0.52 + tailSwing);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.88, s * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(s * 0.35, -s * 0.18);
        ctx.lineTo(-s * 0.05, s * 0.02);
        ctx.lineTo(s * 0.1, s * 0.05);
        ctx.lineTo(-s * 0.35, s * 0.2);
        ctx.lineTo(s * 0.05, -s * 0.02);
        ctx.lineTo(-s * 0.1, -s * 0.06);
        ctx.closePath();
        ctx.fill();

    } else if (f.type === 'nuke_fish') {
        ctx.strokeStyle = isFlashing ? '#ffffff' : '#facc15';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI * 2) / 8;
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
            const wave1 = Math.sin(animTime * 0.008 + t * 0.9) * (s * 0.24);
            const wave2 = Math.cos(animTime * 0.008 + t * 0.9) * (s * 0.3);
            ctx.moveTo(-s * 0.2, spreadY * 0.5);
            ctx.bezierCurveTo(
                -s * 0.7, spreadY + wave1,
                -s * 1.15, spreadY + wave2,
                -s * 1.55, spreadY * 1.2 + wave1
            );
        }
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 1.05, 0);
        ctx.quadraticCurveTo(s * 0.4, -s * 0.75, -s * 0.35, -s * 0.52);
        ctx.lineTo(-s * 0.25, s * 0.52);
        ctx.quadraticCurveTo(s * 0.4, s * 0.75, s * 1.05, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.accent;
        ctx.beginPath();
        ctx.ellipse(s * 0.25, 0, s * 0.42, s * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(s * 0.25, -s * 0.2, s * 0.14, 0, Math.PI * 2);
        ctx.arc(s * 0.25, s * 0.2, s * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(s * 0.29, -s * 0.2, s * 0.06, 0, Math.PI * 2);
        ctx.arc(s * 0.29, s * 0.2, s * 0.06, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'boss_megalodon') {
        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.85, 0);
        ctx.lineTo(-s * 1.55, -s * 0.7 + tailSwing);
        ctx.lineTo(-s * 1.25, tailSwing * 0.3);
        ctx.lineTo(-s * 1.55, s * 0.7 + tailSwing);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : '#991b1b';
        ctx.beginPath();
        ctx.moveTo(s * 0.1, -s * 0.45);
        ctx.lineTo(-s * 0.35, -s * 1.05);
        ctx.lineTo(-s * 0.55, -s * 0.42);
        ctx.moveTo(s * 0.15, s * 0.4);
        ctx.lineTo(-s * 0.25, s * 0.98);
        ctx.lineTo(-s * 0.45, s * 0.38);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 1.2, 0);
        ctx.quadraticCurveTo(s * 0.45, -s * 0.65, -s * 0.95, -s * 0.22);
        ctx.lineTo(-s * 0.95, s * 0.22);
        ctx.quadraticCurveTo(s * 0.45, s * 0.65, s * 1.2, 0);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let g = -1; g <= 1; g++) {
            ctx.moveTo(g * s * 0.22, -s * 0.38);
            ctx.lineTo(g * s * 0.22 - 12, s * 0.38);
        }
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(s * 0.68, -s * 0.15, s * 0.11, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'boss_leviathan_turtle') {
        const flap = Math.sin(animTime * 0.009 + f.waveOffset) * 0.28;
        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(s * 0.32, side * s * 0.55);
            ctx.rotate(side * (0.4 + flap));
            ctx.beginPath();
            ctx.ellipse(0, side * s * 0.2, s * 0.22, s * 0.38, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.beginPath();
        ctx.ellipse(s * 0.88, 0, s * 0.28, s * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : '#f59e0b';
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.78, s * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#fff' : '#fef08a';
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.42, s * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'boss_sea_dragon') {
        for (let seg = 7; seg >= 1; seg--) {
            const segX = -seg * s * 0.22;
            const segY = Math.sin(animTime * 0.011 - seg * 0.55 + f.waveOffset) * (s * 0.22);
            const segR = s * (0.36 - seg * 0.025);

            ctx.fillStyle = isFlashing ? '#fff' : '#dc2626';
            ctx.beginPath();
            ctx.arc(segX, segY - segR * 0.95, segR * 0.45, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isFlashing ? '#fff' : (seg % 2 === 0 ? '#facc15' : '#eab308');
            ctx.beginPath();
            ctx.arc(segX, segY, segR, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.fillStyle = isFlashing ? '#fff' : '#ffd700';
        ctx.beginPath();
        ctx.ellipse(s * 0.25, 0, s * 0.48, s * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#dc2626';
        ctx.stroke();

        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(s * 0.45, -s * 0.1, s * 0.08, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'manta_gold') {
        const wingFlap = Math.sin(animTime * 0.011 + f.waveOffset) * (s * 0.22);
        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.moveTo(s * 0.95, 0);
        ctx.quadraticCurveTo(s * 0.25, -s * 1.05 + wingFlap, -s * 0.4, -s * 0.85 + wingFlap);
        ctx.quadraticCurveTo(-s * 0.7, -s * 0.25, -s * 1.35, tailSwing * 0.4);
        ctx.quadraticCurveTo(-s * 0.7, s * 0.25, -s * 0.4, s * 0.85 - wingFlap);
        ctx.quadraticCurveTo(s * 0.25, s * 1.05 - wingFlap, s * 0.95, 0);
        ctx.closePath();
        ctx.fill();

    } else if (f.type === 'swordfish') {
        ctx.strokeStyle = isFlashing ? '#fff' : '#67e8f9';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(s * 0.7, 0);
        ctx.lineTo(s * 1.65, 0);
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.75, 0);
        ctx.lineTo(-s * 1.35, -s * 0.55 + tailSwing);
        ctx.lineTo(-s * 1.15, 0);
        ctx.lineTo(-s * 1.35, s * 0.55 + tailSwing);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.92, s * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();

    } else if (f.type === 'hammerhead') {
        ctx.fillStyle = isFlashing ? '#fff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.8, 0);
        ctx.lineTo(-s * 1.4, -s * 0.58 + tailSwing);
        ctx.lineTo(-s * 1.4, s * 0.58 + tailSwing);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.9, s * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.fillRect(s * 0.62, -s * 0.56, s * 0.26, s * 1.12);

    } else if (f.type === 'jelly_emperor') {
        ctx.strokeStyle = isFlashing ? '#fff' : f.accent;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (let t = -2; t <= 2; t++) {
            const ty = t * s * 0.16;
            const wave = Math.sin(animTime * 0.01 + t) * (s * 0.18);
            ctx.moveTo(-s * 0.1, ty);
            ctx.quadraticCurveTo(-s * 0.65, ty + wave, -s * 1.25, ty - wave);
        }
        ctx.stroke();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.arc(s * 0.1, 0, s * 0.65, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fill();

    } else if (f.type === 'jade_turtle') {
        const flap = Math.sin(animTime * 0.012 + f.waveOffset) * (s * 0.2);
        ctx.fillStyle = isFlashing ? '#fff' : f.accent;
        ctx.beginPath();
        ctx.ellipse(s * 0.2, -s * 0.62 + flap, s * 0.16, s * 0.28, 0.3, 0, Math.PI * 2);
        ctx.ellipse(s * 0.2, s * 0.62 - flap, s * 0.16, s * 0.28, -0.3, 0, Math.PI * 2);
        ctx.ellipse(s * 0.78, 0, s * 0.22, s * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#fff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.68, s * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();

    } else {
        ctx.fillStyle = isFlashing ? '#ffffff' : f.secondary;
        ctx.beginPath();
        ctx.moveTo(-s * 0.75, 0);
        ctx.lineTo(-s * 1.4, -s * 0.55 + tailSwing);
        ctx.lineTo(-s * 1.4, s * 0.55 + tailSwing);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isFlashing ? '#ffffff' : f.primary;
        ctx.beginPath();
        ctx.ellipse(0, 0, s, s * (f.type === 'puffer' ? 0.78 : 0.6), 0, 0, Math.PI * 2);
        ctx.fill();

        if (f.type === 'clown' && !isFlashing) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(-s * 0.15, -s * 0.52, s * 0.22, s * 1.04);
            ctx.fillRect(s * 0.32, -s * 0.42, s * 0.18, s * 0.84);
        }

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(s * 0.52, -s * 0.14, s * 0.15, 0, Math.PI * 2);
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

    // Thanh máu mini & nhãn cho Boss / Cá đặc biệt để 4 người chơi cùng nhìn thấy máu thực tế đang tụt
    if (f.tier === 'boss') {
        const by = f.y - f.size * 0.82 - 14;
        const barW = 92;
        const barH = 5;
        const hpRatio = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)));

        ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
        ctx.fillRect(f.x - barW / 2 - 1, by + 3, barW + 2, barH + 2);
        ctx.fillStyle = hpRatio < 0.35 ? '#ef4444' : '#facc15';
        ctx.fillRect(f.x - barW / 2, by + 4, barW * hpRatio, barH);

        ctx.font = '800 11px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = hpRatio < 0.35 ? '#f87171' : '#fef08a';
        ctx.fillText(f.bossTagText, f.x, by);
    } else if (f.tier === 'special') {
        const by = f.y - f.size * 0.95 - 8;
        ctx.font = '800 10px Chakra Petch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = f.type === 'nuke_fish' ? '#f87171' : f.accent;
        ctx.fillText(f.specialTag, f.x, by);
    }
}
