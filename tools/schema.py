# SQL(01~36) → 표별 칸 · 기본값 · 형식 (GAS 서버 · 앱 shim 공용)
import re, json, glob, sys
cols = {}
def add(t, line):
    line = line.strip().rstrip(',')
    m = re.match(r'"?([a-z_][a-z0-9_]*)"?\s+([a-z0-9_\[\]]+(?:\s*\([^)]*\))?(?:\s+with time zone)?)(.*)$', line, re.I)
    if not m: return
    name, typ, rest = m.group(1), m.group(2).lower(), m.group(3)
    if name in ('primary','unique','constraint','check','foreign','exclude'): return
    d = None
    dm = re.search(r"\bdefault\s+(.+?)(?:\s+(?:not null|null|check|references|unique|primary|generated)\b|$)", rest, re.I)
    if dm: d = dm.group(1).strip()
    kind = 'json' if ('[]' in typ or typ in ('jsonb','json')) else 'num' if re.match(r'(int|integer|smallint|bigint|numeric|real|double|float)', typ) else 'bool' if typ.startswith('bool') else 'str'
    cols.setdefault(t, {})[name] = {'kind': kind, 'def': d}
for f in sorted(glob.glob(sys.argv[1] + '/*.sql')):
    s = open(f).read()
    s = re.sub(r'--[^\n]*', '', s)
    for m in re.finditer(r'create table if not exists public\.([a-z_]+)\s*\((.*?)\);', s, re.S | re.I):
        t, body = m.group(1), m.group(2)
        depth, cur, parts = 0, '', []
        for ch in body:
            if ch == '(': depth += 1
            if ch == ')': depth -= 1
            if ch == ',' and depth == 0: parts.append(cur); cur = ''
            else: cur += ch
        parts.append(cur)
        for p in parts: add(t, p)
    for m in re.finditer(r'alter table (?:if exists )?public\.([a-z_]+)\s+(.*?);', s, re.S | re.I):
        t = m.group(1)
        for a in re.finditer(r'add column if not exists\s+([^,;]+(?:\([^)]*\)[^,;]*)?)', m.group(2), re.I):
            add(t, a.group(1))
        for a in re.finditer(r'drop column if exists\s+([a-z_]+)', m.group(2), re.I):
            cols.get(t, {}).pop(a.group(1), None)
def conv(d, kind):
    if d is None: return None
    dl = d.lower()
    if 'gen_random_uuid' in dl: return {'$': 'uuid'}
    if 'now()' in dl and '::date' in dl: return {'$': 'today'}
    if dl.startswith('current_date'): return {'$': 'today'}
    if 'now()' in dl: return {'$': 'now'}
    if dl in ('true', 'false'): return dl == 'true'
    if re.match(r"^'\{\}'", d) or dl.startswith("'{}'") or dl.startswith('array[]'): return []
    if dl.startswith("'[]'") : return []
    if dl.startswith("'{") and kind == 'json': return {'$': 'raw', 'v': d}
    if re.match(r'^-?\d+(\.\d+)?$', d): return float(d) if '.' in d else int(d)
    m = re.match(r"^'(.*)'(::\w+)?$", d, re.S)
    if m:
        v = m.group(1)
        if kind == 'json':
            try: return json.loads(v)
            except Exception: return v
        return v
    return {'$': 'raw', 'v': d}
out = {t: {c: {'k': v['kind'], 'd': conv(v['def'], v['kind'])} for c, v in cs.items()} for t, cs in cols.items()}
json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
print(len(out), 'tables')
for t, cs in out.items():
    raws = [c for c, v in cs.items() if isinstance(v['d'], dict) and v['d'].get('$') == 'raw']
    if raws: print(t, raws, [cs[c]['d'] for c in raws])
