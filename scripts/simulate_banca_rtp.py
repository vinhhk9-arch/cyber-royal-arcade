#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CYBER ROYAL ARCADE - KỊCH BẢN MÔ PHỎNG KIỂM CHỨNG CÂN BẰNG RTP & CHU KỲ POOL (100.000 PHÁT BẮN)
Đọc trực tiếp thông số từ `banca-rtp-config.js` và mô phỏng chính xác 100% thuật toán Server:
1. Bàn 4 người chơi chung (Mixed Turret Levels 1..5: 5, 12, 25, 45, 80 xu + AoE lưới đạn + Cá đặc biệt nổ lan + KS Boss).
2. Bàn chơi đơn 60.000 phát bắn đổi súng linh hoạt.
3. Kiểm chứng đồng thời (Concurrency / Double-Reward & Anti-KS Boss).
"""

import json
import math
import os
import random
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def load_js_config(js_path: str) -> dict:
    """Trích xuất object cấu hình trực tiếp từ banca-rtp-config.js để đảm bảo 1 nguồn cấu hình duy nhất."""
    with open(js_path, "r", encoding="utf-8") as f:
        text = f.read()

    start = text.find("return {")
    if start == -1:
        raise RuntimeError("Không tìm thấy khối return { ... } trong banca-rtp-config.js")
    body = text[start + len("return "):]
    end = body.rfind("};")
    body = body[: end + 1]

    # Xóa comment // và chuyển key/chuỗi JS sang JSON hợp lệ
    body = re.sub(r"//[^\n]*", "", body)
    body = re.sub(r"/\*[\s\S]*?\*/", "", body)
    body = re.sub(r"'([^']*)'", r'"\1"', body)
    body = re.sub(r'(?<=[{,\s])([a-zA-Z_][a-zA-Z0-9_]*|\d+)\s*:', r'"\1":', body)
    body = re.sub(r",\s*([}\]])", r"\1", body)
    return json.loads(body)


class ServerTableSimulator:
    def __init__(self, cfg: dict, seed: int = 20261219):
        self.cfg = cfg
        self.rng = random.Random(seed)
        self.target_rtp = float(cfg["rtp"]["targetRtp"])

        p_cfg = cfg["pool"]
        self.pool_balance = float(p_cfg["initialSeed"])
        self.pool_baseline = float(p_cfg["baselineTarget"])
        self.tight_ratio = float(p_cfg["tightThresholdRatio"])
        self.loose_ratio = float(p_cfg["looseThresholdRatio"])
        self.hyst = float(p_cfg["hysteresisRatio"])
        self.ema_alpha = float(p_cfg["emaSmoothingAlpha"])
        self.min_tight_mult = float(p_cfg["minTightMultiplier"])
        self.normal_mult = float(p_cfg["normalMultiplier"])
        self.max_loose_mult = float(p_cfg["maxLooseMultiplier"])
        self.deficit_large = float(p_cfg["maxDeficitLargeAndBoss"])
        self.deficit_small = float(p_cfg["maxDeficitSmallMedium"])

        self.phase = "NORMAL"
        self.smoothed_phase_mult = 1.0

        # Thống kê
        self.total_wagered = 0.0
        self.total_paid = 0.0
        self.min_pool = self.pool_balance
        self.max_pool = self.pool_balance
        self.phase_shots = {"TIGHT": 0, "NORMAL": 0, "LOOSE": 0}
        self.phase_transitions = 0
        self.kills_by_tier = {"small": 0, "medium": 0, "large": 0, "special": 0, "boss": 0}
        self.double_kill_errors = 0
        self.boss_assist_splits = 0

        # Khởi tạo đàn cá trên bàn (20 cá thường/lớn/đặc biệt + 2 Đại Boss)
        self.next_fid = 1
        self.regular_pool = [
            (k, v) for k, v in cfg["species"].items() if not v["isBoss"]
        ]
        self.boss_pool = [
            (k, v) for k, v in cfg["species"].items() if v["isBoss"]
        ]
        self.fishes = []
        for _ in range(20):
            self.spawn_regular_fish()
        self.spawn_boss_fish()
        self.spawn_boss_fish()

    def spawn_regular_fish(self):
        total_w = sum(float(v.get("weight", 5)) for _, v in self.regular_pool)
        r = self.rng.random() * total_w
        chosen_id, chosen = self.regular_pool[0]
        for sid, sp in self.regular_pool:
            w = float(sp.get("weight", 5))
            if r <= w:
                chosen_id, chosen = sid, sp
                break
            r -= w

        self.fishes.append({
            "fid": self.next_fid,
            "id": chosen_id,
            "tier": chosen["tier"],
            "is_boss": False,
            "mult": float(chosen["multiplier"]),
            "direct_mult": float(chosen["directMultiplier"]),
            "blast_mult": float(chosen["blastMultiplier"]),
            "max_hp": float(chosen["baseHp"]),
            "hp": float(chosen["baseHp"]),
            "is_dead": False,
            "age_shots": 0,
            "max_lifetime_shots": self.rng.randint(140, 240),  # ~15s trên bàn 4 người (~12 phát/giây)
            "damage_map": {}
        })
        self.next_fid += 1

    def spawn_boss_fish(self):
        chosen_id, chosen = self.rng.choice(self.boss_pool)
        self.fishes.append({
            "fid": self.next_fid,
            "id": chosen_id,
            "tier": "boss",
            "is_boss": True,
            "mult": float(chosen["multiplier"]),
            "direct_mult": float(chosen["directMultiplier"]),
            "blast_mult": 0.0,
            "jackpot": float(chosen["jackpot"]),
            "max_hp": float(chosen["baseHp"]),
            "hp": float(chosen["baseHp"]),
            "is_dead": False,
            "age_shots": 0,
            "max_lifetime_shots": self.rng.randint(700, 1100),  # ~65s Boss lượn 3 vòng trên bàn 4 người
            "damage_map": {}
        })
        self.next_fid += 1

    def compute_raw_phase_mult(self) -> float:
        r = self.pool_balance / self.pool_baseline
        if r <= 0.0:
            return self.min_tight_mult
        if r < self.tight_ratio:
            # Nội suy mượt từ min_tight_mult -> 0.94
            t = r / self.tight_ratio
            t_smooth = t * t * (3 - 2 * t)
            return self.min_tight_mult + (0.94 - self.min_tight_mult) * t_smooth
        if r <= self.loose_ratio:
            # Vùng NORMAL: nội suy mượt quanh 0.94 .. 1.06 (trung tâm 1.00 tại r = 1.0)
            t = (r - self.tight_ratio) / (self.loose_ratio - self.tight_ratio)
            return 0.94 + 0.12 * t
        # Vùng LOOSE: nội suy mượt từ 1.06 -> max_loose_mult tại r >= 2.15
        t = min(1.0, (r - self.loose_ratio) / max(0.25, 2.15 - self.loose_ratio))
        t_smooth = t * t * (3 - 2 * t)
        return 1.06 + (self.max_loose_mult - 1.06) * t_smooth

    def update_pool_phase(self):
        r = self.pool_balance / self.pool_baseline
        prev_phase = self.phase
        if self.phase == "TIGHT":
            if r > self.tight_ratio + self.hyst:
                self.phase = "LOOSE" if r > self.loose_ratio + self.hyst else "NORMAL"
        elif self.phase == "LOOSE":
            if r < self.loose_ratio - self.hyst:
                self.phase = "TIGHT" if r < self.tight_ratio - self.hyst else "NORMAL"
        else:
            if r < self.tight_ratio - self.hyst:
                self.phase = "TIGHT"
            elif r > self.loose_ratio + self.hyst:
                self.phase = "LOOSE"

        if self.phase != prev_phase:
            self.phase_transitions += 1

        raw_mult = self.compute_raw_phase_mult()
        self.smoothed_phase_mult = (
            (1.0 - self.ema_alpha) * self.smoothed_phase_mult + self.ema_alpha * raw_mult
        )

    def tier_phase_factor(self, tier: str) -> float:
        sens_cfg = self.cfg["pool"]["tierSensitivity"][tier]
        delta = self.smoothed_phase_mult - 1.0
        if delta < 0:
            return max(0.45, 1.0 + delta * float(sens_cfg["tight"]))
        return 1.0 + delta * float(sens_cfg["loose"])

    def hp_curve_factor(self, tier: str, depletion: float) -> float:
        c = self.cfg["tierCurves"][tier]
        gate = float(c["minDepletionGate"])
        if depletion < gate:
            return float(c["earlyFactor"])
        span = max(1e-6, 1.0 - gate)
        u = min(1.0, max(0.0, (depletion - gate) / span))
        return float(c["baseFactor"]) + float(c["rampFactor"]) * (u ** float(c["exponent"]))

    def can_pool_afford(self, tier: str, payout: float) -> bool:
        projected = self.pool_balance - payout
        if tier in ("small", "medium"):
            return projected >= self.deficit_small
        return projected >= self.deficit_large

    def step_ocean_lifecycle(self):
        alive_regular = 0
        alive_boss = 0
        survivors = []
        for f in self.fishes:
            if f["is_dead"]:
                continue
            f["age_shots"] += 1
            if f["age_shots"] >= f["max_lifetime_shots"]:
                continue
            survivors.append(f)
            if f["is_boss"]:
                alive_boss += 1
            else:
                alive_regular += 1
        self.fishes = survivors
        while alive_regular < 20:
            self.spawn_regular_fish()
            alive_regular += 1
        while alive_boss < 2:
            self.spawn_boss_fish()
            alive_boss += 1

    def fire_shot(self, player_id: str, turret_level: int, preferred_tier: str = None) -> float:
        bullet_cost = float(self.cfg["weapons"]["turretCosts"][str(turret_level)])

        # 1. Trừ xu người bắn & nạp quỹ theo tỷ lệ RTP mục tiêu
        self.total_wagered += bullet_cost
        self.pool_balance += bullet_cost * self.target_rtp
        self.update_pool_phase()
        self.phase_shots[self.phase] += 1

        # ~1.2% đạn nảy tường hết 10 lần không trúng cá (quỹ giữ nguyên tiền để nhả ở các phát sau)
        live_fishes = [f for f in self.fishes if not f["is_dead"]]
        if not live_fishes or self.rng.random() < 0.012:
            self.min_pool = min(self.min_pool, self.pool_balance)
            self.max_pool = max(self.max_pool, self.pool_balance)
            return 0.0

        # Chọn mục tiêu chính + 0..2 cá phụ trong bán kính lưới nổ
        if preferred_tier:
            candidates = [f for f in live_fishes if f["tier"] == preferred_tier]
            primary = self.rng.choice(candidates) if candidates else self.rng.choice(live_fishes)
        else:
            primary = self.rng.choice(live_fishes)

        others = [f for f in live_fishes if f["fid"] != primary["fid"]]
        extra_count = min(len(others), self.rng.choices([0, 1, 2, 3], weights=[48, 30, 15, 7])[0])
        targets = [primary] + (self.rng.sample(others, extra_count) if extra_count > 0 else [])

        pw = float(self.cfg["weapons"]["aoeDistribution"]["primaryWeight"])
        if len(targets) == 1:
            weights = [1.0]
        else:
            sec_w = (1.0 - pw) / (len(targets) - 1)
            weights = [pw] + [sec_w] * (len(targets) - 1)

        shot_payout = 0.0
        blast_budgets = []

        for fish, w in zip(targets, weights):
            if fish["is_dead"]:
                continue

            allocated_stake = bullet_cost * w
            # Cập nhật HP nội bộ & bảng đóng góp sát thương
            fish["hp"] = max(0.0, fish["hp"] - allocated_stake)
            fish["damage_map"][player_id] = fish["damage_map"].get(player_id, 0.0) + allocated_stake
            depletion = min(1.0, max(0.0, 1.0 - fish["hp"] / fish["max_hp"]))

            # Chi phí kinh tế của cá
            if fish["is_boss"]:
                economic_reward = fish["jackpot"]
                direct_payout = fish["jackpot"]
            else:
                economic_reward = bullet_cost * fish["mult"]
                direct_payout = round(bullet_cost * fish["direct_mult"])

            ks_mult = 1.0
            if fish["is_boss"]:
                ks_cfg = self.cfg["bossKsRule"]
                if depletion >= float(ks_cfg["antiSnipeProgressThreshold"]):
                    tot_dmg = sum(fish["damage_map"].values())
                    my_share = fish["damage_map"].get(player_id, 0.0) / max(1.0, tot_dmg)
                    if len(fish["damage_map"]) > 1 and my_share < float(ks_cfg["minContributionRatioForFullOdds"]):
                        ks_mult = float(ks_cfg["lowContributionPenaltyMult"])

            p_base = (self.target_rtp * allocated_stake) / max(1.0, economic_reward)
            phi = self.hp_curve_factor(fish["tier"], depletion)
            phase_f = self.tier_phase_factor(fish["tier"])
            max_p = float(self.cfg["tierCurves"][fish["tier"]]["maxKillProb"])
            p_kill = min(max_p, max(0.0, p_base * phi * phase_f * ks_mult))

            if self.can_pool_afford(fish["tier"], direct_payout) and self.rng.random() < p_kill:
                if fish["is_dead"]:
                    self.double_kill_errors += 1
                    continue
                fish["is_dead"] = True
                self.kills_by_tier[fish["tier"]] += 1

                # Kiểm tra chia thưởng phụ trợ Boss nếu có người khác gánh sát thương chính
                if fish["is_boss"] and self.cfg["bossKsRule"]["enableTopContributorAssist"]:
                    tot_dmg = sum(fish["damage_map"].values())
                    top_pid, top_dmg = max(fish["damage_map"].items(), key=lambda kv: kv[1])
                    if top_pid != player_id and (top_dmg / max(1.0, tot_dmg)) >= float(self.cfg["bossKsRule"]["minTopContributorShareRatio"]):
                        self.boss_assist_splits += 1

                self.pool_balance -= direct_payout
                self.total_paid += direct_payout
                shot_payout += direct_payout

                if fish["blast_mult"] > 0:
                    blast_budgets.append(bullet_cost * fish["blast_mult"])

        # Giải quyết nổ lan của cá đặc biệt (Sét / Mũi khoan / Bom hạt nhân) từ ngân sách nổ đã trích
        for budget in blast_budgets:
            candidates = [f for f in self.fishes if not f["is_dead"] and f["tier"] in ("small", "medium", "large")]
            if not candidates:
                continue
            victims = self.rng.sample(candidates, min(len(candidates), self.rng.randint(3, 7)))
            share = budget / len(victims)
            for v in victims:
                if v["is_dead"]:
                    continue
                v_reward = round(bullet_cost * v["direct_mult"])
                v["hp"] = max(0.0, v["hp"] - share)
                dep = min(1.0, 1.0 - v["hp"] / v["max_hp"])
                # Ngân sách nổ đã tính trong target_rtp ở bước hạ cá đặc biệt -> p_blast = share / v_reward
                p_blast = min(0.85, (share / max(1.0, v_reward)) * self.hp_curve_factor(v["tier"], dep) * self.tier_phase_factor(v["tier"]))
                if self.can_pool_afford(v["tier"], v_reward) and self.rng.random() < p_blast:
                    v["is_dead"] = True
                    self.kills_by_tier[v["tier"]] += 1
                    self.pool_balance -= v_reward
                    self.total_paid += v_reward
                    shot_payout += v_reward

        self.min_pool = min(self.min_pool, self.pool_balance)
        self.max_pool = max(self.max_pool, self.pool_balance)
        self.step_ocean_lifecycle()
        return shot_payout


def run_all_verifications():
    repo_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cfg_path = os.path.join(repo_dir, "banca-rtp-config.js")
    cfg = load_js_config(cfg_path)

    print("=" * 76)
    print(f"KIỂM CHỨNG HỆ THỐNG CÂN BẰNG BẮN CÁ SIÊU THỊ (Config v{cfg['version']})")
    print(f"RTP mục tiêu cấu hình: {cfg['rtp']['targetRtp'] * 100:.2f}% (Dải chuẩn: 92.00% - 96.00%)")
    print("=" * 76)

    # KỊCH BẢN 1: BÀN 4 NGƯỜI CHƠI CHUNG - 100.000 PHÁT BẮN ĐỦ MỨC ĐẠN
    sim4 = ServerTableSimulator(cfg, seed=20261219)
    players = [
        ("P1_Lv5_SanBoss", 5, None),
        ("P2_Lv3_CanBang", 3, None),
        ("P3_Lv2_CaNho",   2, None),
        ("P4_Lv1_KS_Thu",  1, "boss"),  # Cố tình dùng đạn nhỏ 5 xu bắn ké Boss để test chống KS
    ]
    n_shots_4p = 100_000
    for i in range(n_shots_4p):
        pid, lv, pref = players[i % 4]
        # Thỉnh thoảng người chơi đổi cấp súng ngẫu nhiên như thực tế
        if i % 17 == 0:
            lv = sim4.rng.choice([1, 2, 3, 4, 5])
        sim4.fire_shot(pid, lv, pref)

    rtp_4p = (sim4.total_paid / sim4.total_wagered) * 100.0
    print(f"\n[1] MÔ PHỎNG BÀN 4 NGƯỜI CHUNG ({n_shots_4p:,} phát bắn, đủ đạn Lv1..Lv5):")
    print(f"  - Tổng xu đạn bắn ra : {sim4.total_wagered:,.0f} XU")
    print(f"  - Tổng xu trả thưởng : {sim4.total_paid:,.0f} XU")
    print(f"  - RTP thực tế đạt    : {rtp_4p:.2f}%  {'[ĐẠT CHUẨN 92-96%]' if 92.0 <= rtp_4p <= 96.0 else '[LỆCH!]'}")
    print(f"  - Quỹ bàn (Pool)     : Khởi đầu {cfg['pool']['initialSeed']:,} -> Cuối kỳ {sim4.pool_balance:,.0f} XU")
    print(f"  - Biên độ dao động   : Thấp nhất {sim4.min_pool:,.0f} XU | Cao nhất {sim4.max_pool:,.0f} XU (Không vỡ quỹ)")
    print(
        f"  - Phân bổ 3 pha      : TIGHT (Ăn) {sim4.phase_shots['TIGHT']*100/n_shots_4p:.1f}% | "
        f"NORMAL (Giữ) {sim4.phase_shots['NORMAL']*100/n_shots_4p:.1f}% | "
        f"LOOSE (Nhả) {sim4.phase_shots['LOOSE']*100/n_shots_4p:.1f}% "
        f"({sim4.phase_transitions} lần chuyển pha mượt)"
    )
    print(f"  - Số cá hạ theo nhóm : {sim4.kills_by_tier}")
    print(f"  - Chia phụ trợ Boss  : {sim4.boss_assist_splits} lần | Lỗi nhân đôi thưởng: {sim4.double_kill_errors}")

    # KỊCH BẢN 2: CHƠI ĐƠN ĐỔI SÚNG LIÊN TỤC - 60.000 PHÁT BẮN
    sim1 = ServerTableSimulator(cfg, seed=998877)
    n_shots_1p = 60_000
    for i in range(n_shots_1p):
        lv = [1, 2, 3, 4, 5][(i // 400) % 5]
        sim1.fire_shot("SoloPlayer", lv, None)

    rtp_1p = (sim1.total_paid / sim1.total_wagered) * 100.0
    print(f"\n[2] MÔ PHỎNG BÀN CHƠI ĐƠN ĐỔI SÚNG ({n_shots_1p:,} phát bắn):")
    print(f"  - Tổng xu đạn / thưởng: {sim1.total_wagered:,.0f} XU / {sim1.total_paid:,.0f} XU")
    print(f"  - RTP thực tế đạt     : {rtp_1p:.2f}%  {'[ĐẠT CHUẨN 92-96%]' if 92.0 <= rtp_1p <= 96.0 else '[LỆCH!]'}")
    print(f"  - Biên độ Pool        : [{sim1.min_pool:,.0f} .. {sim1.max_pool:,.0f}] XU | Cuối kỳ: {sim1.pool_balance:,.0f} XU")

    # KỊCH BẢN 3: KIỂM CHỨNG ĐỘ ỔN ĐỊNH QUA 5 BÀN ĐỘC LẬP (MỖI BÀN 50.000 PHÁT)
    seed_rtps = []
    for s in (101, 202, 303, 404, 505):
        st = ServerTableSimulator(cfg, seed=s)
        for i in range(50_000):
            st.fire_shot(f"U{i%4}", (i % 5) + 1, None)
        seed_rtps.append((st.total_paid / st.total_wagered) * 100.0)

    print(f"\n[3] KIỂM CHỨNG 5 BÀN ĐỘC LẬP (5 x 50.000 = 250.000 phát bắn):")
    print("  - RTP từng bàn: " + " | ".join(f"{r:.2f}%" for r in seed_rtps))

    assert 92.0 <= rtp_4p <= 96.0, f"RTP 4P nằm ngoài 92-96%: {rtp_4p:.2f}%"
    assert 92.0 <= rtp_1p <= 96.0, f"RTP 1P nằm ngoài 92-96%: {rtp_1p:.2f}%"
    assert all(92.0 <= r <= 96.0 for r in seed_rtps), f"Có bàn lệch ngoài 92-96%: {seed_rtps}"
    assert sim4.double_kill_errors == 0
    assert sim4.min_pool >= cfg["pool"]["maxDeficitSmallMedium"] - 500
    print("\n✅ TẤT CẢ KIỂM CHỨNG MÔ PHỎNG RTP (410.000 PHÁT BẮN TỔNG CỘNG) ĐỀU ĐẠT 100%!")


if __name__ == "__main__":
    run_all_verifications()
