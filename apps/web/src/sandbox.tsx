/**
 * "تقييمي": التجربة على الملعب (D57). تشيل أي لاعب وتشوف البدايل وتأثير كل واحد على تقييم فريقك.
 * دي تجربة بس: متحفوظة على الموبايل لوحدها، ومبتغيرش الخطة ولا المخطط ولا اقتراحات التقييم ولا كارت الرئيسية.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { money, pitchRows, ratingBand, WEAK_LABEL, type PlanPlayer, type SwapOption, type TeamSummary } from '@fpl/core';
import { rateSquads, sandbox, swapOpts } from './brain';
import type { RatingResult, SandboxResult } from './brainTypes';
import { Btn, Card, Name } from './ui';

const x1 = (n: number) => n.toFixed(1);
const sign = (n: number) => `${n >= 0 ? '+' : ''}${x1(n)}`;
const BAND_TEXT = { great: 'text-brand', good: 'text-brand2', ok: 'text-warn', poor: 'text-bad' } as const;
const diffCls = (d: number) => (d > 0.05 ? 'bg-brand/15 text-brand' : d < -0.05 ? 'bg-bad/10 text-bad' : 'bg-card2 text-mute');

/** لون تيشيرت كل نادي (تقريبي، عشان الملعب يتقري بسرعة). أي نادي مش هنا: رمادي */
const KIT: Record<string, string> = {
  ARS: '#e2231a', AVL: '#7a1e48', BOU: '#d71920', BRE: '#e30613', BHA: '#0057b8', BUR: '#6c1d45', CHE: '#034694', CRY: '#1b458f',
  EVE: '#003399', FUL: '#f5f5f5', IPS: '#3a64a3', LEE: '#f5f5f5', LEI: '#003090', LIV: '#c8102e', MCI: '#6cabdd', MUN: '#da291c',
  NEW: '#241f20', NFO: '#dd0000', SOU: '#d71920', SUN: '#eb172b', TOT: '#f5f5f5', WHU: '#7a263a', WOL: '#fdb913', NOR: '#fff200',
  SHU: '#ee2737', WAT: '#fbee23', MID: '#e11b22', COV: '#5bb6e8', HUL: '#f5a12d', SWA: '#f5f5f5', WBA: '#122f67', STK: '#e03a3e',
};
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
};

interface TryMove {
  /** اللاعب الأصلي اللي خرج */
  out: number;
  in: number;
}

function Shirt(p: { club: string; ring: 'warn' | 'brand' | 'sel' | null }) {
  const fill = KIT[p.club] ?? '#9aa5b1';
  const stroke = light(fill) ? '#334155' : 'rgba(255,255,255,.55)';
  const ring = p.ring === 'warn' ? 'ring-[3px] ring-warn' : p.ring === 'brand' ? 'ring-[3px] ring-brand' : p.ring === 'sel' ? 'ring-[3px] ring-white animate-pulse' : '';
  return (
    <span class={`grid h-11 w-11 place-items-center rounded-full ${ring}`}>
      <svg viewBox="0 0 40 36" class="h-9 w-10" aria-hidden>
        <path d="M13 2 L5 6 L1 14 L7 17 L9 14 L9 34 L31 34 L31 14 L33 17 L39 14 L35 6 L27 2 C25 6 15 6 13 2 Z" fill={fill} stroke={stroke} stroke-width="1.5" stroke-linejoin="round" />
      </svg>
    </span>
  );
}

