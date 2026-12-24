import type { ScoutXI } from '@fpl/core';

const source = 'https://www.fantasyfootballscout.co.uk/team-news';
const names = ['Arsenal','Aston Villa','Bournemouth','Brentford','Brighton and Hove Albion','Chelsea','Coventry City','Crystal Palace','Everton','Fulham','Hull City','Ipswich Town','Leeds United','Liverpool','Manchester City','Manchester United','Newcastle United','Nottingham Forest','Sunderland','Tottenham Hotspur'];
const clubs = 'ARS AVL BOU BRE BHA CHE COV CRY EVE FUL HUL IPS LEE LIV MCI MUN NEW NFO SUN TOT'.split(' ');
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

// بنحتفظ بأكواد اللاعبين بس. لو بنية الصفحة اتغيرت مفيش افتراض إن لاعب احتياطي.
export function parseScout(html: string, now: number): ScoutXI[] {
  const result: ScoutXI[] = [];
  const sections = html.replace(/<!--[\s\S]*?-->/g, '').split('data-team-code="').slice(1, 25);
  for (const block of sections) {
    const club = block.slice(0,3).toUpperCase();
    const match = /Next Match:<\/strong>\s*([^<]+?) \(([HA])\)/.exec(block);
    const date = /Last Updated (\w{3}) (\d{1,2})(?:st|nd|rd|th) (\w{3})/.exec(block);
    if (!match || !date || !clubs.includes(club)) continue;
    const opponent = clubs[names.indexOf(match[1]!)];
    const month = months.indexOf(date[3]!);
    if (!opponent || month < 0) continue;
    const year = new Date(now).getUTCFullYear();
    const day = [year,year-1].map(y => Date.UTC(y,month,+date[2]!)).find(d =>
      d <= now && now-d < 72*3600000 && new Date(d).getUTCMonth() === month && new Date(d).toUTCString().startsWith(date[1]!));
    if (!day) continue;
    const pitch = block.split('scout-picks-pitch')[1]?.split('</div>')[0] ?? '';
    const codes = Array.from(pitch.matchAll(/\/110x140\/(\d+)\.png/g), m => +m[1]!);
    if (codes.length === 11 && new Set(codes).size === 11 && codes.every(c => c > 0 && Number.isSafeInteger(c))) {
      result.push({club, opponent, home:match[2] === 'H', day, codes});
    }
  }
  return result;
}

export async function scoutResponse(ctx: ExecutionContext, cors: Record<string,string>) {
  const cache = (caches as unknown as {default: Cache}).default;
  const key = new Request('https://fpl.flashoneg.com/api/scout-xi?v=1');
  const cached = await cache.match(key);
  if (cached) {
    const headers = new Headers(cached.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(cached.body, { headers });
  }
  let rows: ScoutXI[] = [];
  try {
    const r = await fetch(source, { redirect:'manual', signal: AbortSignal.timeout(8000) });
    if (r.ok && Number(r.headers.get('content-length')) < 1500000) {
      const html = await r.text();
      if (html.length < 1500000) rows = parseScout(html, Date.now());
    }
  } catch { /* المصدر اختياري */ }
  const body = JSON.stringify({rows});
  const headers = { 'content-type':'application/json', 'cache-control': 'public, max-age=' + (rows.length ? 1800 : 300) };
  ctx.waitUntil(cache.put(key, new Response(body,{headers})).catch(() => undefined));
  return new Response(body, {headers:{...headers,...cors}});
}
