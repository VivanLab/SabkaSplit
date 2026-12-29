// Receipt OCR-text parser tests: sample bill texts as Tesseract would read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readAppSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/receipt.js'); // sets globalThis.TKReceipt (browser global)
const { parseReceiptText } = globalThis.TKReceipt;

test('hotel bill: grand total wins over room/tax lines, merchant + date found', () => {
  const r = parseReceiptText(`
    HOTEL SUNRISE PALACE
    Railway Road, Sonipat
    GSTIN 06ABCDE1234F1Z5
    Tax Invoice No: 4521
    Date: 24/12/2026
    Room Rent        3,000.00
    CGST 6%            180.00
    SGST 6%            180.00
    Grand Total      3,360.00
    Thank you, visit again
  `);
  assert.equal(r.ok, true);
  assert.equal(r.amount_paise, 336000);
  assert.match(r.description, /Hotel Sunrise Palace/i);
  assert.equal(r.date, '2026-12-24');
  assert.equal(r.category, 'stay');
  assert.equal(r.confidence, 'high');
});

test('restaurant bill with GST: subtotal/tax not picked, total payable picked', () => {
  const r = parseReceiptText(`
    Spice Route Restaurant
    Table 7            Bill No 889
    Butter Chicken      450.00
    Naan x4             160.00
    Sub Total           610.00
    CGST 2.5%            15.25
    SGST 2.5%            15.25
    Round Off            -0.50
    Amount Payable      640.00
    23-Dec-2026  9:41 PM
  `);
  assert.equal(r.amount_paise, 64000);
  assert.match(r.description, /Spice Route Restaurant/i);
  assert.equal(r.date, '2026-12-23');
  assert.equal(r.category, 'khana');
});

test('petrol slip: amount line, pump name, fuel category', () => {
  const r = parseReceiptText(`
    INDIAN OIL PETROL PUMP
    NH-44, Karnal
    Date 22/12/26
    Product: Petrol
    Rate 94.72  Qty 10.56 L
    Amount Rs. 1000.00
    Total 1000.00
  `);
  assert.equal(r.amount_paise, 100000);
  assert.equal(r.date, '2026-12-22');
  assert.equal(r.category, 'fuel');
});

test('total on next line after label still found', () => {
  const r = parseReceiptText(`
    City Mart Supermarket
    Milk 66.00
    Bread 40.00
    TOTAL
    106.00
  `);
  assert.equal(r.amount_paise, 10600);
  assert.equal(r.category, 'groceries');
});

test('messy OCR with no clear total: largest amount, medium confidence', () => {
  const r = parseReceiptText(`
    ~~ dhaba ~~
    dal fry 220
    roti 60
    lassi 80
    360
  `);
  assert.equal(r.ok, true);
  assert.equal(r.amount_paise, 36000);
  assert.equal(r.confidence, 'medium');
});

test('no amount at all: ok=false, low confidence, no crash', () => {
  const r = parseReceiptText('thank you for visiting\nplease come again');
  assert.equal(r.ok, false);
  assert.equal(r.amount_paise, null);
  assert.equal(r.confidence, 'low');
  assert.equal(parseReceiptText('').ok, false);
  assert.equal(parseReceiptText(null).ok, false);
});

test('phone/GSTIN/invoice numbers are not mistaken for the amount', () => {
  const r = parseReceiptText(`
    Sharma Medical Store
    Phone 9876543210
    GSTIN 06PQRSX9876K2Z9
    Invoice No 20261224001
    Paracetamol 45.00
    Total 45.00
  `);
  assert.equal(r.amount_paise, 4500);
  assert.equal(r.category, 'health');
});

test('subtotal + GST + grand total: picks grand total (final payable)', () => {
  const r = parseReceiptText(`
    Hotel Sunrise Palace
    Room Rent        3,000.00
    Sub Total        3,000.00
    CGST 6%            180.00
    SGST 6%            180.00
    Grand Total      3,360.00
  `);
  assert.equal(r.amount_paise, 336000);
  assert.equal(r.confidence, 'high');
});

test('cash paid / change lines never override the total', () => {
  const r = parseReceiptText(`
    Spice Route Restaurant
    Butter Chicken      450.00
    Naan                160.00
    Sub Total           610.00
    CGST                 15.25
    SGST                 15.25
    Grand Total         640.00
    Cash Paid         1,000.00
    Change              360.00
  `);
  assert.equal(r.amount_paise, 64000);
});

