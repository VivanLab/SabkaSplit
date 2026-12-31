import { computeBalances } from './money.js';

// All of a user's lists + balances via SQL aggregates (v1.11.3): the home
// screen needs only per-list totals, so entries/splits/settlements are
// summed inside D1 instead of shipping every row to the Worker to group in
// JS. Response shape is IDENTICAL to before (same fields, same paise), so
// old cached clients and offline snapshots keep working; entries still load
// lazily from GET /api/lists/:id when a list is opened.
// my_net maths mirrors computeBalances exactly for the viewer:
//   expense/transfer: payer +amount, split member -share
//   income:           payer -amount, split member +share
//   confirmed settlement: from +amount, to -amount (disputed/cancelled/rejected: 0)
// Soft-deleted entries never count. Equivalence is locked by
// test/bootstrap-aggregate.test.js against computeBalances fixtures.
export async function listsWithBalances(env, userId) {
  const { results: lists } = await env.DB.prepare(
    `WITH my_lists AS (
       SELECT l.id FROM lists l JOIN list_members mine ON mine.list_id = l.id
       WHERE mine.user_id = ? AND COALESCE(l.kind, 'split') = 'split'
     ),
     entry_agg AS (
       SELECT e.list_id,
              COUNT(*) AS entry_count,
              COALESCE(SUM(CASE WHEN e.type = 'expense' THEN e.amount_paise ELSE 0 END), 0) AS total_spent_paise,
              COALESCE(SUM(CASE WHEN e.type = 'expense' AND e.payer_id = ? THEN e.amount_paise ELSE 0 END), 0) AS spent_by_me_paise,
              COALESCE(SUM(CASE WHEN e.payer_id = ?
                                THEN (CASE WHEN e.type = 'income' THEN -e.amount_paise ELSE e.amount_paise END)
                                ELSE 0 END), 0) AS payer_effect_paise
       FROM entries e
       WHERE e.deleted_at IS NULL AND e.list_id IN (SELECT id FROM my_lists)
       GROUP BY e.list_id
     ),
     split_agg AS (
       SELECT e.list_id,
              COALESCE(SUM(CASE WHEN e.type = 'income' THEN s.amount_paise ELSE -s.amount_paise END), 0) AS split_effect_paise
       FROM entry_splits s JOIN entries e ON e.id = s.entry_id
       WHERE e.deleted_at IS NULL AND s.member_id = ?
         AND e.list_id IN (SELECT id FROM my_lists)
       GROUP BY e.list_id
     ),
     settlement_agg AS (
       SELECT st.list_id,
              COALESCE(SUM(CASE WHEN st.from_id = ? THEN st.amount_paise
                                WHEN st.to_id = ? THEN -st.amount_paise
                                ELSE 0 END), 0) AS settlement_effect_paise
       FROM settlements st
       WHERE st.status = 'confirmed' AND st.list_id IN (SELECT id FROM my_lists)
       GROUP BY st.list_id
     )
     SELECT l.id, l.name, l.owner_id, l.created_at, l.icon, l.color,
            (SELECT COUNT(*) FROM list_members m2 WHERE m2.list_id = l.id) AS member_count,
            (SELECT GROUP_CONCAT(name, char(31)) FROM (
               SELECT u.name AS name FROM list_members mm JOIN users u ON u.id = mm.user_id
               WHERE mm.list_id = l.id ORDER BY mm.joined_at)) AS member_names_csv,
            (SELECT COUNT(*) FROM settlement_objections so
             WHERE so.list_id = l.id AND so.status = 'active') AS objection_count,
            (SELECT COALESCE(SUM(st.amount_paise), 0) FROM settlements st
             WHERE st.list_id = l.id AND st.status = 'disputed') AS objection_amount_paise,
            COALESCE(ea.entry_count, 0) AS entry_count,
            COALESCE(ea.total_spent_paise, 0) AS total_spent_paise,
            COALESCE(ea.spent_by_me_paise, 0) AS spent_by_me_paise,
            COALESCE(ea.payer_effect_paise, 0) + COALESCE(sa.split_effect_paise, 0)
              + COALESCE(ta.settlement_effect_paise, 0) AS my_net_paise,
            (SELECT COUNT(*) FROM chat_messages cm
              LEFT JOIN chat_reads cr ON cr.list_id = cm.list_id AND cr.user_id = ?
              LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
              WHERE cm.list_id = l.id AND cm.deleted_at IS NULL AND cm.sender_id <> ?
                AND (cm.created_at > COALESCE(cr.last_read_created_at, 0)
                  OR (cm.created_at = COALESCE(cr.last_read_created_at, 0)
                    AND cm.id > COALESCE(cr.last_read_message_id, '')))
                AND (cm.created_at > COALESCE(cc.cleared_at, 0)
                  OR (cm.created_at = COALESCE(cc.cleared_at, 0)
                    AND cm.id > COALESCE(cc.cleared_message_id, '')))) AS chat_unread_count,
            (SELECT cr2.last_read_created_at FROM chat_reads cr2
              WHERE cr2.list_id = l.id AND cr2.user_id = ?) AS chat_last_read_created_at,
            (SELECT COALESCE(mu.muted, 0) FROM chat_mutes mu WHERE mu.list_id = l.id AND mu.user_id = ?) AS chat_muted,
            (SELECT COALESCE(cc.hidden, 0) FROM chat_clears cc WHERE cc.list_id = l.id AND cc.user_id = ?) AS chat_hidden,
            lm.id AS chat_last_message_id, lm.body AS chat_last_message_body,
            lm.sender_id AS chat_last_message_sender_id,
            lm.created_at AS chat_last_message_at,
            lu.name AS chat_last_message_sender_name
     FROM lists l
     JOIN list_members mine ON mine.list_id = l.id AND mine.user_id = ? AND COALESCE(l.kind, 'split') = 'split'
     LEFT JOIN entry_agg ea ON ea.list_id = l.id
     LEFT JOIN split_agg sa ON sa.list_id = l.id
     LEFT JOIN settlement_agg ta ON ta.list_id = l.id
     LEFT JOIN chat_messages lm ON lm.id = (
       SELECT cm.id FROM chat_messages cm
       LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
       WHERE cm.list_id = l.id AND cm.deleted_at IS NULL
         AND (cm.created_at > COALESCE(cc.cleared_at, 0)
           OR (cm.created_at = COALESCE(cc.cleared_at, 0)
             AND cm.id > COALESCE(cc.cleared_message_id, '')))
       ORDER BY cm.created_at DESC, cm.id DESC LIMIT 1)
     LEFT JOIN users lu ON lu.id = lm.sender_id
     ORDER BY l.created_at DESC`)
    .bind(userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId).all();
  // Member names isi ek query me (char(31) separator): pehle dusri D1
  // query jaati thi, login/bootstrap par wahi ek round-trip bacha.
  for (const list of lists) {
    list.member_names = list.member_names_csv ? list.member_names_csv.split('\x1f') : [];
    delete list.member_names_csv;
    list.objection_count = Number(list.objection_count || 0);
    list.objection_amount_paise = Number(list.objection_amount_paise || 0);
    list.chat_unread_count = Number(list.chat_unread_count || 0);
    list.chat_last_read_created_at = Number(list.chat_last_read_created_at || 0);
    list.chat_muted = Boolean(list.chat_muted);
    list.chat_hidden = Boolean(list.chat_hidden) && !list.chat_last_message_id;
    list.chat_last_message = list.chat_last_message_id ? {
      id: list.chat_last_message_id, body: list.chat_last_message_body,
      sender_id: list.chat_last_message_sender_id,
      sender_name: list.chat_last_message_sender_name || 'Deleted user',
      created_at: list.chat_last_message_at,
    } : null;
    delete list.chat_last_message_id; delete list.chat_last_message_body;
    delete list.chat_last_message_sender_id; delete list.chat_last_message_at;
    delete list.chat_last_message_sender_name;
  }
  return lists;
}



