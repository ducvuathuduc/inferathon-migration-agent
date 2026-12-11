# Kiểm toán bằng chứng Twinport và REWA

Cập nhật ngày 12/12/2026, theo giờ Việt Nam. Bản phát hành công khai kiểm tra tại commit `35798c5`. Twinport có một so sánh theo cặp trên 12 hàm. REWA có một demo ngoại tuyến tái hiện hai lỗi của bản port Go và chỉ ra nghĩa vụ còn thiếu ở caller. Phần kiểm toán dưới đây mô tả tag công khai. Các thí nghiệm Dev chạy sau đó trên máy local, gồm phép thử hai agent và đối chứng Relate, có kết quả riêng ở mục kế tiếp.

## Phần chạy thêm sau bản release — kết quả Dev để chủ dự án duyệt

| Câu hỏi đo | Kết quả thực chạy | Phạm vi |
|---|---|---|
| Bộ chấm mới quyết định ra sao trên các bản port cũ? | 24 candidate, 12 hàm từ 5 repo, 4 cặp ngôn ngữ, 6.216 lượt replay. Theo thứ tự đạt/trượt/thiếu bằng chứng: agent đơn cũ **4/5/3**; agent + Twinport cũ **6/4/2**. | Cùng candidate và trace với thí nghiệm cũ. Một bản toolkit đạt parity trước đây chuyển thành incomplete vì 54 input không có oracle. [Hai sweep và SHA](../../bench/rewa-replay-dev/README.md) |
| Bộ chấm đã cải tiến ở đâu? | Bỏ 56 mục oracle do fuzzer sinh thêm khi chỉ yêu cầu replay trace. Sửa đếm trùng 54 input thành 108 ở hai candidate của cùng một task. Rerun cả 24 cell: digest candidate và verdict trước/sau bản sửa giữ nguyên. | Cải thiện tính chính xác của báo cáo; không quy thêm điểm cho model. [Kết quả cuối](../../bench/rewa-replay-dev/results.json) |
| Graph giúp tác nhân thực thi đến đâu? | Một agent dùng Relate, một agent dùng JSON. Mỗi bên tự viết bản sửa Go, đạt 118/118 và 27/27 trên hai trace chồng lấn, chọn đúng ba quyết định, nhận cùng 2.759 byte evidence qua ba truy vấn. Cả hai giữ toàn hợp đồng ở incomplete. | Một fixture Dev đã công khai; người điều phối biết phân nhóm. Phép thử retrieval CLI riêng: cả hai đúng 12/12 tình huống; median 1.023 ms với Relate và 969 ms với flat. [Agent](../../bench/agent-retrieval-dev/README.md) · [Lookup](../../bench/relate-dev-pilot/README.md) |
| Sai lệch có chạm người dùng không? | Cùng code TypeScript gốc ở hai caller date-fns, thay riêng callee bằng Go: **552/556 → 556/556** sau sửa. Một ngày hợp lệ làm hai caller ném RangeError thay vì trả chuỗi. | 139 timestamp, hai cách truyền và hai caller, một timezone. Thí nghiệm dùng bridge Invalid Date riêng; đây là trạng thái mới của pilot, nghĩa vụ native Go trong release vẫn mở. [Protocol và kết quả](../../examples/date-fns-caller-pilot/README.md) |
| Một lỗi có hậu quả nghiệp vụ không? | Với bytes.js, port đúng khớp 8/8 lệnh chính sách giới hạn upload và 183/183 ca mức hàm. Thay KB từ 1.024 thành 1.000 làm sai 3/8 quyết định và 13/183 ca replay. | Lỗi được gieo; có cả cho phép sai và từ chối sai. [Bằng chứng](../../examples/consumer-pilot/README.md) |
| Test hàm đủ để dùng được package không? | escape-html đạt 135/135 mức hàm nhưng khi cài tarball chỉ đạt 2/12 phép thử consumer CommonJS. Sửa đúng export, cùng bytes của implementation, đạt 12/12. | Package thật có một export. Harness cài đặt/consumer độc lập với CLI REWA. [Bằng chứng](../../examples/package-boundary/README.md) |
| Có chạy mẫu bên ngoài không? | Một task Python → Go công khai của RepoTransBench. Candidate đạt 12/12 test chức năng chọn trước và 24/24 quan sát số; mutant đạt lần lượt 4/12 và 5/24. | Mẫu nhỏ được chọn có chủ đích. Hai file test Nox của archive nguyên trạng không biên dịch được; đây là điểm Dev đã điều chỉnh. [Pin và giới hạn](../../bench/public-benchmark-intake/README.md) · [Thực thi](../../bench/public-port-dev/README.md) |
| Một checklist đơn giản đã đủ chưa? | Trên sáu tình huống, checklist và REWA cùng phát hiện candidate sai hoặc thiếu coverage. REWA còn xác định receipt stale hay sửa digest; một hash do host giữ cũng bắt được hai thay đổi file. | Một trace và một lần chạy local. Tách thời gian cấp receipt khỏi thời gian verify. [Đối chứng tối giản](../../bench/minimal-verifier-control/README.md) |