function Spot(p: {
  pl: PlanPlayer | undefined; club: string; xp: number; captain: boolean; weak: boolean; moved: boolean; sel: boolean; onTap: () => void;
}) {
  if (!p.pl) return <span class="w-[19%]" />;
  return (
    <button
      class="relative flex w-[19%] max-w-[76px] min-w-0 flex-col items-center"
      aria-label={`بدّل ${p.pl.name}`}
      onClick={p.onTap}
    >
      <Shirt club={p.club} ring={p.sel ? 'sel' : p.weak ? 'warn' : p.moved ? 'brand' : null} />
      {p.captain && <span class="absolute top-0 start-[calc(50%+10px)] grid h-5 w-5 place-items-center rounded-full bg-black text-[11px] font-bold text-white">C</span>}
      {p.weak && !p.sel && <span class="absolute top-0 end-[calc(50%+10px)] grid h-5 w-5 place-items-center rounded-full bg-warn text-[12px] font-bold text-black">!</span>}
      {p.moved && !p.sel && <span class="absolute top-0 end-[calc(50%+10px)] grid h-5 w-5 place-items-center rounded-full bg-brand text-[12px] font-bold text-black">↑</span>}
      <span class="mt-0.5 block w-full truncate rounded-t bg-black/75 px-0.5 text-center text-[12px] leading-[18px] text-white">
        <bdi>{p.pl.name}</bdi>
      </span>
      <span class="block w-full rounded-b bg-white/90 text-center text-[11px] leading-4 text-black">
        <bdi dir="ltr">{p.club} {x1(p.xp)}</bdi>
      </span>
    </button>
  );
}

