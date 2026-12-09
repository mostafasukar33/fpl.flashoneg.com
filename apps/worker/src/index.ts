import { Brain } from './brain';
import type { Env } from './env';
import { proxyFpl } from './fplProxy';

export { Brain };

const VERSION = 'phase0';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const brain = (env: Env) => env.BRAIN.get(env.BRAIN.idFromName('main'));

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === '/api/health') {
      const lastCron = await brain(env).getMeta('last_cron');
      return json({ ok: true, version: VERSION, now: new Date().toISOString(), lastCron });
    }
    if (p.startsWith('/api/fpl/')) return proxyFpl(req, p.slice('/api/fpl/'.length), ctx);
    if (p.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    return env.ASSETS.fetch(req);
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // لحد المرحلة 1: نبضة بس. المحرك الحقيقي (الجدولة والإشعارات) بييجي في المرحلة 1.
    ctx.waitUntil(brain(env).setMeta('last_cron', { at: new Date(event.scheduledTime).toISOString(), cron: event.cron }));
  },
} satisfies ExportedHandler<Env>;
