# Vietlott Predictor 2.2.1

Ứng dụng Android tiếng Việt dùng React Native và Expo SDK 51 để phân tích Power 6/55, Mega 6/45, Loto 5/35, Max 3D, Max 3D Pro, Lô và Đề miền Bắc. Dữ liệu đã tải và lịch sử dự đoán được lưu cục bộ bằng AsyncStorage.

**Kết quả xổ số có tính ngẫu nhiên.** Số khớp trong lịch sử và mức đồng thuận khi mô phỏng đều không cho biết xác suất trúng thưởng.

## Dùng ứng dụng

1. Chọn **Cập nhật dữ liệu** ở Trang chủ khi có mạng. Dữ liệu lịch sử lấy từ [vietlott-data](https://github.com/vietvudanh/vietlott-data).
2. Vào **Thống kê**, chọn giải và **Chạy backtest** để so sánh bảy phương pháp. Cần ít nhất 51 kỳ hợp lệ. Có thể dừng giữa chừng mà không làm thay đổi thống kê cá nhân.
3. Tạo dự đoán để lưu 7 bộ số. **Tổng hợp dự đoán** ưu tiên các số có mặt trong ít nhất 2 trên 6 bộ hiển thị, theo số bộ chứa chúng từ nhiều đến ít. Nếu còn thiếu, ứng dụng lấy thêm các số xuất hiện nhiều nhất trong mô phỏng và bỏ qua số đã chọn. Khi bằng nhau, ưu tiên số nhỏ hơn.
4. Tìm kiếm hoặc Điền chỉ điền biểu mẫu. Kiểm tra đúng kỳ rồi bấm **Lưu thủ công & so sánh**. Chỉ các bộ hiển thị của lượt cuối trong ngày đã chọn theo giờ Việt Nam (7 bộ mới hoặc 6 bộ cũ) của đúng giải được chấm. Khi thay kết quả đã chấm, ứng dụng hỏi xác nhận. AI tính lại trọng số từ toàn bộ các bộ đã hiển thị có kết quả tương ứng của giải đó. Dữ liệu mô phỏng và backtest không tham gia học cá nhân.
5. Trong **Cài đặt**, có thể đổi giao diện, số lượt mô phỏng, tham số hoặc đặt lại dữ liệu học.

Cài APK đè lên bản cũ và chọn **Cập nhật**. Không gỡ ứng dụng hoặc xóa dữ liệu. Lần đầu mở, ứng dụng sao chép dữ liệu v1 (gồm thống kê, trọng số, tham số học, lịch sử, cài đặt và kết quả) vào vùng v2 và giữ nguyên bản gốc. Các mục v2 đã có được ưu tiên. Nếu Android báo chữ ký khác, dừng cài đặt và giữ bản cũ. Backtest luôn chạy độc lập với thống kê đã chuyển.

## Xổ số miền Bắc

Trên Trang chủ chọn **Lô 2 số** hoặc **Đề 2 số**. Mỗi phương pháp đưa ra một số từ 00 đến 99. Mỗi loại có lịch sử dự đoán, thống kê và trọng số Thích ứng riêng. Chọn đúng ngày, bấm **Tự tìm kết quả trên mạng**, kiểm tra dữ liệu rồi lưu để chấm lượt cuối trong ngày đã chọn của đúng loại.

- **Lô** lấy hai số cuối của cả 27 kết quả. Có thể nhập 27 kết quả đầy đủ theo thứ tự ĐB, G1 đến G7 hoặc 27 cặp số cuối. Giữ các số lặp và phân cách bằng khoảng trắng hoặc dấu phẩy. Khi 07 xuất hiện ba lần, màn hình báo “Về 3 lần”, tỉ lệ khớp ghi nhận một lần dự đoán đúng.
- **Đề** lấy hai số cuối giải đặc biệt. Nhập 5 chữ số hoặc 2 số cuối, ví dụ 00107 hoặc 07.
- **Cập nhật dữ liệu** lấy lịch sử từ năm 2005 theo ngày Việt Nam. Nguồn cộng đồng [Khiem Doan](https://github.com/khiemdoan/vietnam-lottery-xsmb-analysis) và [daiduong-eth](https://github.com/daiduong-eth/vietnam-lottery-xsmb) có thể đăng chậm. Khi mất mạng, ứng dụng tra cứu theo ngày từ dữ liệu có sẵn. Xem [giấy phép dữ liệu đóng gói](XSMB-LICENSE.txt).

## Loto 5/35

Ứng dụng gắn cả 7 bộ vào cùng kỳ theo giờ Việt Nam. Trước 13h là kỳ 13h hôm nay, từ 13h đến trước 21h là kỳ 21h hôm nay, từ 21h là kỳ 13h ngày mai. Trong **Nhập kết quả**, chọn ngày và **Kỳ 13h** hoặc **Kỳ 21h** trước khi tìm hoặc điền. Đổi kỳ sẽ xóa các ô đang nhập. Chỉ lượt gần nhất của đúng ngày và giờ được chấm. Có thể chấm bù kỳ 13h dù đã tạo dự đoán 21h.

## Phát triển

Dùng Node.js 20 trở lên và npm. Cần Android SDK để chạy trên thiết bị hoặc máy ảo.

```sh
npm ci
npm test
npm run android
```

Kiểm tra đóng gói bằng `npx expo export --platform android`. Để tạo APK, xem [hướng dẫn build](HUONG-DAN-BUILD-APK.md) và workflow Build Android APK.

Xem [kiến trúc, cách tái lập và bảng kết quả backtest](TECHNICAL.md).

## XSMB 2.2.0

Ứng dụng có sẵn 7.659 kỳ từ 01/10/2005 đến 29/12/2026. Tại màn hình dự đoán, xem trọng số của 9 khung từ 7 ngày đến toàn bộ lịch sử cho Tần suất, Markov, Bayes và Gap. Mỗi mô hình tự điều chỉnh theo tối đa 90 kỳ kiểm chứng trước thời điểm dự đoán. AI cá nhân chỉ học từ các dự đoán đã hiển thị và đã ghép kết quả, theo 30, 90, 180 ngày và cả lịch sử. Xem [dữ liệu đối chiếu và giới hạn](TECHNICAL.md#xsmb-220).
