// 토요일 출결 판정 (기존 앱 방식)
//  등원 예정 = 학생 기준 시각(sat_arrive, 없으면 08:00). 그 시각에 일정이 걸쳐 있으면 끝 + 이동 시간 (연달아 있으면 이어서)
//   이동 시간: 학교 끝 + 60분, 학원·기타 끝 + 20분
//  일정 중이거나 일정 끝나고 이동 시간 안이면 '미등원'으로 안 띄움 → 출결 칸에 '외출 · 학원명'
//  알림: 미등원 N분 / 외출 미복귀 N분 초과 / 지각 등원 N분
import { toMin, toTime, hm, today } from '../date.js';

export const SAT_BASE = '08:00';
// 출결(등원 코드 · 외출 · 복귀 · 하원)로 몰입 상태를 보는 날 — 시트 버전은 매일 (전엔 토요일만)
export const attDay = () => true;
// 운영 시간 (설정 → 관리 및 설정): 학기 · 방학 요일별 [시작, 끝] + 휴원일
export const DEFAULT_HOURS = {
  mode: '학기',
  학기: { 1: ['14:00', '23:00'], 2: ['14:00', '23:00'], 3: ['14:00', '23:00'], 4: ['14:00', '23:00'], 5: ['14:00', '23:00'], 6: ['08:00', '20:00'], 7: ['10:00', '18:00'] },
  방학: { 1: ['10:00', '23:00'], 2: ['10:00', '23:00'], 3: ['10:00', '23:00'], 4: ['10:00', '23:00'], 5: ['10:00', '23:00'], 6: ['10:00', '18:00'], 7: ['10:00', '18:00'] },
  off: [],
};
// 학원 운영 구분의 화면 이름: 안에서는 '방학'으로 저장하지만 학교별 방학(학사일정)과 헷갈리지 않게 '윈터/썸머스쿨'로 보여줌
export const modeLabel = (m) => (m === '방학' ? '윈터/썸머스쿨' : '학기');
// 식사 시간 (분): 평일 12~13시 · 18~19시, 토요일 12~13시 — 외출 복귀 계산 · 코칭 시간표에서 같이 씀
export const mealWins = (isoDay) => (isoDay <= 5 ? [[720, 780], [1080, 1140]] : [[720, 780]]);
let HOURS = DEFAULT_HOURS;
export const setHours = (h) => { HOURS = { ...DEFAULT_HOURS, ...(h || {}) }; };
// 지금 운영(학기 / 방학 = 윈터/썸머스쿨): 설정에 적어 둔 기간(schools) 안이면 자동으로 방학
//  기간을 한 번도 저장하지 않은 예전 설정은 손으로 고른 mode 그대로
export const modeOn = (h, date = today()) => (Array.isArray(h?.schools) ? (h.schools.some((p) => p.start <= date && date <= p.end) ? '방학' : '학기') : (h?.mode === '방학' ? '방학' : '학기'));
export const getHours = () => ({ ...HOURS, mode: modeOn(HOURS) });
export const hoursOf = (isoDay) => ((HOURS[modeOn(HOURS)] || DEFAULT_HOURS.학기)[isoDay] || DEFAULT_HOURS.학기[isoDay] || ['10:00', '23:00']);
// 학원 여는 요일 (설정에서 고름 · 기본 월~토). 안 여는 요일은 등원 체크를 받지 않고 지각도 안 따짐
export const openDays = () => (Array.isArray(HOURS.days) && HOURS.days.length ? HOURS.days.map(Number) : [1, 2, 3, 4, 5, 6]);
export const isOpenDay = (isoDay) => openDays().includes(Number(isoDay));
// 시간표 · 요일 고르기에 보이는 요일: 월~토는 항상, 일요일은 여는 날일 때만
export const weekDays = () => (isOpenDay(7) ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6]);
export const offDay = (date = today()) => (HOURS.off || []).find((o) => o.date === date) || null;
// 등원 기준 시각: 운영 시작 시각 · 학교 · 학원 일정이 걸리면 끝 + 이동 시간으로 밀림
//  토요일: 학기 중에는 설정의 기준 시각(기본 08:00), 윈터/썸머스쿨에는 자율(기준 없음 → null)
export const satBase = () => hm(HOURS.sat_arrive || SAT_BASE);
export const baseArrive = (student, isoDay) => (isoDay === 6 ? (modeOn(HOURS) === '방학' ? null : satBase()) : hoursOf(isoDay)[0]);
export const MOVE_MIN = 20;

export const SCHOOL_MOVE_MIN = 60;
const CATS = ['학원', '학교', '기타'];
const graceOf = (r) => (r.category === '학교' ? SCHOOL_MOVE_MIN : MOVE_MIN);
const blocksOf = (student, todaySched) => todaySched.filter((r) => r.student_id === student.id && CATS.includes(r.category))
  .map((r) => ({ r, s: toMin(r.start_time), e: toMin(r.end_time), g: graceOf(r) })).sort((a, b) => a.s - b.s);
