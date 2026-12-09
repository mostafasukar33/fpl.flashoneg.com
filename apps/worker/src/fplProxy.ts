/**
 * Proxy لـ FPL API: بيعدّي الرد زي ما هو من غير JSON.parse (عشان الـ CPU)،
 * ومسموح بمسارات معينة بس (مش open proxy)، ومعاه كاش لكل endpoint.
 */
export const FPL_BASE = 'https://fantasy.premierleague.com/api/';
export const FPL_UA = 'Mozilla/5.0 (compatible; FPLPro/0.1; personal)';

interface Rule {
  re: RegExp;
  /** مدة الكاش على السيرفر بالثواني */
  ttl: number;
  /** الـ query params المسموحة (أرقام بس) */
  params?: string[];
}

const RULES: Rule[] = [
  { re: /^bootstrap-static\/$/, ttl: 300 },
  { re: /^fixtures\/$/, ttl: 600, params: ['event'] },
  { re: /^event-status\/$/, ttl: 60 },
  { re: /^event\/\d{1,2}\/live\/$/, ttl: 60 },
  { re: /^entry\/\d{1,10}\/$/, ttl: 600 },
  { re: /^entry\/\d{1,10}\/history\/$/, ttl: 600 },
  { re: /^entry\/\d{1,10}\/transfers\/$/, ttl: 600 },
  { re: /^entry\/\d{1,10}\/event\/\d{1,2}\/picks\/$/, ttl: 600 },
  { re: /^leagues-classic\/\d{1,10}\/standings\/$/, ttl: 600, params: ['page_standings', 'page_new_entries', 'phase'] },
  { re: /^element-summary\/\d{1,5}\/$/, ttl: 1800 },
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export function matchRule(path: string): Rule | undefined {
  return RULES.find((r) => r.re.test(path));
}

export async function proxyFpl(req: Request, path: string, ctx: ExecutionContext): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const rule = matchRule(path);
  if (!rule) return json({ error: 'not_allowed' }, 404);

  const incoming = new URL(req.url);
  const qs = new URLSearchParams();
  for (const [k, v] of incoming.searchParams) {
    if (!rule.params?.includes(k) || !/^\d{1,6}$/.test(v)) return json({ error: 'bad_param', param: k }, 400);
    qs.set(k, v);
  }
  const suffix = path + (qs.size ? `?${qs}` : '');
  const cacheKey = new Request(new URL(`/__fplcache/${suffix}`, req.url).toString());
  const cache = caches.default;

  const hit = await cache.match(cacheKey);
  if (hit) {
    const r = new Response(hit.body, hit);
    r.headers.set('x-fpl-cache', 'HIT');
    return r;
  }

  let upstream: Response;
  try {
    upstream = await fetch(FPL_BASE + suffix, { headers: { 'User-Agent': FPL_UA, Accept: 'application/json' } });
  } catch {
    return json({ error: 'upstream_unreachable' }, 502);
  }
  if (upstream.status === 404) return json({ error: 'not_found' }, 404);
  if (!upstream.ok) {
    // 503 من FPL = "The game is being updated" حوالين الديدلاين
    return json({ error: upstream.status === 503 ? 'fpl_updating' : 'upstream_error', status: upstream.status }, upstream.status === 503 ? 503 : 502);
  }

  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': `public, max-age=${Math.min(rule.ttl, 60)}`,
    'x-fpl-cache': 'MISS',
  };
  const out = new Response(upstream.body, { status: 200, headers });
  const stored = new Response(out.clone().body, { headers: { ...headers, 'cache-control': `public, max-age=${rule.ttl}` } });
  ctx.waitUntil(cache.put(cacheKey, stored));
  return out;
}
