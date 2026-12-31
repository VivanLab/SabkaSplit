import { bad, json, now, rateLimit, uid } from './core.js';
import { computeBalances } from './money.js';
import { pushSettlementEvent, queuePush } from './push.js';
import { listEntries } from './users.js';

// Settlement objection flow (ss-v1.12.68 local):
// - Any list member can mark a suggested payment settled immediately.
// - Only status='confirmed' counts in balances. A disputed settlement is
//   therefore reopened in balances while its audit row/history remain.
// - Cancelled/rejected settlements never count. A corrected settlement is a
//   new confirmed row linked to the cancelled disputed row it replaces.
export const OBJECTION_REASONS = {
  payment_not_received: 'Payment not received',
  wrong_amount: 'Wrong amount',
  wrong_person: 'Wrong person',
  other: 'Other',
};
export const OBJECTION_NOTE_MAX = 300;

const rupees = (paise) => `₹${(Number(paise || 0) / 100).toFixed(2)}`;
const uniqueIds = (ids) => [...new Set((ids || []).filter(Boolean))];

export function settlementPushRecipients(event, settlement, actorId, objections = []) {
  const s = settlement || {};
  const objectorIds = (objections || []).map((o) => o.objector_id);
  let ids;
  if (event === 'marked') ids = [s.from_id, s.to_id];
  else if (event === 'objection') ids = [s.marked_by_id, s.from_id, s.to_id];
  else ids = [s.marked_by_id, s.from_id, s.to_id, ...objectorIds,
    s.corrected_from_id, s.corrected_to_id, s.corrected_marked_by_id];
  return uniqueIds(ids).filter((id) => id !== actorId);
}

function objectionShape(row) {
  return {
    id: row.id,
    settlement_id: row.settlement_id,
    list_id: row.list_id,
    objector_id: row.objector_id,
    objector_name: row.objector_name || 'Deleted user',
    reason: row.reason,
    reason_label: OBJECTION_REASONS[row.reason] || 'Other',
    note: row.note || '',
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    withdrawn_at: row.withdrawn_at || null,
    resolved_at: row.resolved_at || null,
    resolved_by_id: row.resolved_by_id || null,
    resolved_by_name: row.resolved_by_name || null,
  };
}

export function settlementShape(row, objections = [], meId = null) {
  const active = objections.filter((o) => o.status === 'active');
  const effectiveStatus = row.status === 'confirmed' ? 'settled'
    : row.status === 'disputed' ? 'objection_raised'
      : row.status === 'paid' ? 'pending_confirmation'
        : row.status;
  const canResolve = row.status === 'disputed' && Boolean(meId)
    && [row.marked_by_id, row.from_id, row.to_id].includes(meId);
  return {
    ...row,
    amount_paise: Number(row.amount_paise),
    marked_by_id: row.marked_by_id || null,
    imported: Boolean(row.import_batch_id),
    effective_status: effectiveStatus,
    status_label: effectiveStatus === 'settled' ? 'Settled'
      : effectiveStatus === 'objection_raised' ? 'Objection raised'
        : effectiveStatus === 'cancelled' ? 'Cancelled / reopened'
          : effectiveStatus === 'rejected' ? 'Not received'
            : 'Pending confirmation',
    objections,
    active_objections: active,
    active_objection_count: active.length,
    my_objection: active.find((o) => o.objector_id === meId) || null,
    can_object: Boolean(meId) && row.status === 'confirmed' && row.marked_by_id !== meId
      && !active.some((o) => o.objector_id === meId),
    can_resolve: canResolve,
  };
}

async function fetchObjections(env, listId, settlementId = null) {
  const where = settlementId
    ? 'o.list_id = ? AND o.settlement_id = ?'
    : 'o.list_id = ?';
  const params = settlementId ? [listId, settlementId] : [listId];
  const { results } = await env.DB.prepare(
    `SELECT o.*, ou.name AS objector_name, ru.name AS resolved_by_name
     FROM settlement_objections o
     LEFT JOIN users ou ON ou.id = o.objector_id
     LEFT JOIN users ru ON ru.id = o.resolved_by_id
     WHERE ${where}
     ORDER BY o.created_at ASC, o.id ASC`).bind(...params).all();
  return results.map(objectionShape);
}

