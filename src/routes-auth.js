import { appConfig } from './config.js';
import { listsWithBalances } from './books.js';
import { ACTIVITY_TOUCH_MS, APP_VERSION, GOOGLE_ONLY, bad, clientIp, createSession, hashPassword, isAdminUser, json, makeRecoveryCode, now, publicUser, randomToken, rateLimit, sha256Hex, touchActivity, turnstileConfigured, uid, verifyPassword, verifyTurnstile } from './core.js';
import { RESERVED_USERNAMES, RESET_TOKEN_MS, VERIFY_TOKEN_MS, cleanUsername, emailResetConfigured, emailSendingConfigured, ensureUsername, generateUsername, googleCallback, googleStart, sendResetEmail, sendVerificationEmail, usernameTaken, validEmail, validUpi, validUsername } from './users.js';

// Captcha configured ho to har public auth form par lazmi; action + hostname
// bhi match hone chahiye taaki token dusri form/site se replay na ho.
async function captchaOk(env, request, url, body, action) {
  if (!turnstileConfigured(env)) return true;
  return verifyTurnstile(env, body.turnstile_token, clientIp(request), action, url.hostname);
}

// Verification token: raw token sirf email link me, DB me hash. Naya
// token purane unused tokens ko band kar deta hai.
async function issueVerification(env, userId, email, origin) {
  const token = randomToken(32);
  const t = now();
  await env.DB.prepare('DELETE FROM email_verification_tokens WHERE user_id = ? AND used_at IS NULL').bind(userId).run();
  await env.DB.prepare('INSERT INTO email_verification_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, t, t + VERIFY_TOKEN_MS).run();
  const sent = await sendVerificationEmail(env, email, `${origin}/?verify=${token}`).catch(() => false);
  if (!sent) await env.DB.prepare('DELETE FROM email_verification_tokens WHERE user_id = ? AND used_at IS NULL').bind(userId).run();
  return sent;
}
const unverifiedBlock = (email) => json({
  error: 'Please verify your email first. We sent a verification link to your inbox — open it and tap "Verify my email", then log in.',
  email_unverified: true, email,
}, 403);

export async function handlePublicAuthRoutes({ request, env, url, ctx, path, method, body, me }) {
  if (path === '/api/version') return json({ version: APP_VERSION });
  // Frontend ko batao Google button active hai ya "jald aa raha hai".
  if (path === '/api/config' && method === 'GET') {
    return json(appConfig(env), 200, { 'cache-control': 'private, max-age=30' });
  }
  if (path === '/api/auth/google/start' && method === 'GET') return googleStart(request, env, url);
  if (path === '/api/auth/google/callback' && method === 'GET') return googleCallback(request, env, url);

  // ----- auth -----
  if (path === '/api/signup' && method === 'POST') {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const upiId = String(body.upi_id || '').trim() || null;
    const wantedUsername = cleanUsername(body.username);
    if (name.length < 2) return bad('Enter your name');
    if (wantedUsername && !validUsername(wantedUsername)) {
      return bad('Username must be 3-20 characters: small letters, numbers or _');
    }
    if (wantedUsername && RESERVED_USERNAMES.has(wantedUsername)) return bad('That username is not available', 409);
    if (!validEmail(email)) return bad('Enter a valid email');
    if (password.length < 8) return bad('Password must be at least 8 characters');
    if (!validUpi(upiId)) return bad('That UPI ID does not look right (e.g. name@okaxis)');
    if (!(await rateLimit(env, `signup:${clientIp(request)}`, 5, 60 * 60 * 1000))) {
      return bad('Too many sign-up attempts. Try again in an hour.', 429);
    }
    if (!(await captchaOk(env, request, url, body, 'signup'))) {
      return bad('Security check failed. Please try again.', 403);
    }
    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) return bad('An account with this email already exists. Log in instead.', 409);
    if (wantedUsername && await usernameTaken(env, wantedUsername)) {
      return bad('That username is taken. Try another one.', 409);
    }
    const username = wantedUsername || await generateUsername(env, name, email);
    const recoveryCode = makeRecoveryCode();
    const userId = uid();
    // Mail sender configured ho to naya password account pehle email
    // verify karega (dusre ke email se signup band). Sender na ho to
    // purana ₹0 behaviour: account turant verified mana jata hai, taaki
    // baad me sender lagne par ye user achanak lock na ho.
    const verifyRequired = emailSendingConfigured(env);
    await env.DB.prepare(
      'INSERT INTO users (id, name, email, password_hash, recovery_hash, upi_id, username, created_at, last_active_at, email_verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(userId, name, email, await hashPassword(password), await hashPassword(recoveryCode), upiId, username, now(), now(), verifyRequired ? null : now()).run();
    if (verifyRequired) {
      const sent = await issueVerification(env, userId, email, url.origin);
      // Session nahi milta jab tak email verify na ho. Recovery code
      // phir bhi ek baar dikhta hai, pehle jaisa.
      return json({ ok: true, verification_required: true, email, ...appConfig(env), recovery_code: recoveryCode,
        message: sent
          ? 'Account created. We emailed a verification link — open it within 24 hours, tap "Verify my email", then log in.'
          : 'Account created, but the verification email could not be sent just now. Log in and tap "Resend verification email" to try again.' }, 201);
    }
    const cookie = await createSession(env, userId);
    // Recovery code dikhaya jata hai SIRF EK BAAR.
    return json({ user: { id: userId, name, email, upi_id: upiId, mobile_number: null, username, google: false, safe_chat_lock: false, app_lock: false, is_admin: isAdminUser(env, { email }) }, lists: [], ...appConfig(env), recovery_code: recoveryCode }, 201, { 'set-cookie': cookie });
  }

  if (path === '/api/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    // Rate-limit aur user lookup parallel (email UNIQUE index par hai);
    // blocked ho to password verify phir bhi nahi hota.
    const [allowed, user] = await Promise.all([
      rateLimit(env, `login:${clientIp(request)}:${email}`, 10, 15 * 60 * 1000),
      env.DB.prepare('SELECT id, name, email, upi_id, mobile_number, google_sub, username, password_hash, last_active_at, safe_chat_pin_hash, app_pin_hash, email_verified_at FROM users WHERE email = ?').bind(email).first(),
    ]);
    if (!allowed) {
      const rl = await env.DB.prepare('SELECT window_start FROM rate_limits WHERE key = ?')
        .bind(`login:${clientIp(request)}:${email}`).first();
      const retryAfter = Math.max(1, Math.ceil(((rl?.window_start || now()) + 15 * 60 * 1000 - now()) / 1000));
      return json({ error: 'Too many wrong attempts. For your safety, login is locked for a while.',
        retry_after_seconds: retryAfter }, 429, { 'retry-after': String(retryAfter) });
    }
    if (!(await captchaOk(env, request, url, body, 'login'))) {
      return bad('Security check failed. Please try again.', 403);
    }
    if (user && user.password_hash === GOOGLE_ONLY) {
      return bad('This account was created with Google — use the Google button above', 401);
    }
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return bad('Wrong email or password', 401);
    }
    if (emailSendingConfigured(env) && !user.email_verified_at) return unverifiedBlock(email);
    // Session + username + home lists parallel, aur lists login response
    // me hi — client ko alag /api/lists call nahi karni padti.
    const [cookie, fullUser, lists] = await Promise.all([
      createSession(env, user.id), ensureUsername(env, user), listsWithBalances(env, user.id),
      // Activity touch sirf purana ho tab — fresh login par extra query nahi.
      (!user.last_active_at || now() - user.last_active_at > ACTIVITY_TOUCH_MS)
        ? touchActivity(env, user.id) : Promise.resolve(),
    ]);
    return json({ user: publicUser(fullUser, env), lists, ...appConfig(env),
      overall_net_paise: lists.reduce((sum, l) => sum + l.my_net_paise, 0) },
      200, { 'set-cookie': cookie });
  }

  if (path === '/api/recover' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.recovery_code || '').trim().toUpperCase();
    const newPassword = String(body.new_password || '');
    if (newPassword.length < 8) return bad('New password must be at least 8 characters');
    if (!(await rateLimit(env, `recover:${clientIp(request)}:${email}`, 5, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    if (!(await captchaOk(env, request, url, body, 'recover'))) {
      return bad('Security check failed. Please try again.', 403);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (!user || !(await verifyPassword(code, user.recovery_hash))) {
      return bad('Wrong email or recovery code', 401);
    }
    if (emailSendingConfigured(env) && !user.email_verified_at) return unverifiedBlock(email);
    const newCode = makeRecoveryCode();
    await env.DB.prepare('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?')
      .bind(await hashPassword(newPassword), await hashPassword(newCode), user.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    const [cookie, lists] = await Promise.all([createSession(env, user.id), listsWithBalances(env, user.id), touchActivity(env, user.id)]);
    return json({ user: publicUser(user, env), lists, ...appConfig(env),
      recovery_code: newCode }, 200, { 'set-cookie': cookie });
  }

  if (path === '/api/forgot-password' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return bad('Enter a valid email');
    if (!(await rateLimit(env, `forgot:${clientIp(request)}:${email}`, 5, 60 * 60 * 1000))
      || !(await rateLimit(env, `forgot-ip:${clientIp(request)}`, 20, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    if (!(await captchaOk(env, request, url, body, 'forgot'))) {
      return bad('Security check failed. Please try again.', 403);
    }
    if (!emailResetConfigured(env)) {
      // Jhootha "email sent" kabhi nahi — saaf batao, recovery code raasta hai.
      return json({ ok: true, email_reset: false,
        message: 'Email reset is not active yet. Use your recovery code to change your password.' });
    }
    const user = await env.DB.prepare('SELECT id, password_hash FROM users WHERE email = ?').bind(email).first();
    if (user && user.password_hash !== GOOGLE_ONLY) {
      const token = randomToken(32);
      const t = now();
      await env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL').bind(user.id).run();
      await env.DB.prepare('INSERT INTO password_reset_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(await sha256Hex(token), user.id, t, t + RESET_TOKEN_MS).run();
      const link = `${url.origin}/?reset=${token}`;
      const sent = await sendResetEmail(env, email, link).catch(() => false);
      if (!sent) await env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').bind(user.id).run();
    }
    // Anti-enumeration: email hai ya nahi, jawab hamesha ek jaisa.
    return json({ ok: true, email_reset: true,
      message: 'If an account exists for this email, a password reset link has been sent. Check your inbox.' });
  }

  if (path === '/api/reset-password' && method === 'POST') {
    const token = String(body.token || '');
    const newPassword = String(body.new_password || '');
    if (newPassword.length < 8) return bad('New password must be at least 8 characters');
    if (!(await rateLimit(env, `reset:${clientIp(request)}`, 10, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    const row = token && await env.DB.prepare(
      'SELECT user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?')
      .bind(await sha256Hex(token)).first();
    if (!row || row.used_at || row.expires_at < now()) {
      return bad('This reset link is invalid or has expired. Ask for a new one.', 401);
    }
    const used = await env.DB.prepare(
      'UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
      .bind(now(), await sha256Hex(token)).run();
    if (!used.meta?.changes) return bad('This reset link has already been used.', 401);
    await env.DB.prepare('UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?')
      .bind(await hashPassword(newPassword), now(), row.user_id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
    await env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL').bind(row.user_id).run();
    return json({ ok: true, message: 'Password changed. Log in with your new password.' });
  }


  if (path === '/api/verify-email' && method === 'POST') {
    const token = String(body.token || '');
    if (!(await rateLimit(env, `verify:${clientIp(request)}`, 20, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    const row = token && await env.DB.prepare(
      'SELECT user_id, expires_at, used_at FROM email_verification_tokens WHERE token_hash = ?')
      .bind(await sha256Hex(token)).first();
    if (!row || row.used_at || row.expires_at < now()) {
      return bad('This verification link is invalid or has expired. Log in and ask for a new one.', 401);
    }
    const used = await env.DB.prepare(
      'UPDATE email_verification_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
      .bind(now(), await sha256Hex(token)).run();
    if (!used.meta?.changes) return bad('This verification link has already been used. Log in instead.', 401);
    await env.DB.prepare('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?')
      .bind(now(), row.user_id).run();
    await env.DB.prepare('DELETE FROM email_verification_tokens WHERE user_id = ? AND used_at IS NULL').bind(row.user_id).run();
    // Auto-login nahi: email link login link nahi banna chahiye.
    return json({ ok: true, message: 'Email verified. Log in to continue.' });
  }

  if (path === '/api/resend-verification' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return bad('Enter a valid email');
    if (!(await rateLimit(env, `resend-verify:${clientIp(request)}:${email}`, 3, 60 * 60 * 1000))
      || !(await rateLimit(env, `resend-verify-ip:${clientIp(request)}`, 10, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    if (!(await captchaOk(env, request, url, body, 'resend'))) {
      return bad('Security check failed. Please try again.', 403);
    }
    if (!emailSendingConfigured(env)) {
      return json({ ok: true, email_verification: false,
        message: 'Email verification is not active yet. Log in with your password instead.' });
    }
    const user = await env.DB.prepare(
      'SELECT id, password_hash, email_verified_at FROM users WHERE email = ?').bind(email).first();
    if (user && user.password_hash !== GOOGLE_ONLY && !user.email_verified_at) {
      await issueVerification(env, user.id, email, url.origin);
    }
    // Anti-enumeration: jawab hamesha ek jaisa.
    return json({ ok: true, email_verification: true,
      message: 'If this email still needs verification, a new link has been sent. Check your inbox.' });
  }
}
