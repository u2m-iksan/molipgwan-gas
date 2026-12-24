var SERVER_VER = '12/24 19:48';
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

/* ============ 기존 시트 → 새 시트 옮기기 ============ */
// 편집기에서 migrate 실행. 몇 번을 다시 돌려도 됨 (같은 학생은 같은 id 로 덮어씀)
//  옮기는 것: 재원 · 휴원 학생, 가족(학부모 번호), 학생 번호, 시간표(학교 · 학원 · 방학 학원 · 코칭), 이번 달 출결
//  학생별 시간표는 기존 시트 기준으로 다시 만듦 (테스트 중 새로 넣은 시간표는 지워짐)
// 기존 시트 주소의 /d/ 와 /edit 사이 글자를 한 번 넣고 실행 → 스크립트 속성에 저장돼서 코드를 다시 붙여넣어도 유지
//  (이 저장소는 공개라 주소를 코드에 넣어 올리지 않음)
var OLD_SHEET_ID = '';
function oldSheetId_() {
  var p = PropertiesService.getScriptProperties();
  if (OLD_SHEET_ID) p.setProperty('old_sheet', OLD_SHEET_ID);
  var id = OLD_SHEET_ID || p.getProperty('old_sheet');
  return id || null;   // 비어 있으면 이 시트 안의 옛 탭에서 옮김 (기존 시트에 그대로 붙여 쓰는 경우)
}
var M_DOW = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 7 };
var M_SUBJ = { 국어: 1, 수학: 1, 영어: 1, 사회: 1, 과학: 1, 한국사: 1 };
var M_SCHOOL = { 원여고: '원광여고', 제일고: '익산제일고' };
function mid_(kind, key) {
  var h = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, 'molip:' + kind + ':' + key)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20, 32);
}
function mDigits_(s) { return String(s || '').replace(/\D/g, ''); }
function mPhone_(p) { var d = mDigits_(p); return d.length === 11 ? d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7) : d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : d || null; }
function mTime_(t) { var m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim()); return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : null; }
function mAcad_(a) {
  var m = /^(.+?)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(String(a || '').trim());
  if (!m) return null;
  var s = mTime_(m[2]), e = mTime_(m[3]);
  if (!s || !e || e <= s) return null;
  var name = m[1].trim(), subj = M_SUBJ[name] ? name : '기타';
  return { title: /학원$/.test(name) || subj === '기타' ? name : name + '학원', subject: subj, start: s, end: e };
}
function mRead_(ss, name) {
  var sh = ss.getSheetByName(name); if (!sh) return [];
  var v = sh.getDataRange().getDisplayValues(), head = v.shift();
  return v.filter(function (r) { return r.join('') !== ''; }).map(function (r) { var o = {}; head.forEach(function (h, i) { o[h] = r[i]; }); return o; });
}
function migrate() {
  var oid = oldSheetId_(), old = oid ? SpreadsheetApp.openById(oid) : book_();
  if (!old.getSheetByName('학생')) throw new Error("기존 시트에 '학생' 탭이 없습니다 (옛 탭을 이미 지웠다면 다시 옮길 수 없습니다)");
  var stu = mRead_(old, '학생').filter(function (s) { return s.재원여부 === '재원' || s.재원여부 === '휴원'; });
  var conf = {}; mRead_(old, '설정').forEach(function (r) { conf[r.항목] = r.값; });
  var now = new Date().toISOString(), log = [];

  // 가족 = 학부모 번호 · 로그인 번호 = 뒷 4자리 (겹치면 8자리)
  var fam = {}, codes = {};
  stu.forEach(function (s) { var p = mDigits_(s.학부모전화) || ('none-' + s.학생ID); (fam[p] = fam[p] || []).push(s); });
  var families = [], fprivate = [], students = [], sprivate = [], sidOf = {};
  Object.keys(fam).forEach(function (p) {
    var kids = fam[p], fid = mid_('family', p);
    var code = /^\d+$/.test(p) ? p.slice(-4) : null;
    if (code && codes[code]) code = p.slice(-8);
    if (code) codes[code] = 1;
    families.push({ id: fid, label: kids.map(function (k) { return k.이름; }).join('·') + ' 가족', created_at: now, updated_at: now });
    fprivate.push({ family_id: fid, parent_phone: mPhone_(p), login_code: code, login_email: code ? 'f' + code + '@molipgwan.app' : null, updated_at: now });
    kids.forEach(function (s) {
      var id = mid_('student', s.학생ID); sidOf[s.학생ID] = id;
      var school = String(s.학교 || '').trim(); school = M_SCHOOL[school] || school || null;
      students.push({ id: id, family_id: fid, name: s.이름, grade: s.학년, school: school, status: s.재원여부, sat_arrive: '08:00',
        return_on: s.재원여부 === '휴원' ? (conf['휴원복귀_' + s.학생ID] || null) : null,
        coin: Number(s.코인) || 0, coin_total: Number(s.누적코인) || 0, old_id: String(s.학생ID), updated_at: now });
      if (mDigits_(s.학생전화)) sprivate.push({ student_id: id, student_phone: mPhone_(s.학생전화), updated_at: now });
    });
  });

  // 시간표: 같은 학생 · 요일 줄이 여럿이면 몰입등원 · 학원목록이 있는 마지막 줄 (하교만 있는 옛 줄 무시)
  var pick = {};
  mRead_(old, '시간표').forEach(function (r) {
    if (!sidOf[r.학생ID] || !M_DOW[r.요일] || M_DOW[r.요일] === 7) return;   // 일요일은 운영 안 함
    var k = r.학생ID + '|' + r.요일, full = !!(r.몰입등원 || r.몰입하원 || r.학원목록);
    if (!pick[k] || full || !pick[k].full) pick[k] = { r: r, full: full };
  });
  var vac = {};
  Object.keys(conf).forEach(function (k) {
    var m = /^방학학원_(\d+)_(.)$/.exec(k);
    if (m && sidOf[m[1]] && M_DOW[m[2]] && M_DOW[m[2]] !== 7 && conf[k] && conf[k] !== 'NONE') (vac[m[1]] = vac[m[1]] || []).push([M_DOW[m[2]], conf[k]]);
  });
  var coach = {};
  mRead_(old, '코칭시간').forEach(function (r) {
    if (!sidOf[r.학생ID] || r.상태 !== '확정' || !M_DOW[r.요일] || M_DOW[r.요일] === 7) return;
    if (!coach[r.학생ID] || String(r.코칭시간ID) > String(coach[r.학생ID].코칭시간ID)) coach[r.학생ID] = r;
  });
  var sched = [];
  var add = function (oldId, row) { row.id = mid_('sched', oldId + '|' + sched.length + '|' + JSON.stringify(row)); row.student_id = sidOf[oldId]; row.created_at = now; row.updated_at = now; sched.push(row); };
  Object.keys(pick).forEach(function (k) {
    var r = pick[k].r, wd = M_DOW[r.요일], hasVac = !!vac[r.학생ID], out = mTime_(r.하교);
    if (out && wd <= 5 && out > '08:00') add(r.학생ID, { category: '학교', title: '학교', weekday: wd, start_time: '08:00', end_time: out, valid_from: '2026-03-01', term: '학기' });
    var seen = {};
    String(r.학원목록 || '').split(';').forEach(function (a) {
      var x = mAcad_(a); if (!x) return;
      var key = x.title + x.start + x.end; if (seen[key]) return; seen[key] = 1;
      add(r.학생ID, { category: '학원', title: x.title, subject: x.subject, weekday: wd, start_time: x.start, end_time: x.end, valid_from: '2026-03-01', term: hasVac ? '학기' : null });
    });
  });
  Object.keys(vac).forEach(function (oid) {
    vac[oid].forEach(function (p) {
      String(p[1]).split(';').forEach(function (a) {
        var x = mAcad_(a); if (!x) return;
        add(oid, { category: '학원', title: x.title, subject: x.subject, weekday: p[0], start_time: x.start, end_time: x.end, valid_from: '2026-03-01', term: '방학' });
      });
    });
  });
  Object.keys(coach).forEach(function (oid) {
    var c = coach[oid], term = c.기간구분 === '방학' ? '방학' : c.기간구분 === '학기중' ? '학기' : null;
    add(oid, { category: '코칭', title: term === '방학' ? '플랜 코칭' : '대면 코칭', weekday: M_DOW[c.요일], start_time: mTime_(c.시작), end_time: mTime_(c.끝), valid_from: today_(), term: term });
  });
  students.forEach(function (s) { s.coaching = !!coach[s.old_id]; });

  // 이번 달 출결 (동선)
  var month = today_().slice(0, 7), att = [], seq = {};
  mRead_(old, '동선').forEach(function (r) {
    var d = String(r.날짜 || '').slice(0, 10), t = mTime_(r.시각);
    if (!sidOf[r.학생ID] || d.slice(0, 7) !== month || !t || ['등원', '외출', '복귀', '하원'].indexOf(r.종류) < 0) return;
    att.push({ id: mid_('att', [r.학생ID, d, t, r.종류].join('|')), student_id: sidOf[r.학생ID], on_date: d, kind: r.종류,
      reason: r.종류 === '외출' ? (r.내용 || null) : null, memo: r.내용 || null, at: new Date(d + 'T' + t + ':' + ('0' + Math.min(59, (seq[r.학생ID + d + t] = (seq[r.학생ID + d + t] || 0) + 1) - 1)).slice(-2) + '+09:00').toISOString(),   // 같은 분에 여러 줄(등원 + 사전외출)이면 시트 순서대로 1초씩
      auto: /자동/.test(r.내용 || ''), created_at: now });
  });

  // 코인 · 룰렛 · 월별 우수자
  var coins = [], lucky = [], prizes = [], hon = [];
  // 코인: 지금 코인 · 누적 코인이 맞도록 (+누적, -쓴 만큼) 두 줄
  students.forEach(function (s) {
    if (s.coin_total > 0) coins.push({ id: mid_('coin+', s.old_id), student_id: s.id, on_date: today_(), delta: s.coin_total, reason: '이전', ref: null, note: '이전 앱 누적', by: null, created_at: now });
    var used = s.coin_total - s.coin;
    if (used) coins.push({ id: mid_('coin-', s.old_id), student_id: s.id, on_date: today_(), delta: -used, reason: '이전', ref: null, note: '이전 앱에서 쓴 코인', by: null, created_at: now });
  });
  old.getSheets().forEach(function (sh) {
    if (!/^럭키내역/.test(sh.getName())) return;
    mRead_(old, sh.getName()).forEach(function (l) {
      if (!sidOf[l.학생ID] || !l.선물) return;
      lucky.push({ id: mid_('lucky', l.내역ID + '|' + sh.getName()), student_id: sidOf[l.학생ID], on_date: String(l.날짜 || '').slice(0, 10), prize: l.선물, given_at: now, created_at: now });
    });
  });
  mRead_(old, '룰렛상품').forEach(function (r, i) {
    if (!r.상품) return;
    prizes.push({ id: mid_('prize', r.상품), name: String(r.상품), kind: r.종류 || '간식', emoji: r.이모지 || '🎁', weight: Number(r.가중치) || 1, stock: Number(r.잔여) || 0, sort_order: i, created_at: now });
  });
  var byName = {}; students.forEach(function (s) { byName[s.name] = s.id; });
  mRead_(old, '월별우수자').forEach(function (h) {
    var m = String(h.월 || '').slice(0, 7); if (!m || !h.이름) return;
    hon.push({ id: mid_('hon', m + '|' + h.순위), month: m, rank: Number(h.순위) || 0, student_id: byName[h.이름] || null, name: h.이름, minutes: Number(h.누적분) || 0, created_at: now });
  });

  // 운영 시간: 설정의 운영_월 '14-23' · 방학운영_월 (이미 앱에서 저장했으면 그대로)
  var DN = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 7 }, hours = { mode: '학기', 학기: {}, 방학: {}, off: [] }, hh = function (v) { var m = /(\d{1,2})(?::(\d{2}))?\s*-\s*(\d{1,2})(?::(\d{2}))?/.exec(String(v || '')); return m ? [('0' + m[1]).slice(-2) + ':' + (m[2] || '00'), ('0' + m[3]).slice(-2) + ':' + (m[4] || '00')] : null; };
  Object.keys(DN).forEach(function (d) { if (DN[d] === 7) return; var a1 = hh(conf['운영_' + d]), a2 = hh(conf['방학운영_' + d]); if (a1) hours.학기[DN[d]] = a1; if (a2) hours.방학[DN[d]] = a2; });

  // 휴원일 (운영예외 '휴원')
  mRead_(old, '운영예외').forEach(function (r) { var d = String(r.날짜 || '').slice(0, 10); if (d && r.구분 === '휴원' && d >= today_()) hours.off.push({ date: d, memo: r.메모 || '' }); });
  // 오늘 이후 승인된 결석 · 외출 → 신청(승인) + 그날 일정
  var reqs = [], ovs = [];
  mRead_(old, '신청').forEach(function (r) {
    if (!sidOf[r.학생ID] || String(r.상태) !== '확인' || (r.종류 !== '결석' && r.종류 !== '외출')) return;
    var from = String(r.시작일 || '').slice(0, 10), to = String(r.종료일 || '').slice(0, 10) || from;
    if (!from || to < today_()) return;
    for (var d = from; d <= to; d = Utilities.formatDate(new Date(new Date(d + 'T12:00:00+09:00').getTime() + 864e5), TZ, 'yyyy-MM-dd')) {
      if (d < today_()) continue;
      var st = r.종류 === '결석' ? '06:00' : mTime_(r.시작시각), en = r.종류 === '결석' ? '23:00' : mTime_(r.종료시각);
      if (!st || !en) continue;
      var oid = mid_('ov', r.신청ID + '|' + d);
      ovs.push({ id: oid, student_id: sidOf[r.학생ID], schedule_id: null, on_date: d, action: '추가', category: '기타', title: r.종류 === '결석' ? '결석' : '외출' + (r.사유 ? ' · ' + r.사유 : ''), start_time: st, end_time: en, note: '이전 앱 신청', created_at: now });
      reqs.push({ id: mid_('req', r.신청ID + '|' + d), student_id: sidOf[r.학생ID], kind: r.종류, on_date: d, start_time: r.종류 === '외출' ? st : null, end_time: r.종류 === '외출' ? en : null, reason: r.사유 || null, want: null, status: '승인', override_id: oid, decided_by: '이전 앱', decided_at: now, created_at: now });
    }
  });

  // 쓰기 (한 번에)
  var ids = students.map(function (s) { return s.id; });
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    _tables = {};
    var me = { role: 'teacher' };
    applyOp_(me, { table: 'families', mode: 'upsert', keys: ['id'], rows: families });
    applyOp_(me, { table: 'family_private', mode: 'upsert', keys: ['family_id'], rows: fprivate });
    applyOp_(me, { table: 'students', mode: 'upsert', keys: ['id'], rows: students.map(function (s) { var o = {}; for (var k in s) if (k !== 'coin' && k !== 'coin_total' && k !== 'old_id') o[k] = s[k]; return o; }) });
    applyOp_(me, { table: 'student_private', mode: 'upsert', keys: ['student_id'], rows: sprivate });
    var S = load_('schedules'); S.rows = S.rows.filter(function (r) { return ids.indexOf(r.student_id) < 0; }).concat(sched);
    applyOp_(me, { table: 'attendance', mode: 'upsert', keys: ['id'], rows: att });
    // 코인 · 룰렛 기록은 다시 돌려도 겹치지 않게 (같은 id 는 바꿔 씀)
    applyOp_(me, { table: 'coins', mode: 'upsert', keys: ['id'], rows: coins });
    applyOp_(me, { table: 'lucky_log', mode: 'upsert', keys: ['id'], rows: lucky });
    if (!load_('prizes').rows.length) applyOp_(me, { table: 'prizes', mode: 'upsert', keys: ['id'], rows: prizes });
    applyOp_(me, { table: 'honorees', mode: 'upsert', keys: ['id'], rows: hon });
    applyOp_(me, { table: 'schedule_overrides', mode: 'upsert', keys: ['id'], rows: ovs });
    applyOp_(me, { table: 'requests', mode: 'upsert', keys: ['id'], rows: reqs });
    if (!load_('app_settings').rows.some(function (r) { return r.key === 'hours'; }) && Object.keys(hours.학기).length >= 6) applyOp_(me, { table: 'app_settings', mode: 'upsert', keys: ['key'], rows: [{ key: 'hours', value: hours, updated_at: now }] });
    var list = ['families', 'family_private', 'students', 'student_private', 'schedules', 'attendance', 'coins', 'lucky_log', 'prizes', 'honorees', 'app_settings', 'schedule_overrides', 'requests'];
    list.forEach(writeAll_);
    SpreadsheetApp.flush();
    bump_(list);
  } finally { lock.releaseLock(); }
  log.push('학생 ' + students.length + '명 (가족 ' + families.length + ') · 시간표 ' + sched.length + '줄 · 이번 달 출결 ' + att.length + '건');
  log.push('휴원일 ' + hours.off.length + '일 · 앞으로 승인된 결석·외출 ' + reqs.length + '건');
  log.push('코인 기록 ' + coins.length + '줄 · 룰렛 당첨 ' + lucky.length + '건 · 상품 ' + prizes.length + '개 · 월별 우수자 ' + hon.length + '명');
  students.forEach(function (s) {
    log.push(s.name + ' ' + s.grade + ' · ' + (s.school || '학교 없음') + ' · 일정 ' + sched.filter(function (x) { return x.student_id === s.id; }).length +
      ' · ' + (s.coaching ? '코칭' : '코칭 안 함') + ' · 로그인 ' + (fprivate.filter(function (f) { return f.family_id === s.family_id; })[0].login_code || '없음'));
  });
  Logger.log(log.join('\n'));
  return log;
}

