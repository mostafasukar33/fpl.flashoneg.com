# FPL Pro

أبلكيشن شخصي لـ Fantasy Premier League على الأيفون (PWA). بيتابع الفريق، وبيحلل ويقترح التبديلات والكابتن والتشكيلة والشيبس، وبيبعت إشعارات Push لوحده.

- **فين وصلنا (صفحة واحدة):** [`docs/STATUS.md`](docs/STATUS.md)
- **كل البنود وحالتها:** [`docs/ROADMAP.md`](docs/ROADMAP.md)
- **التصميم الأصلي:** [`docs/PLAN.md`](docs/PLAN.md)
- **أرشيف تفاصيل كل مرحلة:** [`docs/history.md`](docs/history.md)
- **القاموس:** [`docs/GLOSSARY.md`](docs/GLOSSARY.md)
- **القرارات وأسبابها:** [`docs/DECISIONS.md`](docs/DECISIONS.md)
- **أوامر المراحل للجلسات الجديدة:** [`docs/prompts/`](docs/prompts/)

## شكل المشروع
| المسار | دوره |
|---|---|
| `apps/worker` | Cloudflare Worker اسمه `fpl-pro`: API (proxy لـ FPL)، والمحرك (cron)، والإشعارات، والواجهة كـ Static Assets |
| `apps/web` | الواجهة (PWA): Vite + Preact + Tailwind v4، والـ build بيطلع في `apps/worker/public` |
| `packages/core` | العقل المشترك بين السيرفر والموبايل: قواعد اللعبة، والتشفير، والموديل، والـ solver |
| `docs/` | الخطة، والحالة، والقرارات |

## الأوامر
```bash
npm install          # مرة واحدة
npm test             # الاختبارات (vitest)
npm run typecheck    # فحص الـ types

npm run build        # الواجهة ← apps/worker/public

# النشر (build + deploy) من main بس. حارس النشر بيرفض لو الكود مش main بالظبط. التوكن جاي من متغير البيئة ومبيتطبعش:
CLOUDFLARE_API_TOKEN="$cloudflare_api_token" npm run deploy

# قبل وبعد أي تعديل على Cloudflare: snapshot وdiff (قراية بس)
scripts/cf-snapshot.sh before.json   # ... التعديل ...
scripts/cf-snapshot.sh after.json && diff before.json after.json

# screenshots للموبايل (390×844، deviceScaleFactor 2)
BASE=https://fpl-pro.mostafasukar33.workers.dev TOKEN=<device token> OUT=shots NODE_PATH=$(npm root -g) node apps/web/scripts/screens.mjs

# الأيقونات (من SVG بـ Chromium)
npm run icons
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
