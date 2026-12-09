# حالة المشروع (STATUS)

> آخر تحديث: 9 ديسمبر 2026، المرحلة 0.
> أي جلسة جديدة تقرا الملف ده الأول، وبعده `docs/PLAN.md` و`docs/DECISIONS.md`.

## الملخص
| المرحلة | الحالة |
|---|---|
| 0: التجهيز وتجربة المخاطر | ✅ كل اللي مش محتاج Cloudflare خلص · ⏳ **بوابة أ (النشر والقياس على Cloudflare) مستنية موافقة صاحب المشروع** |
| 1: الأساس والإشعارات وفريقي | لسه |
| 2: العقل والمساعد | لسه |
| 3: اللايف والدوري | لسه |
| 4: التحليل | لسه |
| 5: الموسم والتلميع | لسه |

## بيانات صاحب المشروع
- **Team ID:** `3502303`، والفريق اسمه "اهلاوي". بدأ من الجولة 1.
- **التبديلات المجانية للجولة 15 = 4.** صاحب المشروع أكدها من الأبلكيشن الرسمي، و`computeFreeTransfers` بيطلع نفس الرقم.
- **الشيبس:**
  - **اللي اتلعب:** بنش بوست في الجولة 1، ووايلد كارد في الجولة 4.
  - **الباقي من النص الأول:** فري هيت وتريبل كابتن، ولازم يتلعبوا قبل ديدلاين الجولة 19.
- **الدوريات الخاصة:**

  | الدوري | الـ ID | مركزه |
  |---|---|---|
  | فانتازي المتنمرين | 1311786 | 5 من 22 |
  | ريمونتادا | 365696 | 12 من 32 |
  | دوري الأحلام | 268773 | 15 من 75 |

  الافتراضي نتابع الـ 3 دول، والاختيار يبقى من الإعدادات.

## نتايج المرحلة 0

### Cloudflare (قراءة بس، 9/12)
- **Workers:** factory-sync، flash-site، flashon-wallet، hesabat، hesabat-wa، price-radar. **ممنوع لمسهم.** و`fpl-pro` لسه مش موجود.
- **Routes على flashoneg.com:**
  - `www.flashoneg.com/*` → من غير worker
  - `app.flashoneg.com/*` → من غير worker
  - `flash.flashoneg.com/*` → flash-site
  - `*.flashoneg.com/*` → hesabat
  - `img.flashoneg.com/*` → من غير worker
  - `w.flashoneg.com/*` → flashon-wallet
- **DNS:** 27 سجل، ومنهم `AAAA *.flashoneg.com` (proxied)، فـ `fpl.flashoneg.com` مش محتاج سجل جديد.
- **KV:** مفيش أي namespaces.
- **Cron triggers مستخدمة 4 من 5** (الخطة المجانية): hesabat عنده 3 (`17 1 * * 5`، `30 18 * * *`، `41 * * * *`)، وhesabat-wa عنده 1 (`* * * * *`). **فاضل تريجر واحد بس لـ fpl-pro.**
- **الاستهلاك:** الأكونت كله بيستهلك من 20 لـ 25% من حد الـ 100 ألف request في اليوم (hesabat من 11 لـ 17 ألف، وhesabat-wa من 7.5 لـ 11 ألف).
- **التوكن:** مش بيقدر يقرا الفواتير (`/subscriptions` بيرجّع Authentication error)، فمش عارفين نوع الخطة من الـ API. بس فيه Worker (price-radar) وصل p99 بتاعه لـ 52ms CPU، يعني التطبيق الفعلي لحد الـ 10ms مش صارم 100%.
- **إنشاء أي حاجة على Cloudflare (KV أو deploy) اترفض في الجلسة دي** من غير موافقة صريحة في رسالة من صاحب المشروع.

### FPL
- **الـ API كله شغال من غير لوجين،** والـ User-Agent ثابت.
- **تبديلات الجولة الجاية مش بتبان قبل الديدلاين.** جربنا 40 مدير من أول الترتيب العام، ومحدش باينله ولا تبديلة للجولة 15. عشان كده الـ Planner لازم.
- **ترتيب اللعيبة في bootstrap مش بالـ id.**

