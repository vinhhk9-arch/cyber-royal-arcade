/**
 * CYBER ROYAL ARCADE - CẤU HÌNH CÂN BẰNG HẠ CÁ & RTP MÁY BẮN CÁ SIÊU THỊ (banca-rtp-config.js)
 * --------------------------------------------------------------------------------------------
 * File cấu hình tập trung cho toàn bộ hệ thống cân bằng (RTP + HP + Xác suất + Quỹ Bàn Pool).
 * - Dùng chung cho hiển thị thông số ở Client, đồng bộ cấu hình với Server Postgres
 *   (`private.banca_rtp_settings`), và chạy kịch bản mô phỏng kiểm chứng 100.000 phát bắn.
 * - Để tinh chỉnh độ khó / tỉ lệ hoàn trả về sau, chỉ cần chỉnh `targetRtp` (0.92 .. 0.96)
 *   hoặc các ngưỡng `pool` bên dưới rồi đồng bộ lên bảng cấu hình server.
 */
(function (root, factory) {
    const cfg = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = cfg;
    }
    if (root) {
        root.BANCA_RTP_CONFIG = cfg;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    return {
        version: '12.0.0',

        // 1. MỤC TIÊU HOÀN TRẢ (RTP: Return To Player)
        rtp: {
            targetRtp: 0.94,          // Mặc định 94.0% (nằm giữa dải chuẩn 92%–96%)
            minRtpBound: 0.92,        // Cận dưới cho phép khi cấu hình
            maxRtpBound: 0.96,        // Cận trên cho phép khi cấu hình
            missedBulletToPool: true  // Đạn nảy hết 10 lần không trúng cá vẫn cộng 94% vào Quỹ bàn để nhả lại cho người chơi
        },

        // 2. BẢNG GIÁ ĐẠN PHÁO & KỸ NĂNG (Server dùng bảng này làm chuẩn, không tin giá client gửi)
        weapons: {
            referenceBossBulletCost: 80, // Mức đạn chuẩn làm mốc hiển thị hũ Đại Boss chung bàn
            turretCosts: {
                1: 5,
                2: 12,
                3: 25,
                4: 45,
                5: 80
            },
            skillCosts: {
                freeze: 500,
                laser: 1200,
                electric: 1800
            },
            aoeDistribution: {
                maxBulletTargets: 4,     // Tối đa 4 cá trong 1 lưới nổ
                primaryWeight: 0.68,     // Cá trúng trực tiếp nhận 68% năng lượng viên đạn; 32% chia đều cá phụ trong lưới (tổng = 100%)
                maxLaserTargets: 8       // Tia Laze chia đều năng lượng 600 xu lên tối đa 8 mục tiêu xuyên qua
            }
        },

        // 3. QUỸ ĐIỂM CHUNG CỦA BÀN (ROOM/TABLE POOL) & CHU KỲ 3 PHA: ĂN (TIGHT) – GIỮ (NORMAL) – NHẢ (LOOSE)
        pool: {
            initialSeed: 8000,           // Quỹ vốn ban đầu của bàn mới (~100 phát đạn cấp 5)
            baselineTarget: 8000,        // Mức quỹ cân bằng mục tiêu (Pool_target)
            tightThresholdRatio: 0.68,   // Pool / Baseline < 0.68 (< 5.440 xu)  -> Pha ĂN (TIGHT)
            looseThresholdRatio: 1.32,   // Pool / Baseline > 1.32 (> 10.560 xu) -> Pha NHẢ (LOOSE)
            hysteresisRatio: 0.04,       // Vùng đệm chống nhảy pha liên tục ở biên
            emaSmoothingAlpha: 0.14,     // Hệ số làm mượt EMA cho phase_mult (tránh giật cục xác suất)

            // Hệ số điều tiết xác suất tổng theo tỷ lệ quỹ r = Pool / Baseline
            minTightMultiplier: 0.68,    // Khi quỹ cạn (r <= 0): giảm nhẹ xác suất để tích quỹ
            normalMultiplier: 1.00,      // Khi quỹ ổn định (r = 1.0): bám chuẩn RTP 94%
            maxLooseMultiplier: 1.75,    // Khi quỹ đầy (r >= 2.2): xả quỹ nổ giòn đã tay

            // Độ nhạy theo nhóm cá ở từng pha (cá nhỏ vẫn dễ ăn ở pha Tight để giữ nhịp giải trí)
            tierSensitivity: {
                small:   { tight: 0.45, loose: 0.70 },
                medium:  { tight: 0.70, loose: 0.90 },
                large:   { tight: 1.10, loose: 1.15 },
                special: { tight: 1.15, loose: 1.20 },
                boss:    { tight: 1.25, loose: 1.30 }
            },

            // Ngưỡng bảo vệ âm quỹ (ghi nhận âm/dương tự điều tiết nhưng không bao giờ vỡ quỹ)
            maxDeficitLargeAndBoss: -18000, // Mở rộng ngưỡng âm tạm thời cho trường hợp Boss nổ max khoảng dao động ở đạn lớn
            maxDeficitSmallMedium: -14000,  // Cá nhỏ / trung luôn cho nổ mượt tới ngưỡng đệm sâu để không bao giờ "đứng hình"
            logEveryNShots: 250             // Ghi log định kỳ trên server mỗi 250 phát bắn + mỗi lần đổi pha / nổ Boss
        },

        // 4. ĐƯỜNG CONG KẾT HỢP HP HAO HỤT + XÁC SUẤT THEO NHÓM CÁ
        // d = clamp(1 - hp / maxHp, 0, 1) là độ hao hụt HP hiện tại của cá.
        // phi(d) = earlyFactor (nếu d < minDepletionGate)
        //        = baseFactor + rampFactor * ((d - gate) / (1 - gate))^exponent (nếu d >= gate)
        tierCurves: {
            small: {
                minDepletionGate: 0.00,
                earlyFactor: 0.86,
                baseFactor: 0.86,
                rampFactor: 0.44,
                exponent: 1.00,
                maxKillProb: 0.85
            },
            medium: {
                minDepletionGate: 0.00,
                earlyFactor: 0.76,
                baseFactor: 0.76,
                rampFactor: 0.72,
                exponent: 1.00,
                maxKillProb: 0.60
            },
            large: {
                minDepletionGate: 0.05,
                earlyFactor: 0.35,
                baseFactor: 0.76,
                rampFactor: 1.08,
                exponent: 1.05,
                maxKillProb: 0.42
            },
            special: {
                minDepletionGate: 0.06,
                earlyFactor: 0.32,
                baseFactor: 0.76,
                rampFactor: 1.18,
                exponent: 1.08,
                maxKillProb: 0.35
            },
            boss: {
                minDepletionGate: 0.12,
                earlyFactor: 0.28,
                baseFactor: 0.78,
                rampFactor: 1.65,
                exponent: 1.12,
                maxKillProb: 0.25
            }
        },

        // 5. LUẬT CHỐNG KS RẺ TIỀN & CHIA THƯỞNG ĐÓNG GÓP ĐẠI BOSS (SERVER-AUTHORITATIVE)
        bossKsRule: {
            antiSnipeProgressThreshold: 0.30, // Khi Boss đã mất >= 30% HP
            minContributionRatioForFullOdds: 0.05, // Người mới bắn đóng góp < 5% tổng sát thương bị giảm tỷ lệ kết liễu
            lowContributionPenaltyMult: 0.35, // Hệ số phạt chống bắn ké 1 viên đạn nhỏ cuối trận
            enableTopContributorAssist: true, // Bật chia thưởng phụ cho người gánh sát thương chính nếu bị người khác kết liễu
            minTopContributorShareRatio: 0.25,// Người gánh sát thương phải đóng góp >= 25% tổng sát thương lên Boss
            finisherPayoutShare: 0.85,        // Người kết liễu (Last-Hit) nhận 85% hũ Boss + hiệu ứng Nổ Hũ
            topContributorAssistShare: 0.15   // Người đóng góp sát thương cao nhất (nếu khác người kết liễu) nhận 15% hũ phụ trợ
        },

        // 6. BẢNG HỆ SỐ THƯỞNG (MULTIPLIER) & HP NỘI BỘ CHO 15 LOÀI CÁ & ĐẠI BOSS
        // - Cá thường / trung / lớn: Thưởng = Giá_Đạn_Kết_Liễu * multiplier
        // - Cá đặc biệt: multiplier = directMultiplier (xu rơi ngay) + blastMultiplier (ngân sách nổ lan server cấp)
        // - Đại Boss: Hũ chung bàn = referenceBossBulletCost (80) * multiplier (khớp nhãn +XU trên đầu Boss cho cả 4 máy)
        species: {
            // Cá nhỏ (small)
            clown:                 { catIdx: 0, isBoss: false, tier: 'small',   multiplier: 2,   directMultiplier: 2,   blastMultiplier: 0,  baseHp: 65,    weight: 19 },
            angel:                 { catIdx: 1, isBoss: false, tier: 'small',   multiplier: 4,   directMultiplier: 4,   blastMultiplier: 0,  baseHp: 140,   weight: 15 },
            // Cá trung (medium)
            puffer:                { catIdx: 2, isBoss: false, tier: 'medium',  multiplier: 8,   directMultiplier: 8,   blastMultiplier: 0,  baseHp: 280,   weight: 11 },
            // Cá đặc biệt & Boss phụ
            drill_crab:            { catIdx: 3, isBoss: false, tier: 'special', multiplier: 45,  directMultiplier: 33,  blastMultiplier: 12, baseHp: 1550,  weight: 4.2 },
            lightning_fish:        { catIdx: 4, isBoss: false, tier: 'special', multiplier: 28,  directMultiplier: 20,  blastMultiplier: 8,  baseHp: 960,   weight: 7 },
            nuke_fish:             { catIdx: 5, isBoss: false, tier: 'special', multiplier: 55,  directMultiplier: 38,  blastMultiplier: 17, baseHp: 1900,  weight: 2.5 },
            // Cá lớn (large)
            manta_gold:            { catIdx: 6, isBoss: false, tier: 'large',   multiplier: 15,  directMultiplier: 15,  blastMultiplier: 0,  baseHp: 520,   weight: 11 },
            swordfish:             { catIdx: 7, isBoss: false, tier: 'large',   multiplier: 18,  directMultiplier: 18,  blastMultiplier: 0,  baseHp: 620,   weight: 10 },
            hammerhead:            { catIdx: 8, isBoss: false, tier: 'large',   multiplier: 22,  directMultiplier: 22,  blastMultiplier: 0,  baseHp: 760,   weight: 9 },
            jelly_emperor:         { catIdx: 9, isBoss: false, tier: 'large',   multiplier: 26,  directMultiplier: 26,  blastMultiplier: 0,  baseHp: 900,   weight: 8 },
            jade_turtle:           { catIdx: 10, isBoss: false, tier: 'large',  multiplier: 32,  directMultiplier: 32,  blastMultiplier: 0,  baseHp: 1100,  weight: 8 },
            // 4 Đại Boss (boss)
            boss_kraken:           { catIdx: 0, isBoss: true,  tier: 'boss',    multiplier: 60,  directMultiplier: 60,  blastMultiplier: 0,  baseHp: 2600,  jackpot: 4800 },
            boss_megalodon:        { catIdx: 1, isBoss: true,  tier: 'boss',    multiplier: 90,  directMultiplier: 90,  blastMultiplier: 0,  baseHp: 3900,  jackpot: 7200 },
            boss_leviathan_turtle: { catIdx: 2, isBoss: true,  tier: 'boss',    multiplier: 130, directMultiplier: 130, blastMultiplier: 0,  baseHp: 5600,  jackpot: 10400 },
            boss_sea_dragon:       { catIdx: 3, isBoss: true,  tier: 'boss',    multiplier: 225, directMultiplier: 225, blastMultiplier: 0,  baseHp: 9500,  jackpot: 18000 }
        }
    };
});
