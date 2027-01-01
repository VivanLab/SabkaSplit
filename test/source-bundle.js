// Source-marker tests read the whole split bundle in load order, exactly
// as the browser / Worker loads it. Splitting a file must not hide code
// from these checks.
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

export const APP_FILES = ['app-core.js','app-chat.js','app-auth.js','app-shell.js','app-activity.js','app-views.js','app-detail.js','app-settlements.js','app-receipt.js','app-boot.js'];
// Browser load order: cashbook.js sits between app chunks and boot (app.js).
export const APP_LOAD_FILES = ['install.js',...APP_FILES.slice(0,-1),'date-wheel.js','cashbook.js','cashbook-2.js','pdf-import.js','csv-import.js','push-settings.js','app-boot.js'];
export const STYLE_FILES = ['style.css','style-2.css','style-3.css','style-4.css','style-5.css','style-6.css'];
export const WORKER_FILES = [
  'worker.js', 'config.js', 'core.js', 'users.js', 'chat.js', 'books.js',
  'push.js', 'settlements.js', 'routes-auth.js', 'routes-account.js', 'routes-social.js',
  'routes-cashbook.js', 'routes-lists.js', 'routes-import.js', 'csv-import.js', 'csv-import-auto.js',
  'money.js', 'webpush.js',
];

export const readAppSource = () =>
  APP_LOAD_FILES.map((f) => read(`../public/${f}`)).join('\n');
export const readStyleSource = () =>
  STYLE_FILES.map((f) => read(`../public/${f}`)).join('\n');
export const readWorkerSource = () =>
  WORKER_FILES.map((f) => read(`../src/${f}`)).join('\n');
