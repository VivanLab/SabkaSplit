# SabkaSplit

> **Future work starts here:** read **[ROADMAP.md](ROADMAP.md)** for what
> remains (priority order, owner blockers, decisions) and
> **[AGENTS.md](AGENTS.md)** for the working rules before changing anything.

**Split bills, not friendships.** (Renamed from Travel Khata on 2026-12-25, user final.)

Free public expense-splitting + daily cashbook web app (Splitser-like, India-first). Splits + Cashbook, one free app. Anyone can
signup. No ads, no Premium paywall, no payment gateway — UPI settlement via
QR + `upi://` deep link, money moves bank-to-bank outside the app.

**Status: ss-v1.12.81 LIVE, deployed 2027-01-01 — date wheel + Full app lock + Admin neat + status-bar fix (includes ss-v1.12.80 import Complete).** Competitor-style bottom-sheet Month/Day/Year wheel picker (Start/End report, Cashbook/Split/receipt entry dates; leap/month clamp, Remove resets bound, Okay applies, outside/X cancel, Start<=End auto-adjust). Settings me alag **Full app lock** aur **Safe Chat lock** rows, independent 4-digit PINs (hashed server, migration `0026_full_app_lock.sql`), app open/background-return par poori screen PIN pad, 5 wrong = 15-min lockout per lock, forgot via password/recovery/Google recent reauth, push tap PIN ke baad destination, chat PIN alag phir bhi. Phone notification previews lock screen par dikh sakte hain unless phone settings me hide hon. Admin: 4 stats ek row (Total/New today/New 7d/Active 30d), duplicate Refresh/text hata, account chips (login/verified/lock/joined/last active/lists/cashbooks/entries), kabhi password/UPI/mobile/balance nahi. iOS status bar: hamesha black-translucent + viewport-fit=cover, strip Cashbook exact blue/light navy/dark black, white icons; iOS cached style ke liye ek baar full close/reopen ya remove-readd lag sakta hai. Tests 360/360. D1 backup (5,484,185 bytes, 8526 cash entries) ke baad migrations 0025+0026 live, sirf travel-khata deploy (18 assets), config ss-v1.12.81 google/web_push/turnstile true, chess/dehaze 200 untouched. Approval-budget fix: backup grouped calls, `scripts/migrate.py` ek call me saari migrations.

**Previous ss-v1.12.80 LOCAL, NOT deployed/not pushed — import Complete (finalize) button. Live abhi ss-v1.12.79 hai.** User screenshot 2027-01-01: Import Cashbook Data me 3293 imported ke baad Open cashbook / Undo import aur Recent cashbook imports me har row par Undo dikha; user: “Undo ke paas compete [Complete] ka button do jise click krnw par do warning ke sath sab entry check krne ke baad undo etc sab gayab all done. No deploy”. Ab Import Split Data + Import Cashbook Data dono me success card aur har recent-import row par Undo ke paas **Complete** button hai. Click par server pehle exact check deta hai (`GET /api/import/csv/:id/complete-check`: file, list/cashbook, imported/present/edited/missing count); **Warning 1 of 2** poochta hai entries check ki ya nahi (edited count exact dikhta hai, edited entries user ke check karne par Complete ho sakti hain), **Warning 2 of 2** kehta hai Complete ke baad Undo button + recent-import row hamesha ke liye gayab aur import undo nahi hoga, entries/balances waise hi rahenge. Missing/deleted imported entry ho to Complete block hota hai exact count ke saath (restore/check ya Undo ka rasta); incomplete (resume-pending) aur already-undone import bhi Complete nahi hota. Permission Undo jaisi hi: sirf importer ya list/cashbook owner, member hona zaroori. Server `POST /api/import/csv/:id/complete` dobara check karke migration `0025_import_complete.sql` ke `completed_at`/`completed_by_id` set karta hai (local only, deploy par backup ke baad migration pehle lagegi), history row banti hai, double-click/repeat idempotent hai. Complete ke baad recent list se row gayab, success card **All done** dikhata hai (Undo/Complete dono gayab), Undo API 409 deta hai, entries/balances bilkul unchanged, aur batch row + row hashes rehne se wahi file dobara import dedupe hi hogi. Export me completed_at/completed_by_id aata hai; backup script pehle se poori `import_batches` table cover karta hai. User ne usi batch me kaha “Extra useless text hatao”: dono Import pages ke lambe intro/CSV-format/PDF explanation paragraphs hat gaye — title, Download sample, payment-mode/default controls, choose/upload/preview wahi hain, limits/scanned-PDF sirf ek tiny line me hai. Usi batch me Cashbook Report competitor jaisa: header/date/summary/column/date-row/amount/button font aur chhota-patla system 400/500, report day row 34px→44px aur main/day entry row 42px→48px breathing ke saath (bahut bada nahi), gaps neat, amounts ek line kabhi cut/wrap nahi. Tests: naya `test/import-complete.test.js` (UI buttons/warnings/All done, split + cashbook edited-allowed, missing-block exact count, permission 403, recent gayab, undo 409, reimport dedupe, balance unchanged). **Deploy nahi kiya, push nahi kiya — user ke kehne par hi hoga; deploy order: D1 backup -> migration 0025 -> Worker/assets.**

**Previous ss-v1.12.79 LIVE, deployed 2027-01-01 — date-like note + segment repair + balance discontinuity note.** Verified `/api/config` ss-v1.12.79, google_login/web_push/turnstile true, email_reset/email_verification false; assets/segment markers 200; chess/dehaze 200 untouched; tests 347/347; no migration, only `travel-khata` Worker/assets deployed (7 assets uploaded), secrets/bindings/cron preserved, no dummy/private data. User 2027-01-01 naya 2025-2027 Cashbook Detailed PDF laya: summary totals exact, lekin entry/daily mismatch 3/731 din, Daily Balance 728/731, Total Balance 615/731. Actual app-loaded PDF.js 3.11.174 extraction + Safari-sim se phone screenshot exact reproduce hua. Root cause PDF inconsistency nahi thi: entry notes me likhi date-jaisi lines day header ban gayi thi, isliye ek din ki 2 entries galat dinon ke segments me chali gayi aur balance offset 116 din shifted dikha. Fix (`public/pdf-import.js`): bina amounts wala day header ab sirf exact date line hai jiske baad day totals (4 amounts) ya "N Entries" aaye (page-break footer/column header skip); date-jaisi note line header nahi banti. General segment repair bhi hai: source din ka poora excess (entry count + IN + OUT) kisi deficit din ki kami me exact fit ho to wahi subset transfer hota hai, saare din exact hon tabhi repair rehta hai warna poora rollback — aadha guess kabhi nahi. Agar PDF ka Total Balance column khud beech me offset badal de lekin entries, day totals aur summary totals sab exact hon to warning flood ke bajaye ek hi note aata hai ("changes offset … import is allowed") aur server closing-balance check bhi sirf usi case me import nahi rokta (`balance_offset_discontinuity`, totals server par dobara verify hote hain); totals exact na hon to purani sakht warnings/block waisa hi hai. Private validation actual PDF.js + Safari-sim (real data repo/tests me nahi): 2025-2027 PDF 3293 entries/731 din, 2022 PDF 1415/365, 2023-2024 PDF 3816/731, Dec-2026 PDF 130/32 — chaaron zero warnings, totals exact. Synthetic tests: date-jaisi notes, do-source segment repair, discontinuity ek note + preview can_save. Tests 347/347. Koi migration nahi. **Phone par 2025-2027 PDF preview 3293 entries/731 din zero warning dikhna chahiye, tabhi fixed mana jayega.**

**Previous ss-v1.12.78 LIVE, deployed 2027-01-01 — phone PDF.js leap-day parser fix.** Verified `/api/config` ss-v1.12.78, google_login/web_push/turnstile true, email_reset/email_verification false; assets/leap markers 200; chess/dehaze 200 untouched; tests 346/346; no migration, only `travel-khata` Worker/assets deployed (7 assets uploaded), secrets/bindings/cron preserved, no dummy/private data. User iPhone screenshot 2027-01-01, 2023-2024 Cashbook PDF preview: Daily IN/OUT mismatch 48/672, Daily Balance 624/672, Total Balance (Cash only) 307/672, Total OUT/Cash OUT ₹1,080 kam parse, entries 3813/3816, invalid date 2023-02-29 (3 rows), save block. Local Node parse exact tha (3816/731), isliye actual app-loaded PDF.js `pdfjs-dist@3.11.174` library se same `getDocument/getPage/getViewport/getTextContent` items/transforms/order Node me reproduce kiya: extraction exact 3816/731. Root cause phone engine ka hai: “29 Feb” ke liye resolver candidate 2023-02-29 banata tha; Node/V8 `Date.parse` use 01 Mar roll-over kar deta hai, Safari/WebKit NaN deta hai — diff/penalty/sort comparator NaN hokar resolver poison ho jata tha. Safari-simulated `Date.parse` (invalid -> NaN) ke saath purana code phone screenshot exact reproduce karta hai: 672 din, Daily mismatch 48, Daily Balance 624/672, Total Balance 307/672, examples 2024-01-01..03. Fix (`public/pdf-import.js`): invalid calendar date candidate banta hi nahi (29 Feb sirf leap year me), `Date.parse` bilkul hata — dinon ka farq civil-days maths se, har engine me ek jaisa; explicit invalid date resolver ke last-valid ko poison nahi karti. Date strategies ab sequential / ascending / descending / first / last, range-anchored pehla header (ascending 01 Jan, descending 31 Dec khud pehchana jata hai), page-break repeat din wahi saal; column header/cluster/fixed, tolerance 1/2/4/6/8 aur item-order y/x-sort + content-order variants. Referee scoring me invalid date sabse bhari penalty (-1,000,000/date) aur PDF entry-count mismatch penalty hai — exact valid parse maujood ho to invalid candidate kabhi nahi jeetega; exact ke liye invalid zero + entry count + summary/daily/balance sab exact chahiye. Descending statement me Total Balance cumulative chronological date order me hota hai. Split Statement parser par bhi wahi resolver/strategies/invalid penalty. Validation actual PDF.js 3.11.174 extraction + Safari-sim dono se: 2022 PDF 1415 entries/365 din, 2023-2024 PDF 3816/731, Dec-2026 PDF 130/32 — teeno zero warnings, zero invalid, totals exact (real data repo/tests me nahi). Synthetic tests: resolver leap-day ascending/descending/range-anchor, descending multi-year leap statement shifted columns ke saath 731 din exact. Tests 346/346. Koi migration nahi. **Phone par wahi 2023-2024 PDF preview 3816 entries/731 din zero warning dikhna chahiye, tabhi fixed mana jayega.**

**Previous ss-v1.12.77 LIVE, deployed 2027-01-01 — self-adjusting PDF importer.** Verified `/api/config` ss-v1.12.77, google_login/web_push/turnstile true, email_reset/email_verification false; assets/parser markers 200; chess/dehaze 200 untouched; tests 344/344; no migration, only `travel-khata` Worker/assets deployed (7 assets uploaded), secrets/bindings/cron preserved, no dummy/private data. User 2027-01-01 naya do-saal (2023-2024) Cashbook Detailed PDF laya, preview matched 6/366, entry/daily mismatch 292/366; user: “Abhi new pdf me bhi isse h aise to har pdf ko yaha bhejna hoga fir hoga, aisa kuchh karo ki app apne aap adjust kar le”. Root cause: date header me year nahi hota (“01 Jan”) aur parser har date ko range ke pehle saal me daal raha tha, isliye dusre saal ki entries pehle saal se merge ho gayi (731 din ke bajaye 366). Ab importer self-adjusting hai (`public/pdf-import.js`): sequential date-year resolver document order se saal samajhta hai (Dec -> Jan par saal badhta hai, page-break repeat din wahi saal rakhta hai, explicit year bhi chalega, month-first header bhi, lekin date-jaisa note “sep 26 bill clear” day header nahi banta); column boundaries fixed x ke bajaye header row se derive hote hain, amount right-edge cluster aur purani fixed fractions bhi strategies hain; line-grouping tolerance (2/4/6), column source aur date mode (sequential/first/descending) ke combinations try hote hain aur referee PDF khud hai — summary Cash/Online totals, day totals, entry counts, running Total Balance formula/opening. Exact reconciliation milte hi ruk jata hai, warna best-scoring parse grouped warnings ke saath aata hai aur save true mismatch par hi block hota hai, galat chupchaap kabhi nahi. Amount bina ₹ symbol ke plain decimal bhi padha jata hai, ONLINE label ki teeno jagah wahi, time “05:25 PM”/24-hour bhi. Split Statement bhi wahi: header-derived column bounds, sequential dates, tolerance strategies, Grand Total/day-total referee. Generic PDF table tolerance strategies + header boundaries, CSV fuzzy mapping scoring pehle se hai. Private validation (real data repo/tests me nahi): 2022 PDF 1415 entries/365 din, 2023-2024 PDF 3816 entries/731 din, Dec-2026 PDF 130 entries/32 din — teeno zero warnings, Cash/Online/summary/running exact. Synthetic test: do-saal 731 din, +35px shifted columns, plain amounts, date-jaisa note. Tests 344/344, local smoke `/api/config` ss-v1.12.77 + pdf-import.js 200. Koi migration nahi.

