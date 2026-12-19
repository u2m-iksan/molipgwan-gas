// 전체 현황(상황판) 데이터 + 색 판정
//  "일" = 일요일 제외. 최근 2일 = 오늘을 빼고 거슬러 올라간 일요일 아닌 2일
//  빨강: 진행 중 계획 없음(또는 기간 지남) / 스톱워치 2일 미사용 / 진행률 2일 미입력
//  주황: 계획은 있으나 최근 2일 순공 합계 2시간 미만
//  초록: 그 외
import { sb } from '../sb.js';
import { today, addDays, isoDow } from '../date.js';
import { settleStale } from './student.js';
import { satAlert, nowBlock, outInfo, isClosedNow, attDay } from './att-rules.js';
import { loadVacations, isVacation, termFn, termOk, todayWithOverrides, coachView } from './schedules.js';

const check = (r) => { if (r.error) throw r.error; return r.data || []; };
export const ORANGE_SEC = 2 * 3600;

export function lastDays(n = 2, from = today()) {
  const out = []; let d = from;
  while (out.length < n) { d = addDays(d, -1); if (isoDow(d) !== 7) out.push(d); }
  return out;   // 최근 날짜부터
}

export async function loadOverview() {
  const t = today(), win = lastDays(2), from = win[win.length - 1];
  const [students, plans, sessions, att] = await Promise.all([
    sb.from('students').select('id,name,grade,school,seat_no,status,sat_arrive').eq('status', '재원').then(check),
    sb.from('plans').select('id,student_id,start_date,due_date,status').neq('status', '마감').then(check),
    sb.from('study_sessions').select('id,student_id,subject,started_at,ended_at,paused_at,pause_seconds,net_seconds,checked_net,study_date').gte('study_date', from).then(check),
    sb.from('attendance').select('*').eq('on_date', t).order('at').then(check).catch(() => []),
  ]);
  const vac = attDay(t) ? await loadVacations() : [];
  const school = new Map(students.map((s) => [s.id, s.school]));
  const sched = attDay(t) ? await sb.from('schedules').select('id,student_id,category,title,weekday,start_time,end_time,valid_from,valid_to,term')
    .eq('weekday', isoDow(t)).then(check).then(coachView).then((r) => todayWithOverrides(r, t)).then((r) => r.filter((x) => x.valid_from <= t && (!x.valid_to || x.valid_to >= t) && termOk(x, termFn(school.get(x.student_id), vac)(t)))).catch(() => []) : [];
  const sessions2 = await settleStale(sessions);   // 2시간 무응답 세션 정리
  sessions.splice(0, sessions.length, ...sessions2);
  const items = plans.length ? check(await sb.from('plan_items').select('id,plan_id,academy').in('plan_id', plans.map((p) => p.id))) : [];
  const prog = items.length ? check(await sb.from('plan_progress').select('item_id,on_date').in('item_id', items.map((i) => i.id)).gte('on_date', from)) : [];
  return { students, plans, items, prog, sessions, att, win, t, sched };
}

// 알림 종: 예정 시각보다 20분 넘게 안 온 학생 (일정 중 · 승인된 결석 · 마감 뒤 · 휴원일은 빠짐)
export const LATE_MIN = 20;
export async function loadLate(min = LATE_MIN) {
  const at = Date.now(), n = new Date(new Date(at).toLocaleString('en-US', { timeZone: 'Asia/Seoul' })), nowMin = n.getHours() * 60 + n.getMinutes();
  if (n.getDay() === 0) return [];   // 일요일은 운영하지 않음
  return judge(await loadOverview(), at)
    .filter((s) => !s.closed && !s.att && s.alert?.kind === 'late' && nowMin - s.alert.exp >= min)
    .map((s) => ({ id: s.id, name: s.name, grade: s.grade, exp: s.alert.exp, late: nowMin - s.alert.exp }))
    .sort((a, b) => b.late - a.late);
}

const elapsed = (s, at) => {
  const end = s.paused_at ? new Date(s.paused_at).getTime() : at;
  return Math.max(0, Math.floor((end - new Date(s.started_at).getTime()) / 1000) - (s.pause_seconds || 0));
};

// 몰입 중 판정: 평일은 스톱워치 진행 중 / 토요일은 등원(복귀 포함) 상태면 몰입 중
export const satIn = (att) => !!att && (att.kind === '등원' || att.kind === '복귀');
export const isImmersed = (date, active, att) => (attDay(date) ? satIn(att) : !!active && !active.paused_at);

// 학생별 상태: { color, reasons[], todaySec, active, att, on }
export function judge(d, at = Date.now()) {
  const planBy = new Map(d.plans.map((p) => [p.student_id, p]));
  return d.students.map((s) => {
    const plan = planBy.get(s.id) || null;
    const ses = d.sessions.filter((x) => x.student_id === s.id);
    const winSes = ses.filter((x) => d.win.includes(x.study_date));
    const winSec = winSes.reduce((a, x) => a + (x.net_seconds || 0), 0);
    const todaySes = ses.filter((x) => x.study_date === d.t);
    const active = todaySes.find((x) => !x.ended_at) || null;
    const todaySec = todaySes.filter((x) => x.ended_at).reduce((a, x) => a + (x.net_seconds || 0), 0) + (active ? elapsed(active, at) : 0);
    const rows = d.att.filter((a) => a.student_id === s.id);
    const att = rows.length ? rows[rows.length - 1] : null;
    const n = new Date(new Date(at).toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const nowMin = n.getHours() * 60 + n.getMinutes();
    const alert = attDay(d.t) ? satAlert(s, rows, d.sched, nowMin, isoDow(d.t)) : null;
    // 토요일: 지금 학원·학교·기타 일정 중(끝 + 이동 시간 포함)이면 출결 칸에 '외출 · 학원명' (외출을 안 눌렀어도)
    const blk = attDay(d.t) ? nowBlock(s, d.sched, nowMin) : null;

    const reasons = [];
    let color = 'green';
    if (!plan) reasons.push('계획 없음');
    else if (plan.due_date && plan.due_date < d.t) reasons.push('계획 기간 지남');
    if (!winSes.length && !active) reasons.push(`스톱워치 ${d.win.length}일 미사용`);
    // (시트 버전) 매일 진행률 입력이 없어져서 '진행률 미입력'은 안 따짐
    if (reasons.length) color = 'red';
    else if (plan && winSec < ORANGE_SEC) { color = 'orange'; reasons.push('최근 2일 순공 2시간 미만'); }
    // 학생 입력 우선: 등원·외출·복귀·하원 기록이 하나라도 있으면 그대로, 기록이 없을 때만 일정으로 '외출'
    const autoOut = !!blk && !att;   // 토요일은 등원을 찍어야 몰입 중 (학원에서 스톱워치 켜도 외출)
    const out = attDay(d.t) && (autoOut || att?.kind === '외출') ? outInfo(s, autoOut ? null : att, d.sched, nowMin) : null;
    // 오늘 승인된 결석이 있고 등원 기록이 없으면 '결석' (미등원 목록에 넣지 않고 하원 쪽에)
    const absent = !rows.length && d.sched.some((r) => r.student_id === s.id && r.title === '결석');
    return { ...s, color, reasons, winSec, todaySec, active, att, attRows: rows, alert, plan, blk, autoOut, out, absent, closed: isClosedNow(isoDow(d.t), nowMin), on: autoOut || isClosedNow(isoDow(d.t), nowMin) ? false : isImmersed(d.t, active, att) };
  });
}
