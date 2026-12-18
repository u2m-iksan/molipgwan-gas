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
