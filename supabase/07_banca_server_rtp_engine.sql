-- =====================================================================
-- CYBER ROYAL ARCADE - HỆ THỐNG CÂN BẰNG HẠ CÁ & RTP MÁY BẮN CÁ SIÊU THỊ (SERVER-SIDE)
-- - Mọi tính toán trừ xu đạn, nạp Quỹ bàn (Room Pool), trừ HP cá nội bộ,
--   quay xác suất hạ cá (Hybrid HP + Probability + Smooth 3-Phase Pool: TIGHT/NORMAL/LOOSE),
--   chống KS rẻ tiền / chia phụ trợ Boss, khóa cá nguyên tử chống Double-Reward
--   và cộng thưởng ví xu đều chạy 100% trên PostgreSQL Server.
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- 1) BẢNG CẤU HÌNH RTP TẬP TRUNG TRÊN SERVER (ĐỒNG BỘ VỚI banca-rtp-config.js)
create table if not exists private.banca_rtp_settings (
    id          smallint primary key default 1 check (id = 1),
    config      jsonb not null,
    updated_at  timestamptz not null default now()
);

alter table private.banca_rtp_settings enable row level security;
revoke all on table private.banca_rtp_settings from public, anon, authenticated;

insert into private.banca_rtp_settings (id, config)
values (
    1,
    '{
      "version": "12.0.0",
      "rtp": {
        "targetRtp": 0.94,
        "minRtpBound": 0.92,
        "maxRtpBound": 0.96
      },
      "weapons": {
        "referenceBossBulletCost": 80,
        "turretCosts": { "1": 5, "2": 12, "3": 25, "4": 45, "5": 80 },
        "skillCosts": { "freeze": 500, "laser": 1200, "electric": 1800 },
        "aoeDistribution": {
          "maxBulletTargets": 4,
          "primaryWeight": 0.68,
          "maxLaserTargets": 8
        }
      },
      "pool": {
        "initialSeed": 8000,
        "baselineTarget": 8000,
        "tightThresholdRatio": 0.68,
        "looseThresholdRatio": 1.32,
        "hysteresisRatio": 0.04,
        "emaSmoothingAlpha": 0.14,
        "minTightMultiplier": 0.68,
        "normalMultiplier": 1.00,
        "maxLooseMultiplier": 1.75,
        "tierSensitivity": {
          "small":   { "tight": 0.45, "loose": 0.70 },
          "medium":  { "tight": 0.70, "loose": 0.90 },
          "large":   { "tight": 1.10, "loose": 1.15 },
          "special": { "tight": 1.15, "loose": 1.20 },
          "boss":    { "tight": 1.25, "loose": 1.30 }
        },
        "maxDeficitLargeAndBoss": -6000,
        "maxDeficitSmallMedium": -14000,
        "logEveryNShots": 250
      },
      "tierCurves": {
        "small":   { "minDepletionGate": 0.00, "earlyFactor": 0.86, "baseFactor": 0.86, "rampFactor": 0.44, "exponent": 1.00, "maxKillProb": 0.85 },
        "medium":  { "minDepletionGate": 0.00, "earlyFactor": 0.76, "baseFactor": 0.76, "rampFactor": 0.72, "exponent": 1.00, "maxKillProb": 0.60 },
        "large":   { "minDepletionGate": 0.05, "earlyFactor": 0.35, "baseFactor": 0.76, "rampFactor": 1.08, "exponent": 1.05, "maxKillProb": 0.42 },
        "special": { "minDepletionGate": 0.06, "earlyFactor": 0.32, "baseFactor": 0.76, "rampFactor": 1.18, "exponent": 1.08, "maxKillProb": 0.35 },
        "boss":    { "minDepletionGate": 0.12, "earlyFactor": 0.28, "baseFactor": 0.78, "rampFactor": 1.65, "exponent": 1.12, "maxKillProb": 0.25 }
      },
      "bossKsRule": {
        "antiSnipeProgressThreshold": 0.30,
        "minContributionRatioForFullOdds": 0.05,
        "lowContributionPenaltyMult": 0.35,
        "enableTopContributorAssist": true,
        "minTopContributorShareRatio": 0.25,
        "finisherPayoutShare": 0.85,
        "topContributorAssistShare": 0.15
      },
      "regularByIdx": [
        { "id": "clown",          "tier": "small",   "mult": 2,  "directMult": 2,  "blastMult": 0,  "baseHp": 65 },
        { "id": "angel",          "tier": "small",   "mult": 4,  "directMult": 4,  "blastMult": 0,  "baseHp": 140 },
        { "id": "puffer",         "tier": "medium",  "mult": 8,  "directMult": 8,  "blastMult": 0,  "baseHp": 280 },
        { "id": "drill_crab",     "tier": "special", "mult": 32, "directMult": 22, "blastMult": 10, "baseHp": 1100 },
        { "id": "lightning_fish", "tier": "special", "mult": 28, "directMult": 20, "blastMult": 8,  "baseHp": 960 },
        { "id": "nuke_fish",      "tier": "special", "mult": 55, "directMult": 38, "blastMult": 17, "baseHp": 1900 },
        { "id": "manta_gold",     "tier": "large",   "mult": 15, "directMult": 15, "blastMult": 0,  "baseHp": 520 },
        { "id": "swordfish",      "tier": "large",   "mult": 18, "directMult": 18, "blastMult": 0,  "baseHp": 620 },
        { "id": "hammerhead",     "tier": "large",   "mult": 22, "directMult": 22, "blastMult": 0,  "baseHp": 760 },
        { "id": "jelly_emperor",  "tier": "large",   "mult": 26, "directMult": 26, "blastMult": 0,  "baseHp": 900 },
        { "id": "jade_turtle",    "tier": "large",   "mult": 32, "directMult": 32, "blastMult": 0,  "baseHp": 1100 }
      ],
      "bossByIdx": [
        { "id": "boss_kraken",           "tier": "boss", "mult": 60,  "directMult": 60,  "blastMult": 0, "baseHp": 2600, "jackpot": 4800 },
        { "id": "boss_megalodon",        "tier": "boss", "mult": 90,  "directMult": 90,  "blastMult": 0, "baseHp": 3900, "jackpot": 7200 },
        { "id": "boss_leviathan_turtle", "tier": "boss", "mult": 130, "directMult": 130, "blastMult": 0, "baseHp": 5600, "jackpot": 10400 },
        { "id": "boss_sea_dragon",       "tier": "boss", "mult": 225, "directMult": 225, "blastMult": 0, "baseHp": 9500, "jackpot": 18000 }
      ]
    }'::jsonb
)
on conflict (id) do update
set config = excluded.config,
    updated_at = now();

