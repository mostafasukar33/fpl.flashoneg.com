/** ساعات الهدوء بتوقيت القاهرة (Africa/Cairo، وفيها توقيت صيفي فبنستخدم Intl مش offset ثابت) */
import type { QuietHours } from './settings';

export const CAIRO_TZ = 'Africa/Cairo';

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** الدقايق من نص الليل بتوقيت القاهرة */
export function cairoMinutes(at: number): number {
  const parts = fmt.formatToParts(new Date(at));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function isQuiet(at: number, q: QuietHours): boolean {
  if (!q.enabled) return false;
  const s = toMin(q.start);
  const e = toMin(q.end);
  if (s === e) return false;
  const m = cairoMinutes(at);
  return s < e ? m >= s && m < e : m >= s || m < e; // لو بتعدّي نص الليل
}

/** أول لحظة بعد at ساعات الهدوء بتخلص فيها (بدقة دقيقة). لو مش هدوء بيرجّع at */
export function quietEndsAt(at: number, q: QuietHours): number {
  if (!isQuiet(at, q)) return at;
  const e = toMin(q.end);
  const m = cairoMinutes(at);
  const diff = (e - m + 1440) % 1440 || 1440;
  // نبدأ من بداية الدقيقة ونزوّد الفرق، ونصحح لو التوقيت الصيفي غيّر الساعة
  let t = at - (at % 60_000) + diff * 60_000;
  for (let i = 0; i < 180 && isQuiet(t, q); i++) t += 60_000;
  return t;
}

/** "الجمعة 3:30 م" بتوقيت القاهرة */
export function cairoTime(at: number | string, withDay = true): string {
  const d = new Date(at);
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: CAIRO_TZ,
    weekday: withDay ? 'long' : undefined,
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}
