// 일정 · 코칭 시간 · 설정
import { sb } from '../sb.js';
import { today, addDays, mondayOf, toMin, toTime, hm, isoDow } from '../date.js';
import { getHours, mealWins } from './att-rules.js';

function check(res) { if (res.error) throw res.error; return res.data; }

/* ---------- 코칭 설정 ---------- */
// 학기 · 방학을 따로 둠. 지금 어느 쪽인지는 설정 → 운영 시간의 '지금 운영'(학기 / 방학)
//  학기: 주 1회 '대면 코칭' / 방학: 주 2회 '플랜 코칭' + '점검 코칭'
export const COACH_DEFAULT = { days: [1, 4], start: '19:00', end: '23:00', minutes: 30 };
export const COACH_VAC_DEFAULT = { days: [1, 2, 3, 4, 5], start: '14:00', end: '22:00', minutes: 30 };
export const coachMode = () => (getHours().mode === '방학' ? '방학' : '학기');
export const COACH_TYPES = { 학기: [''], 방학: ['플랜', '점검'] };
export const coachTitle = (type) => (type ? `${type} 코칭` : '대면 코칭');
export const coachTermOf = (r) => r.term || '학기';
export const coachTypeOf = (r) => (coachTermOf(r) === '방학' ? (r.title === '점검 코칭' ? '점검' : '플랜') : '');
// 일반 화면(시간표 · 오늘 일정)에 넘길 때: 지금 운영 중인 쪽 코칭만 남김
export const coachView = (rows) => rows.filter((r) => r.category !== '코칭' || coachTermOf(r) === coachMode())
  .map((r) => (r.category === '코칭' && r.term ? { ...r, term: null } : r));

async function coachRaw() { return check(await sb.from('app_settings').select('value').eq('key', 'coaching').maybeSingle())?.value || {}; }
export async function getCoachConfig(term = coachMode()) {
  const raw = await coachRaw(), { vac, ...sem } = raw;
  const c = term === '방학' ? { ...COACH_VAC_DEFAULT, ...(vac || {}) } : { ...COACH_DEFAULT, ...sem };
  return { ...c, days: (c.days || []).filter((d) => d >= 1 && d <= 6) };
}
export async function saveCoachConfig(cfg, term = coachMode()) {
  const raw = await coachRaw(), { vac, ...sem } = raw;
  const value = term === '방학' ? { ...sem, vac: cfg } : { ...cfg, ...(vac ? { vac } : {}) };
  check(await sb.from('app_settings').upsert({ key: 'coaching', value, updated_at: new Date().toISOString() }));
}
// 설정으로 만들어지는 시작 시각 목록: ['19:00','19:30',…]
//  weekday를 주면 그 요일의 식사 시간에 걸리는 타임은 뺌 (식사 시간에는 코칭을 하지 않음)
export const mealOf = (weekday, t, minutes) => mealWins(weekday).find(([s, e]) => toMin(t) < e && toMin(t) + minutes > s) || null;
export function slotTimes(cfg, weekday = null) {
  const out = [];
  for (let m = toMin(cfg.start); m + cfg.minutes <= toMin(cfg.end); m += cfg.minutes) out.push(toTime(m));
  return weekday ? out.filter((t) => !mealOf(weekday, t, cfg.minutes)) : out;
}

/* ---------- 기간 ---------- */
// 오늘 기준으로 아직 유효한 일정만
const activeFilter = (q) => q.or(`valid_to.is.null,valid_to.gte.${today()}`);

export function periodLabel(row) {
  if (!row.valid_to) return row.valid_from > today() ? `${row.valid_from.slice(5).replace('-', '/')}부터` : '계속';
  const from = row.valid_from.slice(5).replace('-', '/'), to = row.valid_to.slice(5).replace('-', '/');
  if (row.valid_from === mondayOf(row.valid_from) && row.valid_to === addDays(row.valid_from, 6)) {
    return row.valid_from === mondayOf(today()) ? '이번 주만' : `${from} 주만`;
  }
  return `${from}~${to}`;
}

