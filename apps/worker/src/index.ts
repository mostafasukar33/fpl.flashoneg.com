import { parseBootstrapPartial } from '@fpl/core';
import { Brain } from './brain';
import type { Env } from './env';
import { FPL_BASE, FPL_UA, proxyFpl } from './fplProxy';

export { Brain };

const VERSION = 'phase0';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const brain = (env: Env) => env.BRAIN.get(env.BRAIN.idFromName('main'));

// ===== مؤقت للمرحلة 0: قياسات. هيتشال في المرحلة 1 =====
const SPIKE_IDS = [572, 112, 8, 115, 175, 68, 45, 154, 366, 411, 166, 385, 124, 31, 249];

async function fetchBootstrapText(): Promise<{ status: number; text: string }> {
  const r = await fetch(FPL_BASE + 'bootstrap-static/', { headers: { 'User-Agent': FPL_UA } });
  return { status: r.status, text: await r.text() };
}

function work(mode: string, text: string): number {
  if (mode === 'full') return (JSON.parse(text) as { elements: unknown[] }).elements.length;
  if (mode === 'partial') return parseBootstrapPartial(text, SPIKE_IDS)?.elements.size ?? -1;
  return text.length;
}

async function spike(url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!env.SPIKE_KEY || url.searchParams.get('k') !== env.SPIKE_KEY) return json({ error: 'not_found' }, 404);
  const what = url.pathname.split('/')[2];
  if (what === 'bench') {
    const mode = url.searchParams.get('mode') ?? 'none';
    const { status, text } = await fetchBootstrapText();
    const n = work(mode, text);
    console.log(JSON.stringify({ kind: 'bench', mode, status, bytes: text.length, n }));
    return json({ mode, status, bytes: text.length, n });
  }
  if (what === 'do') return json({ counter: await brain(env).incr('spike_counter') });
  if (what === 'kv') {
    const v = String(Date.now());
    await env.FPL_KV.put('spike:test', v, { expirationTtl: 3600 });
    return json({ wrote: v, read: await env.FPL_KV.get('spike:test') });
  }
  if (what === 'cache') {
    const key = new Request(new URL('/__spike_cache_probe', url).toString());
    await caches.default.put(key, new Response('x', { headers: { 'cache-control': 'max-age=300' } }));
    const m = await caches.default.match(key);
    return json({ cacheApiWorks: !!m });
  }
  if (what === 'fpl') {
    const paths = ['bootstrap-static/', 'fixtures/', 'event/14/live/', 'entry/3502303/', 'entry/3502303/history/', 'event-status/'];
    const out: Record<string, unknown> = {};
    for (const p of paths) {
      const r = await fetch(FPL_BASE + p, { headers: { 'User-Agent': FPL_UA } });
      const b = await r.arrayBuffer();
      out[p] = { status: r.status, bytes: b.byteLength, cfCache: r.headers.get('cf-cache-status'), server: r.headers.get('server') };
    }
    return json(out);
  }
  void ctx;
  return json({ error: 'unknown_spike' }, 404);
}
// ===== نهاية المؤقت =====

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === '/api/health') {
      const lastCron = await brain(env).getMeta('last_cron');
      return json({ ok: true, version: VERSION, now: new Date().toISOString(), lastCron });
    }
    if (p.startsWith('/api/fpl/')) return proxyFpl(req, p.slice('/api/fpl/'.length), ctx);
    if (p.startsWith('/spike/')) return spike(url, env, ctx);
    if (p.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    return env.ASSETS.fetch(req);
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // المرحلة 0: بنقيس الـ CPU الحقيقي للـ cron بالتبادل: قراية جزئية / parse كامل
    const minute = new Date(event.scheduledTime).getUTCMinutes();
    const mode = minute % 2 === 0 ? 'partial' : 'full';
    const { status, text } = await fetchBootstrapText();
    const n = status === 200 ? work(mode, text) : -1;
    console.log(JSON.stringify({ kind: 'cron', mode, status, bytes: text.length, n }));
    ctx.waitUntil(brain(env).setMeta('last_cron', { at: new Date(event.scheduledTime).toISOString(), mode, status, n }));
  },
} satisfies ExportedHandler<Env>;
