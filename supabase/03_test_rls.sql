-- =====================================================================
-- CYBER ROYAL ARCADE - KIỂM TRA BẢO MẬT RLS
-- Cần ít nhất 1 tài khoản người chơi thường (role = 'user').
-- Chạy toàn bộ file trong SQL Editor; không làm thay đổi dữ liệu.
-- Kết quả hiện ở cột "ket_qua_kiem_tra".
-- =====================================================================

-- Giả lập 1 người chơi thường đang đăng nhập trên website
select set_config(
    'request.jwt.claims',
    json_build_object(
        'sub',  (select id::text from public.players where role = 'user' order by created_at limit 1),
        'role', 'authenticated'
    )::text,
    true
);

set local role authenticated;

do $$
declare
    v_uid      uuid := auth.uid();
    v_rows     integer;
    v_result   text := '';
begin
    if v_uid is null then
        perform set_config('test.result',
            'CHƯA CÓ NGƯỜI CHƠI THƯỜNG: hãy tạo 1 tài khoản test (Authentication > Users > Add user) rồi chạy lại.',
            true);
        return;
    end if;

    -- Test 1: chỉ thấy đúng hồ sơ của mình
    select count(*) into v_rows from public.players;
    v_result := v_result || format(E'1) Chỉ thấy hồ sơ của mình (%s dòng): %s\n',
        v_rows, case when v_rows = 1 then 'ĐẠT' else 'LỖI' end);

    -- Test 2: tự cộng xu
    begin
        update public.players set coins = coins + 999999 where id = v_uid;
        v_result := v_result || E'2) Tự cộng xu: LỖI - vẫn sửa được!\n';
    exception when insufficient_privilege then
        v_result := v_result || E'2) Tự cộng xu bị chặn: ĐẠT\n';
    end;

    -- Test 3: tự cộng Laze / Đạn Điện / Đóng Băng
    begin
        update public.players
        set laser_qty = laser_qty + 99, electric_qty = electric_qty + 99, freeze_qty = freeze_qty + 99
        where id = v_uid;
        v_result := v_result || E'3) Tự cộng vật phẩm: LỖI - vẫn sửa được!\n';
    exception when insufficient_privilege then
        v_result := v_result || E'3) Tự cộng vật phẩm bị chặn: ĐẠT\n';
    end;

    -- Test 4: tự nâng quyền admin
    begin
        update public.players set role = 'admin' where id = v_uid;
        v_result := v_result || E'4) Tự nâng quyền admin: LỖI - vẫn sửa được!\n';
    exception when insufficient_privilege then
        v_result := v_result || E'4) Tự nâng quyền admin bị chặn: ĐẠT\n';
    end;

    -- Test 5: sửa xu của người khác (RLS ẩn dòng -> 0 dòng bị sửa)
    update public.players set nickname = nickname where id <> v_uid;
    get diagnostics v_rows = row_count;
    v_result := v_result || format(E'5) Sửa hồ sơ người khác (%s dòng bị ảnh hưởng): %s\n',
        v_rows, case when v_rows = 0 then 'ĐẠT' else 'LỖI' end);

    -- Test 6: tự tạo thêm hồ sơ
    begin
        insert into public.players (id, nickname) values (gen_random_uuid(), 'hack');
        v_result := v_result || E'6) Tự tạo hồ sơ: LỖI - vẫn tạo được!\n';
    exception when insufficient_privilege then
        v_result := v_result || E'6) Tự tạo hồ sơ bị chặn: ĐẠT\n';
    end;

    -- Test 7: được phép đổi nickname của chính mình (thử rồi hoàn tác)
    begin
        update public.players set nickname = 'TestNick' where id = v_uid;
        get diagnostics v_rows = row_count;
        raise exception using errcode = 'P0001', message = 'hoan_tac_' || v_rows;
    exception
        when insufficient_privilege then
            v_result := v_result || E'7) Đổi nickname của mình: LỖI - bị chặn nhầm\n';
        when raise_exception then
            v_result := v_result || format(E'7) Đổi nickname của mình: %s\n',
                case when sqlerrm = 'hoan_tac_1' then 'ĐẠT' else 'LỖI' end);
    end;

    perform set_config('test.result', v_result, true);
end;
$$;

select current_setting('test.result', true) as ket_qua_kiem_tra;