/* ---------- 학생 일정 ---------- */
export async function loadStudentSchedules(studentId) {
  const [rows, ovs] = await Promise.all([
    // 지난 4주도 볼 수 있게 (끝난 일정 · 휴강 · 보강까지)
    sb.from('schedules').select('*').eq('student_id', studentId).or(`valid_to.is.null,valid_to.gte.${addDays(mondayOf(today()), -28)}`).order('weekday').order('start_time').then(check),
    loadOverrides([studentId], addDays(mondayOf(today()), -28)),
  ]);
  return applyOverrides(coachView(rows), ovs);
}

/* ---------- 휴강, 보강 (SQL 29, schedule_overrides) ---------- */
// 휴강 = action '취소' (schedule_id · 날짜) / 보강 = action '추가' (그날 하루 학원)
export async function loadOverrides(studentIds, from) {
  if (!studentIds.length) return [];
  let q = sb.from('schedule_overrides').select('*').in('student_id', studentIds).in('action', ['취소', '추가']);
  if (from) q = q.gte('on_date', from);
  const r = await q;
  return r.error ? [] : r.data || [];   // SQL 29 전이어도 시간표는 그대로
}
// 일정 목록에 휴강 표시(rows.offAt) + 보강을 그날 하루짜리 일정으로 끼워 넣기 (makeup: true)
export function applyOverrides(rows, ovs) {
  const offs = new Map();
  for (const o of ovs || []) {
    if (o.action === '취소' && o.schedule_id) offs.set(`${o.schedule_id}|${o.on_date}`, o.id);
    if (o.action === '추가' && o.start_time && o.end_time) rows.push({
      id: 'ov:' + o.id, ov_id: o.id, student_id: o.student_id, category: o.category || '학원', title: o.title || '보강',
      subject: o.subject ?? null, subject_detail: o.subject_detail ?? null, weekday: isoDow(o.on_date),
      start_time: o.start_time, end_time: o.end_time, valid_from: o.on_date, valid_to: o.on_date, term: null, makeup: true,
    });
  }
  // 각 일정에 휴강 날짜 붙이기 (목록을 걸러도 따라감)
  for (const r of rows) {
    if (r.makeup) continue;
    const ds = (ovs || []).filter((o) => o.action === '취소' && o.schedule_id === r.id).map((o) => o.on_date);
    r._off = ds.length ? new Set(ds) : null;
  }
  rows.offs = offs;
  rows.offAt = (id, d) => offs.has(`${id}|${d}`);
  return rows;
}
// 휴강: 같은 요일로 date 부터 until 까지 (그 일정이 유효한 날만)
export async function addOffs(row, date, until) {
  const out = [];
  for (let d = date; d <= until; d = addDays(d, 7)) {
    if (row.valid_from <= d && (!row.valid_to || row.valid_to >= d)) out.push({ student_id: row.student_id, schedule_id: row.id, on_date: d, action: '취소', category: row.category, title: row.title });
  }
  if (!out.length) return 0;
  // 이미 휴강인 날은 빼고 넣기 (upsert 는 부분 고유 인덱스와 안 맞아서 안 씀)
  const have = check(await sb.from('schedule_overrides').select('on_date').eq('schedule_id', row.id).eq('action', '취소').in('on_date', out.map((o) => o.on_date)));
  const fresh = out.filter((o) => !have.some((h) => h.on_date === o.on_date));
  if (fresh.length) check(await sb.from('schedule_overrides').insert(fresh));
  return out.length;
}
export async function removeOverride(id) { check(await sb.from('schedule_overrides').delete().eq('id', id)); }
// 보강: 날짜 하나 또는 여러 날 (기간 · 요일 반복 → 날마다 하루짜리로 저장, 기본 시간표는 그대로)
export async function addMakeup({ student_id, date, dates, title, subject = null, subject_detail = null, start, end }) {
  const rows = (dates || [date]).map((d) => ({ student_id, on_date: d, action: '추가', category: '학원', title, start_time: start, end_time: end }));
  let r = await sb.from('schedule_overrides').insert(rows.map((x) => ({ ...x, subject, subject_detail })));
  // SQL 29 전(과목 칸 없음)이어도 보강은 저장
  if (r.error && /subject/.test(r.error.message || '')) r = await sb.from('schedule_overrides').insert(rows);
  check(r);
}
// 기타 일정 (병원 · 학교 행사 등): 날짜 하나 또는 여러 날
export async function addOneDay({ student_id, date, dates, title, start, end }) {
  check(await sb.from('schedule_overrides').insert((dates || [date]).map((d) => ({ student_id, on_date: d, action: '추가', category: '기타', title, start_time: start, end_time: end }))));
}
// 같이 잡은 보강 · 일정 묶음 (같은 이름 · 시간 · 오늘 이후) 한꺼번에 취소
export async function removeOverrides(ids) {
  if (ids.length) check(await sb.from('schedule_overrides').delete().in('id', ids));
}
// 하루치 일정에 휴강 · 보강 반영 (전체 현황 · 출결용): rows 는 그날 요일 일정
export async function todayWithOverrides(rows, date) {
  const ids = [...new Set(rows.map((r) => r.student_id))];
  const r = await sb.from('schedule_overrides').select('*').eq('on_date', date).in('action', ['취소', '추가']);
  if (r.error) return rows;
  const offs = new Set(r.data.filter((o) => o.action === '취소').map((o) => o.schedule_id));
  const adds = r.data.filter((o) => o.action === '추가' && o.start_time && o.end_time).map((o) => ({
    id: 'ov:' + o.id, student_id: o.student_id, category: o.category || '학원', title: o.title || '보강', weekday: isoDow(date),
    start_time: o.start_time, end_time: o.end_time, valid_from: date, valid_to: date, term: null, makeup: true,
  }));
  void ids;
  return [...rows.filter((x) => !offs.has(x.id)), ...adds];
}

