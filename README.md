# Vietlott Predictor 2.0

Ứng dụng Android tiếng Việt dùng React Native và Expo SDK 51 để phân tích Power 6/55, Mega 6/45, Loto 5/35, Max 3D và Max 3D Pro. Dữ liệu đã tải và lịch sử dự đoán được lưu cục bộ bằng AsyncStorage.

**Kết quả xổ số có tính ngẫu nhiên.** Số khớp trong lịch sử và mức đồng thuận khi mô phỏng đều không cho biết xác suất trúng thưởng.

## Dùng ứng dụng

1. Chọn **Cập nhật dữ liệu** ở Trang chủ khi có mạng. Dữ liệu lịch sử lấy từ [vietlott-data](https://github.com/vietvudanh/vietlott-data).
2. Vào **Thống kê**, chọn giải và **Chạy backtest** để so sánh sáu mô hình. Cần ít nhất 51 kỳ hợp lệ. Có thể dừng giữa chừng mà không làm thay đổi thống kê cá nhân.
3. Tạo dự đoán để lưu sáu bộ số. Đồng thuận là tỉ lệ phiếu trung bình của các số chính được chọn qua các lượt mô phỏng.
4. Nhập hoặc tra kết quả theo ngày. Ứng dụng chỉ chấm các dự đoán chưa có kết quả, tạo trước ngày quay theo giờ Việt Nam. Hãy nhập kỳ cần đối chiếu trước vì dự đoán chưa gắn mã kỳ đích. Với Loto, tra cứu theo ngày chấm theo kỳ chính được trả về và lưu kèm kỳ còn lại nếu có.
5. Trong **Cài đặt**, có thể đổi giao diện, số lượt mô phỏng, tham số hoặc đặt lại dữ liệu học.

Phiên bản 2 giữ lịch sử dự đoán và dùng khóa thống kê mới để tránh trộn cách chấm cũ và mới. Nên cập nhật lại dữ liệu sau khi nâng cấp.

## Phát triển

Dùng Node.js 20 trở lên và npm. Cần Android SDK để chạy trên thiết bị hoặc máy ảo.

```sh
npm ci
npm test
npm run android
```

Kiểm tra đóng gói bằng `npx expo export --platform android`. Để tạo APK, xem [hướng dẫn build](HUONG-DAN-BUILD-APK.md) và workflow Build Android APK.

Xem [kiến trúc, cách tái lập và bảng kết quả backtest](TECHNICAL.md).
