-- =====================================================================
-- CYBER ROYAL ARCADE - ĐỒNG BỘ BÀN BẮN CÁ 4 NGƯỜI QUA POSTGRES + REALTIME
-- - Quản lý ghế ngồi (0..3), bầu chọn Chủ phòng (Host) dính (sticky) và
--   đồng hồ chuẩn máy chủ (server_ms) tránh lệch giờ giữa iPhone và PC.
-- - Lưu snapshot đàn cá trực tiếp trên bảng phòng để máy mới vào nhận
--   ngay toàn bộ trụ súng + đàn cá từ khung hình đầu tiên.
-- =====================================================================

create schema if not exists private;
-- ⚠️ KHÔNG ĐƯỢC revoke USAGE schema private khỏi authenticated:
--    RLS của bảng players gọi private.is_admin(), thiếu USAGE -> admin bị "permission denied for schema private".
--    Bảo mật dữ liệu phòng được giữ bằng REVOKE ALL trên từng BẢNG bên dưới.
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists private.banca_rooms (
    room_code       text primary key,
    host_client_id  text,
    ocean_snapshot  jsonb,
    snapshot_ms     bigint not null default 0,
    updated_at      timestamptz not null default now()
);

create table if not exists private.banca_room_seats (
    room_code       text not null references private.banca_rooms(room_code) on delete cascade,
    seat_index      smallint not null check (seat_index between 0 and 3),
    client_id       text not null unique,
    user_id         uuid not null references public.players(id) on delete cascade,
    turret_level    smallint not null default 5 check (turret_level between 1 and 5),
    turret_angle    real not null default -1.5707963,
    joined_at       timestamptz not null default clock_timestamp(),
    last_seen_at    timestamptz not null default clock_timestamp(),
    primary key (room_code, seat_index)
);

create index if not exists idx_banca_room_seats_last_seen
    on private.banca_room_seats (room_code, last_seen_at);

create index if not exists idx_banca_room_seats_user_id
    on private.banca_room_seats (user_id);

alter table private.banca_rooms enable row level security;
alter table private.banca_room_seats enable row level security;

revoke all on table private.banca_rooms from public, anon, authenticated;
revoke all on table private.banca_room_seats from public, anon, authenticated;

