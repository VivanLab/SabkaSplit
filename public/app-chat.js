'use strict';
// ---------- PER-LIST CHAT + IN-APP NOTIFICATIONS (ss-v1.12.44 local) ----------
// Polling adaptive: chat khuli + visible = 5s; warna badge 30s (unread ho)
// ya 60s (na ho), sirf app visible + online. Background me poll band.
let chatPollTimer = null;
let chatBadgeTimer = null;
let chatPollCount = 0;
const chatSeenBannerIds = new Set();
// Instant chat open: last messages per list cached on-device (user-scoped),
// rendered immediately; fresh messages merge in the background.
const chatCacheByList = {};
function loadChatCache(listId) {
  if (chatCacheByList[listId]) return chatCacheByList[listId];
  try {
    const raw = JSON.parse(localStorage.getItem('tk-chat-cache') || '{}');
    const entry = raw[listId];
    if (entry && entry.user_id === state.me?.id && Array.isArray(entry.messages)) {
      chatCacheByList[listId] = entry.messages.slice(-50);
      return chatCacheByList[listId];
    }
  } catch {}
  return [];
}
function saveChatCache(listId) {
  if (state.chat.listId !== listId || !state.me) return;
  const messages = state.chat.messages.filter((m) => !m.pending).slice(-50);
  chatCacheByList[listId] = messages;
  try {
    const raw = JSON.parse(localStorage.getItem('tk-chat-cache') || '{}');
    raw[listId] = { user_id: state.me.id, messages };
    localStorage.setItem('tk-chat-cache', JSON.stringify(raw));
  } catch {}
}
function clearChatCache() {
  for (const k of Object.keys(chatCacheByList)) delete chatCacheByList[k];
  try { localStorage.removeItem('tk-chat-cache'); } catch {}
}
const chatUnreadTotal = () => (state.lists || [])
  .reduce((sum, l) => sum + (l.chat_muted || l.chat_hidden ? 0 : Number(l.chat_unread_count || 0)), 0);
const dmUnreadTotal = () => (state.friends?.friends || [])
  .reduce((sum, u) => sum + (u.dm_muted || u.dm_hidden ? 0 : Number(u.dm_unread_count || 0)), 0);
const isDmChat = () => String(state.chat.listId || '').startsWith('dm:');
const dmFriendIdFromChat = () => isDmChat() ? state.chat.listId.slice(3) : null;
function dmSummaryForFriend(friendId) {
  const u = (state.friends?.friends || []).find((x) => x.id === friendId);
  return { friend_id: friendId, unread_count: Number(u?.dm_unread_count || 0),
    last_read_created_at: Number(u?.dm_last_read_created_at || 0),
    muted: Boolean(u?.dm_muted), hidden: Boolean(u?.dm_hidden), last_message: u?.dm_last_message || null };
}
function applyDmSummary(summary) {
  if (!summary?.friend_id) return;
  const u = (state.friends?.friends || []).find((x) => x.id === summary.friend_id);
  if (u) {
    u.dm_unread_count = Number(summary.unread_count || 0);
    u.dm_last_read_created_at = Number(summary.last_read_created_at || 0);
    u.dm_last_message = summary.last_message || null;
    if (summary.muted !== undefined) u.dm_muted = Boolean(summary.muted);
    if (summary.hidden !== undefined) u.dm_hidden = Boolean(summary.hidden);
  }
  if (state.chat.listId === 'dm:' + summary.friend_id && summary.muted !== undefined) state.chat.muted = Boolean(summary.muted);
  if (state.chat.listId === 'dm:' + summary.friend_id && summary.hidden !== undefined) state.chat.hidden = Boolean(summary.hidden);
  if (state.chat.listId === 'dm:' + summary.friend_id && summary.pinned_message !== undefined) state.chat.pinned = summary.pinned_message;
  if (state.chat.listId === 'dm:' + summary.friend_id
    && summary.seen_up_to_created_at !== undefined) {
    state.chat.seenUpTo = Math.max(state.chat.seenUpTo || 0,
      Number(summary.seen_up_to_created_at || 0));
  }
}
const chatBadgeHtml = (count, cls = '') => count
  ? `<span class="chat-badge ${cls}" aria-label="${count} unread messages">${count > 99 ? '99+' : count}</span>` : '';