**Đồ thị trên codebase lớn hơn.** Trích từ source date-fns (1.416 module, 4.620 quan hệ) và Zod (90 module, 269 quan hệ). Sau khi lưu và mở lại, Relate và adjacency map trả cùng danh sách module cho cả 920 lượt query ấm ghép cặp. Flat nhanh hơn trong các truy vấn giới hạn 1–3 bước. Đây là quy mô truy vấn source, chưa đo độ đúng khi rewrite các codebase đó. [Kết quả và thời gian](../../bench/relate-scale-dev/README.md)

**Kiểm tích hợp.** Bộ test local đạt 1.624/1.624 khi giới hạn ba worker. Lần chạy trước đó cùng lúc với workload replay nặng bị timeout và lỗi dọn thư mục tạm trong suite Python → TypeScript. Bản local ở commit sửa engine c5819a6 chạy lại đủ 8 bước và 12 kiểm tra nội dung từ clone sạch. Gói public trước đợt này vẫn ở tag rewa-relate-2026.

Các dòng dùng workload có giao nhau. Không cộng chúng thành số project độc lập, tỷ lệ pass toàn hệ thống, hay số giờ tiết kiệm. Pilot agent thật không đo được token/model trả về hay thời gian agent theo từng nhánh. Chi phí thử nghiệm local không thay thế phép đo tổng chi phí viết port. Chưa có A/B/C cấp dự án trên 100 repo độc lập, cũng chưa đạt điều kiện mở Final ghi trong R19.

## Twinport đã đo gì vào 09/12

Đọc 45 dòng của [run-records.jsonl](../evidence/bench/run-records.jsonl). Có 24 lượt Test đủ cặp, mỗi nhánh chạy một lần trên cùng 12 task và cùng prompt/snapshot digest trong từng cặp. Bản chạy dùng toolkit `40cca41`, Codex CLI 0.172.0, yêu cầu `gpt-6.2-sol` với effort high, giới hạn 1.200 giây/lượt, không áp trần token. Cả 24 phản hồi không ghi model do provider báo về. Điểm dưới đây dùng `twinport-scorer/2`, chạy lại trên candidate đã lưu, không gọi lại model. Ba cặp hàm mỗi cặp ngôn ngữ, sáu hàm đến từ CPython và ba từ date-fns. Trace Test đã công bố sau lần thử và không còn kín cho lần đánh giá tiếp theo. [Task set](../../bench/task-set.json) · [Manifest trace](../../bench/held-out-manifest.json) · [Lệnh chấm lại](../../scripts/bench-rescore.ts)

