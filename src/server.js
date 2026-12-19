/*************************************************************
 * 몰입관 2.0 — Apps Script 서버
 *  · 화면 코드는 GitHub(u2m-iksan/molipgwan-gas)에서 jsDelivr 로 불러옴
 *  · 이 스크립트는 데이터만: 로그인 · 처음 받기 · 쓰기 · 바뀐 표 확인
 *  · 표 하나 = 시트 탭 하나 (첫 줄 = 칸 이름)
 *
 * 처음 한 번: 편집기에서 setup 실행 → 권한 허용
 * 배포: 배포 관리 → 연필(수정) → 버전 '새 버전' (새 배포 누르면 링크가 바뀜)
 *************************************************************/
var GH = 'u2m-iksan/molipgwan-gas';
// 넘기는 날 기존 스크립트에 붙여넣을 때: 새 시트 ID 를 여기에
var DATA_SHEET_ID = '';
var TZ = 'Asia/Seoul';

// 앱이 쓰는 표
var TABLES = ['students', 'families', 'family_private', 'student_private', 'teachers', 'app_settings', 'school_events',
  'schedules', 'schedule_overrides', 'schedule_requests', 'plans', 'plan_items', 'plan_progress', 'coachings', 'reports',
  'study_sessions', 'attendance', 'exams', 'exam_scores', 'student_subjects', 'extra_study', 'waitlist', 'consult_presence',
  'messages', 'devices', 'coins', 'prizes', 'lucky_log', 'honorees', 'requests', 'prefs', 'student_notes', 'lectures'];
// 쌓이는 표: 최근 것만 폰에 (칸, 일수)
var WINDOW = { study_sessions: ['study_date', 120], attendance: ['on_date', 120], plan_progress: ['on_date', 120],
  messages: ['created_at', 30], schedule_requests: ['created_at', 60], requests: ['created_at', 90] };
// 가족(학생 · 학부모)이 같이 보는 공용 표
var SHARED = { app_settings: 1, school_events: 1, teachers: 1, prizes: 1, honorees: 1 };
// 가족이 쓸 수 있는 표 (자기 학생 것만)
var FAMILY_WRITE = { study_sessions: 1, attendance: 1, schedules: 1, schedule_overrides: 1, schedule_requests: 1, plan_progress: 1,
  plan_items: 1, plans: 1, extra_study: 1, reports: 1, devices: 1, messages: 1, student_subjects: 1, coins: 1, requests: 1, prefs: 1, lectures: 1 };