// 같은 내용·같은 기간의 요일별 행을 하나로 묶어서 보여주기
export function groupSchedules(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = [r.category, r.title, r.subject ?? '', r.subject_detail ?? '', r.term ?? '', hm(r.start_time), hm(r.end_time), r.valid_from, r.valid_to].join('|');
    if (!map.has(k)) map.set(k, { ...r, ids: [], weekdays: [] });
    const g = map.get(k); g.ids.push(r.id); g.weekdays.push(r.weekday);
  }
  return [...map.values()].sort((a, b) => a.weekdays[0] - b.weekdays[0] || hm(a.start_time).localeCompare(hm(b.start_time)));
}

// period: 'always' | 'week' | 'range'
export async function addSchedule({ student_id, category, title, weekdays, start, end, period, from, to, subject = null, subject_detail = null, term = null }) {
  let valid_from = today(), valid_to = null;
  if (period === 'week') { valid_from = mondayOf(today()); valid_to = addDays(valid_from, 6); }
  if (period === 'range') { valid_from = from; valid_to = to; }
  const rows = weekdays.map((weekday) => ({
    student_id, category, title: title.trim(), weekday, start_time: start, end_time: end, valid_from, valid_to,
    ...(subject != null ? { subject } : {}), ...(subject_detail ? { subject_detail } : {}), ...(term ? { term } : {}),
  }));
  check(await sb.from('schedules').insert(rows));
}

// 일정 끝내기: 오늘 이전에 시작한 건 어제까지로 닫아서 기록 보존, 아직 시작 안 한 건 삭제
export async function endSchedule(group) {
  const t = today();
  if (group.valid_from >= t) check(await sb.from('schedules').delete().in('id', group.ids));
  else check(await sb.from('schedules').update({ valid_to: addDays(t, -1) }).in('id', group.ids));
}

