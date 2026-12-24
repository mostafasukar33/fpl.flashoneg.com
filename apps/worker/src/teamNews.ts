// أخبار الفرق (D68): عناوين وروابط وتواريخ بس من مصادر ثابتة مجانية، ومفيش أي بيانات مستخدم بتخرج.
// - Cloudflare بيرفض redirect: 'error' قبل ما الطلب يتبعت (ده كان سبب عطل D67)، فبنستخدم 'manual'، والتحويل
//   بيتتبع بإيدنا بس لنفس موقع المصدر (مرتين بالكتير). وبعد التصليح ظهر إن FFS بيحوّل الـ feed (301).
// - المصدر الأساسي Fantasy Football Scout، والاحتياطي BBC Sport (الدوري الإنجليزي).
// - آخر نتيجة ناجحة بتتحفظ في KV، وبتتعرض بتاريخها لو كل المصادر وقعت. وأي خبر أقدم من 7 أيام بيتشال وقت العرض.
// - الكاش: نتيجة جديدة 30 دقيقة، والفشل 10 دقايق، فالمصادر والـ KV مش بيتلمسوا غير مرة كل نص ساعة بالكتير لكل داتا سنتر.

export interface NewsItem {
  title: string;
  link: string;
  at: number;
  source: string;
  /** أول سطر من الوصف (من غير HTML)، عشان نلاقي أسامي اللاعيبة */
  desc?: string;
}

export interface SourceStatus {
  id: string;
  name: string;
  ok: boolean;
  /** كود الرد من المصدر لو رد */
  status?: number;
  /** سبب الفشل باختصار */
  error?: string;
  /** العنوان اللي جات منه الأخبار، أو اللي التحويل كان رايح له (من غير query) */
  via?: string;
  count?: number;
}

export interface NewsPayload {
  items: NewsItem[];
  /** امتى الأخبار دي اتجابت فعلًا من المصدر */
  fetchedAt: number | null;
  /** true = المصادر مش بترد دلوقتي، ودي آخر أخبار ناجحة */
  stale: boolean;
  sources: SourceStatus[];
}

const WEEK = 7 * 86400000;
const UA = 'fpl-pro-news/1.0 (+https://fpl.flashoneg.com)';
const NEWS_RE =
  /team news|press conference|training|injur|fitnes|suspen|ban\b|banned|misses|miss out|ruled out|doubt|sidelined|setback|return|back in|scan|hamstring|knee|ankle|groin|rotation|rested|line.?up|champions league|europa|conference league|european|cup|midweek|fpl notes/i;

interface Source {
  id: string;
  name: string;
  url: string;
  /** الدومينات اللي مسموح التحويل ليها (التحويل لأي مكان تاني = فشل) */
  hosts: string[];
  links: string[];
  filter: RegExp;
}

export const SOURCES: Source[] = [
  {
    id: 'ffs',
    name: 'Fantasy Football Scout',
    url: 'https://www.fantasyfootballscout.co.uk/feed/',
    hosts: ['fantasyfootballscout.co.uk'],
    links: ['https://www.fantasyfootballscout.co.uk/'],
    filter: NEWS_RE,
  },
  {
    id: 'bbc',
    name: 'BBC Sport',
    url: 'https://feeds.bbci.co.uk/sport/football/premier-league/rss.xml',
    hosts: ['bbci.co.uk', 'bbc.co.uk', 'bbc.com'],
    links: ['https://www.bbc.com/sport/', 'https://www.bbc.co.uk/sport/'],
    filter: NEWS_RE,
  },
];

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#821[67];|&#039;|&#39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&#822[01];|&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;|&#0?38;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** يقرا RSS ويرجّع الأخبار المهمة اللي في آخر أسبوع بس، من نفس دومين المصدر بس */
export function headlines(xml: string, now: number, src: Source = SOURCES[0]!): NewsItem[] {
  const rows: NewsItem[] = [];
  for (const item of xml.slice(0, 400000).split(/<item[\s>]/).slice(1, 61)) {
    const title = decode(item.match(/<title>(.*?)<\/title>/s)?.[1] ?? '').slice(0, 180);
    const link = decode(item.match(/<link>(.*?)<\/link>/s)?.[1] ?? '');
    const at = Date.parse(decode(item.match(/<pubDate>(.*?)<\/pubDate>/s)?.[1] ?? ''));
    const desc = decode(item.match(/<description>(.*?)<\/description>/s)?.[1] ?? '').slice(0, 240);
    if (!title || !src.links.some((p) => link.startsWith(p)) || !Number.isFinite(at) || at > now + 3600000 || now - at > WEEK) continue;
    if (src.filter.test(title) || src.filter.test(desc)) rows.push({ title, link, at, source: src.name, ...(desc ? { desc } : {}) });
  }
  return rows;
}