/* ============ 진입 ============ */
function doGet(e) {
  var gv = ghVer_(), sha = gv.sha;
  var r = { s: 'student', p: 'parent', t: 'teacher' }[(e && e.parameter && e.parameter.r) || ''] || null;
  var url = ScriptApp.getService().getUrl();
  var base = 'https://cdn.jsdelivr.net/gh/' + GH + '@' + sha + '/app/';
  var html = '<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8">' +
    '<link rel="preconnect" href="https://cdn.jsdelivr.net">' +
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">' +
    '<link rel="stylesheet" href="' + base + 'css/app.css">' +
    '<link rel="stylesheet" href="' + base + 'css/polish.css">' +
    '<script>window.MOLIP_VER=' + JSON.stringify({ app: gv.at, server: SERVER_VER }) + ';window.MOLIP_ROLE=' + JSON.stringify(r) + ';window.MOLIP_ROOT=' + JSON.stringify(base) + ';window.MOLIP_GAS=true;' +
    'window.MOLIP_BASE=' + JSON.stringify(url) + ';window.MOLIP_URL=' + JSON.stringify(url + (r ? '?r=' + e.parameter.r : '')) + ';</script>' +
    // 화면이 안 뜨면(파일을 못 받음 · 오류) 15초 뒤 '다시 불러오기'
    '<script>window.molipFail=function(){var a=document.getElementById("app");if(!a||window.__failShown)return;' +
    'if(!a.querySelector(".splash")&&a.innerText.replace(/\\s/g,"").length>2)return;' +   // 이미 화면이 있으면 그대로
    'window.__failShown=1;' +
    'a.innerHTML=\'<div style="min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-family:Pretendard,sans-serif;color:#4E5968"><b style="font-size:17px">화면을 불러오지 못했어요</b><button id="rl" style="height:48px;padding:0 28px;border:0;border-radius:14px;background:#3182F6;color:#fff;font-size:16px;font-weight:700">다시 불러오기</button></div>\';' +
    'document.getElementById("rl").onclick=function(){window.open(window.MOLIP_URL,"_top");};};' +
    'setTimeout(function(){if(!window.__booted)window.molipFail();},15000);</script>' +
    '<script type="module" src="' + base + 'js/app.js" onerror="window.molipFail()"></script>' +
    '</head><body><div id="app"><div class="splash">불러오는 중…</div></div></body></html>';
  return HtmlService.createHtmlOutput(html)
    .setTitle('U2M 학습관리')
    .setFaviconUrl(base + 'icons/u-fav.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
// GitHub 최신 커밋 (1분 반 캐시) → 그 커밋의 파일을 jsDelivr 에서 (같은 주소면 브라우저가 저장해 둔 것 사용)
//  { sha, at: 'MM/DD HH:mm' } — 앱 화면 아래에 '화면 버전'으로 표시
function ghVer_() {
  var c = CacheService.getScriptCache(), hit = c.get('ghv');
  if (hit) return JSON.parse(hit);
  var v = null;
  try {
    var r = UrlFetchApp.fetch('https://api.github.com/repos/' + GH + '/commits/main', { headers: { Accept: 'application/vnd.github+json' }, muteHttpExceptions: true });
    if (r.getResponseCode() === 200) {
      var j = JSON.parse(r.getContentText());
      v = { sha: j.sha, at: Utilities.formatDate(new Date(j.commit.committer.date), TZ, 'MM/dd HH:mm') };
    }
  } catch (e) { /* GitHub 연결 실패 */ }
  if (!v) {
    // API 가 막혔을 때(구글 서버 IP 공유로 시간당 60회 제한에 자주 걸림): 커밋 피드(atom)에서 최신 커밋
    try {
      var a = UrlFetchApp.fetch('https://github.com/' + GH + '/commits/main.atom', { muteHttpExceptions: true });
      if (a.getResponseCode() === 200) {
        var x = a.getContentText(), m = /Commit\/([0-9a-f]{40})/.exec(x), u = /<entry>[\s\S]*?<updated>([^<]+)<\/updated>/.exec(x);
        if (m) v = { sha: m[1], at: u ? Utilities.formatDate(new Date(u[1]), TZ, 'MM/dd HH:mm') : '' };
      }
    } catch (e) { /* 피드도 실패 */ }
  }
  var P = PropertiesService.getScriptProperties();
  if (!v) { try { v = JSON.parse(P.getProperty('last_ver')); } catch (e) { v = null; } v = v || { sha: P.getProperty('last_sha') || 'main', at: '' }; }
  else P.setProperty('last_ver', JSON.stringify(v));
  c.put('ghv', JSON.stringify(v), 90);
  return v;
}
function ghSha_() { return ghVer_().sha; }
// 코드를 올린 직후 바로 반영하고 싶을 때 편집기에서 실행
function refreshCode() { CacheService.getScriptCache().remove('ghv'); return ghVer_(); }

/* ============ 앱이 부르는 단 하나의 입구 ============ */
function api(fn, token, args) {
  try {
    args = args || [];
    if (fn === 'login') return login_(args[0], args[1]);
    // 로그인 전에 쓰는 것: 번호 확인 · 학부모 찾기
    if (fn === 'rpc' && (args[0] === 'family_code_exists' || args[0] === 'parent_lookup')) return rpc_({ role: 'anon' }, args[0], args[1] || {});
    var me = verify_(token);
    if (!me) return { __error: '다시 로그인해 주세요', code: 'auth' };
    if (fn === 'snapshot') return snapshot_(me, TABLES);
    if (fn === 'versions') return versions_();
    if (fn === 'pull') return snapshot_(me, args[0] || []);
    if (fn === 'write') return write_(me, args[0] || []);
    if (fn === 'rpc') return rpc_(me, args[0], args[1] || {});
    return { __error: '알 수 없는 요청: ' + fn };
  } catch (e) {
    return { __error: String(e && e.message || e) };
  }
}

/* ============ 로그인 (서명한 표 — 서버에 따로 저장 안 함) ============ */
function secret_() {
  var p = PropertiesService.getScriptProperties(), s = p.getProperty('secret');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('secret', s); }
  return s;
}
function b64_(s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ''); }
function sign_(payload) {
  // 한글 아이디 등 영문이 아닌 글자는 \\uXXXX 로 바꿔서 담음 (그대로 담으면 풀 때 글자가 깨져 계정을 못 찾음)
  var body = b64_(JSON.stringify(payload).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4); }));
  var sig = b64_(Utilities.computeHmacSha256Signature(body, secret_()));
  return body + '.' + sig;
}
function verify_(token) {
  if (!token) return null;
  var p = String(token).split('.');
  if (p.length !== 2 || b64_(Utilities.computeHmacSha256Signature(p[0], secret_())) !== p[1]) return null;
  var me;
  try {
    var b = p[0]; while (b.length % 4) b += '=';   // 잘라 둔 = 를 다시 붙여서 풂 (길이에 따라 못 푸는 경우 방지)
    me = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString());
  } catch (e) { return null; }
  // 비밀번호를 바꾸거나 계정이 지워지면 예전 표는 무효
  //  (시트를 읽다가 생긴 일시 오류는 여기서 던져서 '잠시 뒤 다시'로 처리 — 로그인이 풀린 것으로 보지 않음)
  if (me.role === 'teacher') {
    var a = authRow_(me.email);
    if (!a || String(a.gen || 0) !== String(me.gen || 0)) return null;
  }
  return me;
}
function hash_(pw) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret_() + ':' + pw)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
// 선생님 비밀번호는 '_계정' 탭에 (앱으로는 절대 안 보냄)
function authSheet_() {
  var ss = book_(), sh = ss.getSheetByName('_계정');
  if (!sh) { sh = ss.insertSheet('_계정'); sh.appendRow(['email', 'pw', 'gen']); sh.hideSheet(); }
  return sh;
}
// 계정 줄은 요청마다 읽으므로 잠깐(2분) 기억해 둠 → 시트 읽기 줄이고, 읽기 오류에도 덜 흔들림
function authRows_() {
  var c = CacheService.getScriptCache(), hit = c.get('acct');
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* 다시 읽음 */ } }
  var v = authSheet_().getDataRange().getValues();
  try { c.put('acct', JSON.stringify(v), 120); } catch (e) { /* 기억 못 해도 됨 */ }
  return v;
}
function authDirty_() { try { CacheService.getScriptCache().remove('acct'); } catch (e) { /* */ } }
function authRow_(email) {
  var v = authRows_();
  for (var i = 1; i < v.length; i++) if (v[i][0] === email) return { row: i + 1, email: v[i][0], pw: v[i][1], gen: v[i][2] };
  return null;
}
function reissue_(email) { var a = authRow_(email); return a ? sign_({ role: 'teacher', email: email, gen: a.gen, at: Date.now() }) : null; }
function setPassword_(email, pw) {
  authDirty_();
  var sh = authSheet_(), a = authRow_(email);
  if (a) sh.getRange(a.row, 2, 1, 2).setValues([[hash_(pw), (Number(a.gen) || 0) + 1]]);
  else sh.appendRow([email, hash_(pw), 1]);
  SpreadsheetApp.flush(); authDirty_();
}
function login_(email, pw) {
  email = String(email || '').trim().toLowerCase();
  var me = null, m;
  if (/^t-/.test(email)) {
    var a = authRow_(email);
    // 처음 설치: 선생님 계정이 하나도 없으면 처음 로그인한 사람이 첫 선생님
    if (!a) { authDirty_(); a = authRow_(email); }
    if (!a && authSheet_().getLastRow() < 2) {
      // 로그인 버튼이 두 번 눌려도 계정이 한 번만 만들어지게 (두 번 만들면 먼저 받은 로그인이 풀림)
      var fl = LockService.getScriptLock(); fl.waitLock(25000);
      try { a = authRow_(email); if (!a && authSheet_().getLastRow() < 2) setPassword_(email, pw); } finally { fl.releaseLock(); }
      a = authRow_(email);
      var id = email.replace(/^t-/, '').replace(/@.*/, '');
      if (!readTable_('teachers').some(function (t) { return t.email === email; })) write_({ role: 'teacher' }, [{ table: 'teachers', mode: 'insert', rows: [{ email: email, name: id, created_at: new Date().toISOString() }] }]);
    }
    if (!a || a.pw !== hash_(pw)) return { __error: '아이디 또는 비밀번호가 맞지 않습니다', code: 'login' };
    if (!readTable_('teachers').some(function (t) { return t.email === email; })) return { __error: '선생님 명단에 없는 계정입니다', code: 'login' };
    me = { role: 'teacher', email: email, gen: a.gen };
  } else if ((m = /^f(\d{4}(\d{4})?)@/.exec(email))) {
    if (pw !== 'molip-' + m[1] + '-u2m') return { __error: '번호가 맞지 않습니다', code: 'login' };
    var fids = readTable_('family_private').filter(function (f) { return f.login_code === m[1]; }).map(function (f) { return f.family_id; });
    if (!fids.length) return { __error: '등록되지 않은 번호입니다', code: 'login' };
    me = { role: 'family', email: email, fids: fids };
  } else if ((m = /^p(\d{4})-([0-9a-f]{8})@/.exec(email))) {
    var f = readTable_('family_private').filter(function (x) { return x.login_code === m[1] && String(x.family_id).slice(0, 8) === m[2]; })[0];
    if (!f) return { __error: '번호가 맞지 않습니다', code: 'login' };
    me = { role: 'parent', email: email, fids: [f.family_id] };
  } else return { __error: '알 수 없는 계정입니다', code: 'login' };
  me.at = Date.now();
  return { token: sign_(me), me: { role: me.role, email: email }, snap: snapshot_(me, TABLES) };
}

