# Kiểm chứng phiên bản 2.2.1

## Kết quả thực nghiệm

Mỗi ô là số khớp trung bình mỗi kỳ, làm tròn đến ba chữ số thập phân. Mỗi giải dùng 100 kỳ cuối từ dữ liệu đã chuẩn hóa. Cột NN là một lần chạy mô hình ngẫu nhiên với seed cố định. Cột E là kỳ vọng khi chọn đều.

| Giải | Kỳ nguồn | Khoảng chấm năm 2026 | E | NN | Tần suất | Markov | Bayes | Gap | Thích ứng | Tổng hợp |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Power 6/55 | 1440 | 05/05–22/12 | 0.655 | 0.790 | 0.680 | 0.660 | 0.660 | 0.730 | 0.540 | 0.710 |
| Mega 6/45 | 1407 | 03/05–20/12 | 0.800 | 0.790 | 0.710 | 0.810 | 0.760 | 0.760 | 0.730 | 0.720 |
| Loto 5/35 | 1084 | 03/11–22/12 | 0.798 | 0.790 | 0.810 | 0.930 | 0.820 | 0.870 | 0.820 | 0.900 |
| Max 3D | 1174 | 04/05–21/12 | 0.040 | 0.010 | 0.030 | 0.030 | 0.030 | 0.020 | 0.020 | 0.060 |
| Max 3D Pro | 821 | 05/05–22/12 | 0.040 | 0.040 | 0.040 | 0.010 | 0.040 | 0.010 | 0.050 | 0.040 |
| Lô MB | 7659 | 21/09–29/12 | 0.239 | 0.280 | 0.300 | 0.190 | 0.230 | 0.250 | 0.260 | 0.300 |
| Đề MB | 7659 | 21/09–29/12 | 0.010 | 0.020 | 0.020 | 0.000 | 0.000 | 0.010 | 0.000 | 0.000 |

Markov khớp 93 số trong 100 kỳ Loto, cao hơn 79 của NN. Trên Power, cả sáu phương pháp còn lại đều thấp hơn NN. Với Max 3D, chỉ một số khớp thêm cũng làm trung bình tăng 0.010. Mẫu ngắn, một seed và nhiều phép so sánh khiến thứ hạng dễ thay đổi. Chưa có bằng chứng về lợi thế ổn định. Chỉ số này không đo mức trả thưởng, lợi nhuận hay xác suất trúng Jackpot.

## Tái lập

Chạy từ thư mục gốc trên Bash. Các file JSONL lấy từ cùng một commit của kho dữ liệu cộng đồng. Dữ liệu trực tuyến trên điện thoại có thể thay đổi.

```bash
set -e
dir=$(mktemp -d)
rev=dac8875c668991beac58cebaaf485be2f9c20952
for f in power655 power645 power535 3d 3d_pro; do
  curl -fsSL "https://raw.githubusercontent.com/vietvudanh/vietlott-data/$rev/data/$f.jsonl" -o "$dir/$f.jsonl"
done
npm run benchmark -- "$dir"
```

## Luồng xử lý

