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
  for (const id of ids) {
    const pos = text.indexOf(`"id":${id},`, arrStart);
    if (pos < 0 || pos > arrEnd) continue;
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
  }
  return { head, elements };
}
