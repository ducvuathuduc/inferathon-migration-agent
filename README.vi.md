# REWA — Rewrite Anything

[English](README.md) · Tiếng Việt · [@vtech_studio](https://x.com/vtech_studio)

REWA giúp bạn kiểm một bản port trước khi đưa vào sử dụng. Nó chạy lại đầu vào đã ghi từ chương trình gốc, chỉ ra câu trả lời bị lệch và đưa cho coding agent lệnh để tái hiện lỗi.

## Dùng với coding agent

Chọn [một lệnh cho Codex hoặc Claude Code](README.md#setup-and-run). npx tự tải `rewa-mcp` từ npm. Không cần clone repo hay cài toàn cục. Cần Node.js 22 trở lên và CLI của agent. Sau khi đăng ký, mở phiên chat mới rồi yêu cầu: **“Dùng REWA liệt kê các cặp ngôn ngữ được hỗ trợ.”**

Engine hỗ trợ TypeScript → Go, Python → Go, JavaScript → TypeScript và Python → TypeScript ở cấp hàm. Bộ ví dụ có đầy đủ contract, receipt và graph dùng TypeScript → Go.

## Thử trên một bản port thật

Bản Go của hàm `date-fns/isValid` vượt qua năm test của nó. Tuy nhiên, với đầu vào `1e21`, TypeScript trả `false`, còn bản Go ban đầu trả `true`. Lệnh `check` cho biết ca nào sai. Lệnh `verify` kiểm lại bản code mà bạn định chấp nhận.

Relate lưu quan hệ giữa caller, hàm được gọi, bản port và lần replay trong [một file](examples/date-fns-isvalid/rewa.rl). Từ caller `format`, bạn có thể tìm ca cần chạy tiếp và thấy hành vi ném lỗi nào chưa được kiểm. Chỉ với một truy vấn Cypher, từ một ca lỗi duy nhất (năm 0001) graph chỉ ra cả 8 hàm date-fns gọi tới `isValid` cần được kiểm tra, đồng thời loại các cạnh đoán (seeded) và cạnh đã cũ (stale) nhờ thuộc tính trên từng cạnh. [Chạy ví dụ](README.md#setup-and-run) · [Xem dữ liệu](examples/date-fns-isvalid/README.md)

## Một lỗi ở nơi sử dụng package

Trong thử nghiệm `escape-html`, hàm đã khớp 135/135 ca nhưng package cài xong chỉ đạt 2/12 phép thử của ứng dụng CommonJS. Sửa một dòng export đưa kết quả lên 12/12. [Xem cách tái lập](examples/package-boundary/README.md).

REWA dùng [giấy phép MIT](LICENSE). Báo lỗi qua [GitHub Issues](https://github.com/ducvuathuduc/twinport/issues).
