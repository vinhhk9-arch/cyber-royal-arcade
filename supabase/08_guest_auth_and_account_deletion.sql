-- =====================================================================
-- CYBER ROYAL ARCADE - ĐĂNG KÝ KHÁCH (KHÔNG CẦN GMAIL) & XOÁ TÀI KHOẢN VĨNH VIỄN
-- =====================================================================

-- 1) Mở rộng bảng public.players hỗ trợ tài khoản Khách (không cần Gmail)
alter table public.players
    add column if not exists is_guest boolean not null default false;

alter table public.players
    add column if not exists guest_username text;

create unique index if not exists players_guest_username_lower_uidx
    on public.players (lower(guest_username))
    where guest_username is not null;

-- 2) Bảng private.deleted_accounts lưu vết tài khoản bị Admin xoá vĩnh viễn
create table if not exists private.deleted_accounts (
    user_id        uuid primary key,
    email_lower    text,
    guest_username text,
    nickname       text,
    was_guest      boolean not null default false,
    deleted_by     uuid,
    reason         text not null default 'admin_deleted',
    re_registered  boolean not null default false,
    deleted_at     timestamptz not null default clock_timestamp()
);

create index if not exists idx_deleted_accounts_email_active
    on private.deleted_accounts (email_lower)
    where email_lower is not null and re_registered = false;

create index if not exists idx_deleted_accounts_guest_active
    on private.deleted_accounts (lower(guest_username))
    where guest_username is not null and re_registered = false;

alter table private.deleted_accounts enable row level security;
revoke all on table private.deleted_accounts from public, anon, authenticated;

-- 3) Bảng private.guest_signup_limits giới hạn tốc độ tạo tài khoản Khách chống spam
create table if not exists private.guest_signup_limits (
    id         bigint generated always as identity primary key,
    ip_hash    text not null,
    created_at timestamptz not null default clock_timestamp()
);

create index if not exists idx_guest_signup_limits_ip_time
    on private.guest_signup_limits (ip_hash, created_at desc);

alter table private.guest_signup_limits enable row level security;
revoke all on table private.guest_signup_limits from public, anon, authenticated;

-- 4) Cập nhật handle_new_user() hỗ trợ Khách (dựa vào raw_app_meta_data không thể giả mạo từ client)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_email_raw text    := lower(trim(coalesce(new.email, '')));
    v_is_guest  boolean := (lower(coalesce(new.raw_app_meta_data ->> 'is_guest', 'false')) = 'true')
                           or (v_email_raw like 'guest.%@guest.cyberarcade.app');
    v_g_user    text    := nullif(
        lower(trim(coalesce(
            new.raw_app_meta_data ->> 'guest_username',
            case when v_email_raw like 'guest.%@guest.cyberarcade.app'
                 then split_part(substring(v_email_raw from 7), '@', 1)
                 else null end,
            ''
        ))),
        ''
    );
    v_email     text    := case when v_is_guest then null else nullif(trim(coalesce(new.email, '')), '') end;
begin
    insert into public.players (id, email, nickname, role, is_guest, guest_username)
    values (
        new.id,
        v_email,
        left(
            coalesce(
                nullif(trim(new.raw_user_meta_data ->> 'nickname'), ''),
                v_g_user,
                nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                'Người Chơi'
            ),
            18
        ),
        case
            when (not v_is_guest)
                 and v_email_raw = 'vinhhk9@gmail.com'
                 and new.email_confirmed_at is not null
            then 'admin'
            else 'user'
        end,
        v_is_guest,
        case when v_is_guest then v_g_user else null end
    )
    on conflict (id) do update
    set is_guest       = excluded.is_guest or public.players.is_guest,
        guest_username = coalesce(excluded.guest_username, public.players.guest_username),
        email          = case when (excluded.is_guest or public.players.is_guest) then null else public.players.email end;

    -- Nếu người chơi đăng ký lại tài khoản mới với cùng email / tên khách cũ sau khi từng bị xoá
    if v_email is not null then
        update private.deleted_accounts
        set re_registered = true
        where email_lower = lower(v_email)
          and re_registered = false;
    end if;

    if v_g_user is not null then
        update private.deleted_accounts
        set re_registered = true
        where lower(guest_username) = v_g_user
          and re_registered = false;
    end if;

    return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 5) Chặn người chơi thường tự sửa cột is_guest / guest_username
