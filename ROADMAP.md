# SabkaSplit Roadmap

> **For every future developer or AI:** read this file and `README.md` before
> starting work. This is the living list of what remains. When an item is
> finished, move it to **Done** with the version/date and update this file in
> the same commit. Do not deploy unless the owner explicitly says so.

Last updated: **2027-01-01**
Current live version: **ss-v1.12.81** at
<https://travel-khata.wingames.workers.dev>
GitHub: <https://github.com/VivanLab/SabkaSplit> (public)

## Product rules that must not change silently

- Free app: no ads, no Premium paywall, no payment gateway. UPI money moves
  bank-to-bank outside the app.
- Public UI copy is clean professional English.
- Entry sheet is locked one-screen; do not regress working flows.
- Every member can edit/delete entries — this is the owner's explicit
  decision (2026-12-30), not a bug to "fix".
- Safe Chat is **not** end-to-end encrypted. Never claim E2E.
- No other-app login/scraping for import. File upload (CSV/PDF) only.
- Cost-bearing features need the owner's explicit approval with the real
  price stated first. Email verification is approved **only at zero cost**.
- Deploy only on the owner's word. State merged / deployed / verified-live
  separately. Nothing is "fixed" until the owner's phone confirms it.
- Never commit secrets, signing keys, D1 backups, or private user files
  (especially the owner's Cashbook PDFs). Synthetic fixtures only in tests.
- Batch connector calls during deploy (grouped backup, one-call migrations,
  one GitHub snapshot) so approvals stay around 3–4, not 20.

## Priority — decided, do these next (in this order)

### 1. Play Store launch

- [ ] Find which Google account holds the old Play Developer account.
      Known: `vjhecg@gmail.com` does **not** have one (Play Console asked to
      create a new account, 2026-12-30). Try the owner's other accounts in
      Play Console (Switch accounts); a dashboard opening directly means
      that mail has the account. Also search each Gmail for the $25
      developer-registration receipt.
  - **Owner blocker:** only the owner can sign in to his Google accounts.
  - If no old account exists: new personal account costs **$25 one-time**
    and needs identity verification, 2-step verification, and a
    **12-tester / 14-day closed test** before production. An account created
    before 13 Nov 2023 avoids the closed-test requirement.
  - Do not create/pay for an account without the owner's explicit decision.
- [ ] Build the public `/delete-account` page (Play requires a web account
      deletion request route).
- [ ] Produce Play Store screenshots from demo data (never real data).
- [ ] Listing pack already prepared (name, descriptions, Data safety,
      content rating) — reuse it; AAB is ready
      (`~/workspace/your_files/sabkasplit-android/`, package
      `com.travelkhata.app`, v1.1.0). After Play upload, update
      `/.well-known/assetlinks.json` with the Play App Signing fingerprint.
  - Signing keystore lives outside git and must be backed up; losing it
    blocks same-signature updates forever.

### 2. Email verification activation (zero-cost condition)

- Code is already live but **inactive**: migration
  `0019_email_verification.sql` applied, existing users grandfathered,
  `email_verification:false` / `email_reset:false` in `/api/config`.
- [ ] Owner creates a free **Brevo** account, verifies sender email + phone,
      and supplies the API key through secure entry (never chat).
  - Brevo free: 300 emails/day, no card, no domain purchase needed.
  - Caveats: From shows a Brevo address (replies go to the owner's Gmail);
    free account may be deleted after 4 months without login.
  - **Owner blocker:** account creation/sender/phone verification.
- [ ] Set `BREVO_API_KEY` + `EMAIL_FROM` Worker secrets, verify config
      flips true, run a real signup verification email test and a
      password-reset email test before calling it active.
- If Brevo stops being free, stop and tell the owner — do not switch to a
  paid route silently.

### 3. Support email

- [ ] Owner provides a real support email; replace the placeholder in
      Privacy/Terms. Do not invent one.
  - **Owner blocker:** the address itself.

### 4. Owner phone testing (confirm before calling anything fixed)

- [ ] ss-v1.12.81: date wheel (report + entry), Full app lock
      set/background/reopen/push-tap, Admin one-row stats, Cashbook blue
      status bar (full close/reopen once; remove/re-add from Home Screen if
      still white), Import Complete → All done.
- [ ] Earlier still-unconfirmed flows: chat keyboard one-tap/no-overlap,
      Cashbook delete, statement PDFs, settlement objection flow, push
      controls, Google sign-in on phone, ₹1 UPI scan test, Android APK
      install. Believe the owner's screenshot over any local test.

## Useful next features — approved direction, not yet built

- [ ] **Cashbook Excel export/import** (XLSX), same preview/duplicate/undo
      safety as CSV/PDF import.
- [ ] **Cashbook day closing** — close a day and lock its balance.
- [ ] **Safe Chat report button** (abuse reporting) plus remaining small
      security hardening from the 2026-12-30 re-audit (8.5/10): SRI/CSP
      tightening, CSRF token, password strength/leaked check, error-message
      and signup-enumeration closure, logout-all-devices.
- [ ] **Own domain** `sabkasplit.in` (~₹554/year, checked 2026-12-25,
      **not bought**). If bought: attach to the Worker and update OAuth
      redirect, Turnstile hostname, manifest/canonical/SEO, assetlinks,
      push and Brevo sender as needed; keep the workers.dev URL working
      through the transition. Purchase is the owner's step.
- [ ] **Binary files on GitHub** — 25 binary assets (icons, splash images,
      `noto-devanagari.woff2`, `noto-pdf.ttf`, Gradle wrapper JAR) are not
      in the repo because the connector snapshot cannot push binaries.
      Icons/fonts regenerate from pushed scripts; find a route to get the
      binaries in so the whole project lives in one place.

## Later / optional — only if the owner asks

- Multi-currency support (today INR only; non-INR import rows are flagged,
  never silently converted).
- Multiple payers on one expense.
- Guest members without an account.
- Excel/JSON import for Split (Cashbook Excel is listed above).
- Hindi language toggle (UI is English by owner's order).
- iPhone App Store native app (Apple developer account ~$99/year).
- Mobile OTP login (recurring per-SMS cost — needs explicit cost approval).
- Chat extras: archive, photo messages, typing indicator, online status,
  entry comments, WebSocket realtime — only on request; watch the free
  Cloudflare request budget (100k requests/day shared across the owner's
  Workers).

## Explicitly not planned

- Premium tier / ads / payment gateway.
- Other-app login or scraping to import data (owner dropped this
  2026-12-31; file upload only).
- Cloud AI bill scanning (owner chose free on-device scan, 2026-12-25).
- GST/inventory/loans/udhar modules in Cashbook — it stays a simple daily
  cashbook.

## Done (recent)

- **ss-v1.12.81 (2027-01-01, live):** competitor date wheel, Full app lock
  separate from Safe Chat lock, Admin one-row stats + neat account list,
  iOS status-bar colour fix; includes ss-v1.12.80 import Complete button,
  import-page text cleanup, competitor report typography. Tests 360/360.
- **ss-v1.12.79 (2027-01-01, live):** self-adjusting Cashbook/Split PDF+CSV
  import verified exact on four real statement PDFs (synthetic fixtures in
  repo only).
- **ss-v1.12.76 (2027-01-01, live):** reference-format Cashbook + Split
  statement PDFs, thinner typography.
- **ss-v1.12.67 (2026-12-31, live):** immediate settle + objection flow.
- **ss-v1.12.66 (2026-12-31, live):** CSV import + sample, push
  notification controls, email-verification code (inactive, see above).
- **ss-v1.12.64 (2026-12-30, live):** Turnstile captcha, settlement cap,
  72-hour invite expiry.

## How to update this file

1. Before starting: read `README.md` (full history/state) and this roadmap.
2. Pick the highest unchecked item unless the owner directs otherwise.
3. When finished: check the box, note version/date, move it to **Done**,
   and commit the roadmap change with the work.
4. If the owner changes a decision, record the new decision and date here —
   do not silently drop items.
5. Keep owner blockers explicit so nobody waits on a step only the owner
   can do, and never present such a feature as live before that step.
