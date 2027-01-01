#!/usr/bin/env python3
"""Backup Travel Khata D1 (all tables) to backups/ as JSON, keep last 7.

Uses the Muse Cloudflare connector. Backup contains user data incl.
password hashes — keep private, never share or print contents.
Restore: see README "Backup & restore".
"""
import json, os, re, subprocess, sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_ID = re.search(r'database_id\s*=\s*"([^"]+)"', open(os.path.join(ROOT, "wrangler.toml")).read()).group(1)
# password_reset_tokens deliberately excluded: short-lived secrets, no restore value.
TABLES = ["users", "sessions", "rate_limits", "lists", "list_members",
          "entries", "entry_splits", "settlements", "settlement_objections", "history", "friendships",
          "entry_photos", "chat_messages", "chat_reads", "dm_messages", "dm_reads", "user_blocks", "chat_reactions", "dm_reactions", "chat_mutes", "dm_mutes", "chat_pins", "dm_pins", "chat_clears", "dm_clears", "push_subscriptions", "cash_entries", "cash_entry_photos", "import_batches"]


def execute(code):
    out = subprocess.run(["/opt/hatch/bin/cloudflare", "execute", "--arguments-json",
                          json.dumps({"code": code, "truncate": False})],
                         capture_output=True, text=True, timeout=300)
    if out.returncode != 0:
        print(out.stdout[-2000:], file=sys.stderr); print(out.stderr[-1000:], file=sys.stderr)
        raise SystemExit(out.returncode)
    return json.loads(json.loads(out.stdout)["content"][0]["text"])


def query_all(tables):
    # One connector call for all tables (fewer approvals, faster).
    code = """async () => {
  const out = {};
  for (const t of %s) {
    const r = await cloudflare.request({method:'POST',
      path:`/accounts/${accountId}/d1/database/%s/query`,
      body:{sql:'SELECT * FROM ' + t}});
    out[t] = r.result[0].results;
  }
  return out;
}""" % (json.dumps(tables), DB_ID)
    return execute(code)


def query_grouped():
    # Approval budget: 1 call for all small tables + cash_entries in
    # 3000-row chunks (connector response cap ~4MB). ~4 calls total
    # at current size, instead of one call per table.
    small = [t for t in TABLES if t != "cash_entries"]
    tables = query_all(small)
    rows, off = [], 0
    while True:
        code = """async () => {
  const r = await cloudflare.request({method:'POST',
    path:`/accounts/${accountId}/d1/database/%s/query`,
    body:{sql:'SELECT * FROM cash_entries LIMIT 3000 OFFSET %d'}});
  return r.result[0].results;
}""" % (DB_ID, off)
        batch = execute(code); rows += batch
        if len(batch) < 3000:
            break
        off += 3000
    tables["cash_entries"] = rows
    return tables


def main():
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    data = {"exported_at": stamp, "database": "travel-khata-db",
            "tables": query_grouped()}
    for t in TABLES:
        print(f"{t}: {len(data['tables'][t])} rows")
    bdir = os.path.join(ROOT, "backups"); os.makedirs(bdir, exist_ok=True)
    # Validate every table came back before writing anything.
    missing = [t for t in TABLES if t not in data["tables"]]
    assert not missing, f"backup missing tables: {missing}"
    path = os.path.join(bdir, f"travel-khata-d1-{stamp}.json")
    # Write to a temp name and rename only when complete, so a run that
    # dies mid-write never leaves a half-written file that looks like a backup.
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)
    size = os.path.getsize(path)
    assert size > 100, "backup suspiciously small"
    # retention: keep newest 7
    files = sorted(f for f in os.listdir(bdir) if f.startswith("travel-khata-d1-") and f.endswith(".json"))
    for old in files[:-7]:
        os.remove(os.path.join(bdir, old)); print("pruned", old)
    print(f"backup ok: {path} ({size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