**Previous ss-v1.12.76 LIVE, deployed 2027-01-01 — reference-same statement PDF for Cashbook + Split, thinner typography.** Verified `/api/config` ss-v1.12.76, google_login/web_push/turnstile true, email_reset/email_verification false; assets/font/PDF/typography markers 200 (noto-pdf.ttf font/ttf); chess/dehaze 200 untouched; tests 343/343; no migration, only `travel-khata` Worker/assets deployed (11 assets uploaded, first attempt connector timeout before Worker PUT, retry succeeded), secrets/bindings/cron preserved, no dummy/private data. User: “Pdf reference jaisa banao same”, “Same columns n row n info”, “Dono me”, “Text abhi bhi bada h font compititor ka achcha h”. Cashbook Download report ab reference detailed-statement format me hai: A4 portrait, dark-blue header (book name + SabkaSplit Cashbook, apna ₹ mark, koi copied logo/trademark nahi), centred Cashbook Statement + date range, summary Total IN (+) − Total OUT (−) = Net Balance (Cash/Online breakdown, Cr/Dr, total balance range se ek din pehle aur last date par), exact columns Date | Total IN | Total OUT | Daily Balance | Total Balance, har date ka group row (empty day bhi, N Entries), entry time + note + exact ONLINE label, amount sirf IN/OUT column me, Daily Balance absolute + colour, Total Balance running cash-in-hand signed (negative minus ke saath, reference ke absolute display se zyada clear), Grand Total, Report Generated, Page X of Y, footer, filename `Cashbook-Detailed-DD.MM.YYYY-DD.MM.YYYY.pdf`. Split PDF bhi same statement pattern: Split Statement, Total Expense / Settled / Outstanding summary (member balances ke saath), columns Date | Description | Paid by | Split among | Amount, date groups + Day total, entry time/description/Category/Type/paid by/participants exact shares, Grand Total, Settlements section, filename `Split-Detailed-DD.MM.YYYY-DD.MM.YYYY.pdf`. Embedded subset Noto font (`public/fonts/noto-pdf.ttf`, `scripts/make-pdf-font.py` se banta hai, lazy-load) se ₹ + Hindi notes text ke roop me extract hote hain; font na mile to Helvetica/Rs. fallback. Amounts Indian grouping, 2 decimals, shrink hote hain kabhi cut/wrap nahi. Apna export dobara import hota hai: Cashbook statement parser + naya Split statement parser (`parseSabkaSplitStatement`), synthetic sample dono zero warnings, totals exact, Hindi note sahi order me. Samples: `scripts/make-statement-samples.mjs` → `~/workspace/your_files/sabkasplit-pdf-preview/` (synthetic only). App typography reference jaisi patli/chhoti: system font 400/500, Cashbook header/date-range/summary/rows/day-sheet/entry aur Split summary amounts chhote, summary equation amounts ek line auto-fit (`min(13px,3.45vw)`, nowrap — ₹29,50,088.40 jaisa amount number ke beech wrap nahi hoga), compact rows, bottom buttons light, inputs 16px hi. Koi migration nahi. Note: `public/fonts/noto-pdf.ttf` binary asset Cloudflare deploy me gaya hai lekin GitHub connector snapshot se push nahi ho sakta; `scripts/make-pdf-font.py` se regenerate hota hai. Deploy script CT map me csv/txt/ttf/woff2 jode gaye.

**Previous ss-v1.12.75 LIVE, deployed 2027-01-01 — 2022 Cashbook PDF parser fix.** Verified `/api/config` ss-v1.12.75, google_login/web_push/turnstile true, email_reset/email_verification false; assets/ONLINE-label/page-segment markers 200; chess/dehaze 200 untouched; tests 339/339; no migration, only `travel-khata` Worker/assets deployed, secrets/bindings/cron preserved, no dummy/private data. User screenshot 2027-01-01: full-year 2022 statement preview me entry-count mismatch 2/366 days (15–16 Aug), daily IN/OUT mismatch 3/366 (15, 16, 15 Aug duplicate), Daily Balance 363/365, Total Balance (Cash only) 97/365, aur Cash IN PDF se zyada parse hua, isliye save block tha. Actual private 2022 PDF se root cause mila: statement me 366 date segments / 365 unique dates hain — 15 Aug header 16 Aug ke baad page-break par dobara aata hai aur uske neeche 16 Aug ki 2 entries hain; kuch entries me exact `ONLINE` label amount wali line par nahi, time ke baad akeli line par ya amount ke baad akeli line par aata hai, isliye woh cash gin rahi thi; Total Balance asal me Cash only hai aur negative cash balance bina minus ke absolute value me dikhta hai. Fix (`public/pdf-import.js`): same-date segments merge hote hain (unique days par hi count/daily/balance warnings, duplicate date examples nahi); repeated page segment exact sequence/overlap se dedupe hota hai sirf jab day header (entry count + IN/OUT totals) referee excess dikhaye, aur referee excess ke barabar exact duplicate copies (time/note/amount/mode/type) subset-match se hat ti hain — legit identical entries preserve hoti hain; out-of-order segment ki entries padosi din ke exact referee deficit se match hon to usi din transfer hoti hain. `ONLINE` label amount line / akeli line pehle / akeli line baad — teeno jagah mode set karta hai, note me likha chhota 'online' mode nahi banta. Total Balance formula (Cash only / Cash + Online / Online only) har formula ke independently inferred opening (residual mode, median tie-break) se score hota hai: matched unique days sabse zyada wala jeet ta hai, summary opening sirf tie-break hai, isliye online entries saal ke beech (day 98) se shuru hon to Cash only pehle 97 din match karke lock nahi hota; negative Total Balance ke absolute display ke liye residual ke dono sign options score hote hain aur closing signed rehta hai. Private validation (real data repo/tests me nahi, synthetic fixtures only): actual 2022 PDF **saari entries/days, Cash/Online IN/OUT summary se exact, Cash only har din matched, zero warnings**; Dec-2026 PDF dobara **saari entries/days, Cash only, zero warnings, totals exact**. Synthetic tests: Aug 15 page-break segment + online day 98 + Cash+Online formula + opening offset + ONLINE alone-line, aur duplicate segment dedupe + legit identical preserve + absolute negative balance. Koi migration nahi thi.

**Previous live ss-v1.12.74 LIVE, deployed 2027-01-01 — import auto-column/balance adaptation + sample preview-only.** Verified `/api/config` ss-v1.12.74, google_login/web_push/turnstile true, email_reset/email_verification false; assets/auto-column/sample-preview markers 200; chess/dehaze 200 untouched; tests 337/337. Deploy order followed: D1 backup first (620,919 bytes, 29 tables), migration `0024_import_opening_balance.sql` applied live + verified (opening_before_paise/opening_after_paise), then only the `travel-khata` Worker/assets deployed, secrets/bindings/cron preserved, no dummy/private data. Deploy script note: worker modules now travel as one combined gzip blob (~113KB) because per-module gz-b64 crossed the connector argv limit; external raw/CDN fetch from the connector returns 403. User screenshots 2027-01-01: 2022 Cashbook PDF preview me Cash IN ₹46,68,607, Cash OUT ₹26,35,966.40, Online OUT ₹3,14,122, balance before ₹0, after ₹17,18,518.60, cash in hand ₹20,32,640.60, lekin Online balance after +₹3,14,122 dikha aur har date par “running cash balance does not match PDF Total Balance” warning flood hua; user: “Apne aap columns change karne chaiye” aur “Sample entries save ke time hatni chahiye dono me”. Root cause: statement parser Total Balance ko hamesha cash-only maan kar summary opening se running cash milata tha; purane statement me opening offset/formula alag ho sakta hai, isliye har din mismatch. Ab parser har din cash/online/total net se Total Balance formula auto-detect karta hai (Cash only / Cash + Online / Online only), opening offset daily column se infer karta hai (₹43,318 jaisa offset ek clear opening-check line me resolve hota hai), Daily Balance signed/absolute dono samajhta hai, aur entry-count/daily-total/running warnings grouped max kuch lines me aati hain. Generic Split + Cashbook CSV/PDF columns fuzzy header + content profile se auto-map hote hain (Txn Dt, Narration, Withdrawal/Deposit Amt, Paid By Name, Split Among, headerless reordered files); mapping/member/default sections confident case me collapsed, sirf ambiguous/unresolved/missing par khulte hain. Generic Balance/Closing Balance column se opening/closing/formula infer hota hai. Preview ek saaf Opening balance check dikhata hai: file opening, Total Balance formula, file closing, matched days/rows; total/cash/online before→after signed hain (online OUT-only case me −₹3,14,122). Existing non-empty book me opening kabhi change nahi, sirf entries + ek warning; existing empty book me ek choice — Set opening to file opening (current opening ₹0 ho to default) ya Import entries only; new book me file opening checkbox default on. Migration `0024_import_opening_balance.sql` applied live 2027-01-01: empty-book opening change batch me before/after save hota hai, undo purana opening restore karta hai, baad me opening manually badla ho to undo block. Sample entries dono Split + Cashbook me “Preview only — not saved separately” labelled hain; Confirm/Save dabate hi sample + issues + mapping screen se hat jate hain, saving progress dikhta hai, sirf file ki asal entries ek baar save hoti hain, success par Open/Undo. Synthetic 2022-like opening-offset + online OUT + Cash+Online Total Balance test, fuzzy/headerless/ambiguous mapping tests, signed online + empty-book opening/undo test. Supplied Dec-2026 private PDF privately revalidate: 130/130 entries, Cash only, 32/32 days matched, zero warnings, totals exact; real data repo/tests me nahi. Tests 337/337, local smoke config/assets ss-v1.12.74.

**Previous live ss-v1.12.73 LIVE, deployed 2027-01-01 — PDF import file-detection fix for Cashbook + Split.** Verified `/api/config` ss-v1.12.73, google_login/web_push/turnstile true, email_reset/email_verification false; assets/PDF-magic/progress markers 200; chess/dehaze 200 untouched; tests 332/332; no migration, only `travel-khata` Worker/assets deployed, secrets/bindings/cron preserved, no dummy/private data. Import Split Data and Import Cashbook Data both use the same `%PDF` magic routing, page progress and 1,000-page limit. User screenshot 2027-01-01: Import Cashbook Data me full-year Cashbook-Detailed PDF select karne par “That does not look like a CSV text file.” aaya. Root-cause class fix ki gayi hai: pehle browser sirf file naam ke `.pdf` extension se route karta tha aur server bhi extension maangta tha, jabki iOS Files naam/MIME badal/blank kar sakta hai; PDF text layer se note me NUL/control glyph aaye to server poori generated file reject kar deta tha. Ab browser file ke pehle bytes padhta hai — `%PDF` magic naam/MIME se upar hai (PDF renamed `.csv`, uppercase `.PDF`, bina extension, blank/octet-stream MIME sab PDF parser me), CSV bina extension bhi text head se pehchana jata hai, server extension nahi maangta aur raw PDF text ko specific PDF error deta hai. PDF items/generated CSV/server CSV teeno NUL/control glyph saaf karte hain, ek kharab character par import nahi rukta. Split + Cashbook dono same detection/progress use karte hain; file input iOS ke octet-stream/plain type bhi accept karta hai. Bade PDF ke liye page limit 300 → **1,000 pages** (20 MB file limit wahi), page-by-page parse, har 10 pages par “Reading PDF page X of Y…” progress + UI yield, page cleanup/PDF destroy; Cashbook row limit 10,000 aur chunked/resumable save wahi hai. Synthetic full-year test: 365 days, 8,395 entries, 300 se zyada pages, daily/summary/cash-online/running reconciliation zero warnings aur server preview ready 8,395. Supplied Dec-2026 private PDF dobara privately validate: 130/130 entries, zero warnings, totals exact; real data repo/tests me nahi. Koi migration nahi thi.

**Previous live ss-v1.12.72 LIVE, deployed 2027-01-01 — Cashbook entry delete fix.** Verified `/api/config` ss-v1.12.72, google_login/web_push/turnstile true, email_reset/email_verification false; assets/delete markers 200; chess/dehaze 200 untouched; tests 329/329; no migration, only `travel-khata` Worker/assets deployed, secrets/bindings/cron preserved, no dummy data. Root cause: optimistic delete/edit queue item frontend me undefined `uid()` se banta tha (wo helper sirf server par hai), isliye confirm ke baad ReferenceError par delete chupchaap ruk jata tha aur entry/totals waise hi rehte the; existing-entry Save/edit bhi isi se ruk sakta tha. Fix: dono jagah `newClientUuid()`, delete double-tap guard, queue item toast/sheet-close se pehle, error par visible “Entry could not delete: …” aur sheet khuli rehti hai, permanent server reject par optimistic row rollback + wahi visible error. Server DELETE ab idempotent hai: pehle se deleted entry par repeat DELETE success (`deduped:true`), taaki retry par client entry wapas na dikhaye; non-member 403, imported/photo entry delete + photo cleanup same route. Day-page exact regression (30 Dec, ₹11,111 OUT + ₹789 IN, delete IN, totals/refresh, repeat delete) test me hai. Koi migration nahi.

**Previous live ss-v1.12.71 LIVE, deployed 2027-01-01 — Import Split Data + Import Cashbook Data (PDF/CSV).** Verified `/api/config` ss-v1.12.71, google_login/web_push/turnstile true, email_reset/email_verification false; assets/samples/import markers 200; chess/dehaze 200 untouched; tests 328/328. Deploy order: D1 backup first (619,977 bytes, 29 tables), migration `0023_cashbook_csv_import.sql` applied live + verified (kind/status, import_batch_id/import_row_hash, indexes), then only the `travel-khata` Worker/assets deployed, secrets/bindings/cron preserved, no dummy data, private PDF never committed/pushed. Settings me do alag rows: **Import Split Data** (Upload a CSV or PDF file into a split list) aur **Import Cashbook Data** (Upload a CSV or PDF file into a cashbook), dono ke apne page/sample/recent imports/undo. Cashbook: existing book (opening balance kabhi silently change nahi) ya new book (name/opening/friends, book sirf confirm par banta hai); CSV generic mapping (Date/Time/Type IN-OUT-Credit-Debit/Note/Category/Amount/alag Cash In-Out columns/signed amount/Payment mode Cash-Online-UPI-Bank/Currency/Balance ignored), editable column mapping, mode-missing default Cash/Online choice, preview ready/duplicate/skipped + date range + Total IN/OUT/NET + cash/online totals + balance/cash-in-hand/online before-after + sample/issues, confirm-only save, undo (edited/deleted imported entry block), recent cashbook imports alag. Limits cashbook CSV **5 MB / 10,000 rows / 64 columns** (purana 8,514-entry book ek file me), server save 200-row chunks me resumable/idempotent (`import_batches.kind/status`, migration `0023_cashbook_csv_import.sql` applied live 2027-01-01 after backup), same file/book dobara import dedupe, identical legit repeats count-based duplicate check se preserve, formula/XSS safe, INR only, creator importer recorded, member-only existing book, no fake members. PDF dono taraf phone par hi padha jata hai (PDF.js lazy CDN `pdfjs-dist@3.11.174`, PDF server upload nahi hota; parser `public/pdf-import.js`): Khatabook-style detailed cashbook statement exact (date groups, time+note, IN/OUT column, exact `ONLINE` label = online warna cash, summary/daily/running-cash reconciliation — PDF Total Balance sirf cash hai, online alag; new book me PDF starting balance opening banane ka explicit preview choice, existing book me mismatch warning), generic text-PDF table positions/columns se (bank Debit/Credit/Balance, split Date/Description/Amount/Paid by/Participants/balance columns) CSV preview/mapping me convert hota hai. Split PDF/CSV me payer/participants missing hon to preview me user default payer + split members + split type (Equal/Shares/Percent) choose karta hai, kuch invent nahi hota; PDF grand-total/summary mismatch par save block. Scanned/photo PDF reliably nahi padha ja sakta (OCR money table par galat amount risk), isliye clear error + original PDF/CSV ka rasta, silent wrong import kabhi nahi; koi recurring cost nahi. Sample files: `SabkaSplit-CSV-Import-Sample.csv` (split) + `SabkaSplit-Cashbook-CSV-Import-Sample.csv`. Export me cashbook import_batches bhi, backup script pehle se `import_batches`+`cash_entries` cover karta hai. Synthetic fixtures only tests me (real PDF data repo me nahi).

