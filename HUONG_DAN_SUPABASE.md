# Hướng dẫn Bước 1: Tạo Supabase + bảng `players` + bảo mật RLS

## 1. Tạo project Supabase
1. Vào https://supabase.com, bấm **Start your project** và đăng nhập bằng GitHub hoặc email.
2. Bấm **New project**:
   - **Name**: `cyber-royal-arcade`
   - **Database Password**: bấm **Generate**, rồi **lưu mật khẩu này lại** ở chỗ an toàn.
   - **Region**: chọn **Southeast Asia (Singapore)** để chơi ở Việt Nam ít bị trễ nhất.
   - **Plan**: Free.
3. Bấm **Create new project** rồi chờ khoảng 1–2 phút.

## 2. Tạo bảng và bật bảo mật
1. Ở menu bên trái, mở **SQL Editor**, rồi bấm **New query**.
2. Mở file `supabase/01_players_schema.sql`, copy **toàn bộ** nội dung, dán vào và bấm **Run**.
3. Khi thấy dòng `Success. No rows returned` là đã xong.
4. Mở **Table Editor** để kiểm tra: phải có bảng `players` với các cột
   `coins`, `freeze_qty`, `laser_qty`, `electric_qty`, `role`.

## 3. Tạo tài khoản của bạn và nâng lên admin
1. Mở **Authentication**, vào **Users**, bấm **Add user**, rồi chọn **Create new user**:
   - Nhập email và mật khẩu của bạn.
   - Tích **Auto Confirm User**, rồi bấm **Create user**.
2. Mở `supabase/02_make_admin.sql`, đổi `EMAIL_CUA_BAN@gmail.com` thành email vừa tạo.
   Dán vào SQL Editor rồi bấm **Run**. Kết quả phải trả về 1 dòng có `role = admin`.

## 4. Kiểm tra bảo mật
1. Tạo thêm **1 tài khoản test** theo cách ở mục 3.1 (dùng email khác, **không** nâng admin).
2. Dán toàn bộ `supabase/03_test_rls.sql` vào SQL Editor rồi bấm **Run**.
3. Cột `ket_qua_kiem_tra` phải ghi **ĐẠT** ở cả 7 mục:
   - Người chơi chỉ thấy hồ sơ của chính mình.
   - Không tự cộng được xu.
   - Không tự cộng được Laze / Đạn Điện / Đóng Băng.
   - Không tự nâng được quyền admin.
   - Không sửa được hồ sơ người khác.
   - Không tự tạo được hồ sơ giả.
   - Vẫn đổi được nickname của mình.

## 5. Cách bạn cộng xu và vật phẩm
- **Cách nhanh nhất**: mở **Table Editor**, vào bảng `players`, bấm đúp vào ô `coins` / `laser_qty` / … để sửa như Excel, rồi bấm **Save**.
- **Dùng lệnh SQL**: xem các mẫu lệnh ở cuối file `02_make_admin.sql` (cộng cho 1 người, tặng tất cả, xem bảng xếp hạng).
- Ở **Bước 3**, mình sẽ làm trang `admin.html` để bạn cộng trực tiếp ngay trên web game.

## 6. Lấy khóa kết nối cho Bước 2
Mở **Project Settings**, vào **API Keys** (hoặc **Data API**), rồi ghi lại:
- **Project URL**: dạng `https://xxxx.supabase.co`
- **Publishable key** / **anon public key**: được phép đưa vào code game.

> ⚠️ **Tuyệt đối không** đưa **secret key / service_role key** vào code game hay lên GitHub. Khóa đó bỏ qua mọi lớp bảo mật.

## Cơ chế bảo mật đang áp dụng
| Ai | Xem | Đổi nickname | Sửa xu / vật phẩm / quyền | Xoá |
|---|---|---|---|---|
| Khách chưa đăng nhập | ✗ | ✗ | ✗ | ✗ |
| Người chơi thường | Chỉ hồ sơ của mình | ✓ (của mình) | ✗ | ✗ |
| Admin (đăng nhập trên web) | Tất cả | ✓ | ✓ | ✓ |
| Bạn trong Supabase Dashboard | Tất cả | ✓ | ✓ | ✓ |

- Người chơi mới đăng ký sẽ tự động có hồ sơ với **2.500 xu** và 0 vật phẩm.
- Realtime đã được bật sẵn: khi bạn cộng xu, máy người chơi sẽ cập nhật ngay (phần này sẽ nối ở Bước 2).
