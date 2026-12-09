/**
 * قراية جزئية لـ bootstrap-static (1.8MB) من غير JSON.parse للملف كله.
 * الملف شكله: {"chips":..,"events":..,"game_config":..,"teams":..,"element_types":[..],"elements":[{...},{...}]}
 * - الراس (كل حاجة قبل elements) حوالي 45KB بيتعمله parse عادي.
 * - كل لاعب بيبدأ بـ {"can_transact" فبندور على اللاعبين المطلوبين بس بعمليات نصوص native.
 * لو الشكل اتغير، الدالة بترجع null والكود اللي بيستخدمها يرجع لـ JSON.parse الكامل.
 */
const ELEMENTS_KEY = '"elements":[';
const ELEMENT_START = '{"can_transact"';

export interface PartialBootstrap<H = Record<string, unknown>, E = Record<string, unknown>> {
  head: H;
  elements: Map<number, E>;
}

export function parseBootstrapPartial<H = Record<string, unknown>, E = Record<string, unknown>>(
  text: string,
  ids: Iterable<number>,
): PartialBootstrap<H, E> | null {
  const at = text.indexOf(ELEMENTS_KEY);
  if (at < 0 || !text.endsWith(']}')) return null;
  let head: H;
  try {
    head = JSON.parse(text.slice(0, at - 1) + '}') as H; // نشيل الفاصلة اللي قبل "elements"
  } catch {
    return null;
  }
  const arrStart = at + ELEMENTS_KEY.length;
  const arrEnd = text.length - 2; // قبل ]}
  const elements = new Map<number, E>();
  const want = new Set(ids);
  // لفة واحدة على "id": جوه المصفوفة (اللعيبة مش مترتبين بالـ id)، ونقف أول ما نلاقي كل المطلوب.
  // "id": مينفعش يظهر جوه نص لأن أي " جوه النص بتبقى \" في JSON، ومفيش أوبجكت جوه اللاعب فيه مفتاح id.
  let cursor = arrStart;
  while (elements.size < want.size) {
    const pos = text.indexOf('"id":', cursor);
    if (pos < 0 || pos > arrEnd) break;
    let q = pos + 5;
    let id = 0;
    for (let ch = text.charCodeAt(q); ch >= 48 && ch <= 57; ch = text.charCodeAt(++q)) id = id * 10 + (ch - 48);
    cursor = q;
    if (!want.has(id) || elements.has(id)) continue;
    const start = text.lastIndexOf(ELEMENT_START, pos);
    if (start < arrStart) return null;
    const next = text.indexOf(ELEMENT_START, pos);
    const end = next < 0 ? arrEnd : next - 1; // نشيل الفاصلة بين العناصر
    try {
      const el = JSON.parse(text.slice(start, end)) as E & { id?: number };
      if (el.id !== id) return null;
      elements.set(id, el);
    } catch {
      return null;
    }
    cursor = end;
  }
  return { head, elements };
}