- **Nguồn và chuẩn hóa**. dataService ghép dữ liệu từ JSONL, Minh Chính và bộ nhớ cục bộ. parser loại dòng JSON hỏng, ngày sai lịch, số ngoài miền và số chính trùng. Mỗi giải có một kỳ mỗi ngày trừ Loto, dùng ngày và giờ quay để phân biệt và sắp thứ tự. Bản ghi Loto thiếu cả giờ và mã kỳ dùng bộ số để ghép và bị loại khỏi backtest. Dữ liệu Power giữ số phụ khi có. Max 3D giữ số 0 đầu và cần đủ 2 + 4 + 6 + 8 bộ trong backtest.
- **Tính điểm**. scoring tính tần suất, chuyển tiếp Markov, hậu nghiệm Dirichlet có suy giảm và điểm khoảng cách. predict dùng cùng quy trình cho số chính, số đặc biệt và miền 000–999. Thích ứng kết hợp bốn bảng điểm đã chuẩn hóa và một thành phần ngẫu nhiên. Mỗi lượt lấy mẫu theo trọng số không hoàn lại, sau đó xếp theo phiếu. NN lấy mẫu đều. Điểm hòa được phân xử bằng số giả ngẫu nhiên.
- **Kiểm chứng**. backtest cung cấp startBacktest trả về hàm chạy từng kỳ cho giao diện và backtest chạy đồng bộ cho CLI. Mặc định warmup 50, limit 100, seed 42, sims 100. Tại kỳ i, mỗi mô hình chỉ thấy các kỳ trước i. Mỗi mô hình có luồng số giả ngẫu nhiên riêng. Thống kê khởi tạo trống, không dùng cài đặt hay trọng số cá nhân. Sau khi sinh cả bảy dự đoán, learning chấm và cập nhật trọng số cho kỳ sau. Giải dạng số còn thử các tham số lân cận trên tối đa 150 kỳ trước để khớp số chính của kỳ vừa chấm. BacktestCard chạy từng bước và hủy bộ hẹn giờ khi rời màn hình.
- **Đo lường**. Power và Mega đếm giao hai tập số chính, E = 36/55 hoặc 36/45. Loto chấm riêng số đặc biệt, E = 25/35 + 1/12. Max 3D đếm bao nhiêu trong hai bộ dự đoán có mặt ở bất kỳ hạng nào, mỗi bộ tính một lần, E = 2 × số bộ phân biệt thực tế / 1000. Giao diện hiển thị chênh lệch trung bình so với NN trên cùng các kỳ.

## Giới hạn và kiểm thử

`npm test` chạy 51 kiểm tra logic và 51 ca hồi quy bằng Node. Các ca bao gồm biên ngày Việt Nam, kiểm tra đầu vào, tách số đặc biệt, lấy mẫu sáu mô hình trên bảy loại dự đoán và tính bất biến của kết quả ở kỳ đầu khi nối thêm dữ liệu tương lai.

Nguồn HTML có thể đổi cấu trúc. Chấp nhận dự đoán cùng ngày vì không có đủ giờ quay. Người dùng xác nhận kỳ cần chấm, kể cả khi nhập hồi cứu. Backtest xếp kỳ 13h trước kỳ 21h. Chưa kiểm thử tương tác trên thiết bị Android thật, nâng cấp dữ liệu v1 trên máy hay mất kết nối trong lúc ghi dữ liệu.

## Nâng cấp tại chỗ

Giữ applicationId com.vietlott.predictor và tăng versionCode từ 1 lên 2. Trước khi nạp trạng thái, migrateStorage sao chép từng khóa vp: sang vp:v2: và xác minh nội dung. Khóa v2 đã có được giữ lại. Chỉ ghi vp:v2:migrated khi hoàn tất. Nếu gián đoạn, khởi động lại để tiếp tục. Dữ liệu gốc vẫn còn trên máy. Giới hạn dung lượng SQLite của AsyncStorage được tăng lên 64 MiB. Bản sao nội bộ sẽ mất nếu gỡ ứng dụng hoặc xóa dữ liệu Android.

Thống kê cá nhân tiếp tục gồm kết quả v1, có thể chịu ảnh hưởng bởi cách chấm cũ. Bản ghi không hợp lệ được giữ trong bản sao gốc nhưng loại khỏi phân tích. Không dùng bản ký bằng khóa khác để cập nhật. Quy trình APK hiện tại kế thừa khóa debug mặc định của Expo từ v1, chỉ phù hợp sử dụng cá nhân.

## Học cá nhân 2.0.2

