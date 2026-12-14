-- =====================================================================
-- CYBER ROYAL ARCADE - BƯỚC 2: HÀM RPC ĐỒNG BỘ XU AN TOÀN CHO NGƯỜI CHƠI
-- Cho phép người chơi đã đăng nhập cập nhật biến động xu từ game
-- (bắn cá, quay đỏ đen, nạp miễn phí) mà KHÔNG mở quyền UPDATE trực tiếp
-- lên cột coins/role/vật phẩm.
-- =====================================================================

create or replace function public.apply_coin_delta(
    p_delta  bigint,
    p_reason text default 'game'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid      uuid := auth.uid();
    v_new_coin bigint;
begin
    if v_uid is null then
        raise exception 'Bạn cần đăng nhập để cập nhật xu.'
            using errcode = '42501';
    end if;

    if p_delta is null or p_delta = 0 then
        select p.coins into v_new_coin
        from public.players p
        where p.id = v_uid;
        return coalesce(v_new_coin, 0);
    end if;

    -- Giới hạn mức biến động mỗi lần gọi để chống spam/tràn số
    if p_reason = 'free_topup' and (p_delta < 0 or p_delta > 2000) then
        raise exception 'Mức nạp miễn phí không hợp lệ.'
            using errcode = '22023';
    end if;

    if abs(p_delta) > 5000000 then
        raise exception 'Biến động xu vượt giới hạn cho phép.'
            using errcode = '22023';
    end if;

    update public.players
    set coins = greatest(0, coins + p_delta),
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

revoke all     on function public.apply_coin_delta(bigint, text) from public, anon;
grant  execute on function public.apply_coin_delta(bigint, text) to authenticated;
