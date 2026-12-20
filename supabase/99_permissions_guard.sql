-- =====================================================================
-- CYBER ROYAL ARCADE - CHỐT CHẶN PHÂN QUYỀN (CHẠY SAU MỖI LẦN SỬA DATABASE)
-- Mục đích: đảm bảo Admin luôn sửa được xu/vật phẩm & tặng quà toàn server,
-- đồng thời người chơi thường KHÔNG tự sửa được tài nguyên của mình.
-- Cách dùng: Supabase Dashboard -> SQL Editor -> dán toàn bộ file -> Run.
-- Nếu có lỗi phân quyền, script sẽ TỰ SỬA rồi KIỂM TRA LẠI, báo lỗi rõ ràng nếu vẫn hỏng.
-- =====================================================================

-- 1) Tự khôi phục các quyền bắt buộc (chạy lại nhiều lần vẫn an toàn)
grant usage on schema private to authenticated;
revoke all on schema private from public, anon;
grant execute on function private.is_admin() to authenticated;

revoke all on table private.banca_rooms from public, anon, authenticated;
revoke all on table private.banca_room_seats from public, anon, authenticated;
revoke all on table private.banca_rtp_settings from public, anon, authenticated;
revoke all on table private.banca_room_fishes from public, anon, authenticated;
revoke all on table private.banca_pool_logs from public, anon, authenticated;
revoke all on table private.deleted_accounts from public, anon, authenticated;
revoke all on table private.guest_signup_limits from public, anon, authenticated;

-- 2) Kiểm tra lại, báo lỗi ngay nếu còn sai
do $$
begin
    if not has_schema_privilege('authenticated', 'private', 'USAGE') then
        raise exception 'LỖI: authenticated thiếu USAGE trên schema private -> Admin sẽ không sửa được người chơi.';
    end if;

    if not has_function_privilege('authenticated', 'private.is_admin()', 'EXECUTE') then
        raise exception 'LỖI: authenticated không gọi được private.is_admin().';
    end if;

    if has_table_privilege('authenticated', 'private.banca_room_seats', 'SELECT') then
        raise exception 'LỖI BẢO MẬT: người chơi đọc được bảng private.banca_room_seats.';
    end if;

    if has_table_privilege('authenticated', 'private.deleted_accounts', 'SELECT') then
        raise exception 'LỖI BẢO MẬT: người chơi đọc được bảng private.deleted_accounts.';
    end if;

    if has_schema_privilege('anon', 'private', 'USAGE') then
        raise exception 'LỖI BẢO MẬT: khách chưa đăng nhập (anon) truy cập được schema private.';
    end if;

    raise notice '✅ PHÂN QUYỀN ADMIN & NGƯỜI CHƠI HOẠT ĐỘNG ĐÚNG.';
end $$;