create or replace function public.protect_player_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if current_user in ('authenticated', 'anon') then
        if new.id is distinct from old.id
           or new.created_at is distinct from old.created_at then
            raise exception 'Không được thay đổi mã người chơi.'
                using errcode = '42501';
        end if;

        if not private.is_admin() then
            if new.email          is distinct from old.email
               or new.role           is distinct from old.role
               or new.is_guest       is distinct from old.is_guest
               or new.guest_username is distinct from old.guest_username
               or new.coins          is distinct from old.coins
               or new.freeze_qty     is distinct from old.freeze_qty
               or new.laser_qty      is distinct from old.laser_qty
               or new.electric_qty   is distinct from old.electric_qty then
                raise exception 'Bạn không có quyền sửa xu, vật phẩm hoặc quyền hạn.'
                    using errcode = '42501';
            end if;
        end if;
    end if;

    new.updated_at := now();
    return new;
end;
$$;

-- 6) Hàm kiểm tra trạng thái tài khoản đang đăng nhập (phát hiện ngay khi bị Admin xoá vĩnh viễn)
create or replace function public.check_my_account_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_uid      uuid := auth.uid();
    v_del_row  private.deleted_accounts%rowtype;
begin
    if v_uid is null then
        return jsonb_build_object('status', 'unauthenticated');
    end if;

    select * into v_del_row
    from private.deleted_accounts
    where user_id = v_uid
    limit 1;

    if found then
        return jsonb_build_object(
            'status', 'deleted',
            'reason', v_del_row.reason,
            'deleted_at', v_del_row.deleted_at
        );
    end if;

    if not exists (select 1 from public.players p where p.id = v_uid) then
        return jsonb_build_object(
            'status', 'deleted',
            'reason', 'account_missing'
        );
    end if;

    return jsonb_build_object('status', 'active');
end;
$$;

revoke all     on function public.check_my_account_status() from public, anon;
grant  execute on function public.check_my_account_status() to authenticated;

