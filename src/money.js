// SabkaSplit — money maths. ALL amounts are integer paise. No floats for money.
// Split rules (locked):
//  - equal:   amount split evenly; remainder paise go 1 each to the first members
//             in the order given (deterministic).
//  - shares:  proportional to share weights (e.g. 1x/2x); floor each, then
//             distribute leftover paise by largest fractional remainder,
//             ties broken by member order. Sum is always exact.
//  - exact:   caller gives exact paise per member; must sum to amount.
//  - percent: percents (may be decimal, e.g. 33.33) must sum to 100 (±0.01);
//             converted with the same largest-remainder method as shares.

export function splitEqual(amountPaise, memberIds) {
  assertAmount(amountPaise);
  if (!memberIds.length) throw new Error('Choose at least one member for the split');
  const n = memberIds.length;
  const base = Math.floor(amountPaise / n);
  let rem = amountPaise - base * n;
  return memberIds.map((id) => ({ member_id: id, amount_paise: base + (rem-- > 0 ? 1 : 0) }));
}

export function splitByWeights(amountPaise, parts) {
  // parts: [{member_id, weight}] weight > 0 (shares count or percent)
  assertAmount(amountPaise);
  const active = parts.filter((p) => p.weight > 0);
  if (!active.length) throw new Error('Choose at least one member for the split');
  const totalWeight = active.reduce((s, p) => s + p.weight, 0);
  const rows = active.map((p, i) => {
    const raw = (amountPaise * p.weight) / totalWeight;
    const floored = Math.floor(raw);
    return { member_id: p.member_id, amount_paise: floored, frac: raw - floored, order: i };
  });
  let leftover = amountPaise - rows.reduce((s, r) => s + r.amount_paise, 0);
  const byFrac = [...rows].sort((a, b) => b.frac - a.frac || a.order - b.order);
  for (let i = 0; leftover > 0; i = (i + 1) % byFrac.length) {
    byFrac[i].amount_paise += 1;
    leftover -= 1;
  }
  return rows.map(({ member_id, amount_paise }) => ({ member_id, amount_paise }));
}

export function splitExact(amountPaise, parts) {
  // parts: [{member_id, amount_paise}]
  assertAmount(amountPaise);
  const active = parts.filter((p) => p.amount_paise > 0);
  if (!active.length) throw new Error('Choose at least one member for the split');
  for (const p of active) {
    if (!Number.isInteger(p.amount_paise)) throw new Error('Exact amounts must be whole paise');
  }
  const sum = active.reduce((s, p) => s + p.amount_paise, 0);
  if (sum !== amountPaise) {
    throw new Error(`Exact amounts add up to ${sum} paise, total must be ${amountPaise} paise`);
  }
  return active.map((p) => ({ member_id: p.member_id, amount_paise: p.amount_paise }));
}

export function computeSplits(amountPaise, splitType, parts) {
  // parts: [{member_id, shares?, exact_paise?, percent?}]
  if (splitType === 'equal') return splitEqual(amountPaise, parts.map((p) => p.member_id));
  if (splitType === 'shares') {
    return splitByWeights(amountPaise, parts.map((p) => ({ member_id: p.member_id, weight: Number(p.shares) || 0 })));
  }
  if (splitType === 'percent') {
    const total = parts.reduce((s, p) => s + (Number(p.percent) || 0), 0);
    if (Math.abs(total - 100) > 0.01) throw new Error(`Percents add up to ${total}, must be 100`);
    return splitByWeights(amountPaise, parts.map((p) => ({ member_id: p.member_id, weight: Number(p.percent) || 0 })));
  }
  if (splitType === 'exact') {
    return splitExact(amountPaise, parts.map((p) => ({ member_id: p.member_id, amount_paise: p.exact_paise })));
  }
  throw new Error(`Invalid split type: ${splitType}`);
}

function assertAmount(amountPaise) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('Amount must be a positive whole number of paise');
  }
}

// Net balance per member from entries + confirmed settlements.
// Positive net = lene hain (others owe this member). Negative = dene hain.
// entry: {type: expense|income|transfer, amount_paise, payer_id, splits:[{member_id,amount_paise}]}
//   expense:  payer paid for the group   -> payer +amount, each split member -share
//   income:   payer received for group   -> payer -amount, each split member +share
//   transfer: payer gave to receiver(s)  -> payer +amount, each split member -share
// settlement: {from_id, to_id, amount_paise, status} only 'confirmed' (Settled) counts;
// disputed/cancelled/rejected/legacy pending settlements reopen or never count:
//   from paid to -> from +amount, to -amount
export function computeBalances(memberIds, entries, settlements) {
  const net = new Map(memberIds.map((id) => [id, 0]));
  const add = (id, delta) => net.set(id, (net.get(id) || 0) + delta);
  for (const e of entries) {
    if (e.type === 'income') {
      add(e.payer_id, -e.amount_paise);
      for (const s of e.splits) add(s.member_id, s.amount_paise);
    } else {
      // expense + transfer have the same balance effect
      add(e.payer_id, e.amount_paise);
      for (const s of e.splits) add(s.member_id, -s.amount_paise);
    }
  }
  for (const s of settlements) {
    if (s.status !== 'confirmed') continue;
    add(s.from_id, s.amount_paise);
    add(s.to_id, -s.amount_paise);
  }
  return memberIds.map((id) => ({ member_id: id, net_paise: net.get(id) || 0 }));
}