**Previous live ss-v1.12.70, deployed 2027-01-01 — Cashbook report separate day page + instant optimistic entry save.** Verified `/api/config` ss-v1.12.70, google_login/web_push/turnstile true, email_reset/email_verification false; assets/markers 200; chess/dehaze 200 untouched; tests 319/319. No migration. Report date-row tap now opens a separate “Report of [date]” page (no inline expand/drop): back arrow, Cash in hand running as of that date (labelled “as of [date]” for past dates) + Day Balance summary strip whose chevron opens the reference IN−OUT=NET Cash/Online/Running Balance sheet for that date, N Entries + full date + Total OUT/Total IN header, same compact entry rows (custom note, no duplicate Cash in/out, OUT pink/IN green, tap = Edit), 200/page Load more, offline pending create/edit/delete merged, clean empty-day state, and bottom “Add entry to [date]” opening the entry page preset to that date (existing OUT/IN switch chooses type; after save the updated day page shows). Back (button + browser/app back via history state) returns to the report with the same range/preset/scroll; route persistence restores day page + report range on refresh. Report top range sheet, main today-only and search unchanged. Entry speed root cause: Save waited for POST, then reloaded cashbook detail twice plus the books list (4 HTTP requests, ~23 D1 queries) before showing the entry. Now Save/Edit/Delete are optimistic — sheet closes immediately, entry + summary/day/report totals update locally in the same frame, sync runs in background with stable `client_uuid` dedupe, double-tap guard, visible Syncing/Waiting/Sync failed states, permanent server reject rolls the optimistic row back, network failure keeps it queued for retry; sync success applies the server entry locally with no full cashbook/report/books reload. Server entry POST/PATCH/DELETE also trimmed (book+membership one query, history insert batched with the mutation, response built without a re-select): local benchmark POST 7→5 D1 queries (~1.7–2.5 ms in-process SQLite; phone/network time varies, but the UI no longer waits for it). Tests 319/319. No migration. Phone-check after Refresh: report date → day page → back scroll, Add entry preset date, instant Save/Edit/Delete, many-entry Load more.