/** يدمج الأخبار من كل المصادر: من غير تكرار، والأحدث الأول، والأقدم من أسبوع يتشال */
export function mergeNews(lists: NewsItem[][], now: number, max = 12): NewsItem[] {
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const it of lists.flat().sort((a, b) => b.at - a.at)) {
    const k = it.link.split('?')[0]!;
    if (seen.has(k) || now - it.at > WEEK) continue;
    seen.add(k);
    out.push(it);
  }
  return out.slice(0, max);
}

/** النتيجة النهائية: لو فيه مصدر واحد على الأقل نجح يبقى جديد، ولو الكل وقع نرجع لآخر نتيجة ناجحة بتاريخها */
export function buildPayload(results: { status: SourceStatus; items: NewsItem[] }[], last: NewsPayload | null, now: number): NewsPayload {
  const sources = results.map((r) => r.status);
  if (sources.some((s) => s.ok)) return { items: mergeNews(results.map((r) => r.items), now), fetchedAt: now, stale: false, sources };
  if (last?.fetchedAt) return { items: mergeNews([last.items ?? []], now), fetchedAt: last.fetchedAt, stale: true, sources };
  return { items: [], fetchedAt: null, stale: false, sources };
}

/** التحويل مسموح بس لنفس موقع المصدر (أو دومين فرعي منه)، وبـ https */
export function allowedRedirect(src: Source, from: string, location: string | null): string | null {
  if (!location) return null;
  try {
    const u = new URL(location, from);
    if (u.protocol !== 'https:') return null;
    return src.hosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h)) ? u.toString() : null;
  } catch {
    return null;
  }
}

const short = (u: string) => {
  try {
    const x = new URL(u);
    return (x.hostname + x.pathname).slice(0, 120);
  } catch {
    return u.slice(0, 120);
  }
};

async function fetchSource(src: Source, now: number, fetcher: typeof fetch): Promise<{ status: SourceStatus; items: NewsItem[] }> {
  const base = { id: src.id, name: src.name };
  let url = src.url;
  try {
    for (let hop = 0; ; hop++) {
      const res = await fetcher(url, {
        redirect: 'manual',
        headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8' },
        signal: AbortSignal.timeout(6000),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        const next = allowedRedirect(src, url, loc);
        if (!next || hop >= 2) {
          return { status: { ...base, ok: false, status: res.status, error: next ? 'too_many_redirects' : 'redirect', ...(loc ? { via: short(new URL(loc, url).toString()) } : {}) }, items: [] };
        }
        url = next;
        continue;
      }
      const via = url === src.url ? {} : { via: short(url) };
      if (!res.ok) {
        const blocked = res.headers.get('cf-mitigated') ? 'blocked_challenge' : 'http_error';
        return { status: { ...base, ok: false, status: res.status, error: blocked, ...via }, items: [] };
      }
      const text = await res.text();
      if (!/<rss|<feed/i.test(text.slice(0, 2000))) return { status: { ...base, ok: false, status: res.status, error: 'not_rss', ...via }, items: [] };
      const items = headlines(text, now, src);
      return { status: { ...base, ok: true, status: res.status, count: items.length, ...via }, items };
    }
  } catch (e) {
    const msg = String((e as Error)?.name === 'TimeoutError' ? 'timeout' : (e as Error)?.message ?? e).slice(0, 120);
    return { status: { ...base, ok: false, error: msg }, items: [] };
  }
}

const KV_KEY = 'news:last';
const CACHE_KEY = 'https://fpl.flashoneg.com/__cache/team-news-v3';

/** الـ endpoint: كاش الداتا سنتر الأول، وبعده المصادر، وبعده آخر نتيجة ناجحة من KV */
export async function teamNewsResponse(
  kv: KVNamespace,
  ctx: ExecutionContext,
  headers: Record<string, string>,
  deps: { cache?: Cache; fetcher?: typeof fetch; now?: number } = {},
): Promise<Response> {
  const cache = deps.cache ?? (globalThis as unknown as { caches: { default: Cache } }).caches.default;
  const now = deps.now ?? Date.now();
  const key = new Request(CACHE_KEY);
  const hit = await cache.match(key);
  if (hit) {
    const out = new Response(hit.body, hit);
    for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
    out.headers.set('x-news-cache', 'hit');
    return out;
  }
  const fetcher = deps.fetcher ?? fetch;
  const results = await Promise.all(SOURCES.map((s) => fetchSource(s, now, fetcher)));
  const fresh = results.some((r) => r.status.ok);
  const last = fresh ? null : await kv.get<NewsPayload>(KV_KEY, 'json').catch(() => null);
  const payload = buildPayload(results, last, now);
  const ttl = fresh ? 1800 : 600;
  const body = JSON.stringify(payload);
  if (fresh && payload.items.length) ctx.waitUntil(kv.put(KV_KEY, body).catch(() => undefined));
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } })));
  return new Response(body, {
    headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-news-cache': 'miss' },
  });
}
