/**
 * التبديلات اللي عملتها في الأبلكيشن الرسمي (FPL مبيبينهاش لحد الديدلاين): زرار تسجيل، وشريط بيقولك إن الحساب ماشي عليها مع زرار تراجع.
 */
import { useState } from 'preact/hooks';
import type { Move, TeamSummary } from '@fpl/core';
import { clearRecorded, recordMoves, type RecordedView } from './brain';
import { Btn, Icon, Name, Note } from './ui';

export function RecordedBanner(p: { recorded: RecordedView | null; onChange: () => void }) {
  if (!p.recorded) return null;
  const r = p.recorded;
  return (
    <Note kind={r.overBudget ? 'warn' : 'info'}>
      <p class="font-semibold text-ink">محسوب على تبديلاتك المسجلة ({r.moves.length})</p>
      <ul class="mt-1 space-y-0.5">
        {r.moves.map((m) => (
          <li key={`${m.out}-${m.in}`} class="flex items-center gap-1.5">
            <Icon name="up" class="h-3.5 w-3.5 text-bad" stroke={2.6} />
            <Name>{m.outName}</Name>
            <Icon name="chev" class="h-3.5 w-3.5 text-faint" />
            <Icon name="dn" class="h-3.5 w-3.5 text-brand" stroke={2.6} />
            <span class="font-semibold text-ink">
              <Name>{m.inName}</Name>
            </span>
          </li>
        ))}
      </ul>
      {r.hits > 0 && <p class="mt-1">ودي عدّت المجاني: -{r.hits * 4} نقطة.</p>}
      {r.overBudget && <p class="mt-1">الفلوس بالسالب: غالبًا في تبديلة اتسجلت غلط.</p>}
      <p class="mt-1 text-xs">FPL مبيوريناش التبديلات دي لحد الديدلاين، فسجلناها على موبايلك بس. بعد الديدلاين بتتمسح لوحدها.</p>
      <button
        class="press mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold text-ink"
        onClick={() => {
          clearRecorded();
          p.onChange();
        }}
      >
        تراجع (امسح التسجيل)
      </button>
    </Note>
  );
}

/** "عملت دي في الرسمي": يسجّل التبديلات ويعيد الحساب */
export function RecordButton(p: { team: TeamSummary | undefined; moves: Move[]; onDone: () => void; label?: string }) {
  const [ask, setAsk] = useState(false);
  if (!p.team || !p.moves.length) return null;
  if (!ask)
    return (
      <Btn kind="ghost" icon="check" class="mt-3 w-full" onClick={() => setAsk(true)}>
        {p.label ?? 'عملتها في الأبلكيشن الرسمي'}
      </Btn>
    );
  return (
    <div class="fade-in mt-3 rounded-xl border border-line bg-card2 p-3 text-sm">
      <p>متأكد إنك أكدتها في الأبلكيشن الرسمي؟ هنحسب كل حاجة على فريقك بعدها لحد الديدلاين.</p>
      <div class="mt-2 grid grid-cols-2 gap-2">
        <Btn
          onClick={() => {
            recordMoves(p.team!, p.moves);
            setAsk(false);
            p.onDone();
          }}
        >
          أيوه، عملتها
        </Btn>
        <Btn kind="ghost" onClick={() => setAsk(false)}>
          لأ
        </Btn>
      </div>
    </div>
  );
}