/* ---------- 코칭 시간 ---------- */
// 모든 학생의 현재 코칭 배정: Map(studentId → {id, weekday, start_time, end_time, valid_from})
//  방학에는 한 학생에게 둘(플랜 · 점검)이라, 여기서는 플랜 코칭을 대표로 돌려줌. 전부 필요하면 loadCoachingRows
export async function loadCoachingSlots(term = coachMode()) {
  const map = new Map();
  for (const r of await loadCoachingRows(term)) { const prev = map.get(r.student_id); if (!prev || coachTypeOf(r) !== '점검') map.set(r.student_id, r); }
  return map;
}
// 그 운영(학기 / 방학)의 현재 코칭 배정 전부: 학생 · 종류별로 가장 최근 것 하나씩
export async function loadCoachingRows(term = coachMode()) {
  const rows = check(await activeFilter(sb.from('schedules').select('*').eq('category', '코칭')).lte('valid_from', today()))
    .filter((r) => coachTermOf(r) === term);
  const by = new Map();
  for (const r of rows) { const k = `${r.student_id}|${coachTypeOf(r)}`, prev = by.get(k); if (!prev || r.valid_from > prev.valid_from) by.set(k, r); }
  return [...by.values()];
}

// 그 주에만 옮긴 코칭(보강 · 승인된 코칭 변경): Map(코칭 row id → { weekday, start_time, end_time, moved, ids })
//  어느 코칭을 옮긴 것인지는 같이 만든 '취소' 기록으로 앎 (없으면 그 학생의 첫 코칭)
export async function loadCoachMoves(rows, mon) {
  const end = addDays(mon, 6);
  const mine = (await loadOverrides([...new Set(rows.map((r) => r.student_id))], mon).catch(() => [])).filter((o) => o.category === '코칭' && o.on_date <= end);
  const out = new Map();
  for (const o of mine.filter((x) => x.action === '추가')) {
    const off = mine.find((x) => x.action === '취소' && x.student_id === o.student_id && x.note && x.note === o.note);
    const row = (off && rows.find((r) => r.id === off.schedule_id)) || rows.find((r) => r.student_id === o.student_id);
    if (!row) continue;
    out.set(row.id, { weekday: isoDow(o.on_date), start_time: o.start_time, end_time: o.end_time, moved: true, ids: [...(out.get(row.id)?.ids || []), o.id, ...(off ? [off.id] : [])] });
  }
  // 옮길 시간 없이 쉬기만 한 코칭 = 보강으로 돌려 두고 시간은 아직 안 정함
  for (const o of mine.filter((x) => x.action === '취소' && x.schedule_id)) {
    const row = rows.find((r) => r.id === o.schedule_id);
    if (row && !out.has(row.id)) out.set(row.id, { off: true, ids: [o.id] });
  }
  return out;
}
// 이번 주만 보강: 그 주 원래 코칭은 쉬고(취소) 고른 날짜 · 시간에 하루짜리 코칭 추가. 매주 코칭 시간은 그대로
//  slot = { date, start } 또는 'off'(이번 주 코칭만 빼 두고 시간은 나중에) 또는 null(보강 취소 → 원래 시간으로) · prev = 이미 있던 보강 (loadCoachMoves 의 값)
export async function setCoachMakeup(row, mon, slot, minutes, prev = null) {
  if (slot) {
    const base = { student_id: row.student_id, category: '코칭', title: row.title || '대면 코칭', note: `mk:${row.id}:${mon}:${Date.now()}`, created_at: new Date().toISOString() };
    check(await sb.from('schedule_overrides').insert([
      { ...base, schedule_id: row.id, on_date: addDays(mon, row.weekday - 1), action: '취소' },
      ...(slot === 'off' ? [] : [{ ...base, on_date: slot.date, action: '추가', start_time: slot.start, end_time: toTime(toMin(slot.start) + minutes) }])]));
  }
  if (prev?.ids?.length) await removeOverrides(prev.ids);
}

// 학생들의 학교·학원 일정 (코칭 시간과 겹침 확인용)
export async function loadAllFixedSchedules() {
  return check(await activeFilter(sb.from('schedules').select('student_id,weekday,start_time,end_time,title,category,valid_from,term'))
    .neq('category', '코칭').neq('category', '등원').lte('valid_from', today()));
}