export function TryPitch(p: { res: RatingResult; team: TeamSummary; teams: Record<string, string> }) {
  const { res, team, teams } = p;
  const original = useMemo(() => team.squad.map((s) => s.id), [team]);
  const sellOf = useMemo(() => new Map(team.squad.map((s) => [s.id, s.sell])), [team]);
  const storeKey = `fpl.try.${team.teamId}.${res.gws[0]}.${original.join('-')}`;
  const [moves, setMoves] = useState<TryMove[]>([]);
  const [pm, setPm] = useState<Map<number, PlanPlayer>>(() => new Map(res.players.map((x) => [x.id, x])));
  const [view, setView] = useState<SandboxResult | null>(null);
  const [effects, setEffects] = useState<number[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<SwapOption[] | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [last, setLast] = useState<{ name: string; d: number } | null>(null);

  // التجربة محفوظة على الموبايل لوحدها (ومبتلمسش تبديلات المخطط ولا المسجلة)
  useEffect(() => {
    try {
      setMoves(JSON.parse(localStorage.getItem(storeKey) ?? '[]'));
    } catch {
      setMoves([]);
    }
    for (const k of Object.keys(localStorage)) if (k.startsWith(`fpl.try.${team.teamId}.`) && k !== storeKey) localStorage.removeItem(k);
  }, [storeKey]);
  const save = (m: TryMove[]) => {
    setMoves(m);
    setEffects([]);
    if (m.length) localStorage.setItem(storeKey, JSON.stringify(m));
    else localStorage.removeItem(storeKey);
  };

  const merge = (list: PlanPlayer[]) =>
    setPm((old) => {
      if (list.every((x) => old.has(x.id))) return old;
      const n = new Map(old);
      for (const x of list) n.set(x.id, x);
      return n;
    });

  const moveOf = new Map(moves.map((m) => [m.out, m.in]));
  const squad = original.map((id) => moveOf.get(id) ?? id);
  const ft = team.freeTransfers.effective;
  const hits = Math.max(0, moves.length - ft);
  // البنك بعد التجربة: الخارج بفلوس بيعه، والداخل بسعره دلوقتي
  const priced = moves.every((m) => pm.has(m.in));
  const bank = team.bank + moves.reduce((a, m) => a + (sellOf.get(m.out) ?? 0) - (pm.get(m.in)?.price ?? 0), 0);
  const sellNow = (id: number) => sellOf.get(id) ?? pm.get(id)?.price ?? 0;
  const squadKey = squad.join(',');

  useEffect(() => {
    let alive = true;
    sandbox(squad, hits).then((v) => {
      if (!alive) return;
      merge(v.players);
      setView(v);
    });
    return () => {
      alive = false;
    };
  }, [squadKey, hits, res]);

  // تأثير كل تبديلة في التجربة: تقييم التجربة كلها ناقص تقييمها من غير التبديلة دي
  useEffect(() => {
    if (!moves.length || !view?.score) return setEffects([]);
    let alive = true;
    const without = moves.map((m) => squad.map((id) => (id === m.in ? m.out : id)));
    rateSquads(without, 0, 0).then((x) => {
      if (alive && x.ready) setEffects(x.scores.map((s) => view.score!.score - s.score));
    });
    return () => {
      alive = false;
    };
  }, [view]);

  // نقط الضعف واقتراح الأبلكيشن لكل لاعب (من التقييم الحقيقي، مبيتغيروش بالتجربة)
  const weak = useMemo(() => new Map(res.mine.weak.map((w) => [w.id, w])), [res]);
  const pinOf = (id: number): number | null => {
    if (!sellOf.has(id)) return null;
    return weak.get(id)?.better ?? res.upgrades.flatMap((u) => u.moves).find((m) => m.out === id)?.in ?? null;
  };

  // البدايل للاعب اللي اتداس عليه
  useEffect(() => {
    if (sel === null) return setOpts(null);
    let alive = true;
    const t = setTimeout(
      () =>
        swapOpts(squad, sel, bank + sellNow(sel), pinOf(sel), q).then((x) => {
          if (!alive) return;
          merge(x.players);
          setOpts(x.options);
        }),
      q ? 250 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [sel, q, squadKey]);

  const now = view?.score?.score ?? res.mine.score;
  const real = res.mine.score;

  function confirm() {
    if (sel === null || choice === null) return;
    const o = opts?.find((x) => x.id === choice);
    const m = moves.find((x) => x.in === sel);
    let next: TryMove[];
    if (m) next = choice === m.out ? moves.filter((x) => x !== m) : moves.map((x) => (x === m ? { out: x.out, in: choice } : x));
    else next = [...moves, { out: sel, in: choice }];
    if (o) setLast({ name: pm.get(choice)?.name ?? '', d: o.score - now });
    save(next);
    close();
  }
  function close() {
    setSel(null);
    setChoice(null);
    setQ('');
  }

  if (!view)
    return (
      <Card title="جرّب على الملعب">
        <p class="text-sm text-mute">بجهّز الملعب…</p>
      </Card>
    );
  if (!view.ready || !view.lineup)
    return (
      <Card title="جرّب على الملعب">
        <p class="text-sm text-mute">التجربة محتاجة تقييم فريقك يتحسب الأول. دوس ↻ فوق.</p>
      </Card>
    );

  const lu = view.lineup;
  const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
  const layout = pitchRows(squad, lu.xi, lu.bench, posOf);
  const movedIn = new Set(moves.map((m) => m.in));
  const club = (id: number) => teams[pm.get(id)?.team ?? 0] ?? '';
  const spot = (id: number) => (
    <Spot
      key={id}
      pl={pm.get(id)}
      club={club(id)}
      xp={pm.get(id)?.xp[0] ?? 0}
      captain={lu.captain === id}
      weak={weak.has(id)}
      moved={movedIn.has(id)}
      sel={sel === id}
      onTap={() => {
        setSel(id);
        setChoice(null);
        setQ('');
        setLast(null);
      }}
    />
  );
  const d = now - real;
  const net = view.score?.net ?? now;

  return (
    <>
      <Card
        title={
          <span>
            جرّب على الملعب <span class="text-xs font-normal text-mute">تجربة ليك بس</span>
          </span>
        }
      >
        {moves.length ? (
          <div class="flex items-center justify-center gap-3">
            <div class="text-center">
              <div class="text-xs text-mute">تقييمك</div>
              <span class={`text-3xl font-bold ${BAND_TEXT[ratingBand(real)]}`}>{Math.round(real)}</span>
            </div>
            <span class="text-xl text-mute">←</span>
            <div class="text-center">
              <div class="text-xs text-mute">تجربتك</div>
              <span class={`text-3xl font-bold ${BAND_TEXT[ratingBand(now)]}`}>{Math.round(now)}</span>
            </div>
            <span class={`rounded-xl px-2.5 py-1 text-lg font-bold ${diffCls(d)}`}>
              <bdi dir="ltr">{sign(d)}</bdi>
            </span>
          </div>
        ) : (
          <p class="text-sm text-mute">
            دوس على أي لاعب وشوف البدايل وكل واحد هيعلّي تقييمك ولا هينزّله. اللي عليهم <span class="font-semibold text-warn">أصفر</span> هما نقط ضعفك.
          </p>
        )}
        {last && (
          <p class={`mt-2 text-center text-sm font-semibold ${last.d > 0.05 ? 'text-brand' : last.d < -0.05 ? 'text-bad' : 'text-mute'}`}>
            {last.d > 0.05 ? 'زاد' : last.d < -0.05 ? 'نقص' : 'ما اتغيرش تقريبًا'} <bdi dir="ltr">{sign(last.d)}</bdi> لما دخل <Name>{last.name}</Name>
          </p>
        )}
        {moves.length > 0 && (
          <div class="mt-2 space-y-1 text-center text-sm">
            <p class="text-mute">
              التبديلات: {moves.length} · المجاني عندك: {ft}
              {hits > 0 && (
                <span class={net >= real ? 'text-brand' : 'text-bad'}>
                  {' '}· بعد خصم الـ <bdi dir="ltr">-{hits * 4}</bdi>: {Math.round(net)}
                </span>
              )}
            </p>
            {priced && (
              <p class={bank < 0 ? 'font-semibold text-bad' : 'text-mute'}>
                {bank < 0 ? `البنك بالسالب: ناقصك ${money(-bank)} مليون. بدّل حد تاني بأرخص عشان تكفي.` : `البنك بعد التجربة: ${money(bank)} مليون`}
              </p>
            )}
          </div>
        )}

        <div
          class="relative mt-3 overflow-hidden rounded-2xl px-1 py-3"
          style={{ background: 'repeating-linear-gradient(180deg,#1c7a43 0 44px,#218a4c 44px 88px)' }}
        >
          <div class="pointer-events-none absolute inset-x-[22%] top-0 h-14 rounded-b-md border-2 border-t-0 border-white/35" />
          <div class="pointer-events-none absolute inset-x-0 top-1/2 border-t-2 border-white/25" />
          <div class="pointer-events-none absolute h-20 w-20 rounded-full border-2 border-white/25" style={{ left: '50%', top: '50%', transform: 'translate(-50%,-50%)' }} />
          <div class="relative space-y-3">
            {layout.rows.map((row, k) => (
              <div key={k} class="flex justify-center gap-1">
                {row.map(spot)}
              </div>
            ))}
          </div>
        </div>
        <div class="mt-2 rounded-2xl bg-card2 px-1 pb-2 pt-1">
          <div class="mb-1 text-center text-xs text-mute">البنش</div>
          <div class="flex justify-center gap-1">{layout.bench.map(spot)}</div>
        </div>
        <p class="mt-2 text-xs text-mute">
          الخطة {layout.formation} · الرقم تحت الاسم = متوقعه في الجولة {res.gws[0]} · C = الكابتن · <span class="text-warn">!</span> = نقطة ضعف · <span class="text-brand">↑</span> = دخل في التجربة
        </p>

        {moves.length > 0 && (
          <>
            <ul class="mt-3 divide-y divide-line rounded-xl border border-line">
              {moves.map((m, k) => (
                <li key={m.out} class="flex items-center justify-between gap-2 px-3 py-1.5">
                  <span class="min-w-0 text-sm">
                    <span class="text-brand"><Name>{pm.get(m.in)?.name ?? ''}</Name></span> مكان <span class="text-bad"><Name>{pm.get(m.out)?.name ?? ''}</Name></span>
                  </span>
                  <span class="flex shrink-0 items-center gap-1">
                    {effects[k] !== undefined && (
                      <span class={`rounded-lg px-2 py-0.5 text-xs font-semibold ${diffCls(effects[k]!)}`}>
                        <bdi dir="ltr">{sign(effects[k]!)}</bdi>
                      </span>
                    )}
                    <button
                      aria-label="شيل التبديلة دي"
                      class="grid h-11 w-11 place-items-center rounded-full text-mute"
                      onClick={() => {
                        setLast(null);
                        save(moves.filter((x) => x !== m));
                      }}
                    >
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <Btn
              kind="ghost"
              class="mt-2 w-full"
              onClick={() => {
                setLast(null);
                save([]);
              }}
            >
              رجّع فريقي زي ما هو
            </Btn>
          </>
        )}
        <p class="mt-2 text-xs text-mute">
          التجربة دي ليك بس: مش بتغيّر خطتك ولا المخطط ولا اقتراحاتي تحت. والتقييم بنفس الحسبة: قدام أحسن 15 بنفس فلوسك على الجولات ج{res.gws[0]}–ج{res.gws[res.gws.length - 1]}.
        </p>
      </Card>

      {sel !== null && (
        <Sheet
          out={pm.get(sel)}
          club={club(sel)}
          price={sellNow(sel)}
          weak={weak.get(sel)?.reasons.map((r) => WEAK_LABEL[r]) ?? []}
          budget={bank + sellNow(sel)}
          now={now}
          opts={opts}
          pm={pm}
          teams={teams}
          q={q}
          setQ={setQ}
          choice={choice}
          setChoice={setChoice}
          isOriginal={sellOf.has(sel)}
          onConfirm={confirm}
          onClose={close}
        />
      )}
    </>
  );
}

/** اللوحة اللي بتطلع من تحت: البدايل، وتأثير كل واحد على تقييمك، والفلوس، وزرار التأكيد */
function Sheet(p: {
  out: PlanPlayer | undefined; club: string; price: number; weak: string[]; budget: number; now: number; opts: SwapOption[] | null;
  pm: Map<number, PlanPlayer>; teams: Record<string, string>; q: string; setQ: (s: string) => void;
  choice: number | null; setChoice: (n: number | null) => void; isOriginal: boolean; onConfirm: () => void; onClose: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  const opts = p.opts ?? [];
  const picked = opts.find((o) => o.id === p.choice) ?? null;
  const row = (o: SwapOption) => {
    const pl = p.pm.get(o.id);
    const dd = o.score - p.now;
    const on = p.choice === o.id;
    return (
      <li key={o.id}>
        <button
          disabled={o.club}
          onClick={() => p.setChoice(on ? null : o.id)}
          class={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-2 py-1 text-start text-sm disabled:opacity-50 ${on ? 'border-brand bg-brand/10' : 'border-transparent'}`}
        >
          <span class="min-w-0">
            <span class="block truncate">
              {o.pin && <span class="me-1 rounded bg-brand px-1 text-[12px] font-bold text-bg">اقتراحي</span>}
              <Name>{pl?.name ?? ''}</Name> <span class="text-xs text-mute">{p.teams[pl?.team ?? 0] ?? ''} · {money(pl?.price ?? 0)}</span>
            </span>
            {o.short > 0 && <span class="block text-xs font-semibold text-bad">فلوسك مش هتكفي: ناقصك {money(o.short)}</span>}
            {o.club && <span class="block text-xs text-bad">عندك 3 من {p.teams[pl?.team ?? 0] ?? 'ناديه'} خلاص</span>}
          </span>
          <span class="flex shrink-0 items-center gap-2">
            <span class="text-xs text-mute">
              <bdi dir="ltr">{x1(o.raw)}</bdi> ن
            </span>
            <span class={`min-w-[70px] rounded-lg px-1.5 py-0.5 text-center text-xs font-semibold ${diffCls(dd)}`}>
              {Math.round(o.score)} <bdi dir="ltr">({sign(dd)})</bdi>
            </span>
          </span>
        </button>
      </li>
    );
  };
  const group = (title: string, list: SwapOption[]) =>
    list.length ? (
      <div class="mb-2">
        <div class="mb-1 px-1 text-xs font-semibold text-mute">{title}</div>
        <ul class="space-y-0.5">{list.map(row)}</ul>
      </div>
    ) : null;

  return (
    <div class="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="البدايل">
      <div class="absolute inset-0 bg-black/55" onClick={p.onClose} />
      <section class="pb-safe absolute inset-x-0 bottom-0 mx-auto flex max-h-[80dvh] max-w-lg flex-col rounded-t-3xl border-t border-line bg-card shadow-2xl">
        <div class="mx-auto mt-2 h-1.5 w-10 rounded-full bg-line" />
        <header class="flex items-start justify-between gap-2 px-4 pt-2">
          <div class="min-w-0">
            <h2 class="text-[17px] font-semibold">
              بدّل <Name>{p.out?.name ?? ''}</Name>
            </h2>
            <p class="text-xs text-mute">
              {p.club} · {p.isOriginal ? 'فلوس بيعه' : 'سعره'} {money(p.price)} · المتاح للبديل {money(Math.max(0, p.budget))}
            </p>
            {p.weak.length > 0 && (
              <div class="mt-1 flex flex-wrap gap-1">
                {p.weak.map((w) => (
                  <span key={w} class="rounded-full bg-warn/15 px-2 py-0.5 text-xs text-warn">{w}</span>
                ))}
              </div>
            )}
          </div>
          <button aria-label="اقفل" class="grid h-11 w-11 shrink-0 place-items-center rounded-full text-mute" onClick={p.onClose}>
            ✕
          </button>
        </header>
        <div class="px-4 pt-2">
          <input
            dir="auto"
            placeholder="دوّر بالاسم (بالإنجليزي)"
            value={p.q}
            onInput={(e) => {
              p.setQ((e.target as HTMLInputElement).value);
              p.setChoice(null);
            }}
            class="min-h-11 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-brand"
          />
          <p class="mt-1 text-xs text-mute">جنب كل لاعب: تقييمك لو دخل (والفرق عن دلوقتي)، و"ن" = نقطه المتوقعة في الـ 6 جولات.</p>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {p.opts === null ? (
            <p class="py-6 text-center text-sm text-mute">بحسب…</p>
          ) : p.q.trim() ? (
            opts.length ? group('نتيجة البحث', opts) : <p class="py-6 text-center text-sm text-mute">مفيش حد بالاسم ده في نفس المركز</p>
          ) : (
            <>
              {group('اقتراحي', opts.filter((o) => o.pin))}
              {group('أحسن البدايل في فلوسك', opts.filter((o) => !o.pin && o.short === 0))}
              {group('هيعلّوا تقييمك، بس فلوسك مش هتكفيهم', opts.filter((o) => !o.pin && o.short > 0))}
              {!opts.some((o) => !o.pin && o.short === 0) && (
                <p class="py-4 text-center text-sm text-mute">
                  {p.budget < 0 ? 'البنك بالسالب، فمفيش حد في فلوسك. ' : `مفيش بديل في فلوسك (المتاح ${money(Math.max(0, p.budget))} مليون). `}
                  دوّر بالاسم وهيقولك ناقصك كام.
                </p>
              )}
            </>
          )}
        </div>
        {picked && (
          <footer class="border-t border-line px-4 pt-3">
            <p class="text-center text-sm">
              تقييمك هيبقى <b class={BAND_TEXT[ratingBand(picked.score)]}>{Math.round(picked.score)}</b>{' '}
              <span class={`rounded-lg px-1.5 py-0.5 text-xs font-semibold ${diffCls(picked.score - p.now)}`}>
                <bdi dir="ltr">{sign(picked.score - p.now)}</bdi>
              </span>
            </p>
            {picked.short > 0 && (
              <p class="mt-1 text-center text-xs font-semibold text-bad">
                فلوسك مش هتكفي: ناقصك {money(picked.short)} مليون. لو أكدت، البنك هيبقى بالسالب لحد ما تبيع حد أرخص.
              </p>
            )}
            <div class="mt-2 grid grid-cols-2 gap-2 pb-2">
              <Btn kind="ghost" onClick={() => p.setChoice(null)}>
                إلغاء
              </Btn>
              <Btn onClick={p.onConfirm}>{picked.short > 0 ? 'أكّد برضو' : 'تأكيد'}</Btn>
            </div>
          </footer>
        )}
      </section>
    </div>
  );
}