**Previous live ss-v1.12.69, deployed 2027-01-01 — Cashbook report dropdown/entry fix + main today-only + sheet colours + duplicate Cash in/out label removed.** Verified `/api/config` ss-v1.12.69, google_login/web_push/turnstile true, email_reset/email_verification false; chess/dehaze 200 untouched; tests 315/315. No migration. Report top Total In − Total Out = Net Balance chevron now opens the reference-style bottom sheet for the selected range (exact date/range title, close X, IN − OUT = NET equation, IN/OUT Details Cash/Online, Running Balance Cash in hand/Online/Total as of range end, compact Opening/Closing/Entries), replacing the old Opening/Closing/Entries expanded strip. Report aggregate (`cashReportSql` + pure `cashReport`) now also returns range Cash/Online IN/OUT, opening cash/online (book opening balance counts as cash) and closing cash-in-hand/online/running, so the sheet reconciles for any range incl. year presets; member-only report route unchanged. Offline pending merges into report totals/day rows/sheet (before-range pending shifts opening, in-range pending shifts totals/breakdown/closing, after-range excluded). Report date rows no longer open a sheet: tap expands that day's entries inline (empty days kept, "No entries on this date", 200/page with Load more, retry on error), and tapping an actual entry opens the Edit entry page; main summary chevron today sheet + View entries unchanged. Cashbook main page now defaults to **today's entries only** (server `date=today` query, Today's Entries header with today Total OUT/IN, "No entries today" empty state with summary/Reports/OUT/IN unchanged); search still searches all dates (placeholder count = total entries) and clearing search returns to today-only; backdated entries do not appear on main default but count in summary/report/search; offline pending today shows, pending old-date does not. Sheet colours fixed: light mode pale green/pink/blue tints with dark green/red/navy text (forced-light no longer gets dark cards from phone dark-mode media query — that was the dark-card/low-contrast bug), detail/running amounts dark green/red, zero neutral; dark mode graphite cards with light green/red/blue text; WCAG AA contrast tests light+dark. `cashbook.js` split into `cashbook.js` + `cashbook-2.js` (members/invite/menu/bindings) to stay under the 60 KB guard, loader/SW order cache-safe. Cash entry rows (main today, search, report expanded day — same `cashEntryRow`) no longer repeat the default "Cash in"/"Cash out" label in the first column since the OUT/IN amount columns already show it: empty or exactly default Cash/Online in/out notes omit the line (time + Cash/Online · member only, compact 38px no-note row, photo icon moves to meta, screen-reader label still says type), while a real user note still shows. Tests 315/315. No migration. Phone-check after Refresh: report chevron sheet, date expand + entry edit, main today-only/search, sheet colours light+dark, entry rows without duplicate Cash in/out.

**Previous live ss-v1.12.68, deployed 2026-12-31 — blue hero contrast + payment name wrap + Cashbook reference day sheet + report year presets + footer/status-bar polish.** Verified `/api/config` ss-v1.12.68, google_login/web_push/turnstile true, email_reset/email_verification false; chess/dehaze 200 untouched; tests 312/312. No migration. User screenshot 2026-12-31: Settle up hero text was dark green on blue because generic `.pos`/`.neg` recoloured the whole card. Fix: Settle up + Payments blue heroes force white heading/amount/meta (label/meta rgba white .94), gradient lightest stop darkened `#2f8fe8`→`#1b6fc4` so white small text meets WCAG AA on every stop, owed/owe meaning kept by label plus a light green/red tone dot, objection line becomes a white-on-translucent pill; UPI sheet blue hero same treatment. Light-blue summaries (home overall balance, Cashbook cash-in-hand strip, entry-detail lent/borrowed pill) semantic green/red nudged to AA in light (`#137333`/`#c81e1e`) and dark (`#30d158`/`#ff8a80`). Payment cards: long names wrap at spaces (`overflow-wrap:break-word`, not `anywhere`) and “You” is nowrap/flex-none so it never breaks as “Yo/u”; amounts unchanged nowrap. Cashbook also further compacted in this batch: main entry rows 54px→46px (gap 3px, note 12.5px, time/meta 10.5px, OUT/IN amount 13px), summary amount 14px/label 11.5px, day header 13px; report day rows 44px→38px (gap 3px, date 12.5px, amounts 13px, totals 14.5px, column header 11px), expanded report entries use the same compact rows, empty days kept, search placeholder 12.5px with input still 16px. Cashbook summary chevron and report day-row tap now open a reference-style day-detail bottom sheet (date title + close, IN − OUT = NET equation cards, IN/OUT Details Cash/Online, Running Balance with Cash in hand/Online Balance/Total Running Balance, View entries into the existing date filter; empty days show zeros with View entries disabled). Main sheet uses today's summary breakdown with running labelled Current total; report sheet uses new member-only `GET /api/cashbooks/:id/day?date=` SQL aggregate with running as of that date's end (opening balance counts as cash, future-dated entries excluded). Offline pending entries are merged into the sheet the same way as the summary, so equation/details/running reconcile. Report dates sheet now has compact presets Today, Last 7 days, This month, Last month, This year till today (1 Jan current year → today), Last year (previous full calendar year), and Last 2 years (previous two full calendar years, e.g. on 31 Dec 2026: 1 Jan 2024 → 31 Dec 2025), each with its exact range and selected state; custom date-to-date remains. Long ranges stay fast: server SQL aggregates totals/entry-days, ranges over 366 days render entry days only (empty days kept for normal ranges), cross-year day rows show the year, and the PDF keeps the exact range/amounts. Footer sits 6px lower (`bottom:calc(4px + safe-area)`) with an opaque safe-area filler behind/below it so scrolled rows no longer show through under the footer; content padding, scan button, toast and Cashbook bottom bars shifted with it, centre + and chat-keyboard hiding unchanged. Status bar follows the current header: Cashbook blue `#075DB8` with white icons (`black-translucent` + theme-color + top safe-area filler), light screens near-white with dark icons, dark mode black; splash starts blue so there is no white flash. iOS note: installed-PWA status-bar style is largely set at launch, so after deploy the app should be fully closed/reopened once; Safari/newer iOS pick up theme-color dynamically. Logic/data otherwise untouched. Phone-check after Refresh + full close/reopen once for status bar: Settle up heading + Rajat→You card + Cashbook dropdown/report day sheet/report year presets + footer bottom filler + Cashbook blue status bar after full close/reopen. No migration.

**Previous live ss-v1.12.67, deployed 2026-12-31 — settlement objection + compact Cashbook.** Live at https://travel-khata.wingames.workers.dev (verified `/api/config` ss-v1.12.67, google_login/web_push/turnstile true, email_reset/email_verification false — Brevo still inactive; chess/dehaze 200 untouched). Deploy order followed: D1 backup first, migration `0022_settlement_objections.sql` applied live (2 legacy pending settlements auto-settled with Activity conversion rows), then only the `travel-khata` Worker/assets deployed; first deploy attempt timed out on asset upload, retry succeeded. Post-migration full backup incl. `settlement_objections` verified. Any list member (payer, receiver or third member) can mark a suggested payment settled after the same two warnings in Settle up, Payments, UPI sheet and another-way flows; payer, receiver and `marked_by_id` are recorded separately. The server cap still applies, part payments settle immediately with the remainder still due, and `client_uuid` makes double-tap/retry idempotent. New marks are **Settled immediately** — there is no Pending confirmation step. Every mark appears in Activity with payer → receiver, amount, list, marked by and time. The marker cannot object to their own mark; any other member can raise one active objection per settlement from Activity, the list/Settle up settled-payment detail, or Payments (including the Other members' settlements block, which gains only View/Raise objection — no Pay/Mark there). Reasons are Payment not received, Wrong amount, Wrong person and Other, with an optional 300-character note; the objector can edit or withdraw it. An objection shows a prominent banner at the top of the list and Settle up, changes status to **Objection raised**, and immediately reopens the disputed amount in balances while retaining the original settlement and audit history. Withdrawing the last active objection re-settles it; marker/payer/receiver can accept the objection to cancel/reopen it, or mark a corrected linked payment (correct amount/person) which cancels the disputed row so only the corrected payment counts. Multiple objections keep the amount reopened until all are withdrawn or an accept/corrected path resolves them; nothing is silently deleted. Push: mark → payer+receiver except marker; objection → marker+payer+receiver except objector; withdraw/accept/corrected → involved members except actor. Master and per-list push preferences/mute are enforced server-side, no Safe Chat card is created, and the in-app banner/Activity always show. CSV-imported settlements record the importer as marker; objecting to or correcting one blocks CSV-import undo. Export, PDF, Activity, Payments, Settle up and list balances use the same status/amount rules (only settled/confirmed settlements count; disputed/cancelled/rejected do not). Backup script covers `settlement_objections`; account export includes objections and account erasure blanks objection notes written by the deleted user while retaining the shared audit row. **Deploy order used: backup D1 → apply `migrations/0022_settlement_objections.sql` → deploy Worker/assets → verify `/api/config` ss-v1.12.67.** Migration 0022 widens settlement status, adds marker/idempotency/corrected-link/cancellation fields, `settlement_objections`, and history settlement/objection links; legacy pending (`paid`) settlements auto-settle with a deterministic Activity conversion row, legacy non-imported marker is backfilled as payer (the only person who could mark in the old flow), imported marker comes from the import batch, and legacy rejected rows remain cancelled/reopened audit history. Migration applied live 2026-12-31. Also in this local batch: Cashbook lines compacted — report day rows 58px→44px min-height with 4px gaps (empty days kept, Date/Total In/Total Out/Balance aligned, amounts wrap never cut), main entry rows 68px→54px with thinner summary strip/day header and 5px entry gaps (time/note/Cash·member readable, OUT pink/IN columns kept, long notes wrap); Cashbook headers compacted too (blue book bar padding/icon/title/chevron/⋯ smaller with long names wrapping, search 42px→38px with 16px input, report date-range/filter thinner); dropdown/search/filter function, Reports|OUT|IN, Entries|Download report, sticky flush header/footer and calculator entry unchanged. Bottom buttons lighter + more compact: Reports|OUT|IN and Entries|Download report 44px→40px, soft tint backgrounds with thin borders and coloured text instead of heavy solid fills (OUT red/IN green/Entries blue still clear, dark-mode variables), smaller radius/gaps/spacers, labels/functions/placement unchanged. Phone test pending after deploy (Refresh/reopen first): any-member mark, immediate balance, banner, objection from Activity/list/Payments, edit/withdraw/accept/corrected, push tap opens Settle up, old-pending auto-settle, Cashbook report + main compact rows/headers/bottom buttons visual check. Tests 304/304.

**Previous live ss-v1.12.66, deployed 2026-12-31 — Settings → Import CSV + downloadable sample CSV + Push notification controls, on top of queued ss-v1.12.65 zero-cost Brevo email verification. CSV import: one .csv only (no other-app login/scraping, no Excel/JSON/PDF), existing split list or new list with accepted friends, server-side parse/preview/save, UTF-8/BOM + comma/semicolon/tab + quoted fields, editable column mapping, member mapping to existing members only (no fake login accounts; unmatched names block save or can be set to skip rows), generic Date/Description/Category/Amount/Currency/Paid by/Participants/Split type/Split values/From/To plus Splitwise-style member net-balance columns reconstructed with exact balances and original expense total, equal/shares/percent/exact, expense/income/transfer/settlement, INR only (non-INR rows flagged, never converted), duplicate protection by file hash + row hash + existing-entry signature, atomic D1 batch save, Undo import while imported rows are untouched (edited/deleted imported rows block undo), maximum 1 MB / 500 rows / 64 columns, formula text neutralised. Sample: Settings → Import CSV → Download sample CSV (`SabkaSplit-CSV-Import-Sample.csv`) with equal/shares/percent/exact/settlement rows; sample imports cleanly in tests after Ashish/Manoj member mapping. Push notifications: Settings → Preferences → Push notifications page with account-level master switch (default ON, migration `0021_push_preferences.sql`), separate switch for every split-list chat and every friend DM, all default ON including newly created/joined lists/chats (only explicit OFF is stored), master OFF overrides phone push only and preserves individual choices, server enforces preferences before Web Push. Current push events are Safe Chat messages and shared expense/payment cards only; individual OFF reuses the existing chat mute, so Settings and in-chat Mute stay in sync and OFF also silences in-app banner/unread badge totals, while master OFF does not change badges/banners. Device permission/subscription (Enable/Turn off/Send test) stays separate under “This phone”; phone permission off means no push on that device even if account switches are on. Email verification from ss-v1.12.65 is preserved and still inactive until Brevo owner setup/secrets. Migrations `0019_email_verification.sql`, `0020_csv_import.sql` and `0021_push_preferences.sql` applied to live D1 in order 2026-12-31 before deploy (existing 6 users grandfathered verified, push master default ON for all); Brevo secrets NOT set, email verification/reset sending remain inactive (`email_verification:false`, `email_reset:false` in live /api/config; google_login/web_push/turnstile all true). Live assets verified 200 (/, sample CSV, csv-import.js, push-settings.js); chess/dehaze 200 untouched. Phone test pending: Settings → Import CSV sample download + preview/import/undo, Settings → Preferences → Push notifications master/list/DM switches. Tests 296/296. Backup script covers new `import_batches` table; master preference is in `users`, individual choices in existing `chat_mutes`/`dm_mutes`. Previous ss-v1.12.64, deployed 2026-12-30 (security batch: Turnstile captcha on signup/login/recover/forgot — Managed interaction-only widget + server siteverify with action/hostname check, active only when BOTH `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET` Worker secrets are set, Turnstile widget "SabkaSplit auth" (Managed, hostname travel-khata.wingames.workers.dev) created via Cloudflare API 2026-12-30 and both keys set as Worker secrets, secret never in chat/code, live /api/config turnstile:true and login without token 403 verified; settlement cap — mark-paid and confirm can never exceed the balance actually left, pending payments reserved, part payments still fine; invite links expire after 72 hours for split lists + cash books, all members can still see the link, owner can rotate/create a new 72h link, expired join 410, already-member join stays idempotent, migration `0018_invite_expiry.sql` applied live D1 2026-12-30 before deploy, existing links got a fresh 72h window; entry edit/delete permission deliberately UNCHANGED per owner 2026-12-30); plus ss-v1.12.63 (cashbook speed: 60-entry cursor pagination + Load more, server search/date filter with 300ms debounce, SQL summary/day totals/report aggregates, report entries only on PDF demand, cashbook GET cache/inflight dedupe, books+detail parallel load, save/delete/settings parallel reload; plus ss-v1.12.62 chat keyboard single-tap fix); previous ss-v1.12.61 LIVE, deployed 2026-12-30: system font stack (-apple-system/BlinkMacSystemFont/Segoe UI/Roboto) + self-hosted Noto Sans Devanagari Hindi fallback, Inter faces/preload/files removed, tabular-nums body+controls, splash/privacy/terms system font; tests 277/277 local. LIVE at https://travel-khata.wingames.workers.dev
Previous live `ss-v1.12.60`, deployed 2026-12-30: cashbook header/search smaller (17px title, 42px search), report filter/date bar inside viewport (no double bleed), compact footer actions (Reports/OUT/IN and Entries/Download 44px); plus ss-v1.12.59 Splits home neat-clean — light flat summary (no heavy gradient), compact flat list cards, smaller badge/avatars, plain chat line, lighter stats/New list; list-inside compact header/actions, flat entries card, lighter day/amount text, camera FAB untouched; tests 275/275. Previous live `ss-v1.12.58`, deployed 2026-12-30: full-app neat-clean type scale — tokens caption 12/label 13/body 14.5/amount 15.5/button 15/title 17/header 20/hero 24/display 28, UI weight max 600 (700–900 removed), inputs stay 16px, footer 12px (11.5/11 small screens, no cut), chat 14.5/400, icon/emoji/calculator glyph sizes preserved; tests 274/274. Previous live `ss-v1.12.57`, deployed 2026-12-30: report bottom bar Entries half + Download report half (Entries shifted out of ⋯ menu on reports view); plus ss-v1.12.56 cashbook main+entry reference neat-clean (lighter header/typography, Today's Entries + Total OUT/IN, entry rows time/note with OUT pink column + IN column; full-page entry IN/OUT entry of ₹ title, payment-mode pill, note, date + Attach bills, full-width Save above reference calculator/keyboard) plus ss-v1.12.55 report neat-clean typography/spacing. Previous live `ss-v1.12.54`, deployed 2026-12-30: cashbook bottom bar Reports left third + OUT/IN remaining thirds (Reports shifted out of ⋯ menu on entries view; Entries back row remains on reports view), compact cashbook page text (header/search/summary/day/entry rows smaller); plus ss-v1.12.53 cashbook chat UI/share/unread removed and backend blocks cashbook messages/share/notifications while preserving existing chat data, split chat untouched; report compact rows/date bar, empty days kept muted, Download above footer; cashbook sticky header flush/no overscroll. Live ss-v1.12.52: cash calculator sirf Amount par (Note/Date focus par calculator band + phone keyboard, Amount tap par calculator wapas, focus par redraw nahi) + ss-v1.12.51 cash entry sheet fits one iPhone viewport with no scroll/cut (flexible calculator, compact Note + Date/Bill photo row, beautiful orange ✓ Save pill; Edit entry Share/Delete and pending note also fit) + ss-v1.12.50 reference-clean cashbook + report: blue book-dropdown header, always-visible Search N entries by details or amount, light summary strip Cash in hand + Today's Balance with expandable Net/Online/Today IN/Today OUT, clean empty state, OUT/IN fixed bottom, ⋯ menu functions preserved; report auto-loads current month (1st–today), blue date-range bar + filter presets (This/Last month, Last 7 days, Today), Total In − Total Out = Net Balance strip with expandable Opening/Closing/Entries, every-date rows (Date/Total In/Total Out/Balance + chevron; >366-day range shows entry days only) tapping a day opens that date's entries with Show all clear, Download report PDF fixed bottom, entry save/delete/opening change invalidates cached report, deployed together 2026-12-30. Previous live ss-v1.12.49: Cashbook tab opens last-opened book directly (per account/device `tk-last-cashbook:<userId>`, fallback first book), header book-name dropdown sheet lists books with checkmark + cash in hand + Create New Cashbook, switching remembers choice, books list page/back removed, empty state only when no book; plus cashbook book page clean real-cashbook style (top Members/Invite/Chat/Reports row removed into ⋯ menu with Refresh, header back+name+search icon+⋯, search opens under header, Cash in hand hero, entries, OUT/IN fixed above footer; duplicate Payments row in Settings removed) + list header Search | Settle up | Chat | Category one-line compact restored (stronger `.mainbtns.mainbtns-4` selector so split-CSS import order cannot fall back to 2-column), centre + exact centre with Expense/List label clear of circle (stronger floating-nav plus selector), + cash amount calculator-only/no iOS keyboard; ss-v1.12.45 Cashbook + Safe Chat PIN lock; Google login active and
consent screen In production). ss-v1.12.45: Cashbook tab (footer Splits | Safe Chat | + | Cashbook | Settings; Activity moved into Settings; Preferences default home Splits/Cashbook per device+account; books with opening balance, cash in hand/today, OUT/IN calculator entry Cash/Online/note/date/bill photo, search/edit/delete, reports date range/daywise/PDF, members/invite/chat reuse, offline queue client_uuid dedupe; migrations `0016`+`0017` applied live 2026-12-29; split home/balances/Activity exclude cash books) + Safe Chat PIN lock (Settings → Safe Chat lock row with lock icon; optional 4-digit PIN hashed server-side PBKDF2,  PIN asked on Safe Chat tab, DM and list chat entry, relocks on leaving chat area/background; 5 wrong tries = 15-min lockout; change/remove need current PIN or password; forgot PIN reset by account password/recovery code, Google-only within 10 min of fresh sign-in; home/banner previews hidden while locked) + chat composer keyboard-open gap fix + keyboard par header visible rakhne ke liye shell visualViewport top/height se align (transform nahi, blank/gap regression guard) — keyboard state me home-indicator safe-area margin hata kar composer iOS accessory bar ke bilkul upar (4px), keyboard band par safe-area margin wapas; simple dvh flex shell unchanged. Queued earlier: chat/DM keyboard open hone par footer bottom par keyboard ke peeche hidden rehta hai, composer keyboard ke upar aur header fixed rehta hai; chat toolbar Search/Mute/Expense-Payment pills hata kar composer + menu me shift (search, mute/unmute, expense card, payment request, split amount), pinned bar wahi rehta hai; composer touch/focus par footer synchronously hide (flash nahi), composer keyboard se flush (gap 0). Push diagnosis 2026-12-29: live D1 me push_subscriptions 0 the — phone server par register hi nahi hua tha; fix local: boot par subscription server resync, VAPID key mismatch par resubscribe, Preferences me Send test button + /api/push/test. User ko deploy ke baad Home Screen app se Account → Preferences → Phone notifications Enable + Send test karna hoga. `ss-v1.12.38` removes Hindi/Hinglish from user-visible UI (professional English only); `ss-v1.12.34` added busy Add/Accept states, replaces the UPI-app Pay button with
“Scan to Pay (100% Safe)”, and adds per-list text chat with in-app
notifications only on the home list card, list Chat badge, app-open banner,
and footer Lists badge — chat does not create Activity/History entries.
Migrations `0011_list_chat.sql` and `0012_friend_dm.sql` applied live 2026-12-29 before deploy. `ss-v1.12.39` live: Safe Chat header/footer, username Copy card removed, Payments moved to Account, UPI direct-transfer safety note, Safe Chat Phase 1 (expense/payment cards, split from chat, reply/quote, reactions, per-chat mute, message search, edit own message within 15 minutes; list chat + friend DM) and Phase 2 pin message + own-side clear/delete chat with warnings. Migrations `0013_safe_chat_phase1.sql`, `0014_safe_chat_phase2.sql` and `0015_web_push.sql` applied live in order 2026-12-29 before deploy. VAPID secrets generated and stored as Worker secrets 2026-12-29 (private key never in code/chat); `/api/config` verified `web_push:true`. iPhone push needs the Home Screen installed app; Safari tabs cannot receive it.**

## Repository notes

- This private repository contains the web app, D1 migrations, tests,
  scripts and Android TWA source/config.
- Android signing keys/passwords and D1 backups are intentionally excluded
  by `.gitignore`; keep them backed up separately and never commit them.
- Generated binary assets (PNG icons/splash images, Gradle wrapper JAR,
  APK/AAB outputs and downloaded Android dependencies) are not part of the
  initial GitHub snapshot. Regenerate icons with `scripts/make-icons.py`;
  Android build notes are in `android/README-ANDROID.md`.

## Architecture

- **Cloudflare Worker** (`src/worker.js` entry + small ES modules
  `core/config/users/chat/books/push/csv-import/routes-*.js`, plain JS, no framework) —
  JSON API under `/api/*`, everything else served from Static Assets.
  Deploy script uploads every `src/*.js` module.
- **Frontend** (`public/`) — vanilla JS SPA split into small classic scripts
  (`app-core/chat/auth/shell/activity/views/detail/settlements/receipt.js`, then
  `cashbook.js`, `cashbook-2.js`, `csv-import.js`, `push-settings.js`, boot in `app.js`) and CSS parts (`style.css` …
  `style-6.css`), always loaded in that exact order from `index.html` +
  `sw.js` shell. English UI, compact header, icon-orange identity,
  dark mode, mobile bottom bar, PWA manifest + service worker
  (`public/sw.js`, cache version matches app version — bump on every shell change).
- **D1** (migrations in `migrations/`) — users, sessions, rate_limits, lists,
  list_members, entries, entry_splits, settlements, settlement_objections, history, receipt photos,
  chat_messages/chat_reads, dm_messages/dm_reads/user_blocks and import_batches.
- **Money** (`src/money.js`) — integer paise only. Equal/shares/percent use
  deterministic largest-remainder rounding; exact must sum to the amount.
  Balances zero-sum; settlement = greedy minimum transactions.
- **QR** (`public/qrcode.js`) — vendored MIT qrcode-generator (Kazuhiko
  Arase), runs on-device; UPI ID/link never leaves the phone for QR making.
- Entry screen = approved Splitser one-screen layout: X · New expense · ✓,
  Expense|Income|Transfer, Description+category icon (full width), ₹+INR,
  Add receipt photo | Scan Bill,
  Paid by+date, Split (Shares dropdown + people + Split equally), member
  rows with shares + ₹ both editable. Nothing hidden.

## Auth (public signup, ₹0)

- Email + password, PBKDF2-SHA256 via WebCrypto (100k iterations — free-plan
  CPU budget; raise on paid plan), per-user salt.
- Session cookie: httpOnly, Secure, SameSite=Lax, 30 days; only SHA-256 of
  the token is stored.
- Throttling: login 10 tries/15 min per IP+email, signup 5/hour/IP,
  recovery 5/hour/IP+email (D1 `rate_limits` table).
- **Password reset without email/SMS:** one-time recovery code
  (`TK-XXXX-XXXX-XXXX`) shown once at signup; hashed at rest, rotated on use.
  Limitation, plainly: if the user loses both password and recovery code,
  the account cannot be recovered — there is no email to send a reset to.
  This is the price of ₹0; adding email reset later needs a paid/free-tier
  mail sender decision by the owner.
- Turnstile captcha (ss-v1.12.64 local): frontend Managed widget
  (interaction-only, per-form action) + server siteverify (success +
  action + hostname, fail closed) on signup/login/recover/forgot.
  Active only when BOTH Worker secrets `TURNSTILE_SITE_KEY` and
  `TURNSTILE_SECRET` are set; one alone leaves captcha inactive so login
  can never half-break. Owner setup: Cloudflare dashboard → Turnstile →
  Add widget (Managed, hostname `travel-khata.wingames.workers.dev`) →
  set both keys as Worker secrets (secret via secure entry, never chat).
  Until then captcha is honestly inactive. Google sign-in has no captcha.
- **Google sign-in** (OAuth authorization-code + PKCE, state+nonce cookies,
  id_token RS256 verified against Google JWKS, iss/aud/exp/nonce checked,
  `email_verified` required): `GET /api/auth/google/start` →
  `GET /api/auth/google/callback`; `/api/config` tells the frontend whether
  it is configured. Identity = `google_sub` (migration
  `0002_google_login.sql`, applied live 2026-12-24). Account-linking: a new
  Google sub whose verified email matches an existing password account
  links into that account (no duplicate; both logins keep working); a
  different sub for an already-linked email is rejected. Google-only users
  have sentinel `!google-only!` password/recovery hashes, so password and
  recovery routes stay closed for them. Invite-join token survives the
  Google round-trip. Callback throttled 20/15min/IP.
  **To switch it on (owner, Google Cloud Console):** create/select project →
  OAuth consent screen: External, app name "Travel Khata", support email,
  scopes `openid email profile` only → Credentials → OAuth client ID →
  Web application → Authorized JavaScript origin
  `https://travel-khata.wingames.workers.dev`, Authorized redirect URI
  `https://travel-khata.wingames.workers.dev/api/auth/google/callback`.
  Then set Worker secrets `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`
  (secret via secure entry only, never chat; deploy script preserves
  existing secret bindings on redeploy). Consent screen: while in
  "Testing" only listed test users can sign in — click **Publish app** for
  public use; basic email/profile scopes normally need no Google
  verification review. Note: consent screen will show the workers.dev
  domain until a custom domain is attached.

## Core v1 features

Signup/login/logout/recovery, profile + UPI ID, multiple lists, invite
link/QR join (+ owner can rotate link), Expense/Income/Transfer, 4 split
types with live preview, category auto-suggestion, balances +
who-owes-whom (minimum payments), UPI QR/deep-link + any-member immediate
mark settled + objection/withdraw/accept/corrected flow, search + category filter, category/member insights,
edit/delete history (who changed what, when), CSV export, PWA install.

## Deferred (not in v1, on purpose)

- **Receipt photo storage** — R2 not enabled; photos are NOT saved. Scan
  receipt (2026-12-24) OCRs on-device (Tesseract.js lazy-loaded from CDN,
  `public/receipt.js` parser): fills bill TOTAL (grand total incl. GST),
  description, date, category; user reviews and taps ✓. Photo never uploaded.
- Recurring expenses, PDF export, multi-currency (INR only; button says so),
  push notifications, Hindi/English toggle (English only for now), account/data
  deletion self-service (needed before public launch — see checklist),
  privacy policy + terms pages (needed before public launch). Email password reset code live tk-v1.11.7 (migration
  0006, hashed 1-hour single-use token) but INACTIVE until owner sets
  Worker secrets RESEND_API_KEY + RESEND_FROM (verified sender domain in
  Resend); UI honestly says so and recovery code remains the fallback.

## Tests

```bash
npm test          # node --test test/*.test.js  (32 tests incl. receipt parser, friends, UPI, account)
node scripts/local-dev.mjs   # local server on :8791, SQLite file DB
```

- `test/money.test.js` — equal/shares/exact/percent rounding in paise,
  MA-List-like 2-member reconciliation (−₹77,880), 4-member trip zero-sum +
  minimized settlement, category suggestion.
- `test/api.test.js` — full path on real SQLite running the actual
  migration: signup → duplicate/wrong-password → list → invite join →
  expense → bad exact split rejected → balance/payment → Paid mark →
  self-confirm blocked → receiver confirm → barabar → edit/delete history →
  CSV → recovery rotation → logout; login throttling 429.
- `test/google.test.js` — Google OAuth with mocked token/JWKS endpoints and
  a real RSA-signed id_token: new Google user, returning user (no
  duplicate), verified-email linking into password account (both logins
  work), second-sub link rejected, unverified email rejected, bad
  state/aud/exp rejected, unconfigured graceful degrade, callback
  throttling.

## Deploy checklist (parent explains to user + gets approval FIRST)

Nothing here has been run. Chess and dehaze Workers/databases are NOT
touched at any step — this creates only new resources:

1. **Create 1 new D1 database** `travel-khata-db`
   (`wrangler d1 create travel-khata-db`, or Cloudflare connector API).
   Put the returned `database_id` into `wrangler.toml`
   (replaces `REPLACE_AFTER_D1_CREATE`).
2. **Apply migration** `migrations/0001_init.sql`
   (`wrangler d1 migrations apply travel-khata-db --remote`).
3. **Deploy 1 new Worker** `travel-khata` with Static Assets + D1 binding
   `DB` (`wrangler deploy`). Address: `travel-khata.wingames.workers.dev`.
   No secrets required for v1. Optional: `wrangler secret put TURNSTILE_SECRET`.
4. **Label TEST**: create 2 dummy accounts, run signup → list → invite →
   expense → UPI ₹1 test → confirm on the user's iPhone + one Android.
   Verify entry sheet fits one screen, ✓ saves, version marker `tk-v1.0.0`.
5. **Rollback**: delete the `travel-khata` Worker and/or `travel-khata-db`
   database — chess/dehaze unaffected. Previous Worker version can also be
   restored from Cloudflare dashboard deployments.

**Permissions approval will ask for** (Cloudflare account, via connector or
wrangler login): Workers Scripts edit (create/deploy the new Worker),
D1 edit (create database + run migration), account read (verify). No DNS,
no billing, no R2, no changes to existing Workers.

**Before real public use (cleanup list):**
- Delete dummy/test accounts, lists and entries (or wipe D1 tables).
- Add privacy policy + terms pages; account/data deletion route.
- Decide Turnstile on/off for signup abuse; decide receipt-photo/R2.
- Rotate invite tokens of any test lists that survive.
- Confirm free-tier headroom: shared 100k Worker requests/day across
  chess+dehaze+travel-khata; D1 5 GB / 5M row-reads/day.

## Update 2026-12-24 (v1.4 live, v1.5 local pending deploy approval)
- v1.4.0-test LIVE: Splitwise-like minimal list screen (Settle up + Balances,
  date-grouped expenses, bottom Add expense + scan icon, overflow menu).
- v1.5.0-test LOCAL, tests 31/31: usernames + Friends (exact-username search,
  requests, add friend to list, invite-link auto-friend; migration
  0003_friends.sql), installable PWA with receipt-₹ logo icon set
  (192/512/maskable/apple-touch/favicon, scripts/make-icons.py), UPI QR with
  exact remaining amount + part-payment amount editing.
- Live D1: username column + unique index applied; friendships table NOT yet
  created and v1.5 NOT deployed — a Cloudflare approval prompt was declined
  on 2026-12-24. Next step after user re-approves: create friendships table +
  index (IF NOT EXISTS), deploy v1.5, live dummy friend/UPI/PWA verification.

## Update 2026-12-24 (v1.6 LIVE)
- Friendships table created live; v1.5 features (Friends by username,
  invite-link auto-friend, PWA logo/install, UPI QR exact remaining amount)
  deployed together with v1.6 changes as `tk-v1.6.0-test`.
- ONE context-aware centre + only: Home/Lists = new list, inside a list =
  add expense, Friends = add friend (focus username search). Tiny label
  under + (List/Expense/Friend). No duplicate + New list / + Add expense;
  small 📷 scan button stays inside a list.
- Detailed lists (Splitser-style): home card shows members/names, total
  spent, spent by you, entries, your balance; inside list a compact detail
  card (total / spent by you / your balance / entries) + member-wise
  balance chips.
- Rich Account settings: profile (name, username+copy, email read-only,
  UPI ID), change password (Google-only message), appearance
  System/Light/Dark, Install app, reminders/Google status rows, version,
  export my data JSON, draft privacy/terms pages, logout, delete account
  (password + type DELETE; personal data erased, shared lists keep a
  "Deleted user" placeholder so balances do not change, sole-member lists
  deleted, ownership passes to next member).
- Deploy script is two-phase (manifest first, then only changed files) so
  the connector command line stays small; upload JWT never printed/saved.
- Live dummy verification 2026-12-24: friend search/request/accept,
  add-to-list visible to friend, invite join auto-friend (both members),
  ₹900/3 expense summary reconciles, UPI remaining ₹300, profile patch,
  password change, export JSON, manifest/icons/privacy/terms 200.
  Test data to wipe before public: dummy-a..h users (incl.
  dummy-f/g/h-v16 + dummy-f/g/h-v16b) and TEST lists incl. "TEST v1.6 Trip".

## Update 2026-12-24 (v1.7)
- Shares split like Splitser screenshot: each member row has − / Nx / + stepper
  (0x = excluded/greyed), "Split (N)" label, Clear button (back to 1x each),
  ₹ amount box, Paid-by avatar initials + You/name.
- TEST banner removed; version `tk-v1.7.0` (no -test suffix in UI).
  Dummy test data still in live DB — wipe before real public promotion.
- Signup form: name + email + password only (no username/UPI fields);
  username auto-generated silently, visible/changeable in Account, Friends
  search unchanged. Login: email + password. Google coming-soon stays.
- Horizontal scroll locked (html/body/sheet overflow-x clip, grid children
  min-width:0, sheet within 100dvw); all inputs/selects/textarea ≥16px so
  iOS Safari does not auto-zoom on focus; bottom nav fixed/sticky with
  safe-area padding, content padded clear of it.

## Update 2026-12-24 (v1.8 LIVE, tk-v1.8.0)
- PDF report replaces CSV in the list ⋯ menu: hand-rolled dependency-free
  PDF writer (`public/pdf.js`, lazy-loaded on tap, on-device only). A4,
  teal header, summary cards (total spent / spent by you / your balance),
  member balances, who-pays-whom, entries table (date, description,
  category, paid by, amount, your share, lent/borrowed), totals recomputed
  from entries, multi-page with page numbers. Helvetica has no ₹ glyph, so
  amounts print "Rs. 1,120". Filename `Travel-Khata-<List>-<date>.pdf`;
  iPhone uses share sheet (Files/WhatsApp), elsewhere direct download.
  CSV endpoint stays on the server but no UI points to it; Account JSON
  export unchanged.
- New list is a proper in-app bottom sheet (browser prompt() gone): name
  (autofocus, 16px), icon picker (10 emoji), colour picker (8 swatches),
  optional friend chips (chosen friends become members immediately and see
  the list), Create disabled until name, Cancel/X/backdrop dismiss, sheet
  slide-up animation. Migration `0004_list_icon_color.sql` (lists.icon,
  lists.color, nullable; applied live 2026-12-24) — icon/colour shown on
  home card + list header, old lists get defaults. Server allowlists
  icon/colour and validates friend_ids (existing users, deduped, no self,
  cap 50).
- ALL browser popups removed: prompt (new list), confirm (remove friend,
  rotate invite link, delete entry) replaced with in-app sheet/confirm
  dialog; no alert() anywhere. (deferredInstall.prompt() is the PWA
  install API, not a browser popup.)
- Tests 36/36 (new `test/pdf-newlist.test.js`: PDF header/totals/balances/
  pagination/empty, icon/colour/friends create flow). Live dummy verify:
  create list with 🏔️/#2563eb + friend → friend sees list with icon/colour,
  ₹900 Hotel → summary/payments reconcile, PDF from live detail extracts
  "You are owed Rs. 450". Chess/dehaze modified times unchanged.
  New dummy data to wipe: dummy-pdf-a/b users + "TEST v1.8 PDF Trip (wipe)".

## Update 2026-12-24 (v1.8.1 + v1.8.2 LOCAL ONLY — NOT deployed)
- Live remains `tk-v1.8.0`. Two local changes pending deploy together when
  the user says so; no Cloudflare/D1 changes made for either.
- v1.8.1: PDF report opens directly in a new tab/viewer (blank tab opened
  synchronously on tap to beat popup blockers, then navigated to the blob
  URL); share sheet (`navigator.share`) removed entirely.
- v1.8.2: Delete list with TWO warnings. Owner-only red "Delete list" at
  the bottom of the list ⋯ menu; warning 1 shows list name, entry count,
  member count, still-unsettled amount and consequences (Cancel/Continue);
  warning 2 requires typing the exact list name to enable "Delete
  forever" (server `DELETE /api/lists/:id` also requires `confirm_name`,
  owner-only 403, rate-limited, explicit cascade of splits/settlements/
  history/entries/members/list in one batch; friendships and other lists
  untouched). Non-owner members instead see "Leave list"
  (`POST /api/lists/:id/leave`, one confirm): creator cannot leave, and a
  member can leave only with settled balance and no active objection involving them
  (409 otherwise) so remaining balances never break.