test('total payable beats a plain total printed earlier', () => {
  const r = parseReceiptText(`
    City Mart
    Total               500.00
    Discount             50.00
    Total Payable       450.00
    Cash                500.00
    Change               50.00
  `);
  assert.equal(r.amount_paise, 45000);
});

test('Mannat Haveli bill: Gross Amount wins, PIN code is not the total', () => {
  const r = parseReceiptText(`
    MANNAT HAVELI - Punjab
    RETAIL INVOICE
    MANNAT HAVELI
    MANNAT GROUP OF HOTELS PVT. LTD.
    KHASRA NO 35/8/2/6-5 BARA PIND,KIRATPUR
    DIST. RUPNAGAR PUNJAB 140114
    GSTIN :03AALCM6965E2ZA
    HSN CODE:996331
    MOB NO-9285326000
    RESTAURANT
    Bill : RB050278          Time : 17:54
    Date       Table Cvr  Stw        UID
    24/12/26       05 3          jaspreet
    Item Name               Qty. Rate  Amount
    Aloo Pyaz Paratha        1 150.00  150.00
    Mixed Paratha            1 155.00  155.00
    Paneer Paratha           1 160.00  160.00
    Tea                      3  50.00  150.00
    Mannat Mineral Water     1  47.60   47.60
    Sub Total                7         662.60
    SGST2.5%                            16.57
    CGST2.5%                            16.57
    Gross Amount                       696.00
    KOT No. : RG123606\\RG123622
    E. & O. E.
    HAVE A NICE DAY
  `);
  assert.equal(r.ok, true);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.description, 'Mannat Haveli');
  assert.equal(r.category, 'khana');
  assert.equal(r.date, '2026-12-24');
  assert.equal(r.confidence, 'high');
});

test('PIN code / HSN / mobile never become fallback total', () => {
  const r = parseReceiptText(`
    Some Dhaba
    DIST. RUPNAGAR PUNJAB 140114
    HSN CODE:996331
    MOB NO-9285326000
    Paratha 150.00
    Tea 50.00
  `);
  // No total read: item-column sum (150+50) is the estimate, never the PIN.
  assert.equal(r.amount_paise, 20000);
});

test('subtotal+tax cross-check rescues a misread labelled total', () => {
  const r = parseReceiptText(`
    Mannat Haveli
    Sub Total 662.60
    SGST 16.57
    CGST 16.57
    Gross Amount 140114
  `);
  assert.equal(r.amount_paise, 69600);
});

// --- Real OCR reproduction, Mannat Haveli bill photo (2026-12-24) ---
// Tesseract.js v5 in Node on the user's actual bill image. The shadow over
// the bottom garbles Sub Total/Gross Amount; qty glues onto rates (1160.00).
const MANNAT_OCR_ORIGINAL = `
MANNAT HAVELT - Punjab
RETAIL INVOICE
MANNAT HAVELI
MANNAT GROUP OF HOTELS PVT. LTD.
KHASRA NO 35/8/2/6-5 BARA PIND,KIRATPUR
DIST. RUPNAGAR PUNJAB 140114
GSTIN :03AALCMBI6SEZZA
HSN CODE :996331
MOB NO-9265326000
+ RESTAURANT
Bill : RB050278 Time : 17:54
Date Table Cvr Stw UID
24/12/26 05 3 jaspreet
Item Name =~ (ty. Rate Amount
Aloo Pyaz Paratha 1 150.00 150.00
W Mixed Paratha 1155.00 155.00
S—— Paneer Paratha 1160.00 160.00 /
Pp Tea SE 3 50,00 150.00 [)
Wannat Mineral Water 1 47.60 47.60
f it 9? a >
fswrol SER TC ew Ne
~ SG512.5% Ss 16.57 SET
 CGST2.5% 6.57 PE oye
shim Zossr - jor -<noaihs gi oi
`;

test('real OCR (original photo): joined qty 1160 rejected, items+tax reconcile to 696', () => {
  const r = parseReceiptText(MANNAT_OCR_ORIGINAL);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.reconciled, true);
  assert.equal(r.description, 'Mannat Haveli');
  assert.equal(r.category, 'khana');
  assert.equal(r.date, '2026-12-24');
});

