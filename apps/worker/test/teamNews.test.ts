import { describe, it, expect } from 'vitest';
import { headlines, mergeNews, buildPayload, teamNewsResponse, allowedRedirect, SOURCES, type NewsPayload } from '../src/teamNews';

const NOW = Date.UTC(2026, 11, 16);
const date = (ms: number) => new Date(ms).toUTCString();
const ffsItem = (title: string, at = NOW - 86400000, domain = 'www.fantasyfootballscout.co.uk') =>
  `<item><title>${title}</title><link>https://${domain}/a/${encodeURIComponent(title)}</link><pubDate>${date(at)}</pubDate></item>`;
const bbcItem = (title: string, desc: string, at = NOW - 3600000) =>
  `<item><title><![CDATA[${title}]]></title><description><![CDATA[${desc}]]></description>` +
  `<link>https://www.bbc.com/sport/football/articles/x${title.length}?at_medium=RSS&amp;at_campaign=rss</link><pubDate>${date(at)}</pubDate></item>`;
const rss = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel>${items}</channel></rss>`;

describe('أخبار الفرق (D68)', () => {
  it('Fantasy Football Scout: الأخبار المهمة بس، من نفس الموقع، خلال أسبوع', () => {
    const xml = ffsItem('Team news &amp; training') + ffsItem('gossip') + ffsItem('injury', NOW, 'other.org') + ffsItem('Press conference', NOW - 8 * 86400000);
    expect(headlines(xml, NOW).map((x) => x.title)).toEqual(['Team news & training']);
    expect(headlines(xml, Date.UTC(2026, 11, 24))).toEqual([]);
  });

  it('BBC: CDATA والوصف والرابط فيه &amp;، وبيتقبل لو الخبر في الوصف', () => {
    const xml = rss(bbcItem('Arsenal boss gives update', 'Saka faces a late fitness test') + bbcItem('Transfer gossip', 'Rumours'));
    const r = headlines(xml, NOW, SOURCES[1]);
    expect(r).toHaveLength(1);
    expect(r[0]!.link).toContain('?at_medium=RSS&at_campaign=rss');
    expect(r[0]!.desc).toBe('Saka faces a late fitness test');
    expect(r[0]!.source).toBe('BBC Sport');
  });

  it('الدمج: من غير تكرار، الأحدث الأول، والأقدم من أسبوع يتشال', () => {
    const a = { title: 'a', link: 'https://x/1?u=1', at: NOW - 1000, source: 's' };
    const b = { title: 'b', link: 'https://x/1?u=2', at: NOW - 500, source: 's' };
    const c = { title: 'c', link: 'https://x/2', at: NOW - 8 * 86400000, source: 's' };
    expect(mergeNews([[a], [b, c]], NOW).map((x) => x.title)).toEqual(['b']);
  });

  it('لو كل المصادر وقعت: آخر أخبار ناجحة بتاريخها الحقيقي، والقديم منها مايتعرضش', () => {
    const fail = [{ status: { id: 'ffs', name: 'F', ok: false, error: 'x' }, items: [] }];
    const last: NewsPayload = {
      fetchedAt: NOW - 3 * 3600000,
      stale: false,
      sources: [],
      items: [
        { title: 'new', link: 'https://x/1', at: NOW - 86400000, source: 'F' },
        { title: 'old', link: 'https://x/2', at: NOW - 9 * 86400000, source: 'F' },
      ],
    };
    const p = buildPayload(fail, last, NOW);
    expect(p.stale).toBe(true);
    expect(p.fetchedAt).toBe(NOW - 3 * 3600000);
    expect(p.items.map((x) => x.title)).toEqual(['new']);
    expect(buildPayload(fail, null, NOW)).toMatchObject({ items: [], fetchedAt: null, stale: false });
  });
});

describe('endpoint أخبار الفرق', () => {
  function env(kvStart: string | null = null) {
    const store = new Map<string, Response>();
    const cache = {
      match: async (r: Request) => store.get(r.url)?.clone(),
      put: async (r: Request, res: Response) => void store.set(r.url, res),
    } as unknown as Cache;
    let kvVal = kvStart;
    const kv = {
      get: async () => (kvVal ? JSON.parse(kvVal) : null),
      put: async (_k: string, v: string) => void (kvVal = v),
    } as unknown as KVNamespace;
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) } as unknown as ExecutionContext;
    return { cache, kv, ctx, waits, kvVal: () => kvVal };
  }

  it('بيطلب redirect: manual (Cloudflare بيرفض error، ده كان عطل D67) وبيحفظ آخر نتيجة ناجحة', async () => {
    const e = env();
    const inits: RequestInit[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      inits.push(init);
      if (url.includes('bbc')) return new Response('nope', { status: 403, headers: { 'cf-mitigated': 'challenge' } });
      return new Response(rss(ffsItem('Team news: Saka doubt')), { status: 200 });
    }) as unknown as typeof fetch;
    const res = await teamNewsResponse(e.kv, e.ctx, {}, { cache: e.cache, fetcher, now: NOW });
    await Promise.all(e.waits);
    const p = (await res.json()) as NewsPayload;
    expect(inits.every((i) => i.redirect === 'manual')).toBe(true);
    expect(p.stale).toBe(false);
    expect(p.items.map((x) => x.title)).toEqual(['Team news: Saka doubt']);
    expect(p.sources.find((s) => s.id === 'bbc')).toMatchObject({ ok: false, status: 403, error: 'blocked_challenge' });
    expect(JSON.parse(e.kvVal()!).items).toHaveLength(1);
    // الطلب التاني من الكاش، من غير ما يكلم المصادر
    const again = await teamNewsResponse(e.kv, e.ctx, {}, { cache: e.cache, fetcher: (() => { throw new Error('no'); }) as unknown as typeof fetch, now: NOW });
    expect(again.headers.get('x-news-cache')).toBe('hit');
  });

  it('المصادر واقعة أو بتحوّل لعنوان تاني: نرجع لآخر نتيجة ناجحة ومانكتبش فوقها', async () => {
    const saved: NewsPayload = { fetchedAt: NOW - 7200000, stale: false, sources: [], items: [{ title: 'Injury news', link: 'https://x/1', at: NOW - 86400000, source: 'F' }] };
    const e = env(JSON.stringify(saved));
    const fetcher = (async (url: string) =>
      url.includes('bbc') ? new Response(null, { status: 301, headers: { location: 'https://elsewhere' } }) : Promise.reject(new TypeError('boom'))) as unknown as typeof fetch;
    const res = await teamNewsResponse(e.kv, e.ctx, {}, { cache: e.cache, fetcher, now: NOW });
    await Promise.all(e.waits);
    const p = (await res.json()) as NewsPayload;
    expect(p).toMatchObject({ stale: true, fetchedAt: NOW - 7200000 });
    expect(p.items).toHaveLength(1);
    expect(p.sources.map((s) => s.error)).toEqual(['boom', 'redirect']);
    expect(JSON.parse(e.kvVal()!)).toEqual(saved);
  });

  it('التحويل (301) لنفس الموقع بيتتبع، ولموقع تاني لأ', async () => {
    const e = env();
    const seen: string[] = [];
    const fetcher = (async (url: string) => {
      seen.push(url);
      if (url === SOURCES[0]!.url) return new Response(null, { status: 301, headers: { location: '/feed' } });
      if (url === 'https://www.fantasyfootballscout.co.uk/feed') return new Response(rss(ffsItem('Team news: Saka doubt')), { status: 200 });
      return new Response(null, { status: 302, headers: { location: 'https://evil.example/rss' } });
    }) as unknown as typeof fetch;
    const p = (await (await teamNewsResponse(e.kv, e.ctx, {}, { cache: e.cache, fetcher, now: NOW })).json()) as NewsPayload;
    expect(p.sources[0]).toMatchObject({ ok: true, count: 1, via: 'www.fantasyfootballscout.co.uk/feed' });
    expect(p.sources[1]).toMatchObject({ ok: false, status: 302, error: 'redirect', via: 'evil.example/rss' });
    expect(seen).not.toContain('https://evil.example/rss');
  });

  it('التحويل: https بس، ودومين فرعي من نفس الموقع مسموح', () => {
    const ffs = SOURCES[0]!;
    expect(allowedRedirect(ffs, ffs.url, 'https://fantasyfootballscout.co.uk/feed/')).toBe('https://fantasyfootballscout.co.uk/feed/');
    expect(allowedRedirect(ffs, ffs.url, 'http://www.fantasyfootballscout.co.uk/feed/')).toBeNull();
    expect(allowedRedirect(ffs, ffs.url, 'https://fantasyfootballscout.co.uk.evil.com/')).toBeNull();
    expect(allowedRedirect(SOURCES[1]!, SOURCES[1]!.url, 'https://www.bbc.co.uk/x')).toBe('https://www.bbc.co.uk/x');
  });
});