// 코칭 타임 배정·변경·해제 (적용일부터). slot = {weekday, start} 또는 null(해제)
//  opt.term: 학기 / 방학 (기본 = 지금 운영) · opt.type: 방학의 '플랜' / '점검'
export async function setCoachingSlot(studentId, slot, cfg, opt = {}) {
  const t = today(), term = opt.term || coachMode(), type = term === '방학' ? (opt.type || '플랜') : '';
  const current = check(await activeFilter(sb.from('schedules').select('id,valid_from,term,title')
    .eq('student_id', studentId).eq('category', '코칭'))).filter((r) => coachTermOf(r) === term && coachTypeOf(r) === type);
  const future = current.filter((r) => r.valid_from >= t).map((r) => r.id);
  const past = current.filter((r) => r.valid_from < t).map((r) => r.id);
  if (future.length) check(await sb.from('schedules').delete().in('id', future));
  if (past.length) check(await sb.from('schedules').update({ valid_to: addDays(t, -1) }).in('id', past));
  if (slot) {
    check(await sb.from('schedules').insert({
      student_id: studentId, category: '코칭', title: coachTitle(type), term, weekday: slot.weekday,
      start_time: slot.start, end_time: toTime(toMin(slot.start) + cfg.minutes), valid_from: t, valid_to: null,
    }));
  }
}

/* ---------- 학원 일정 변경 알림 (학생이 바꾸면 바로 반영 + 선생님 확인 목록) ---------- */
export async function logScheduleRequest(student_id, action, summary) {
  check(await sb.from('schedule_requests').insert({ student_id, action, summary }));
  import('../push.js').then((m) => m.kickPush()).catch(() => {});   // 선생님 폰 알림 바로 (SQL 31)
}
export async function loadOpenRequests() {
  return check(await sb.from('schedule_requests').select('*').is('checked_at', null).order('created_at'));
}
export async function checkRequests(ids, by) {
  check(await sb.from('schedule_requests').update({ checked_at: new Date().toISOString(), checked_by: by }).in('id', ids));
}

/* ---------- 교시 시간표 (전자칠판) — 기존 앱과 같은 표, 설정 탭에서 수정 ---------- */
export const DEFAULT_PERIODS = [
  ['1교시', '08:00', '08:50'], ['2교시', '09:00', '09:50'], ['3교시', '10:00', '11:00'], ['4교시', '11:10', '12:00'],
  ['점심시간', '12:00', '13:00'], ['5교시', '13:00', '14:00'], ['6교시', '14:10', '15:20'], ['7교시', '15:30', '16:40'],
  ['8교시', '16:50', '18:00'], ['저녁시간', '18:00', '19:00'], ['9교시', '19:00', '19:50'], ['10교시', '20:00', '21:00'],
  ['11교시', '21:10', '22:00'], ['12교시', '22:10', '23:00'],
].map(([label, start, end]) => ({ label, start, end }));
export async function getPeriods() {
  const r = check(await sb.from('app_settings').select('value').eq('key', 'periods').maybeSingle());
  return Array.isArray(r?.value) && r.value.length ? r.value : DEFAULT_PERIODS;
}
export async function savePeriods(list) {
  check(await sb.from('app_settings').upsert({ key: 'periods', value: list }));
}

/* ---------- 학기 / 방학 ---------- */
// 일정 적용 시기(term): null = 항상 / '학기' / '방학'. 학생 학교의 방학 일정(설정 탭 학사일정)으로 그날이 방학인지 판단
let evCache = null;
export function loadVacations(force = false) {
  // 방학 + '방학 중 등교일'(겨울·봄방학을 하나로 이었을 때 사이 등교일 — 시간표에 '학교'만 작게)
  if (!evCache || force) evCache = sb.from('school_events').select('school,kind,title,start_date,end_date')
    .in('kind', ['방학', '기타']).then(check).then((r) => r.filter((e) => e.kind === '방학' || e.title === SCHOOL_DAY)).catch(() => []);
  return evCache;
}
export const SCHOOL_DAY = '방학 중 등교일';
export const isVacation = (school, date, evs) => !!school && (evs || []).some((e) => e.kind === '방학' && e.school === school && e.start_date <= date && e.end_date >= date);
// 방학으로 묶였지만 실제로는 학교 가는 날 (주중만)
export const isSchoolDay = (school, date, evs) => !!school && isoDow(date) <= 5
  && (evs || []).some((e) => e.title === SCHOOL_DAY && e.school === school && e.start_date <= date && e.end_date >= date);
