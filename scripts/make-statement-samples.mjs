// Synthetic statement samples (koi real data nahi) — preview ke liye.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../public/pdf.js', import.meta.url), 'utf8'), ctx);
const fontBytes = readFileSync(new URL('../public/fonts/noto-pdf.ttf', import.meta.url));
const outDir = new URL('../../your_files/sabkasplit-pdf-preview/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const generatedAt = new Date('2027-01-01T13:28:00');

const cash = ctx.TKPDF.buildCashbookPdfBytes({
  book: { name: 'Sample Hospital Cashbook' },
  report: {
    from: '2026-12-30', to: '2027-01-01',
    opening_cash_paise: 100000,
    total_in_paise: 1250000, total_out_paise: 450000,
    cash_in_paise: 1000000, cash_out_paise: 300000,
    online_in_paise: 250000, online_out_paise: 150000,
    days: [
      { date: '2026-12-30', total_in_paise: 1000000, total_out_paise: 300000 },
      { date: '2026-12-31', total_in_paise: 0, total_out_paise: 0 },
      { date: '2027-01-01', total_in_paise: 250000, total_out_paise: 150000 },
    ],
    entries: [
      { entry_date: '2026-12-30', created_at: Date.parse('2026-12-30T10:15:00'),
        type: 'in', mode: 'cash', note: 'Counter collection', amount_paise: 1000000 },
      { entry_date: '2026-12-30', created_at: Date.parse('2026-12-30T16:40:00'),
        type: 'out', mode: 'cash', note: 'दवाई बिल', amount_paise: 300000 },
      { entry_date: '2027-01-01', created_at: Date.parse('2027-01-01T09:05:00'),
        type: 'in', mode: 'online', note: 'UPI collection', amount_paise: 250000 },
      { entry_date: '2027-01-01', created_at: Date.parse('2027-01-01T11:20:00'),
        type: 'out', mode: 'online', note: 'बिजली बिल', amount_paise: 150000 },
    ],
  },
  generatedAt, fontBytes,
});
writeFileSync(new URL('SabkaSplit-Cashbook-Statement-Sample.pdf', outDir), cash);

const split = ctx.TKPDF.buildListPdfBytes({
  list: { name: 'Sample Trip' }, me: { id: 'a', name: 'Ashish' },
  members: [{ id: 'a', name: 'Ashish' }, { id: 'b', name: 'Manoj' }],
  balances: [{ member_id: 'a', net_paise: 62000 }, { member_id: 'b', net_paise: -62000 }],
  payments: [{ from_id: 'b', to_id: 'a', amount_paise: 62000 }],
  settlements: [{ from_id: 'b', to_id: 'a', amount_paise: 50000,
    status: 'confirmed', created_at: Date.parse('2027-01-01T12:00:00') }],
  entries: [
    { entry_date: '2026-12-30', created_at: Date.parse('2026-12-30T20:00:00'),
      description: 'Hotel', category: 'stay', type: 'expense', payer_id: 'a',
      amount_paise: 300000,
      splits: [{ member_id: 'a', amount_paise: 150000 },
        { member_id: 'b', amount_paise: 150000 }] },
    { entry_date: '2026-12-31', created_at: Date.parse('2026-12-31T21:00:00'),
      description: 'खाना', category: 'khana', type: 'expense', payer_id: 'b',
      amount_paise: 76000,
      splits: [{ member_id: 'a', amount_paise: 38000 },
        { member_id: 'b', amount_paise: 38000 }] },
  ],
  categoryLabels: { stay: 'Stay', khana: 'Food & Drink' },
  generatedAt, fontBytes,
});
writeFileSync(new URL('SabkaSplit-Split-Statement-Sample.pdf', outDir), split);
console.log('samples written');