| Test ngày 09/12 UTC | Codex | Codex + Twinport |
|---|---:|---:|
| Hàm đạt parity theo scorer | 4/12 | 7/12 |
| Hàm build được | 12/12 | 12/12 |
| Test suite nguồn đã port | 0/0 | 0/0 |
| Observation cuối còn lệch / đã replay | 1.191/3.108 | 610/3.108 |
| Input token, gồm cached | 18.509.274 | 43.653.309 |
| Cached input token | 17.806.976 | 42.609.024 |
| Output token | 130.117 | 170.176 |
| USD quy đổi của mọi lượt | 4,4864636 | 8,0512324 |
| USD quy đổi trên mỗi hàm đạt | 1,1216 | 1,1502 |
| Tổng giây agent theo bảng đã công bố | 5.844 | 7.862 |

Bốn cặp cùng đạt, năm cặp cùng trượt, ba cặp chỉ Twinport đạt, không cặp nào chỉ Codex đạt. Chênh lệch là 25 điểm phần trăm, với McNemar exact hai phía `p = 0,25` trên ba cặp bất đồng. Số observation lệch giảm 48,8%. Tất cả 24 agent exit 0, gồm tám candidate baseline và năm candidate toolkit trượt scorer. Exit code chỉ là tín hiệu wrapper dùng để tính `escapedDivergences`. Ba lượt toolkit hoàn tất MCP gate, chỉ `rgb_to_hls` nằm trong ba ca chỉ toolkit đạt. Hai ca còn lại dùng kết quả chấm cuối sau lỗi transport/plan, nên chưa xác định được phần cải thiện do gate hoặc tool nào gây ra. Scorer v1 từng ghi 3/11 baseline và 4/12 toolkit, vì cách gọi target khác và một baseline thiếu điểm. [Bảng công bố](../evidence/bench/benchmark-table.md) · [Scorer](../../src/bench/scorer.ts) · [Review lịch sử](requirements-review.md)

Trong mỗi nhánh có 3.162 entry trace và 3.108 case ghi được để replay. 54 entry thuộc `roundToNearestMinutes` không có observation. Khi đối chiếu 610 observation toolkit với hồ sơ chẩn đoán lưu trên máy, có 295 cặp (task, đối số có kiểu). Gồm 448 lượt thiếu observation từ target, 118 lượt chỉ khác tag số, 26 lượt lỗi chưa ánh xạ, 12 lượt khác loại lỗi và sáu lượt một bên throw, bên kia trả về. Cùng đối số xuất hiện nhiều lần qua các môi trường. Số lỗi độc lập và số lỗi mà caller công khai có thể gặp vẫn chưa xác định. Các hồ sơ chẩn đoán lưu riêng có thể khác điểm v2, nhất là một số ca baseline, nên giữ chính sách và scorer cố định khi chấm cả hai nhánh. [Mã kiểm toán](audit-iteration1.py) · [Bảng chẩn đoán](requirements-review.md)

Cộng ledger cho mức tăng **79,5% USD quy đổi**. Công thức dùng bảng giá theo triệu token, gồm input thường, input đã cache và output. Lượt chạy dùng gói Team, nên con số biểu thị giá quy đổi. Tổng thời gian **tăng 34,5%** khi cộng chênh timestamp giây của từng lượt, kể cả lượt trượt và lượt chạy chồng nhau. Trường `durationMs` cho 5.843,586 và 7.863,118 giây. Chênh lệch giữa hai cách đo đến từ độ phân giải của timestamp. Cả hai đều chưa đo thời gian đến bản sửa đạt chuẩn hoặc chi phí tiền mặt. [Bảng giá đóng băng](../../bench/prices.json) · [Cách cộng thời gian](../../src/bench/table.ts)