-- 7) Hàm kiểm tra một email / tên khách có phải tài khoản đã bị xoá vĩnh viễn hay không
--    (chỉ gọi khi đăng nhập thất bại để hiện đúng thông báo cho người chơi bị xoá)
create or replace function public.is_identifier_deleted(p_identifier text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_id text := lower(trim(coalesce(p_identifier, '')));
begin
    if v_id = '' or char_length(v_id) > 120 then
        return false;
    end if;

    return exists (
        select 1
        from private.deleted_accounts d
        where d.re_registered = false
          and (
              (d.email_lower is not null and d.email_lower = v_id)
              or (d.guest_username is not null and lower(d.guest_username) = v_id)
          )
    );
end;
$$;

revoke all     on function public.is_identifier_deleted(text) from public;
grant  execute on function public.is_identifier_deleted(text) to anon, authenticated, service_role;

-- 8) Hàm nội bộ dành RIÊNG cho Edge Function (service_role): giới hạn spam tạo Khách
create or replace function public.internal_check_guest_rate_limit(
    p_ip_hash      text,
    p_per_ip_limit integer default 15,
    p_global_limit integer default 120
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_ip_cnt     integer;
    v_global_cnt integer;
begin
    delete from private.guest_signup_limits
    where created_at < clock_timestamp() - interval '2 hours';

    select count(*) into v_ip_cnt
    from private.guest_signup_limits
    where ip_hash = p_ip_hash
      and created_at >= clock_timestamp() - interval '1 hour';

    if v_ip_cnt >= greatest(1, p_per_ip_limit) then
        return false;
    end if;

    select count(*) into v_global_cnt
    from private.guest_signup_limits
    where created_at >= clock_timestamp() - interval '1 hour';

    if v_global_cnt >= greatest(10, p_global_limit) then
        return false;
    end if;

    insert into private.guest_signup_limits (ip_hash) values (p_ip_hash);
    return true;
end;
$$;

revoke all     on function public.internal_check_guest_rate_limit(text, integer, integer) from public, anon, authenticated;
grant  execute on function public.internal_check_guest_rate_limit(text, integer, integer) to service_role;

-- 9) Hàm nội bộ dành RIÊNG cho Edge Function (service_role): tra cứu email nội bộ của tài khoản Khách theo username
create or replace function public.internal_lookup_guest_auth_email(p_username text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_uname text := lower(trim(coalesce(p_username, '')));
    v_email text;
begin
    if v_uname = '' then
        return null;
    end if;

    select u.email into v_email
    from public.players p
    join auth.users u on u.id = p.id
    where p.is_guest = true
      and lower(p.guest_username) = v_uname
    limit 1;

    return v_email;
end;
$$;

revoke all     on function public.internal_lookup_guest_auth_email(text) from public, anon, authenticated;
grant  execute on function public.internal_lookup_guest_auth_email(text) to service_role;

-- 10) Hàm nội bộ dành RIÊNG cho Edge Function (service_role): ghi nhận xoá vĩnh viễn + dọn ghế phòng bắn cá
create or replace function public.admin_prepare_delete_player(
    p_player_id uuid,
    p_admin_id  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_target   public.players%rowtype;
    v_room     record;
    v_next_h   text;
begin
    if not exists (
        select 1 from public.players a
        where a.id = p_admin_id and a.role = 'admin'
    ) then
        raise exception 'Chỉ tài khoản Admin mới có quyền xoá người chơi.'
            using errcode = '42501';
    end if;

    if p_player_id = p_admin_id then
        raise exception 'Bạn không thể tự xoá chính tài khoản Admin đang đăng nhập.'
            using errcode = '22023';
    end if;

    select * into v_target
    from public.players
    where id = p_player_id
    for update;

    if not found then
        raise exception 'Không tìm thấy tài khoản người chơi cần xoá.'
            using errcode = 'P0002';
    end if;

    if v_target.role = 'admin' then
        raise exception 'Không thể xoá tài khoản có quyền Admin.'
            using errcode = '42501';
    end if;

    -- Lưu vết tài khoản bị xoá vĩnh viễn
    insert into private.deleted_accounts (
        user_id, email_lower, guest_username, nickname, was_guest, deleted_by, reason, re_registered, deleted_at
    ) values (
        v_target.id,
        nullif(lower(trim(coalesce(v_target.email, ''))), ''),
        nullif(lower(trim(coalesce(v_target.guest_username, ''))), ''),
        v_target.nickname,
        v_target.is_guest,
        p_admin_id,
        'admin_deleted',
        false,
        clock_timestamp()
    )
    on conflict (user_id) do update
    set email_lower    = excluded.email_lower,
        guest_username = excluded.guest_username,
        nickname       = excluded.nickname,
        was_guest      = excluded.was_guest,
        deleted_by     = excluded.deleted_by,
        reason         = 'admin_deleted',
        re_registered  = false,
        deleted_at     = clock_timestamp();

    -- Rời mọi ghế bàn bắn cá và chuyển quyền Host mượt cho người chơi còn lại
    for v_room in
        with removed as (
            delete from private.banca_room_seats
            where user_id = p_player_id
            returning room_code
        )
        select distinct room_code from removed
    loop
        perform pg_advisory_xact_lock(hashtext('banca_room:' || v_room.room_code));
        select rs.client_id into v_next_h
        from private.banca_room_seats rs
        where rs.room_code = v_room.room_code
        order by rs.joined_at asc, rs.seat_index asc
        limit 1;

        update private.banca_rooms
        set host_client_id = v_next_h,
            ocean_snapshot = case when v_next_h is null then null else ocean_snapshot end,
            updated_at = clock_timestamp()
        where room_code = v_room.room_code;
    end loop;

    return jsonb_build_object(
        'ok', true,
        'id', v_target.id,
        'nickname', v_target.nickname,
        'email', v_target.email,
        'is_guest', v_target.is_guest,
        'guest_username', v_target.guest_username
    );
end;
$$;

revoke all     on function public.admin_prepare_delete_player(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.admin_prepare_delete_player(uuid, uuid) to service_role;

create or replace function public.admin_rollback_deleted_player(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from private.deleted_accounts where user_id = p_player_id;
end;
$$;

revoke all     on function public.admin_rollback_deleted_player(uuid) from public, anon, authenticated;
grant  execute on function public.admin_rollback_deleted_player(uuid) to service_role;

-- 11) Giữ nguyên chốt chặn phân quyền schema private cho Admin
grant usage on schema private to authenticated;
revoke all on schema private from public, anon;
grant execute on function private.is_admin() to authenticated;