- Tests 39/39 (new `test/delete-list.test.js`). Version bumped to
  `tk-v1.8.2` in app/sw/worker/index for next deploy cache.
- Deploy later (user approval first): redeploy only the `travel-khata`
  Worker via `scripts/deploy-api.py`, verify `/api/config` = tk-v1.8.2,
  PDF direct-open + delete-list two warnings on phone. No DB migration.

## Update 2026-12-24 (P0 batch 1: v1.8.2 → v1.8.3)
- v1.8.2 deployed live (PDF direct-open + delete/leave list 2-warning).
- Dummy data WIPED after full backup: 16 dummy users
  (@travelkhata-test.example.com) + 7 TEST lists deleted; real users/lists
  preserved (verified counts). Pre-wipe backup in `backups/` (private,
  contains password hashes — never share).
- Privacy/Terms finalised (no Draft); contact email placeholder
  `[OWNER: add support email here before public launch]` — owner must supply.
- Security headers: Worker adds headers to all responses (run_worker_first=true; CSP allowing Tesseract jsDelivr CDN +
  wasm, frame-ancestors none, nosniff, referrer, permissions) + API headers
  in worker json(). Note: CSP allows 'unsafe-inline' script/style because the
  app uses inline onclick handlers/styles; refactor to drop it later.
