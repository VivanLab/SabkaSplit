# SabkaSplit — instructions for developers and AI agents

Before doing any work in this repository:

1. Read **`README.md`** — full product history, current live version, and
   per-release state.
2. Read **`ROADMAP.md`** — what remains, in priority order, with owner
   blockers and decisions that must not change silently.
3. Start from the highest unchecked roadmap item unless the owner directs
   otherwise. When you finish an item, update `ROADMAP.md` (check it off,
   move it to Done with version/date) in the same commit.

Hard rules:

- **Deploy only on the owner's explicit word.** Batch local changes while a
  no-deploy hold stands. State merged / deployed / verified-live separately;
  nothing is "fixed" until the owner's phone confirms it.
- **Never commit or push** secrets/API keys, the Android signing keystore or
  passwords, D1 backups, or private user files (especially the owner's
  Cashbook PDFs). Tests use synthetic fixtures only.
- **Approval batching:** group connector calls — grouped backup
  (`scripts/backup-d1.py`), one-call migrations (`scripts/migrate.py`), one
  GitHub snapshot push. Target ~3–4 approvals per deploy, not 20.
- Free app forever: no ads, no Premium, no payment gateway. Public UI is
  clean professional English. Safe Chat is not end-to-end encrypted — never
  claim E2E.
- Cost-bearing features need the owner's explicit approval with the real
  price first. Email verification is approved only at zero cost.
- Do not regress locked/working flows (one-screen entry sheet, entry
  permission model, import preview/duplicate/undo safety). Prove no
  data/balance change before deploying risky changes.
