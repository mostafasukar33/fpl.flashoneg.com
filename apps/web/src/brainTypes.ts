import type {
  BacktestResult, CaptainPick, ChipAdvice, Fixture, Lineup, Metrics, Move, PlanOption, PlanPlayer, PlanSettings, PlanSummary, PlayerRow,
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
  playersAt: number;
  modelAt: number;
}

export type BrainRequest =
  | { type: 'plan'; model: ModelInputsView; team: TeamSummary; prefs: PlanSettings }
  | { type: 'manual'; moves: Move[][] }
  | { type: 'accuracy'; token: string };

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