- Zoom lock (user-ordered): viewport maximum-scale=1/user-scalable=no,
  touch-action manipulation, iOS gesture guard. Accessibility tradeoff noted.

## Backup & restore
- Manual: `python3 scripts/backup-d1.py` → `backups/travel-khata-d1-<UTC>.json`
  (all tables, mode 600, keeps newest 7). Uses Muse Cloudflare connector.
- Scheduled: Muse daily cron `travel-khata-d1-backup` runs the same script.
- Restore (manual, careful): stop writes, then re-insert rows table-by-table
  in FK order (users → lists → list_members → entries → entry_splits →
  settlements → history → friendships → sessions/rate_limits optional) via
  D1 query API with parameterised INSERT OR REPLACE generated from the JSON.
  Test restore on a fresh D1 first; never restore over live without a
  fresh pre-restore backup.

## Update 2026-12-24 (v1.8.6 scan voting + camera choice)
- Scan tap opens in-app choice: Take photo (`capture="environment"`) or
  Choose from gallery (no capture) — Android Chrome/TWA previously showed
  gallery only. Same sheet from list scan button and entry camera button.
- OCR multi-variant voting (PSM 6): gray near-original width first, then
  flat-field shadow removal, then threshold bottom crop; early stop on a
  reconciled named parse. `combineReceiptParses` scores reconciled
  subtotal+tax (100) above labelled (82) above item-sum-only (55), with
  consensus across variants. Candidate totals shown as one-tap chips
  ("Other totals? ₹662.60?") under the detected line.
- Gibberish merchant guard: digit-led/fragmented/vowel-poor OCR names are
  rejected (description falls back to "Bill expense", user edits).
- VM tesseract.js on the Mannat Haveli bill: gray variant reconciles
  662.60 + 16.57 + 16.57 = ₹696; combined vote ₹696 with ₹662.60 chip.
  Tests 50/50.

## Update 2026-12-24 (v1.9 offline entries + auto-sync)
- Offline create expense/income/transfer in already-loaded lists: entry
  saves instantly on phone (IndexedDB queue `tk-offline`, localStorage
  fallback), shows "⏳ Waiting to sync", balances include it locally.
- Auto-sync on online event, app open, visibility return, manual Sync now.
  Server migration `0005_offline_client_uuid.sql`: entries.client_uuid +
  unique partial index; resubmitting same UUID returns existing entry
  (deduped), never duplicates. Order preserved; network/auth failure keeps
  queue; list-deleted/member-removed keeps entry with visible error +
  Discard/Copy details. No silent loss.
- Scope honesty: new list/friend/settle/UPI-confirm and edit/delete of
  already-synced entries need internet (clear message). Editing/deleting a
  pending unsynced entry edits/removes the queue item. Scan OCR offline
  only if scanner already cached.
- Snapshot now caches loaded list details, so lists/entry sheet open
  offline; boot offline keeps snapshot instead of forcing login.
- Tests 53/53 (new test/offline.test.js: idempotent resubmit,
  member-removed/list-gone errors, queue/UI markers).

## Update 2026-12-24 (v1.9.1 calculator — LOCAL ONLY, not deployed)
- Entry amount field (and member ₹ exact fields) accept a calculation:
  `150+155+160` → 465.00. Splitser-style operator toolbar (+ − × ÷ =,
  Done top-right) fixed above the keyboard via visualViewport; live
  "= ₹465" preview hint. Safe recursive-descent parser in
  `public/calc.js` (window.TKCalc, ×/÷ precedence, decimals, paise
  rounding, ₹10 crore cap; divide-by-zero / negative / trailing
  operator / invalid chars give a clear toast and leave the field
  unchanged). `=` / Done / blur / ✓ save all evaluate first — an
  expression is never saved; the offline queue stores only the final
  evaluated amount.
- Tests 59/59 (new test/calc.test.js).
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator. When user approves: apply migration 0005 to live D1,
  then `scripts/deploy-api.py` (travel-khata Worker only), verify
  `/api/config` = tk-v1.9.1. Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10 itemised receipt scan — LOCAL ONLY, not deployed)
- Scan flow now: choose camera/gallery → crop receipt (drag 4 corners,
  Auto inset / Full photo toggle, perspective warp on canvas, no libs) →
  on-device OCR voting → **Split receipt** screen when >=2 items parse;
  otherwise the previous total-only scan flow is the fallback.
- Item parser (`public/receipt.js`): qty/name/rate/amount per item
  (joined qty `1160.00` -> qty 1 rate 160), subtotal, SGST/CGST/IGST/VAT/
  service/tip/discount/round-off charges (SGST/CGST equal-half correction),
  gross/grand total, merchant, date. Voting keeps the item parse with the
  best item-sum/subtotal reconciliation. Mannat Haveli bill: 5 items
  150/155/160/150/47.60, subtotal 662.60, SGST+CGST 16.57+16.57,
  computed 695.74 vs receipt total 696 (26 paise rounding mismatch shown).
- Split receipt screen (teal identity, dark/light): merchant + total,
  paid-by/date, mismatch warning with difference, Select all (n/total),
  item checkboxes, tap item to assign sharing members (default everyone),
  edit mode (name/qty/amount, delete/add item), editable charge rows
  "Split by items" (proportional to selected item subtotals), + Tip/VAT,
  per-member preview, editable total, Continue. Unselected items are
  borne by the payer so the entry still equals the receipt total.
  Continue prefills the normal entry sheet with exact splits (one final
  largest-remainder allocation, sum exact; equal sharing of 696 by 3 =
  232 each) for final ✓ — offline queue stores only final amount/splits.
- Tests 69/69 (new `test/itemised-receipt.test.js`).
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator + v1.10.0 itemised receipt scan. When user approves: apply
  migration 0005 to live D1, then `scripts/deploy-api.py`
  (travel-khata Worker only), verify `/api/config` = tk-v1.10.0.
  Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10.1 auto-crop edge detection — LOCAL ONLY, not deployed)
- Receipt crop Auto is now real detection (`public/autocrop.js`, lazy-loaded,
  no OpenCV): photo downscaled to ~400px, paper-score (brightness minus
  saturation penalty — shadowed paper still beats a wooden table) Otsu mask
  at 3 thresholds + Sobel edge hull; convex hull -> RDP -> best 4-corner
  approx (area/angle/rectangularity/opposite-side ratio); candidates scored
  by edge support, inside/outside brightness contrast, and an
  outside-is-still-paper penalty so a shadow line is not mistaken for the
  receipt edge. Confident quad (area 25-98% of frame, convex, angles
  50-130) snaps corners to the receipt; otherwise the previous fixed inset
  stays — never worse. Auto tap re-runs detection (cached result reused),
  Full photo resets to frame corners, manual drag is never overridden by a
  late detection result. OCR flow after crop unchanged.
- VM test on the real Mannat Haveli bill photo (360x480): corners
  TL(0.21,0) TR(0.90,0) BR(0.82,1) BL(0.09,1), confidence 0.71, ~0.2s;
  table-photo simulation from the competitor screenshot crop:
  TL(0.16,0) TR(0.81,0) BR(0.85,1) BL(0.06,1), confidence 0.73.
  Receipt top/bottom run out of frame in both, so y=0/1 is correct; right
  edge sits slightly inside the true edge (shadow/inlay) — user can drag.
- Tests 76/76 (new `test/autocrop.test.js`: hull/order/validate/approx
  units, synthetic rotated + shadowed receipt detection, white/dark
  fallback to null, UI wiring markers).
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator + v1.10.0 itemised receipt scan + v1.10.1 auto-crop. When
  user approves: apply migration 0005 to live D1, then
  `scripts/deploy-api.py` (travel-khata Worker only), verify
  `/api/config` = tk-v1.10.1. Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10.2 Activity timeline + Profile Edit — LOCAL ONLY, not deployed)
- Activity (global tab + per-list History, shared component) redesigned as a
  day-grouped timeline: sticky Today / Yesterday / 24 Dec 2026 headings,
  coloured action icon circle (➕ added teal, ✏️ changed amber, 🗑️ deleted
  red, 💸 settlement green, 👥 member blue, 📋 list purple) with actor
  avatar-initials badge, short title ("Rajat added Cigarettes",
  "You added Paratha @Mannat" — viewer is always "You", display names
  never usernames; username-like names are prettified, e.g.
  ashish_kumar1 -> Ashish Kumar), list + category chips, paid-by only when
  different from actor, compact change diff ("Dzl ₹500 → ₹550", or
  "edited details" when nothing material changed), deleted amount
  strikethrough, settlement status pill (pending/confirmed/not received),
  amount bold nowrap tabular + relative time ("2h ago") on the right —
  date/amount can never wrap mid-word. Tap a row opens the list and the
  entry sheet when the entry still exists. Nice empty state.
- Parsing lives in `public/activity.js` (shell-loaded, ~11KB): new English
  and old Hinglish summary formats both parse, so old rows render nicely;
  username->member-name mapping from list members. Server history payload
  now joins `actor_name`/`actor_username` (list detail + export).
- Account Profile: view mode by default (clean read-only fields) with a
  prominent **✎ Edit** button top-right of the Profile heading. Edit makes
  Name / Username / UPI ID editable with Save profile + Cancel (Cancel
  restores original values); client + server validation (name non-empty,
  username format + uniqueness 409, UPI format); save returns to view mode
  with "Profile saved ✓" toast. Email stays locked with a clear note
  ("Email is your login ID, so it stays locked here") — auth not weakened.
- Tests 83/83 (7 new in `test/activity.test.js`: screenshot-row parsing,
  You/name, diff, settlement/Hinglish, relative time + day grouping, UI
  markers/nowrap, profile edit markers, profile save + validation against
  the real Worker, history actor_name). Local smoke: `/api/config` =
  tk-v1.10.2, `/activity.js` 200.
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator + v1.10.0 itemised receipt scan + v1.10.1 auto-crop +
  v1.10.2 Activity timeline + Profile Edit. When user approves: apply
  migration 0005 to live D1, then `scripts/deploy-api.py`
  (travel-khata Worker only), verify `/api/config` = tk-v1.10.2.
  Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10.3 Balances redesign + summary shift — LOCAL ONLY, not deployed)
- Balances/Settle screen redesigned: hero card with the viewer's position
  big ("You owe ₹3,990.66" red / "You are owed ₹X" green / "All settled ✓"
  grey), then pending-confirmation cards, "Who pays whom" settlement cards
  (payer avatar → arrow → receiver avatar, viewer is "You", amount bold
  nowrap tabular right with you-pay/you-receive word, pending pill), and
  Member balances with avatar, gets/owes amount and a centre-zero
  proportional red/green bar (gets first, then owes, settled last).
- Amounts never wrap mid-number (the ₹3,990 / .66 screenshot bug): nowrap +
  flex-none + tabular numbers everywhere, font tier shrinks at
  ₹1 lakh / ₹10 lakh / ₹1 crore (`public/balances.js` helpers, shell-loaded,
  Node-tested). Names truncate instead.
- Correct UPI button context: viewer pays + receiver UPI valid -> Pay by
  UPI (existing QR/deep-link/part-payment sheet); receiver UPI missing ->
  NO Pay by UPI button, instead "Rajat hasn't added a UPI ID yet" +
  Remind / Ask UPI (copies a reminder message) + Copy amount + Mark paid
  another way (existing sheet); viewer receives -> Show QR (own exact-amount
  QR sheet) or Add your UPI ID (jumps to Account profile edit); third-party
  rows muted with no button; pending confirmation disables re-pay.
  Settle/confirm/reject logic untouched.
- Summary card moved: the list page no longer shows the card between
  Settle up/Balances and the entries (list page = You-owe line + buttons +
  entries directly). Its info lives once on Balances: hero stats grid
  (Total spent / Spent by you / Entries / People), Your balance is the hero
  amount itself, member chips merged into Member balances — no duplication,
  nothing lost.
- All-settled state is a clean 🎉 card. Dark/light via existing variables.
- Tests 90/90 (7 new in `test/balances.test.js`: hero states, amount tiers,
  UPI-missing button logic incl. the screenshot case, receiver/third-party/
  pending actions, payment + member sorting, bar percent, UI markers +
  summary-shift no-duplicate checks). Local smoke: `/api/config` =
  tk-v1.10.3, `/balances.js` 200.
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator + v1.10.0 itemised receipt scan + v1.10.1 auto-crop +
  v1.10.2 Activity timeline + Profile Edit + v1.10.3 Balances redesign +
  summary shift. When user approves: apply migration 0005 to live D1, then
  `scripts/deploy-api.py` (travel-khata Worker only), verify
  `/api/config` = tk-v1.10.3. Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10.4 home greeting name — LOCAL ONLY, not deployed)
- Home greeting now shows the full display name ("Hello, Dr Ashish"), never
  the first word alone ("Hello, Dr" screenshot bug). New shell helper
  `public/names.js` (`window.TKNames`, Node-tested): `greetingName` keeps the
  full name incl. title, `displayFirstName` skips titles
  (Dr/Mr/Mrs/Ms/Shri/Smt/Prof/etc. — "Mr Rajat Chaudhary" -> "Rajat"), and
  avatar `initials` skip titles too ("Dr Ashish Chaudhary" -> "AC").
- Applied everywhere a short name/initials are shown: home greeting,
  Activity titles/avatars (viewer stays "You"), Balances waiting/ask-UPI
  text, UPI reminder message/toast, member/payer/receipt avatars. Member
  chips already showed full names and still do.
- Greeting layout: name is flexible and wraps up to 2 lines (long names get
  a smaller font tier), balance amount stays nowrap on the right; on very
  narrow screens the amount wraps under the greeting instead of squeezing
  the name.
- Tests 96/96 (6 new in `test/names.test.js`: Dr Ashish, Mr Rajat
  Chaudhary, single name, long-name class, Activity title/avatar, UI/CSS/
  shell markers).
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator + v1.10.0 itemised receipt scan + v1.10.1 auto-crop +
  v1.10.2 Activity timeline + Profile Edit + v1.10.3 Balances redesign +
  summary shift + v1.10.4 home greeting name. When user approves: apply
  migration 0005 to live D1, then `scripts/deploy-api.py`
  (travel-khata Worker only), verify `/api/config` = tk-v1.10.4.
  Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10.5 floating footer — LOCAL ONLY, not deployed)
- Bottom nav redesigned as a floating pill/glass bar: inset from screen
  edges, rounded 26px, soft shadow, backdrop blur, safe-area-aware bottom
  offset, dark/light via existing theme variables.