export async function listSettlements(env, listId, meId = null) {
  // One query for list detail: settlements + their objections as JSON, so
  // adding objections does not add a round-trip to every list open.
  const { results } = await env.DB.prepare(
    `SELECT s.*,
       json_group_array(CASE WHEN o.id IS NULL THEN NULL ELSE json_object(
         'id', o.id, 'settlement_id', o.settlement_id, 'list_id', o.list_id,
         'objector_id', o.objector_id, 'objector_name', ou.name,
         'reason', o.reason, 'note', o.note, 'status', o.status,
         'created_at', o.created_at, 'updated_at', o.updated_at,
         'withdrawn_at', o.withdrawn_at, 'resolved_at', o.resolved_at,
         'resolved_by_id', o.resolved_by_id, 'resolved_by_name', ru.name
       ) END) AS objections_json
     FROM settlements s
     LEFT JOIN settlement_objections o ON o.settlement_id = s.id
     LEFT JOIN users ou ON ou.id = o.objector_id
     LEFT JOIN users ru ON ru.id = o.resolved_by_id
     WHERE s.list_id = ?
     GROUP BY s.id
     ORDER BY s.created_at DESC, s.id DESC`).bind(listId).all();
  return results.map((row) => {
    const { objections_json, ...settlement } = row;
    let objections = [];
    try { objections = JSON.parse(objections_json || '[]').filter(Boolean); } catch { objections = []; }
    objections = objections.map(objectionShape)
      .sort((a, b) => a.created_at - b.created_at || String(a.id).localeCompare(String(b.id)));
    return settlementShape(settlement, objections, meId);
  });
}

export async function fetchSettlement(env, listId, settlementId, meId = null) {
  const [row, objections] = await Promise.all([
    env.DB.prepare('SELECT * FROM settlements WHERE id = ? AND list_id = ?')
      .bind(settlementId, listId).first(),
    fetchObjections(env, listId, settlementId),
  ]);
  return row ? settlementShape(row, objections, meId) : null;
}