// 그날의 시기 판정 함수: date → '방학' | '학기'
// 방학 사이: 겨울방학과 봄방학이 나뉜 학교의 그 사이 등교 기간. 학기 · 방학과 별개의 세 번째 시기(term '사이')
//  기간 = '방학 중 등교일'로 적힌 구간 + 방학과 방학 사이가 31일 이하로 떨어진 구간
export const GAP = '사이', GAP_LABEL = '방학 사이', ARRIVE = '등원';   // ARRIVE: 그 기간 몰입관 등원 시각을 적어 두는 일정 종류
const dayGap = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
export function gapRanges(school, evs) {
  if (!school) return [];
  const mine = (evs || []).filter((e) => e.school === school);
  const out = mine.filter((e) => e.title === SCHOOL_DAY).map((e) => ({ start: e.start_date, end: e.end_date }));
  const vac = mine.filter((e) => e.kind === '방학').sort((a, b) => (a.start_date < b.start_date ? -1 : 1));
  for (let i = 1; i < vac.length; i++) {
    const a = addDays(vac[i - 1].end_date, 1), b = addDays(vac[i].start_date, -1);
    if (a <= b && dayGap(a, b) < 31 && !out.some((g) => g.start <= b && a <= g.end)) out.push({ start: a, end: b });
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : 1));
}
export const inGap = (school, date, evs) => gapRanges(school, evs).some((g) => g.start <= date && date <= g.end);
export const nextGap = (school, evs, t = today()) => gapRanges(school, evs).find((g) => g.end >= t) || null;
export const termLabel = (t) => (t === GAP ? GAP_LABEL : t === '학기' ? '학기 중' : t === '방학' ? '방학 중' : '');
export const termFn = (school, evs) => (date) => (inGap(school, date, evs) ? GAP : isVacation(school, date, evs) ? '방학' : '학기');
//  방학 사이에는 학교 일정(학기용으로 적은 것 포함)이 다시 보임
export const termOk = (r, term) => !r.term || r.term === term || (term === GAP && r.category === '학교' && r.term === '학기');
// 일정 목록에 시기 판정 붙이기 (시간표 · 학원 숙제 날짜 계산에서 사용)
export function withTerm(rows, school, evs) { rows.termAt = termFn(school, evs); rows.schoolAt = (d) => isoDow(d) <= 5 && inGap(school, d, evs); rows.gap = nextGap(school, evs); return rows; }