-- 2) MỞ RỘNG BẢNG PHÒNG VỚI QUỸ BÀN (POOL) & CHU KỲ 3 PHA (TIGHT / NORMAL / LOOSE)
alter table private.banca_rooms
    add column if not exists pool_balance  numeric(24, 2) not null default 8000,
    add column if not exists pool_baseline numeric(24, 2) not null default 8000,
    add column if not exists pool_phase    text           not null default 'NORMAL',
    add column if not exists phase_mult    numeric(10, 4) not null default 1.0000,
    add column if not exists total_wagered numeric(28, 2) not null default 0,
    add column if not exists total_paid    numeric(28, 2) not null default 0,
    add column if not exists shots_count   bigint         not null default 0,
    add column if not exists kills_count   bigint         not null default 0;

-- 3) BẢNG THỰC THỂ CÁ TRÊN BÀN (KHÓA ATOMIC CHỐNG DOUBLE-REWARD & THEO DÕI SÁT THƯƠNG KS BOSS)
create table if not exists private.banca_room_fishes (
    room_code         text           not null references private.banca_rooms(room_code) on delete cascade,
    fid               integer        not null,
    species_id        text           not null,
    cat_idx           smallint       not null default 0,
    is_boss           boolean        not null default false,
    tier              text           not null,
    multiplier        integer        not null,
    direct_multiplier integer        not null,
    blast_multiplier  integer        not null default 0,
    jackpot_reward    numeric(20, 0) not null default 0,
    max_hp            numeric(14, 2) not null,
    hp                numeric(14, 2) not null,
    is_dead           boolean        not null default false,
    killed_by_uid     uuid,
    killed_by_cid     text,
    blast_budget      numeric(20, 2) not null default 0,
    blast_claimed     boolean        not null default false,
    damage_map        jsonb          not null default '{}'::jsonb,
    spawned_at        timestamptz    not null default clock_timestamp(),
    updated_at        timestamptz    not null default clock_timestamp(),
    primary key (room_code, fid)
);

create index if not exists idx_banca_room_fishes_room_spawn
    on private.banca_room_fishes (room_code, spawned_at);

alter table private.banca_room_fishes enable row level security;
revoke all on table private.banca_room_fishes from public, anon, authenticated;

-- 4) BẢNG LOG QUỸ BÀN & CHUYỂN PHA (THEO DÕI TIGHT / NORMAL / LOOSE & RTP THỰC TẾ)
create table if not exists private.banca_pool_logs (
    id            bigserial primary key,
    room_code     text           not null,
    event_type    text           not null, -- 'PHASE_CHANGE' | 'BOSS_KILL' | 'CHECKPOINT'
    prev_phase    text,
    curr_phase    text           not null,
    phase_mult    numeric(10, 4) not null,
    pool_balance  numeric(24, 2) not null,
    total_wagered numeric(28, 2) not null,
    total_paid    numeric(28, 2) not null,
    actual_rtp    numeric(10, 4) not null,
    detail        jsonb,
    created_at    timestamptz    not null default clock_timestamp()
);

create index if not exists idx_banca_pool_logs_room_created
    on private.banca_pool_logs (room_code, created_at desc);

alter table private.banca_pool_logs enable row level security;
revoke all on table private.banca_pool_logs from public, anon, authenticated;

-- 5) HÀM NỘI BỘ ĐĂNG KÝ CÁ TỪ BẢNG CẤU HÌNH SERVER (KHÔNG TIN HP/REWARD TỪ CLIENT)
create or replace function private.ensure_banca_fish_entity(
    p_room    text,
    p_fid     integer,
    p_is_boss boolean,
    p_cat_idx integer,
    p_cfg     jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_arr      jsonb;
    v_len      integer;
    v_safe_idx integer;
    v_spec     jsonb;
begin
    if p_fid is null or p_fid <= 0 then
        return;
    end if;

    if exists (
        select 1 from private.banca_room_fishes
        where room_code = p_room and fid = p_fid
    ) then
        return;
    end if;

    v_arr := case when coalesce(p_is_boss, false) then p_cfg->'bossByIdx' else p_cfg->'regularByIdx' end;
    v_len := jsonb_array_length(v_arr);
    v_safe_idx := ((coalesce(p_cat_idx, 0) % v_len) + v_len) % v_len;
    v_spec := v_arr->v_safe_idx;

    insert into private.banca_room_fishes (
        room_code, fid, species_id, cat_idx, is_boss, tier,
        multiplier, direct_multiplier, blast_multiplier, jackpot_reward,
        max_hp, hp
    ) values (
        p_room,
        p_fid,
        v_spec->>'id',
        v_safe_idx::smallint,
        coalesce(p_is_boss, false),
        v_spec->>'tier',
        (v_spec->>'mult')::integer,
        (v_spec->>'directMult')::integer,
        coalesce((v_spec->>'blastMult')::integer, 0),
        coalesce((v_spec->>'jackpot')::numeric, 0),
        (v_spec->>'baseHp')::numeric,
        (v_spec->>'baseHp')::numeric
    )
    on conflict (room_code, fid) do nothing;
end;
$$;

revoke all on function private.ensure_banca_fish_entity(text, integer, boolean, integer, jsonb) from public, anon, authenticated;

-- 6) HÀM NỘI BỘ TÍNH ĐƯỜNG CONG KẾT HỢP HP + XÁC SUẤT THEO NHÓM CÁ
create or replace function private.compute_fish_hp_curve_factor(
    p_tier      text,
    p_depletion numeric,
    p_cfg       jsonb
)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
    v_c    jsonb   := p_cfg->'tierCurves'->p_tier;
    v_gate numeric := coalesce((v_c->>'minDepletionGate')::numeric, 0);
    v_u    numeric;