### القياس المحلي (Node 22 / V8، نفس محرك Workers)
| العملية | الوقت |
|---|---|
| `res.text()` لـ 1.8MB | حوالي 1.9ms |
| `JSON.parse` كامل | حوالي 3.5ms |
| `parseBootstrapPartial` (الراس + 15 أو 40 لاعب، لفة واحدة) | حوالي 1.75ms |

**التقدير:** الـ cron بالقراية الجزئية حوالي 3.5 لـ 4ms CPU، وبالقراية الكاملة حوالي 5.5ms. لسه **لازم** يتقاس على Cloudflare نفسه.

### الكود (شغال ومتختبر)
- **`packages/core`:**
  - **Web Push:** aes128gcm (RFC 8291) وVAPID (RFC 8292) بالـ WebCrypto. مطابق لمثال الـ RFC بايت ببايت، ومكتبة مستقلة (http_ece) بتفك تشفيره، والـ JWT بيتحقق.
  - **قواعد التبديلات المجانية وفلوس البيع.**
  - **القراية الجزئية لـ bootstrap.**
- **`apps/worker`:**
  - proxy لـ FPL بـ whitelist وكاش.
  - Durable Object اسمه `Brain` بـ SQLite.
  - endpoints قياس مؤقتة (`/spike/*`) محمية بـ `SPIKE_KEY`.
  - cron بيتبادل كل دقيقة بين القراية الجزئية والكاملة.
  - اتجرب محليًا بـ `wrangler dev`، وكله شغال: health، والـ proxy (MISS بعدين HIT)، والـ DO، والـ KV، والـ cron، والصفحة، ورفض المسارات والـ params الغلط.
- **14 اختبار ناجحين** (`npm test`)، والـ types سليمة (`npm run typecheck`).

## ⏳ المتبقي من المرحلة 0 (بوابة أ)
يتعمل أول حاجة في الجلسة الجاية، **بعد** موافقة صاحب المشروع الصريحة في رسالته. كل الأوامر من `apps/worker`، ومعاها `CLOUDFLARE_API_TOKEN="$cloudflare_api_token"` و`CLOUDFLARE_ACCOUNT_ID=dc15f3583e80c7272c652c7f7b5b4c87`، **ومن غير طباعة التوكن.**

1. **قبل أي تعديل:** snapshot للـ Workers والـ routes والـ DNS والـ crons.
2. **KV:** `npx wrangler kv namespace create FPL_KV` وبعدين حط الـ id مكان `__KV_ID__` في `wrangler.jsonc`.
3. **النشر:** `npx wrangler deploy`، فيتنشر `fpl-pro` على `fpl-pro.mostafasukar33.workers.dev` من غير routes.
4. **مفتاح القياس:** `openssl rand -hex 16 > <scratch>/spike_key && npx wrangler secret put SPIKE_KEY < <scratch>/spike_key`
5. **القياس:**
   - `/api/health`
   - `/spike/fpl?k=..` (هل FPL بيرد على Cloudflare؟)
   - `/spike/cache?k=..` (الـ Cache API على workers.dev)
   - `/spike/do?k=..` (الـ Durable Object شغال بالتوكن ده؟)
   - `/spike/kv?k=..`
   - `/spike/bench?mode=none|partial|full&k=..`: كل mode 20 مرة.
6. **الـ CPU:**
   - من `npx wrangler tail fpl-pro --format json` (حقل `cpuTime` لو موجود).
   - أو GraphQL `workersInvocationsAdaptive` (`quantiles { cpuTimeP50 cpuTimeP99 }`، `dimensions { status scriptName }`) لفترة القياس.
   - **الـ cron:** 10 تشغيلات على الأقل، وتأكد إن مفيش `exceededCpu`.
7. **سجّل الأرقام هنا وخد القرار:**
   - قراية جزئية ولا كاملة؟
   - Durable Object ولا KV بس؟
   - المجاني كفاية ولا لأ؟
8. **التنضيف:** امسح `/spike/*` و`SPIKE_KEY` (`npx wrangler secret delete SPIKE_KEY`)، وخلّي الـ cron على جدول الإنتاج.
9. **بعد التعديل:** snapshot تاني، وdiff يثبت إن مفيش حاجة تانية اتغيرت.
