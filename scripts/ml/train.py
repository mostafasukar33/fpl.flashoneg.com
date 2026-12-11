"""
الموديل المتعلم (D62، تجربة بند الدقة 2): Gradient Boosting بيتعلم من نفس المواصفات اللي موديلنا بيستخدمها
(ومعاها توقعنا نفسه كمواصفة)، على المواسم اللي فاتت. كل توقع للجولة t مبني على اللي قبلها بس.

  python3 scripts/ml/train.py [--per-pos] [--no-ours] [--residual] [--out=ملف.json]
  --median: بيتعلم الوسيط بدل المتوسط (أقل غلط في المتوسط)
  --residual: بيتعلم "التصحيح" على توقعنا (النقط − توقعنا) بدل النقط نفسها، والتوقع = توقعنا + التصحيح

الدخل: .cache/exp/features.csv (من npm run accuracy-exp -- --part=dump)
الخرج: .cache/exp/ml-pred.json  ←  { "موسم:جولة:لاعب": توقع }  ونقيسه بـ npm run accuracy-exp -- --part=ml

عشان مفيش موسم يتقاس بموديل شافه:
  - مواسم التدريب: كل موسم بموديل اتعلم على التاني (cross-fit)
  - 2025-26: موديل اتعلم على 2023-24 و2024-25
  - الموسم الحالي: موديل اتعلم على التلات مواسم اللي فاتت
محتاج: numpy وscikit-learn (مش جزء من الأبلكيشن، للتجربة بس).
"""
import csv, json, sys
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

ROOT = __file__.rsplit('/scripts/', 1)[0]
per_pos = '--per-pos' in sys.argv
no_ours = '--no-ours' in sys.argv
residual = '--residual' in sys.argv
loss = 'absolute_error' if '--median' in sys.argv else 'squared_error'
out_name = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--out=')), 'ml-pred.json')

rows = list(csv.DictReader(open(f'{ROOT}/.cache/exp/features.csv')))
skip = {'season', 't', 'id', 'pts', 'min'} | ({'ours'} if no_ours else set())
feats = [k for k in rows[0].keys() if k not in skip]
X = np.array([[float(r[k]) for k in feats] for r in rows])
y = np.array([float(r['pts']) for r in rows])
season = np.array([r['season'] for r in rows])
pos = np.array([int(r['pos']) for r in rows])
keys = [f"{r['season']}:{r['t']}:{r['id']}" for r in rows]
ours_all = np.array([float(r['ours']) for r in rows])
target = y - ours_all if residual else y
cat = [k == 'pos' for k in feats]

def fit(mask):
    m = HistGradientBoostingRegressor(loss=loss, max_iter=400, learning_rate=0.04, max_leaf_nodes=15, min_samples_leaf=80, l2_regularization=1.0,
                                      categorical_features=None if per_pos else cat, random_state=7)
    m.fit(X[mask], target[mask])
    return m

def predict(train_mask, test_mask, pred):
    if per_pos:
        for p in (1, 2, 3, 4):
            tm, sm = train_mask & (pos == p), test_mask & (pos == p)
            if sm.any():
                pred[sm] = fit(tm).predict(X[sm])
    else:
        pred[test_mask] = fit(train_mask).predict(X[test_mask])

pred = np.zeros(len(y))
S = lambda *names: np.isin(season, names)
predict(S('2024-25'), S('2023-24'), pred)
predict(S('2023-24'), S('2024-25'), pred)
predict(S('2023-24', '2024-25'), S('2025-26'), pred)
predict(S('2023-24', '2024-25', '2025-26'), S('2026-27'), pred)
if residual:
    pred = ours_all + pred

for s in ('2023-24', '2024-25', '2025-26', '2026-27'):
    m = season == s
    ours = ours_all[m]
    print(f"{s}: غلط المتعلم {np.abs(pred[m] - y[m]).mean():.3f} · غلط توقعنا {np.abs(ours - y[m]).mean():.3f} · ارتباط المتعلم {np.corrcoef(pred[m], y[m])[0,1]:.3f} · ارتباط توقعنا {np.corrcoef(ours, y[m])[0,1]:.3f}")
json.dump({k: round(float(v), 4) for k, v in zip(keys, pred)}, open(f'{ROOT}/.cache/exp/{out_name}', 'w'))
print('اتكتب', out_name)
