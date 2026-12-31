import { APP_VERSION, turnstileConfigured } from './core.js';
import { emailResetConfigured, emailSendingConfigured, googleConfigured } from './users.js';
import { vapidConfigured } from './webpush.js';

// Real Android APK download (Google Drive). Owner uploads SabkaSplit.apk to
// Drive, shares "anyone with the link", and sets this Worker var. Empty =
// UI honestly shows "coming soon"; never invent a Drive URL in code.
export const androidDriveUrl = (env) => {
  const u = String(env.ANDROID_APK_DRIVE_URL || '').trim();
  return /^https:\/\/drive\.google\.com\//.test(u) ? u : '';
};
export const appConfig = (env) => ({
  version: APP_VERSION,
  google_login: googleConfigured(env),
  email_reset: emailResetConfigured(env),
  email_verification: emailSendingConfigured(env),
  android_drive_url: androidDriveUrl(env),
  turnstile: turnstileConfigured(env),
  turnstile_site_key: turnstileConfigured(env) ? String(env.TURNSTILE_SITE_KEY).trim() : '',
  web_push: vapidConfigured(env),
  vapid_public_key: vapidConfigured(env) ? String(env.VAPID_PUBLIC_KEY).trim() : '',
});
