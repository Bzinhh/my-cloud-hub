# Đưa My Cloud Hub lên mạng và nối Google Drive

## 1. GitHub Pages (lấy địa chỉ web trước)
1. Tạo repository mới trên GitHub, ví dụ `my-cloud-hub`.
2. Tải toàn bộ file trong thư mục này lên (giữ nguyên thư mục `icons/`).
3. Settings > Pages > Source: "Deploy from a branch", chọn `main` / `(root)`.
4. Địa chỉ web có dạng `https://TEN.github.io/my-cloud-hub/`.

## 2. Google Cloud Console (console.cloud.google.com)
1. Tạo project mới.
2. APIs & Services > Library: bật **Google Drive API**.
3. Google Auth Platform > Branding: điền tên app và email.
4. Audience: chọn **External**. Thêm Gmail của bạn vào **Test users**.
5. Data Access: thêm scope `https://www.googleapis.com/auth/drive`.
6. Clients > Create client > **Web application**.
   - Authorized JavaScript origins: `https://TEN.github.io` (không có `/my-cloud-hub`, không có dấu `/` cuối).
   - Muốn chạy thử trên máy thì thêm `http://localhost:8000`.
7. Copy **Client ID** (không cần Client secret).

## 3. Điền config.js
    CLIENT_ID: "xxxx.apps.googleusercontent.com",
    ALLOWED_EMAIL: "ban@gmail.com",

Đẩy lại lên GitHub, mở web, bấm **Đăng nhập bằng Google**.
Google sẽ báo app chưa xác minh: kiểm tra đúng là app của bạn, rồi chọn Advanced / Continue.

## Điều cần biết
- Để trống `ROOT_FOLDER_ID`: app tự tạo thư mục "My Cloud Hub" trong Drive. Muốn dùng thư mục có sẵn thì dán ID ở cuối địa chỉ thư mục đó.
- Phiên đăng nhập khoảng 1 giờ, hết thì bấm đăng nhập lại.
- File bỏ vào Drive không qua web sẽ nằm giữa dòng chảy, ghi "Thêm từ Drive".
- "ALLOWED_EMAIL" chỉ chặn ở giao diện. Dữ liệu của bạn được Google bảo vệ: người khác đăng nhập cũng không thấy được Drive của bạn.
- Cài như app: điện thoại chọn "Thêm vào màn hình chính"; PC bấm biểu tượng cài đặt trên thanh địa chỉ.
