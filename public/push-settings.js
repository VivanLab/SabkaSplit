'use strict';
// Settings -> Preferences -> Push notifications.
// Master OFF pauses phone push only and preserves individual choices.
// Individual OFF is the existing Safe Chat mute: phone push, in-app banner
// and unread badge totals stay silent for that list chat / direct chat.
function pushPrefsState() {
  if (!state.pushPrefs) {
    state.pushPrefs = { data: null, loading: false, error: '', busyKey: '' };
  }
  return state.pushPrefs;
}
async function loadPushPreferences(force = false) {
  const s = pushPrefsState();
  if (s.loading || (s.data && !force)) return;
  s.loading = true; s.error = '';
  try {
    const data = await api('/api/push/preferences');
    s.data = data.preferences;
    if (state.me) state.me.push_notifications_enabled = s.data.master_enabled;
  } catch (e) {
    s.error = e.message || 'Could not load notification settings.';
  }
  s.loading = false;
  if (state.accountView === 'push') render();
}
function syncPushMuteLocal(kind, id, enabled) {
  if (kind === 'list') {
    const list = state.lists?.find((l) => l.id === id);
    if (list) list.chat_muted = !enabled;
    if (state.chat?.listId === id) state.chat.muted = !enabled;
  }
  if (kind === 'dm') {
    const friend = state.friends?.friends?.find((f) => f.id === id);
    if (friend) friend.dm_muted = !enabled;
    if (state.chat?.listId === `dm:${id}`) state.chat.muted = !enabled;
  }
}
async function togglePushPreference(kind, id, enabled) {
  const s = pushPrefsState();
  if (!s.data || s.busyKey) return;
  const key = kind === 'master' ? 'master' : `${kind}:${id}`;
  const before = JSON.parse(JSON.stringify(s.data));
  s.busyKey = key; s.error = '';
  if (kind === 'master') {
    s.data.master_enabled = enabled;
    if (state.me) state.me.push_notifications_enabled = enabled;
  } else {
    const rows = kind === 'list' ? s.data.lists : s.data.dms;
    const row = rows.find((x) => (kind === 'list' ? x.id : x.friend_id) === id);
    if (row) { row.enabled = enabled; row.muted = !enabled; }
    syncPushMuteLocal(kind, id, enabled);
  }
  render();
  try {
    const body = kind === 'master'
      ? { master_enabled: enabled }
      : kind === 'list' ? { list_id: id, enabled } : { friend_id: id, enabled };
    const data = await api('/api/push/preferences', { method: 'PATCH', body });
    s.data = data.preferences;
    if (state.me) state.me.push_notifications_enabled = s.data.master_enabled;
    toast(kind === 'master'
      ? enabled ? 'Push notifications are on' : 'Push notifications are off'
      : enabled ? 'Notifications are on for this chat' : 'Notifications are off for this chat');
  } catch (e) {
    s.data = before;
    if (state.me) state.me.push_notifications_enabled = before.master_enabled;
    if (kind !== 'master') syncPushMuteLocal(kind, id, !enabled);
    s.error = e.message || 'Could not save this notification setting.';
    toast(s.error);
  }
  s.busyKey = '';
  render();
}
function pushSwitchHtml({ kind, id = '', label, enabled, busy }) {
  return `<button type="button" class="push-switch ${enabled ? 'on' : ''}"
    role="switch" aria-checked="${enabled}" aria-label="${esc(label)}"
    data-push-kind="${kind}" data-push-id="${esc(id)}" data-push-enabled="${enabled}"
    ${busy ? 'disabled aria-busy="true"' : ''}><span aria-hidden="true"></span></button>`;
}
function pushSettingsPageHtml() {
  const s = pushPrefsState();
  const prefs = s.data;
  const masterOn = prefs ? prefs.master_enabled
    : state.me?.push_notifications_enabled !== false;
  const row = (kind, id, name, note, enabled) => `
    <div class="push-pref-row ${masterOn ? '' : 'push-pref-paused'}">
      <span class="push-pref-main"><b>${esc(name)}</b><small>${esc(note)}</small></span>
      ${pushSwitchHtml({
        kind, id, enabled,
        label: `${name} notifications`,
        busy: s.busyKey === `${kind}:${id}`,
      })}
    </div>`;
  return `
    ${pushSettingsHtml('This phone')}
    <div class="datehead">Push notification controls</div>
    <div class="card account-sub-card">
      <div class="push-pref-row push-master-row">
        <span class="push-pref-main"><b>Push notifications</b>
        <small>Master switch for Safe Chat phone notifications on your account. Turning it off preserves every list and chat choice below.</small></span>
        ${pushSwitchHtml({
          kind: 'master', enabled: masterOn,
          label: 'Push notifications master switch',
          busy: s.busyKey === 'master' || s.loading,
        })}
      </div>
      <p class="muted">Push notifications currently cover Safe Chat messages and shared expense/payment cards only. Master off stops phone push, but in-app unread badges and banners still work.</p>
      ${masterOn ? '' : '<p class="csv-alert">Master switch is off, so no phone push will be sent. Individual choices below are saved and will work again when you turn it on.</p>'}
      ${s.error ? `<p class="csv-alert" role="alert">${esc(s.error)}</p>` : ''}
    </div>
    ${s.loading && !prefs ? '<div class="card account-sub-card"><p class="muted">Loading notification settings…</p></div>' : ''}
    ${prefs ? `
      <div class="datehead">List chats</div>
      <div class="card account-sub-card">
        <p class="muted">Each switch controls that split list’s Safe Chat push. Off is the same as Mute chat inside the list: push, banner and unread badge total stay silent.</p>
        ${prefs.lists.length ? prefs.lists.map((l) =>
          row('list', l.id, `${l.icon || '🧾'} ${l.name}`, 'List chat messages and cards', l.enabled)).join('')
        : '<p class="muted">No split lists yet. New lists start with notifications on.</p>'}
      </div>
      <div class="datehead">Direct chats</div>
      <div class="card account-sub-card">
        <p class="muted">Each switch controls that friend’s direct Safe Chat push. Off is the same as Mute chat inside the direct chat.</p>
        ${prefs.dms.length ? prefs.dms.map((d) =>
          row('dm', d.friend_id, d.name, d.username ? `@${d.username} · Direct chat` : 'Direct chat', d.enabled)).join('')
        : '<p class="muted">No direct chats yet. New friends start with notifications on.</p>'}
      </div>` : ''}`;
}
function bindPushSettings() {
  if (state.accountView !== 'push') return;
  loadPushPreferences();
  document.querySelectorAll('[data-push-kind]').forEach((btn) => {
    btn.onclick = () => togglePushPreference(
      btn.dataset.pushKind,
      btn.dataset.pushId || '',
      btn.dataset.pushEnabled !== 'true');
  });
}
