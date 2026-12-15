/**
 * أخبار الفرق (D68): الخبر ده بيتكلم عن لاعب في فريقك، ولا لاعب مرشح للشرا، ولا فريق لاعب عندك؟
 * المطابقة بالاسم زي ما هو مكتوب في FPL. الاسم اللي كلمة واحدة لازم بنفس الحروف الكبيرة (عشان "Hill" ماتطلعش
 * من كلمة عادية)، واللي من كلمتين أو أكتر من غيرها ("why van Hecke missed out").
 * مابتغيّرش أي توقع. للعرض والترتيب بس.
 */

export interface NewsLike {
  title: string;
  desc?: string;
}

export interface NewsPlayer {
  id: number;
  name: string;
  team: number;
}

export interface NewsTag {
  kind: 'mine' | 'buy' | 'club';
  label: string;
}

/** أسامي الأندية في العناوين، بالاختصار بتاع FPL */
const CLUBS: Record<string, string[]> = {
  ARS: ['Arsenal', 'Gunners'],
  AVL: ['Aston Villa', 'Villa'],
  BOU: ['Bournemouth', 'Cherries'],
  BRE: ['Brentford', 'Bees'],
  BHA: ['Brighton', 'Seagulls'],
  BUR: ['Burnley'],
  CHE: ['Chelsea'],
  COV: ['Coventry'],
  CRY: ['Crystal Palace', 'Palace'],
  EVE: ['Everton', 'Toffees'],
  FUL: ['Fulham'],
  HUL: ['Hull City', 'Hull'],
  IPS: ['Ipswich'],
  LEE: ['Leeds'],
  LEI: ['Leicester'],
  LIV: ['Liverpool'],
  MCI: ['Man City', 'Manchester City'],
  MUN: ['Man Utd', 'Man United', 'Manchester United'],
  NEW: ['Newcastle', 'Magpies'],
  NFO: ["Nott'm Forest", 'Nottingham Forest', 'Forest'],
  SHU: ['Sheffield United', 'Sheff Utd'],
  SOU: ['Southampton', 'Saints'],
  SUN: ['Sunderland'],
  TOT: ['Tottenham', 'Spurs'],
  WHU: ['West Ham', 'Hammers'],
  WOL: ['Wolves', 'Wolverhampton'],
};

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[’‘]/g, "'");

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "N.Jackson" → "Jackson"، و"Groß" → "Gross" */
export function searchName(name: string): string | null {
  const n = plain(name).split('.').pop()!.trim();
  return n.length >= 3 ? n : null;
}

/** اسم من كلمتين أو أكتر (زي Van Hecke) مميز لوحده، فالحروف الكبيرة مش بتفرق ("van Hecke"). كلمة واحدة لازم بنفس الحروف */
const has = (text: string, word: string) =>
  new RegExp(`(^|[^A-Za-z])${esc(word)}($|[^A-Za-z])`, word.includes(' ') ? 'i' : '').test(text);

export function newsTags(
  item: NewsLike,
  mine: NewsPlayer[],
  buy: NewsPlayer[],
  teams: Record<string | number, string>,
): NewsTag[] {
  const text = plain(`${item.title} ${item.desc ?? ''}`);
  const tags: NewsTag[] = [];
  const seen = new Set<number>();
  for (const [kind, list] of [['mine', mine], ['buy', buy]] as const) {
    for (const p of list) {
      const n = searchName(p.name);
      if (seen.has(p.id) || !n || !has(text, n)) continue;
      seen.add(p.id);
      tags.push({ kind, label: p.name });
    }
  }
  if (!tags.length) {
    const clubs = new Set(mine.map((p) => teams[p.team]).filter((x): x is string => !!x));
    for (const c of clubs) if ((CLUBS[c] ?? []).some((alias) => has(text, plain(alias)))) tags.push({ kind: 'club', label: c });
  }
  return tags;
}

/** الأخبار الخاصة بفريقك الأول، وبعدها المرشحين، وبعدها الأندية، وجوه كل مجموعة الأحدث الأول */
export function rankNews<T extends NewsLike & { at: number }>(items: T[], tagsOf: (x: T) => NewsTag[]): (T & { tags: NewsTag[] })[] {
  const w = (t: NewsTag[]) => (t.some((x) => x.kind === 'mine') ? 3 : t.some((x) => x.kind === 'buy') ? 2 : t.length ? 1 : 0);
  return items
    .map((x) => ({ ...x, tags: tagsOf(x) }))
    .sort((a, b) => w(b.tags) - w(a.tags) || b.at - a.at);
}