-- Hàm đồng bộ ghế phòng bắn cá 4 người, bầu chọn Host & lưu/đọc snapshot đàn cá
create or replace function public.sync_banca_room(
    p_room           text,
    p_client_id      text,
    p_turret_level   integer default 5,
    p_turret_angle   real default null,
    p_ocean_snapshot jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid          uuid := auth.uid();
    v_room         text;
    v_cid          text;
    v_now          timestamptz := clock_timestamp();
    v_now_ms       bigint := (extract(epoch from v_now) * 1000)::bigint;
    v_my_seat      smallint;
    v_def_angle    real;
    v_host_cid     text;
    v_snapshot     jsonb;
    v_snapshot_ms  bigint;
    v_members      jsonb;
begin
    if v_uid is null then
        raise exception 'Bạn cần đăng nhập để vào phòng bắn cá.'
            using errcode = '42501';
    end if;

    v_room := left(upper(regexp_replace(coalesce(trim(p_room), ''), '[^A-Za-z0-9_-]', '', 'g')), 14);
    if v_room = '' then
        v_room := 'PHONG-1';
    end if;

    v_cid := left(regexp_replace(coalesce(trim(p_client_id), ''), '[^A-Za-z0-9_-]', '', 'g'), 48);
    if v_cid = '' then
        raise exception 'Mã kết nối thiết bị không hợp lệ.'
            using errcode = '22023';
    end if;

    -- Khóa giao dịch theo mã phòng để phân ghế nguyên tử 100% khi nhiều máy vào cùng lúc
    perform pg_advisory_xact_lock(hashtext('banca_room:' || v_room));

    insert into private.banca_rooms (room_code, updated_at)
    values (v_room, v_now)
    on conflict (room_code) do nothing;

    -- Dọn ghế mất kết nối > 12 giây hoặc ghế cũ khi thiết bị đổi phòng / đổi tài khoản
    delete from private.banca_room_seats
    where (room_code = v_room and last_seen_at < v_now - interval '12 seconds')
       or (last_seen_at < v_now - interval '60 seconds')
       or (client_id = v_cid and (room_code <> v_room or user_id <> v_uid));

    update private.banca_room_seats
    set last_seen_at = v_now,
        turret_level = greatest(1, least(5, coalesce(p_turret_level, turret_level))),
        turret_angle = coalesce(p_turret_angle, turret_angle)
    where room_code = v_room
      and client_id = v_cid
      and user_id = v_uid
    returning seat_index into v_my_seat;

    if not found then
        select s.idx::smallint into v_my_seat
        from generate_series(0, 3) as s(idx)
        where not exists (
            select 1
            from private.banca_room_seats rs
            where rs.room_code = v_room
              and rs.seat_index = s.idx
        )
        order by s.idx asc
        limit 1;

        if v_my_seat is null then
            return jsonb_build_object(
                'room_full', true,
                'room', v_room,
                'server_ms', v_now_ms
            );
        end if;

        v_def_angle := case when v_my_seat >= 2 then 1.5707963 else -1.5707963 end;

        insert into private.banca_room_seats (
            room_code, seat_index, client_id, user_id,
            turret_level, turret_angle, joined_at, last_seen_at
        ) values (
            v_room,
            v_my_seat,
            v_cid,
            v_uid,
            greatest(1, least(5, coalesce(p_turret_level, 5))),
            coalesce(p_turret_angle, v_def_angle),
            v_now,
            v_now
        );
    end if;

    -- Bầu chọn Host dính (Sticky Host): giữ nguyên Host nếu còn trong phòng, tránh giật quyền
    select r.host_client_id into v_host_cid
    from private.banca_rooms r
    where r.room_code = v_room;

    if v_host_cid is null or not exists (
        select 1
        from private.banca_room_seats rs
        where rs.room_code = v_room
          and rs.client_id = v_host_cid
    ) then
        select rs.client_id into v_host_cid
        from private.banca_room_seats rs
        where rs.room_code = v_room
        order by rs.joined_at asc, rs.seat_index asc
        limit 1;

        update private.banca_rooms
        set host_client_id = v_host_cid,
            ocean_snapshot = case
                when snapshot_ms < v_now_ms - 15000 then null
                else ocean_snapshot
            end,
            updated_at = v_now
        where room_code = v_room;
    end if;

    -- Nếu thiết bị gọi là Host và gửi kèm snapshot đàn cá -> lưu ngay cho các máy trong phòng
    if v_cid = v_host_cid and p_ocean_snapshot is not null then
        update private.banca_rooms
        set ocean_snapshot = p_ocean_snapshot,
            snapshot_ms = v_now_ms,
            updated_at = v_now
        where room_code = v_room;
    end if;

    select r.ocean_snapshot, r.snapshot_ms
    into v_snapshot, v_snapshot_ms
    from private.banca_rooms r
    where r.room_code = v_room;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'cid', rs.client_id,
                'uid', rs.user_id,
                'nick', coalesce(p.nickname, 'Người Chơi'),
                'coins', coalesce(p.coins, 0),
                'seat', rs.seat_index,
                'lv', rs.turret_level,
                'a', round(rs.turret_angle::numeric, 3),
                'is_host', (rs.client_id = v_host_cid)
            )
            order by rs.seat_index asc
        ),
        '[]'::jsonb
    )
    into v_members
    from private.banca_room_seats rs
    join public.players p on p.id = rs.user_id
    where rs.room_code = v_room;

    return jsonb_build_object(
        'room_full', false,
        'room', v_room,
        'server_ms', v_now_ms,
        'my_seat', v_my_seat,
        'host_cid', v_host_cid,
        'is_host', (v_cid = v_host_cid),
        'snapshot', case when v_cid = v_host_cid then null else v_snapshot end,
        'snapshot_ms', coalesce(v_snapshot_ms, 0),
        'members', v_members
    );
end;
$$;

-- Hàm rời phòng ngay lập tức khi người chơi về Sảnh chờ hoặc đổi phòng
create or replace function public.leave_banca_room(
    p_client_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid       uuid := auth.uid();
    v_cid       text;
    v_old_room  text;
    v_next_host text;
begin
    if v_uid is null then
        return false;
    end if;

    v_cid := left(regexp_replace(coalesce(trim(p_client_id), ''), '[^A-Za-z0-9_-]', '', 'g'), 48);
    if v_cid = '' then
        return false;
    end if;

    delete from private.banca_room_seats
    where client_id = v_cid
      and user_id = v_uid
    returning room_code into v_old_room;

    if v_old_room is not null then
        perform pg_advisory_xact_lock(hashtext('banca_room:' || v_old_room));

        select rs.client_id into v_next_host
        from private.banca_room_seats rs
        where rs.room_code = v_old_room
        order by rs.joined_at asc, rs.seat_index asc
        limit 1;

        update private.banca_rooms
        set host_client_id = v_next_host,
            ocean_snapshot = case when v_next_host is null then null else ocean_snapshot end,
            updated_at = clock_timestamp()
        where room_code = v_old_room;
    end if;

    return v_old_room is not null;
end;
$$;

revoke all     on function public.sync_banca_room(text, text, integer, real, jsonb) from public, anon;
grant  execute on function public.sync_banca_room(text, text, integer, real, jsonb) to authenticated;

revoke all     on function public.leave_banca_room(text) from public, anon;
grant  execute on function public.leave_banca_room(text) to authenticated;