export const blockName = (r) => (r.category === '학교' ? '학교' : r.title || r.category);

export function expectedArrival(student, todaySched, isoDay = 6) {
  // 학생이 그 요일 몰입관 등원 시각을 적어 뒀으면 그 시각 그대로 (지각 기준)
  const fixed = todaySched.find((r) => r.student_id === student.id && r.category === '등원');
  if (fixed) return toMin(fixed.start_time);
  const base = baseArrive(student, isoDay);
  if (base == null) return null;   // 자율 등원 (윈터/썸머스쿨 토요일)
  let t = toMin(base);
  for (const b of blocksOf(student, todaySched)) if (b.s <= t && b.e + b.g > t) t = Math.max(t, b.e + b.g);
  return t;
}
// 지금 들어 있는 일정(학원·학교·기타) — 끝난 뒤 이동 시간(학교 60분 · 학원 20분)까지 포함
//  → { r, name, end, moving } | null
export function nowBlock(student, todaySched, nowMin) {
  const hits = blocksOf(student, todaySched).filter((b) => b.s <= nowMin && nowMin < b.e + b.g);
  const hit = hits.find((b) => b.r.title === '결석') || hits.pop();   // 승인된 결석이 있으면 그게 우선
  return hit ? { r: hit.r, name: blockName(hit.r), end: hit.e, moving: nowMin >= hit.e } : null;
}

const mm = (n) => (n >= 60 ? `${Math.floor(n / 60)}시간${n % 60 ? ` ${n % 60}분` : ''}` : `${n}분`);
const firstAt = (rows, kind) => rows.find((r) => r.kind === kind);
const minOf = (iso) => { const d = new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); return d.getHours() * 60 + d.getMinutes(); };

// rows: 그 학생의 오늘 출결 (시간순) → { kind: 'late'|'expect'|'lateIn'|null, text }
export function satAlert(student, rows, todaySched, nowMin, isoDay = 6) {
  const exp = expectedArrival(student, todaySched, isoDay);
  const last = rows[rows.length - 1];
  if (!rows.length) {
    const nb = nowBlock(student, todaySched, nowMin);
    if (nb) return { kind: 'sched', text: nb.moving ? `${nb.name} 끝, 이동 중` : `${nb.name} ~${toTime(nb.end)}`, exp };
    if (exp == null) return { kind: 'expect', text: '자율 등원', exp };
    if (nowMin >= exp) return { kind: 'late', text: `등원 시각 ${mm(nowMin - exp)} 지남`, exp };
    return { kind: 'expect', text: `${toTime(exp)} 등원 예정`, exp };
  }
  if (last.kind === '외출' && last.expect_back) {
    const back = toMin(hm(last.expect_back));
    if (nowMin > back) return { kind: 'late', text: `미복귀 ${mm(nowMin - back)} 초과`, exp };
    return { kind: 'expect', text: `${hm(last.expect_back)} 복귀 예정`, exp };
  }
  const inRow = firstAt(rows, '등원');
  if (inRow && exp != null) { const late = minOf(inRow.at) - exp; if (late > 0) return { kind: 'lateIn', text: `지각 등원 ${mm(late)}`, exp }; }
  return { kind: null, text: '', exp };
}

// 토요일 외출 정보 (선생님·학부모 공용): 어디(학원명 · 식사 · 기타) + 복귀 예정 시각
//  att = 마지막 출결 기록. 기록이 없고 일정 중이면 일정 기준(끝 + 이동 시간), 외출 기록이면 학생이 고른 사유·복귀 예정
//  → { name, back: 'HH:MM' | '', moving } | null
export function outInfo(student, att, todaySched, nowMin) {
  const nb = nowBlock(student, todaySched, nowMin);
  const backOf = (b) => toTime(b.end + (b.r.category === '학교' ? SCHOOL_MOVE_MIN : MOVE_MIN));
  if (!att) return nb ? { name: nb.name, back: backOf(nb), moving: nb.moving } : null;
  if (att.kind !== '외출') return null;
  const name = att.reason === '학원' ? (nb && nb.r.category === '학원' ? nb.name : '학원') : att.reason || '외출';
  const back = att.expect_back ? hm(att.expect_back) : nb ? backOf(nb) : '';
  return { name, back, moving: false };
}

// 운영 시간 밖 = 하원 표시 (스톱워치 기록은 그대로, '몰입 중'만 안 띄움)
//  주중(월~금) 23:00 이후 ~ 다음 날 06:00 · 매일 00:00~06:00. 토요일은 20:00 자동 하원(출결 기록)으로 처리
export const CLOSE_WEEKDAY = 23 * 60, OPEN_MIN = 6 * 60;
export const isClosedNow = (isoDay, nowMin) => !isOpenDay(isoDay) || nowMin < OPEN_MIN || nowMin >= toMin(hoursOf(isoDay)[1]) || !!offDay();
