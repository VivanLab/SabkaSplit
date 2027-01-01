#!/usr/bin/env python3
"""Deploy Travel Khata via the Muse Cloudflare connector API.

Two phases so the command line stays small (icons/libs are large):
1. Send only the asset manifest -> Cloudflare returns which file hashes it
   still needs (buckets) + a short-lived upload JWT.
2. Send only those files + Worker modules, upload assets, PUT the Worker.
The JWT passes through this process only; it is never printed or saved.

Creates/updates ONLY the `travel-khata` Worker (Static Assets + D1 binding).
Chess/dehaze are never touched. Existing secret/plain-text bindings are
preserved. D1 must already exist and be migrated; id from wrangler.toml.
"""
import base64
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CT = {
    "html": "text/html",
    "js": "application/javascript",
    "css": "text/css",
    "svg": "image/svg+xml",
    "webmanifest": "application/manifest+json",
    "png": "image/png",
    "json": "application/json",
}

GUNZIP_JS = """
  const gunzip=async(b64)=>{const bin=atob(b64);const bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    const buf=await new Response(new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return new Uint8Array(buf);};
  const b64of=(bytes)=>{let s='';for(let i=0;i<bytes.length;i+=8192)
    s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
"""


def execute(code: str) -> dict:
    out = subprocess.run(
        ["/opt/hatch/bin/cloudflare", "execute", "--arguments-json",
         json.dumps({"code": code, "truncate": False})],
        capture_output=True, text=True, timeout=300,
    )
    if out.returncode != 0:
        print(out.stdout[-2000:], file=sys.stderr)
        print(out.stderr[-1000:], file=sys.stderr)
        raise SystemExit(out.returncode)
    payload = json.loads(out.stdout)
    text = payload["content"][0]["text"]
    try:
        return json.loads(text)
    except Exception:
        print("connector reply:", text[:2000], file=sys.stderr)
        raise