begin
    if v_c is null then
        return 1.0;
    end if;
    if p_depletion < v_gate then
        return coalesce((v_c->>'earlyFactor')::numeric, 0.5);
    end if;
    v_u := least(1.0, greatest(0.0, (p_depletion - v_gate) / greatest(0.000001, 1.0 - v_gate)));
    return (v_c->>'baseFactor')::numeric
         + (v_c->>'rampFactor')::numeric * power(v_u, (v_c->>'exponent')::numeric);
end;
$$;

revoke all on function private.compute_fish_hp_curve_factor(text, numeric, jsonb) from public, anon, authenticated;

-- 7) HÀM SERVER XỬ LÝ ĐẠN BẮN, QUỸ POOL, CHU KỲ TIGHT/NORMAL/LOOSE, CHỐNG KS BOSS & TRẢ THƯỞNG NGUYÊN TỬ
create or replace function public.resolve_banca_shots(
    p_room      text,
    p_client_id text,
    p_nickname  text,
    p_events    jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid            uuid    := auth.uid();
    v_max_coins      numeric := 999999999999999999999999999999::numeric;
    v_room           text;
    v_cid            text;
    v_nick           text;
    v_cfg            jsonb;
    v_target_rtp     numeric;
    v_pool_cfg       jsonb;
    v_baseline       numeric;
    v_tight_ratio    numeric;
    v_loose_ratio    numeric;
    v_hyst           numeric;
    v_ema_alpha      numeric;
    v_min_tight_m    numeric;
    v_max_loose_m    numeric;
    v_def_large      numeric;
    v_def_small      numeric;
    v_log_every      integer;
    v_pw             numeric;
    v_max_bt         integer;
    v_max_lt         integer;

    v_player_coins   numeric;
    v_laser_stock    integer;
    v_room_row       private.banca_rooms%rowtype;
    v_prev_phase     text;
    v_ratio          numeric;
    v_t              numeric;
    v_raw_mult       numeric;

    v_ev             jsonb;
    v_kind           text;
    v_lv             integer;
    v_skill          text;
    v_cost           numeric;
    v_stake_pool     numeric;
    v_targets_json   jsonb;
    v_max_t          integer;
    v_live_fids      integer[];
    v_k              integer;
    v_idx_i          integer;
    v_weight         numeric;
    v_alloc          numeric;
    v_tj             jsonb;
    v_fid            integer;
    v_fish           private.banca_room_fishes%rowtype;
    v_parent_fish    private.banca_room_fishes%rowtype;
    v_is_blast       boolean;

    v_new_hp         numeric;
    v_depletion      numeric;
    v_old_entry      jsonb;
    v_old_dmg        numeric;
    v_dmap           jsonb;
    v_econ_reward    numeric;
    v_direct_payout  numeric;
    v_ks_mult        numeric;
    v_ks_cfg         jsonb;
    v_tot_dmg        numeric;
    v_my_dmg         numeric;
    v_top_cid        text;
    v_top_uid        uuid;
    v_top_nick       text;
    v_top_dmg        numeric;
    v_rec_k          text;
    v_rec_v          jsonb;

    v_sens_cfg       jsonb;
    v_tier_phase_f   numeric;
    v_phi            numeric;
    v_max_p          numeric;
    v_p_base         numeric;
    v_p_kill         numeric;
    v_can_afford     boolean;

    v_finisher_pay   numeric;
    v_assist_pay     numeric;
    v_assist_cid     text;
    v_assist_nick    text;

    v_wagered_batch  numeric := 0;
    v_won_batch      numeric := 0;
    v_kills_arr      jsonb   := '[]'::jsonb;
    v_hp_arr         jsonb   := '[]'::jsonb;
    v_ev_count       integer := 0;
begin
    if v_uid is null then
        raise exception 'Bạn cần đăng nhập để bắn cá.'
            using errcode = '42501';
    end if;

    if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
        select coalesce(p.coins, 0) into v_player_coins from public.players p where p.id = v_uid;
        return jsonb_build_object('coins', coalesce(v_player_coins, 0)::text, 'kills', '[]'::jsonb, 'hp_sync', '[]'::jsonb);
    end if;

    v_cid := left(regexp_replace(coalesce(trim(p_client_id), ''), '[^A-Za-z0-9_-]', '', 'g'), 48);
    if v_cid = '' then
        v_cid := 'c_' || left(replace(v_uid::text, '-', ''), 12);
    end if;

    v_room := left(upper(regexp_replace(coalesce(trim(p_room), ''), '[^A-Za-z0-9_-]', '', 'g')), 14);
    if v_room = '' or v_room = 'SOLO' then
        v_room := 'SOLO_' || left(replace(v_uid::text, '-', ''), 12);
    end if;

    -- Khóa giao dịch theo bàn để đảm bảo thứ tự nguyên tử 100% giữa 4 người chơi, không bao giờ deadlock hay double-reward
    perform pg_advisory_xact_lock(hashtext('banca_room:' || v_room));

    select s.config into v_cfg
    from private.banca_rtp_settings s
    where s.id = 1;

    v_target_rtp  := coalesce((v_cfg->'rtp'->>'targetRtp')::numeric, 0.94);
    v_pool_cfg    := v_cfg->'pool';
    v_baseline    := coalesce((v_pool_cfg->>'baselineTarget')::numeric, 8000);
    v_tight_ratio := coalesce((v_pool_cfg->>'tightThresholdRatio')::numeric, 0.68);
    v_loose_ratio := coalesce((v_pool_cfg->>'looseThresholdRatio')::numeric, 1.32);
    v_hyst        := coalesce((v_pool_cfg->>'hysteresisRatio')::numeric, 0.04);
    v_ema_alpha   := coalesce((v_pool_cfg->>'emaSmoothingAlpha')::numeric, 0.14);
    v_min_tight_m := coalesce((v_pool_cfg->>'minTightMultiplier')::numeric, 0.68);
    v_max_loose_m := coalesce((v_pool_cfg->>'maxLooseMultiplier')::numeric, 1.75);
    v_def_large   := coalesce((v_pool_cfg->>'maxDeficitLargeAndBoss')::numeric, -6000);
    v_def_small   := coalesce((v_pool_cfg->>'maxDeficitSmallMedium')::numeric, -14000);
    v_log_every   := coalesce((v_pool_cfg->>'logEveryNShots')::integer, 250);
    v_pw          := coalesce((v_cfg->'weapons'->'aoeDistribution'->>'primaryWeight')::numeric, 0.68);
    v_max_bt      := coalesce((v_cfg->'weapons'->'aoeDistribution'->>'maxBulletTargets')::integer, 4);
    v_max_lt      := coalesce((v_cfg->'weapons'->'aoeDistribution'->>'maxLaserTargets')::integer, 8);
    v_ks_cfg      := v_cfg->'bossKsRule';

    insert into private.banca_rooms (room_code, pool_balance, pool_baseline, pool_phase, phase_mult)
    values (
        v_room,
        coalesce((v_pool_cfg->>'initialSeed')::numeric, 8000),
        v_baseline,
        'NORMAL',
        1.0000
    )
    on conflict (room_code) do nothing;

    select * into v_room_row
    from private.banca_rooms
    where room_code = v_room
    for update;

    select p.coins, p.laser_qty, coalesce(nullif(trim(p.nickname), ''), 'Người Chơi')
    into v_player_coins, v_laser_stock, v_nick
    from public.players p
    where p.id = v_uid
    for update;

    if not found then
        raise exception 'Không tìm thấy hồ sơ người chơi.'
            using errcode = 'P0002';
    end if;

    if p_nickname is not null and char_length(trim(p_nickname)) > 0 then
        v_nick := left(trim(p_nickname), 18);
    end if;

    -- Xử lý từng sự kiện bắn / kỹ năng trong lô (tối đa 24 sự kiện / lần gọi)
    for v_ev in select value from jsonb_array_elements(p_events)
    loop
        v_ev_count := v_ev_count + 1;
        exit when v_ev_count > 24;

        v_kind       := coalesce(v_ev->>'kind', 'bullet');
        v_is_blast   := false;
        v_cost       := 0;
        v_stake_pool := 0;
        v_max_t      := v_max_bt;

        if v_kind = 'bullet' then
            v_lv := greatest(1, least(5, coalesce((v_ev->>'lv')::integer, 1)));
            v_cost := coalesce((v_cfg->'weapons'->'turretCosts'->>(v_lv::text))::numeric, 5);
            if v_player_coins < v_cost then
                continue;
            end if;
            v_player_coins          := v_player_coins - v_cost;
            v_wagered_batch         := v_wagered_batch + v_cost;
            v_room_row.total_wagered := v_room_row.total_wagered + v_cost;
            v_room_row.pool_balance  := v_room_row.pool_balance + (v_cost * v_target_rtp);
            v_room_row.shots_count   := v_room_row.shots_count + 1;
            v_stake_pool            := v_cost;

        elsif v_kind = 'paid_skill' then
            v_skill := coalesce(v_ev->>'skill', '');
            if v_skill not in ('freeze', 'laser', 'electric') then
                continue;
            end if;
            v_cost := coalesce((v_cfg->'weapons'->'skillCosts'->>v_skill)::numeric, 300);
            if v_player_coins < v_cost then
                continue;
            end if;
            v_player_coins           := v_player_coins - v_cost;
            v_wagered_batch          := v_wagered_batch + v_cost;
            v_room_row.total_wagered := v_room_row.total_wagered + v_cost;
            v_room_row.pool_balance  := v_room_row.pool_balance + (v_cost * v_target_rtp);
            v_room_row.shots_count   := v_room_row.shots_count + 1;
            if v_skill = 'laser' then
                v_stake_pool := v_cost;
                v_max_t      := v_max_lt;
            else
                v_stake_pool := 0;
            end if;

        elsif v_kind = 'free_laser_item' then
            -- Người chơi dùng vật phẩm Laze Admin tặng: kiểm tra & trừ kho nguyên tử ngay tại Server
            if coalesce(v_laser_stock, 0) <= 0 then
                continue;
            end if;
            v_laser_stock := v_laser_stock - 1;
            v_stake_pool  := coalesce((v_cfg->'weapons'->'skillCosts'->>'laser')::numeric, 600);
            v_max_t       := v_max_lt;
            v_is_blast    := true; -- Dùng vật phẩm Admin tặng, không thu xu & không bơm khống vào Pool

        elsif v_kind = 'special_blast' then
            -- Nổ lan từ Cua Máy Khoan / Cá Sét / Cá Bom Hạt Nhân (ngân sách đã trích lúc cá đặc biệt chết)
            v_fid := coalesce((v_ev->>'parentFid')::integer, 0);
            select * into v_parent_fish
            from private.banca_room_fishes
            where room_code = v_room
              and fid = v_fid
              and is_dead = true
              and blast_claimed = false
              and blast_budget > 0
            for update;

            if not found then
                continue;
            end if;

            update private.banca_room_fishes
            set blast_claimed = true,
                updated_at = clock_timestamp()
            where room_code = v_room and fid = v_fid;

            v_stake_pool := v_parent_fish.blast_budget;
            v_lv         := greatest(1, least(5, coalesce((v_ev->>'lv')::integer, 5)));
            v_cost       := coalesce((v_cfg->'weapons'->'turretCosts'->>(v_lv::text))::numeric, 80);
            v_max_t      := v_max_lt;
            v_is_blast   := true;
        else
            continue;
        end if;

        -- Cập nhật mượt trạng thái 3 pha của bàn: TIGHT (Ăn) <-> NORMAL (Giữ) <-> LOOSE (Nhả)
        v_prev_phase := v_room_row.pool_phase;
        v_ratio := v_room_row.pool_balance / greatest(1.0, v_room_row.pool_baseline);

        if v_room_row.pool_phase = 'TIGHT' then
            if v_ratio > v_tight_ratio + v_hyst then
                v_room_row.pool_phase := case when v_ratio > v_loose_ratio + v_hyst then 'LOOSE' else 'NORMAL' end;
            end if;
        elsif v_room_row.pool_phase = 'LOOSE' then
            if v_ratio < v_loose_ratio - v_hyst then
                v_room_row.pool_phase := case when v_ratio < v_tight_ratio - v_hyst then 'TIGHT' else 'NORMAL' end;
            end if;
        else
            if v_ratio < v_tight_ratio - v_hyst then
                v_room_row.pool_phase := 'TIGHT';
            elsif v_ratio > v_loose_ratio + v_hyst then
                v_room_row.pool_phase := 'LOOSE';
            end if;
        end if;

        if v_ratio <= 0 then
            v_raw_mult := v_min_tight_m;
        elsif v_ratio < v_tight_ratio then
            v_t := v_ratio / greatest(0.01, v_tight_ratio);
            v_t := v_t * v_t * (3.0 - 2.0 * v_t);
            v_raw_mult := v_min_tight_m + (0.94 - v_min_tight_m) * v_t;
        elsif v_ratio <= v_loose_ratio then
            v_t := (v_ratio - v_tight_ratio) / greatest(0.01, v_loose_ratio - v_tight_ratio);
            v_raw_mult := 0.94 + 0.12 * v_t;
        else
            v_t := least(1.0, (v_ratio - v_loose_ratio) / greatest(0.25, 2.15 - v_loose_ratio));
            v_t := v_t * v_t * (3.0 - 2.0 * v_t);
            v_raw_mult := 1.06 + (v_max_loose_m - 1.06) * v_t;
        end if;

        v_room_row.phase_mult := round(((1.0 - v_ema_alpha) * v_room_row.phase_mult + v_ema_alpha * v_raw_mult)::numeric, 4);

        -- Ghi log khi chuyển pha hoặc đến mốc định kỳ
        if v_room_row.pool_phase <> v_prev_phase then
            insert into private.banca_pool_logs (
                room_code, event_type, prev_phase, curr_phase, phase_mult,
                pool_balance, total_wagered, total_paid, actual_rtp, detail
            ) values (
                v_room, 'PHASE_CHANGE', v_prev_phase, v_room_row.pool_phase, v_room_row.phase_mult,
                v_room_row.pool_balance, v_room_row.total_wagered, v_room_row.total_paid,
                case when v_room_row.total_wagered > 0 then round((v_room_row.total_paid / v_room_row.total_wagered) * 100, 2) else 0 end,
                jsonb_build_object('shots', v_room_row.shots_count, 'ratio', round(v_ratio, 3))
            );
        elsif (not v_is_blast) and (v_room_row.shots_count % v_log_every = 0) then
            insert into private.banca_pool_logs (
                room_code, event_type, prev_phase, curr_phase, phase_mult,
                pool_balance, total_wagered, total_paid, actual_rtp, detail
            ) values (
                v_room, 'CHECKPOINT', v_prev_phase, v_room_row.pool_phase, v_room_row.phase_mult,
                v_room_row.pool_balance, v_room_row.total_wagered, v_room_row.total_paid,
                case when v_room_row.total_wagered > 0 then round((v_room_row.total_paid / v_room_row.total_wagered) * 100, 2) else 0 end,
                jsonb_build_object('shots', v_room_row.shots_count, 'kills', v_room_row.kills_count)
            );
        end if;

        if v_stake_pool <= 0 then
            continue;
        end if;

        -- Khởi tạo & lọc danh sách cá còn sống bị trúng đạn/lưới
        v_targets_json := v_ev->'targets';
        if v_targets_json is null or jsonb_typeof(v_targets_json) <> 'array' or jsonb_array_length(v_targets_json) = 0 then
            continue;
        end if;

        v_live_fids := array[]::integer[];
        for v_tj in select value from jsonb_array_elements(v_targets_json)
        loop
            exit when coalesce(array_length(v_live_fids, 1), 0) >= v_max_t;
            v_fid := coalesce((v_tj->>'fid')::integer, 0);
            if v_fid <= 0 or (v_fid = any(v_live_fids)) then
                continue;
            end if;

            perform private.ensure_banca_fish_entity(
                v_room,
                v_fid,
                coalesce((v_tj->>'boss')::integer, 0) = 1,
                coalesce((v_tj->>'idx')::integer, 0),
                v_cfg
            );

            if exists (
                select 1 from private.banca_room_fishes
                where room_code = v_room and fid = v_fid and is_dead = false
            ) then
                v_live_fids := array_append(v_live_fids, v_fid);
            end if;
        end loop;

        v_k := coalesce(array_length(v_live_fids, 1), 0);
        if v_k = 0 then
            continue;
        end if;

        -- Tính sát thương & xác suất kết liễu nguyên tử trên từng thực thể cá (FOR UPDATE)
        for v_idx_i in 1..v_k
        loop
            v_fid := v_live_fids[v_idx_i];

            select * into v_fish
            from private.banca_room_fishes
            where room_code = v_room and fid = v_fid
            for update;

            if not found or v_fish.is_dead then
                continue;
            end if;

            if v_kind in ('paid_skill', 'free_laser_item', 'special_blast') then
                v_weight := 1.0 / v_k;
            elsif v_k = 1 then
                v_weight := 1.0;
            elsif v_idx_i = 1 then
                v_weight := v_pw;
            else
                v_weight := (1.0 - v_pw) / (v_k - 1);
            end if;

            v_alloc  := v_stake_pool * v_weight;
            v_new_hp := greatest(0, v_fish.hp - v_alloc);
            v_depletion := least(1.0, greatest(0.0, 1.0 - (v_new_hp / greatest(1.0, v_fish.max_hp))));

            -- Cập nhật bản đồ sát thương đóng góp theo người chơi
            v_dmap := coalesce(v_fish.damage_map, '{}'::jsonb);
            v_old_entry := v_dmap->v_cid;
            v_old_dmg := coalesce((v_old_entry->>'dmg')::numeric, 0) + v_alloc;
            v_dmap := jsonb_set(
                v_dmap,
                array[v_cid],
                jsonb_build_object('uid', v_uid::text, 'nick', v_nick, 'dmg', round(v_old_dmg, 2)),
                true
            );

            -- Xác định giá trị thưởng chuẩn server
            if v_fish.is_boss then
                v_econ_reward   := v_fish.jackpot_reward;
                v_direct_payout := v_fish.jackpot_reward;
            else
                if v_cost <= 0 then
                    v_cost := 80;
                end if;
                v_econ_reward   := round(v_cost * v_fish.multiplier);
                v_direct_payout := round(v_cost * v_fish.direct_multiplier);
            end if;

            -- Hệ số chống KS rẻ tiền trên Đại Boss
            v_ks_mult  := 1.0;
            v_tot_dmg  := 0;
            v_top_cid  := null;
            v_top_uid  := null;
            v_top_nick := null;
            v_top_dmg  := -1;

            if v_fish.is_boss then
                for v_rec_k, v_rec_v in select * from jsonb_each(v_dmap)
                loop
                    v_tot_dmg := v_tot_dmg + coalesce((v_rec_v->>'dmg')::numeric, 0);
                    if coalesce((v_rec_v->>'dmg')::numeric, 0) > v_top_dmg then
                        v_top_dmg  := coalesce((v_rec_v->>'dmg')::numeric, 0);
                        v_top_cid  := v_rec_k;
                        v_top_uid  := (v_rec_v->>'uid')::uuid;
                        v_top_nick := coalesce(v_rec_v->>'nick', 'Đồng Đội');
                    end if;
                end loop;

                v_my_dmg := v_old_dmg;
                if v_depletion >= coalesce((v_ks_cfg->>'antiSnipeProgressThreshold')::numeric, 0.30)
                   and v_top_cid is not null
                   and v_top_cid <> v_cid
                   and (v_my_dmg / greatest(1.0, v_tot_dmg)) < coalesce((v_ks_cfg->>'minContributionRatioForFullOdds')::numeric, 0.05) then
                    v_ks_mult := coalesce((v_ks_cfg->>'lowContributionPenaltyMult')::numeric, 0.35);
                end if;
            end if;

            -- Tính hệ số pha theo nhóm cá + đường cong HP hao hụt + xác suất hạ cá
            v_sens_cfg := v_pool_cfg->'tierSensitivity'->v_fish.tier;
            if v_room_row.phase_mult < 1.0 then
                v_tier_phase_f := greatest(0.45, 1.0 + (v_room_row.phase_mult - 1.0) * coalesce((v_sens_cfg->>'tight')::numeric, 1.0));
            else
                v_tier_phase_f := 1.0 + (v_room_row.phase_mult - 1.0) * coalesce((v_sens_cfg->>'loose')::numeric, 1.0);
            end if;

            v_phi   := private.compute_fish_hp_curve_factor(v_fish.tier, v_depletion, v_cfg);
            v_max_p := coalesce((v_cfg->'tierCurves'->v_fish.tier->>'maxKillProb')::numeric, 0.50);

            if v_is_blast then
                -- Ngân sách nổ lan đã tính hệ số RTP ở bước hạ cá mẹ
                v_p_base := v_alloc / greatest(1.0, v_direct_payout);
                v_max_p  := greatest(v_max_p, 0.85);
            else
                v_p_base := (v_target_rtp * v_alloc) / greatest(1.0, v_econ_reward);
            end if;

            v_p_kill := least(v_max_p, greatest(0.0, v_p_base * v_phi * v_tier_phase_f * v_ks_mult));

            -- Kiểm tra điều kiện bảo vệ Quỹ bàn (Pool Guard)
            if v_fish.tier in ('small', 'medium') then
                v_can_afford := (v_room_row.pool_balance - v_direct_payout) >= v_def_small;
            else
                v_can_afford := (v_room_row.pool_balance - v_direct_payout) >= v_def_large;
            end if;

            if v_can_afford and random() < v_p_kill then
                -- HẠ GỤC CÁ NGUYÊN TỬ (chỉ 1 transaction duy nhất thắng nhờ khóa FOR UPDATE)
                v_finisher_pay := v_direct_payout;
                v_assist_pay   := 0;
                v_assist_cid   := null;
                v_assist_nick  := null;

                if v_fish.is_boss
                   and coalesce((v_ks_cfg->>'enableTopContributorAssist')::boolean, true)
                   and v_top_cid is not null
                   and v_top_cid <> v_cid
                   and v_top_uid is not null
                   and v_top_uid <> v_uid
                   and (v_top_dmg / greatest(1.0, v_tot_dmg)) >= coalesce((v_ks_cfg->>'minTopContributorShareRatio')::numeric, 0.25) then
                    v_finisher_pay := round(v_direct_payout * coalesce((v_ks_cfg->>'finisherPayoutShare')::numeric, 0.85));
                    v_assist_pay   := greatest(0, v_direct_payout - v_finisher_pay);
                    v_assist_cid   := v_top_cid;
                    v_assist_nick  := v_top_nick;

                    if v_assist_pay > 0 then
                        update public.players
                        set coins = least(v_max_coins, coins + v_assist_pay),
                            updated_at = now()
                        where id = v_top_uid;
                    end if;
                end if;

                update private.banca_room_fishes
                set hp            = 0,
                    is_dead       = true,
                    killed_by_uid = v_uid,
                    killed_by_cid = v_cid,
                    blast_budget  = case when v_fish.blast_multiplier > 0 then round(v_cost * v_fish.blast_multiplier, 2) else 0 end,
                    damage_map    = v_dmap,
                    updated_at    = clock_timestamp()
                where room_code = v_room and fid = v_fid;

                v_player_coins          := least(v_max_coins, v_player_coins + v_finisher_pay);
                v_won_batch             := v_won_batch + v_finisher_pay;
                v_room_row.pool_balance := v_room_row.pool_balance - v_direct_payout;
                v_room_row.total_paid   := v_room_row.total_paid + v_direct_payout;
                v_room_row.kills_count  := v_room_row.kills_count + 1;

                if v_fish.is_boss then
                    insert into private.banca_pool_logs (
                        room_code, event_type, prev_phase, curr_phase, phase_mult,
                        pool_balance, total_wagered, total_paid, actual_rtp, detail
                    ) values (
                        v_room, 'BOSS_KILL', v_room_row.pool_phase, v_room_row.pool_phase, v_room_row.phase_mult,
                        v_room_row.pool_balance, v_room_row.total_wagered, v_room_row.total_paid,
                        case when v_room_row.total_wagered > 0 then round((v_room_row.total_paid / v_room_row.total_wagered) * 100, 2) else 0 end,
                        jsonb_build_object(
                            'boss', v_fish.species_id,
                            'fid', v_fid,
                            'killer', v_nick,
                            'finisherReward', v_finisher_pay,
                            'assistNick', v_assist_nick,
                            'assistReward', v_assist_pay
                        )
                    );
                end if;

                v_kills_arr := v_kills_arr || jsonb_build_array(
                    jsonb_build_object(
                        'fid', v_fid,
                        'boss', case when v_fish.is_boss then 1 else 0 end,
                        'idx', v_fish.cat_idx,
                        'killerId', v_cid,
                        'killerNick', v_nick,
                        'reward', v_finisher_pay,
                        'totalJackpot', v_direct_payout,
                        'assistCid', v_assist_cid,
                        'assistNick', v_assist_nick,
                        'assistReward', v_assist_pay
                    )
                );
            else
                update private.banca_room_fishes
                set hp         = v_new_hp,
                    damage_map = v_dmap,
                    updated_at = clock_timestamp()
                where room_code = v_room and fid = v_fid;

                v_hp_arr := v_hp_arr || jsonb_build_array(
                    jsonb_build_array(v_fid, round(v_new_hp), round(v_fish.max_hp))
                );
            end if;
        end loop;
    end loop;

    -- Lưu số dư người bắn & trạng thái Quỹ bàn sau khi kết thúc lô đạn
    update public.players
    set coins = least(v_max_coins, greatest(0::numeric, v_player_coins)),
        laser_qty = greatest(0, coalesce(v_laser_stock, 0)),
        updated_at = now()
    where id = v_uid;

    update private.banca_rooms
    set pool_balance  = v_room_row.pool_balance,
        pool_phase    = v_room_row.pool_phase,
        phase_mult    = v_room_row.phase_mult,
        total_wagered = v_room_row.total_wagered,
        total_paid    = v_room_row.total_paid,
        shots_count   = v_room_row.shots_count,
        kills_count   = v_room_row.kills_count,
        updated_at    = clock_timestamp()
    where room_code = v_room;

    -- Dọn dẹp định kỳ cá cũ (> 3 phút) và giới hạn bảng log gọn nhẹ
    if v_room_row.shots_count % 80 = 0 then
        delete from private.banca_room_fishes
        where room_code = v_room
          and spawned_at < clock_timestamp() - interval '180 seconds';
    end if;

    if v_room_row.shots_count % 500 = 0 then
        delete from private.banca_pool_logs
        where id < (select coalesce(max(id), 0) - 2500 from private.banca_pool_logs);
    end if;

    return jsonb_build_object(
        'coins', trunc(v_player_coins)::text,
        'laser_qty', greatest(0, coalesce(v_laser_stock, 0)),
        'wagered', v_wagered_batch,
        'won', v_won_batch,
        'phase', v_room_row.pool_phase,
        'phase_mult', v_room_row.phase_mult,
        'pool', round(v_room_row.pool_balance, 1),
        'hp_sync', v_hp_arr,
        'kills', v_kills_arr
    );
end;
$$;

revoke all     on function public.resolve_banca_shots(text, text, text, jsonb) from public, anon;
grant  execute on function public.resolve_banca_shots(text, text, text, jsonb) to authenticated;

-- 8) KHÓA CHẶT apply_coin_delta: CHẶN CLIENT TỰ CỘNG XU BẮN CÁ TRÁI PHÉP (BẮN CÁ BẮT BUỘC QUA resolve_banca_shots)
create or replace function public.apply_coin_delta(
    p_delta  numeric,
    p_reason text default 'game'
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid       uuid    := auth.uid();
    v_max_coins numeric := 999999999999999999999999999999::numeric;
    v_delta     numeric := trunc(coalesce(p_delta, 0));
    v_new_coin  numeric;
begin
    if v_uid is null then
        raise exception 'Bạn cần đăng nhập để cập nhật xu.'
            using errcode = '42501';
    end if;

    if v_delta = 0 then
        select p.coins into v_new_coin
        from public.players p
        where p.id = v_uid;
        return coalesce(v_new_coin, 0);
    end if;

    if p_reason = 'free_topup' then
        if v_delta < 0 or v_delta > 2000 then
            raise exception 'Mức nạp miễn phí không hợp lệ.'
                using errcode = '22023';
        end if;
    elsif p_reason = 'doden_bet' then
        if v_delta >= 0 then
            raise exception 'Lệnh đặt cược không hợp lệ.'
                using errcode = '22023';
        end if;
        update public.players
        set coins = coins + v_delta,
            updated_at = now()
        where id = v_uid
          and coins >= abs(v_delta)
        returning coins into v_new_coin;

        if not found then
            raise exception 'Số dư xu trên máy chủ không đủ để đặt cược.'
                using errcode = '22023';
        end if;
        return v_new_coin;
    elsif p_reason = 'doden_win' then
        if v_delta < 0 then
            raise exception 'Lệnh trả thưởng không hợp lệ.'
                using errcode = '22023';
        end if;
    else
        raise exception 'Mọi giao dịch Bắn Cá phải xử lý trực tiếp trên máy chủ (resolve_banca_shots).'
            using errcode = '42501';
    end if;

    update public.players
    set coins = least(v_max_coins, greatest(0::numeric, coins + v_delta)),
        updated_at = now()
    where id = v_uid
    returning coins into v_new_coin;

    if not found then
        raise exception 'Không tìm thấy hồ sơ người chơi.'
            using errcode = 'P0002';
    end if;

    return v_new_coin;
end;
$$;

revoke all     on function public.apply_coin_delta(numeric, text) from public, anon;
grant  execute on function public.apply_coin_delta(numeric, text) to authenticated;

-- 9) HÀM ADMIN THEO DÕI LOG QUỸ BÀN, PHA HIỆN TẠI (TIGHT/NORMAL/LOOSE) & TINH CHỈNH RTP MỤC TIÊU
create or replace function public.admin_get_banca_pool_report(
    p_room text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_rooms jsonb;
    v_logs  jsonb;
    v_cfg   jsonb;
begin
    if auth.uid() is null or not private.is_admin() then
        raise exception 'Chỉ tài khoản Admin mới có quyền xem báo cáo Quỹ bàn & RTP.'
            using errcode = '42501';
    end if;

    select s.config into v_cfg from private.banca_rtp_settings s where s.id = 1;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'room', r.room_code,
                'phase', r.pool_phase,
                'phase_mult', r.phase_mult,
                'pool_balance', r.pool_balance,
                'pool_baseline', r.pool_baseline,
                'total_wagered', r.total_wagered,
                'total_paid', r.total_paid,
                'actual_rtp_pct', case when r.total_wagered > 0 then round((r.total_paid / r.total_wagered) * 100, 2) else 0 end,
                'shots_count', r.shots_count,
                'kills_count', r.kills_count,
                'updated_at', r.updated_at
            )
            order by r.updated_at desc
        ),
        '[]'::jsonb
    )
    into v_rooms
    from private.banca_rooms r
    where (p_room is null or r.room_code = p_room)
      and r.shots_count > 0;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', l.id,
                'room', l.room_code,
                'event_type', l.event_type,
                'prev_phase', l.prev_phase,
                'curr_phase', l.curr_phase,
                'phase_mult', l.phase_mult,
                'pool_balance', l.pool_balance,
                'actual_rtp', l.actual_rtp,
                'detail', l.detail,
                'created_at', l.created_at
            )
        ),
        '[]'::jsonb
    )
    into v_logs
    from (
        select *
        from private.banca_pool_logs
        where (p_room is null or room_code = p_room)
        order by id desc
        limit 40
    ) l;

    return jsonb_build_object(
        'target_rtp', v_cfg->'rtp'->'targetRtp',
        'rooms', v_rooms,
        'recent_logs', v_logs
    );