- Clean line SVG icons (list / people / clock / user, `currentColor`),
  active tab gets a teal-soft pill background + teal-dark label and
  `aria-current="page"`, inactive tabs muted, friend-request count is a
  small red badge on the Friends icon. Tap targets >=52px, subtle press
  scale, focus-visible ring, reduced-motion respected.
- Centre + is a raised gradient teal circle with a white plus SVG and the
  context label (List / Expense / Friend) under it, never clipped
  (footer overflow visible). Context-aware behaviour unchanged: list tab =
  add expense, Friends = add friend, elsewhere = new list.
- Scan camera button is now a 52px glass circle with a line camera icon,
  floating above the footer; body bottom padding and toast offset raised
  so content never hides behind the footer. No horizontal scroll.
- Tests 99/99 (3 new in `test/footer.test.js`: floating nav/SVG/active/
  badge markers, centre + context + unclipped label, content/scan/toast
  clearance + version markers).
- **Pending deploy bundle (user said no deploy):** v1.9.0 offline
  entry+sync + D1 migration `0005_offline_client_uuid.sql` + v1.9.1
  calculator + v1.10.0 itemised receipt scan + v1.10.1 auto-crop +
  v1.10.2 Activity timeline + Profile Edit + v1.10.3 Balances redesign +
  summary shift + v1.10.4 home greeting name + v1.10.5 floating footer.
  When user approves: apply migration 0005 to live D1, then
  `scripts/deploy-api.py` (travel-khata Worker only), verify
  `/api/config` = tk-v1.10.5. Live remains tk-v1.8.6 until then.

## Update 2026-12-24 (v1.10.5 DEPLOYED LIVE)
- Full pending bundle deployed 2026-12-24 night on user approval
  ("Ab sab deploy karo"): offline entry+sync, calculator, itemised
  receipt scan, auto-crop, Activity timeline, Profile Edit, Balances
  redesign + summary shift, greeting name fix, floating footer.
- Migration `0005_offline_client_uuid.sql` applied live first
  (entries.client_uuid + unique partial index; was not already applied;
  9 entries present, untouched). Pre-migration fresh backup attempt timed
  out in the connector (approval wait); earlier same-day backups exist in
  `backups/`. Migration is additive only.
- Deploy script now uploads changed assets in <=60KB chunks (connector
  argv limit hit with 10 changed files: "Argument list too long").
- Live verified: `/api/config` = tk-v1.10.5, calc/autocrop/balances/
  names/activity.js 200, assetlinks + manifest 200, security headers
  present, chess/dehaze 200 untouched. No dummy data created.
- Pending: user phone test (greeting, footer, Balances, Activity,
  Account Edit, calculator, bill scan crop->items, airplane offline->sync).

## Update 2026-12-24 (v1.10.6 Balances layout — LOCAL, deploy approval timed out)
- Settlement rows: payer -> receiver names on their own line (full names wrap,
  never Rajat.../Ashi... ellipsis), amount big on line 2 with you-pay/receive.
- Hero compact; stats (Total spent / Spent by you / Entries / People) are
  neutral teal-dark in a 4-in-row grid — only the You-owe amount is red/green.
  Root cause of all-red stats: `.bal-hero.neg` inherited `.neg` red.
- Camera scan FAB hidden except on the entries tab (no overlap on Balances);
  action buttons are a compact 2-column grid.
- Tests 99/99. Deploy attempted 2026-12-24 23:31 IST but the Cloudflare
  approval timed out in phase 1 — nothing deployed, live remains tk-v1.10.5.
  On user approval: `scripts/deploy-api.py` (travel-khata only), verify
  `/api/config` = tk-v1.10.6.

## Update 2026-12-25 (v1.10.7 Refresh button + auto-update)
- Home header: amount ke neeche labelled **⟳ Refresh** pill button; Account
  version row par bhi wahi button. Tap = SW registration.update() +
  SKIP_WAITING + sirf `tk-` app-shell caches clear + reload. IndexedDB
  offline queue, login cookie aur snapshot kabhi clear nahi hote. Offline
  par saaf toast "No internet — refresh needs connection" aur cache nahi
  tutta (offline shell safe). Refreshing state + double-tap guard.
- Auto-update root fix: SW HTML/navigation network-first (cached shell
  sirf offline), versioned assets stale-while-revalidate, skipWaiting +
  clients.claim, activate par purane caches delete. Worker headers:
  `/sw.js` no-store + Service-Worker-Allowed, HTML/manifest no-cache,
  `?v=` assets immutable. App load/online/visibility par `/api/config`
  version check (60s throttle); naya version safe moment par (offline
  queue khali, koi sheet khuli nahi) khud refresh, warna
  "New version available — Refresh" banner. Ek version par 2 minute me
  dobara auto-refresh nahi (reload loop guard).
- Note: v1.10.7 deploy khud purane SW wale phone par ek manual
  close/open ya browser refresh maang sakta hai; uske baad auto-update.
- Tests 106/106 (7 new in `test/update.test.js`).

## Update 2026-12-25 (v1.10.8 scan accuracy + inline editing)
- Auto-crop tightened: saturation penalty 95->150, paper thresholds up to
  Otsu+50, morph closing radius 3->2 (white table inlay no longer bridges
  into the receipt), inside-paper fraction in quad scoring, corner push
  2.2%->0.8%. Mannat bill photo: TR corner 0.90 -> 0.77 (receipt edge
  ~0.77), BR 0.81, TL 0.21, BL 0.11.
- Itemised arithmetic correction: joined-qty item amount as the only row
  figure (Paneer 1160) corrected by strip-leading-digit search against
  subtotal; SGST/CGST snapped to standard GST slab half (15.57 -> 16.57,
  label 2.5%); misread gross (694) overridden by rounded computed total
  (695.74 -> 696) only when items match printed subtotal and labelled
  total cannot be a rounding of computed. Merchant selection skips
  Bill/Time/Date/Table/UID lines ("Bll Rbolol 8 Time 17-54" gibberish).
- Split receipt: item name/qty/amount always inline-editable (calculator
  toolbar on amounts/charges/total), labelled ✎ Edit items button for
  delete/merchant/charge-label editing, + Add item always visible,
  mismatch warning at top AND above bottom total with rounding wording,
  header/bottom/member-preview totals sync from one total_paise.
- Tests 108/108.

## Update 2026-12-25 (v1.10.9 scan tax/total referee)
- User retest: items/subtotal correct but SGST/CGST read 6.00 each (true
  2.5% 16.57) and total fell back to subtotal 662.60 (true gross 696),
  mismatch -12. Root: truncated tax in both halves + labelled 662.60
  within tolerance of subtotal+raw-tax, so it won as "total".
- GST slab referee (`refereeTaxHalf`): snap SGST/CGST half to a standard
  slab (2.5/6/9/14) only with evidence — implied rate near slab, printed
  label rate, gross-implied tax, digit-suffix truncation (6.57->16.57),
  or impossible bill (tax > 0, total == subtotal, OCR half far below
  smallest slab, round-rupee shape: 6.00 on 662.60 -> 16.57, label 2.5%).
  Genuine partial-tax bill whose gross reconciles (674.60) never snaps;
  genuine small tax (6.00 on 240 = 2.5%) and no-tax total=subtotal stay.
- Total rule everywhere (findAmount matching, candidate scores, voting
  penalty -60, itemParseScore -80, reconcileFinalAmount): with charges
  > 0 total never sits at/below subtotal/item sum; missing/misread gross
  -> rounded computed total (695.74 -> 696, mismatch 26p rounding only).
  Voting also votes the exact labelled total (674.60) over the rounded
  reconciled candidate (675).
- Tests 111/111 (3 new: screenshot fixture + no-gross/suffix/label-rate
  variants, genuine guards, voting penalty).

## Update 2026-12-25 (v1.10.9 DEPLOYED LIVE + v1.10.10 entry detail LOCAL ONLY)
- v1.10.9 scan tax/total referee deployed and live-verified
  (`/api/config` = tk-v1.10.9, receipt.js referee code live,
  assetlinks/manifest/chess/dehaze 200). User retest pending: Mannat
  bill scan -> SGST/CGST 2.5% 16.57, total 696, 26p rounding only.
- v1.10.10 LOCAL ONLY — user said "No deploy" for this feature; live
  remains tk-v1.10.9. Entry detail view: tapping an old entry (list or
  Activity) opens a read-only detail sheet instead of the edit form —
  X close, ⋯ menu (Edit / Duplicate / Delete red), category icon+name,
  type + list name, description, big exact amount, Paid/Received by +
  date, viewer lent/borrowed (income: owed/owe) pill, split type,
  participants (payer first, avatar + name + YOU badge + PAID/RECEIVED
  badge + share label 1x/%/Exact/Equal + exact ₹), created/edited audit
  lines when data exists, offline pending badge + note. Edit opens the
  existing entry sheet; Duplicate opens a new unsaved entry prefilled
  with same description/amount/category/payer/split and today's date
  (save creates a new record, pending entries duplicate safely too);
  Delete uses the existing confirm + API/queue path. Helpers in
  `public/entry-detail.js` (shell-loaded), light/dark via theme vars.
- Tests 116/116 (5 new in `test/entry-detail.test.js`). Local smoke:
  `/api/config` = tk-v1.10.10, entry-detail.js 200.
- Deploy later on user approval: `scripts/deploy-api.py` (travel-khata
  only), verify `/api/config` = tk-v1.10.10. No DB migration.


## Rename 2026-12-25 (tk-v1.11.1): Travel Khata -> SabkaSplit
- User-visible name everywhere: SabkaSplit, tagline "Split bills, not friendships."
  Play/SEO title: "SabkaSplit: Split Bills UPI". PDF filename SabkaSplit-<List>-<date>.pdf.
- UNCHANGED on purpose (data/login safety): Worker name `travel-khata`, domain
  travel-khata.wingames.workers.dev, D1 `travel-khata-db`, Android package
  `com.travelkhata.app`, signing keystore, localStorage keys (tk-*), recovery codes.
- Logo receipt/₹ mark unchanged (no text in icon).
- Own domain (sabkasplit.in/.com) not bought yet; when bought, attach to same
  Worker and update Google OAuth redirect + assetlinks host.

## Update 2026-12-25 (tk-v1.11.2 SabkaSplit icon + zoom-open)
- User-supplied icon (orange gradient, white split receipt ₹+lines; source
  `assets/sabkasplit-icon-source.jpg`, generator `scripts/make-icons.py`):
  PWA 192/512/maskable-512 (safe-zone padding on matching gradient),
  apple-touch 180, favicon 32, icon.svg redrawn to match, in-app logo uses
  icon-192. Manifest theme/background + meta theme-color orange `#fd7a2e`
  (sampled from artwork) so PWA splash matches.
- Zoom-open splash: cold-open overlay, icon scales 0.55 -> 1 -> 1.45 with
  fade (~750ms, name + "Split bills, not friendships."), pointer-events
  none (never blocks data/offline), sessionStorage cold-only,
  prefers-reduced-motion removes it instantly.
- Android rebuilt: adaptive icon mipmaps + splash drawables from same art,
  label SabkaSplit, orange theme/splash, versionCode 2 / 1.1.0, SAME
  package `com.travelkhata.app` + same signing key (assetlinks unchanged).
  Files: `~/workspace/your_files/sabkasplit-android/SabkaSplit.apk/.aab`.
- iPhone: already-installed home-screen icon may need remove + re-add to
  pick up the new icon (iOS caches it).

## Update 2026-12-25 (tk-v1.11.3 bootstrap SQL aggregates — SAFE)
- Home/bootstrap balances now computed by SQL aggregates inside D1
  (`listsWithBalances`: entry/split/settlement CTEs) instead of shipping
  every entry+split+settlement row of every list to the Worker to group
  in JS. Response shape identical (same fields/paise); bootstrap only
  gained additive `overall_net_paise`. Entries still load lazily via
  GET /api/lists/:id; offline snapshot + pending merge untouched.
- Safety proof `test/bootstrap-aggregate.test.js`: SQL == old
  computeBalances path on MA fixture (Ashish exactly -₹77,880),
  expense/income/transfer, confirmed vs pending/rejected settlements,
  soft-deleted entry, Deleted-user member, empty list, non-member list
  excluded, /api/lists == bootstrap, list-detail summary == aggregate,
  offline pending effect reconciles. Fixture 5 lists x 20 entries:
  rows returned to Worker 316 -> 16, bootstrap payload ~1.6KB.
- Honest limit: D1 still scans the aggregate rows internally, so the
  gain is Worker CPU/memory + D1->Worker transfer, not a magic halving
  of D1 rows-read billing. No DB migration, no data change.
- Tests 121/121.

## Update 2026-12-25 (tk-v1.11.4 refresh stays on same screen)
- Bug: ⟳ Refresh/reload opened whichever list was in the local snapshot,
  even if the user was on Home/Friends/Activity/Account.
- Fix: current route (tab, list id, list subview, scroll) saved to
  localStorage `tk-route` on every navigation/render, scroll (debounced),
  pagehide/visibility-hidden, and before fullAppRefresh reload. Boot
  restores exactly that screen; snapshot list is cache only and never
  chooses the screen. No saved route = Home. Deleted/no-access list =
  Home + toast. Entry sheet is not restored; offline queue untouched;
  logout clears route. Pure helpers in `public/route.js`,
  tests `test/route.test.js`. No DB migration, no data change.

## Update 2026-12-25 (tk-v1.11.5 refresh button inside list + Activity — LOCAL ONLY)
- User: "List ke andar aur activity page par bhi refresh ka option do /
  No deploy". ⟳ Refresh pill now also on the list screen (balance line
  right on entries view; subhead right on Balances/Insights/History/
  Search) and Activity header right, via shared `refreshButtonHtml()`
  helper (home + Account version row use it too). Same fullAppRefresh:
  SW update + shell-cache clear + reload preserving `tk-route`,
  offline toast guard, Refreshing state. No DB/data change.
- NOT deployed: live stays tk-v1.11.4 until user says deploy.

