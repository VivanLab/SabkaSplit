// SabkaSplit Activity timeline helpers: purani history summary text ko
// (English + purani Hinglish dono) saaf structured row me badalta hai —
// actor ka display name (username kabhi nahi), chhota title, amount,
// status, diff. Browser (window.TKActivity) aur Node tests dono me chalta hai.
(function (root, factory) {
  const api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKActivity = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function (root) {
  'use strict';

  const AMT = '₹([\\d,]+(?:\\.\\d{1,2})?)';
  const toPaise = (s) => Math.round(parseFloat(String(s).replace(/,/g, '')) * 100) || 0;
  const fmtRs = (paise) => '₹' + (Math.abs(paise) / 100).toLocaleString('en-IN',
    { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

  // "ashish_kumar1" jaisa username-naam dikhana nahi hai — insaan wala
  // naam banao (underscore -> space, aakhir ke ank hatao, Title Case).
  function prettifyName(name) {
    const n = String(name || '').trim();
    if (!n) return '';
    if (/^[a-z0-9_]+$/.test(n) && /[_0-9]/.test(n)) {
      return n.replace(/\d+$/, '').split('_').filter(Boolean)
        .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || n;
    }
    return n;
  }

  const Names = root && root.TKNames;
  function initials(name) {
    if (Names) return Names.initials(name);
    return String(name || '?').trim().split(/\s+/).slice(0, 2)
      .map((w) => w[0]).join('').toUpperCase() || '?';
  }
  function displayFirstName(name) {
    return Names ? Names.displayFirstName(name) : String(name || '').trim().split(/\s+/)[0] || '';
  }

  // Members se naam/username -> member map. Viewer hamesha "You".
  function nameResolver(members, meId) {
    const byId = new Map(), byKey = new Map();
    for (const m of members || []) {
      byId.set(m.id, m);
      if (m.name) byKey.set(String(m.name).trim().toLowerCase(), m);
      if (m.username) byKey.set(String(m.username).trim().toLowerCase(), m);
    }
    const memberOf = (raw) => byKey.get(String(raw || '').trim().toLowerCase()) || null;
    // Kisi bhi raw naam/username ko display naam me: You / member name /
    // prettified fallback. Username seedha kabhi nahi dikhta.
    const display = (raw, id) => {
      const m = (id && byId.get(id)) || memberOf(raw);
      if (m) return m.id === meId ? 'You' : prettifyName(m.name || m.username);
      if (id && id === meId) return 'You';
      return prettifyName(raw);
    };
    return { byId, memberOf, display };
  }

  const KIND = {
    entry_create: { icon: '➕', tone: 'add' },
    entry_update: { icon: '✏️', tone: 'edit' },
    entry_delete: { icon: '🗑️', tone: 'del' },
    settlement_paid: { icon: '💸', tone: 'pay' },
    settlement_confirm: { icon: '💸', tone: 'pay' },
    settlement_reject: { icon: '💸', tone: 'del' },
    settlement_marked: { icon: '💸', tone: 'pay' },
    settlement_auto_settled: { icon: '💸', tone: 'pay' },
    settlement_objection: { icon: '!', tone: 'del' },
    settlement_objection_edited: { icon: '!', tone: 'edit' },
    settlement_objection_withdrawn: { icon: '↩', tone: 'pay' },
    settlement_objection_accepted: { icon: '↩', tone: 'del' },
    settlement_corrected: { icon: '✓', tone: 'pay' },
    member_join: { icon: '👥', tone: 'member' },
    member_leave: { icon: '👥', tone: 'member' },
    list_create: { icon: '📋', tone: 'list' },
  };

  // Summary text parse — naye English aur purane Hinglish dono format.
  function parseSummary(summary) {
    const s = String(summary || '').trim();
    let m;
    if ((m = s.match(new RegExp(`^(.+?) (?:added|ne joda): (.+) ${AMT} \\((expense|income|transfer), (?:paid by|received by) (.+?)\\)$`)))
      || (m = s.match(new RegExp(`^(.+?) ne joda: (.+) ${AMT} \\((expense|income|transfer), (.+?) ne diye\\)$`)))) {
      return { kind: 'entry_create', actor: m[1], desc: m[2], amountPaise: toPaise(m[3]), type: m[4], payer: m[5] };
    }
    if ((m = s.match(new RegExp(`^(.+?) (?:changed|ne badla): (.+) ${AMT} → (.+) ${AMT}$`)))) {
      return { kind: 'entry_update', actor: m[1], oldDesc: m[2], oldPaise: toPaise(m[3]), desc: m[4], amountPaise: toPaise(m[5]) };
    }
    if ((m = s.match(new RegExp(`^(.+?) (?:deleted|ne hataya): (.+) ${AMT}$`)))) {
      return { kind: 'entry_delete', actor: m[1], desc: m[2], amountPaise: toPaise(m[3]) };
    }
    if ((m = s.match(new RegExp(`^(.+?) marked ${AMT} paid to (.+?) \\(confirmation pending\\)$`)))
      || (m = s.match(new RegExp(`^(.+?) ne (.+?) ko ${AMT} de diye \\(confirm baki\\)$`)))) {
      // Dusre format me groups ulta hain: actor, to, amount
      return m.length === 4 && s.includes(' de diye ')
        ? { kind: 'settlement_paid', actor: m[1], from: m[1], to: m[2], amountPaise: toPaise(m[3]), status: 'pending' }
        : { kind: 'settlement_paid', actor: m[1], from: m[1], to: m[3], amountPaise: toPaise(m[2]), status: 'pending' };
    }
    if ((m = s.match(new RegExp(`^(.+?) confirmed receiving ${AMT} from (.+)$`)))) {
      return { kind: 'settlement_confirm', actor: m[1], to: m[1], from: m[3], amountPaise: toPaise(m[2]), status: 'confirmed' };
    }
    if ((m = s.match(new RegExp(`^(.+?) ne (.+?) ke ${AMT} milne ki pushti ki$`)))) {
      return { kind: 'settlement_confirm', actor: m[1], to: m[1], from: m[2], amountPaise: toPaise(m[3]), status: 'confirmed' };
    }
    if ((m = s.match(new RegExp(`^(.+?) reported not receiving ${AMT} from (.+)$`)))) {
      return { kind: 'settlement_reject', actor: m[1], to: m[1], from: m[3], amountPaise: toPaise(m[2]), status: 'not received' };
    }
    if ((m = s.match(new RegExp(`^(.+?) ne (.+?) ke ${AMT} nahi mile bataya$`)))) {
      return { kind: 'settlement_reject', actor: m[1], to: m[1], from: m[2], amountPaise: toPaise(m[3]), status: 'not received' };
    }
    if ((m = s.match(new RegExp(`^(.+?) marked a corrected payment: (.+?) → (.+?) ${AMT} settled$`)))) {
      return { kind: 'settlement_corrected', actor: m[1], from: m[2], to: m[3], amountPaise: toPaise(m[4]), status: 'settled' };
    }
    if ((m = s.match(new RegExp(`^(.+?) marked (.+?) → (.+?) ${AMT} as settled(?: automatically)?$`)))) {
      return { kind: 'settlement_marked', actor: m[1], from: m[2], to: m[3], amountPaise: toPaise(m[4]), status: 'settled' };
    }
    if ((m = s.match(new RegExp(`^(.+?) raised an objection: (.+?) → (.+?) ${AMT} · (.+)$`)))) {
      return { kind: 'settlement_objection', actor: m[1], from: m[2], to: m[3], amountPaise: toPaise(m[4]), status: 'objection', reason: m[5] };
    }
    if ((m = s.match(new RegExp(`^(.+?) updated their objection: (.+?) → (.+?) ${AMT} · (.+)$`)))) {
      return { kind: 'settlement_objection_edited', actor: m[1], from: m[2], to: m[3], amountPaise: toPaise(m[4]), status: 'objection', reason: m[5] };
    }
    if ((m = s.match(new RegExp(`^(.+?) withdrew their objection: (.+?) → (.+?) ${AMT}$`)))) {
      return { kind: 'settlement_objection_withdrawn', actor: m[1], from: m[2], to: m[3], amountPaise: toPaise(m[4]), status: 'withdrawn' };
    }
    if ((m = s.match(new RegExp(`^(.+?) accepted the objection and reopened (.+?) → (.+?) ${AMT}$`)))) {
      return { kind: 'settlement_objection_accepted', actor: m[1], from: m[2], to: m[3], amountPaise: toPaise(m[4]), status: 'cancelled' };
    }
    if ((m = s.match(/^(.+?) (?:created the list|ne list banayi): (.+)$/))) {
      return { kind: 'list_create', actor: m[1], desc: m[2] };
    }
    if ((m = s.match(/^(.+?) added (.+?) to the list$/))) {
      return { kind: 'member_join', actor: m[1], target: m[2] };
    }
    if ((m = s.match(/^(.+?) (?:joined the list|list me jud gaye)$/))) {
      return { kind: 'member_join', actor: m[1] };
    }
    if ((m = s.match(/^(.+?) left the list$/))) {
      return { kind: 'member_leave', actor: m[1] };
    }
    return { kind: 'other', actor: '', desc: s };
  }

  // Ek history row -> sundar timeline row ka data.
  // h: {action, summary, actor_id, actor_name, created_at}
  // ctx: {members, meId, meName, entries}
  function activityRow(h, ctx) {
    const { members = [], meId = null, meName = '', entries = [] } = ctx || {};
    const R = nameResolver(members, meId);
    const p = parseSummary(h.summary);
    const kind = KIND[h.action] ? h.action : p.kind;
    const meta = KIND[kind] || { icon: '🕘', tone: 'member' };
    const actorMember = R.byId.get(h.actor_id) || R.memberOf(p.actor);
    const actorIsYou = !!meId && (h.actor_id === meId || actorMember?.id === meId);
    const actor = actorIsYou ? 'You'
      : R.display(h.actor_name || p.actor, h.actor_id) || 'Someone';
    const avatarName = prettifyName(actorIsYou ? (meName || actor) : actor);
    const first = (n) => n === 'You' ? 'You' : displayFirstName(n);
    const actorShort = first(actor);

    let title = '', sub = '', amountPaise = p.amountPaise ?? null, status = p.status || null;
    const matchEntry = (desc, paise) => entries.find((e) =>
      !e.deleted_at && e.description === desc && (paise == null || e.amount_paise === paise)) || null;
    let entry = null, category = null;

    if (kind === 'entry_create') {
      title = `${actorShort} added ${p.desc}`;
      entry = matchEntry(p.desc, p.amountPaise);
      category = entry?.category || null;
      const payer = R.display(p.payer);
      const bits = [];
      if (p.type && p.type !== 'expense') bits.push(p.type);
      if (payer && payer !== actor) bits.push(`paid by ${payer === 'You' ? 'you' : first(payer)}`);
      sub = bits.join(' · ');
    } else if (kind === 'entry_update') {
      title = `${actorShort} changed ${p.desc}`;
      entry = matchEntry(p.desc, p.amountPaise);
      category = entry?.category || null;
      if (p.oldDesc === p.desc && p.oldPaise !== p.amountPaise) {
        sub = `${p.desc} ${fmtRs(p.oldPaise)} → ${fmtRs(p.amountPaise)}`;
      } else if (p.oldDesc !== p.desc && p.oldPaise === p.amountPaise) {
        sub = `“${p.oldDesc}” → “${p.desc}”`;
      } else if (p.oldDesc !== p.desc) {
        sub = `${p.oldDesc} ${fmtRs(p.oldPaise)} → ${p.desc} ${fmtRs(p.amountPaise)}`;
      } else {
        sub = 'edited details';
      }
    } else if (kind === 'entry_delete') {
      title = `${actorShort} deleted ${p.desc}`;
    } else if (kind.startsWith('settlement_')) {
      const from = first(R.display(p.from)), to = first(R.display(p.to));
      if (kind === 'settlement_objection' || kind === 'settlement_objection_edited') {
        title = `${actorShort} raised an objection`;
        sub = `${from} → ${to}${p.reason ? ` · ${p.reason}` : ''}`;
      } else if (kind === 'settlement_objection_withdrawn') {
        title = `${actorShort} withdrew an objection`;
        sub = `${from} → ${to}`;
      } else if (kind === 'settlement_objection_accepted') {
        title = `${actorShort} accepted the objection`;
        sub = `${from} → ${to} · amount reopened`;
      } else if (kind === 'settlement_corrected') {
        title = `${actorShort} marked a corrected payment`;
        sub = `${from} → ${to} · Settled`;
      } else {
        title = to === 'You' ? `${from} paid you`
          : from === 'You' ? `You paid ${to}`
          : `${from} paid ${to}`;
        sub = actor ? `Marked by ${actor === 'You' ? 'you' : actorShort}` : '';
      }
      // Current settlement status wins over the historical row status, so
      // an old Settled row shows Objection raised after someone objects.
      if (h.settlement_status === 'disputed') status = 'objection';
      else if (h.settlement_status === 'confirmed') status = 'settled';
      else if (h.settlement_status === 'cancelled') status = 'cancelled';
      if (h.settlement_amount_paise != null) amountPaise = h.settlement_amount_paise;
    } else if (kind === 'list_create') {
      title = `${actorShort} created ${p.desc}`;
      amountPaise = null;
    } else if (kind === 'member_join') {
      title = p.target ? `${actorShort} added ${first(R.display(p.target))}` : `${actorShort} joined`;
      sub = p.target ? 'joined the list' : 'joined the list';
      amountPaise = null;
    } else if (kind === 'member_leave') {
      title = `${actorShort} left`;
      sub = 'left the list';
      amountPaise = null;
    } else {
      title = p.desc || 'Activity';
      amountPaise = null;
    }

    return {
      kind, icon: meta.icon, tone: meta.tone, actor, actorIsYou,
      avatarInitials: initials(avatarName), title, sub, status,
      amountPaise, category, entryId: entry?.id || null,
      deleted: kind === 'entry_delete',
    };
  }

  // "just now / 5m ago / 2h ago / 11:04 PM" (purane din par sirf time,
  // kyunki din ka heading upar hota hai).
  function relativeTime(ts, nowMs) {
    const t = Number(ts), now = nowMs ?? Date.now();
    const diff = now - t;
    if (!Number.isFinite(t)) return '';
    if (diff < 60_000) return 'just now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    const d = new Date(t), n = new Date(now);
    const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    if (sameDay && diff < 12 * 3_600_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  }

  function dayLabel(ts, nowMs) {
    const d = new Date(Number(ts)), now = new Date(nowMs ?? Date.now());
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(now) - start(d)) / 86_400_000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // Rows (created_at desc) ko din ke groups me — heading kabhi nahi tutta.
  function groupByDay(rows, nowMs) {
    const groups = [];
    for (const r of rows || []) {
      const label = dayLabel(r.created_at, nowMs);
      if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
      groups[groups.length - 1].items.push(r);
    }
    return groups;
  }

  return { parseSummary, activityRow, relativeTime, dayLabel, groupByDay, prettifyName, initials, displayFirstName, fmtRs };
});
