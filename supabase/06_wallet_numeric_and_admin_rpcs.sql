-- =====================================================================
-- CYBER ROYAL ARCADE - NÂNG GIỚI HẠN LƯU TRỮ XU LÊN NUMERIC(36, 0) (TỚI 999 Oc)
-- - Nâng cột public.players.coins từ bigint lên numeric(36, 0) để không bao giờ
--   bị lỗi "bigint out of range" khi sở hữu / thắng cược số xu cực lớn (T, Qa, Qi, Sx, Sp, Oc).
-- - Cập nhật public.apply_coin_delta(numeric, text) hỗ trợ số xu lớn không tràn số.
-- - Thêm 2 hàm Admin nguyên tử: admin_adjust_player_resources & admin_gift_all_players
--   để Admin cộng/đặt xu & tặng quà toàn server chính xác tuyệt đối, không lệch khi người chơi đang chơi.
-- =====================================================================

-- 1) Nâng kiểu dữ liệu cột coins lên numeric(36, 0) (tối đa 999 Oc = 10^30 - 1)
alter table public.players
    alter column coins type numeric(36, 0) using coins::numeric(36, 0);

alter table public.players
    alter column coins set default 2500;

-- 2) Cập nhật hàm apply_coin_delta nhận numeric thay vì bigint (không còn trần 1T / bigint)
drop function if exists public.apply_coin_delta(bigint, text);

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
    v_max_coins numeric := 999999999999999999999999999999::numeric; -- 999 Oc (10^30 - 1)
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

    -- Giữ trần an toàn cho nút nạp miễn phí (+1.000 / +2.000 xu)
    if p_reason = 'free_topup' and (v_delta < 0 or v_delta > 2000) then
        raise exception 'Mức nạp miễn phí không hợp lệ.'
            using errcode = '22023';
    end if;

    -- Đặt cược Đỏ Đen: trừ nguyên tử kiểm tra đủ số dư thật trên DB
    if p_reason = 'doden_bet' and v_delta < 0 then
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
    end if;

    -- Mọi giao dịch bắn cá & trả thưởng Đỏ Đen: kẹp an toàn trong [0 .. 999 Oc], không bao giờ tràn số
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

-- 3) Hàm Admin chỉnh sửa / cộng thêm tài nguyên cho 1 người chơi (hỗ trợ cả chế độ 'set' và 'add')
create or replace function public.admin_adjust_player_resources(
    p_player_id uuid,
    p_mode      text    default 'set',
    p_coins     numeric default 0,
    p_freeze    integer default 0,
    p_laser     integer default 0,
    p_electric  integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_max_coins numeric := 999999999999999999999999999999::numeric; -- 999 Oc
    v_max_qty   integer := 999999999;
    v_coins_val numeric := trunc(coalesce(p_coins, 0));
    v_row       public.players%rowtype;
begin
    if auth.uid() is null or not private.is_admin() then
        raise exception 'Chỉ tài khoản Admin mới có quyền chỉnh sửa tài nguyên người chơi.'
            using errcode = '42501';
    end if;

    if p_mode = 'add' then
        update public.players
        set coins        = least(v_max_coins, greatest(0::numeric, coins + v_coins_val)),
            freeze_qty   = least(v_max_qty, greatest(0, freeze_qty   + coalesce(p_freeze, 0))),
            laser_qty    = least(v_max_qty, greatest(0, laser_qty    + coalesce(p_laser, 0))),
            electric_qty = least(v_max_qty, greatest(0, electric_qty + coalesce(p_electric, 0))),
            updated_at   = now()
        where id = p_player_id
        returning * into v_row;
    else
        update public.players
        set coins        = least(v_max_coins, greatest(0::numeric, v_coins_val)),
            freeze_qty   = least(v_max_qty, greatest(0, coalesce(p_freeze, 0))),
            laser_qty    = least(v_max_qty, greatest(0, coalesce(p_laser, 0))),
            electric_qty = least(v_max_qty, greatest(0, coalesce(p_electric, 0))),
            updated_at   = now()
        where id = p_player_id
        returning * into v_row;
    end if;

    if not found then
        raise exception 'Không tìm thấy người chơi cần cập nhật.'
            using errcode = 'P0002';
    end if;

    return jsonb_build_object(
        'id', v_row.id,
        'coins', v_row.coins::text,
        'freeze_qty', v_row.freeze_qty,
        'laser_qty', v_row.laser_qty,
        'electric_qty', v_row.electric_qty
    );
end;
$$;

revoke all     on function public.admin_adjust_player_resources(uuid, text, numeric, integer, integer, integer) from public, anon;
grant  execute on function public.admin_adjust_player_resources(uuid, text, numeric, integer, integer, integer) to authenticated;

-- 4) Hàm Admin tặng quà toàn server nguyên tử (1 lệnh SQL duy nhất, không lệch số dư)
create or replace function public.admin_gift_all_players(
    p_add_coins    numeric default 0,
    p_add_freeze   integer default 0,
    p_add_laser    integer default 0,
    p_add_electric integer default 0
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_max_coins numeric := 999999999999999999999999999999::numeric; -- 999 Oc
    v_max_qty   integer := 999999999;
    v_add_c     numeric := greatest(0::numeric, trunc(coalesce(p_add_coins, 0)));
    v_add_f     integer := greatest(0, coalesce(p_add_freeze, 0));
    v_add_l     integer := greatest(0, coalesce(p_add_laser, 0));
    v_add_e     integer := greatest(0, coalesce(p_add_electric, 0));
    v_count     integer;
begin
    if auth.uid() is null or not private.is_admin() then
        raise exception 'Chỉ tài khoản Admin mới có quyền tặng quà toàn server.'
            using errcode = '42501';
    end if;

    if v_add_c = 0 and v_add_f = 0 and v_add_l = 0 and v_add_e = 0 then
        return 0;
    end if;

    update public.players
    set coins        = least(v_max_coins, coins + v_add_c),
        freeze_qty   = least(v_max_qty, freeze_qty + v_add_f),
        laser_qty    = least(v_max_qty, laser_qty + v_add_l),
        electric_qty = least(v_max_qty, electric_qty + v_add_e),
        updated_at   = now()
    where true;

    get diagnostics v_count = row_count;
    return v_count;
end;
$$;

revoke all     on function public.admin_gift_all_players(numeric, integer, integer, integer) from public, anon;
grant  execute on function public.admin_gift_all_players(numeric, integer, integer, integer) to authenticated;

-- 5) Đảm bảo quyền schema private luôn giữ nguyên cho Admin
grant usage on schema private to authenticated;
revoke all on schema private from public, anon;
grant execute on function private.is_admin() to authenticated;