// ---------- Cashbook ----------
// Cash book = lists.kind='cashbook' (members/invite reuse, no chat), entries
// cash_entries me. Split home/balances/activity se hamesha bahar.
export const CASH_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const validCashDate = (d) => CASH_DATE_RE.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
export function validateCashEntry(body) {
  const type = body.type;
  if (!['in', 'out'].includes(type)) return { error: 'Choose Cash IN or Cash OUT' };
  const amount_paise = body.amount_paise;
  if (!Number.isInteger(amount_paise) || amount_paise <= 0) return { error: 'Enter a valid amount' };
  if (amount_paise > 100_000_000_00) return { error: 'Amount is too large' };
  const mode = body.mode || 'cash';
  if (!['cash', 'online'].includes(mode)) return { error: 'Choose Cash or Online' };
  const note = String(body.note || '').trim().slice(0, 300);
  const entry_date = String(body.entry_date || new Date().toISOString().slice(0, 10));
  if (!validCashDate(entry_date)) return { error: 'Invalid date' };
  return { type, amount_paise, mode, note, entry_date };
}
export const cashEntryShape = (r) => ({
  id: r.id, list_id: r.list_id, type: r.type, amount_paise: Number(r.amount_paise),
  mode: r.mode, note: r.note || '', entry_date: r.entry_date,
  created_by: r.created_by, creator_name: r.creator_name || 'Deleted user',
  client_uuid: r.client_uuid || null, has_photo: Boolean(r.photo_mime),
  created_at: r.created_at, updated_at: r.updated_at,
});
export function cashSummary(entries, openingPaise, today) {
  const sum = (fn) => entries.filter(fn).reduce((a, e) => a + Number(e.amount_paise), 0);
  const totalIn = sum((e) => e.type === 'in');
  const totalOut = sum((e) => e.type === 'out');
  const cashIn = sum((e) => e.type === 'in' && e.mode === 'cash');
  const cashOut = sum((e) => e.type === 'out' && e.mode === 'cash');
  const onlineIn = totalIn - cashIn, onlineOut = totalOut - cashOut;
  const todayIn = sum((e) => e.entry_date === today && e.type === 'in');
  const todayOut = sum((e) => e.entry_date === today && e.type === 'out');
  const todayCashIn = sum((e) => e.entry_date === today && e.type === 'in' && e.mode === 'cash');
  const todayCashOut = sum((e) => e.entry_date === today && e.type === 'out' && e.mode === 'cash');
  const cashInHand = Number(openingPaise || 0) + cashIn - cashOut;
  const onlineBalance = onlineIn - onlineOut;
  return {
    opening_balance_paise: Number(openingPaise || 0),
    total_in_paise: totalIn, total_out_paise: totalOut,
    net_balance_paise: Number(openingPaise || 0) + totalIn - totalOut,
    cash_in_hand_paise: cashInHand,
    online_balance_paise: onlineBalance,
    running_balance_paise: cashInHand + onlineBalance,
    today_in_paise: todayIn, today_out_paise: todayOut,
    today_cash_in_paise: todayCashIn, today_cash_out_paise: todayCashOut,
    today_online_in_paise: todayIn - todayCashIn, today_online_out_paise: todayOut - todayCashOut,
    today_balance_paise: todayIn - todayOut,
    today_entry_count: entries.filter((e) => e.entry_date === today).length,
    entry_count: entries.length,
  };
}
export async function cashSummarySql(env, listId, openingPaise, today) {
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS entry_count,
       COALESCE(SUM(CASE WHEN type='in' THEN amount_paise ELSE 0 END),0) AS total_in_paise,
       COALESCE(SUM(CASE WHEN type='out' THEN amount_paise ELSE 0 END),0) AS total_out_paise,
       COALESCE(SUM(CASE WHEN type='in' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS cash_in_paise,
       COALESCE(SUM(CASE WHEN type='out' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS cash_out_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='in' THEN amount_paise ELSE 0 END),0) AS today_in_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='out' THEN amount_paise ELSE 0 END),0) AS today_out_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='in' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS today_cash_in_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='out' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS today_cash_out_paise,
       COALESCE(SUM(CASE WHEN entry_date=? THEN 1 ELSE 0 END),0) AS today_entry_count
     FROM cash_entries WHERE list_id=? AND deleted_at IS NULL`).bind(today, today, today, today, today, listId).first();
  const opening = Number(openingPaise || 0);
  const totalIn = Number(r?.total_in_paise || 0), totalOut = Number(r?.total_out_paise || 0);
  const cashIn = Number(r?.cash_in_paise || 0), cashOut = Number(r?.cash_out_paise || 0);
  const todayIn = Number(r?.today_in_paise || 0), todayOut = Number(r?.today_out_paise || 0);
  const todayCashIn = Number(r?.today_cash_in_paise || 0), todayCashOut = Number(r?.today_cash_out_paise || 0);
  const cashInHand = opening + cashIn - cashOut;
  const onlineBalance = (totalIn - cashIn) - (totalOut - cashOut);
  return { opening_balance_paise: opening, total_in_paise: totalIn, total_out_paise: totalOut,
    net_balance_paise: opening + totalIn - totalOut,
    cash_in_hand_paise: cashInHand,
    online_balance_paise: onlineBalance,
    running_balance_paise: cashInHand + onlineBalance,
    today_in_paise: todayIn, today_out_paise: todayOut,
    today_cash_in_paise: todayCashIn, today_cash_out_paise: todayCashOut,
    today_online_in_paise: todayIn - todayCashIn, today_online_out_paise: todayOut - todayCashOut,
    today_balance_paise: todayIn - todayOut, today_entry_count: Number(r?.today_entry_count || 0),
    entry_count: Number(r?.entry_count || 0) };
}
export async function cashDayDetailSql(env, listId, openingPaise, date) {
  const r = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN entry_date=? AND type='in' THEN amount_paise ELSE 0 END),0) AS total_in_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='out' THEN amount_paise ELSE 0 END),0) AS total_out_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='in' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS cash_in_paise,
       COALESCE(SUM(CASE WHEN entry_date=? AND type='out' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS cash_out_paise,
       COALESCE(SUM(CASE WHEN entry_date<=? AND mode='cash'
         THEN (CASE WHEN type='in' THEN amount_paise ELSE -amount_paise END) ELSE 0 END),0) AS cash_net_paise,
       COALESCE(SUM(CASE WHEN entry_date<=? AND mode='online'
         THEN (CASE WHEN type='in' THEN amount_paise ELSE -amount_paise END) ELSE 0 END),0) AS online_net_paise,
       COALESCE(SUM(CASE WHEN entry_date=? THEN 1 ELSE 0 END),0) AS entry_count
     FROM cash_entries WHERE list_id=? AND deleted_at IS NULL`)
    .bind(date, date, date, date, date, date, date, listId).first();
  const totalIn = Number(r?.total_in_paise || 0), totalOut = Number(r?.total_out_paise || 0);
  const cashIn = Number(r?.cash_in_paise || 0), cashOut = Number(r?.cash_out_paise || 0);
  // Opening balance cash hai (existing summary logic); running = us date ke
  // end tak ke saare entries, future-dated entries isme nahi aate.
  const cashInHand = Number(openingPaise || 0) + Number(r?.cash_net_paise || 0);
  const onlineBalance = Number(r?.online_net_paise || 0);
  return { date, total_in_paise: totalIn, total_out_paise: totalOut,
    net_balance_paise: totalIn - totalOut,
    cash_in_paise: cashIn, cash_out_paise: cashOut,
    online_in_paise: totalIn - cashIn, online_out_paise: totalOut - cashOut,
    cash_in_hand_paise: cashInHand, online_balance_paise: onlineBalance,
    running_balance_paise: cashInHand + onlineBalance,
    entry_count: Number(r?.entry_count || 0) };
}
const cashLike = (q) => '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
function cashFilterSql({ q = '', date = '' } = {}) {
  const where = ['ce.list_id = ?', 'ce.deleted_at IS NULL'];
  const params = [];
  if (date) { where.push('ce.entry_date = ?'); params.push(date); }
  if (q) {
    where.push(`(LOWER(ce.note) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(u.name,'')) LIKE ? ESCAPE '\\'
      OR CAST(ce.amount_paise / 100.0 AS TEXT) LIKE ? ESCAPE '\\')`);
    const like = cashLike(q); params.push(like, like, like);
  }
  return { where: where.join(' AND '), params };
}
export async function cashEntriesPage(env, listId, { limit = 60, cursor = '', q = '', date = '' } = {}) {
  const size = Math.min(200, Math.max(1, Number(limit) || 60));
  const f = cashFilterSql({ q, date });
  const params = [listId, ...f.params];
  let cursorSql = '';
  const parts = String(cursor || '').split('|');
  if (parts.length === 3 && validCashDate(parts[0]) && Number.isFinite(Number(parts[1])) && parts[2]) {
    cursorSql = ` AND (ce.entry_date < ? OR (ce.entry_date = ? AND ce.created_at < ?)
      OR (ce.entry_date = ? AND ce.created_at = ? AND ce.id < ?))`;
    params.push(parts[0], parts[0], Number(parts[1]), parts[0], Number(parts[1]), parts[2]);
  }
  const { results } = await env.DB.prepare(
    `SELECT ce.*, u.name AS creator_name, p.mime AS photo_mime
     FROM cash_entries ce LEFT JOIN users u ON u.id = ce.created_by
     LEFT JOIN cash_entry_photos p ON p.entry_id = ce.id
     WHERE ${f.where}${cursorSql}
     ORDER BY ce.entry_date DESC, ce.created_at DESC, ce.id DESC LIMIT ?`)
    .bind(...params, size + 1).all();
  const hasMore = results.length > size;
  const page = hasMore ? results.slice(0, size) : results;
  const entries = page.map(cashEntryShape);
  const dates = [...new Set(entries.map((e) => e.entry_date))];
  let dayTotals = {};
  if (dates.length) {
    const df = cashFilterSql({ q, date });
    const ph = dates.map(() => '?').join(',');
    const grouped = await env.DB.prepare(
      `SELECT ce.entry_date AS date,
         COALESCE(SUM(CASE WHEN ce.type='in' THEN ce.amount_paise ELSE 0 END),0) AS total_in_paise,
         COALESCE(SUM(CASE WHEN ce.type='out' THEN ce.amount_paise ELSE 0 END),0) AS total_out_paise,
         COUNT(*) AS entry_count
       FROM cash_entries ce LEFT JOIN users u ON u.id = ce.created_by
       WHERE ${df.where} AND ce.entry_date IN (${ph}) GROUP BY ce.entry_date`)
      .bind(listId, ...df.params, ...dates).all();
    dayTotals = Object.fromEntries(grouped.results.map((d) => [d.date, {
      total_in_paise: Number(d.total_in_paise || 0), total_out_paise: Number(d.total_out_paise || 0),
      entry_count: Number(d.entry_count || 0) }]));
  }
  const last = entries[entries.length - 1];
  return { entries, day_totals: dayTotals, has_more: hasMore,
    next_cursor: hasMore && last ? `${last.entry_date}|${last.created_at}|${last.id}` : null };
}
export async function cashReportSql(env, listId, openingPaise, from, to, includeEntries = false) {
  const [before, grouped, rows] = await Promise.all([
    env.DB.prepare(`SELECT COALESCE(SUM(CASE WHEN type='in' THEN amount_paise ELSE -amount_paise END),0) AS net,
        COALESCE(SUM(CASE WHEN mode='cash' THEN (CASE WHEN type='in' THEN amount_paise ELSE -amount_paise END) ELSE 0 END),0) AS cash_net,
        COALESCE(SUM(CASE WHEN mode='online' THEN (CASE WHEN type='in' THEN amount_paise ELSE -amount_paise END) ELSE 0 END),0) AS online_net
      FROM cash_entries WHERE list_id=? AND deleted_at IS NULL AND entry_date < ?`).bind(listId, from).first(),
    env.DB.prepare(`SELECT entry_date AS date,
        COALESCE(SUM(CASE WHEN type='in' THEN amount_paise ELSE 0 END),0) AS total_in_paise,
        COALESCE(SUM(CASE WHEN type='out' THEN amount_paise ELSE 0 END),0) AS total_out_paise,
        COALESCE(SUM(CASE WHEN type='in' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS cash_in_paise,
        COALESCE(SUM(CASE WHEN type='out' AND mode='cash' THEN amount_paise ELSE 0 END),0) AS cash_out_paise,
        COUNT(*) AS entry_count
      FROM cash_entries WHERE list_id=? AND deleted_at IS NULL AND entry_date BETWEEN ? AND ?
      GROUP BY entry_date ORDER BY entry_date ASC`).bind(listId, from, to).all(),
    includeEntries ? env.DB.prepare(
      `SELECT ce.*, u.name AS creator_name, p.mime AS photo_mime FROM cash_entries ce
       LEFT JOIN users u ON u.id=ce.created_by LEFT JOIN cash_entry_photos p ON p.entry_id=ce.id
       WHERE ce.list_id=? AND ce.deleted_at IS NULL AND ce.entry_date BETWEEN ? AND ?
       ORDER BY ce.entry_date DESC, ce.created_at DESC, ce.id DESC`).bind(listId, from, to).all()
      : Promise.resolve({ results: [] }),
  ]);
  const opening = Number(openingPaise || 0) + Number(before?.net || 0);
  // Opening balance cash hai; range se pehle ke Cash/Online net alag rakhe,
  // taaki report sheet ka Running Balance (as of `to`) reconcile kare.
  const openingCash = Number(openingPaise || 0) + Number(before?.cash_net || 0);
  const openingOnline = Number(before?.online_net || 0);
  let running = opening, totalIn = 0, totalOut = 0, entryCount = 0, cashIn = 0, cashOut = 0;
  const days = grouped.results.map((d) => {
    const tin = Number(d.total_in_paise || 0), tout = Number(d.total_out_paise || 0);
    const cin = Number(d.cash_in_paise || 0), cout = Number(d.cash_out_paise || 0);
    totalIn += tin; totalOut += tout; entryCount += Number(d.entry_count || 0);
    cashIn += cin; cashOut += cout;
    running += tin - tout;
    return { date: d.date, total_in_paise: tin, total_out_paise: tout,
      cash_in_paise: cin, cash_out_paise: cout,
      online_in_paise: tin - cin, online_out_paise: tout - cout,
      entry_count: Number(d.entry_count || 0), balance_paise: tin - tout, running_balance_paise: running };
  }).reverse();
  const cashInHand = openingCash + cashIn - cashOut;
  const onlineBalance = openingOnline + (totalIn - cashIn) - (totalOut - cashOut);
  return { from, to, opening_balance_paise: opening, total_in_paise: totalIn,
    total_out_paise: totalOut, net_balance_paise: totalIn - totalOut,
    cash_in_paise: cashIn, cash_out_paise: cashOut,
    online_in_paise: totalIn - cashIn, online_out_paise: totalOut - cashOut,
    opening_cash_paise: openingCash, opening_online_paise: openingOnline,
    cash_in_hand_paise: cashInHand, online_balance_paise: onlineBalance,
    running_balance_paise: cashInHand + onlineBalance,
    closing_balance_paise: opening + totalIn - totalOut, entry_count: entryCount,
    days, entries: rows.results.map(cashEntryShape) };
}
export async function cashEntries(env, listId) {
  const { results } = await env.DB.prepare(
    `SELECT ce.*, u.name AS creator_name, p.mime AS photo_mime
     FROM cash_entries ce LEFT JOIN users u ON u.id = ce.created_by
     LEFT JOIN cash_entry_photos p ON p.entry_id = ce.id
     WHERE ce.list_id = ? AND ce.deleted_at IS NULL
     ORDER BY ce.entry_date DESC, ce.created_at DESC, ce.id DESC`).bind(listId).all();
  return results.map(cashEntryShape);
}
export async function cashBooks(env, userId, today) {
  const { results } = await env.DB.prepare(
    `SELECT l.id, l.name, l.owner_id, l.invite_token, l.invite_expires_at, l.icon, l.color, l.created_at,
            l.opening_balance_paise,
            (SELECT COUNT(*) FROM list_members m2 WHERE m2.list_id = l.id) AS member_count,
            (SELECT GROUP_CONCAT(name, char(31)) FROM (
               SELECT u.name AS name FROM list_members mm JOIN users u ON u.id = mm.user_id
               WHERE mm.list_id = l.id ORDER BY mm.joined_at)) AS member_names_csv,
            COALESCE(SUM(CASE WHEN ce.type='in' THEN ce.amount_paise ELSE 0 END),0) AS total_in_paise,
            COALESCE(SUM(CASE WHEN ce.type='out' THEN ce.amount_paise ELSE 0 END),0) AS total_out_paise,
            COALESCE(SUM(CASE WHEN ce.type='in' AND ce.mode='cash' THEN ce.amount_paise ELSE 0 END),0) AS cash_in_paise,
            COALESCE(SUM(CASE WHEN ce.type='out' AND ce.mode='cash' THEN ce.amount_paise ELSE 0 END),0) AS cash_out_paise,
            COALESCE(SUM(CASE WHEN ce.entry_date=? AND ce.type='in' THEN ce.amount_paise ELSE 0 END),0) AS today_in_paise,
            COALESCE(SUM(CASE WHEN ce.entry_date=? AND ce.type='out' THEN ce.amount_paise ELSE 0 END),0) AS today_out_paise,
            COUNT(ce.id) AS entry_count
     FROM lists l
     JOIN list_members mine ON mine.list_id=l.id AND mine.user_id=?
     LEFT JOIN cash_entries ce ON ce.list_id=l.id AND ce.deleted_at IS NULL
     WHERE COALESCE(l.kind,'split')='cashbook'
     GROUP BY l.id ORDER BY l.created_at DESC`)
    .bind(today, today, userId).all();
  return results.map((b) => {
    const opening = Number(b.opening_balance_paise || 0);
    return {
      id: b.id, name: b.name, owner_id: b.owner_id, invite_token: b.invite_token, invite_expires_at: b.invite_expires_at || null,
      icon: b.icon || '📒', color: b.color || '#1769c2', kind: 'cashbook',
      opening_balance_paise: opening, member_count: Number(b.member_count || 0),
      member_names: b.member_names_csv ? b.member_names_csv.split('\x1f') : [],
      total_in_paise: Number(b.total_in_paise || 0), total_out_paise: Number(b.total_out_paise || 0),
      net_balance_paise: opening + Number(b.total_in_paise || 0) - Number(b.total_out_paise || 0),
      cash_in_hand_paise: opening + Number(b.cash_in_paise || 0) - Number(b.cash_out_paise || 0),
      today_in_paise: Number(b.today_in_paise || 0), today_out_paise: Number(b.today_out_paise || 0),
      today_balance_paise: Number(b.today_in_paise || 0) - Number(b.today_out_paise || 0),
      entry_count: Number(b.entry_count || 0),
      created_at: b.created_at,
    };
  });
}
export const cashPhotoInsert = (env, entryId, listId, photo, userId, t) => env.DB.prepare(
  `INSERT INTO cash_entry_photos (entry_id, list_id, mime, byte_size, width, height, data, created_by, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(entry_id) DO UPDATE SET list_id=excluded.list_id, mime=excluded.mime,
     byte_size=excluded.byte_size, width=excluded.width, height=excluded.height,
     data=excluded.data, created_by=excluded.created_by, created_at=excluded.created_at`)
  .bind(entryId, listId, photo.mime, photo.bytes.length, photo.width, photo.height, photo.bytes, userId, t);