function historyStatement(env, {
  listId, actorId, action, summary, createdAt, settlementId = null, objectionId = null,
  existsSettlementId = null, existsObjectionId = null,
}) {
  const values = [uid(), listId, actorId, action, summary, createdAt, settlementId, objectionId];
  if (!existsSettlementId && !existsObjectionId) {
    return env.DB.prepare(
      `INSERT INTO history
         (id, list_id, actor_id, action, summary, created_at, settlement_id, objection_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(...values);
  }
  const guard = existsSettlementId
    ? 'EXISTS (SELECT 1 FROM settlements WHERE id = ? AND list_id = ?)'
    : 'EXISTS (SELECT 1 FROM settlement_objections WHERE id = ? AND list_id = ?)';
  return env.DB.prepare(
    `INSERT INTO history
       (id, list_id, actor_id, action, summary, created_at, settlement_id, objection_id)
     SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`)
    .bind(...values, existsSettlementId || existsObjectionId, listId);
}

async function settlementCap(env, listId, members, fromId, toId) {
  const [entries, { results: settlements }] = await Promise.all([
    listEntries(env, listId),
    env.DB.prepare('SELECT * FROM settlements WHERE list_id = ?').bind(listId).all(),
  ]);
  const balances = computeBalances(members.map((m) => m.id), entries, settlements);
  const fromNet = balances.find((b) => b.member_id === fromId)?.net_paise || 0;
  const toNet = balances.find((b) => b.member_id === toId)?.net_paise || 0;
  // Legacy paid rows should not exist after migration 0022. If one is ever
  // seen before migration, reserve it so a new mark cannot overpay.
  const pendingFrom = settlements
    .filter((s) => s.status === 'paid' && s.from_id === fromId)
    .reduce((sum, s) => sum + Number(s.amount_paise), 0);
  const pendingTo = settlements
    .filter((s) => s.status === 'paid' && s.to_id === toId)
    .reduce((sum, s) => sum + Number(s.amount_paise), 0);
  return Math.max(0, Math.min(-fromNet - pendingFrom, toNet - pendingTo));
}

function netSql(userId, listId) {
  return {
    sql: `(
      (SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN -amount_paise
                                ELSE amount_paise END), 0)
       FROM entries
       WHERE list_id = ? AND deleted_at IS NULL AND payer_id = ?)
      +
      (SELECT COALESCE(SUM(CASE WHEN e.type = 'income' THEN s.amount_paise
                                ELSE -s.amount_paise END), 0)
       FROM entry_splits s JOIN entries e ON e.id = s.entry_id
       WHERE e.list_id = ? AND e.deleted_at IS NULL AND s.member_id = ?)
      +
      (SELECT COALESCE(SUM(CASE WHEN from_id = ? THEN amount_paise
                                WHEN to_id = ? THEN -amount_paise
                                ELSE 0 END), 0)
       FROM settlements
       WHERE list_id = ? AND status = 'confirmed')
    )`,
    params: [listId, userId, listId, userId, userId, userId, listId],
  };
}

function conditionalSettlementInsert(env, {
  id, listId, fromId, toId, amountPaise, markedById, clientUuid,
  replacesSettlementId, createdAt,
}) {
  const fromNet = netSql(fromId, listId);
  const toNet = netSql(toId, listId);
  const capSql = `MIN(
    -${fromNet.sql} - (SELECT COALESCE(SUM(amount_paise), 0) FROM settlements
                       WHERE list_id = ? AND status = 'paid' AND from_id = ?),
    ${toNet.sql} - (SELECT COALESCE(SUM(amount_paise), 0) FROM settlements
                    WHERE list_id = ? AND status = 'paid' AND to_id = ?))`;
  const capParams = [
    ...fromNet.params, listId, fromId,
    ...toNet.params, listId, toId,
  ];
  const replacesGuard = replacesSettlementId
    ? `AND EXISTS (SELECT 1 FROM settlements
                   WHERE id = ? AND list_id = ? AND status = 'disputed')`
    : '';
  return env.DB.prepare(
    `INSERT INTO settlements
       (id, list_id, from_id, to_id, amount_paise, status, created_at,
        confirmed_at, marked_by_id, client_uuid, settled_at,
        replaces_settlement_id, updated_at)
     SELECT ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?, ?
     WHERE ? <= ${capSql} ${replacesGuard}`)
    .bind(id, listId, fromId, toId, amountPaise, createdAt, createdAt,
      markedById, clientUuid, createdAt, replacesSettlementId, createdAt,
      amountPaise, ...capParams,
      ...(replacesSettlementId ? [replacesSettlementId, listId] : []));
}

function parseObjectionBody(body) {
  const reason = String(body.reason || '');
  if (!OBJECTION_REASONS[reason]) return { error: 'Choose an objection reason' };
  const note = String(body.note || '').trim();
  if (note.length > OBJECTION_NOTE_MAX) {
    return { error: `Note is too long (maximum ${OBJECTION_NOTE_MAX} characters)` };
  }
  return { reason, note };
}

export async function handleSettlementRoutes({
  env, ctx, sub, method, body, me, list, members, memberIds, nameOf,
}) {
  const listId = list.id;
  const notify = (event, settlement, objections, bodyText, tagId = settlement.id) => {
    const recipientIds = settlementPushRecipients(event, settlement, me.id, objections);
    if (!recipientIds.length) return;
    queuePush(ctx, pushSettlementEvent(env, {
      listId,
      listName: list.name,
      recipientIds,
      title: list.name,
      body: bodyText,
      tag: `settlement-${tagId}`,
    }));
  };

  if (sub === '/settlements' && method === 'POST') {
    const fromId = String(body.from_id || '');
    const toId = String(body.to_id || '');
    const amountPaise = body.amount_paise;
    const replacesId = body.replaces_settlement_id
      ? String(body.replaces_settlement_id) : null;
    const clientUuid = body.client_uuid ? String(body.client_uuid) : null;
    if (!memberIds.has(fromId) || !memberIds.has(toId) || fromId === toId) {
      return bad('Invalid member');
    }
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) return bad('Enter a valid amount');
    if (amountPaise > 100_000_000_00) return bad('Amount is too large');
    if (clientUuid && !/^[A-Za-z0-9-]{8,80}$/.test(clientUuid)) {
      return bad('Invalid client_uuid');
    }
    if (clientUuid) {
      const dup = await env.DB.prepare('SELECT * FROM settlements WHERE client_uuid = ?')
        .bind(clientUuid).first();
      if (dup) {
        if (dup.list_id === listId && dup.marked_by_id === me.id
          && dup.from_id === fromId && dup.to_id === toId
          && Number(dup.amount_paise) === amountPaise
          && (dup.replaces_settlement_id || null) === replacesId) {
          return json({
            ok: true, deduped: true, settlement_id: dup.id,
            settlement: await fetchSettlement(env, listId, dup.id, me.id),
          });
        }
        return bad('This payment mark belongs to another payment or user', 409);
      }
    }
    if (!(await rateLimit(env, `settlement-mark:${me.id}:${listId}`, 60, 60 * 60 * 1000))) {
      return bad('Too many payment marks. Try again in an hour.', 429);
    }

    let replaced = null;
    if (replacesId) {
      replaced = await fetchSettlement(env, listId, replacesId, me.id);
      if (!replaced) return bad('Disputed settlement not found', 404);
      if (replaced.status !== 'disputed') {
        return bad('Only a settlement with an active objection can be corrected', 409);
      }
      if (![replaced.marked_by_id, replaced.from_id, replaced.to_id].includes(me.id)) {
        return bad('Only the person who marked it, the payer or the receiver can mark a corrected payment', 403);
      }
    }

    if (!replaced) {
      const disputedSamePair = await env.DB.prepare(
        `SELECT id FROM settlements
         WHERE list_id = ? AND status = 'disputed'
           AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
         LIMIT 1`).bind(listId, fromId, toId, toId, fromId).first();
      if (disputedSamePair) {
        return bad('An objection is active for a payment between these members. Open that payment and resolve it, or mark a corrected payment from its detail, so the same money is not counted twice.', 409);
      }
    }
    const cap = await settlementCap(env, listId, members, fromId, toId);
    if (amountPaise > cap) {
      return bad(cap > 0
        ? `That is more than the balance left. You can mark at most ${rupees(cap)} settled from ${nameOf(fromId)} to ${nameOf(toId)}.`
        : `Nothing is left to settle from ${nameOf(fromId)} to ${nameOf(toId)} in this list.`, 409);
    }

    const id = uid();
    const t = now();
    const summary = replaced
      ? `${me.name} marked a corrected payment: ${nameOf(fromId)} → ${nameOf(toId)} ${rupees(amountPaise)} settled`
      : `${me.name} marked ${nameOf(fromId)} → ${nameOf(toId)} ${rupees(amountPaise)} as settled`;
    const statements = [
      conditionalSettlementInsert(env, {
        id, listId, fromId, toId, amountPaise, markedById: me.id,
        clientUuid, replacesSettlementId: replacesId, createdAt: t,
      }),
    ];
    if (replaced) {
      statements.push(
        env.DB.prepare(
          `UPDATE settlements
           SET status = 'cancelled', cancelled_at = ?, cancelled_by_id = ?,
               cancellation_reason = 'corrected', updated_at = ?
           WHERE id = ? AND list_id = ? AND status = 'disputed'
             AND EXISTS (SELECT 1 FROM settlements WHERE id = ? AND list_id = ?)`)
          .bind(t, me.id, t, replaced.id, listId, id, listId),
        env.DB.prepare(
          `UPDATE settlement_objections
           SET status = 'resolved_corrected', resolved_at = ?,
               resolved_by_id = ?, updated_at = ?
           WHERE settlement_id = ? AND list_id = ? AND status = 'active'
             AND EXISTS (SELECT 1 FROM settlements
                         WHERE id = ? AND status = 'cancelled' AND cancelled_at = ?)`)
          .bind(t, me.id, t, replaced.id, listId, replaced.id, t),
      );
    }
    statements.push(historyStatement(env, {
      listId, actorId: me.id,
      action: replaced ? 'settlement_corrected' : 'settlement_marked',
      summary, createdAt: t, settlementId: id, existsSettlementId: id,
    }));

    try {
      await env.DB.batch(statements);
    } catch (err) {
      if (clientUuid && /unique|constraint/i.test(err.message || '')) {
        const dup = await env.DB.prepare('SELECT * FROM settlements WHERE client_uuid = ?')
          .bind(clientUuid).first();
        if (dup && dup.list_id === listId && dup.marked_by_id === me.id) {
          return json({
            ok: true, deduped: true, settlement_id: dup.id,
            settlement: await fetchSettlement(env, listId, dup.id, me.id),
          });
        }
      }
      throw err;
    }
    const settlement = await fetchSettlement(env, listId, id, me.id);
    if (!settlement) {
      const freshCap = await settlementCap(env, listId, members, fromId, toId);
      return bad(freshCap > 0
        ? `That is more than the balance left. You can mark at most ${rupees(freshCap)} settled from ${nameOf(fromId)} to ${nameOf(toId)}.`
        : `Nothing is left to settle from ${nameOf(fromId)} to ${nameOf(toId)} in this list.`, 409);
    }
    if (replaced) {
      const involved = {
        ...replaced,
        corrected_from_id: fromId,
        corrected_to_id: toId,
        corrected_marked_by_id: me.id,
      };
      notify('corrected', involved, replaced.active_objections,
        `${me.name} marked a corrected payment of ${rupees(amountPaise)} from ${nameOf(fromId)} to ${nameOf(toId)} in ${list.name}. The disputed payment is cancelled.`,
        replaced.id);
    } else {
      notify('marked', settlement, [],
        `${me.name} marked ${rupees(amountPaise)} from ${nameOf(fromId)} to ${nameOf(toId)} as settled in ${list.name}.`);
    }
    return json({ ok: true, settlement_id: id, settlement }, 201);
  }

  const detailMatch = sub.match(/^\/settlements\/([A-Za-z0-9-]+)$/);
  if (detailMatch && method === 'GET') {
    const settlement = await fetchSettlement(env, listId, detailMatch[1], me.id);
    if (!settlement) return bad('Settlement not found', 404);
    const { results: history } = await env.DB.prepare(
      `SELECT h.*, u.name AS actor_name, u.username AS actor_username
       FROM history h LEFT JOIN users u ON u.id = h.actor_id
       WHERE h.list_id = ? AND (h.settlement_id = ? OR h.settlement_id = ?)
       ORDER BY h.created_at ASC, h.id ASC`)
      .bind(listId, settlement.id, settlement.replaces_settlement_id || '').all();
    return json({ settlement, members, history });
  }

  const legacyMatch = sub.match(/^\/settlements\/([A-Za-z0-9-]+)\/(confirm|reject)$/);
  if (legacyMatch && method === 'POST') {
    const settlement = await fetchSettlement(env, listId, legacyMatch[1], me.id);
    if (!settlement) return bad('Settlement not found', 404);
    if (legacyMatch[2] === 'confirm' && settlement.status === 'confirmed') {
      return json({ ok: true, already_settled: true, settlement });
    }
    return bad('Payments now settle immediately. Refresh the app and raise an objection if this payment is wrong.', 409);
  }

  const objectionCreateMatch = sub.match(/^\/settlements\/([A-Za-z0-9-]+)\/objections$/);
  if (objectionCreateMatch && method === 'POST') {
    const parsed = parseObjectionBody(body);
    if (parsed.error) return bad(parsed.error);
    const settlement = await fetchSettlement(env, listId, objectionCreateMatch[1], me.id);
    if (!settlement) return bad('Settlement not found', 404);
    if (settlement.marked_by_id === me.id) {
      return bad('You marked this payment settled, so you cannot object to your own mark', 403);
    }
    if (!['confirmed', 'disputed'].includes(settlement.status)) {
      return bad('This settlement is already cancelled or reopened', 409);
    }
    if (settlement.my_objection) {
      return bad('You already have an active objection on this payment. Edit or withdraw it instead.', 409);
    }
    if (!(await rateLimit(env, `settlement-objection:${me.id}:${listId}`, 60, 60 * 60 * 1000))) {
      return bad('Too many objections. Try again in an hour.', 429);
    }
    const objectionId = uid();
    const t = now();
    const summary = `${me.name} raised an objection: ${nameOf(settlement.from_id)} → ${nameOf(settlement.to_id)} ${rupees(settlement.amount_paise)} · ${OBJECTION_REASONS[parsed.reason]}`;
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO settlement_objections
             (id, settlement_id, list_id, objector_id, reason, note, status,
              created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, 'active', ?, ?
           WHERE EXISTS (SELECT 1 FROM settlements
                         WHERE id = ? AND list_id = ?
                           AND status IN ('confirmed', 'disputed')
                           AND COALESCE(marked_by_id, '') <> ?)
             AND NOT EXISTS (SELECT 1 FROM settlement_objections
                             WHERE settlement_id = ? AND objector_id = ?
                               AND status = 'active')`)
          .bind(objectionId, settlement.id, listId, me.id, parsed.reason,
            parsed.note, t, t, settlement.id, listId, me.id, settlement.id, me.id),
        env.DB.prepare(
          `UPDATE settlements SET status = 'disputed', updated_at = ?
           WHERE id = ? AND list_id = ? AND status IN ('confirmed', 'disputed')
             AND EXISTS (SELECT 1 FROM settlement_objections WHERE id = ?)`)
          .bind(t, settlement.id, listId, objectionId),
        historyStatement(env, {
          listId, actorId: me.id, action: 'settlement_objection',
          summary, createdAt: t, settlementId: settlement.id,
          objectionId, existsObjectionId: objectionId,
        }),
      ]);
    } catch (err) {
      if (/unique|constraint/i.test(err.message || '')) {
        return bad('You already have an active objection on this payment. Edit or withdraw it instead.', 409);
      }
      throw err;
    }
    const updated = await fetchSettlement(env, listId, settlement.id, me.id);
    if (!updated?.my_objection) {
      return bad('This settlement changed just now. Refresh and try again.', 409);
    }
    notify('objection', updated, updated.active_objections,
      `${me.name} raised an objection (${OBJECTION_REASONS[parsed.reason]}) on ${rupees(settlement.amount_paise)} from ${nameOf(settlement.from_id)} to ${nameOf(settlement.to_id)} in ${list.name}. The amount is reopened.`);
    return json({ ok: true, settlement: updated, objection: updated.my_objection }, 201);
  }

  const objectionMatch = sub.match(
    /^\/settlements\/([A-Za-z0-9-]+)\/objections\/([A-Za-z0-9-]+)(\/withdraw)?$/);
  if (objectionMatch && (method === 'PATCH' || method === 'POST')) {
    const settlement = await fetchSettlement(env, listId, objectionMatch[1], me.id);
    if (!settlement) return bad('Settlement not found', 404);
    const objection = settlement.objections.find((o) => o.id === objectionMatch[2]);
    if (!objection) return bad('Objection not found', 404);
    if (objection.objector_id !== me.id) {
      return bad('Only the person who raised this objection can change it', 403);
    }
    if (objection.status !== 'active') return bad('This objection is no longer active', 409);

    if (method === 'PATCH' && !objectionMatch[3]) {
      const parsed = parseObjectionBody(body);
      if (parsed.error) return bad(parsed.error);
      const t = now();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE settlement_objections
           SET reason = ?, note = ?, updated_at = ?
           WHERE id = ? AND settlement_id = ? AND objector_id = ? AND status = 'active'`)
          .bind(parsed.reason, parsed.note, t, objection.id, settlement.id, me.id),
        historyStatement(env, {
          listId, actorId: me.id, action: 'settlement_objection_edited',
          summary: `${me.name} updated their objection: ${nameOf(settlement.from_id)} → ${nameOf(settlement.to_id)} ${rupees(settlement.amount_paise)} · ${OBJECTION_REASONS[parsed.reason]}`,
          createdAt: t, settlementId: settlement.id, objectionId: objection.id,
        }),
      ]);
      const updated = await fetchSettlement(env, listId, settlement.id, me.id);
      return json({ ok: true, settlement: updated, objection: updated.my_objection });
    }

    if (method === 'POST' && objectionMatch[3] === '/withdraw') {
      const t = now();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE settlement_objections
           SET status = 'withdrawn', withdrawn_at = ?, updated_at = ?
           WHERE id = ? AND settlement_id = ? AND objector_id = ? AND status = 'active'`)
          .bind(t, t, objection.id, settlement.id, me.id),
        env.DB.prepare(
          `UPDATE settlements SET status = 'confirmed', updated_at = ?
           WHERE id = ? AND list_id = ? AND status = 'disputed'
             AND NOT EXISTS (SELECT 1 FROM settlement_objections
                             WHERE settlement_id = ? AND status = 'active')`)
          .bind(t, settlement.id, listId, settlement.id),
        historyStatement(env, {
          listId, actorId: me.id, action: 'settlement_objection_withdrawn',
          summary: `${me.name} withdrew their objection: ${nameOf(settlement.from_id)} → ${nameOf(settlement.to_id)} ${rupees(settlement.amount_paise)}`,
          createdAt: t, settlementId: settlement.id, objectionId: objection.id,
        }),
      ]);
      const updated = await fetchSettlement(env, listId, settlement.id, me.id);
      notify('withdrawn', settlement, settlement.active_objections,
        `${me.name} withdrew their objection on ${rupees(settlement.amount_paise)} from ${nameOf(settlement.from_id)} to ${nameOf(settlement.to_id)} in ${list.name}.${updated.status === 'confirmed' ? ' The payment is settled again.' : ' Another objection is still active.'}`);
      return json({ ok: true, settlement: updated });
    }
  }

  const acceptMatch = sub.match(/^\/settlements\/([A-Za-z0-9-]+)\/accept-objection$/);
  if (acceptMatch && method === 'POST') {
    const settlement = await fetchSettlement(env, listId, acceptMatch[1], me.id);
    if (!settlement) return bad('Settlement not found', 404);
    if (settlement.status !== 'disputed') {
      return bad('This settlement does not have an active objection', 409);
    }
    if (![settlement.marked_by_id, settlement.from_id, settlement.to_id].includes(me.id)) {
      return bad('Only the person who marked it, the payer or the receiver can accept the objection', 403);
    }
    const t = now();
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE settlements
         SET status = 'cancelled', cancelled_at = ?, cancelled_by_id = ?,
             cancellation_reason = 'accepted_objection', updated_at = ?
         WHERE id = ? AND list_id = ? AND status = 'disputed'`)
        .bind(t, me.id, t, settlement.id, listId),
      env.DB.prepare(
        `UPDATE settlement_objections
         SET status = 'resolved_accepted', resolved_at = ?,
             resolved_by_id = ?, updated_at = ?
         WHERE settlement_id = ? AND list_id = ? AND status = 'active'
           AND EXISTS (SELECT 1 FROM settlements
                       WHERE id = ? AND status = 'cancelled' AND cancelled_at = ?)`)
        .bind(t, me.id, t, settlement.id, listId, settlement.id, t),
      historyStatement(env, {
        listId, actorId: me.id, action: 'settlement_objection_accepted',
        summary: `${me.name} accepted the objection and reopened ${nameOf(settlement.from_id)} → ${nameOf(settlement.to_id)} ${rupees(settlement.amount_paise)}`,
        createdAt: t, settlementId: settlement.id,
      }),
    ]);
    const updated = await fetchSettlement(env, listId, settlement.id, me.id);
    if (updated.status !== 'cancelled') {
      return bad('This settlement changed just now. Refresh and try again.', 409);
    }
    notify('accepted', settlement, settlement.active_objections,
      `${me.name} accepted the objection in ${list.name}. ${rupees(settlement.amount_paise)} from ${nameOf(settlement.from_id)} to ${nameOf(settlement.to_id)} is due again.`);
    return json({ ok: true, settlement: updated });
  }

  return null;
}
