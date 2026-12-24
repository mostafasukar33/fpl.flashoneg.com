"""تلخيص ملفات نتائج decision-check.ts. المقارنة لنفس الموسم والبداية ونظام الشيبس."""
import json
import sys
from collections import defaultdict
from statistics import mean

strategies = ('current', 'cautious', 'v2', 'hold')
groups = defaultdict(dict)
for path in sys.argv[1:]:
    with open(path, encoding='utf8') as stream:
        for line in stream:
            row = json.loads(line)
            key = (row['chips'], row['season'], row['seed'])
            name = row['variant']
            if name in groups[key]:
                raise ValueError(f'duplicate {key} {name}')
            groups[key][name] = row

for key, group in groups.items():
    if set(strategies) - group.keys():
        raise ValueError(f'missing strategy {key}')
    if key[0] == 'naive' and len({tuple(r['played']) for r in group.values()}) != 1:
        raise ValueError(f'chip mismatch {key}')

print('chips season variant starts points delta wins draws hits transfers losses captain')
for mode in sorted({key[0] for key in groups}):
    seasons = sorted({key[1] for key in groups if key[0] == mode})
    for season in seasons + ['all']:
        subset = [g for (m, s, _), g in groups.items() if m == mode and season in (s, 'all')]
        for name in (*strategies, 'minutes', 'decision', 'captain'):
            pairs = [(g[name], g['current']) for g in subset if name in g]
            if not pairs:
                continue
            delta = [r['total'] - c['total'] for r, c in pairs]
            print(mode, season, name, len(pairs), round(mean(r['total'] for r, _ in pairs), 2),
                  round(mean(delta), 2), sum(d > 0 for d in delta), delta.count(0),
                  *(sum(r[k] for r, _ in pairs) for k in ('hits', 'moves', 'losses', 'capt')))