/* ---------- 요일별 하교 시각 · 몰입관 등원 시각 ---------- */
// 하교 = '학교' 일정의 끝 시각 · 등원 = '등원' 일정(그 시각이 지각 기준). term: 학생 학교 기준 '학기' | '방학'
const liveOn = (r, t) => r.valid_from <= t && (!r.valid_to || r.valid_to >= t);
export function dayTimes(rows, term, t = today()) {
  const out = {};
  for (const d of [1, 2, 3, 4, 5, 6]) {
    const sc = term === '학기' ? rows.filter((r) => r.category === '학교' && r.weekday === d && !r.makeup && liveOn(r, t) && termOk(r, term)).sort((a, b) => (a.end_time < b.end_time ? 1 : -1))[0] : null;
    const ar = rows.find((r) => r.category === ARRIVE && r.weekday === d && liveOn(r, t) && r.term === term);
    out[d] = { out: sc ? hm(sc.end_time) : '', in: ar ? hm(ar.start_time) : '', sc, ar };
  }
  return out;
}
// want: { 1: { out: '16:30', in: '17:30' }, ... } — 바뀐 요일만 고침 (지난 기록은 어제까지로 닫아 보존)
export async function saveDayTimes(studentId, term, cur, want) {
  const t = today(), ins = [], del = [], close = [];
  const end = (r) => (r.valid_from >= t ? del : close).push(r.id);
  for (const d of Object.keys(want).map(Number)) {
    const c = cur[d] || {}, w = want[d];
    if (term === '학기' && (w.out || '') !== (c.out || '')) {
      if (c.sc) end(c.sc);
      if (w.out) ins.push({ student_id: studentId, category: '학교', title: '학교', weekday: d, start_time: c.sc ? hm(c.sc.start_time) : (w.out > '08:30' ? '08:30' : '08:00'), end_time: w.out, valid_from: t, valid_to: null, term: '학기' });
    }
    if ((w.in || '') !== (c.in || '')) {
      if (c.ar) end(c.ar);
      if (w.in) ins.push({ student_id: studentId, category: ARRIVE, title: '몰입관 등원', weekday: d, start_time: w.in, end_time: w.in, valid_from: t, valid_to: null, term });
    }
  }
  if (del.length) check(await sb.from('schedules').delete().in('id', del));
  if (close.length) check(await sb.from('schedules').update({ valid_to: addDays(t, -1) }).in('id', close));
  if (ins.length) check(await sb.from('schedules').insert(ins));
  return ins.length + del.length + close.length;
}

/* ---------- 방학 사이 시간표 (등원 시각 + 그 기간 학원) ---------- */
// 그 학생이 제출했는지 = '등원' 일정(term 사이)이 있는지
export const gapArrivals = (rows) => (rows || []).filter((r) => r.category === ARRIVE && r.term === GAP && (!r.valid_to || r.valid_to >= today()));
// 제출: 평일 · 토요일 등원 시각 저장 + 학원 일정을 학기 / 방학 것에서 복사(copy: '학기' | '방학' | null)
export async function saveGapPlan(studentId, { weekday, saturday, copy }) {
  const all = check(await sb.from('schedules').select('*').eq('student_id', studentId));
  const t = today(), live = (r) => !r.valid_to || r.valid_to >= t;
  const old = all.filter((r) => r.term === GAP && live(r) && (r.category === ARRIVE || copy)).map((r) => r.id);
  if (old.length) check(await sb.from('schedules').delete().in('id', old));
  const base = { student_id: studentId, term: GAP, valid_from: t, valid_to: null };
  const rows = [1, 2, 3, 4, 5].map((d) => ({ ...base, category: ARRIVE, title: '몰입관 등원', weekday: d, start_time: weekday, end_time: weekday }));
  if (saturday) rows.push({ ...base, category: ARRIVE, title: '몰입관 등원', weekday: 6, start_time: saturday, end_time: saturday });
  if (copy) for (const r of all.filter((r) => live(r) && r.term === copy && (r.category === '학원' || r.category === '기타'))) {
    rows.push({ ...base, category: r.category, title: r.title, weekday: r.weekday, start_time: r.start_time, end_time: r.end_time,
      ...(r.subject ? { subject: r.subject } : {}), ...(r.subject_detail ? { subject_detail: r.subject_detail } : {}) });
  }
  check(await sb.from('schedules').insert(rows));
}
// 선생님 알림용: 방학 사이가 2주 안으로 다가왔는데(또는 진행 중) 아직 제출하지 않은 재원생
export async function loadGapMissing(within = 14) {
  const [students, evs, arr] = await Promise.all([
    sb.from('students').select('id,name,grade,school,status').eq('status', '재원').then(check),
    loadVacations(), sb.from('schedules').select('student_id,category,term,valid_to').eq('category', ARRIVE).then(check)]);
  const has = new Set(gapArrivals(arr).map((r) => r.student_id)), lim = addDays(today(), within);
  return students.map((s) => ({ s, gap: nextGap(s.school, evs) })).filter((x) => x.gap && x.gap.start <= lim && !has.has(x.s.id))
    .map((x) => ({ id: x.s.id, name: x.s.name, grade: x.s.grade, gap: x.gap }));
}