/* ============ 시트 = 표 ============ */
function book_() { return DATA_SHEET_ID ? SpreadsheetApp.openById(DATA_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet(); }
var _book = null, _sheets = {}, _tables = {};
function sheet_(t) {
  if (_sheets[t]) return _sheets[t];
  _book = _book || book_();
  var sh = _book.getSheetByName(t);
  if (!sh) {
    sh = _book.insertSheet(t);
    var cols = Object.keys(SCHEMA[t] || { id: 1 });
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    textFormat_(sh, t, cols, 1);
  }
  return (_sheets[t] = sh);
}
function kind_(t, c) { var s = SCHEMA[t] && SCHEMA[t][c]; return s ? s.k : null; }
// 글자 칸은 '텍스트' 서식 (날짜 · 시각이 시트에서 멋대로 바뀌지 않게)
function textFormat_(sh, t, cols, from) {
  cols.forEach(function (c, i) {
    var k = kind_(t, c);
    if (k !== 'num' && k !== 'bool') sh.getRange(1, from + i, sh.getMaxRows(), 1).setNumberFormat('@');
  });
}
function enc_(t, c, v) {
  if (v === null || v === undefined) return '';
  var k = kind_(t, c);
  if (k === 'json' || (k === null && typeof v === 'object')) return JSON.stringify(v);
  if (k === 'str' && typeof v !== 'string') return String(v);
  return v;
}
function dec_(t, c, v) {
  if (v === '' || v === null || v === undefined) return null;
  var k = kind_(t, c);
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  if (k === 'json') { try { return JSON.parse(v); } catch (e) { return v; } }
  if (k === 'num') { var n = Number(v); return isNaN(n) ? v : n; }
  if (k === 'bool') return v === true || v === 'TRUE' || v === 'true';
  if (k === 'str') return String(v);
  if (typeof v === 'string' && /^[\[{]/.test(v)) { try { return JSON.parse(v); } catch (e) { /* 글자 그대로 */ } }
  return v;
}
// 표 읽기: ① 이번 실행에서 읽은 것 ② 서버 캐시(버전이 같을 때) ③ 시트 (여러 표는 한 번에)
function rowsFromValues_(t, v) {
  if (!v || !v.length) return { head: [], rows: [] };
  var head = v[0].map(String);
  var rows = v.slice(1).filter(function (r) { return r.join('') !== ''; }).map(function (r) {
    var o = {}; head.forEach(function (h, i) { if (h) o[h] = dec_(t, h, r[i] === undefined ? '' : r[i]); }); return o;
  });
  return { head: head, rows: rows };
}
function cacheGet_(key) {
  var c = CacheService.getScriptCache(), n = c.get(key + ':n');
  if (!n) return null;
  var keys = []; for (var i = 0; i < Number(n); i++) keys.push(key + ':' + i);
  var got = c.getAll(keys), s = '';
  for (var j = 0; j < keys.length; j++) { if (got[keys[j]] == null) return null; s += got[keys[j]]; }
  try { return JSON.parse(s); } catch (e) { return null; }
}
function cachePut_(key, obj) {
  var s = JSON.stringify(obj), size = 90000, parts = {}, n = Math.ceil(s.length / size) || 1;
  if (n > 40) return;   // 너무 크면 캐시 안 함
  for (var i = 0; i < n; i++) parts[key + ':' + i] = s.slice(i * size, (i + 1) * size);
  parts[key + ':n'] = String(n);
  try { CacheService.getScriptCache().putAll(parts, 21600); } catch (e) { /* 캐시 실패는 무시 */ }
}
function loadMany_(tables) {
  var ver = versions_(), need = [];
  tables.forEach(function (t) {
    if (_tables[t]) return;
    var hit = cacheGet_('T:' + t + ':' + (ver[t] || 0));
    if (hit) _tables[t] = { head: hit.head, rows: hit.rows, sh: null };
    else need.push(t);
  });
  if (!need.length) return;
  _book = _book || book_();
  need.forEach(function (t) { sheet_(t); });   // 없는 탭은 만들기
  var vals = null;
  try {
    var url = 'https://sheets.googleapis.com/v4/spreadsheets/' + _book.getId() + '/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&' +
      need.map(function (t) { return 'ranges=' + encodeURIComponent("'" + t + "'"); }).join('&');
    var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var j = JSON.parse(r.getContentText());
    if (!j.error) vals = (j.valueRanges || []).map(function (x) { return x.values || []; });
  } catch (e) { /* 한 번에 읽기 실패 → 하나씩 */ }
  need.forEach(function (t, i) {
    var v = vals ? vals[i] : sheet_(t).getDataRange().getValues();
    var T = rowsFromValues_(t, v);
    _tables[t] = { head: T.head, rows: T.rows, sh: null };
    cachePut_('T:' + t + ':' + (ver[t] || 0), { head: T.head, rows: T.rows });
  });
}
function load_(t) {
  if (!_tables[t]) loadMany_([t]);
  if (!_tables[t].sh) _tables[t].sh = sheet_(t);
  return _tables[t];
}
function readTable_(t) { return load_(t).rows; }
function writeAll_(t) {
  var T = load_(t);
  // 새 칸이 생기면 뒤에 붙임
  var cols = T.head.slice();
  T.rows.forEach(function (r) { for (var k in r) if (cols.indexOf(k) < 0) cols.push(k); });
  if (cols.length > T.head.length) {
    var add = cols.slice(T.head.length);
    T.sh.getRange(1, T.head.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
    textFormat_(T.sh, t, add, T.head.length + 1);
    T.head = cols;
  }
  var data = T.rows.map(function (r) { return cols.map(function (c) { return enc_(t, c, r[c]); }); });
  var last = T.sh.getLastRow();
  if (data.length) T.sh.getRange(2, 1, data.length, cols.length).setValues(data);
  if (last > data.length + 1) T.sh.getRange(data.length + 2, 1, last - data.length - 1, Math.max(cols.length, T.sh.getLastColumn())).clearContent();
}

/* ============ 처음 받기 · 바뀐 표 ============ */
function versions_() {
  var c = CacheService.getScriptCache(), v = c.get('ver');
  if (v) return JSON.parse(v);
  v = PropertiesService.getScriptProperties().getProperty('ver') || '{}';
  c.put('ver', v, 21600);
  return JSON.parse(v);
}
function bump_(tables) {
  var ver = versions_(), n = Date.now();
  tables.forEach(function (t) { ver[t] = n; });
  var s = JSON.stringify(ver);
  PropertiesService.getScriptProperties().setProperty('ver', s);
  CacheService.getScriptCache().put('ver', s, 21600);
  return ver;
}
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function since_(t) {
  var w = WINDOW[t]; if (!w) return null;
  return Utilities.formatDate(new Date(Date.now() - w[1] * 864e5), TZ, 'yyyy-MM-dd');
}
function scope_(me) {
  if (me.role === 'teacher') return null;
  var fids = me.fids || [];
  var sids = readTable_('students').filter(function (s) { return fids.indexOf(s.family_id) >= 0; }).map(function (s) { return s.id; });
  return { fids: fids, sids: sids };
}
function visible_(me, t, rows, sc) {
  if (!sc) return rows;
  if (SHARED[t]) return rows;
  if (t === 'student_notes') return [];   // 학생 메모 · 연락 기록은 선생님만
  if (t === 'families') return rows.filter(function (r) { return sc.fids.indexOf(r.id) >= 0; });
  if (t === 'family_private') return rows.filter(function (r) { return sc.fids.indexOf(r.family_id) >= 0; });
  if (t === 'students') return rows.filter(function (r) { return sc.fids.indexOf(r.family_id) >= 0; });
  if (t === 'exam_scores') {
    var ex = readTable_('exams').filter(function (e) { return sc.sids.indexOf(e.student_id) >= 0; }).map(function (e) { return e.id; });
    return rows.filter(function (r) { return ex.indexOf(r.exam_id) >= 0; });
  }
  if (rows.length && !('student_id' in rows[0]) && !(SCHEMA[t] && SCHEMA[t].student_id)) return [];
  return rows.filter(function (r) { return sc.sids.indexOf(r.student_id) >= 0; });
}
function snapshot_(me, tables) {
  loadMany_(tables.filter(function (t) { return TABLES.indexOf(t) >= 0; }).concat(me.role === 'teacher' ? [] : ['students', 'exams']));
  var sc = scope_(me), out = {}, win = {};
  tables.forEach(function (t) {
    if (TABLES.indexOf(t) < 0) return;
    var rows = readTable_(t), s = since_(t);
    if (s) { var col = WINDOW[t][0]; rows = rows.filter(function (r) { return r[col] == null || String(r[col]) >= s; }); win[t] = s; }
    out[t] = visible_(me, t, rows, sc);
  });
  return { tables: out, ver: versions_(), win: win };
}

/* ============ 쓰기 ============ */
function own_(me, sc, t, row) {
  if (!sc) return true;
  if (!FAMILY_WRITE[t]) return false;
  if (row.student_id != null) return sc.sids.indexOf(row.student_id) >= 0;
  return false;
}
function applyOp_(me, op) {
  var t = op.table;
  if (TABLES.indexOf(t) < 0) throw new Error('없는 표: ' + t);
  var sc = scope_(me), T = load_(t), pk = ENGINE.pk(t);
  // 인강: 학생 · 학부모는 들은 강의 체크(lessons)만 바꿀 수 있음
  if (sc && t === 'lectures' && (op.mode !== 'update' || Object.keys(op.vals || {}).some(function (k) { return k !== 'lessons' && k !== 'updated_at'; }))) throw new Error('권한이 없습니다 (lectures)');
  if (op.mode === 'insert') {
    op.rows.forEach(function (r) {
      if (!own_(me, sc, t, r)) throw new Error('권한이 없습니다 (' + t + ')');
      if (!T.rows.some(function (x) { return pk.every(function (k) { return ENGINE.same(x[k], r[k]); }); })) T.rows.push(r);
    });
  } else if (op.mode === 'upsert') {
    var keys = op.keys || pk;
    op.rows.forEach(function (r) {
      if (!own_(me, sc, t, r)) throw new Error('권한이 없습니다 (' + t + ')');
      var ex = T.rows.filter(function (x) { return keys.every(function (k) { return ENGINE.same(x[k], r[k]); }); })[0];
      if (ex) { for (var k in r) ex[k] = r[k]; } else T.rows.push(r);
    });
  } else if (op.mode === 'update') {
    T.rows.forEach(function (r) {
      if (!ENGINE.matches(r, op.filters || [])) return;
      if (!own_(me, sc, t, r)) throw new Error('권한이 없습니다 (' + t + ')');
      for (var k in op.vals) r[k] = op.vals[k];
    });
  } else if (op.mode === 'delete') {
    var gone = T.rows.filter(function (r) { return ENGINE.matches(r, op.filters || []); });
    gone.forEach(function (r) { if (!own_(me, sc, t, r)) throw new Error('권한이 없습니다 (' + t + ')'); });
    T.rows = T.rows.filter(function (r) { return gone.indexOf(r) < 0; });
    return [t].concat(cascade_(t, gone));
  }
  return [t];
}
function cascade_(t, gone) {
  var touched = [];
  (ENGINE.CASCADE[t] || []).forEach(function (c) {
    var ct = c[0], col = c[1], ids = gone.map(function (r) { return r.id; });
    if (TABLES.indexOf(ct) < 0) return;
    var T = load_(ct), del = T.rows.filter(function (r) { return ids.indexOf(r[col]) >= 0; });
    if (!del.length) return;
    T.rows = T.rows.filter(function (r) { return del.indexOf(r) < 0; });
    touched.push(ct);
    touched = touched.concat(cascade_(ct, del));
  });
  return touched;
}
function write_(me, ops) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    _tables = {};   // 잠근 뒤 최신으로 다시 읽음
    var touched = {};
    ops.forEach(function (op) { applyOp_(me, op).forEach(function (t) { touched[t] = 1; }); });
    var list = Object.keys(touched);
    list.forEach(writeAll_);
    SpreadsheetApp.flush();
    var ver = bump_(list);
    list.forEach(function (t) { cachePut_('T:' + t + ':' + ver[t], { head: _tables[t].head, rows: _tables[t].rows }); });
    return { ver: ver };
  } finally { lock.releaseLock(); }
}

/* ============ 서버 기능 ============ */
function code_(ms) {
  var t = Utilities.formatDate(new Date(ms), TZ, 'yyyy-MM-dd HH');
  if (Number(t.slice(11)) < 7) return null;
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, secret_() + t);
  var n = ((d[0] & 255) << 24 | (d[1] & 255) << 16 | (d[2] & 255) << 8 | (d[3] & 255)) & 2147483647;
  return ('000' + (n % 10000)).slice(-4);
}
function mask_(name) { name = String(name || ''); return name.length <= 2 ? name.slice(0, 1) + '*' : name.slice(0, 1) + new Array(name.length - 1).join('*') + name.slice(-1); }
function rpc_(me, name, a) {
  var teacher = me.role === 'teacher';
  if (name === 'family_code_exists') return { data: /^\d{4}$/.test(a.code) && readTable_('family_private').some(function (f) { return f.login_code === a.code; }) };
  if (name === 'parent_lookup') {
    var st = readTable_('students');
    return { data: readTable_('family_private').filter(function (f) { return f.login_code === a.code; }).map(function (f) {
      var kids = st.filter(function (s) { return s.family_id === f.family_id && s.status !== '퇴원'; }).map(function (s) { return mask_(s.name); }).sort();
      return { family_id: f.family_id, kids: kids.join(' · '), has_pin: false };
    }).filter(function (x) { return x.kids; }) };
  }
  if (name === 'current_checkin_code') { if (!teacher) throw new Error('not allowed'); return { data: code_(Date.now()) }; }
  if (name === 'check_in') {
    var sc = scope_(me);
    if (sc && sc.sids.indexOf(a.sid) < 0) return { data: false };
    if (!a.code || (a.code !== code_(Date.now()) && a.code !== code_(Date.now() - 300000))) return { data: false };
    write_(me.role === 'teacher' ? me : { role: 'teacher' }, [{ table: 'attendance', mode: 'insert', rows: [{ id: Utilities.getUuid(), student_id: a.sid, on_date: today_(), kind: a.kind === '복귀' ? '복귀' : '등원', at: new Date().toISOString(), auto: false, created_at: new Date().toISOString() }] }]);
    return Object.assign({ data: true }, snapshot_(me, ['attendance']));
  }
  if (name === 'moli_rank') return { data: moliRank_(a.month || today_().slice(0, 7)) };
  if (!teacher && name !== 'housekeeping') throw new Error('선생님만 할 수 있습니다');
  if (name === 'spin') return spin_(me, a);
  if (name === 'king_settle') return kingSettle_(me, a);
  if (name === 'honor_recalc') {
    var lk2 = LockService.getScriptLock(); lk2.waitLock(25000);
    try { _tables = {}; saveHonorees_(a.month); SpreadsheetApp.flush(); bump_(['honorees']); } finally { lk2.releaseLock(); }
    return Object.assign({ data: null }, snapshot_(me, ['honorees']));
  }
  if (name === 'admin_create_teacher') { if (authRow_(a.email)) throw new Error('이미 있는 아이디입니다.'); setPassword_(a.email, a.password); return { data: null }; }
  if (name === 'admin_delete_teacher') {
    authDirty_(); var ar = authRow_(a.target); if (ar) authSheet_().deleteRow(ar.row); authDirty_();
    write_(me, [{ table: 'teachers', mode: 'delete', filters: [['eq', 'email', a.target]] }]);
    return Object.assign({ data: null }, snapshot_(me, ['teachers']));
  }
  if (name === 'admin_update_teacher') {
    var ops = [];
    if (a.new_password) setPassword_(a.old_email, a.new_password);
    if (a.new_email && a.new_email !== a.old_email) {
      if (authRow_(a.new_email)) throw new Error('이미 있는 아이디입니다.');
      authDirty_(); var r0 = authRow_(a.old_email); if (r0) authSheet_().getRange(r0.row, 1).setValue(a.new_email); SpreadsheetApp.flush(); authDirty_();
      ops.push({ table: 'teachers', mode: 'update', filters: [['eq', 'email', a.old_email]], vals: { email: a.new_email } });
    }
    if (a.new_name) ops.push({ table: 'teachers', mode: 'update', filters: [['eq', 'email', a.new_email || a.old_email]], vals: { name: a.new_name } });
    if (ops.length) write_(me, ops);
    var out = Object.assign({ data: null }, snapshot_(me, ['teachers']));
    // 내 계정을 바꿨으면 로그인이 풀리지 않게 새 표를 같이 보냄
    if (a.old_email === me.email) { out.email = a.new_email || me.email; out.token = reissue_(out.email); }
    return out;
  }
  if (name === 'change_password') { setPassword_(me.email, a.password); return { data: null, email: me.email, token: reissue_(me.email) }; }
  if (name === 'promote_grades') {
    var NEXT = { 중1: '중2', 중2: '중3', 중3: '고1', 고1: '고2', 고2: '고3' }, moved = 0, grad = 0;
    var lock = LockService.getScriptLock(); lock.waitLock(25000);
    try {
      _tables = {};
      var S = load_('students');
      S.rows.forEach(function (s) {
        if (a.graduate && s.grade === '고3' && s.status !== '퇴원') { s.status = '퇴원'; grad++; return; }
        if (s.status !== '퇴원' && NEXT[s.grade]) { s.grade = NEXT[s.grade]; moved++; }
      });
      writeAll_('students');
      applyOp_(me, { table: 'app_settings', mode: 'upsert', keys: ['key'], rows: [{ key: 'promoted', value: { year: Number(today_().slice(0, 4)), at: new Date().toISOString(), moved: moved, graduated: grad }, updated_at: new Date().toISOString() }] });
      writeAll_('app_settings');
      SpreadsheetApp.flush();
      bump_(['students', 'app_settings']);
    } finally { lock.releaseLock(); }
    return Object.assign({ data: { moved: moved, graduated: grad } }, snapshot_(me, ['students', 'app_settings']));
  }
  if (name === 'housekeeping') {
    var lk = LockService.getScriptLock(); lk.waitLock(25000);
    var tt;
    try { _tables = {}; tt = autoCheckout_(); if (tt.length) { SpreadsheetApp.flush(); bump_(tt); } } finally { lk.releaseLock(); }
    return Object.assign({ data: null }, tt.length ? snapshot_(me, tt) : {});
  }
  throw new Error('지원하지 않는 기능: ' + name);
}

/* ============ 운영 시간 (설정 'hours') ============ */
var DEFAULT_CLOSE = { 학기: { 6: '20:00', 7: '18:00' }, 방학: { 6: '18:00', 7: '18:00' } };
// 그날 마감 시각 'HH:MM' (휴원일이면 null)
function closeOf_(d) {
  var row = readTable_('app_settings').filter(function (r) { return r.key === 'hours'; })[0], h = (row && row.value) || {};
  if ((h.off || []).some(function (o) { return o.date === d; })) return null;
  // 윈터/썸머스쿨 기간(schools)이 적혀 있으면 그 날짜가 기간 안인지로 정함 (없으면 예전처럼 mode)
  var dow = Number(Utilities.formatDate(new Date(d + 'T12:00:00+09:00'), TZ, 'u'));
  var mode = Object.prototype.toString.call(h.schools) === '[object Array]' ? (h.schools.some(function (p) { return p.start <= d && d <= p.end; }) ? '방학' : '학기') : (h.mode || '학기');
  var v = h[mode] && h[mode][dow];
  return (v && v[1]) || (DEFAULT_CLOSE[mode] && DEFAULT_CLOSE[mode][dow]) || '23:00';
}

/* ============ 콩 · 코인 · 룰렛 · 학습왕 ============ */
// 몰입 시간(분): 등원 ~ 하원 (외출 ~ 복귀 빼기). 하원이 없으면 지금(오늘) 또는 마감(토 20시 · 그 외 23시)
function moliOfDay_(rows, d) {
  var close = new Date(d + 'T' + (closeOf_(d) || '23:00') + ':00+09:00').getTime();
  var end = Math.min(close, Date.now()), tot = 0, inAt = null;
  rows.forEach(function (r) {
    var t = new Date(r.at).getTime();
    if (r.kind === '등원' || r.kind === '복귀') { if (inAt === null) inAt = t; }
    else if (r.kind === '외출' || r.kind === '하원') { if (inAt !== null) { tot += Math.max(0, t - inAt); inAt = null; } }
  });
  if (inAt !== null) tot += Math.max(0, end - inAt);
  return Math.max(0, Math.round(tot / 60000));
}
function moliRank_(month) {
  var key = 'moli:' + month, c = CacheService.getScriptCache(), hit = month < today_().slice(0, 7) ? c.get(key) : c.get(key + ':' + versions_().attendance);
  if (hit) return JSON.parse(hit);
  var by = {};
  readTable_('attendance').filter(function (r) { return String(r.on_date || '').slice(0, 7) === month; })
    .sort(function (a, b) { return a.at < b.at ? -1 : 1; })
    .forEach(function (r) { var k = r.student_id + '|' + r.on_date; (by[k] = by[k] || []).push(r); });
  var tot = {};
  for (var k in by) { var sid = k.split('|')[0]; tot[sid] = (tot[sid] || 0) + moliOfDay_(by[k], k.split('|')[1]); }
  var st = readTable_('students');
  var out = st.filter(function (s) { return s.status !== '퇴원' && tot[s.id] > 0; })
    .map(function (s) { return { student_id: s.id, name: s.name, grade: s.grade, minutes: tot[s.id] }; })
    .sort(function (a, b) { return b.minutes - a.minutes; });
  try { c.put(month < today_().slice(0, 7) ? key : key + ':' + versions_().attendance, JSON.stringify(out), 300); } catch (e) { /* 너무 크면 캐시 안 함 */ }
  return out;
}
// 월별 우수자: 그 달 몰입 시간 1~3위 (같은 달 기록은 바꿔 씀)
function saveHonorees_(month) {
  var top = moliRank_(month).slice(0, 3), H = load_('honorees');
  H.rows = H.rows.filter(function (r) { return r.month !== month; });
  top.forEach(function (x, i) { H.rows.push({ id: Utilities.getUuid(), month: month, rank: i + 1, student_id: x.student_id, name: x.name, minutes: x.minutes, created_at: new Date().toISOString() }); });
  writeAll_('honorees');
}
// 달이 바뀌면 지난달 우수자 저장 (매일 밤 확인)
function monthRoll_() {
  var cur = today_().slice(0, 7), S = load_('app_settings');
  var row = S.rows.filter(function (r) { return r.key === 'king_month'; })[0];
  var last = row && row.value && row.value.month;
  if (last === cur) return [];
  if (last) saveHonorees_(last);
  if (row) row.value = { month: cur }; else S.rows.push({ key: 'king_month', value: { month: cur }, updated_at: new Date().toISOString() });
  writeAll_('app_settings');
  return last ? ['honorees', 'app_settings'] : ['app_settings'];
}
// 룰렛: 코인 5개 · 잔여 있는 상품 중 가중치 추첨
var SPIN_COST = 5;
function coinOf_(sid) { return readTable_('coins').filter(function (c) { return c.student_id === sid; }).reduce(function (a, c) { return a + (Number(c.delta) || 0); }, 0); }
function spin_(me, a) {
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    _tables = {};
    if (coinOf_(a.sid) < SPIN_COST) throw new Error('코인이 ' + SPIN_COST + '개 이상 있어야 합니다');
    var P = load_('prizes'), av = P.rows.filter(function (p) { return Number(p.stock) > 0 && Number(p.weight) > 0; });
    if (!av.length) throw new Error('남은 상품이 없습니다');
    var tw = av.reduce(function (x, p) { return x + Number(p.weight); }, 0), r = Math.random() * tw, win = av[av.length - 1];
    for (var i = 0; i < av.length; i++) { r -= Number(av[i].weight); if (r < 0) { win = av[i]; break; } }
    win.stock = Number(win.stock) - 1;
    writeAll_('prizes');
    var now = new Date().toISOString(), id = Utilities.getUuid();
    var C = load_('coins'); C.rows.push({ id: Utilities.getUuid(), student_id: a.sid, on_date: today_(), delta: -SPIN_COST, reason: '룰렛', ref: id, note: win.name, by: me.email, created_at: now }); writeAll_('coins');
    var L = load_('lucky_log'); L.rows.push({ id: id, student_id: a.sid, on_date: today_(), prize: win.name, given_at: null, created_at: now }); writeAll_('lucky_log');
    SpreadsheetApp.flush(); bump_(['prizes', 'coins', 'lucky_log']);
    return Object.assign({ data: { prize: win.name, emoji: win.emoji, id: win.id } }, snapshot_(me, ['prizes', 'coins', 'lucky_log']));
  } finally { lock.releaseLock(); }
}
// 학습왕 정산: 그 달 몰입 시간 1·2·3위에 코인 3·2·1 (달마다 한 번)
function kingSettle_(me, a) {
  var month = a.month, key = 'king_paid_' + month;
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    _tables = {};
    var S = load_('app_settings');
    if (S.rows.some(function (r) { return r.key === key; })) throw new Error('이미 정산했습니다');
    var top = moliRank_(month).slice(0, 3), now = new Date().toISOString(), C = load_('coins');
    top.forEach(function (x, i) {
      var ref = 'king:' + month;
      C.rows.push({ id: Utilities.getUuid(), student_id: x.student_id, on_date: today_(), delta: 3 - i, reason: '학습왕', ref: ref, note: month + ' ' + (i + 1) + '위', by: me.email, created_at: now });
    });
    S.rows.push({ key: key, value: { at: now, by: me.email, top: top.map(function (x) { return x.name; }) }, updated_at: now });
    writeAll_('coins'); writeAll_('app_settings');
    SpreadsheetApp.flush(); bump_(['coins', 'app_settings']);
    return Object.assign({ data: top }, snapshot_(me, ['coins', 'app_settings']));
  } finally { lock.releaseLock(); }
}

