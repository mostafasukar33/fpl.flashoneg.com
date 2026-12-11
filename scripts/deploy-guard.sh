#!/usr/bin/env bash
# حارس النشر: بيشتغل لوحده قبل أي `npm run deploy`، وبيرفض النشر لو:
#   1) الكود اللي هيتنشر مش هو main اللي على GitHub بالظبط،
#   2) أو فيه تعديلات مش متسجلة (commit)،
#   3) أو الموقع شغال دلوقتي بنسخة مش موجودة في الكود ده (يعني حد نشر من برّه main).
# السبب: يوم 9/12 نسخة اتنشرت من فرع تاني ومسحت إعادة التصميم من الموقع (STATUS: "دمج النسخ المتفرقة").
# للتجربة بس: GUARD_LIVE_VERSION بيحط نسخة الموقع بدل ما يسأل الموقع.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

fail() {
  echo "" >&2
  echo "❌ النشر اترفض: $1" >&2
  echo "   (القاعدة في CLAUDE.md: النشر من main بس، وبعد ما كل الشغل يتدمج فيه)" >&2
  exit 1
}

# 2) مفيش تعديلات مش متسجلة
[ -z "$(git status --porcelain)" ] || fail "فيه تعديلات مش متسجلة. سجّلها (commit) وادمجها في main الأول."

# 1) الكود = main اللي على GitHub بالظبط
git fetch -q origin main || fail "مش قادر أوصل لـ GitHub عشان أتأكد إن الكود هو main."
head=$(git rev-parse HEAD)
main=$(git rev-parse origin/main)
if [ "$head" != "$main" ]; then
  if git merge-base --is-ancestor "$main" "$head"; then
    fail "الكود ده فيه شغل لسه مش في main على GitHub. ادمجه وادفعه لـ main (git push origin HEAD:main) الأول."
  else
    fail "الكود ده ناقصه شغل موجود في main على GitHub. هات main الأول (git merge origin/main) وجرّب تاني."
  fi
fi

# 3) نسخة الموقع موجودة في الكود ده (لو مش موجودة، يبقى فيه شغل اتنشر من برّه main وهيتمسح)
live=${GUARD_LIVE_VERSION:-$(curl -s -m 15 https://fpl.flashoneg.com/api/health | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')}
if [ -z "$live" ]; then
  echo "⚠️ مش قادر أعرف نسخة الموقع (/api/health مش بيرد). هكمل من غير الفحص ده." >&2
# النتيجة بتتحفظ الأول: "git log | grep -q" مع pipefail بيفشل لوحده (141) لما grep يقفل بدري وفيه أكتر من سطر (11/12)
elif [ -z "$(git log HEAD -m --format=%H -S"'$live'" -- apps/worker/src/brain.ts)" ]; then
  fail "الموقع شغال بالنسخة '$live'، ودي مش موجودة في main. يعني فيه شغل اتنشر من برّه main، ولو نشرت دلوقتي هيتمسح. ادمجه في main الأول."
fi

echo "✅ حارس النشر: الكود هو main بالظبط ($(git rev-parse --short HEAD))، ونسخة الموقع (${live:-?}) جزء منه."