Màn hình dự đoán lưu các dòng sau khi hiển thị. Từ 2.2.1, lọc theo giải và ngày tạo lượt (batch tính bằng mili giây, UTC+7) rồi chọn batch cuối. Riêng Loto 5/35 lọc theo ngày và giờ của kỳ đích. Không tìm sang ngày khác khi thiếu lượt. Nếu thiếu dòng hoặc trùng mô hình, yêu cầu tạo lượt mới. Dự đoán cũ có saved và batch được coi là đã hiển thị. Các cặp do phiên bản cũ ghép được giữ nguyên vì không thể suy ra kỳ đích từ ngày tạo. Người dùng cần kiểm tra ngày và kỳ, kể cả khi nhập hồi cứu.

Khi mở ứng dụng hoặc đổi lịch sử, learnDisplayed tính lại điểm từng bộ từ số đã lưu và kết quả gắn với chính bộ đó. Khóa giải, batch và mô hình chống đếm lặp. Mỗi bộ có cùng trọng số trong tỉ lệ khớp của mô hình. Cộng 0,04 cho mỗi tỉ lệ của năm thành phần rồi chuẩn hóa thành trọng số mục tiêu. Với n lượt đã chấm, trọng số ban đầu còn đóng góp (1 − tốc độ học)^n, phần còn lại dùng mục tiêu toàn lịch sử. Biểu đồ giữ 200 điểm gần đây. Học cá nhân không chạy thử tham số, không đọc kết quả mô phỏng, điểm backtest hay thống kê tổng hợp cũ. Chức năng đặt lại loại các cặp cũ khỏi học nhưng giữ lịch sử.

AsyncStorage đọc mảng cũ và chuyển sang từng trang 100 dòng khi ghi. Mọi trang và kết quả kỳ được ghi cùng một lệnh multiSet. Tránh cài lùi về 2.0.1 sau khi ghi vì bản đó chỉ đọc mảng.

## Tổng hợp dự đoán 2.0.4

Mỗi giá trị nhận tối đa một phiếu từ mỗi bộ hiển thị. Chọn các giá trị có ít nhất hai phiếu, theo thứ tự giảm dần số phiếu. Chỉ khi còn chỗ mới lấy tiếp từ bảng đếm của 6 × N lượt mô phỏng trong lần tạo này, bỏ qua số đã có. Ở mỗi bước, nếu bằng phiếu thì ưu tiên giá trị nhỏ hơn. Sắp tăng dần sau khi chọn. Đồng thuận của bộ tổng hợp là trung bình tỉ lệ xuất hiện trong 6 bộ hiển thị của các số chính được chọn.

Loto áp dụng quy tắc riêng cho nhóm chính và số đặc biệt. Max 3D đếm nguyên bộ 000–999. Kết quả tổng hợp có thống kê riêng và không tham gia ngược vào trọng số của Thích ứng. Dữ liệu cũ thiếu batchSize vẫn chấm 6 bộ. Lượt mới thiếu bất cứ bộ nào bị từ chối chấm.

## Loto 5/35 từ 2.0.5

Thời điểm bắt đầu tạo lượt (batch) được chuyển sang UTC+7 để gắn ngày và giờ đích. Các mốc chuyển kỳ là 13:00 và 21:00, kể cả khi sang tháng hoặc năm mới. Khi tạo dự đoán, không dùng kết quả của chính kỳ đích hoặc các kỳ sau. Tra cứu và chấm theo ngày cùng giờ. Nếu thiếu dữ liệu, không dùng kết quả của giờ còn lại.

Minh Chính cung cấp giờ trực tiếp. Với JSONL vietlott-data không có giờ, mã kỳ lẻ tương ứng 13h, chẵn tương ứng 21h theo lịch sử đã kiểm tra. Nếu lịch quay hoặc quy tắc đánh số thay đổi, cần kiểm tra lại ánh xạ. Dự đoán cũ chưa chấm dùng thời điểm tạo lượt. Kết quả đã chấm thiếu giờ được giữ nguyên, không tự ghép lại. Hai kỳ có chung thống kê học Loto nhưng mỗi lượt được chấm theo kỳ riêng.

## XSMB 2.2.0

