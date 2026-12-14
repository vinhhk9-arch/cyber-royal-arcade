-- =====================================================================
-- CYBER ROYAL ARCADE - CẤP QUYỀN ADMIN CHO TÀI KHOẢN CỦA BẠN
-- 1. Tạo tài khoản của bạn trước (Authentication > Users > Add user).
-- 2. Đổi email bên dưới thành email của bạn rồi bấm Run.
-- =====================================================================

update public.players
set role = 'admin'
where lower(email) = lower('Vinhhk9@gmail.com')
returning id, email, nickname, role, coins;

-- Nếu kết quả trả về 0 dòng: email sai hoặc tài khoản chưa được tạo.


-- =====================================================================
-- MẪU LỆNH CỘNG XU / VẬT PHẨM (bỏ dấu "--" ở đầu dòng để dùng)
-- =====================================================================

-- Cộng cho 1 người theo email:
-- update public.players
-- set coins        = coins + 10000,
--     freeze_qty   = freeze_qty + 5,
--     laser_qty    = laser_qty + 5,
--     electric_qty = electric_qty + 5
-- where lower(email) = lower('nguoichoi@gmail.com')
-- returning email, nickname, coins, freeze_qty, laser_qty, electric_qty;

-- Tặng tất cả người chơi 3 lượt Laze:
-- update public.players set laser_qty = laser_qty + 3
-- returning email, nickname, laser_qty;

-- Xem toàn bộ người chơi, nhiều xu nhất lên đầu:
-- select email, nickname, role, coins, freeze_qty, laser_qty, electric_qty, updated_at
-- from public.players
-- order by coins desc;
