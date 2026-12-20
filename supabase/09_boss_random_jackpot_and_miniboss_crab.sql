-- =====================================================================
-- MIGRATION 09: NỔ BOSS THEO GIÁ ĐẠN + RANDOM TRONG KHOẢNG DAO ĐỘNG & BOSS PHỤ CUA MÁY KHOAN
-- - Boss không còn trả số xu cứng cố định: tiền thưởng tỉ lệ với giá đạn kết liễu (tuỳ giá tiền)
--   nhân hệ số Boss và dao động ngẫu nhiên đối xứng [0.65x .. 1.35x] (kỳ vọng = 1.00x -> giữ chuẩn RTP 94%).
-- - Trả thêm rollRatio (0..1) trong gói kills để client kích hoạt hiệu ứng MƯA XU TRÀN MÀN HÌNH khi trúng khoảng cao nhất.
-- - Nâng Cua Máy Khoan (drill_crab) lên tầm Boss phụ (multiplier 45, HP 1550).
-- =====================================================================

update private.banca_rtp_settings
set config = jsonb_set(
    jsonb_set(
        config,
        '{pool,maxDeficitLargeAndBoss}',
        '-18000'::jsonb,
        true
    ),
    '{species,drill_crab}',
    '{"catIdx": 3, "isBoss": false, "tier": "special", "multiplier": 45, "directMultiplier": 33, "blastMultiplier": 12, "baseHp": 1550}'::jsonb,
    true
),
updated_at = now()
where id = 1;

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
    v_boss_bet       numeric;
    v_roll_ratio     numeric;
    v_roll_mult      numeric;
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
    v_def_large   := coalesce((v_pool_cfg->>'maxDeficitLargeAndBoss')::numeric, -18000);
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
            v_player_coins           := v_player_coins - v_cost;
            v_wagered_batch          := v_wagered_batch + v_cost;
            v_room_row.total_wagered := v_room_row.total_wagered + v_cost;
            v_room_row.pool_balance  := v_room_row.pool_balance + (v_cost * v_target_rtp);
            v_room_row.shots_count   := v_room_row.shots_count + 1;
            v_stake_pool             := v_cost;

        elsif v_kind = 'paid_skill' then
            v_skill := coalesce(v_ev->>'skill', '');
            if v_skill not in ('freeze', 'laser', 'electric') then
                continue;
            end if;
            v_cost := coalesce((v_cfg->'weapons'->'skillCosts'->>v_skill)::numeric, 500);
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
            if coalesce(v_laser_stock, 0) <= 0 then
                continue;
            end if;
            v_laser_stock := v_laser_stock - 1;
            v_stake_pool  := coalesce((v_cfg->'weapons'->'skillCosts'->>'laser')::numeric, 1200);
            v_max_t       := v_max_lt;
            v_is_blast    := true;

        elsif v_kind = 'special_blast' then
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

            v_dmap := coalesce(v_fish.damage_map, '{}'::jsonb);
            v_old_entry := v_dmap->v_cid;
            v_old_dmg := coalesce((v_old_entry->>'dmg')::numeric, 0) + v_alloc;
            v_dmap := jsonb_set(
                v_dmap,
                array[v_cid],
                jsonb_build_object('uid', v_uid::text, 'nick', v_nick, 'dmg', round(v_old_dmg, 2)),
                true
            );

            v_roll_ratio := 0.5;
            v_boss_bet   := greatest(5.0, coalesce(nullif(v_cost, 0), 80.0));

            if v_fish.is_boss then
                -- Thưởng kỳ vọng Boss tỉ lệ theo mức đạn bắn (5..80 xu, hoặc tối đa 120 xu với kỹ năng)
                if v_kind in ('paid_skill', 'free_laser_item', 'special_blast') then
                    v_boss_bet := least(120.0, greatest(25.0, round(v_alloc)));
                end if;
                v_econ_reward   := greatest(50.0, round(v_boss_bet * v_fish.multiplier));
                v_direct_payout := v_econ_reward;
            else
                if v_cost <= 0 then
                    v_cost := 80;
                end if;
                v_econ_reward   := round(v_cost * v_fish.multiplier);
                v_direct_payout := round(v_cost * v_fish.direct_multiplier);
            end if;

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

            v_sens_cfg := v_pool_cfg->'tierSensitivity'->v_fish.tier;
            if v_room_row.phase_mult < 1.0 then
                v_tier_phase_f := greatest(0.45, 1.0 + (v_room_row.phase_mult - 1.0) * coalesce((v_sens_cfg->>'tight')::numeric, 1.0));
            else
                v_tier_phase_f := 1.0 + (v_room_row.phase_mult - 1.0) * coalesce((v_sens_cfg->>'loose')::numeric, 1.0);
            end if;

            v_phi   := private.compute_fish_hp_curve_factor(v_fish.tier, v_depletion, v_cfg);
            v_max_p := coalesce((v_cfg->'tierCurves'->v_fish.tier->>'maxKillProb')::numeric, 0.50);

            if v_is_blast then
                v_p_base := v_alloc / greatest(1.0, v_direct_payout);
                v_max_p  := greatest(v_max_p, 0.85);
            else
                v_p_base := (v_target_rtp * v_alloc) / greatest(1.0, v_econ_reward);
            end if;

            v_p_kill := least(v_max_p, greatest(0.0, v_p_base * v_phi * v_tier_phase_f * v_ks_mult));

            if v_fish.tier in ('small', 'medium') then
                v_can_afford := (v_room_row.pool_balance - v_direct_payout) >= v_def_small;
            else
                v_can_afford := (v_room_row.pool_balance - v_direct_payout) >= v_def_large;
            end if;

            if v_can_afford and random() < v_p_kill then
                -- Khi Boss (hoặc Boss phụ Cua Máy Khoan) nổ: quay số xu ngẫu nhiên đối xứng quanh kỳ vọng (giữ chuẩn RTP 94%)
                if v_fish.is_boss then
                    v_roll_ratio    := random();
                    v_roll_mult     := 0.65 + (v_roll_ratio * 0.70); -- [0.65x .. 1.35x], trung bình = 1.00x
                    v_direct_payout := greatest(25, round(v_econ_reward * v_roll_mult));
                elsif v_fish.species_id = 'drill_crab' then
                    v_roll_ratio    := random();
                    v_roll_mult     := 0.75 + (v_roll_ratio * 0.50); -- [0.75x .. 1.25x], trung bình = 1.00x
                    v_direct_payout := greatest(15, round(v_direct_payout * v_roll_mult));
                end if;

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
                    blast_budget  = case when v_fish.blast_multiplier > 0 then round(greatest(5.0, v_cost) * v_fish.blast_multiplier, 2) else 0 end,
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
                            'betCost', v_boss_bet,
                            'rollRatio', round(v_roll_ratio, 3),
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
                        'rollRatio', round(v_roll_ratio, 3),
                        'betCost', v_boss_bet,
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
