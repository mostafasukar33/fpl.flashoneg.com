/**
 * إعدادات الموديل كلها في مكان واحد. القيم الفعلية في trained/params.json، والملف ده بيطلع من `npm run train`
 * (التدريب على المواسم اللي فاتت جوه الجلسة، مش على السيرفر). السيرفر والموبايل بيقروا الأرقام دي بس.
 */
import trained from './trained/params.json';

/** الدقايق المتعلمة: logistic لاحتمال البداية، ومتوسطات لـ 60 دقيقة والبديل (من المواسم اللي فاتت) */
export interface MinutesParams {
  /** معاملات الـ logistic لاحتمال البداية: [ثابت، نسبة البداية السريعة، نسبة البداية البطيئة، بدأ آخر جولة، بدأ اللي قبلها، فرصة ضايعة آخر جولة] */
  start: number[];
  /** احتمال يكمل 60 لو بدأ: (fM60 + a) / (fSt + b) */
  m60: [number, number];
  /** احتمال يدخل بديل لو مبدأش */
  sub: [number, number];
  /** وزن الموديل المتعلم قدام الحسبة القديمة (1 = المتعلم بس) */
  blend?: number;
  /** أقصى زيادة للمتعلم فوق الحسبة القديمة (من غير = مفيش حد) */
  up?: number;
}

export interface BonusParams {
  /** معاملات البونص المتعلم على مدخلات bonusX (من المواسم اللي فاتت بـ least squares) */
  coef: number[];
}

export interface PenParams {
  /** xG البلنتي الواحد */
  xgPerPen: number;
  /** متوسط البلنتيات للفريق في الماتش (عند هجوم متوسط) */
  perMatch: number;
  /** وزن الإضافة للمسدد الأول (0 = من غير) */
  weight: number;
}

export interface MarketParams {
  /** وزن السوق في الأهداف المتوقعة للفريق (الهجوم). 0 = موديلنا بس */
  weight: number;
  /** وزن السوق في الأهداف المتقبلة (الدفاع والكلين شيت). لو مش موجود = weight */
  def?: number;
}

export interface RangeParams {
  /** النسب المئوية للمدى (من الـ Monte Carlo) اللي بتخلي النقط الحقيقية جواه حوالي 80% من المرات */
  lo: number;
  hi: number;
  /** التغطية اللي اتقاست على المواسم اللي فاتت */
  coverage?: number;
}

/** معايرة المستوى (المرحلة 8، D35): التوقع × mult + perApp × احتمال يلعب. mult > 0 فالترتيب مبيتغيرش بالضرب */
export interface CalibParams {
  mult: number;
  perApp: number;
}

export interface ModelParams {
  version: string;
  trainedAt: string | null;
  seasons: string[];
  fit: { halfLife: number; xgWeight: number; priorWeight: number };
  hl: { fast: number; slow: number };
  shrink: { xMin: number; svMin: number; dcStarts: number; cardMin: number; bnMin: number };
  minutes: MinutesParams | null;
  bonus: BonusParams | null;
  pens: PenParams | null;
  market: MarketParams | null;
  range: RangeParams | null;
  calib?: CalibParams | null;
  /** اللي دخل من التدريب، واللي دخل بقرار صريح من صاحب المشروع */
  adopted?: string[];
  forcedByOwner?: string[];
}

export const PARAMS: ModelParams = trained as ModelParams;

/** نسخة من الإعدادات مع تعديلات (للتدريب والاختبارات) */
export function withParams(over: Partial<ModelParams>, base: ModelParams = PARAMS): ModelParams {
  return {
    ...base,
    ...over,
    fit: { ...base.fit, ...over.fit },
    hl: { ...base.hl, ...over.hl },
    shrink: { ...base.shrink, ...over.shrink },
  };
}
