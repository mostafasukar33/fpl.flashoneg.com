#!/usr/bin/env bash
# Snapshot للـ Workers والـ routes والـ DNS والـ crons والـ KV على Cloudflare (قراية بس).
# التوكن من متغير البيئة cloudflare_api_token، ومبيتطبعش. الاستخدام: scripts/cf-snapshot.sh out.json
set -euo pipefail
ACC=dc15f3583e80c7272c652c7f7b5b4c87
ZONE=3d383634cf29dddb91d46fb1d5d2c2a9
API=https://api.cloudflare.com/client/v4
get() { curl -sf -H "Authorization: Bearer ${cloudflare_api_token:?}" "$API$1"; }
OUT=${1:?out file}
TMP=$(mktemp -d)
get "/accounts/$ACC/workers/scripts" > "$TMP/scripts.json"
get "/zones/$ZONE/workers/routes" > "$TMP/routes.json"
get "/zones/$ZONE/dns_records?per_page=500" > "$TMP/dns.json"
get "/accounts/$ACC/storage/kv/namespaces?per_page=100" > "$TMP/kv.json"
for s in $(python3 -c "import json,sys;print(' '.join(x['id'] for x in json.load(open('$TMP/scripts.json'))['result']))"); do
  get "/accounts/$ACC/workers/scripts/$s/schedules" > "$TMP/cron-$s.json" || echo '{"result":{"schedules":[]}}' > "$TMP/cron-$s.json"
done
get "/accounts/$ACC/workers/scripts/fpl-pro/secrets" > "$TMP/secrets.json" || echo '{"result":[]}' > "$TMP/secrets.json"
python3 - "$TMP" "$OUT" <<'PY'
import json,sys,os,glob
t,out=sys.argv[1],sys.argv[2]
L=lambda f: json.load(open(os.path.join(t,f)))['result']
snap={
 'workers': sorted([{'name':s['id'],'modified_on':s.get('modified_on')} for s in L('scripts.json')], key=lambda x:x['name']),
 'routes': sorted([{'pattern':r['pattern'],'script':r.get('script')} for r in L('routes.json')], key=lambda x:x['pattern']),
 'dns': sorted([{'type':d['type'],'name':d['name'],'content':d['content'],'proxied':d.get('proxied')} for d in L('dns.json')], key=lambda x:(x['name'],x['type'],x['content'])),
 'kv': sorted([{'title':k['title'],'id':k['id']} for k in L('kv.json')], key=lambda x:x['title']),
 'crons': {os.path.basename(f)[5:-5]: sorted(c['cron'] for c in json.load(open(f))['result']['schedules']) for f in sorted(glob.glob(os.path.join(t,'cron-*.json')))},
 'fpl_pro_secret_names': sorted(s['name'] for s in L('secrets.json')),
}
json.dump(snap,open(out,'w'),indent=1,ensure_ascii=False)
print(f"workers={len(snap['workers'])} routes={len(snap['routes'])} dns={len(snap['dns'])} kv={len(snap['kv'])} crons={sum(len(v) for v in snap['crons'].values())}")
PY
rm -rf "$TMP"
