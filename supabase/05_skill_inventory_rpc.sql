-- =====================================================================
-- CYBER ROYAL ARCADE - BƯỚC 4: HÀM RPC TRỪ KHO VẬT PHẨM KỸ NĂNG AN TOÀN
-- Cho phép người chơi đã đăng nhập trừ 1 lượt Đóng Băng / Laze / Đạn Điện
-- khi kích hoạt kỹ năng trong Bắn Cá mà không cho phép tự cộng thêm.
-- =====================================================================

create or replace function public.consume_skill_item(p_skill text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid       uuid := auth.uid();
    v_remaining integer;
begin
    if v_uid is null then
        raise exception 'Bạn cần đăng nhập để sử dụng vật phẩm.'
            using errcode = '42501';
    end if;

    if p_skill = 'freeze' then
        update public.players
        set freeze_qty = freeze_qty - 1, updated_at = now()
        where id = v_uid and freeze_qty > 0
        returning freeze_qty into v_remaining;
    elsif p_skill = 'laser' then
        update public.players
        set laser_qty = laser_qty - 1, updated_at = now()
        where id = v_uid and laser_qty > 0
        returning laser_qty into v_remaining;
    elsif p_skill = 'electric' then
        update public.players
        set electric_qty = electric_qty - 1, updated_at = now()
        where id = v_uid and electric_qty > 0
        returning electric_qty into v_remaining;
    else
        raise exception 'Loại kỹ năng không hợp lệ: %', coalesce(p_skill, 'null')
            using errcode = '22023';
    end if;

    if found then
        return jsonb_build_object('consumed', true, 'remaining', v_remaining);
    end if;

    return jsonb_build_object('consumed', false, 'remaining', 0);
end;
$$;

revoke all     on function public.consume_skill_item(text) from public, anon;
grant  execute on function public.consume_skill_item(text) to authenticated;
