import { useEffect, useState } from 'preact/hooks';
import type { PlanResult, OptionView } from '../brainTypes';
import { Card, Fold, Signed, cairo } from '../ui';
import type { PlanComparison } from '@fpl/core';
import { newsTags, rankNews, type NewsPlayer, type NewsTag } from '../newsMatch';

const pct = (x: number) => Math.round(100 * x) + '%';
type Signal = PlanComparison['signals'][number];

export function CaptainOdds({ s }: { s?: Signal }) {
  if (!s) return null;
  return (
    <div class="mt-1 text-xs leading-5 text-mute">
      يبدأ {pct(s.start)} · يسجل {pct(s.goal)} · يصنع {pct(s.assist)}
      <br />
      ١٠ نقط أو أكتر {pct(s.haul)} · نقطتين أو أقل {pct(s.low)}
    </div>
  );
}

export function SaleCheck({ s, buy, teams }: { s?: Signal; buy?: Signal; teams: Record<string, string> }) {
  if (!s) return null;
  const reasons = [
    s.season && s.season.xg - s.season.goals >= 2 && 'فرص الموسم أحسن من أهدافه بفارق هدفين على الأقل',
    s.pen && 'أول اختيار للبلنتيات',
    s.start >= 0.8 && 'فرصة بداية عالية',
    s.fixtures.some((f) => f.xg + f.xa >= 0.5) && 'فرص هجومية كويسة',
    s.fixtures.some((f) => f.cs >= 0.45) && 'فرصة كلين شيت كويسة',
    buy && buy.start + 0.15 < s.start && 'البديل أقل في فرصة البداية',
    buy && s.haul > buy.haul && 'فرصته في ١٠ نقط أعلى من البديل',
  ].filter(Boolean);
  return (
    <div class="mt-2 text-xs leading-5 text-mute">
      {reasons.length > 0 && <p class="font-semibold text-warn">راجع البيع · {reasons.join('، ')}</p>}
      {s.fixtures.map((f) => (
        <p>
          {teams[f.opp] ?? '#' + f.opp} {f.home ? 'على أرضه' : 'برّه'} · متوسط الأهداف والأسيستات المتوقعة{' '}
          {(f.xg + f.xa).toFixed(2)} · كلين شيت {pct(f.cs)}
        </p>
      ))}
      يبدأ {pct(s.start)} · ١٠ نقط أو أكتر {pct(s.haul)}
    </div>
  );
}