/* ============ 넘긴 뒤: 옛 탭 지우기 ============ */
// 새 앱이 잘 도는 걸 확인한 뒤 편집기에서 removeOldTabs 실행.
//  1) 시트 전체를 사본으로 남기고 (내 드라이브에 '몰입관 기존 시트 백업 날짜')  2) 앱이 쓰는 탭만 남기고 옛 탭을 지움
//  지운 탭은 사본에서만 볼 수 있음. 다시 옮기기(migrate)도 이 뒤로는 안 됨.
function removeOldTabs() {
  var ss = book_();
  if (!ss.getSheetByName('students') || ss.getSheetByName('students').getLastRow() < 2) throw new Error('students 탭이 비어 있습니다. migrate 를 먼저 실행하세요');
  var keep = TABLES.concat(['_계정']);
  var gone = ss.getSheets().filter(function (sh) { return keep.indexOf(sh.getName()) < 0; });
  if (!gone.length) { Logger.log('지울 옛 탭이 없습니다'); return []; }
  var copy = ss.copy('몰입관 기존 시트 백업 ' + today_());
  if (!copy || !copy.getSheetByName(gone[0].getName())) throw new Error('사본을 만들지 못해서 아무것도 지우지 않았습니다');
  var names = gone.map(function (sh) { return sh.getName(); });
  gone.forEach(function (sh) { ss.deleteSheet(sh); });
  SpreadsheetApp.flush();
  Logger.log('사본: ' + copy.getUrl() + '\n지운 탭 ' + names.length + '개: ' + names.join(', '));
  return names;
}