function chatSummaryForList(listId) {
  const l = (state.lists || []).find((x) => x.id === listId);
  if (l) return {
    unread_count: Number(l.chat_unread_count || 0),
    last_read_created_at: Number(l.chat_last_read_created_at || 0),
    muted: Boolean(l.chat_muted), hidden: Boolean(l.chat_hidden), last_message: l.chat_last_message || null,
  };
  if (state.list?.list?.id === listId) return state.list.chat || { unread_count: 0, last_message: null };
  return { unread_count: 0, last_read_created_at: 0, last_message: null };
}
function applyChatSummary(listId, summary) {
  if (!summary) return;
  const l = (state.lists || []).find((x) => x.id === listId);
  if (l) {
    l.chat_unread_count = Number(summary.unread_count || 0);
    l.chat_last_read_created_at = Number(summary.last_read_created_at || 0);
    l.chat_last_message = summary.last_message || null;
    if (summary.muted !== undefined) l.chat_muted = Boolean(summary.muted);
    if (summary.hidden !== undefined) l.chat_hidden = Boolean(summary.hidden);
  }
  if (state.list?.list?.id === listId) state.list.chat = summary;
  if (state.listCache?.[listId]) state.listCache[listId].chat = summary;
  if (state.chat.listId === listId && summary.muted !== undefined) state.chat.muted = Boolean(summary.muted);
  if (state.chat.listId === listId && summary.hidden !== undefined) state.chat.hidden = Boolean(summary.hidden);
  if (state.chat.listId === listId && summary.pinned_message !== undefined) state.chat.pinned = summary.pinned_message;
  if (state.chat.listId === listId && summary.seen_up_to_created_at !== undefined) {
    state.chat.seenUpTo = Math.max(state.chat.seenUpTo || 0,
      Number(summary.seen_up_to_created_at || 0));
  }
}
function initChatBannerCursor() {
  const latest = Math.max(0, ...(state.lists || [])
    .map((l) => Number(l.chat_last_message?.created_at || 0)),
    ...(state.friends?.friends || []).map((u) => Number(u.dm_last_message?.created_at || 0)));
  state.chatBannerCursor = Math.max(state.chatBannerCursor || 0, latest);
}
function mergeChatMessages(listId, incoming) {
  if (!incoming?.length) return false;
  if (state.chat.listId !== listId) return false;
  const byId = new Map(state.chat.messages.map((m) => [m.id, m]));
  const byClient = new Map(state.chat.messages.filter((m) => m.client_uuid)
    .map((m) => [m.client_uuid, m]));
  let changed = false;
  for (const m of incoming) {
    const old = byId.get(m.id) || (m.client_uuid ? byClient.get(m.client_uuid) : null);
    if (!old || JSON.stringify(old) !== JSON.stringify(m)) changed = true;
    if (old && old.id !== m.id) byId.delete(old.id);
    byId.set(m.id, m);
  }
  state.chat.messages = [...byId.values()]
    .sort((a, b) => a.created_at - b.created_at || String(a.id).localeCompare(String(b.id)));
  saveChatCache(listId);
  return changed;
}
async function markChatReadClient(listId) {
  const last = state.chat.listId === listId
    ? [...state.chat.messages].reverse().find((m) => !m.pending) : null;
  const dmFriendId = String(listId).startsWith('dm:') ? listId.slice(3) : null;
  if (dmFriendId) {
    applyDmSummary({ ...dmSummaryForFriend(dmFriendId), unread_count: 0,
      last_read_created_at: last?.created_at || Date.now() });
  } else {
    applyChatSummary(listId, { ...chatSummaryForList(listId), unread_count: 0,
      last_read_created_at: last?.created_at || Date.now() });
  }
  if (!isOnline()) return;
  try {
    const data = await api(dmFriendId
      ? `/api/friends/${dmFriendId}/messages/read`
      : `/api/lists/${listId}/messages/read`, {
      method: 'POST', body: last ? { message_id: last.id } : {},
    });
    if (dmFriendId) applyDmSummary(data.dm); else applyChatSummary(listId, data.chat);
  } catch {}
}
async function loadChatMessages(listId, { older = false, after = false } = {}) {
  if (state.chat.listId !== listId) {
    const cached = loadChatCache(listId);
    state.chat = { listId, messages: cached, loading: !cached.length, error: '', hasMore: cached.length >= 30, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false };
  }
  if (!older && !after && state.chat.messages.length) after = true;
  if (!older && !after) state.chat.loading = true;
  state.chat.error = '';
  const first = state.chat.messages[0];
  const last = [...state.chat.messages].reverse().find((m) => !m.pending);
  const qs = new URLSearchParams({ limit: older ? '50' : '30' });
  if (older && first) {
    qs.set('before_created_at', first.created_at); qs.set('before_id', first.id);
  } else if (after && last) {
    qs.set('after_created_at', last.created_at); qs.set('after_id', last.id);
  }
  try {
    const dmFriendId = String(listId).startsWith('dm:') ? listId.slice(3) : null;
    const data = await api(dmFriendId
      ? `/api/friends/${dmFriendId}/messages?${qs}`
      : `/api/lists/${listId}/messages?${qs}`, { fresh: true });
    const changed = mergeChatMessages(listId, data.messages || []);
    if (!older && !after) state.chat.hasMore = Boolean(data.has_more);
    else if (after && state.chat.messages.length >= 30) state.chat.hasMore = true;
    if (older) state.chat.hasMore = Boolean(data.has_more);
    if (dmFriendId) applyDmSummary(data.dm); else applyChatSummary(listId, data.chat);
    state.chat.loading = false;
    if ((state.tab === 'list' && state.listTab === 'chat' && state.list?.list?.id === listId)
      || (state.tab === 'dm' && dmFriendIdFromChat() === dmFriendId)) {
      drawChatMessages({ scrollBottom: !older });
      await markChatReadClient(listId);
      updateChatBadgesDom();
    }
    return changed;
  } catch (e) {
    state.chat.loading = false;
    state.chat.error = e.message || 'Could not load messages';
    if ((state.tab === 'list' && state.listTab === 'chat') || state.tab === 'dm') drawChatMessages();
    throw e;
  }
}
async function openChat(listId) {
  if (safeChatLocked()) {
    state.chatLockPending = { type: 'list', listId };
    state.tab = 'list'; state.listTab = 'chat'; state.menuOpen = false;
    render(); return;
  }
  if (!state.list || state.list.list.id !== listId) await openList(listId, { listTab: 'chat' });
  state.tab = 'list'; state.listTab = 'chat'; state.menuOpen = false;
  if (state.chat.listId !== listId) {
    const cached = loadChatCache(listId);
    state.chat = { listId, messages: cached, loading: !cached.length, error: '', hasMore: cached.length >= 30, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false };
  }
  render();
  scheduleChatPolling();
  if ((state.lists || []).find((l) => l.id === listId)?.chat_hidden) {
    try { const data = await api(`/api/lists/${listId}/messages/unhide`, { method: 'POST', body: {} });
      applyChatSummary(listId, data.chat); } catch {}
  }
  await loadChatMessages(listId).catch(() => {});
}
async function openDm(friend) {
  if (!friend?.id) return;
  if (safeChatLocked()) {
    state.chatLockPending = { type: 'dm', friend };
    state.dmFriend = friend; state.tab = 'dm'; state.menuOpen = false;
    render(); return;
  }
  state.dmFriend = friend;
  state.tab = 'dm'; state.menuOpen = false;
  const chatId = 'dm:' + friend.id;
  if (state.chat.listId !== chatId) {
    const cached = loadChatCache(chatId);
    state.chat = { listId: chatId, messages: cached, loading: !cached.length,
      error: '', hasMore: cached.length >= 30, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false };
  }
  render();
  scheduleChatPolling();
  if (friend.dm_hidden) {
    try { const data = await api(`/api/friends/${friend.id}/messages/unhide`, { method: 'POST', body: {} });
      applyDmSummary(data.dm); friend.dm_hidden = false; } catch {}
  }
  await loadChatMessages(chatId).catch(() => {});
}
function chatTime(ts) {
  return new Date(Number(ts)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}
function chatPendingForList(listId) {
  return (state.chatPending || []).filter((x) => x.list_id === listId
    && (!x.user_id || x.user_id === state.me?.id));
}
function chatCardHtml(m) {
  const x = m.payload || {};
  if (m.kind === 'expense') {
    return `<button type="button" class="chat-card expense-card" data-chat-card="${esc(m.id)}">
      <span class="chat-card-icon">${CAT_ICON[x.category] || '🧾'}</span>
      <span class="chat-card-main"><small>Expense · ${esc(x.list_name || 'List')}</small>
        <b>${esc(x.description || 'Expense')}</b>
        <span>Paid by ${esc(x.payer_name || 'Member')} · ${esc(x.entry_date || '')}</span></span>
      <strong>${rsExact(x.amount_paise || 0)}</strong></button>`;
  }
  if (m.kind === 'payment_request') {
    return `<button type="button" class="chat-card payment-card" data-chat-card="${esc(m.id)}">
      <span class="chat-card-icon">💸</span>
      <span class="chat-card-main"><small>Payment request${x.list_name ? ' · ' + esc(x.list_name) : ''}</small>
        <b>${esc(x.target_name || 'Member')}, please pay ${rsExact(x.amount_paise || 0)}</b>
        <span>${esc(x.note || 'Tap to open Settle up')}</span></span>
      <strong>${rsExact(x.amount_paise || 0)}</strong></button>`;
  }
  return esc(m.body).replace(/\n/g, '<br>');
}
function chatMessageHtml(m, d) {
  const mine = m.sender_id === state.me.id;
  const pending = Boolean(m.pending);
  const reactions = (m.reactions || []).map((r) =>
    `<button type="button" class="chat-reaction ${r.mine ? 'mine' : ''}"
      data-chat-reaction="${esc(m.id)}" data-emoji="${esc(r.emoji)}"
      aria-label="${esc(r.emoji)} reaction, ${r.count}">${esc(r.emoji)} ${r.count}</button>`).join('');
  return `<div class="chat-row ${mine ? 'mine' : 'theirs'}" data-chat-row="${esc(m.id)}">
    ${mine ? '' : avatar(m.sender_name || '?')}
    <div class="chat-bubble-wrap">
      ${mine ? '' : `<div class="chat-sender">${esc(m.sender_name || 'Deleted user')}</div>`}
      <div class="chat-bubble ${m.deleted ? 'deleted' : ''} ${m.kind && m.kind !== 'text' ? 'has-card' : ''}" data-chat-bubble="${esc(m.id)}">
        ${m.reply ? `<div class="chat-quote"><b>${esc(m.reply.sender_name || 'Deleted user')}</b><span>${m.reply.deleted ? 'Message deleted' : esc(m.reply.body)}</span></div>` : ''}
        ${m.deleted ? '<em>Message deleted</em>' : chatCardHtml(m)}
      </div>
      ${reactions ? `<div class="chat-reactions">${reactions}</div>` : ''}
      <div class="chat-meta">
        <span>${pending ? (m.status === 'error' ? '⚠ Not sent' : 'Sending…') : chatTime(m.created_at)}${m.edited_at ? ' · edited' : ''}</span>
        ${mine && !m.deleted ? (pending
          ? '<span class="chat-tick sending" role="img" aria-label="Sending" title="Sending">◷</span>'
          : (Number(m.created_at) <= Number(state.chat.seenUpTo || 0)
            ? '<span class="chat-tick seen" role="img" aria-label="Seen" title="Seen">✓✓</span>'
            : '<span class="chat-tick sent" role="img" aria-label="Sent" title="Sent">✓</span>')) : ''}
        ${pending && m.status === 'error' ? `<button type="button" data-chat-retry="${esc(m.client_uuid)}">Retry</button>
          <button type="button" data-chat-discard="${esc(m.client_uuid)}">Discard</button>` : ''}
        ${!pending && !m.deleted ? `<button type="button" class="chat-menu-btn" data-chat-menu="${esc(m.id)}" aria-label="Message options">⋯</button>` : ''}
      </div>
      ${pending && m.last_error && m.status === 'error' ? `<div class="chat-error">${esc(m.last_error)}</div>` : ''}
    </div>
  </div>`;
}
function chatMessagesHtml(d) {
  const serverUuids = new Set(state.chat.messages.map((m) => m.client_uuid).filter(Boolean));
  const pending = chatPendingForList(d.list.id)
    .filter((x) => !serverUuids.has(x.client_uuid))
    .map((x) => ({ id: 'pending-' + x.client_uuid, client_uuid: x.client_uuid,
      list_id: x.list_id, sender_id: state.me.id, sender_name: state.me.name,
      body: x.body, reply_to_id: x.reply_to_id || null, reply: x.reply || null,
      created_at: x.created_at, pending: true,
      status: x.status || 'waiting', last_error: x.last_error || '' }));
  const searching = Array.isArray(state.chat.searchResults);
  const all = searching ? state.chat.searchResults : [...state.chat.messages, ...pending]
    .sort((a, b) => a.created_at - b.created_at || String(a.id).localeCompare(String(b.id)));
  if (state.chat.loading && !all.length) {
    return '<div class="chat-skeleton" aria-label="Loading messages"><div class="sk-row theirs"></div><div class="sk-row mine"></div><div class="sk-row theirs short"></div></div>';
  }
  if (searching && !all.length) return `<div class="card empty-state chat-empty"><b>No messages found</b><p class="muted">Try another word.</p><button type="button" class="btn secondary" id="chat-search-clear">Clear search</button></div>`;
  if (!all.length) {
    return `<div class="card empty-state chat-empty">
      <div class="empty-state-ic" aria-hidden="true">💬</div>
      <b>No messages yet</b>
      <p class="muted">${d.isDm ? 'Messages are visible only to you two.' : 'Chat with the members of this list — every conversation stays with the list.'}</p>
      <button type="button" class="btn empty-state-cta" id="chat-hello">👋 Say hello</button>
    </div>`;
  }
  let lastDay = '';
  return `${searching ? `<div class="chat-search-head"><span>Search: <b>${esc(state.chat.searchQuery)}</b> · ${all.length} found</span><button type="button" id="chat-search-clear">Clear</button></div>` : ''}
    ${!searching && state.chat.hasMore ? '<button type="button" class="chat-older" id="chat-older">Load older messages</button>' : ''}
    ${state.chat.error ? `<div class="err chat-load-error">${esc(state.chat.error)} <button type="button" id="chat-retry-load">Retry</button></div>` : ''}
    ${all.map((m) => {
      const day = dateGroupLabel(new Date(Number(m.created_at)).toISOString().slice(0, 10));
      const head = day !== lastDay ? `<div class="chat-day">${esc(day)}</div>` : '';
      lastDay = day;
      return head + chatMessageHtml(m, d);
    }).join('')}`;
}
function viewChat(d) {
  const reply = state.chat.replyTo;
  return `<section class="chat-screen" aria-label="${d.isDm ? 'Direct messages' : 'List chat'}">
    ${state.chat.pinned ? `<button type="button" class="chat-pinned" id="chat-pinned">
      <span>📌</span><span><b>Pinned · ${esc(state.chat.pinned.sender_name || 'Member')}</b><small>${esc(state.chat.pinned.body)}</small></span><span>›</span></button>` : ''}
    <div id="chat-messages" class="chat-messages">${chatMessagesHtml(d)}</div>
    ${reply ? `<div class="chat-reply-bar"><span><b>Reply to ${esc(reply.sender_name || 'Member')}</b><small>${esc(reply.body)}</small></span><button type="button" id="chat-reply-cancel" aria-label="Cancel reply">✕</button></div>` : ''}
    <div class="chat-composer">
      <button type="button" class="chat-plus" id="chat-plus" aria-label="Chat options">＋</button>
      <textarea id="chat-input" rows="1" maxlength="1000" placeholder="Message…"
        enterkeyhint="enter" aria-label="Write a message"></textarea>
      <span class="chat-count" id="chat-count">0/1000</span>
      <button type="button" class="chat-send" id="chat-send" aria-label="Send message">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 16-7-5 16-3.5-6.5L4 12Z"/><path d="M11.5 14.5 20 5"/></svg>
      </button>
    </div>
  </section>`;
}
function dmDetail() {
  const f = state.dmFriend || {};
  return { isDm: true, list: { id: 'dm:' + f.id, name: f.name || 'Friend', owner_id: state.me.id },
    members: [state.me, f] };
}
function viewDm() {
  const f = state.dmFriend || {};
  return `<div class="stickyhead list-sticky chat-sticky"><div class="topline settle-topline">
      <button class="iconcircle" id="back-friends" aria-label="Back to friends">←</button>
      ${avatar(f.name || '?')}
      <span class="chat-title dm-title"><b class="dm-name">${esc(f.name || 'Friend')}</b><span class="dm-username">@${esc(f.username || '')}</span></span>
      <button class="iconcircle" id="dm-menu-btn" aria-label="More options">⋯</button>
    </div></div>
    ${viewChat(dmDetail())}`;
}
function drawChatMessages({ scrollBottom = false } = {}) {
  const box = document.getElementById('chat-messages');
  if (!box || (!state.list && state.tab !== 'dm')) return;
  const previousTop = box.scrollTop;
  const previousHeight = box.scrollHeight;
  const nearBottom = previousHeight - previousTop - box.clientHeight < 180;
  box.innerHTML = chatMessagesHtml(state.tab === 'dm' ? dmDetail() : mergedListDetail(state.list));
  bindChatMessageButtons();
  requestAnimationFrame(() => {
    if (scrollBottom || nearBottom) box.scrollTop = box.scrollHeight;
    else box.scrollTop = previousTop + Math.max(0, box.scrollHeight - previousHeight);
  });
}
function chatApiBase() {
  const dmFriendId = dmFriendIdFromChat();
  return dmFriendId ? `/api/friends/${dmFriendId}/messages`
    : `/api/lists/${state.list.list.id}/messages`;
}
function findChatMessage(id) {
  return (state.chat.searchResults || state.chat.messages).find((x) => x.id === id)
    || state.chat.messages.find((x) => x.id === id);
}
async function reactToChatMessage(messageId, emoji) {
  if (!requireOnline('Reactions')) return;
  try {
    const data = await api(`${chatApiBase()}/${messageId}/react`,
      { method: 'POST', body: { emoji } });
    const m = findChatMessage(messageId);
    if (m) m.reactions = data.reactions;
    const base = state.chat.messages.find((x) => x.id === messageId);
    if (base) base.reactions = data.reactions;
    saveChatCache(state.chat.listId); drawChatMessages();
  } catch (e) { toast(e.message); }
}
function amountFromChatText(text) {
  const clean = String(text || '').replace(/,/g, '');
  const match = clean.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i)
    || clean.match(/\b(\d+(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?)\b/i)
    || clean.match(/\b(\d{2,}(?:\.\d{1,2})?)\b/);
  const amount = match ? Number(match[1]) : 0;
  return amount > 0 && amount <= 100000000 ? amount : 0;
}
async function splitFromChat(message) {
  const amount = amountFromChatText(message.body);
  if (!amount) { toast('No amount found in this message'); return; }
  const description = message.body.replace(/(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d{1,2})?/i, '').trim().slice(0, 80);
  if (state.tab !== 'dm' && state.list) {
    closeSheet(); state.listTab = 'entries'; render();
    openEntrySheet(null, null, { prefill: { amount, description } });
    return;
  }
  if (!state.lists?.length) { toast('Create a list first, then split this amount'); return; }
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Split ${rs(Math.round(amount * 100))}</div><span></span></div>
    <p class="sub">Choose the list for this expense.</p>
    ${state.lists.map((l) => `<button type="button" class="btn secondary chat-choice" data-split-list="${esc(l.id)}">${esc(l.name)}</button>`).join('')}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-split-list]').forEach((b) => b.onclick = async () => {
    closeSheet(); await openList(b.dataset.splitList, { listTab: 'entries' });
    openEntrySheet(null, null, { prefill: { amount, description } });
  });
}
function openChatMessageMenu(messageId) {
  const m = findChatMessage(messageId);
  if (!m || m.deleted || (!state.list && state.tab !== 'dm')) return;
  const canDelete = m.sender_id === state.me.id
    || (state.tab !== 'dm' && state.list.list.owner_id === state.me.id);
  const canEdit = m.sender_id === state.me.id && (!m.kind || m.kind === 'text')
    && Date.now() - Number(m.created_at) <= 15 * 60 * 1000;
  const amount = amountFromChatText(m.body);
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Message</div><span></span></div>
    <p class="sub chat-menu-preview">${esc(m.body)}</p>
    <div class="chat-react-row">${['👍','❤️','😂','😮','😢','🙏'].map((e) =>
      `<button type="button" data-react-emoji="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
    <div class="chat-menu-actions">
      <button class="btn secondary" id="chat-reply">↩ Reply</button>
      <button class="btn secondary" id="chat-pin">${state.chat.pinned?.id === m.id ? '📌 Unpin message' : '📌 Pin message'}</button>
      <button class="btn secondary" id="chat-copy">Copy</button>
      ${amount ? '<button class="btn secondary" id="chat-split-this">Split this amount</button>' : ''}
      ${canEdit ? '<button class="btn secondary" id="chat-edit">Edit message</button>' : ''}
      ${canDelete ? '<button class="btn danger" id="chat-delete">Delete message</button>' : ''}
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-react-emoji]').forEach((b) => b.onclick = async () => {
    closeSheet(); await reactToChatMessage(m.id, b.dataset.reactEmoji);
  });
  document.getElementById('chat-reply').onclick = () => {
    state.chat.replyTo = m; closeSheet(); render();
    document.getElementById('chat-input')?.focus();
  };
  document.getElementById('chat-pin').onclick = async () => {
    closeSheet();
    try {
      const data = await api(`${chatApiBase()}/pin`, { method: 'POST',
        body: { message_id: state.chat.pinned?.id === m.id ? null : m.id } });
      if (data.dm) applyDmSummary(data.dm); else applyChatSummary(state.chat.listId, data.chat);
      render(); toast(state.chat.pinned ? 'Message pinned' : 'Message unpinned');
    } catch (e) { toast(e.message); }
  };
  document.getElementById('chat-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(m.body); toast('Message copied'); }
    catch { toast(m.body); }
    closeSheet();
  };
  const splitBtn = document.getElementById('chat-split-this');
  if (splitBtn) splitBtn.onclick = () => splitFromChat(m);
  const editBtn = document.getElementById('chat-edit');
  if (editBtn) editBtn.onclick = () => {
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Edit message</div><span></span></div>
      <textarea id="chat-edit-input" maxlength="1000" rows="4">${esc(m.body)}</textarea>
      <div style="height:10px"></div>
      <button class="btn" id="chat-edit-save" style="width:100%">Save changes</button>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const input = document.getElementById('chat-edit-input'); input.focus();
    document.getElementById('chat-edit-save').onclick = async (e) => {
      const restore = setButtonBusy(e.currentTarget, 'Saving…'); if (!restore) return;
      try {
        const data = await api(`${chatApiBase()}/${m.id}`,
          { method: 'PATCH', body: { body: input.value } });
        mergeChatMessages(state.chat.listId, [data.message]);
        if (state.chat.searchResults) {
          const i = state.chat.searchResults.findIndex((x) => x.id === m.id);
          if (i >= 0) state.chat.searchResults[i] = data.message;
        }
        closeSheet(); drawChatMessages(); toast('Message edited');
      } catch (err) { restore(); toast(err.message); }
    };
  };
  const del = document.getElementById('chat-delete');
  if (del) del.onclick = async () => {
    const restore = setButtonBusy(del, 'Deleting…');
    if (!restore) return;
    try {
      const chatId = state.chat.listId;
      await api(`${chatApiBase()}/${m.id}`, { method: 'DELETE' });
      mergeChatMessages(chatId, [{ ...m, body: '', kind: 'text', payload: null,
        reactions: [], deleted: true, deleted_at: Date.now() }]);
      if (state.chat.searchResults) state.chat.searchResults =
        state.chat.searchResults.filter((x) => x.id !== m.id);
      closeSheet(); drawChatMessages();
      pollChatNotifications({ banner: false }).catch(() => {});
      toast('Message deleted');
    } catch (e) { restore(); toast(e.message); }
  };
}
async function sendChatCard(payload, btn) {
  if (!requireOnline('Sharing in chat')) return;
  const restore = btn ? setButtonBusy(btn, 'Sending…') : null;
  if (btn && !restore) return;
  try {
    const data = await api(chatApiBase(), { method: 'POST',
      body: { ...payload, client_uuid: newClientUuid(),
        reply_to_id: state.chat.replyTo?.id || null } });
    state.chat.replyTo = null;
    mergeChatMessages(state.chat.listId, [data.message]);
    closeSheet(); render(); drawChatMessages({ scrollBottom: true });
    toast(payload.kind === 'expense' ? 'Expense shared in chat' : 'Payment request sent');
  } catch (e) { if (restore) restore(); toast(e.message); }
}
async function openChatExpensePicker(listId = null) {
  let detail = state.list;
  const targetListId = listId || detail?.list?.id;
  if (!targetListId) {
    if (!state.lists?.length) { toast('Create a list first'); return; }
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Share an expense</div><span></span></div>
      <p class="sub">Choose a list you both are members of.</p>
      ${state.lists.map((l) => `<button type="button" class="btn secondary chat-choice" data-expense-list="${esc(l.id)}">${esc(l.name)}</button>`).join('')}`);
    document.getElementById('sheet-x').onclick = closeSheet;
    document.querySelectorAll('[data-expense-list]').forEach((b) =>
      b.onclick = () => openChatExpensePicker(b.dataset.expenseList));
    return;
  }
  if (!detail || detail.list.id !== targetListId) {
    try { detail = await api(`/api/lists/${targetListId}`, { fresh: true }); }
    catch (e) { toast(e.message); return; }
  }
  const entries = (detail.entries || []).filter((e) => !e.deleted_at && !e.pending).slice(0, 30);
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Share an expense</div><span></span></div>
    ${entries.length ? entries.map((e) => `<button type="button" class="chat-pick-row" data-share-entry="${esc(e.id)}">
      <span>${CAT_ICON[e.category] || '🧾'}</span><span><b>${esc(e.description)}</b><small>${esc(detail.list.name)} · ${fmtDate(e.entry_date)}</small></span><strong>${rsExact(e.amount_paise)}</strong></button>`).join('')
      : '<p class="sub">No expenses in this list yet.</p>'}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-share-entry]').forEach((b) => b.onclick = () =>
    sendChatCard({ kind: 'expense', entry_id: b.dataset.shareEntry, list_id: targetListId }, b));
}
function openChatPaymentRequest() {
  const isDm = state.tab === 'dm';
  const members = isDm ? [] : (state.list?.members || []).filter((m) => m.id !== state.me.id);
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Request payment</div><span></span></div>
    ${isDm ? `<p class="sub">Ask ${esc(state.dmFriend.name)} to pay you.</p>`
      : `<label>Who should pay?</label><select id="pay-target">${members.map((m) =>
        `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select>`}
    <label>Amount (₹)</label>
    <input id="pay-amount" inputmode="decimal" placeholder="e.g. 500" autocomplete="off">
    <label>Note (optional)</label>
    <input id="pay-note" maxlength="200" placeholder="e.g. Petrol share" autocomplete="off">
    <div style="height:12px"></div>
    <button class="btn" id="pay-send" style="width:100%">Send payment request</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('pay-send').onclick = (e) => {
    const amount = Math.round(Number(document.getElementById('pay-amount').value) * 100);
    if (!amount || amount <= 0) { toast('Enter a valid amount'); return; }
    sendChatCard({ kind: 'payment_request', amount_paise: amount,
      target_user_id: isDm ? state.dmFriend.id : document.getElementById('pay-target').value,
      list_id: isDm ? null : state.list.list.id,
      note: document.getElementById('pay-note').value }, e.currentTarget);
  };
}
function openChatSplitAmount() {
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Split an amount</div><span></span></div>
    <label>Amount (₹)</label><input id="split-amount" inputmode="decimal" placeholder="e.g. 1200">
    <label>Description</label><input id="split-desc" maxlength="80" placeholder="e.g. Dinner">
    <div style="height:12px"></div>
    <button class="btn" id="split-go" style="width:100%">Continue to split</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('split-go').onclick = () => {
    const amount = Number(document.getElementById('split-amount').value);
    if (!amount || amount <= 0) { toast('Enter a valid amount'); return; }
    splitFromChat({ body: `₹${amount} ${document.getElementById('split-desc').value}` });
  };
}
function openChatActions() {
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Safe Chat</div><span></span></div>
    <div class="chat-menu-actions">
      <button class="btn secondary" id="chat-act-search">🔍 Search messages</button>
      <button class="btn secondary" id="chat-act-mute" aria-pressed="${Boolean(state.chat.muted)}">${state.chat.muted ? '🔕 Unmute chat' : '🔔 Mute chat'}</button>
      <button class="btn secondary" id="chat-act-expense">🧾 Share an expense</button>
      <button class="btn secondary" id="chat-act-payment">💸 Request payment</button>
      <button class="btn secondary" id="chat-act-split">➗ Split an amount</button>
      <button class="btn secondary" id="chat-act-clear">🧹 Clear chat</button>
      <button class="btn danger" id="chat-act-delete">🗑 Delete chat</button>
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('chat-act-search').onclick = openChatSearch;
  document.getElementById('chat-act-mute').onclick = (e) => toggleChatMute(e.currentTarget);
  document.getElementById('chat-act-expense').onclick = () => openChatExpensePicker();
  document.getElementById('chat-act-payment').onclick = openChatPaymentRequest;
  document.getElementById('chat-act-split').onclick = openChatSplitAmount;
  document.getElementById('chat-act-clear').onclick = () => clearOrDeleteChat(false);
  document.getElementById('chat-act-delete').onclick = () => clearOrDeleteChat(true);
}
async function clearOrDeleteChat(deleteChat) {
  closeSheet();
  const isDm = state.tab === 'dm';
  const name = isDm ? state.dmFriend.name : state.list.list.name;
  const first = await confirmDialog({
    title: deleteChat ? `Delete chat with ${name}?` : `Clear chat with ${name}?`,
    body: deleteChat
      ? 'This deletes the chat only from your side. The other side will still see every message. New messages will bring the chat back.'
      : 'This clears all messages only from your side. Other members will still see every message. This cannot be undone.',
    confirmLabel: deleteChat ? 'Continue' : 'Clear chat', danger: true,
  });
  if (!first) return;
  if (deleteChat && !await confirmDialog({
    title: 'Last warning',
    body: 'Your copy of this chat will be deleted and hidden. Balances, entries and the other side\u2019s messages will not change.',
    confirmLabel: 'Delete chat', danger: true,
  })) return;
  if (!requireOnline(deleteChat ? 'Deleting chat' : 'Clearing chat')) return;
  try {
    const data = await api(`${chatApiBase()}/${deleteChat ? 'delete-chat' : 'clear'}`,
      { method: 'POST', body: {} });
    state.chat.messages = []; state.chat.searchResults = null; state.chat.searchQuery = '';
    state.chat.replyTo = null; state.chat.pinned = null; state.chat.hasMore = false;
    delete chatCacheByList[state.chat.listId];
    try { const raw = JSON.parse(localStorage.getItem('tk-chat-cache') || '{}');
      delete raw[state.chat.listId]; localStorage.setItem('tk-chat-cache', JSON.stringify(raw)); } catch {}
    if (data.dm) applyDmSummary(data.dm); else applyChatSummary(state.chat.listId, data.chat);
    if (deleteChat) {
      if (isDm) { state.tab = 'friends'; state.dmFriend = null; }
      else state.listTab = 'entries';
    }
    render(); updateChatBadgesDom();
    toast(deleteChat ? 'Chat deleted from your side' : 'Chat cleared from your side');
  } catch (e) { toast(e.message); }
}
function openChatSearch() {
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Search messages</div><span></span></div>
    <input id="chat-search-input" maxlength="100" placeholder="Search in this chat" autocomplete="off">
    <div style="height:12px"></div>
    <button class="btn" id="chat-search-go" style="width:100%">Search</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const input = document.getElementById('chat-search-input'); input.focus();
  const go = async (e) => {
    const q = input.value.trim(); if (!q) { toast('Type a word to search'); return; }
    const restore = setButtonBusy(e.currentTarget, 'Searching…'); if (!restore) return;
    try {
      const data = await api(`${chatApiBase()}?q=${encodeURIComponent(q)}&limit=50`, { fresh: true });
      state.chat.searchQuery = q; state.chat.searchResults = data.messages || [];
      closeSheet(); drawChatMessages();
    } catch (err) { restore(); toast(err.message); }
  };
  document.getElementById('chat-search-go').onclick = go;
  input.onkeydown = (e) => { if (e.key === 'Enter') document.getElementById('chat-search-go').click(); };
}
async function toggleChatMute(btn) {
  if (!requireOnline('Mute')) return;
  const restore = setButtonBusy(btn, 'Saving…'); if (!restore) return;
  try {
    const data = await api(`${chatApiBase()}/mute`,
      { method: 'POST', body: { muted: !state.chat.muted } });
    if (data.dm) applyDmSummary(data.dm); else applyChatSummary(state.chat.listId, data.chat);
    closeSheet(); render(); updateChatBadgesDom();
    toast(state.chat.muted ? 'Chat muted — no banner or badge' : 'Chat unmuted');
  } catch (e) { restore(); toast(e.message); }
}
async function openChatCard(messageId) {
  const m = findChatMessage(messageId); const x = m?.payload || {};
  if (m?.kind === 'expense' && x.list_id) {
    await openList(x.list_id, { listTab: 'entries' });
    const entry = state.list?.entries?.find((e) => e.id === x.entry_id);
    if (entry) openEntryDetail(entry); else toast('This expense is no longer available');
  } else if (m?.kind === 'payment_request') {
    if (x.list_id) await openList(x.list_id, { listTab: 'balances' });
    else { state.tab = 'payments'; render(); }
  }
}
function bindChatMessageButtons() {
  const box = document.getElementById('chat-messages');
  if (!box) return;
  box.querySelector('#chat-hello')?.addEventListener('click', (e) => sendChatMessage('👋 Hello', e.currentTarget));
  box.querySelector('#chat-retry-load')?.addEventListener('click', () => loadChatMessages(state.chat.listId).catch(() => {}));
  box.querySelector('#chat-search-clear')?.addEventListener('click', () => {
    state.chat.searchQuery = ''; state.chat.searchResults = null; drawChatMessages({ scrollBottom: true });
  });
  box.querySelector('#chat-older')?.addEventListener('click', async (e) => {
    const restore = setButtonBusy(e.currentTarget, 'Loading…');
    try { await loadChatMessages(state.chat.listId, { older: true }); }
    catch {} finally { if (restore && document.body.contains(e.currentTarget)) restore(); }
  });
  box.querySelectorAll('[data-chat-menu]').forEach((b) => {
    b.onclick = () => openChatMessageMenu(b.dataset.chatMenu);
  });
  box.querySelectorAll('[data-chat-card]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); openChatCard(b.dataset.chatCard); };
  });
  box.querySelectorAll('[data-chat-reaction]').forEach((b) => {
    b.onclick = () => reactToChatMessage(b.dataset.chatReaction, b.dataset.emoji);
  });
  box.querySelectorAll('[data-chat-bubble]').forEach((el) => {
    let timer = null;
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); openChatMessageMenu(el.dataset.chatBubble); });
    el.addEventListener('pointerdown', () => {
      timer = setTimeout(() => openChatMessageMenu(el.dataset.chatBubble), 550);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
      el.addEventListener(ev, () => clearTimeout(timer)));
  });
  box.querySelectorAll('[data-chat-retry]').forEach((b) => b.onclick = async () => {
    const item = state.chatPending.find((x) => x.client_uuid === b.dataset.chatRetry);
    if (!item) return;
    item.status = 'waiting'; item.last_error = '';
    await queuePut(item); drawChatMessages({ scrollBottom: true });
    syncPending(true);
  });
  box.querySelectorAll('[data-chat-discard]').forEach((b) => b.onclick = async () => {
    await queueDelete(b.dataset.chatDiscard);
    drawChatMessages(); toast('Message discarded');
  });
}
function sendChatMessage(text) {
  const body = String(text || '').trim();
  if (!body || (!state.list && state.tab !== 'dm')) return;
  if (body.length > 1000) { toast('Message is too long (maximum 1000 characters)'); return; }
  const dmFriendId = state.tab === 'dm' ? state.dmFriend?.id : null;
  const reply = state.chat.replyTo;
  const item = {
    kind: 'chat', client_uuid: newClientUuid(),
    list_id: dmFriendId ? 'dm:' + dmFriendId : state.list.list.id,
    dm_friend_id: dmFriendId || null,
    list_name: dmFriendId ? state.dmFriend.name : state.list.list.name,
    user_id: state.me.id, body,
    reply_to_id: reply?.id || null,
    reply: reply ? { id: reply.id, sender_id: reply.sender_id,
      sender_name: reply.sender_name, body: reply.body, deleted: false } : null,
    created_at: Date.now(), status: isOnline() ? 'sending' : 'waiting',
  };
  state.chat.replyTo = null;
  state.chat.searchQuery = ''; state.chat.searchResults = null;
  // Optimistic instant send: memory + screen pehle, IndexedDB/server peeche.
  state.chatPending.push(item);
  state.chatPending.sort((a, b) => a.created_at - b.created_at);
  const input = document.getElementById('chat-input');
  if (input) { input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); }
  if (reply) render(); else drawChatMessages({ scrollBottom: true });
  queuePut(item).catch(() => {});
  if (isOnline()) syncPending().catch(() => {});
}
function bindChatComposer() {
  const input = document.getElementById('chat-input');
  const send = document.getElementById('chat-send');
  if (!input || !send) return;
  const sync = () => {
    const count = document.getElementById('chat-count');
    if (count) count.textContent = `${input.value.length}/1000`;
    send.disabled = !input.value.trim();
    input.style.height = 'auto';
    input.style.height = Math.min(120, input.scrollHeight) + 'px';
  };
  input.oninput = sync; sync();
  const hideFooterForKeyboard = () => {
    // Touch/focus hote hi, keyboard animation se pehle, footer synchronously
    // hide — warna footer 1 second keyboard ke upar flash karta hai.
    clearTimeout(chatBlurTimer);
    chatComposerFocused = true;
    document.body.classList.add('chat-keyboard');
    // Touch par layout/viewport mat badlo: textarea ungli ke neeche se
    // hat jata tha aur iOS keyboard band kar deta tha. Sirf footer hide;
    // asli height visualViewport resize par sync hogi.
  };
  // Touch/pointer par layout bilkul mat badlo: composer ungli ke neeche se
  // hilta tha aur iOS pehla tap aadha (sirf accessory bar) kholta tha.
  // Ek tap = seedha focus, keyboard pura; class sirf focus par.
  input.onfocus = () => {
    hideFooterForKeyboard();
    requestAnimationFrame(syncChatViewport);
    setTimeout(() => { syncChatViewport(); drawChatMessages({ scrollBottom: true }); }, 80);
    setTimeout(syncChatViewport, 320);
  };
  input.onblur = () => {
    clearTimeout(chatBlurTimer);
    chatBlurTimer = setTimeout(() => {
      // Send/reply render ke baad focus turant wapas aa sakta hai; tab footer
      // ek pal ke liye keyboard ke upar flash nahi karega.
      if (document.activeElement?.id !== 'chat-input') {
        chatComposerFocused = false;
        document.body.classList.remove('chat-keyboard');
      }
      syncChatViewport();
    }, 120);
  };
  // Enter sirf nayi line banayega; message sirf send button se jayega.
  send.onclick = () => sendChatMessage(input.value, send);
  document.getElementById('chat-plus').onclick = openChatActions;
  document.getElementById('chat-pinned')?.addEventListener('click', () => {
    const row = document.querySelector(`[data-chat-row="${state.chat.pinned?.id}"]`);
    const box = document.getElementById('chat-messages');
    if (row && box) box.scrollTo({ top: Math.max(0, row.offsetTop - box.clientHeight / 2), behavior: 'smooth' });
    else if (state.chat.pinned) openChatMessageMenu(state.chat.pinned.id);
  });
  document.getElementById('chat-reply-cancel')?.addEventListener('click', () => {
    state.chat.replyTo = null; render(); document.getElementById('chat-input')?.focus();
  });
  bindChatMessageButtons();
  requestAnimationFrame(() => {
    const box = document.getElementById('chat-messages');
    if (box) box.scrollTop = box.scrollHeight;
  });
  const chatId = state.tab === 'dm' ? 'dm:' + state.dmFriend.id : state.list.list.id;
  if (state.chat.listId !== chatId || (!state.chat.messages.length && !state.chat.loading)) {
    loadChatMessages(chatId).catch(() => {});
  }
  scheduleChatPolling();
}
function updateChatBadgesDom() {
  const total = chatUnreadTotal();
  document.querySelectorAll('[data-nav="lists"] .navbadge').forEach((el) => {
    el.textContent = total > 9 ? '9+' : String(total);
    el.style.display = total ? '' : 'none';
  });
  const dmTotal = dmUnreadTotal() + (state.friends?.incoming?.length || 0);
  document.querySelectorAll('[data-nav="friends"] .navbadge').forEach((el) => {
    el.textContent = dmTotal > 9 ? '9+' : String(dmTotal);
    el.style.display = dmTotal ? '' : 'none';
  });
}
function showChatBanner(message) {
  if (!message || chatSeenBannerIds.has(message.id)) return;
  if (state.tab === 'list' && state.listTab === 'chat'
    && state.list?.list?.id === message.list_id) return;
  if (message.friend_id && state.tab === 'dm' && state.dmFriend?.id === message.friend_id) return;
  chatSeenBannerIds.add(message.id);
  document.getElementById('chat-banner')?.remove();
  const el = document.createElement('button');
  el.type = 'button'; el.id = 'chat-banner'; el.className = 'chat-banner';
  el.innerHTML = `${avatar(message.sender_name || '?')}
    <span class="chat-banner-main"><b>${esc(message.sender_name || 'Someone')}${message.list_name ? ' · ' + esc(message.list_name) : ''}</b>
    <small>${safeChatLocked() ? 'New Safe Chat message' : esc(message.body)}</small></span><span aria-hidden="true">›</span>`;
  el.onclick = () => {
    el.remove();
    if (message.friend_id) {
      const friend = (state.friends?.friends || []).find((u) => u.id === message.friend_id)
        || { id: message.friend_id, name: message.sender_name, username: message.sender_username };
      openDm(friend).catch(() => toast('Could not open chat'));
    } else openChat(message.list_id).catch(() => toast('Could not open chat'));
  };
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}
async function pollChatNotifications({ banner = true } = {}) {
  if (!state.me || !isOnline() || document.visibilityState !== 'visible') return null;
  const data = await api(`/api/chat/notifications?after=${state.chatBannerCursor || 0}`, { fresh: true });
  let changed = false;
  for (const summary of data.lists || []) {
    const before = JSON.stringify(chatSummaryForList(summary.list_id));
    applyChatSummary(summary.list_id, summary);
    if (before !== JSON.stringify(chatSummaryForList(summary.list_id))) changed = true;
  }
  for (const summary of data.dm || []) {
    const before = JSON.stringify(dmSummaryForFriend(summary.friend_id));
    applyDmSummary(summary);
    if (before !== JSON.stringify(dmSummaryForFriend(summary.friend_id))) changed = true;
  }
  const fresh = [...(data.new_messages || []), ...(data.new_dm_messages || [])]
    .sort((a, b) => a.created_at - b.created_at);
  if (fresh.length) {
    state.chatBannerCursor = Math.max(state.chatBannerCursor || 0,
      ...fresh.map((m) => Number(m.created_at || 0)));
    if (banner) showChatBanner(fresh[fresh.length - 1]);
  }
  saveSnapshot();
  const active = document.activeElement;
  const typing = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
  if (changed && !typing && !sheetIsOpen()
    && !(state.tab === 'list' && state.listTab === 'chat') && state.tab !== 'dm') render();
  else updateChatBadgesDom();
  return data;
}

