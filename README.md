# FPL Pro

أبلكيشن شخصي لـ Fantasy Premier League على الأيفون (PWA). بيتابع الفريق، وبيحلل ويقترح التبديلات والكابتن والتشكيلة والشيبس، وبيبعت إشعارات Push لوحده.

- **الخطة الكاملة:** [`docs/PLAN.md`](docs/PLAN.md)
- **فين وصلنا:** [`docs/STATUS.md`](docs/STATUS.md)
- **القرارات وأسبابها:** [`docs/DECISIONS.md`](docs/DECISIONS.md)
- **أوامر المراحل للجلسات الجديدة:** [`docs/prompts/`](docs/prompts/)

## شكل المشروع
| المسار | دوره |
|---|---|
| `apps/worker` | Cloudflare Worker اسمه `fpl-pro`: API (proxy لـ FPL)، والمحرك (cron)، والإشعارات، والواجهة كـ Static Assets |
| `apps/web` | الواجهة: Vite + Preact (من المرحلة 1) |
| `packages/core` | العقل المشترك بين السيرفر والموبايل: قواعد اللعبة، والتشفير، والموديل، والـ solver |
| `docs/` | الخطة، والحالة، والقرارات |

## الأوامر
```bash
npm install          # مرة واحدة
npm test             # الاختبارات (vitest)
npm run typecheck    # فحص الـ types

# النشر (من apps/worker). التوكن جاي من متغير البيئة ومبيتطبعش:
cd apps/worker
CLOUDFLARE_API_TOKEN="$cloudflare_api_token" npx wrangler deploy
```

اختبار القراية الجزئية على ملف bootstrap حقيقي (اختياري):
```bash
curl -s -A "Mozilla/5.0" -o /tmp/bs.json https://fantasy.premierleague.com/api/bootstrap-static/
FPL_BOOTSTRAP_FILE=/tmp/bs.json npm test
```

## قواعد مهمة
- **ممنوع لمس أي Worker أو route أو DNS تاني على الأكونت.** وأي تعديل على Cloudflare لازم موافقة صريحة الأول (`docs/PLAN.md` قسم 3).
- **مفيش أي بيانات دخول لـ FPL بتتخزن.** الأبلكيشن بيعرف الـ Team ID بس.
- **الأسرار (مفاتيح VAPID وغيرها)** بتتحط بـ `wrangler secret put` بس، ومبتتكتبش في الكود ولا في git.