## Update 2026-12-25 (tk-v1.11.7 icon-orange theme — LOCAL ONLY)
- User: "Is app ka colour theme app icon ke jaise banao". Teal primary
  replaced everywhere by icon palette: orange gradient buttons/hero/+/
  active footer/selected chips (`--brand:#c2410c`, `--brand-dark:#9a3412`,
  `--brand-soft:#ffedd5`, bright `#fd7a2e` accents), navy ink/headings
  (`--navy:#17365d`), warm cream bg `#fff8f1`; dark mode warm-brown bg
  with `#fb923c/#fdba74` orange accents. White text on both gradient
  stops >=4.5:1 (WCAG, tested in `test/theme.test.js`). Semantic
  owe-red `#dc2626` / owed-green `#15803d` / settled-grey unchanged.
  Default list colour orange `#ea580c` (old teal lists map to orange),
  PDF header orange, privacy/terms warm. Logo/icon unchanged.
- Queued with tk-v1.11.5 (Refresh inside list + Activity). NOT deployed:
  live stays tk-v1.11.4 until user says deploy.

## Deploy 2026-12-25 (tk-v1.11.7 live)
- User said deploy; tk-v1.11.5 + tk-v1.11.7 deployed together, live verified
  /api/config tk-v1.11.7, tests 133/133, chess/dehaze untouched.

## Update 2026-12-25 (tk-v1.11.8 performance + tk-v1.11.9 dark palette)
- Activity ek `/api/activity` endpoint se (auth + 3 parallel query; pehle har
  list ka poora detail). List detail saari query parallel + entries/splits
  ek JOIN. Migration `0007_perf_indexes.sql` live applied (list_members user,
  splits member, entries payer, history created).
- Client: 15s GET cache + in-flight dedupe (mutation par turant invalidate),
  list cache se turant khulti hai, snapshot debounce, boot queue parallel,
  duplicate config/render band, SW precache se heavy lazy libs
  (receipt/autocrop/qrcode/pdf ~141KB) bahar — pehle use par cache.
- Dark mode brown -> premium charcoal-navy (`#0f141c` bg, `#1a2230` card,
  orange accents); light theme bilkul unchanged (user approved day colour).
  Status bar theme-color dynamic: light `#fff8f1`, dark `#0f141c`;
  manifest theme orange `#fd7a2e` hi hai.
- Tests 145/145.

## Update 2026-12-25 (tk-v1.11.10 login speed + professional auth)
- User: email/password ke baad login button kaam nahi karta / slow lagta tha.
  Root: tap par koi feedback nahi, double-tap par dusri request, login ke
  baad alag /api/lists call, boot par bootstrap ke baad alag /api/config,
  rate-limit ke 2 sequential D1 round-trip. PBKDF2 100k local ~25ms —
  security kam nahi ki.
- Fix: tap hote hi spinner + "Logging in…" + disabled (double-submit band),
  galti compact visible error (typed email/name bachta hai), 20s network
  timeout saaf message ke saath, rate-limit ek atomic upsert, user lookup
  parallel, session+lists parallel aur lists login response me hi,
  bootstrap 401 me config (alag call band), 429 par retry-after countdown.
- Auth redesign: centered logo/name/tagline, clean card, autofill peela
  override (light/dark), SVG eye, orange gradient submit, Google coming
  soon subtle dashed outline, tidy two-row links, compact lock error.
- Tests 148/148 (new test/login-performance.test.js).

## Update 2026-12-25 (tk-v1.12.0 auth zero-scroll + faster login)
- Auth screens (login/signup/forgot/recovery) 100dvh fixed, zero scroll
  dono direction me; keyboard khule to visualViewport se hero sikudta hai,
  form hamesha dikhta hai. Auth error page ko scroll nahi karta.
- Login screen bootstrap ka wait nahi karti: turant paint, session check
  peeche; typed email/password 401 par nahi udta.
- listsWithBalances ab ek hi query (member names GROUP_CONCAT char(31)
  separator se): login queries 5 -> 4, bootstrap rows fixture 16 -> 6.
  SW API bypass pehle se tha; preconnect + splash 850ms -> 520ms.
- Local login ~29ms (PBKDF2 100k security waisi hi). Live slow hissa
  network/D1 round-trip hai, isliye ek round-trip kam + turant paint.

## Update 2026-12-25 (tk-v1.12.0 logout->login stuck fix)
- Bug: logout ke baad same user login kare to login ho jata tha par page
  login hi rehta tha; app restart par home milta tha. Root: renderAuth DOM
  badal deta tha par `lastRenderedHtml` purani Account screen ka rehta tha,
  aur render() ka dedupe wahi HTML samajh kar DOM badalna skip kar deta tha.
- Fix: renderAuth/renderRecovery render-cache saaf karte hain, dedupe auth
  DOM dikhne par kabhi skip nahi karta, auth success seedha Lists home tab
  par jata hai (join flow list kholta hai), logout/delete purana user
  state (tab/listCache/friends/activity) saaf karta hai.
- Tests 150/150 (logout->wrong->login->bootstrap same-session cycle).

## Update 2026-12-25 (tk-v1.12.0 dark mode iOS Graphite)
- User chose Option 1 from dark-mode research: pure black bg `#000000`,
  graphite card/footer/sheets `#1C1C1E`, border `#38383A`, white text,
  muted `#AEAEB2`, orange accent `#FF9230` (button/accent only), primary
  button deep orange `#C2410C` + white text, owe `#FF6961`, owed `#30D158`.
  Status bar black in dark. Light/day theme bilkul unchanged.

## Update 2026-12-26 (tk-v1.12.1 photo format fix)
- iPhone Safari can label JPEG/PNG canvas bytes as AVIF; client now verifies
  magic bytes (AVIF only when truly AVIF, else WebP/JPEG correctly labelled,
  still <=30720 bytes) and server detects/stores the real format, so
  mislabelled photos self-heal instead of "does not match its format".
  No AVIF WASM encoder added (heavy); honest fallback on iPhone.
- KB size text removed from photo UI. Photo save gets 60s timeout + one
  idempotent retry + Saving indicator. Tests 156/156.

## Update 2026-12-26 (tk-v1.12.3 photo safe auto-crop)
- Add/Change receipt photo now opens the scan crop screen first
  (Auto/Full photo, draggable corners). Safe mode: detected corners get
  an outward margin so bill edges are not cut; low-confidence detection
  (<0.55) selects the full photo instead of forcing a crop; Cancel
  leaves the existing photo/entry unchanged. Cropped canvas compresses
  <=30720 bytes with magic-byte-correct AVIF/WebP/JPEG. Scan flow
  unchanged (already cropped, no double crop).

## Update 2026-12-26 (tk-v1.12.3 crop-only upload)
Auto crop ke baad sirf perspective-warped crop quad hi preview/compress/upload
hota hai; moderate-confidence detected quad bhi Auto me lagta hai, poori photo
sirf user ke Full photo tap par jati hai, aur margin na ke barabar (0.5%) hai.

## Update 2026-12-26 (tk-v1.12.5 one-page crop screen)
Crop screen (scan + receipt photo dono) ab 100dvh ek hi page par rehta hai:
compact Auto/Full header + hint, image flex area me contain hokar shrink
hoti hai (tall screenshot bhi), corners image ke andar rehte hain, aur
Crop receipt/Cancel bottom par safe-area ke saath hamesha visible hain.

## Update 2026-12-26 (tk-v1.12.5 Scan Bill button)
Entry sheet (new + edit) me description row se camera icon hat gaya,
description full width hai. Neeche ek hi line me do button hain:
Add receipt photo | Scan Bill. Scan Bill wahi purana scan flow
(camera/gallery chooser) kholta hai.
Lists home aur list ke andar pull-to-refresh bhi hai: scroll upar ho
tab neeche kheenchne par indicator aata hai, threshold par chhodne se
sirf data fresh hota hai (full reload nahi, wahi screen rehti hai),
offline par toast aata hai.

## Update 2026-12-26 (tk-v1.12.7 crop padding + photo viewer + 20KB)
- User: crop view chhota karo full photo dikhe, full photo open me close +
  mobile fit + download, compression 30 -> 20KB max best quality. No deploy.
- Crop stage smaller (max 480px, reserved height badha) + 28px padding,
  chaaro corner handles poore dikhte hain, edge par cut nahi.
- Entry detail photo tap = in-app viewer (object-fit contain, mobile fit),
  ✕ Close + ⬇ Download hamesha visible; iOS par share sheet (Files/Photos),
  baaki jagah file download; double-tap zoom, backdrop/Esc close.
- Compression max 20KB (20480 bytes) binary-search best quality
  AVIF -> WebP -> JPEG; server new-upload cap 20KB. Purani 30KB tak ki
  photos ab bhi khulti/download hoti hain (GET par cap nahi).
- Deployed live tk-v1.12.7 on user approval.

## Update 2026-12-26 (tk-v1.12.8 entry photo icon)
- List ke andar entry row me title ke bagal chhota gallery icon sirf tab
  dikhta hai jab entry me receipt photo uploaded ho; bina photo wali
  entry par koi icon nahi. API list detail pehle se `has_photo` boolean
  deta hai (photo blob nahi jata); offline pending entry par bhi icon
  dikhta hai (queue payload photo se).
- Categories expanded (same local batch): Food & Drink, Groceries, Travel,
  Fuel, Stay, Shopping, Home, Rent, Bills & Utilities, Health, Education,
  Fun, Gifts, Work, Fees, Other — icons + Hindi/English auto-suggest
  keywords in app, server and receipt scan. Old keys `khana`/`ghar` and all
  existing category values preserved, so old entries/insights/filters keep
  working. NOT deployed.

- Entry sheet top-right check is now a clear **Save** pill. New entry
  category starts unselected (`Select category`); a non-Other auto-suggest
  counts as selected, existing/duplicate entry category counts as selected,
  and explicit Other saves. If Save is tapped with no category selected,
  a category picker opens and choosing one saves immediately.
- Fast duplicate-safe save: first tap instantly disables with spinner/
  `Saving…`; new entries close optimistically into the pending queue and
  sync in background (online too), reusing one stable `client_uuid` per
  sheet. Server dedupes the same `client_uuid`, so double-tap/retry cannot
  create a duplicate. NOT deployed.

## Update 2026-12-28 (tk-v1.12.9 DEPLOYED LIVE)
- Entries: day groups newest day first; within a single day newest entry
  first (client sort by entry_date + created_at; server listEntries same
  order). Root cause was client sorting same-day rows by random UUID.
- Owner-only Admin (Account tab, only when `is_admin`): total accounts,
  new today / 7 days, active 30 days, account list (name, username, email,
  joined, last active, lists/entries count, Google flag). API
  `GET /api/admin/accounts`; non-admin 403, logged-out 401, rate-limited.
  Password/hash, recovery, UPI ID and hisaab amounts are never returned.
- Admin identity = Worker SECRET `ADMIN_EMAILS` (comma-separated login
  emails), never in code/Git. Placeholder instructions in wrangler.toml.
  Until the secret is set at deploy, Admin is hidden for everyone.
- Tests 169/169 (new test/admin-order.test.js). Deployed live 2026-12-28
  on user approval ("Git me merze n live karo"), /api/config verified
  tk-v1.12.9, chess/dehaze 200 untouched. ADMIN_EMAILS secret NOT set yet,
  so Admin stays hidden/inactive for everyone until the owner email is set
  securely as a Worker secret. No DB migration.

## Update 2026-12-28 (tk-v1.12.14 best colour combo — LOCAL ONLY, no deploy)
- Research-based palette (user: best combo implement, no deploy): 60% near-white
  `#F6F9FD` + white cards, 30% trust blue `#1769C2/#0F4C9C` (navy text `#0B2F57`,
  soft `#E5F0FC`, field `#EEF4FA`), 10% orange CTA only `#C2410C→#9A3412`
  (primary buttons, centre +, Save pill, Settle up). Orange icon unchanged and
  pops on blue splash. Semantic owe-red/owed-green unchanged.
- Dark: graphite `#000/#1C1C1E`, readable blue `#64AFFF/#8FC2FF`, soft `#1D3552`,
  orange accent `#FF9230`, same orange CTA gradient. WCAG AA contrast tested.
- Applied consistently: headers, footer, category filter, Admin, Account menu,
  entry sheet, auth, PDF header, privacy/terms, manifest/status bar, default
  list colour blue. Live remains tk-v1.12.13 until user says deploy.

## Update 2026-12-28 (tk-v1.12.15 Inter font + footer exact — LOCAL ONLY, no deploy)
- Inter variable font self-hosted as small WOFF2 subsets (`public/fonts/`,
  Latin 36KB + Latin-ext 72KB, weights 400-800, OFL licence included),
  Noto Sans Devanagari subset 71KB for Hindi glyphs, then system fallback.
  No Google Fonts/external dependency; `font-display:swap`, Latin preload,
  SW shell caches fonts for offline. Tabular numerals everywhere for amounts.
- Hierarchy: body 16/1.45, h1 24/800, h2 18/700, buttons 700, labels 600,
  inputs stay >=16px (iOS zoom guard).
- No-cut safety: long names/emails/UPI wrap (`overflow-wrap:anywhere`),
  member/subline/activity text no longer ellipsis-clips, Settle/Balances/
  Category buttons wrap to 2 lines instead of truncating, category grid
  1 column <=360px. Amounts stay nowrap tabular (existing size tiers).
- Footer exact sequence Lists | Friends | centre + | Activity | Account
  with 5 equal grid columns, so + is at the container's exact centre at
  every width; labels measured with Inter metrics at 320/360/390/430px
  (widest label 46px vs 59px+ column at 320px) — no cut/overlap.
- Tests 176/176 (new test/typography.test.js). Live remains tk-v1.12.13
  until user says deploy; colour tk-v1.12.14 queued in same bundle.

## Update 2026-12-28 (tk-v1.12.16 Settle integrated + donuts — LOCAL ONLY, no deploy)
- Separate Balances button removed: list header is Settle up | Category.
  Settle up is the single screen: hero/stats, pending confirmations,
  who-pays-whom with existing UPI/pay/confirm actions, member balances,
  category balance. Settlement logic unchanged.
- Member balance bars replaced by donut chart (share % of total unsettled
  absolute balance, centre = amount to settle) with gets/owes legend.
  Below it Category balance donut (expense category totals/%/entry count);
  tapping a category legend filters entries to that category.
- Percentages use largest-remainder one-decimal rounding, always sum
  100.0. Settled/empty states show grey donut. Accessible chart labels.
- Tests 177/177. Live remains tk-v1.12.13 until user says deploy.
