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
  if (!id) throw new Error('OLD_SHEET_ID 에 기존 시트 주소의 ID 를 넣고 다시 실행하세요');
  return id;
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
  var old = SpreadsheetApp.openById(oldSheetId_());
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
    if (!sidOf[r.학생ID] || !M_DOW[r.요일]) return;
    var k = r.학생ID + '|' + r.요일, full = !!(r.몰입등원 || r.몰입하원 || r.학원목록);
    if (!pick[k] || full || !pick[k].full) pick[k] = { r: r, full: full };
  });
  var vac = {};
  Object.keys(conf).forEach(function (k) {
    var m = /^방학학원_(\d+)_(.)$/.exec(k);
    if (m && sidOf[m[1]] && conf[k] && conf[k] !== 'NONE') (vac[m[1]] = vac[m[1]] || []).push([M_DOW[m[2]], conf[k]]);
  });
  var coach = {};
  mRead_(old, '코칭시간').forEach(function (r) {
    if (!sidOf[r.학생ID] || r.상태 !== '확정' || !M_DOW[r.요일]) return;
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
    add(oid, { category: '코칭', title: '대면 코칭', weekday: M_DOW[c.요일], start_time: mTime_(c.시작), end_time: mTime_(c.끝), valid_from: today_(), term: term });
  });
  students.forEach(function (s) { s.coaching = !!coach[s.old_id]; });

  // 이번 달 출결 (동선)
  var month = today_().slice(0, 7), att = [];
  mRead_(old, '동선').forEach(function (r) {
    var d = String(r.날짜 || '').slice(0, 10), t = mTime_(r.시각);
    if (!sidOf[r.학생ID] || d.slice(0, 7) !== month || !t || ['등원', '외출', '복귀', '하원'].indexOf(r.종류) < 0) return;
    att.push({ id: mid_('att', [r.학생ID, d, t, r.종류].join('|')), student_id: sidOf[r.학생ID], on_date: d, kind: r.종류,
      reason: r.종류 === '외출' ? (r.내용 || null) : null, memo: r.내용 || null, at: new Date(d + 'T' + t + ':00+09:00').toISOString(),
      auto: /자동/.test(r.내용 || ''), created_at: now });
  });

  // 콩 · 코인 · 룰렛 · 월별 우수자
  var beans = [], coins = [], lucky = [], prizes = [], hon = [];
  mRead_(old, '콩').forEach(function (b) {
    if (!sidOf[b.학생ID] || String(b.지급) !== 'Y') return;
    beans.push({ id: mid_('bean', b.콩ID), student_id: sidOf[b.학생ID], on_date: String(b.날짜 || '').slice(0, 10), kind: '이전', ref: null, note: b.종류 || null, by: null, created_at: now });
  });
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

  // 쓰기 (한 번에)
  var ids = students.map(function (s) { return s.id; });
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    _tables = {};
    var me = { role: 'teacher' };
    applyOp_(me, { table: 'families', mode: 'upsert', keys: ['id'], rows: families });
    applyOp_(me, { table: 'family_private', mode: 'upsert', keys: ['family_id'], rows: fprivate });
    applyOp_(me, { table: 'students', mode: 'upsert', keys: ['id'], rows: students });
    applyOp_(me, { table: 'student_private', mode: 'upsert', keys: ['student_id'], rows: sprivate });
    var S = load_('schedules'); S.rows = S.rows.filter(function (r) { return ids.indexOf(r.student_id) < 0; }).concat(sched);
    applyOp_(me, { table: 'attendance', mode: 'upsert', keys: ['id'], rows: att });
    // 콩 · 코인 · 룰렛 기록은 다시 돌려도 겹치지 않게 (같은 id 는 바꿔 씀)
    applyOp_(me, { table: 'beans', mode: 'upsert', keys: ['id'], rows: beans });
    applyOp_(me, { table: 'coins', mode: 'upsert', keys: ['id'], rows: coins });
    applyOp_(me, { table: 'lucky_log', mode: 'upsert', keys: ['id'], rows: lucky });
    if (!load_('prizes').rows.length) applyOp_(me, { table: 'prizes', mode: 'upsert', keys: ['id'], rows: prizes });
    applyOp_(me, { table: 'honorees', mode: 'upsert', keys: ['id'], rows: hon });
    var list = ['families', 'family_private', 'students', 'student_private', 'schedules', 'attendance', 'beans', 'coins', 'lucky_log', 'prizes', 'honorees'];
    list.forEach(writeAll_);
    SpreadsheetApp.flush();
    bump_(list);
  } finally { lock.releaseLock(); }
  log.push('학생 ' + students.length + '명 (가족 ' + families.length + ') · 시간표 ' + sched.length + '줄 · 이번 달 출결 ' + att.length + '건');
  log.push('콩 ' + beans.length + '개 · 코인 기록 ' + coins.length + '줄 · 룰렛 당첨 ' + lucky.length + '건 · 상품 ' + prizes.length + '개 · 월별 우수자 ' + hon.length + '명');
  students.forEach(function (s) {
    log.push(s.name + ' ' + s.grade + ' · ' + (s.school || '학교 없음') + ' · 일정 ' + sched.filter(function (x) { return x.student_id === s.id; }).length +
      ' · ' + (s.coaching ? '코칭' : '코칭 안 함') + ' · 로그인 ' + (fprivate.filter(function (f) { return f.family_id === s.family_id; })[0].login_code || '없음'));
  });
  Logger.log(log.join('\n'));
  return log;
}