end;
$$;

revoke all     on function public.admin_get_banca_pool_report(text) from public, anon;
grant  execute on function public.admin_get_banca_pool_report(text) to authenticated;

create or replace function public.admin_update_banca_target_rtp(
    p_target_rtp numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_clamped numeric;
    v_cfg     jsonb;
begin
    if auth.uid() is null or not private.is_admin() then
        raise exception 'Chỉ tài khoản Admin mới có quyền chỉnh RTP mục tiêu.'
            using errcode = '42501';
    end if;

    v_clamped := round(least(0.96, greatest(0.92, coalesce(p_target_rtp, 0.94)))::numeric, 4);

    update private.banca_rtp_settings
    set config = jsonb_set(config, '{rtp,targetRtp}', to_jsonb(v_clamped), true),
        updated_at = now()
    where id = 1
    returning config into v_cfg;

    return jsonb_build_object('target_rtp', v_clamped, 'updated', true);
end;
$$;

revoke all     on function public.admin_update_banca_target_rtp(numeric) from public, anon;
grant  execute on function public.admin_update_banca_target_rtp(numeric) to authenticated;

-- 10) GIỮ NGUYÊN CHỐT CHẶN PHÂN QUYỀN SCHEMA PRIVATE CHO ADMIN
grant usage on schema private to authenticated;
revoke all on schema private from public, anon;
grant execute on function private.is_admin() to authenticated;
