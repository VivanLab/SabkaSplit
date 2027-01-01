#!/usr/bin/env python3
"""Apply D1 migrations in ONE connector call (approval budget).

Usage: python3 scripts/migrate.py migrations/0025_x.sql [more.sql ...]
All statements run in order inside a single execute() JS loop.
"""
import json, os, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_ID = re.search(r'database_id\s*=\s*"([^"]+)"',
                  open(os.path.join(ROOT, "wrangler.toml")).read()).group(1)

def main():
    stmts = []
    for f in sys.argv[1:]:
        sql = open(os.path.join(ROOT, f) if not os.path.isabs(f) else f).read()
        for s in sql.split(";"):
            clean = "\n".join(l for l in s.splitlines()
                              if not l.strip().startswith("--")).strip()
            if clean:
                stmts.append(clean)
    code = """async () => {
  const out = [];
  for (const sql of %s) {
    const r = await cloudflare.request({method:'POST',
      path:`/accounts/${accountId}/d1/database/%s/query`, body:{sql}});
    out.push(r.result[0].success);
  }
  return out;
}""" % (json.dumps(stmts), DB_ID)
    out = subprocess.run(["/opt/hatch/bin/cloudflare", "execute",
                          "--arguments-json",
                          json.dumps({"code": code, "truncate": False})],
                         capture_output=True, text=True, timeout=300)
    if out.returncode != 0:
        print(out.stdout[-2000:], file=sys.stderr); return out.returncode
    print("migrations applied:", json.loads(json.loads(out.stdout)["content"][0]["text"]))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