/* ============ 매일 자동 실행 ============ */
// 자동 하원: 토요일 20:00 · 그 외 23:00 지나면 아직 하원 안 한 학생을 그 시각으로 하원 · 지난 상담 편집 표시 정리
function autoCheckout_() {
  var d = today_(), now = Utilities.formatDate(new Date(), TZ, 'HH:mm');
  var cut = closeOf_(d) || '00:00';   // 휴원일: 남아 있으면 바로 하원
  if (now < cut) return [];
  var A = load_('attendance'), last = {};
  A.rows.filter(function (r) { return r.on_date === d; }).sort(function (x, y) { return x.at < y.at ? -1 : 1; })
    .forEach(function (r) { last[r.student_id] = r; });
  var at = new Date(d + 'T' + cut + ':00+09:00').toISOString(), add = 0;
  for (var sid in last) if (last[sid].kind !== '하원' && last[sid].at < at) {
    A.rows.push({ id: Utilities.getUuid(), student_id: sid, on_date: d, kind: '하원', auto: true, at: at, created_at: new Date().toISOString() });
    add++;
  }
  if (!add) return [];
  writeAll_('attendance');
  // 자동 하원된 학생이 켜 둔 스톱워치도 그 시각에 멈춤
  var S = load_('study_sessions'), atMs = new Date(at).getTime(), stopped = 0;
  S.rows.forEach(function (s) {
    if (s.ended_at || s.study_date !== d || !last[s.student_id] || !s.started_at) return;
    var st0 = new Date(s.started_at).getTime(), end = s.paused_at ? new Date(s.paused_at).getTime() : atMs;
    var net = Math.max(0, Math.floor((end - st0) / 1000) - (Number(s.pause_seconds) || 0));
    net = Math.min(net, (Number(s.checked_net) || 0) + 7200);
    s.ended_at = new Date(Math.max(atMs, st0)).toISOString(); s.paused_at = null; s.net_seconds = net; s.auto_ended = true; stopped++;
  });
  if (stopped) { writeAll_('study_sessions'); return ['attendance', 'study_sessions']; }
  return ['attendance'];
}
function nightly() {
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    _tables = {};
    var touched = autoCheckout_().concat(monthRoll_());
    var P = load_('consult_presence'), cut = new Date(Date.now() - 864e5).toISOString(), n0 = P.rows.length;
    P.rows = P.rows.filter(function (r) { return !r.seen_at || r.seen_at >= cut; });
    if (P.rows.length !== n0) { writeAll_('consult_presence'); touched.push('consult_presence'); }
    if (touched.length) { SpreadsheetApp.flush(); bump_(touched); }
  } finally { lock.releaseLock(); }
}
// 처음 한 번: 표 만들기 + 자동 하원 예약 (토 20시 · 매일 23시)
function setup() {
  TABLES.forEach(function (t) { sheet_(t); });
  authSheet_();
  // 예전 예약도 정리: nightly 는 다시 만들고, 이 코드에 없는 함수를 부르는 옛 예약(기존 앱 것)은 지움
  var G = this;
  ScriptApp.getProjectTriggers().forEach(function (tr) { var f = tr.getHandlerFunction(); if (f === 'nightly' || typeof G[f] !== 'function') ScriptApp.deleteTrigger(tr); });
  // 마감 시각(18 · 20 · 23시) 지나고 자동 하원
  [18, 20, 23].forEach(function (h) { ScriptApp.newTrigger('nightly').timeBased().everyDays(1).atHour(h).nearMinute(5).inTimezone(TZ).create(); });
  var s1 = book_().getSheetByName('시트1') || book_().getSheetByName('Sheet1');
  if (s1 && s1.getLastRow() === 0 && book_().getSheets().length > 1) book_().deleteSheet(s1);
  secret_();
  Logger.log('준비 완료 · 코드 버전 ' + refreshCode());
}
// 시트에서 직접 고치면 그 표 번호를 올려서 앱이 다시 받게 함 (간단 트리거 · 따로 설정 필요 없음)
function onEdit(e) {
  try { var t = e.range.getSheet().getName(); if (TABLES.indexOf(t) >= 0) bump_([t]); } catch (x) { /* 무시 */ }
}

