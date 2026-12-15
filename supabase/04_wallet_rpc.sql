-- =====================================================================
-- CYBER ROYAL ARCADE - HÀM RPC ĐỒNG BỘ XU & ĐẶT CƯỢC AN TOÀN (ĐÃ GỠ GIỚI HẠN 5M)
-- - Không giới hạn mức trừ xu / All-In với số dư lớn (50M, 500M, hàng tỷ xu).
-- - Với p_reason = 'doden_bet': kiểm tra nguyên tử (atomic) đủ số dư trên DB
--   trước khi trừ, tránh quay khống hoặc âm tiền.
-- - Với p_reason = 'free_topup': giữ trần +2.000 xu mỗi lần nạp miễn phí.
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

    -- Chỉ giới hạn nút nạp miễn phí (+1.000 / +2.000 xu)
    if p_reason = 'free_topup' and (p_delta < 0 or p_delta > 2000) then
        raise exception 'Mức nạp miễn phí không hợp lệ.'
            using errcode = '22023';
    end if;

    -- Đặt cược Đỏ Đen: bắt buộc trừ nguyên tử đúng số dư thật đang có trên DB
    if p_reason = 'doden_bet' and p_delta < 0 then
        update public.players
        set coins = coins + p_delta,
            updated_at = now()
        where id = v_uid
          and coins >= abs(p_delta)
        returning coins into v_new_coin;

        if not found then
            raise exception 'Số dư xu trên máy chủ không đủ để đặt cược.'
                using errcode = '22023';
        end if;

        return v_new_coin;
    end if;

    -- Biến động bắn cá & trả thưởng thắng Đỏ Đen (hỗ trợ cả ví hàng trăm triệu / tỷ xu)
    if p_delta > 1000000000000 then
        raise exception 'Biến động xu vượt ngưỡng an toàn.'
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
