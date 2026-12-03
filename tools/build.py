# src/server.js + src/engine.js + tools/schema.json → gas/Code.gs (Apps Script 에 그대로 붙여넣기)
import json, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
srv = open(f'{root}/src/server.js').read() + '\n' + open(f'{root}/src/migrate.js').read()
eng = open(f'{root}/src/engine.js').read().replace("if (typeof module !== 'undefined') module.exports = ENGINE;\n", '')
schema = json.load(open(f'{root}/tools/schema.json'))
out = srv + '\n/* ============ 공용 엔진 (앱과 같은 코드) ============ */\n' + eng + \
  '\n/* ============ 표별 칸 · 기본값 (SQL 에서 생성) ============ */\nvar SCHEMA = ' + json.dumps(schema, ensure_ascii=False, separators=(',', ':')) + ';\n'
# 서버 버전: 내용이 바뀔 때만 날짜가 바뀜 (앱 화면 아래에 표시 → 붙여넣기 했는지 확인용)
import hashlib, datetime
h = hashlib.md5(out.encode()).hexdigest()[:6]
vf = f'{root}/tools/server_ver.json'
v = json.load(open(vf)) if os.path.exists(vf) else {}
if v.get('hash') != h:
  v = {'hash': h, 'at': (datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + datetime.timedelta(hours=9)).strftime('%m/%d %H:%M')}
  json.dump(v, open(vf, 'w'))
out = f"var SERVER_VER = '{v['at']}';\n" + out
os.makedirs(f'{root}/gas', exist_ok=True)
open(f'{root}/gas/Code.gs', 'w').write(out)
print('gas/Code.gs', len(out), 'bytes')