// Minimum-transaction settlement: greedy match biggest debtor with biggest
// creditor. Produces at most (nonzero members - 1) payments.
export function minimizeSettlements(balances) {
  const debtors = balances.filter((b) => b.net_paise < 0)
    .map((b) => ({ id: b.member_id, amt: -b.net_paise })).sort((a, b) => b.amt - a.amt);
  const creditors = balances.filter((b) => b.net_paise > 0)
    .map((b) => ({ id: b.member_id, amt: b.net_paise })).sort((a, b) => b.amt - a.amt);
  const payments = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > 0) payments.push({ from_id: debtors[i].id, to_id: creditors[j].id, amount_paise: pay });
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt === 0) i++;
    if (creditors[j].amt === 0) j++;
  }
  return payments;
}

export const CATEGORIES = [
  { key: 'khana', label: 'Food & Drink', icon: '🍽️', words: ['khana','dinner','lunch','breakfast','chai','coffee','restaurant','dhaba','pizza','burger','snack','snacks','mithai','food','nashta','paratha','biryani','thali','cafe','bakery','sweets','juice','ice cream','zomato','swiggy'] },
  { key: 'groceries', label: 'Groceries', icon: '🛒', words: ['grocery','groceries','kirana','rashan','sabzi','vegetable','phal','fruit','fruits','doodh','milk','dahi','atta','chawal','dal','masala','supermarket','provision','bigbasket','blinkit','zepto'] },
  { key: 'travel', label: 'Travel', icon: '🚗', words: ['cab','taxi','auto rickshaw','rickshaw','bus','train','flight','toll','parking','ola','uber','rapido','yatra','ticket','metro','ferry','boat','travel'] },
  { key: 'fuel', label: 'Fuel', icon: '⛽', words: ['petrol','diesel','fuel','cng','ev charging','charging','pump'] },
  { key: 'stay', label: 'Stay', icon: '🏨', words: ['hotel','stay','room','resort','homestay','dharamshala','lodge','airbnb','oyo','guest house','hostel stay'] },
  { key: 'shopping', label: 'Shopping', icon: '🛍️', words: ['shopping','kapde','clothes','blanket','kambal','shoes','joote','bazaar','market','saman','samaan','mall','electronics','mobile phone','laptop','watch','bag'] },
  { key: 'ghar', label: 'Home', icon: '🏠', words: ['ghar','home','furniture','repair','plumber','electrician','carpenter','paint','cleaning','maid','bai','cook','household','kitchen saman'] },
  { key: 'rent', label: 'Rent', icon: '🔑', words: ['rent','kiraya','kiraye','house rent','room rent','pg rent','hostel rent','maintenance rent'] },
  { key: 'bills', label: 'Bills & Utilities', icon: '💡', words: ['bijli','electricity','electric bill','bijli bill','pani bill','water bill','gas bill','lpg','cylinder','broadband','wifi','internet','mobile recharge','recharge','dth','utility','utilities'] },
  { key: 'health', label: 'Health', icon: '💊', words: ['dawai','medicine','doctor','hospital','clinic','pharmacy','medical','chemist','lab test','blood test','diagnostic','health checkup','dentist','physio'] },
  { key: 'education', label: 'Education', icon: '🎓', words: ['school','college','tuition','coaching','course','books','kitab','stationery','exam','admission','school fees','college fees','padhai','class fees'] },
  { key: 'fun', label: 'Fun', icon: '🎉', words: ['movie','film','cinema','party','fireworks','fire works','fire work','patakhe','game','games','masti','ghumna','picnic','waterfall','water fall','sightseeing','entry ticket','museum','park ticket'] },
  { key: 'gifts', label: 'Gifts', icon: '🎁', words: ['gift','gifts','tohfa','birthday gift','shagun','present'] },
  { key: 'work', label: 'Work', icon: '💼', words: ['office','work','kaam','business','client','meeting','printing','xerox','courier','delivery charges','tools','software','subscription work'] },
  { key: 'fees', label: 'Fees', icon: '💸', words: ['fees','fee','charge','charges','penalty','fine','late fee','service charge','processing fee','bank charge','gst','tax payment','challan'] },
  { key: 'other', label: 'Other', icon: '🧾', words: [] },
];
const CATEGORY_MATCH_ORDER = ['fuel','groceries','rent','bills','gifts','education','health','stay','khana','fun','travel','shopping','ghar','work','fees','other'];

export function suggestCategory(description) {
  const text = String(description || '').toLowerCase();
  for (const key of CATEGORY_MATCH_ORDER) {
    const cat = CATEGORIES.find((c) => c.key === key);
    if (cat?.words.some((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(text))) return cat.key;
  }
  return 'other';
}

// UPI payment link with the EXACT remaining amount prefilled.
// Scanning the QR / tapping the link opens the payer's UPI app with
// payee + amount already filled; payer only enters PIN.
export const validUpiId = (u) => /^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,}$/.test(String(u || '').trim());
export function upiPayLink({ upiId, name, amountPaise, note }) {
  if (!validUpiId(upiId)) return null;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return null;
  const params = new URLSearchParams({
    pa: String(upiId).trim(),
    pn: String(name || '').trim() || 'SabkaSplit',
    am: (amountPaise / 100).toFixed(2),
    cu: 'INR',
    tn: String(note || 'SabkaSplit settlement').slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}
