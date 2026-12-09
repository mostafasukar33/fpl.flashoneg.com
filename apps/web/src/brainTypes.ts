import type {
  FdrRow, FixtureChange, StatRow,
  BacktestResult, CaptainPick, SeasonChipPlan, ChipAdvice, Fixture, Lineup, Metrics, Move, PlanOption, PlanPlayer, PlanSettings, PlanSummary, PlayerRow,
  ScoringConfig, TeamMatch, TeamSummary,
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
  /** المرحلة 4: إحصائيات كل اللعيبة، وأسامي الفرق، وآخر تغيير في الماتشات */
  stats?: StatRow[];
  teamNames?: Record<string, string>;
  fixtureChanges?: { at: number; changes: FixtureChange[] } | null;
}

export type BrainRequest =
  | { type: 'plan'; model: ModelInputsView; team: TeamSummary; prefs: PlanSettings }
  | { type: 'manual'; moves: Move[][] }
  | { type: 'accuracy'; token: string }
  | { type: 'analysis'; model: ModelInputsView };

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
  squadAfter: number[];
  bank: number;
  summary: PlanSummary;
  chips: ChipAdvice[];
}

export interface PlanResult {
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
