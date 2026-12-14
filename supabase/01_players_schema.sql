-- =====================================================================
-- CYBER ROYAL ARCADE - BƯỚC 1: BẢNG NGƯỜI CHƠI + BẢO MẬT (RLS)
-- Chạy toàn bộ file này 1 lần trong: Supabase Dashboard > SQL Editor > New query > Run
-- Chạy lại nhiều lần cũng an toàn (không mất dữ liệu).
-- =====================================================================

-- 1) BẢNG NGƯỜI CHƠI ---------------------------------------------------
create table if not exists public.players (
    id            uuid primary key references auth.users (id) on delete cascade,
    email         text,
    nickname      text        not null default 'Người Chơi'
                  check (char_length(nickname) between 1 and 18),
    role          text        not null default 'user'
                  check (role in ('user', 'admin')),
    coins         bigint      not null default 2500 check (coins >= 0),
    freeze_qty    integer     not null default 0    check (freeze_qty >= 0),   -- lượt Đóng Băng
    laser_qty     integer     not null default 0    check (laser_qty >= 0),    -- lượt Laze
    electric_qty  integer     not null default 0    check (electric_qty >= 0), -- lượt Đạn Điện
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);

create index if not exists players_nickname_idx on public.players (lower(nickname));
create index if not exists players_email_idx    on public.players (lower(email));

-- 2) HÀM KIỂM TRA ADMIN TRONG SCHEMA PRIVATE (KHÔNG EXPOSE RA DATA API) --
-- SECURITY DEFINER để policy gọi được mà không bị lặp vô hạn RLS.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.players p
        where p.id = auth.uid()
          and p.role = 'admin'
    );
$$;

revoke all     on function private.is_admin() from public, anon;
grant  execute on function private.is_admin() to authenticated;

create or replace function private.promote_confirmed_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if lower(coalesce(new.email, '')) = 'vinhhk9@gmail.com'
       and new.email_confirmed_at is not null
       and old.email_confirmed_at is null then
        update public.players
        set role = 'admin', updated_at = now()
        where id = new.id;
    end if;
    return new;
end;
$$;

revoke all on function private.promote_confirmed_admin() from public, anon, authenticated;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
    after update of email_confirmed_at on auth.users
    for each row execute function private.promote_confirmed_admin();

-- 3) TỰ TẠO HỒ SƠ KHI CÓ TÀI KHOẢN MỚI ĐĂNG KÝ -------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.players (id, email, nickname, role)
    values (
        new.id,
        new.email,
        left(
            coalesce(
                nullif(trim(new.raw_user_meta_data ->> 'nickname'), ''),
                nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                'Người Chơi'
            ),
            18
        ),
        case
            when lower(coalesce(new.email, '')) = 'vinhhk9@gmail.com'
                 and new.email_confirmed_at is not null
            then 'admin'
            else 'user'
        end
    )
    on conflict (id) do nothing;
    return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- Tạo hồ sơ cho các tài khoản đã tồn tại trước khi chạy file này
insert into public.players (id, email, nickname, role)
select
    u.id,
    u.email,
    left(
        coalesce(
            nullif(trim(u.raw_user_meta_data ->> 'nickname'), ''),
            nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
            'Người Chơi'
        ),
        18
    ),
    case
        when lower(coalesce(u.email, '')) = 'vinhhk9@gmail.com'
             and u.email_confirmed_at is not null
        then 'admin'
        else 'user'
    end
from auth.users u
on conflict (id) do nothing;

-- 4) CHẶN NGƯỜI CHƠI TỰ SỬA XU / VẬT PHẨM / QUYỀN --------------------------
-- Request từ website chạy dưới role "authenticated" / "anon" -> bị kiểm tra.
-- Admin (role = 'admin'), Table Editor / SQL Editor của bạn (role postgres),
-- service_role và các hàm game SECURITY DEFINER sau này -> được phép.
create or replace function public.protect_player_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if current_user in ('authenticated', 'anon') then
        -- Không ai (kể cả admin) được đổi id / ngày tạo qua website
        if new.id is distinct from old.id
           or new.created_at is distinct from old.created_at then
            raise exception 'Không được thay đổi mã người chơi.'
                using errcode = '42501';
        end if;

        if not private.is_admin() then
            if new.email        is distinct from old.email
               or new.role         is distinct from old.role
               or new.coins        is distinct from old.coins
               or new.freeze_qty   is distinct from old.freeze_qty
               or new.laser_qty    is distinct from old.laser_qty
               or new.electric_qty is distinct from old.electric_qty then
                raise exception 'Bạn không có quyền sửa xu, vật phẩm hoặc quyền hạn.'
                    using errcode = '42501';
            end if;
        end if;
    end if;

    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists players_protect_columns on public.players;
create trigger players_protect_columns
    before update on public.players
    for each row execute function public.protect_player_columns();

-- 5) BẬT ROW LEVEL SECURITY (RLS) + QUYỀN TRUY CẬP ---------------------------
alter table public.players enable row level security;

-- Khách chưa đăng nhập: không được đụng vào bảng
-- Người đã đăng nhập: chỉ đọc / sửa / xoá theo policy bên dưới, KHÔNG được tự INSERT
revoke all on table public.players from anon, authenticated;
grant select, update, delete on table public.players to authenticated;

drop policy if exists "players_select_own_or_admin" on public.players;
create policy "players_select_own_or_admin"
    on public.players
    for select
    to authenticated
    using (id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "players_update_own_or_admin" on public.players;
create policy "players_update_own_or_admin"
    on public.players
    for update
    to authenticated
    using      (id = (select auth.uid()) or (select private.is_admin()))
    with check (id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "players_delete_admin_only" on public.players;
create policy "players_delete_admin_only"
    on public.players
    for delete
    to authenticated
    using ((select private.is_admin()));

-- 6) BẬT REALTIME (admin cộng xu -> máy người chơi nhảy số ngay) ------------
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (
            select 1 from pg_publication_tables
            where pubname = 'supabase_realtime'
              and schemaname = 'public'
              and tablename = 'players'
       ) then
        alter publication supabase_realtime add table public.players;
    end if;
end;
$$;
