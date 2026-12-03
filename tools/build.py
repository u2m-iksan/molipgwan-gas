# src/server.js + src/engine.js + tools/schema.json → gas/Code.gs (Apps Script 에 그대로 붙여넣기)
import json, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
srv = open(f'{root}/src/server.js').read() + '\n' + open(f'{root}/src/migrate.js').read()
eng = open(f'{root}/src/engine.js').read().replace("if (typeof module !== 'undefined') module.exports = ENGINE;\n", '')
schema = json.load(open(f'{root}/tools/schema.json'))
out = srv + '\n/* ============ 공용 엔진 (앱과 같은 코드) ============ */\n' + eng + \
  '\n/* ============ 표별 칸 · 기본값 (SQL 에서 생성) ============ */\nvar SCHEMA = ' + json.dumps(schema, ensure_ascii=False, separators=(',', ':')) + ';\n'
os.makedirs(f'{root}/gas', exist_ok=True)
open(f'{root}/gas/Code.gs', 'w').write(out)
print('gas/Code.gs', len(out), 'bytes')