Hai nguồn CSV trên GitHub dùng cùng thứ tự 27 kết quả. Mỗi hàng được kiểm tra theo tiêu đề và độ dài tối đa. Khôi phục số 0 đầu theo độ dài 5, 4, 3 và 2 chữ số trước khi lấy đuôi. Bản đóng gói ưu tiên khiemdoan (MIT), 7.659 kỳ từ 01/10/2005 đến 29/12/2026. Đối chiếu daiduong-eth cho 7.635 kỳ trùng khớp. Không gộp 274 ngày chỉ có ở nguồn phụ vào bản đóng gói. Ngày khác biệt chưa phân xử (dùng nguồn chính)

2005-12-31, 2006-01-20, 2006-04-02, 2006-06-17, 2006-09-21, 2008-02-05, 2008-12-24, 2008-12-30, 2009-01-02, 2009-03-15, 2009-03-17, 2009-03-20, 2009-12-30, 2010-01-12, 2011-01-01, 2011-03-10, 2011-04-24, 2011-06-01, 2011-08-04, 2013-08-03, 2014-07-05, 2014-08-08, 2015-03-16, 2015-11-02

Ứng dụng lọc lịch sử từ 01/01/2005 đến hôm nay theo UTC+7, ghép theo ngày. Dùng chung một lần tải cho Lô và Đề. Tra cứu chỉ điền kỳ đúng ngày. Bộ nhớ lịch sử dự đoán cá nhân không bị cắt theo cửa sổ này. Tần suất và mô phỏng giữ đủ các lần lặp. Đánh giá dùng biến khớp 0 hoặc 1, lưu riêng số lần xuất hiện. Mốc ngẫu nhiên lý thuyết là số đuôi phân biệt chia cho 100 ở mỗi kỳ. Đề có đúng một đuôi. Không suy ra khả năng sinh lời từ kết quả này.

### Kiểm chứng đa khung XSMB

Mỗi khung tính theo số ngày lịch kết thúc ở kỳ cuối đã biết (7, 30, 90, 180, 365, 730, 1.825, 3.650 và toàn bộ). Từng mô hình Tần suất, Markov, Bayes và Gap chuẩn hóa điểm thành phân phối p. Với tối đa 90 kỳ kiểm chứng gần nhất, bộ tính lần lượt dự báo từ dữ liệu trước kỳ đó rồi mới nhận kết quả. Điểm cải thiện so với chọn đều theo sai số bình phương là 2 × trung bình p trên các đuôi thực tế − tổng p² − 0,01. Lô giữ cả lần lặp. Điểm này đánh giá phân phối, khác tỷ lệ khớp của một số duy nhất ở bảng trên.

Mỗi mô hình cộng điểm theo khung, trừ điểm tốt nhất, nhân 2, chặn dưới tại −6 rồi lấy hàm mũ và chia cho tổng để có trọng số. Các hằng số là lựa chọn thiết kế. Khi chưa có kỳ kiểm chứng, các khung có trọng số đều. AI dùng lại bốn phân phối đã phối hợp và một thành phần ngẫu nhiên. Tổng hợp vẫn ưu tiên số lặp trong sáu bộ hiển thị.

AI cá nhân tính tỷ lệ khớp theo 30, 90, 180 ngày tính đến ngày kết quả mới nhất và cả lịch sử. Mỗi tỷ lệ ngắn hạn được làm trơn bằng 30 quan sát tương đương có tỷ lệ khớp bằng tỷ lệ dài hạn. Lấy trung bình bốn tỷ lệ trước khi cập nhật trọng số. Bộ kiểm chứng dùng thống kê riêng trong RAM, không ghi vào dữ liệu cá nhân.

Khi cập nhật lịch sử tự động, ưu tiên dòng đã lưu trên máy rồi đến kho đóng gói. Chỉ ghi phần khác kho đóng gói để giảm kích thước mỗi dòng AsyncStorage. Dùng nhập kết quả để sửa giá trị cụ thể.