/* ============ 공용 엔진 (앱과 같은 코드) ============ */
// ── 공용 엔진: 표(배열)에 대한 조회·쓰기 (앱 · Apps Script 서버 같은 코드) ──
// 필터는 [연산, 칸, 값] 배열 → 직렬화되어 서버로 그대로 전달
var ENGINE = (function () {
  var PK = {
    family_private: ['family_id'], student_private: ['student_id'], app_settings: ['key'], teachers: ['email'],
    plan_progress: ['item_id', 'on_date'], consult_presence: ['student_id', 'scheduled_on', 'editor'],
    weekly_plans: ['student_id', 'week_start'], neis_schools: ['school'], push_config: ['key'], devices: ['id'],
    push_subscriptions: ['endpoint'], prefs: ['student_id'],
  };
  // 지울 때 같이 지울 것 (DB 의 on delete cascade)
  var CASCADE = {
    families: [['students', 'family_id'], ['family_private', 'family_id']],
    students: [['student_private', 'student_id'], ['schedules', 'student_id'], ['schedule_overrides', 'student_id'], ['plans', 'student_id'],
      ['plan_items', 'student_id'], ['plan_progress', 'student_id'], ['coachings', 'student_id'], ['reports', 'student_id'], ['study_sessions', 'student_id'],
      ['attendance', 'student_id'], ['exams', 'student_id'], ['extra_study', 'student_id'], ['student_subjects', 'student_id'], ['schedule_requests', 'student_id'],
      ['messages', 'student_id'], ['student_notices', 'student_id'], ['consult_presence', 'student_id'], ['student_notes', 'student_id'], ['lectures', 'student_id']],
    plans: [['plan_items', 'plan_id']],
    plan_items: [['plan_progress', 'item_id']],
    exams: [['exam_scores', 'exam_id']],
    schedules: [['schedule_overrides', 'schedule_id']],
  };
  function pk(t) { return PK[t] || ['id']; }
  function nz(v) { return v === undefined ? null : v; }
  function cmp(a, b) { a = nz(a); b = nz(b); if (a === b) return 0; if (a === null) return 1; if (b === null) return -1; return a > b ? 1 : -1; }
  function lit(v) { if (v === 'null') return null; if (v === 'true') return true; if (v === 'false') return false; return v; }
  function same(a, b) { a = nz(a); b = nz(b); if (a === b) return true; if (a === null || b === null) return false; return String(a) === String(b); }
  // "valid_to.is.null,valid_to.gte.2026-01-01" (최상위 쉼표만)
  function parseOr(s) {
    var parts = [], depth = 0, cur = '';
    for (var i = 0; i < s.length; i++) { var c = s[i]; if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && !depth) { parts.push(cur); cur = ''; } else cur += c; }
    if (cur) parts.push(cur);
    return parts.map(function (p) {
      var m = /^and\((.*)\)$/.exec(p);
      if (m) return ['and', parseOr(m[1])];
      var a = p.split('.'), col = a[0], op = a[1], val = a.slice(2).join('.');
      if (op === 'in') return ['in', col, val.replace(/^\(|\)$/g, '').split(',').map(lit)];
      return [op, col, lit(val)];
    });
  }
  function test(r, f) {
    var op = f[0], v = r[f[1]];
    switch (op) {
      case 'eq': return same(v, f[2]);
      case 'neq': return !same(v, f[2]);
      case 'gt': return v != null && cmp(v, f[2]) > 0;
      case 'gte': return v != null && cmp(v, f[2]) >= 0;
      case 'lt': return v != null && cmp(v, f[2]) < 0;
      case 'lte': return v != null && cmp(v, f[2]) <= 0;
      case 'in': return (f[2] || []).some(function (x) { return same(v, x); });
      case 'is': return nz(v) === f[2];
      case 'not': return !test(r, [f[2], f[1], f[3]]);
      case 'like': case 'ilike': {
        var re = new RegExp('^' + String(f[2]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', op === 'ilike' ? 'i' : '');
        return v != null && re.test(String(v));
      }
      case 'contains': return Array.isArray(v) && (f[2] || []).every(function (x) { return v.indexOf(x) >= 0; });
      case 'or': return parseOr(f[1]).some(function (g) { return g[0] === 'and' ? g[1].every(function (h) { return test(r, h); }) : test(r, g); });
      case 'and': return f[1].every(function (h) { return test(r, h); });
    }
    return true;
  }
  function matches(r, filters) { for (var i = 0; i < filters.length; i++) if (!test(r, filters[i])) return false; return true; }
  function select(rows, q) {
    var out = rows.filter(function (r) { return matches(r, q.filters || []); });
    var ord = q.order || [];
    if (ord.length) out.sort(function (a, b) {
      for (var i = 0; i < ord.length; i++) { var c = cmp(a[ord[i][0]], b[ord[i][0]]); if (c) return ord[i][1] ? c : -c; }
      return 0;
    });
    if (q.offset) out = out.slice(q.offset);
    if (q.limit != null) out = out.slice(0, q.limit);
    return out;
  }
  return { PK: PK, CASCADE: CASCADE, pk: pk, matches: matches, select: select, same: same };
})();

/* ============ 표별 칸 · 기본값 (SQL 에서 생성) ============ */
var SCHEMA = {"teachers":{"email":{"k":"str","d":null},"name":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"families":{"id":{"k":"str","d":{"$":"uuid"}},"label":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"family_private":{"family_id":{"k":"str","d":null},"parent_phone":{"k":"str","d":null},"login_code":{"k":"str","d":null},"login_email":{"k":"str","d":null},"updated_at":{"k":"str","d":{"$":"now"}}},"students":{"id":{"k":"str","d":{"$":"uuid"}},"family_id":{"k":"str","d":null},"name":{"k":"str","d":null},"grade":{"k":"str","d":null},"school":{"k":"str","d":null},"status":{"k":"str","d":"재원"},"traits":{"k":"json","d":[]},"trait_note":{"k":"str","d":null},"avoid_subject":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}},"seat_no":{"k":"str","d":null},"goal":{"k":"str","d":null},"strong_subjects":{"k":"json","d":[]},"weak_subjects":{"k":"json","d":[]},"habits":{"k":"json","d":[]},"return_on":{"k":"str","d":null},"sat_arrive":{"k":"str","d":null},"coaching":{"k":"bool","d":true},"math":{"k":"str","d":null},"leave_on":{"k":"str","d":null}},"student_private":{"student_id":{"k":"str","d":null},"student_phone":{"k":"str","d":null},"updated_at":{"k":"str","d":{"$":"now"}}},"schedules":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"category":{"k":"str","d":null},"title":{"k":"str","d":null},"weekday":{"k":"num","d":null},"start_time":{"k":"str","d":null},"end_time":{"k":"str","d":null},"valid_from":{"k":"str","d":{"$":"today"}},"valid_to":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}},"subject":{"k":"str","d":null},"subject_detail":{"k":"str","d":null},"term":{"k":"str","d":null}},"schedule_overrides":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"schedule_id":{"k":"str","d":null},"on_date":{"k":"str","d":null},"action":{"k":"str","d":null},"category":{"k":"str","d":null},"title":{"k":"str","d":null},"start_time":{"k":"str","d":null},"end_time":{"k":"str","d":null},"note":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"subject":{"k":"str","d":null},"subject_detail":{"k":"str","d":null}},"weekly_plans":{"student_id":{"k":"str","d":null},"week_start":{"k":"str","d":null},"goal":{"k":"str","d":null},"finalized_at":{"k":"str","d":null},"finalized_by":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"plan_items":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"week_start":{"k":"str","d":null},"subject":{"k":"str","d":null},"subject_detail":{"k":"str","d":null},"title":{"k":"str","d":null},"scope":{"k":"str","d":null},"amount":{"k":"str","d":null},"priority":{"k":"num","d":null},"planned_date":{"k":"str","d":null},"sort_order":{"k":"num","d":0},"origin":{"k":"str","d":"계획"},"is_initial":{"k":"bool","d":false},"carried_from":{"k":"str","d":null},"status":{"k":"str","d":"남음"},"progress_note":{"k":"str","d":null},"incomplete_reason":{"k":"str","d":null},"done_at":{"k":"str","d":null},"created_by":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}},"plan_id":{"k":"str","d":null},"detail":{"k":"str","d":null},"source":{"k":"str","d":"계획"},"final_rate":{"k":"num","d":null},"final_note":{"k":"str","d":null},"academy":{"k":"bool","d":false},"academy_progress":{"k":"str","d":null}},"plan_item_changes":{"id":{"k":"num","d":null},"item_id":{"k":"str","d":null},"student_id":{"k":"str","d":null},"changed_at":{"k":"str","d":{"$":"now"}},"changed_by":{"k":"str","d":null},"action":{"k":"str","d":null},"old_row":{"k":"json","d":null},"new_row":{"k":"json","d":null},"plan_id":{"k":"str","d":null}},"study_sessions":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"subject":{"k":"str","d":null},"plan_item_id":{"k":"str","d":null},"started_at":{"k":"str","d":null},"ended_at":{"k":"str","d":null},"paused_at":{"k":"str","d":null},"pause_seconds":{"k":"num","d":0},"net_seconds":{"k":"num","d":null},"study_date":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"checked_net":{"k":"num","d":0},"auto_ended":{"k":"bool","d":false},"memo":{"k":"str","d":null}},"coaching_records":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"coached_on":{"k":"str","d":null},"attended":{"k":"bool","d":true},"content":{"k":"str","d":null},"plan_adjustment":{"k":"str","d":null},"followup":{"k":"str","d":null},"author":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"feedbacks":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"kind":{"k":"str","d":"점검"},"body":{"k":"str","d":null},"author":{"k":"str","d":null},"read_at":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"weekly_reports":{"student_id":{"k":"str","d":null},"week_start":{"k":"str","d":null},"good_points":{"k":"str","d":null},"improve_points":{"k":"str","d":null},"coaching_summary":{"k":"str","d":null},"next_direction":{"k":"str","d":null},"home_support":{"k":"str","d":null},"stats":{"k":"json","d":null},"published_at":{"k":"str","d":null},"author":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"exams":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"school_year":{"k":"num","d":null},"grade":{"k":"str","d":null},"taken_on":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"feedback":{"k":"str","d":null}},"exam_scores":{"id":{"k":"str","d":{"$":"uuid"}},"exam_id":{"k":"str","d":null},"subject":{"k":"str","d":null},"subject_detail":{"k":"str","d":null},"raw_score":{"k":"num","d":null},"grade_level":{"k":"num","d":null},"achievement":{"k":"str","d":null},"percentile":{"k":"num","d":null},"standard_score":{"k":"num","d":null},"note":{"k":"str","d":null}},"app_settings":{"key":{"k":"str","d":null},"value":{"k":"json","d":null},"updated_at":{"k":"str","d":{"$":"now"}},"updated_by":{"k":"str","d":null}},"student_subjects":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"subject":{"k":"str","d":null},"subject_detail":{"k":"str","d":null},"sort_order":{"k":"num","d":0},"created_at":{"k":"str","d":{"$":"now"}}},"plans":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"start_date":{"k":"str","d":null},"due_date":{"k":"str","d":null},"author_role":{"k":"str","d":"선생님"},"status":{"k":"str","d":"확정"},"closed_at":{"k":"str","d":null},"created_by":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"plan_progress":{"item_id":{"k":"str","d":null},"student_id":{"k":"str","d":null},"on_date":{"k":"str","d":null},"pct":{"k":"num","d":null},"updated_at":{"k":"str","d":{"$":"now"}}},"coachings":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"scheduled_on":{"k":"str","d":null},"held_on":{"k":"str","d":null},"kind":{"k":"str","d":"정규"},"is_new":{"k":"bool","d":false},"is_leaving":{"k":"bool","d":false},"summary_raw":{"k":"str","d":null},"check_items":{"k":"json","d":[]},"closed_plan_id":{"k":"str","d":null},"new_plan_id":{"k":"str","d":null},"author":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"reports":{"id":{"k":"str","d":{"$":"uuid"}},"coaching_id":{"k":"str","d":null},"student_id":{"k":"str","d":null},"period_start":{"k":"str","d":null},"period_end":{"k":"str","d":null},"is_absent":{"k":"bool","d":false},"badge":{"k":"str","d":"없음"},"rates":{"k":"json","d":[]},"subject_feedback":{"k":"json","d":[]},"summary":{"k":"str","d":null},"next_plan":{"k":"json","d":[]},"check_items":{"k":"json","d":[]},"published_at":{"k":"str","d":null},"sent_at":{"k":"str","d":null},"author":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}},"badges":{"k":"json","d":[]},"stats":{"k":"json","d":null},"read_at":{"k":"str","d":null}},"attendance":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"on_date":{"k":"str","d":null},"kind":{"k":"str","d":null},"reason":{"k":"str","d":null},"memo":{"k":"str","d":null},"at":{"k":"str","d":{"$":"now"}},"auto":{"k":"bool","d":false},"created_at":{"k":"str","d":{"$":"now"}},"expect_back":{"k":"str","d":null}},"checkin_secret":{"id":{"k":"num","d":1},"secret":{"k":"str","d":{"$":"raw","v":"md5(random()::text || clock_timestamp()::text)"}}},"schedule_requests":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"action":{"k":"str","d":null},"summary":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"checked_at":{"k":"str","d":null},"checked_by":{"k":"str","d":null}},"school_events":{"id":{"k":"str","d":{"$":"uuid"}},"school":{"k":"str","d":null},"kind":{"k":"str","d":null},"title":{"k":"str","d":null},"start_date":{"k":"str","d":null},"end_date":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"source":{"k":"str","d":"manual"}},"messages":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"sender":{"k":"str","d":null},"author":{"k":"str","d":null},"body":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"read_at":{"k":"str","d":null},"edited_at":{"k":"str","d":null},"deleted_at":{"k":"str","d":null}},"consult_presence":{"student_id":{"k":"str","d":null},"scheduled_on":{"k":"str","d":null},"editor":{"k":"str","d":null},"editor_name":{"k":"str","d":null},"seen_at":{"k":"str","d":{"$":"now"}}},"parent_accounts":{"family_id":{"k":"str","d":null},"email":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"push_subscriptions":{"endpoint":{"k":"str","d":null},"p256dh":{"k":"str","d":null},"auth":{"k":"str","d":null},"email":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"student_id":{"k":"str","d":null},"student_key":{"k":"str","d":""},"id":{"k":"str","d":null}},"push_queue":{"id":{"k":"str","d":null},"family_id":{"k":"str","d":null},"to_teachers":{"k":"bool","d":false},"title":{"k":"str","d":null},"body":{"k":"str","d":null},"url":{"k":"str","d":"./"},"created_at":{"k":"str","d":{"$":"now"}},"student_id":{"k":"str","d":null}},"push_config":{"key":{"k":"str","d":null},"value":{"k":"json","d":null}},"student_notices":{"key":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"devices":{"id":{"k":"str","d":null},"email":{"k":"str","d":null},"student_id":{"k":"str","d":null},"label":{"k":"str","d":null},"last_seen":{"k":"str","d":{"$":"now"}},"kick":{"k":"bool","d":false},"created_at":{"k":"str","d":{"$":"now"}}},"neis_config":{"id":{"k":"num","d":1},"api_key":{"k":"str","d":null},"office":{"k":"str","d":"P10"},"last_sync":{"k":"str","d":null},"last_result":{"k":"json","d":null}},"neis_schools":{"school":{"k":"str","d":null},"office":{"k":"str","d":null},"code":{"k":"str","d":null},"full_name":{"k":"str","d":null},"updated_at":{"k":"str","d":{"$":"now"}}},"extra_study":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"on_date":{"k":"str","d":{"$":"today"}},"subject":{"k":"str","d":null},"note":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"waitlist":{"id":{"k":"str","d":{"$":"uuid"}},"name":{"k":"str","d":null},"grade":{"k":"str","d":null},"school":{"k":"str","d":null},"student_phone":{"k":"str","d":null},"parent_phone":{"k":"str","d":null},"applied_on":{"k":"str","d":{"$":"today"}},"start_on":{"k":"str","d":null},"status":{"k":"str","d":"대기"},"memo":{"k":"str","d":null},"position":{"k":"num","d":0},"student_id":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}},"coins":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"on_date":{"k":"str","d":{"$":"today"}},"delta":{"k":"num","d":0},"reason":{"k":"str","d":null},"ref":{"k":"str","d":null},"note":{"k":"str","d":null},"by":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"prizes":{"id":{"k":"str","d":{"$":"uuid"}},"name":{"k":"str","d":null},"kind":{"k":"str","d":"간식"},"emoji":{"k":"str","d":"🎁"},"weight":{"k":"num","d":1},"stock":{"k":"num","d":0},"sort_order":{"k":"num","d":0},"created_at":{"k":"str","d":{"$":"now"}}},"lucky_log":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"on_date":{"k":"str","d":{"$":"today"}},"prize":{"k":"str","d":null},"given_at":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"honorees":{"id":{"k":"str","d":{"$":"uuid"}},"month":{"k":"str","d":null},"rank":{"k":"num","d":null},"student_id":{"k":"str","d":null},"name":{"k":"str","d":null},"minutes":{"k":"num","d":0},"created_at":{"k":"str","d":{"$":"now"}}},"requests":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"kind":{"k":"str","d":null},"on_date":{"k":"str","d":null},"start_time":{"k":"str","d":null},"end_time":{"k":"str","d":null},"reason":{"k":"str","d":null},"want":{"k":"str","d":null},"status":{"k":"str","d":"대기"},"override_id":{"k":"str","d":null},"decided_by":{"k":"str","d":null},"decided_at":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"prefs":{"student_id":{"k":"str","d":null},"theme":{"k":"str","d":"기본"},"updated_at":{"k":"str","d":{"$":"now"}}},"student_notes":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"kind":{"k":"str","d":"메모"},"body":{"k":"str","d":null},"target":{"k":"str","d":null},"result":{"k":"str","d":null},"on_date":{"k":"str","d":null},"author":{"k":"str","d":null},"created_at":{"k":"str","d":{"$":"now"}}},"lectures":{"id":{"k":"str","d":{"$":"uuid"}},"student_id":{"k":"str","d":null},"site":{"k":"str","d":null},"teacher":{"k":"str","d":null},"subject":{"k":"str","d":null},"subject_detail":{"k":"str","d":null},"title":{"k":"str","d":null},"total":{"k":"num","d":null},"target_date":{"k":"str","d":null},"status":{"k":"str","d":"수강"},"lessons":{"k":"json","d":{}},"created_at":{"k":"str","d":{"$":"now"}},"updated_at":{"k":"str","d":{"$":"now"}}}};
