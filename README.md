# HUS Calendar · Đăng ký học phần HK2 (2026–2027)

Web đăng ký học phần theo phong cách **Google Calendar** dành cho SV K70 KHVL (ĐHKHTN - ĐHQGHN), đã lọc bỏ hoàn toàn lớp Tài năng (`TN`) và cập nhật chuẩn **Công văn 4999/ĐHKHTN-ĐT** về học phần Kỹ năng bổ trợ (`HUS1012`).

## Tính năng chính
- **Chặn trùng giờ tự động:** Khi chọn một lớp học phần, mọi lớp khác trùng Thứ & khung giờ tiết sẽ bị khóa nút (`Trùng giờ`).
- **Lịch tuần T2–CN theo giờ thực tế HUS:** Tiết 1 (`07:00`) → Tiết 12 (`18:30`), nghỉ trưa `12:30–13:00` (30 phút).
- **Lộ trình 22 tuần nối liền đến Thi KTHP:** `18/01/2027` → `20/06/2027` (2 tuần đầu HK2 → Nghỉ Tết 2 tuần → 13 tuần học → Tuần dự trữ → 4 tuần Thi KTHP).
- **Hỗ trợ `HUS1012` theo CV 4999:** Tự động tách lớp `BS` (`1 TC`, 5 tuần đầu) và 17 lớp `1A–17K` (`3 TC`, đổi tên kỹ năng theo 3 đợt 5 tuần).
- **Gắn lịch thi KTHP & Xuất `.ics`:** Nhập thẳng toàn bộ lịch học + lịch thi vào Google Calendar thật.
- Lưu tự động lựa chọn trên trình duyệt (`localStorage`).

## Chạy local
```bash
node server.js
```
Hoặc nhấn đúp `start.bat` trên Windows, sau đó mở `http://localhost:3456`.