/* ============ 점검 (편집기에서 diag 실행 → 실행 로그를 그대로 보내 주세요) ============ */
function diag() {
  var L = [];
  var step = function (name, f) { try { L.push(name + ': ' + f()); } catch (e) { L.push(name + ' 오류: ' + (e && e.stack || e)); } };
  step('서버', function () { return SERVER_VER; });
  step('속성 이름', function () { return PropertiesService.getScriptProperties().getKeys().join(', '); });
  step('예약', function () { return ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '); });
  step('탭', function () { var ss = book_(); return ss.getSheets().length + '개, 없는 탭: ' + (TABLES.filter(function (t) { return !ss.getSheetByName(t); }).join(', ') || '없음'); });
  var v = [];
  step('_계정', function () { v = authSheet_().getDataRange().getValues(); return v.length + '줄 / ' + v.map(function (r) { return [r[0], String(r[1]).length + '자 ' + typeof r[1], r[2] + ' ' + typeof r[2]].join(' | '); }).join(' // '); });
  step('teachers', function () { return JSON.stringify(readTable_('teachers')); });
  v.slice(1).forEach(function (r) {
    if (!r[0]) return;
    var t = sign_({ role: 'teacher', email: r[0], gen: r[2], at: Date.now() }), p = t.split('.');
    step(r[0] + ' 표 길이', function () { return p[0].length + ' (4로 나눈 나머지 ' + (p[0].length % 4) + ')'; });
    step(' 서명', function () { return b64_(Utilities.computeHmacSha256Signature(p[0], secret_())) === p[1]; });
    step(' 풀기(그대로)', function () { return Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString(); });
    step(' 계정 줄', function () { var a = authRow_(r[0]); return JSON.stringify(a && { row: a.row, gen: a.gen }); });
    step(' 확인 결과', function () { return JSON.stringify(verify_(t)); });
    step(' 처음 받기', function () { var me = verify_(t); return me ? JSON.stringify(snapshot_(me, TABLES)).length + '자' : '확인 실패'; });
  });
  step('학생 수', function () { return readTable_('students').length; });
  step('일정 수', function () { return readTable_('schedules').length; });
  Logger.log(L.join('\n'));
  return L;
}