export function PlanReview({ r, opt, teams = {} }: { r: PlanResult; opt: OptionView; teams?: Record<string, string> }) {
  const c = r.comparison;
  if (!c?.rows.length) return null;
  const pm = new Map(r.players.map((p) => [p.id, p]));
  const name = (id: number) => pm.get(id)?.name ?? '#' + id;
  const relevant = new Set([...opt.squadAfter, ...c.rows.flatMap((row) => row.moves.flatMap((m) => [m.in, m.out]))]);
  const updates = r.updates?.filter((x) => relevant.has(x.id)) ?? [];
  const base = c.rows[0]!;
  const selected = c.rows.find(
    (x) =>
      x.moves.length === opt.moves.length && x.moves.every((m) => opt.moves.some((y) => m.in === y.in && m.out === y.out)),
  );
  const focus = c.rows.find((x) => x.cautious);
  return (
    <Fold id="compare-moves" title="المخاطرة وأخبار اللعيبة" sub={
      <span class="text-warn">
        {selected && selected.loss > selected.win && 'الخسارة أكتر من المكسب في المحاكاة. '}
        {updates.length > 0 && `تحديثات تخص ${updates.length} من اللعيبة`}
      </span>
    }>
      <Card title="أغيّر كام لاعب؟" sub="الجولة دي بعد الخصم، من غير شيبس">
        {focus && (
          <p class="mb-3 text-sm font-semibold text-brand">
            البديل الحذر للتجربة · {focus.moves.length ? 'غيّر ' + focus.moves.length : 'خزّن التبديلات'}
          </p>
        )}
        {selected && selected.moves.length > 0 && (
          <div class="mb-3 rounded-xl bg-card2 p-3 text-sm">
            <p>
              اختيارك الحالي قدام التخزين · <Signed v={selected.net - base.net} tone /> نقطة متوقعة
            </p>
            {selected.waitGain != null && selected.waitGain > 0 && (
              <p class="text-warn">التأجيل جولة ممكن يوفر {selected.waitGain.toFixed(1)} نقطة لو الأسعار فضلت ثابتة.</p>
            )}
            {selected.loss > selected.win && <p class="text-warn">الخسارة اتكررت أكتر من المكسب في المحاكاة.</p>}
          </div>
        )}
        <div class="grid grid-cols-4 pb-2 text-center text-xs text-mute">
          <span>تبديلات</span>
          <span>متوقع</span>
          <span>تكسب</span>
          <span>تخسر</span>
        </div>
        {c.rows.map((row, k) => {
          const prev = c.rows[k - 1];
          return (
            <details key={k} class="border-t border-line">
              <summary class="grid min-h-11 cursor-pointer grid-cols-4 items-center text-center text-sm font-semibold">
                <span>{row.moves.length} ‹</span>
                <span>{row.net.toFixed(1)}</span>
                <span class="text-brand">{k ? pct(row.win) : '—'}</span>
                <span class="text-bad">{k ? pct(row.loss) : '—'}</span>
              </summary>
              <div class="space-y-1.5 rounded-xl bg-card2 p-3 text-sm">
                {!k && <p>نفس الـ١٥ مع أفضل تشكيل وكابتن حسب التوقعات.</p>}
                {row.moves.map((m) => (
                  <p>
                    بيع <bdi>{name(m.out)}</bdi> واشتري <bdi>{name(m.in)}</bdi>
                  </p>
                ))}
                <p>
                  خصم {4 * row.hits} · معاك {row.ft} مجانية الجولة الجاية
                </p>
                {prev && (
                  <>
                    <p>
                      عن خطة {prev.moves.length} تبديلات <Signed v={row.net - prev.net} /> · عن التخزين{' '}
                      <Signed v={row.net - base.net} />
                    </p>
                    <p>
                      الفرق المرجّح على {r.gws.length} جولات <Signed v={row.gain} />
                    </p>
                    <p>
                      تعادل {pct(1 - row.win - row.loss)} · خسارة ١٠ نقط أو أكتر {pct(row.bigLoss)}
                    </p>
                    {row.waitGain !== null && (
                      <p class={row.waitGain > 0 ? 'text-warn' : ''}>
                        لو أجلت نفس التبديلات جولة <Signed v={row.waitGain} /> نقطة مقارنة بتنفيذها دلوقتي، بافتراض ثبات
                        الأسعار وإمكانية الشراء.
                      </p>
                    )}
                  </>
                )}
              </div>
            </details>
          );
        })}
        <p class="mt-2 text-xs leading-5 text-mute">
          دوس على أي صف للتفاصيل. دي أفضل بدائل لقيناها لكل عدد. نسب الفوز والخسارة قدام التخزين في{' '}
          {c.n.toLocaleString('en-US')} محاكاة تقريبية. اللعيبة المختلفة بتتحسب بشكل مستقل حتى في نفس الماتش. البديل الحذر
          بيدي وزن أكبر للجولة دي وتقليل التغييرات، ومش بيغيّر التذكير.
        </p>
      </Card>
      <Card
        title="قبل الديدلاين"
        sub={
          r.playersAt
            ? 'بيانات فانتازي · ' +
              cairo(r.playersAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
            : undefined
        }
      >
        {r.congested?.filter((id) => relevant.has(id)).length ? (
          <p class="mb-2 text-xs text-warn">
            أقل من ٤ أيام بين ماتشين في الدوري حوالين الجولة دي، راجع التدوير ·{' '}
            {r.congested
              .filter((id) => relevant.has(id))
              .map(name)
              .join('، ')}
          </p>
        ) : null}
        {!updates.length && (
          <p class="text-sm text-mute">مفيش تنبيه طبي أو خبر ظاهر للعيبة دي في آخر بيانات فانتازي. المشاركة مش مضمونة.</p>
        )}
        {updates.map((u) => (
          <div key={u.id} class="border-b border-line py-2 text-sm">
            <bdi class="font-bold">{name(u.id)}</bdi> {u.chance != null && '· فرصة المشاركة ' + u.chance + '%'}
            <p dir="auto" class="text-mute">
              {u.news}
            </p>
          </div>
        ))}
        <a
          href="https://www.premierleague.com/en/latest-player-injuries"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-2 inline-block text-sm font-bold text-brand"
        >
          راجع آخر أخبار الإصابات من الدوري ↗
        </a>
        <TeamNews
          mine={(() => {
            const ins = new Set(opt.moves.map((m) => m.in));
            const ids = [...opt.squadAfter.filter((id) => !ins.has(id)), ...opt.moves.map((m) => m.out)];
            return ids.map((id) => pm.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
          })()}
          buy={[...new Set([...r.options.flatMap((o) => o.moves.map((m) => m.in)), ...c.rows.flatMap((row) => row.moves.map((m) => m.in))])]
            .map((id) => pm.get(id))
            .filter((p): p is NonNullable<typeof p> => !!p)}
          teams={teams}
        />
      </Card>
    </Fold>
  );
}

interface NewsItem {
  title: string;
  link: string;
  at: number;
  source?: string;
  desc?: string;
}
interface NewsPayload {
  items: NewsItem[];
  fetchedAt: number | null;
  stale: boolean;
  sources: { id: string; name: string; ok: boolean }[];
}

const TAG_AR: Record<NewsTag['kind'], string> = { mine: 'في فريقك', buy: 'مرشح للشرا', club: 'نادي لاعب عندك' };
const when = (ms: number) => cairo(ms, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function TeamNews({ mine, buy, teams }: { mine: NewsPlayer[]; buy: NewsPlayer[]; teams: Record<string, string> }) {
  const [data, setData] = useState<NewsPayload | null | 'error'>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/team-news', { signal: ctrl.signal })
      .then(async (res) => (res.ok ? res.json() : 'error'))
      .then((x) => setData(x && typeof x === 'object' && Array.isArray(x.items) ? (x as NewsPayload) : 'error'))
      .catch(() => {
        if (!ctrl.signal.aborted) setData('error');
      });
    return () => ctrl.abort();
  }, []);
  const p = data && data !== 'error' ? data : null;
  const items = p ? rankNews(p.items, (x) => newsTags(x, mine, buy, teams)) : [];
  const related = items.filter((x) => x.tags.some((t) => t.kind !== 'club')).length;
  const sources = p ? [...new Set(p.items.map((x) => x.source).filter(Boolean))].join(' و') : '';
  return (
    <details class="mt-3 border-t border-line pt-3 text-sm" open={related > 0}>
      <summary class="cursor-pointer font-bold">
        أخبار الفرق والتدوير{related > 0 ? ` · ${related} عن لاعيبتك أو المرشحين` : ''}
      </summary>
      <p class="mt-2 text-xs text-mute">
        عناوين للمراجعة، مابتغيّرش التوقعات تلقائي. راجع تصريحات المدرب والتدريبات وماتشات الكأس وأوروبا قبل البيع.
        {p?.fetchedAt ? ` آخر تحديث ${when(p.fetchedAt)}${sources ? ' · ' + sources : ''}.` : ''}
      </p>
      {p?.stale && p.fetchedAt && (
        <p class="mt-2 rounded-lg bg-warn/10 p-2 text-xs text-warn">
          مصادر الأخبار مش بترد دلوقتي. دي آخر أخبار اتجابت {when(p.fetchedAt)}، وكل خبر جنبه تاريخه، فممكن يكون فيه جديد مش ظاهر هنا.
        </p>
      )}
      {data === null
        ? 'تحميل الأخبار…'
        : data === 'error' || (!p?.fetchedAt && !items.length)
          ? 'الأخبار مش متاحة دلوقتي. افتح الرابط اللي تحت.'
          : !items.length
            ? 'مفيش عناوين عن الإصابات أو التشكيلات في آخر أسبوع.'
            : items.map((x) => (
                <a class="block border-b border-line py-2" href={x.link} key={x.link} target="_blank" rel="noopener noreferrer">
                  <span class="flex flex-wrap items-center gap-1 text-xs text-mute">
                    {when(x.at)}
                    {x.source && <> · {x.source}</>}
                    {x.tags.map((t) => (
                      <span
                        key={t.kind + t.label}
                        class={`rounded px-1.5 font-bold ${t.kind === 'mine' ? 'bg-brand/15 text-brand' : t.kind === 'buy' ? 'bg-info/15 text-info' : 'bg-card2 text-mute'}`}
                      >
                        {TAG_AR[t.kind]}: <bdi>{t.label}</bdi>
                      </span>
                    ))}
                  </span>
                  <p dir="auto">{x.title} ↗</p>
                </a>
              ))}
      <a
        class="mt-2 inline-block font-bold text-brand"
        href="https://www.fantasyfootballscout.co.uk/team-news"
        target="_blank"
        rel="noopener noreferrer"
      >
        التشكيلات المتوقعة لكل فريق ↗
      </a>
    </details>
  );
}