**Live port StepFun, một bộ thử riêng.** Đếm theo Unit trong các `*.parity.json` của lần port có điểm. Có 13/14 Unit đạt parity, gồm TS→Go 4/4, Python→Go 3/3, JS→TS 3/3 và Python→TS 3/4. `isLeapYear` trượt tám divergence rồi đạt ở lần hai. Python→TS `ordinal` có bốn divergence ngoài miền biểu diễn, rồi lỗi build, rồi dừng ở lần ba. Tổng giá quy đổi ghi trong 16 ledger của các lần port có điểm là **$0,098583**, gồm tám ledger chạy SIE đánh dấu `units[].incomplete=true` vì thiếu giá SIE. Tám ledger “no SIE” ghi `false`, khác câu tổng kết “all … incomplete” trong README lịch sử. Tổng trên bỏ phần dừng hoặc hỏng trước khi chấm và phần SIE chưa có giá. 14 Unit này không có nhánh đối chứng và khác task set trên. [Chỉ mục và artifact mỗi Unit](../evidence/pairs/README.md)

Chạy lại phép đếm công khai sau khi clone. Lệnh thứ hai cần kho riêng từng dùng để chấm. Để chấm lại chính các candidate, cần thêm snapshot candidate tương ứng từng run.

```powershell
python docs/rewe-research/audit-iteration1.py
python docs/rewe-research/audit-iteration1.py --private "$env:LOCALAPPDATA/twinport-bench/private/test-split"
```

## REWA tái hiện được gì vào 11/12

Bộ [film-run](../evidence/rewa/film-run/demo-20261211-132317-433b/manifest.json) ghi tại `c3b4723`, với nguồn date-fns `a9739fb3e5384a810e90d7376446f6d84ecc5029`, contract `date-fns.isValid.ts-go` v1, policy `ts-go` v2, UTC/en-US. Đối chiếu tám SHA-256 của các file stdout với manifest và đọc năm báo cáo `check.json`:

| Candidate | Trace range | Trace năm 0001 | Caller `format` | Kết quả toàn hợp đồng |
|---|---:|---:|---|---|
| Legacy | 108/118 đạt | 24/27 đạt | Thiếu oracle | Failed, exit 1 |
| Corrected | 118/118 đạt | 26/27 đạt | Thiếu oracle | Failed, exit 1 |
| Fixed year 1, sửa tay | 118/118 đạt | 27/27 đạt | Thiếu oracle | Incomplete, exit 3 |

Range cho thấy `1e21` trả false ở TypeScript và true ở Go legacy, dù năm Go test tự tạo từng pass. Với thời điểm `0001-01-01T00:00:00Z`, TypeScript trả true và Go corrected trả false. Lệnh replay in ra tái tạo cùng input và kết quả. Hai trace chứa lần lượt 4 fixture + 114 ca sinh, và 5 fixture + 22 ca sinh. Tổng 145 dòng replay chứa 79 tổ hợp chính xác khác nhau theo `(zone, locale, args)`, sau khi trừ 17 tổ hợp xuất hiện trong cả hai trace. Bản sửa tay đạt trong phạm vi hai nghĩa vụ `isValid`, exit 0. Verifier đánh giá receipt đó trên toàn contract trả exit 3 vì còn `FORMAT-THROW-001`. Sau khi thêm một byte vào bản sao candidate, verify trả exit 4 vì digest đổi. Đây là ca thực nghiệm với artifact đã biết. Caller chỉ có đường dẫn từ code nguồn và nghĩa vụ chưa có oracle để chạy caller target và đối chiếu lớp và thông điệp lỗi. [Contract](../../examples/date-fns-isvalid/rewa.contract.json) · [Legacy test run](../evidence/run-mxendsfx-d594f5/results.json) · [Kết quả sửa tay đủ phạm vi hàm](../evidence/rewa/film-run/demo-20261211-132317-433b/fixed-scoped/check.json) · [Verify sau chỉnh một byte](../evidence/rewa/film-run/demo-20261211-132317-433b/step-08.out.txt)