def main() -> int:
    toml = open(os.path.join(ROOT, "wrangler.toml")).read()
    db_id = re.search(r'database_id\s*=\s*"([^"]+)"', toml).group(1)
    vars_section = re.search(r'\[vars\](.*?)(?=\n\[|\Z)', toml, re.S)
    plain_vars = {}
    if vars_section:
        for k, v in re.findall(r'^([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]*)"', vars_section.group(1), re.M):
            plain_vars[k] = v
    crons = re.findall(r'crons\s*=\s*\[([^\]]*)\]', toml)
    cron_list = re.findall(r'"([^"]+)"', crons[0]) if crons else []
    if db_id == "REPLACE_AFTER_D1_CREATE":
        print("database_id placeholder hai — pehle D1 banao", file=sys.stderr)
        return 1

    files, manifest = {}, {}
    public = os.path.join(ROOT, "public")
    for dirpath, _dirs, filenames in os.walk(public):
        for filename in sorted(filenames):
            full = os.path.join(dirpath, filename)
            name = os.path.relpath(full, public).replace(os.sep, "/")
            data = open(full, "rb").read()
            h = hashlib.sha256(data).hexdigest()[:32]
            manifest["/" + name] = {"hash": h, "size": len(data)}
            gz = base64.b64encode(gzip.compress(data, 9)).decode()
            files[h] = {
                "name": filename,
                "ct": CT.get(filename.rsplit(".", 1)[-1], "application/octet-stream"),
                # Badi file connector argv me nahi jaati (app.js >128KB gz-b64):
                # wo GitHub raw se fetch hoti hai, hash verify ke saath. Isliye
                # deploy se pehle GitHub push zaroori hai.
                "gz": gz if len(gz) <= 120000 else "",
                "url": ("https://raw.githubusercontent.com/VivanLab/SabkaSplit/main/public/" + name)
                       if len(gz) > 120000 else "",
            }
    # Worker ab chhote ES modules me hai; src ke saare .js upload hote hain
    # taaki naya module judne par deploy script chup-chaap purana na reh jaye.
    # Worker modules GitHub raw se fetch hote hain (hash verify ke saath):
    # saare modules ek connector argv me bhejna limit se bahar ho gaya hai,
    # isliye deploy se pehle GitHub push zaroori hai (large assets jaisa hi).
    mods = {}
    for n in sorted(os.listdir(os.path.join(ROOT, "src"))):
        if n.endswith(".js"):
            data = open(os.path.join(ROOT, "src", n), "rb").read()
            mods[n] = {
                "sha256": hashlib.sha256(data).hexdigest(),
                "url": "https://raw.githubusercontent.com/VivanLab/SabkaSplit/main/src/" + n,
            }

    # Phase 1: manifest only.
    phase1 = """
async () => {
  const MANIFEST=%s;
  const sess=await cloudflare.request({method:'POST',
    path:`/accounts/${accountId}/workers/scripts/travel-khata/assets-upload-session`,
    body:{manifest:MANIFEST}});
  return {jwt:sess.result.jwt, buckets:sess.result.buckets||[]};
}
""" % json.dumps(manifest)
    sess = execute(phase1)
    jwt, buckets = sess["jwt"], sess["buckets"]
    needed = {h: files[h] for bucket in buckets for h in bucket if h in files}
    print(f"assets: {len(manifest)} files, {len(needed)} need upload")

    # Phase 2: upload needed assets in small chunks (connector argv limit),
    # carrying the completion JWT between calls in this process only.
    groups, cur, cur_size = [], [], 0
    for h in needed:
        size = len(needed[h]["gz"])
        if cur and cur_size + size > 60000:
            groups.append(cur); cur, cur_size = [], 0
        cur.append(h); cur_size += size
    if cur:
        groups.append(cur)
    completion = jwt
    for i, group in enumerate(groups):
        upload = """
async () => {
  const FILES=%s, GROUP=%s, JWT=%s;
%s
  const form=new FormData();
  for(const h of GROUP){const f=FILES[h];let raw;
    if(f.url){const r=await fetch(f.url);if(!r.ok)return{stage:'fetch-large-asset',status:r.status,file:f.name};
      raw=new Uint8Array(await r.arrayBuffer());
      const digest=await crypto.subtle.digest('SHA-256',raw);
      const hex=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);
      if(hex!==h)return{stage:'large-asset-hash-mismatch',file:f.name,expected:h,got:hex};}
    else raw=await gunzip(f.gz);
    form.append(h,new Blob([b64of(raw)],{type:f.ct}),f.name);}
  const res=await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/assets/upload?base64=true`,
    {method:'POST',headers:{Authorization:`Bearer ${JWT}`},body:form});
  const j=await res.json().catch(()=>({}));
  if(!res.ok) return {stage:'assets-upload',status:res.status,errors:j.errors||j};
  return {uploaded:GROUP.length, jwt:(j.result&&j.result.jwt)||null};
}
""" % (json.dumps({h: needed[h] for h in group}), json.dumps(group),
       json.dumps(jwt), GUNZIP_JS)
        up = execute(upload)
        if up.get("stage"):
            print(json.dumps(up)[:2000]); return 1
        if up.get("jwt"):
            completion = up["jwt"]
        print(f"uploaded chunk {i+1}/{len(groups)} ({len(group)} files)")

    # Phase 3: modules + PUT worker with completion JWT.
    phase2 = """
async () => {
  const MODS=%s, DB_ID=%s, JWT=%s, PLAIN_VARS=%s, CRONS=%s;
%s
  let completion=JWT;
  let keep=[];
  try{const cur=await cloudflare.request({method:'GET',
    path:`/accounts/${accountId}/workers/scripts/travel-khata/settings`});
    keep=(cur.result.bindings||[]).filter(b=>b.type==='plain_text'&&!(b.name in PLAIN_VARS));
  }catch(e){keep=[];}
  const metadata={main_module:'worker.js',compatibility_date:'2026-12-01',keep_bindings:['secret_text'],
    bindings:[{type:'d1',name:'DB',id:DB_ID},{type:'assets',name:'ASSETS'},...keep,...Object.entries(PLAIN_VARS).map(([name,text])=>({type:'plain_text',name,text}))],
    assets:{jwt:completion,config:{not_found_handling:'single-page-application',
      run_worker_first:true}}};
  const form=new FormData();
  form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}));
  for(const [name,m] of Object.entries(MODS)){const r=await fetch(m.url);
    if(!r.ok)return{stage:'fetch-module',status:r.status,file:name};
    const raw=new Uint8Array(await r.arrayBuffer());
    const digest=await crypto.subtle.digest('SHA-256',raw);
    const hex=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
    if(hex!==m.sha256)return{stage:'module-hash-mismatch',file:name};
    form.append(name,new Blob([raw],{type:'application/javascript+module'}),name);}
  const put=await cloudflare.request({method:'PUT',
    path:`/accounts/${accountId}/workers/scripts/travel-khata`,body:form});
  let schedules=null;
  if(CRONS.length){try{const sc=await cloudflare.request({method:'PUT',
    path:`/accounts/${accountId}/workers/scripts/travel-khata/schedules`,
    body:CRONS.map(cron=>({cron}))});schedules=sc.result;}catch(e){schedules='schedules-error: '+e.message;}}
  let sub=null;
  try{const s=await cloudflare.request({method:'POST',
    path:`/accounts/${accountId}/workers/scripts/travel-khata/subdomain`,
    body:{enabled:true}});sub=s.result;}catch(e){sub='subdomain-error: '+e.message;}
  return {deployed:true,script_id:put.result&&put.result.id,
    etag:put.result&&put.result.etag,subdomain:sub,
    preserved_bindings:keep.map(b=>b.name),plain_vars:Object.keys(PLAIN_VARS),schedules};
}
""" % (json.dumps(mods), json.dumps(db_id), json.dumps(completion), json.dumps(plain_vars), json.dumps(cron_list), GUNZIP_JS)
    result = execute(phase2)
    print(json.dumps(result, indent=1)[:2000])
    return 0 if result.get("deployed") else 1


if __name__ == "__main__":
    raise SystemExit(main())
