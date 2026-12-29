// Source-marker tests read the whole split bundle in load order, exactly
// as the browser / Worker loads it. Splitting a file must not hide code
// from these checks.
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

export const APP_FILES = ['app.js'];
// Browser load order: cashbook.js sits between app chunks and boot (app.js).
export const APP_LOAD_FILES = ['app.js'];
export const STYLE_FILES = ['style.css'];
export const WORKER_FILES = [
  'worker.js', 'config.js', 'core.js', 'users.js', 'chat.js', 'books.js',
  'push.js', 'routes-auth.js', 'routes-account.js', 'routes-social.js',
  'routes-cashbook.js', 'routes-lists.js', 'money.js', 'webpush.js',
];

export const readAppSource = () =>
  APP_FILES.map((f) => read(`../public/${f}`)).join('\n');
export const readStyleSource = () =>
  STYLE_FILES.map((f) => read(`../public/${f}`)).join('\n');
export const readWorkerSource = () =>
  WORKER_FILES.map((f) => read(`../src/${f}`)).join('\n');