// Flat-field (shadow removal) + 2x upscale OCR of the same image: subtotal
// and both taxes recover, Gross Amount line still garbled.
const MANNAT_OCR_FLAT = `
MANKAT HAVELI - Punjab
RETAIL INVOICE
MANNAT HAVELI
MANNAT GROUP OF HOTELS PVT. LTD.
KHASRA NO 35/8/2/6-5 BARA PIND,KIRATPUR
DIST. RUPNAGAR PUNJAB 140114
GSTIN :03AALCM6965EZZA
HSN CODE :996331
MOB NO-9285326000
RESTAURANT
Bill : RB050278 Time : 17:54
Date Tahle Cvr Stw UID
24/12/26 ; 05 3 jaspreet
Item Name (ty. Rate Amount
Aloo Pyaz Paratha 1 150,00 150.00
Mixed Paratha 15155. 00258155 . 00
Paneer Paratha 1160.00 160.00
Tea 3 50.00 150.00
Mapnat Mineral Water 1 47.60 47.60
fsb Total (7 662 .60
SGST2.5% 16.57
CGST2.5% 16.57
de ERE TT oh NN a 99 48 Bae a em we tm to eo ow vee en
`;

test('real OCR (flat-field): fuzzy subtotal + taxes reconcile to 696, merchant fixed', () => {
  const r = parseReceiptText(MANNAT_OCR_FLAT);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.reconciled, true);
  assert.equal(r.description, 'Mannat Haveli');
  assert.equal(r.category, 'khana');
});

test('reconciliation rejects a labelled total far from subtotal+tax', () => {
  const r = parseReceiptText(`
    Mannat Haveli
    Paneer Paratha 1160.00 160.00
    Sub Total 662.60
    SGST 16.57
    CGST 16.57
    Gross Amount 1160.00
  `);
  assert.equal(r.amount_paise, 69600);
});

test('no total/tax read: item-column sum beats joined-qty largest figure', () => {
  const r = parseReceiptText(`
    MANNAT HAVELL - Punjab
    Aloo Pyaz Paratha 1 150.00 150.00
    Mixed Paratha 1 185.00 155.00
    Paneer Paratha 1160.00 160.00
    Tea 3 50.00 150.00
    Mineral Water 1 47.60 47.60
  `);
  assert.equal(r.amount_paise, 66260);
  assert.equal(r.confidence, 'medium');
});

// --- v1.8.6: multi-variant voting, candidates, gibberish merchant ---
const { combineReceiptParses, isGibberishMerchant } = globalThis.TKReceipt;

test('gibberish merchant rejected, real names kept', () => {
  assert.equal(isGibberishMerchant('7 Rae Vt Fia Joc'), true);
  assert.equal(isGibberishMerchant('Mannat Haveli'), false);
  assert.equal(isGibberishMerchant('Mankat Havel'), false);
  const r = parseReceiptText('7 Rae Vt Fia Joc\nParatha 150.00\nTea 50.00\nTotal 200.00');
  assert.equal(r.description, '');
  assert.equal(r.amount_paise, 20000);
});

test('candidates: reconciled 696 ranks above item-sum-only 616.80', () => {
  const good = parseReceiptText(MANNAT_OCR_FLAT);
  assert.equal(good.candidates[0].amount_paise, 69600);
  assert.ok(good.candidates.some((c) => c.amount_paise === 66260));
  const bad = parseReceiptText(`
    7 Rae Vt Fia Joc
    Aloo Paratha 150.00
    Mixed Paratha 155.00
    Paneer Paratha 160.00
    Tea 150.00
    Mineral Water 1.80
  `);
  assert.equal(bad.amount_paise, 61680); // item-sum-only read, medium
  const combined = combineReceiptParses([bad, good]);
  assert.equal(combined.amount_paise, 69600);
  assert.equal(combined.description, 'Mannat Haveli');
  assert.ok(combined.candidates.length > 1);
  assert.ok(combined.candidates.some((c) => c.amount_paise === 61680));
});

test('voting: consensus of two reads beats one outlier', () => {
  const a = parseReceiptText('Dhaba\nSub Total 662.60\nSGST 16.57\nCGST 16.57');
  const b = parseReceiptText('Dhaba\nGross Amount 696.00');
  const c = parseReceiptText('Xyz\nItem 616.80');
  const combined = combineReceiptParses([c, a, b]);
  assert.equal(combined.amount_paise, 69600);
  assert.equal(combined.confidence, 'high');
});

test('camera/gallery inputs: capture only on camera input', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readAppSource();
  assert.match(app, /id="scan-src-camera-file" accept="image\/\*" capture="environment"/);
  assert.match(app, /id="scan-src-gallery-file" accept="image\/\*" hidden/);
  assert.match(app, /Take photo/);
  assert.match(app, /Choose from gallery/);
  assert.match(app, /chooseScanSource\(\(file\) => openEntrySheet\(null, file\)\)/);
  assert.match(app, /chooseScanSource\(runScan\)/);
});