export function cashReport(entries, openingPaise, from, to) {
  const rows = entries.filter((e) => e.entry_date >= from && e.entry_date <= to);
  const before = entries.filter((e) => e.entry_date < from);
  const opening = Number(openingPaise || 0)
    + before.reduce((a, e) => a + (e.type === 'in' ? e.amount_paise : -e.amount_paise), 0);
  const byDay = new Map();
  for (const e of rows) {
    if (!byDay.has(e.entry_date)) byDay.set(e.entry_date, { date: e.entry_date, total_in_paise: 0, total_out_paise: 0, cash_in_paise: 0, cash_out_paise: 0, entry_count: 0 });
    const d = byDay.get(e.entry_date);
    if (e.type === 'in') d.total_in_paise += e.amount_paise; else d.total_out_paise += e.amount_paise;
    if (e.mode === 'cash') { if (e.type === 'in') d.cash_in_paise += e.amount_paise; else d.cash_out_paise += e.amount_paise; }
    d.entry_count++;
  }
  let running = opening;
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
    running += d.total_in_paise - d.total_out_paise;
    return { ...d, online_in_paise: d.total_in_paise - d.cash_in_paise,
      online_out_paise: d.total_out_paise - d.cash_out_paise,
      balance_paise: d.total_in_paise - d.total_out_paise, running_balance_paise: running };
  });
  const sum = (fn) => rows.filter(fn).reduce((a, e) => a + e.amount_paise, 0);
  const totalIn = sum((e) => e.type === 'in'), totalOut = sum((e) => e.type === 'out');
  const cashIn = sum((e) => e.type === 'in' && e.mode === 'cash');
  const cashOut = sum((e) => e.type === 'out' && e.mode === 'cash');
  const netOf = (list, mode) => list.filter((e) => e.mode === mode)
    .reduce((a, e) => a + (e.type === 'in' ? e.amount_paise : -e.amount_paise), 0);
  const openingCash = Number(openingPaise || 0) + netOf(before, 'cash');
  const openingOnline = netOf(before, 'online');
  const cashInHand = openingCash + cashIn - cashOut;
  const onlineBalance = openingOnline + (totalIn - cashIn) - (totalOut - cashOut);
  return {
    from, to, opening_balance_paise: opening,
    total_in_paise: totalIn, total_out_paise: totalOut,
    net_balance_paise: totalIn - totalOut,
    cash_in_paise: cashIn, cash_out_paise: cashOut,
    online_in_paise: totalIn - cashIn, online_out_paise: totalOut - cashOut,
    opening_cash_paise: openingCash, opening_online_paise: openingOnline,
    cash_in_hand_paise: cashInHand, online_balance_paise: onlineBalance,
    running_balance_paise: cashInHand + onlineBalance,
    closing_balance_paise: opening + totalIn - totalOut,
    entry_count: rows.length, days: days.reverse(), entries: rows,
  };
}

