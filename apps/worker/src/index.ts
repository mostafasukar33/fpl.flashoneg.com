import { scoutResponse } from './scout';
import { teamNewsResponse } from './teamNews';
import { Brain, VERSION, type ApiResult } from './brain';
import { ALLOWED_ORIGINS, type Env } from './env';
import { proxyFpl } from './fplProxy';

export { Brain };

const brain = (env: Env) => env.BRAIN.get(env.BRAIN.idFromName('main'));

function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
  });

/** المسار + الميثود → العملية جوه الـ DO */
const ROUTES: Record<string, string> = {
  'POST /api/device': 'register',
  'DELETE /api/device': 'device.delete',
  'GET /api/settings': 'settings.get',
  'PUT /api/settings': 'settings.put',
  'POST /api/subscribe': 'subscribe',
  'POST /api/unsubscribe': 'unsubscribe',
  'POST /api/test-push': 'test-push',
  'GET /api/inbox': 'inbox',
  'POST /api/inbox/read': 'inbox.read',
  'GET /api/status': 'status',
  'GET /api/team': 'team',
  'GET /api/model': 'model',
  'GET /api/plan': 'plan.get',
  'PUT /api/plan': 'plan.put',
  'GET /api/dataset': 'dataset',
  'GET /api/league': 'league',
  'GET /api/season': 'season',
  'GET /api/ledger': 'ledger',
};

function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);

    const origin = req.headers.get('Origin');
    const cors = corsHeaders(origin);
    // CORS للدومين بس: أي origin تاني مرفوض (الطلبات من غير Origin زي curl بتعدّي، والتوكن هو الحماية)
    if (origin && origin !== url.origin && !cors['Access-Control-Allow-Origin']) return json({ error: 'origin_not_allowed' }, 403);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (p === '/api/health') return json({ ok: true, version: VERSION, now: new Date().toISOString() }, 200, cors);
    if (p === '/api/push/key') return json({ publicKey: env.VAPID_PUBLIC_KEY ?? null }, 200, { ...cors, 'cache-control': 'public, max-age=3600' });
    if (p === '/api/scout-xi' && req.method === 'GET') return scoutResponse(ctx, cors);
    if (p === '/api/team-news' && req.method === 'GET') {
      try {
        return await teamNewsResponse(env.FPL_KV, ctx, cors);
      } catch (e) {
        return json({ error: 'news_unavailable', reason: String((e as Error)?.message ?? e).slice(0, 120) }, 503, cors);
      }
    }
    if (p.startsWith('/api/fpl/')) {
      const r = await proxyFpl(req, p.slice('/api/fpl/'.length), ctx);
      const out = new Response(r.body, r);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    }

    if (p.startsWith('/api/admin/')) {
      if (!timingSafeEqual(req.headers.get('x-admin-key') ?? '', env.ADMIN_KEY ?? '')) return json({ error: 'unauthorized' }, 401);
      if (p === '/api/admin/tick' && req.method === 'POST') return json(await brain(env).tick(Date.now(), true));
      if (p === '/api/admin/state') return json(await brain(env).adminState());
      return json({ error: 'not_found' }, 404);
    }

    const op = ROUTES[`${req.method} ${p}`];
    if (!op) return json({ error: 'not_found' }, 404, cors);
    let body: unknown = req.method === 'GET' ? Object.fromEntries(url.searchParams) : null;
    if (req.method === 'POST' || req.method === 'PUT') {
      const text = await req.text();
      if (text.length > 16_384) return json({ error: 'too_large' }, 413, cors);
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        return json({ error: 'bad_json' }, 400, cors);
      }
    }
    const auth = req.headers.get('Authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : null;
    const r = (await brain(env).api(op, token, body, {
      ip: req.headers.get('CF-Connecting-IP') ?? undefined,
      ua: req.headers.get('User-Agent') ?? undefined,
    })) as unknown as ApiResult;
    // الردود الكبيرة (الموديل والبيانات) بترجع نص جاهز من غير ما تتفك وتتجمع تاني
    if (typeof r.raw === 'string')
      return new Response(r.raw, {
        status: r.status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...cors },
      });
    return json(r.body, r.status, cors);
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // نبضة كل دقيقة: الـ DO بيقرر فيه شغل ولا لأ، ولو مفيش بيطلع على طول
    ctx.waitUntil(brain(env).tick(event.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
