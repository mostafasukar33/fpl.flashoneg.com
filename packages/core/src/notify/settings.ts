/** إعدادات كل جهاز: مشتركة بين السيرفر والواجهة */

export const NOTIF_TYPES = [
  { key: 'deadline24', label: 'تذكير الديدلاين قبلها بـ 24 ساعة', hint: 'التبديلات المجانية والمشكوك فيهم والإيقافات والأسعار والكابتن' },
  { key: 'deadline2', label: 'تذكير الديدلاين قبلها بساعتين', hint: 'التأكيد الأخير واللي اتغير' },
  { key: 'plan', label: 'الخطة اتغيرت', hint: 'لما الكابتن أو التبديل المقترح يتغير فعلًا، والسبب' },
  { key: 'injury', label: 'الإصابات وحالة اللعيبة', hint: 'أول ما خبر لاعب عندك أو في قايمة المتابعة يتغير' },
  { key: 'price', label: 'الأسعار', hint: 'بالليل قبل التغيير، ومعاه أثره على فلوس بيعك' },
  { key: 'risk', label: 'خطر الإيقاف والغياب', hint: 'إنذارات الكروت والغياب بسبب الإعارة' },
  { key: 'fixtures', label: 'تغيير الماتشات', hint: 'ماتش اتأجل، أو دبل أو بلانك جديد في الجولات الجاية' },
  { key: 'rivals', label: 'المنافسين بعد الديدلاين', hint: 'كباتن وشيبس دورياتك، واللعيبة اللي ممكن تخسّرك أو تكسّبك' },
  { key: 'live', label: 'لايف وقت الماتشات', hint: 'جول أو أسيست أو كارت أحمر للعيبتك، والبونص المبدئي. ممكن تبقى كتير' },
  { key: 'matchday', label: 'نهاية يوم الماتشات', hint: 'نقطك النهارده وترتيبك اللايف في دورياتك' },
  { key: 'report', label: 'تقرير الجولة', hint: 'بعد ما البونص يتضاف والدوريات تتحدث' },
  { key: 'system', label: 'تنبيهات النظام', hint: 'لو المحرك وقف أو FPL واقع' },
] as const;

export type NotifType = (typeof NOTIF_TYPES)[number]['key'];
export type AlertType = NotifType | 'test';

export interface QuietHours {
  enabled: boolean;
  /** HH:MM بتوقيت القاهرة */
  start: string;
  end: string;
}

export interface DeviceSettings {
  teamId: number | null;
  leagues: number[];
  notify: Record<NotifType, boolean>;
  quiet: QuietHours;
  watchlist: number[];
  ftOverride: { event: number; value: number } | null;
  /** تفضيلات المساعد */
  plan: PlanSettings;
}

export interface PlanSettings {
  risk: 'safe' | 'balanced' | 'bold';
  /** لعيبة مش عايز تبيعهم */
  locked: number[];
  /** لعيبة مش عايز تشتريهم */
  banned: number[];
  /** فلوس تفضل في البنك (بالعشرات زي now_cost: 5 = 0.5) */
  reserve: number;
}

export const DEFAULT_SETTINGS: DeviceSettings = {
  teamId: null,
  leagues: [],
  notify: { deadline24: true, deadline2: true, plan: true, injury: true, price: true, risk: true, fixtures: true, rivals: true, live: false, matchday: true, report: true, system: true },
  quiet: { enabled: true, start: '00:00', end: '08:00' },
  watchlist: [],
  ftOverride: null,
  plan: { risk: 'balanced', locked: [], banned: [], reserve: 0 },
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** يتحقق من الإعدادات اللي جاية من برّه ويكمّلها بالافتراضي. أي حاجة غلط بتترمي. */
export function normalizeSettings(input: unknown, base: DeviceSettings = DEFAULT_SETTINGS): DeviceSettings {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const out: DeviceSettings = structuredClone({ ...DEFAULT_SETTINGS, ...base, notify: { ...DEFAULT_SETTINGS.notify, ...base.notify }, plan: { ...DEFAULT_SETTINGS.plan, ...(base.plan ?? {}) } });
  if ('teamId' in i) out.teamId = i.teamId === null ? null : int(i.teamId, 1, 99_999_999) ?? out.teamId;
  if (Array.isArray(i.leagues)) out.leagues = [...new Set(i.leagues.map((x: unknown) => int(x, 1, 99_999_999)).filter((x): x is number => x !== null))].slice(0, 20);
  if (Array.isArray(i.watchlist)) out.watchlist = [...new Set(i.watchlist.map((x: unknown) => int(x, 1, 9999)).filter((x): x is number => x !== null))].slice(0, 30);
  if (i.notify && typeof i.notify === 'object') {
    for (const t of NOTIF_TYPES) if (typeof i.notify[t.key] === 'boolean') out.notify[t.key] = i.notify[t.key];
  }
  if (i.quiet && typeof i.quiet === 'object') {
    if (typeof i.quiet.enabled === 'boolean') out.quiet.enabled = i.quiet.enabled;
    if (typeof i.quiet.start === 'string' && HHMM.test(i.quiet.start)) out.quiet.start = i.quiet.start;
    if (typeof i.quiet.end === 'string' && HHMM.test(i.quiet.end)) out.quiet.end = i.quiet.end;
  }
  if (i.plan && typeof i.plan === 'object') {
    const p = i.plan as Record<string, unknown>;
    if (p.risk === 'safe' || p.risk === 'balanced' || p.risk === 'bold') out.plan.risk = p.risk;
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x: unknown) => int(x, 1, 9999)).filter((x): x is number => x !== null))].slice(0, 15) : null);
    out.plan.locked = ids(p.locked) ?? out.plan.locked;
    out.plan.banned = ids(p.banned) ?? out.plan.banned;
    out.plan.reserve = int(p.reserve, 0, 100) ?? out.plan.reserve;
  }
  if ('ftOverride' in i) {
    if (i.ftOverride === null) out.ftOverride = null;
    else if (i.ftOverride && typeof i.ftOverride === 'object') {
      const event = int(i.ftOverride.event, 1, 38);
      const value = int(i.ftOverride.value, 0, 5);
      if (event !== null && value !== null) out.ftOverride = { event, value };
    }
  }
  return out;
}
