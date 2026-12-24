// 외출 규칙 (키오스크 · 학생 앱 공통)
import { sb } from '../sb.js';
import { today, isoDow, toMin, toTime, hm } from '../date.js';
import { loadStudentSchedules, loadVacations, withTerm, termOk } from './schedules.js';
import { hoursOf } from './att-rules.js';

export const nowMin = () => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); return n.getHours() * 60 + n.getMinutes(); };
export const closeMin = () => toMin(hoursOf(isoDow(today()))[1]);   // 오늘 운영 종료 (평일 23:00)
export const acadName = (r) => r.title || (r.subject ? `${r.subject}학원` : '학원');
// 오늘 남은 학원 (학기 / 방학 · 보강 · 휴강 반영). from: 이 시각 뒤에 끝나는 것만 (외출 수정은 나간 시각 기준)
//  loadStudentSchedules 에 그 학생의 보강 · 휴강이 이미 들어 있음 (전체 학생 보강을 다시 합치면 남의 학원이 섞임)
export async function todayAcademies(x, from = nowMin()) {
  try {
    const t = today(), rows = withTerm(await loadStudentSchedules(x.id), x.school, await loadVacations());
    const day = rows.filter((r) => r.weekday === isoDow(t) && r.valid_from <= t && (!r.valid_to || r.valid_to >= t) && termOk(r, rows.termAt(t)));
    const seen = new Set(), once = (r) => { const k = `${acadName(r)}|${hm(r.start_time)}`; return !seen.has(k) && !!seen.add(k); };
    return day.filter((r) => r.student_id === x.id && r.category === '학원' && !r._off?.has(t) && toMin(r.end_time) > from && once(r)).sort((a, b) => (a.start_time < b.start_time ? -1 : 1));
  } catch { return []; }
}
// 앱에서 오늘 날짜로 신청한 외출 (거절된 것 · 이미 지난 것 제외)
export async function todayOutRequests(studentId, from = nowMin()) {
  try {
    const { data } = await sb.from('requests').select('*').eq('student_id', studentId).eq('kind', '외출').eq('on_date', today());
    return (data || []).filter((r) => r.status !== '반려' && r.end_time && toMin(r.end_time) > from).sort((p, q) => (String(p.start_time) < String(q.start_time) ? -1 : 1));
  } catch { return []; }
}
// 복귀 시각 계산 (분 단위). 식사 시간: 평일 12~13시 · 18~19시, 주말 12~13시 (10분 전부터 인정)
//  학원만: 끝 + 이동 20분 / 식사만: 식사 시간이면 그 끝, 아니면 30분
//  학원 + 식사: 학원까지 30분 넘게 남았으면 가기 전에 먹는 것으로 보고 학원 끝 + 20분,
//              아니면 끝나고 먹는 것으로 보고 (식사 시간에 걸리면 그 끝)과 (끝 + 이동 20분 + 식사 30분) 중 늦은 쪽
//  신청한 외출이 있으면 그 돌아오는 시각과 비교해 늦은 쪽
export function outPlan(now, weekday, acads, meal, reqs, nm = acadName) {
  if (!acads.length && !meal && !reqs.length) return null;
  const wins = weekday ? [[720, 780], [1080, 1140]] : [[720, 780]];
  const win = (t) => wins.find(([s0, e0]) => t >= s0 - 10 && t < e0);
  let back = 0; const why = [], reason = [];
  if (acads.length) {
    const S = Math.min(...acads.map((r) => toMin(r.start_time))), E = Math.max(...acads.map((r) => toMin(r.end_time)));
    reason.push(...acads.map((r) => `학원 ${nm(r)}`));
    const ord = [...acads].sort((p, q) => toMin(p.start_time) - toMin(q.start_time));
    const gap = ord.some((r, i) => i && toMin(r.start_time) - toMin(ord[i - 1].end_time) >= 30);   // 학원 사이에 먹을 틈
    if (meal && S - now < 30 && !gap) {
      const w = win(E); back = Math.max(w ? w[1] : 0, E + 50);
      why.push(`학원 ${toTime(E)} 종료`, w && w[1] >= E + 50 ? `식사 시간 ${toTime(w[1])}까지` : '이동 20분, 식사 30분');
    } else { back = E + 20; why.push(...(meal ? [S - now >= 30 ? '식사 후 학원' : '학원 사이에 식사'] : []), `학원 ${toTime(E)} 종료`, '이동 20분'); }
  } else if (meal) {
    const w = win(now); back = w ? w[1] : now + 30;
    why.push(w ? `식사 시간 ${toTime(w[0])} ~ ${toTime(w[1])}` : '정해진 식사 시간이 아니어서 30분');
  }
  if (meal) reason.push('식사');
  for (const r of reqs) {
    reason.push(r.reason || '기타');
    if (toMin(r.end_time) > back) { back = toMin(r.end_time); why.length = 0; why.push(`신청한 외출 ${toTime(back)}까지`); }
  }
  return { back, why, reason: reason.join(', ') };
}
