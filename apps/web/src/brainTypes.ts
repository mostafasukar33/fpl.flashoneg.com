import type { SquadScore, SwapOption } from '@fpl/core';
import type {
  FdrRow, FixtureChange, StatRow,
  BacktestResult, CaptainPick, SeasonChipPlan, ChipAdvice, Fixture, Lineup, Metrics, Move, PlanOption, PlanPlayer, PlanSettings, PlanSummary, PlayerRow,
  ScoringConfig, TeamMatch, TeamSummary, TeamRating,
} from '@fpl/core';

/** رد /api/model: مدخلات الموديل كاملة (الموبايل بيحسب بنفسه) */
export interface ModelInputsView {
  pending?: boolean;
  players: PlayerRow[];
  features: string;
  matches: TeamMatch[];
  teamIds: number[];
  prior: Record<number, { att: number; def: number }>;
  fixtures: Fixture[];
  gws: { id: number; deadline: string }[];
  scoring: ScoringConfig | null;
  /** ترتيب البلنتيات (المرحلة 7) */
  penOrder?: Record<number, number | null>;
  /** الأهداف المتوقعة من أسعار المراهنات لكل ماتش (D31) */
  market?: Record<number, [number, number]>;
  playersAt: number;
  modelAt: number;
  /** المرحلة 4: إحصائيات كل اللاعبين، وأسامي الفرق، وآخر تغيير في الماتشات */
  stats?: StatRow[];
  facts?: import('@fpl/core').Facts;
  teamNames?: Record<string, string>;
  fixtureChanges?: { at: number; changes: FixtureChange[] } | null;
}

export type BrainRequest =
  | { type: 'plan'; model: ModelInputsView; team: TeamSummary; prefs: PlanSettings }
  | { type: 'manual'; moves: Move[][] }
  | { type: 'accuracy'; token: string }
  | { type: 'analysis'; model: ModelInputsView }
  | { type: 'rating'; model: ModelInputsView; team: RatingTeam; prefs: PlanSettings; upgrades?: TeamSummary | null; rivals?: RatingTeam[] }
  | { type: 'rateSquads'; squads: number[][]; from: number; hits: number }
  | { type: 'sandbox'; squad: number[]; hits: number }
  | { type: 'swapOptions'; squad: number[]; out: number; budget: number; pin: number | null; query: string };

/** التجربة على الملعب ("تقييمي"، D58): تقييم التشكيلة وتشكيلتها في الجولة الجاية. ready=false: التقييم لسه متحسبش */
export interface SandboxResult {
  ready: boolean;
  score: SquadScore | null;
  lineup: Lineup | null;
  /** لاعبين التشكيلة */
  players: PlanPlayer[];
}

/** بدايل لاعب في التجربة، ولعيبتهم */
export interface SwapOptionsResult {
  ready: boolean;
  options: SwapOption[];
  players: PlanPlayer[];
}

/** تقييم سريع لتشكيلات في المخطط (قدام أحسن 15 اللي اتحسبت في آخر تقييم لفريقك). ready=false: التقييم لسه متحسبش */
export interface RateSquadsResult {
  ready: boolean;
  scores: SquadScore[];
}

/** فريق نقيّمه: فريقك (بفلوس البيع الحقيقية) أو فريق تاني من تشكيلته العامة (فلوس البيع = السعر، تقريب) */
export interface RatingTeam {
  key: string;
  name: string;
  squad: { id: number; sell: number }[];
  bank: number;
  /** فلوس البيع مش معروفة (فريق تاني): بنستخدم السعر الحالي */
  approxSell?: boolean;
}

/** "علّي تقييمك": تبديلة، وتبديلتين، والجريء (-4) لو عدّى هامش المساعد (D41) */
export interface RatingUpgrade {
  kind: 'one' | 'two' | 'hit';
  moves: Move[];
  hits: number;
  /** التقييم بعد التبديلات */
  score: number;
  /** نقط زيادة على الأفق (بالأوزان، قبل الـ -4) */
  gain: number;
}

export interface RatingResult {
  gws: number[];
  /** اللاعبين اللي ليهم ذكر في النتيجة بس */
  players: PlanPlayer[];
  mine: TeamRating & { key: string; name: string; approxSell?: boolean };
  upgrades: RatingUpgrade[];
  rivals: (TeamRating & { key: string; name: string; approxSell?: boolean })[];
  /** الـ MILP اشتغل (التقييم بالظبط) ولا الـ greedy (تقريبي) */
  exact: boolean;
  ms: number;
}

/** التحليل: جدول الماتشات من موديلنا + توقع كل لاعب على الأفق */
export interface AnalysisResult {
  gws: number[];
  fdr: FdrRow[];
  /** id ← نقط متوقعة لكل جولة في الأفق */
  xp: Record<number, number[]>;
  /** احتمال يبدأ الجولة الجاية */
  pStart: Record<number, number>;
  /** المدى الصادق للجولة الجاية [من، لـ] (المرحلة 7) */
  range?: Record<number, [number, number]>;
  ms: number;
}

export interface OptionView extends PlanOption {
  lineup: Lineup;
  captains: CaptainPick[];
  singles?: ReturnType<typeof import('@fpl/core').singleMoves>;
  squadAfter: number[];
  bank: number;
  summary: PlanSummary;
  chips: ChipAdvice[];
}

export interface PlanResult {
  comparison?: import("@fpl/core").PlanComparison;
  facts?: import('@fpl/core').Facts;
  matches?: ReturnType<typeof import('@fpl/core').nextMatches>;
  congested?: number[];
  updates?: {id:number; news:string; chance:number|null}[];
  playersAt?: number;
  gws: number[];
  players: PlanPlayer[];
  options: OptionView[];
  recommended: PlanOption['kind'];
  ft: number;
  bank: number;
  modelAt: number;
  upTo: number;
  /** مين حسب الخطة: الـ MILP (الأساسي) ولا الـ beam (الاحتياطي)، وفي قد إيه، وأنهي اختيارات الـ MILP حسّنها */
  solver?: { kind: 'milp' | 'beam'; ms: number; improved: string[] };
  /** المدى الصادق للجولة الجاية لكل لاعب في التشكيلة والداخلين (المرحلة 7) */
  ranges?: Record<number, [number, number]>;
  /** خطة الشيبس للموسم كله (المرحلة 8) */
  season?: SeasonChipPlan | null;
  /** قيمة كل شيبة في كل جولة (للرسم) */
  seasonValues?: Record<string, { gw: number; gain: number; exact: boolean }[]> | null;
  ms: number;
}

export interface ManualResult {
  perGw: { gw: number; points: number; hits: number; lineup: Lineup }[];
  total: number;
  baseline: number;
  valid: boolean;
  error?: string;
}

export interface AccuracyResult {
  pending: boolean;
  backtest?: BacktestResult | null;
  vsFpl?: { gw: number; ours: Metrics; fpl: Metrics }[];
  upTo?: number;
}