**Thời gian và các kiểm tra âm.** Trong log clone sạch `394d050`, máy Windows x64 dùng Node 22.23.5, Go 1.27.4, npm và Go cache đã ấm. Clone từ repo cục bộ 2,091 s, `npm ci` 6,770 s. Demo đầu tiên gồm build và clone date-fns qua GitHub, mất 57,691 s. Năm demo tiếp theo 43,849–45,579 s, median 44,808 s. Median qua năm run của `graph next`, lệnh check corrected in witness đầu tiên, replay witness và verify receipt cũ lần lượt 423 ms, 9.696 ms, 3.532 ms và 458 ms. Bộ film-run riêng mất 41,715 s từ đầu đến cuối, tổng các process là 41,590 s. Cả sáu lượt trong log timing và run của phim ghi đủ 12 kiểm tra nội dung. Tiền model bằng 0 cho đường demo. Chưa có số timing đa môi trường hoặc đã dọn hết cache. [Log clone](../evidence/rewa/clean-clone-394d050.log) · [Số liệu timing](../evidence/rewa/clean-clone-394d050.json) · [Script demo](../../scripts/rewa-demo.mjs)

Bộ regression lưu trước sửa có 15 fail và 7 pass trong 22 test. Bộ sau sửa có 25/25 pass trong hai file, trong đó có từ chối port trả string, không chấp nhận receipt tự khai pass, loại trừ đúng từng case và từ chối policy chưa hỗ trợ. Badge 1.621 test là số toàn suite ghi ở commit README `394d050` cho lần chạy tại `2e65e4d`. Máy kiểm toán còn giữ báo cáo Vitest trong `dist-scripts/vitest.json`, ghi 1.621 pass, 0 fail, 0 pending, với mtime 15:30:09 UTC ngày 11/12. File nằm ngoài Git, nên dùng `npm.cmd test` để tạo kết quả mới. Log regression là bằng chứng riêng cho từng lỗi. Số test toàn suite là số kiểm tra phần mềm, không thể dùng làm số task migration. [Red](../evidence/rewa/regressions/red-553a975.txt) · [Green](../evidence/rewa/regressions/green-fix.txt) · [Kiểm tra verify](../../tests/rewa/verify.integration.test.ts) · [Commit ghi badge](https://github.com/ducvuathuduc/twinport/commit/394d050b4f395209b9361b1a9ef01da2834510f5)

```powershell
git clone --branch rewa-relate-2026 --single-branch https://github.com/ducvuathuduc/twinport.git rewa-audit
cd rewa-audit
npm.cmd ci
npm.cmd run rewa:demo
npm.cmd test -- tests/rewa
```

Audit đã chạy ba bước clone, cài và demo từ GitHub vào thư mục tạm ngày 12/12 ICT. HEAD đúng `35798c5`, dùng Node 22.23.5 và Go 1.27.4. Clone mất 13,309 s, `npm ci` 14,921 s và demo 117,171 s. Tất cả bước setup và demo exit 0. Run `demo-20261211-174341-8014` đạt đủ 12 content checks. Đây là một phép tái lập bản public trên máy kiểm toán, có timing riêng với loạt clone cục bộ.

Cần Node 22+, Go 1.23+ trong PATH và Git, cùng mạng lúc cài dependencies và clone date-fns lần đầu. Tám bước demo đầy đủ phải in exit `0 1 1 1 0 3 3 4` và lưu manifest với 12 content checks. Những exit khác 0 ở đây là kết quả kiểm tra đã định trước.

## Relate và flat file đã đo cùng nội dung nào

| Phép đọc | Cỡ UTF-8 | Cách kiểm tra |
|---|---:|---|
| Lookup nghiên cứu ở `impact.rl`, biết trước caller và witness | 612 B mỗi backend | Chạy `node docs/rewe-research/relate-smoke.cjs compare docs/rewe-research/impact.rl`. Projection có callsite và trace digest. SHA-256 hai bên là `7789504890b020811645e8b79d77cc0bd3a02f4214dfb2e6c2f0a554f4d54478`. |
| Release `graph next --caller format`, dữ liệu `items` ở JSON chuẩn hóa | 1.794 B mỗi backend | Chạy `node scripts/rewa-flat-vs-relate.mjs`. Script kiểm thêm `passed`, `callerGap`. SHA-256 của `items` là `e2fd6e5e6d8ec2c027cb5cbad2b26b7acfc00762a6db702802531cd06a657cca`. |
| Release, toàn bộ JSON stdout | 4.798 B Relate, 4.796 B flat | Cùng phép đo. Tên backend dài hơn hai byte. `budget.used` tương ứng là 3.650 và 3.648 B. |
| Release, stdout dành cho người đọc, backend Relate | 2.480 B | Kích thước `step-01.out.txt` trong film-run và giá trị trong log timing. |
| Kích thước lưu trên đĩa tại release | 86.016 B `rewa.rl`, 28.052 B `rewa.flat.json` | Hai file dưới `examples/date-fns-isvalid/`. Store nghiên cứu `impact.rl` là 40.960 B. |

Con số 407 B ở báo cáo cũ thuộc projection chưa tìm thấy lệnh tái tạo. Cả hai script so sánh đều chạy lại thành công trong audit, với CLI đã build và binding Relate bản 1.6.0 có sẵn. Chúng xác nhận cùng dữ liệu phục vụ một truy vấn. Khả năng tiết kiệm context, chọn đúng replay, giảm thời gian hoặc tăng số tác vụ đạt ở agent vẫn cần phép thử mù có nhánh flat dùng cùng dữ liệu và ngân sách. [Giải thích phép nghiên cứu](requirements-review.md) · [Mã so sánh release](../../scripts/rewa-flat-vs-relate.mjs) · [Store release](../../examples/date-fns-isvalid/rewa.rl) · [Flat control](../../examples/date-fns-isvalid/rewa.flat.json)

## Phát hành và tiêu chí chính thức

GitHub trả canonical repo **ducvuathuduc/twinport**, trạng thái **PUBLIC**, topics `relate` và `relate-neo4j-hackathon`. Remote branch `feat/rewa-release` và tag `rewa-relate-2026` cùng trỏ đến `35798c5b290ea9071bbd99882875097bfbc6adcf`. Nhánh mặc định `master` trỏ tới `485a2ea`, vì vậy dùng tag hoặc nhánh release để vào đúng README. Release được công bố 17:20:25 UTC ngày 11/12, tức 00:20:25 ICT ngày 12/12. Metadata công khai liệt kê phim judge 65 giây, phụ đề VTT và teaser 15,2 giây. [File verify phim 90 giây](../evidence/rewa/film/verify.json) thuộc bản dựng trước đó. [Draft Devpost](../submission/relate.md) và tài sản GitHub chưa xác thực một entry Devpost đã được gửi. Tìm kiếm công khai trong audit chưa xác nhận được URL entry. Tài liệu kiểm toán này được tạo trong worktree sau tag. [GitHub release](https://github.com/ducvuathuduc/twinport/releases/tag/rewa-relate-2026) · [Nhánh public](https://github.com/ducvuathuduc/twinport/tree/feat/rewa-release) · [Gallery của cuộc thi](https://relate.devpost.com/project-gallery)

Theo rules, hạn công khai là 18:00 PST ngày 11/12, tức 09:00 ICT ngày 12/12. Rules yêu cầu project bắt đầu trong kỳ thi, cho phép tái sử dụng code đã khai báo, và yêu cầu repo public có topic `relate` qua thời gian đánh giá và công bố. Thời điểm GitHub release chỉ xác nhận công bố artifact. Draft ghi REWA tái sử dụng Twinport và chỉ ra commit nghiên cứu REWA `19fad60` ngày 10/12. Git xác nhận commit và ngày ghi nhận. Tình trạng Devpost, nội dung khai báo đã nộp và tính đủ điều kiện cần căn cứ từ entry và lịch sử làm việc thực tế. [Official Rules §§1, 3–5](https://relate.devpost.com/rules)

| Tiêu chí chính thức | Điểm tối đa | Bằng chứng và phần cần kiểm chứng thêm |
|---|---:|---|
| Relate và connected context | 30 | Graph mở read-only từ process mới và truy ra callsite, evidence, replay và gap. Một lookup đã định trước chưa đo hiệu quả chọn hành động trên corpus đa caller. |
| Functionality và completeness | 25 | Demo kiểm workflow, scope và receipt. Còn thiếu oracle thực thi caller target, chưa chấm đủ contract cấp project. |
| Usefulness | 20 | Hai counterexample và một receipt stale minh họa rủi ro người review gặp. Chưa có dữ liệu thời gian sửa, workload hoặc pilot ở repo khác. |
| Documentation và reproducibility | 15 | Có branch/tag, lệnh, store, log, phim và checksum. Đã thử clone công khai ở tag trên một máy. Chưa kiểm tra cùng pin ở nhiều hệ điều hành hoặc runtime. |
| Creativity | 10 | Graph điều hướng người dùng từ API sang replay, cùng cơ chế scope và receipt kiểm lại. Độ mới và điểm do giám khảo đánh giá. |

Bảng đặt bằng chứng cạnh rubric, không dự đoán điểm. [Official Rules §5](https://relate.devpost.com/rules) · [Overview và yêu cầu demo](https://relate.devpost.com/)

## Khoảng cách tới kết quả cấp project

MigrationBench so các cách nâng Java trên cùng tập 300 repository với Claude 4.5 Sonnet cho các nhánh agent. Bảng 2 ghi 15,33% đạt nâng tối đa với Strands baseline (33,68 lời gọi model/repo) và 53,33% với PE + RAG (59,22 lời gọi/repo). Nhánh hybrid cũng đạt 53,33% với 52,55 lời gọi/repo. RepoTransBench công bố 1.897 mẫu và ba cấu hình dịch, error feedback và RepoTransAgent, với tỷ lệ đạt tóm tắt 0%, 12,4%, 32,8% theo thứ tự. Các bảng cho ví dụ về cách đo phần tăng so với baseline cùng benchmark và chi phí kèm theo. Các tỷ lệ tổng hợp của tác giả chưa cho biết task nào đổi kết quả giữa các nhánh. [MigrationBench, bảng 2 và §7](https://arxiv.org/html/2505.09569) · [RepoTransBench, bảng benchmark](https://github.com/DeepSoftwareAnalytics/RepoTransBench)

SWE Refactor Bench chấm 20 ca migration nguyên repository qua audit xác nhận thay stack, behavioral suite cố định và verifier độc lập tìm phản ví dụ. Trong 520 lượt, 28 vượt đủ ba cổng theo báo cáo tác giả. Đó là loại bài đo có thể kiểm tra việc chuyển stack thực sự và hành vi ở nhiều module. Locksmith Loop kiểm tra trên ba chương trình COBOL/Java bằng thực thi dùng chung input và log thao tác, phù hợp để tham khảo cách quan sát trạng thái và I/O. Hai nghiên cứu dùng đơn vị, hệ thống và điều kiện chấm khác bộ 12 hàm Twinport. Chưa có điểm REWA trên cùng bộ chuẩn để xếp hạng. [SWE Refactor Bench, §3.2](https://arxiv.org/html/2608.23564) · [Locksmith Loop, §§III–IV](https://arxiv.org/html/2607.28271v1)

Để trả lời câu hỏi REWA giúp đến đâu, phép thử cần giữ nguyên model, thời gian, tiền và corpus giữa các nhánh Codex, Codex + replay contract với flat evidence, và nhánh tương ứng dùng Relate. Đóng băng public API, yêu cầu thay stack, reference cho caller và side effects, cùng điều kiện chấm độc lập trước khi mở candidate. Một phép thử scale nhỏ có thể đo liệu graph chọn đúng replay qua nhiều caller, rồi giữ một tập repo riêng để đo project đạt đủ nghĩa vụ, lỗi nghiêm trọng còn lọt và thời gian/chi phí đến khi đạt. Đó là dữ liệu đang thiếu để đánh giá hiệu quả và khả năng khái quát của REWA. [Thiết kế thí nghiệm](README.md) · [Giới hạn adapter và project contract](requirements-review.md)
