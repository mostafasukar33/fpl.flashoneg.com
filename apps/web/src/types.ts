import type { DeviceSettings, EventInfo, PlanReview, PlayerSlim, TeamIssue, TeamSummary } from '@fpl/core';

export interface TeamView {
  pending?: boolean;
  team: TeamSummary;
  issues: TeamIssue[];
  players: Record<string, PlayerSlim>;
  watchlist: PlayerSlim[];
  followed?: number[];
  teams: Record<string, string>;
  next: EventInfo | null;
  current: EventInfo | null;
  priceDeadline: string | null;
  dataAt: { boot: number | null; team: number | null };
  review?: PlanReview | null;
}

export interface SettingsView {
  settings: DeviceSettings;
  subscribed: boolean;
}

export interface InboxItem {
  id: number;
  created_at: number;
  type: string;
  title: string;
  body: string;
  detail: string | null;
  url: string;
  read: number;
  pushed: number;
}

export interface StatusView {
  version: string;
  now: number;
  engine: {
    lastTick: { at: number; job: string | null; reason?: string; ok: boolean; ms: number } | null;
    lastRun: Record<string, number>;
    nextWake: number;
    nextDeadline: { gw: number; at: number } | null;
    reminders: Record<string, number>;
    reportedGw: number;
    currentGw: number | null;
    runs: { at: number; job: string; reason: string; ok: number; ms: number; note: string }[];
  };
  push: { lastPush: { at: number; status: number; ok: boolean; type: string } | null; subscribed: boolean; deviceLastPush: { at: number; status: number } | null };
  errors: { lastError: { at: number; job: string; message: string } | null; consecutiveFailures: number };
  fpl: { okAt: number | null; downSince: number | null; eventStatus: { status: { bonus_added: boolean; date: string; event: number; points: string }[]; leagues: string; at: number } | null };
  counts: { devices: number; subscribed: number; outbox: number; trackedPlayers: number };
  quietNow: boolean;
}
