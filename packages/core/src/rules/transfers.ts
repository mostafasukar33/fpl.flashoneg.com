/**
 * حساب التبديلات المجانية وفلوس البيع الحقيقية.
 *
 * قاعدة التبديلات المجانية (اتأكدت على فريق حقيقي: الحساب طلع 4 ومطابق للأبلكيشن الرسمي):
 * - قبل أول ديدلاين للفريق: تبديلات مفتوحة، وبعدها بيبقى معاك 1 للجولة الجاية.
 * - كل جولة عادية: المتبقي = المتاح - المجاني اللي استخدمته، وبعدين +1، وبحد أقصى (1 + max_extra_free_transfers).
 * - جولة وايلد كارد أو فري هيت: المتخزن بيفضل زي ما هو، ومن غير +1.
 */

export interface HistoryEvent {
  event: number;
  event_transfers: number;
  event_transfers_cost: number;
}

export interface ChipPlay {
  name: string; // wildcard | freehit | bboost | 3xc
  event: number;
}

export interface FreeTransfersInput {
  current: HistoryEvent[];
  chips: ChipPlay[];
  /** أول جولة للفريق (entry.started_event) */
  startedEvent: number;
  /** game_config.rules.max_extra_free_transfers (حالياً 4، يعني الحد 5) */
  maxExtraFreeTransfers: number;
  /** نقطة الهيت (حالياً 4) */
  hitCost?: number;
}

export interface FreeTransfersTrace {
  event: number;
  available: number | 'unlimited';
  used: number;
  paid: number;
  chip?: string;
}

export function computeFreeTransfers(input: FreeTransfersInput): { next: number; trace: FreeTransfersTrace[] } {
  const max = 1 + input.maxExtraFreeTransfers;
  const hit = input.hitCost ?? 4;
  const chipAt = new Map(input.chips.map((c) => [c.event, c.name]));
  const rows = [...input.current].sort((a, b) => a.event - b.event);
  const trace: FreeTransfersTrace[] = [];
  let ft = 0;
  let started = false;
  for (const r of rows) {
    if (r.event < input.startedEvent) continue;
    const chip = chipAt.get(r.event);
    const paid = Math.round(r.event_transfers_cost / hit);
    if (!started) {
      started = true;
      trace.push({ event: r.event, available: 'unlimited', used: r.event_transfers, paid, chip });
      ft = 1;
      continue;
    }
    trace.push({ event: r.event, available: ft, used: r.event_transfers, paid, chip });
    if (chip === 'wildcard' || chip === 'freehit') continue; // المتخزن ثابت ومن غير +1
    const freeUsed = Math.max(0, r.event_transfers - paid);
    ft = Math.min(max, Math.max(0, ft - freeUsed) + 1);
  }
  return { next: started ? ft : 1, trace };
}

/** سعر البيع: لو السعر نزل تبيع بالسعر الحالي، لو علي تاخد (1 - fee) من المكسب مقرّب لتحت. كل الأسعار بالعُشر (×10) */
export function sellingPrice(purchase: number, now: number, sellOnFee = 0.5): number {
  if (now <= purchase) return now;
  return purchase + Math.floor((now - purchase) * (1 - sellOnFee));
}

export interface TransferRecord {
  element_in: number;
  element_in_cost: number;
  event: number;
  time: string;
}

/**
 * سعر الشراء لكل لاعب في التشكيلة.
 * - لو اشتريته بتبديلة: آخر سعر شراء (من غير تبديلات جولة الفري هيت لأن التشكيلة بترجع بعدها).
 * - لو موجود من أول الموسم: سعره وقت ما الفريق بدأ (priceAtStart).
 */
export function purchasePrices(
  squad: number[],
  transfers: TransferRecord[],
  freeHitEvents: number[],
  priceAtStart: (element: number) => number,
): Map<number, number> {
  const fh = new Set(freeHitEvents);
  const latest = new Map<number, TransferRecord>();
  for (const t of transfers) {
    if (fh.has(t.event)) continue;
    const prev = latest.get(t.element_in);
    if (!prev || t.time > prev.time) latest.set(t.element_in, t);
  }
  const out = new Map<number, number>();
  for (const el of squad) out.set(el, latest.get(el)?.element_in_cost ?? priceAtStart(el));
  return out;
}
