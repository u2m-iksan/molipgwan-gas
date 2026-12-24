// 윈터/썸머스쿨 상담: 월 · 화 플랜 코칭(지난주 최종 점검 + 이번 주 계획) / 목 · 금 점검 코칭(중간 점검 + 보완 학습 계획)
//  계획 한 장 = 월요일 ~ 토요일. 점검 코칭은 계획을 마감하지 않고 중간 이행도와 보완할 것만 적음
//  보고서 내용은 reports.stats 에 저장: { kind: '플랜' | '점검', camp, first, goal, makeup, mid, until, next … }
import { sb } from '../sb.js';
import { addDays, mondayOf, isoDow, hm } from '../date.js';
import { getHours, modeOn } from './att-rules.js';
import { loadCoachingRows, loadCoachMoves, coachTypeOf } from './schedules.js';

const check = (r) => { if (r.error) throw r.error; return r.data || []; };
export const MID_OK = 50;   // 중간 이행도가 이 이상이면 양호 (선생님이 눌러서 바꿀 수 있음)
export const midOk = (i) => i._ok ?? (i.final_rate == null ? null : i.final_rate >= MID_OK);
export const satOf = (d) => addDays(mondayOf(d), 5);
const campName = (d) => (Number(d.slice(5, 7)) >= 4 && Number(d.slice(5, 7)) <= 9 ? '썸머스쿨' : '윈터스쿨');

// 이 상담이 어떤 코칭인지. 학기 중이거나 예전 방식으로 저장된 상담이면 null
//  → { kind, auto, saved, camp, firstDefault, until, due, next, mids(planId) }
export async function loadCamp(stu, scheduled, force = null) {
  const h = getHours();
  if (modeOn(h, scheduled) !== '방학') return null;
  const [rows0, coachings, reports] = await Promise.all([loadCoachingRows('방학'),
    sb.from('coachings').select('id,scheduled_on,kind,new_plan_id').eq('student_id', stu.id).then(check),
    sb.from('reports').select('*').eq('student_id', stu.id).then(check)]);
  const rows = rows0.filter((r) => r.student_id === stu.id), mon = mondayOf(scheduled);
  const onOf = new Map(coachings.map((c) => [c.id, c.scheduled_on]));
  const mine = coachings.find((c) => c.scheduled_on === scheduled), rep = mine && reports.find((r) => r.coaching_id === mine.id);
  const saved = rep?.stats?.kind || null;
  if (mine && rep && !saved && !rep.is_absent) return null;
  const rowOf = (t) => rows.find((r) => coachTypeOf(r) === t) || null;
  const slot = rows.find((r) => r.weekday === isoDow(scheduled));
  const base = slot ? coachTypeOf(slot) : isoDow(scheduled) <= 3 ? '플랜' : '점검';
  const plans = reports.filter((r) => r.stats?.kind === '플랜' && !r.is_absent && r.coaching_id !== mine?.id);
  const planned = coachings.some((c) => c.kind !== '결석' && c.new_plan_id && c.scheduled_on >= mon && c.scheduled_on < scheduled);
  // 플랜을 빠진 주: 점검 날에 계획부터 세움
  const kind = saved || force || (base === '점검' && !planned ? '플랜' : base);
  const span = (h.schools || []).find((p) => p.start <= scheduled && scheduled <= p.end);
  const firstDefault = !plans.some((r) => { const d = onOf.get(r.coaching_id); return d && d < scheduled && (!span || d >= span.start); });
  // 다음에 만나는 날: 이번 주 점검이 남아 있으면 중간 점검, 아니면 다음 주 플랜 = 최종 점검
  const moves = await loadCoachMoves(rows, mon).catch(() => new Map());
  const chk = rowOf('점검'), pln = rowOf('플랜'), mv = chk && moves.get(chk.id), c2 = chk && !mv?.off ? { ...chk, ...(mv || {}) } : null;
  const chkOn = c2 && addDays(mon, c2.weekday - 1), plnOn = pln && addDays(mon, 6 + pln.weekday);
  const next = kind === '플랜' && chkOn && chkOn > scheduled ? { label: '중간 점검', on: chkOn, time: hm(c2.start_time) }
    : plnOn ? { label: '최종 점검', on: plnOn, time: hm(pln.start_time) } : null;
  const midRep = (planId) => reports.filter((r) => r.stats?.kind === '점검' && r.stats.plan_id === planId).sort((a, b) => (a.period_end < b.period_end ? 1 : -1))[0] || null;
  return { kind, auto: !saved && !force && base === '점검' && kind === '플랜', saved: !!saved, camp: campName(scheduled), firstDefault, until: satOf(scheduled), due: plnOn || addDays(scheduled, 7), next, midRep, mon };
}

// 화면에 보이는 계획 끝나는 날: 윈터/썸머스쿨 계획은 토요일까지 (저장된 due_date 는 다음 플랜 코칭 날)
export function planEnd(p) {
  if (!p?.due_date || modeOn(getHours(), p.start_date) !== '방학') return p?.due_date || null;
  const sat = satOf(p.start_date);
  return p.due_date > sat && p.due_date <= addDays(sat, 3) && p.start_date <= sat ? sat : p.due_date;
}

// 그 학생의 윈터/썸머스쿨 목표 (가장 최근 첫 상담) → { camp, goal } | null
export async function loadCampGoal(studentId) {
  const r = check(await sb.from('reports').select('*').eq('student_id', studentId)).filter((x) => x.stats?.first && x.stats.goal).sort((a, b) => (a.period_end < b.period_end ? 1 : -1))[0];
  return r ? { camp: r.stats.camp, goal: r.stats.goal } : null;
}
// 지금 계획의 보완 학습 (학생 화면)
export async function loadMakeup(studentId, planId) {
  if (!planId) return [];
  const r = check(await sb.from('reports').select('*').eq('student_id', studentId)).filter((x) => x.stats?.kind === '점검' && x.stats.plan_id === planId).sort((a, b) => (a.period_end < b.period_end ? 1 : -1))[0];
  return r?.stats.makeup || [];
}

/* ---------- 점검 코칭 저장: 계획은 그대로 열어 두고 중간 이행도 · 보완 학습 계획만 ---------- */
export async function saveMid(s, me) {
  const sid = s.student.id, plan = s.plan, live = plan.status !== '마감';   // 이미 마감된 계획(지난 점검을 고칠 때)은 건드리지 않음
  if (live && s.removedIds?.length) check(await sb.from('plan_items').delete().in('id', s.removedIds));
  if (live) for (const [k, it] of s.items.entries()) {
    const row = { subject: it.subject, subject_detail: (it.subject_detail || '').trim() || null, title: it.title.trim(), final_note: it.final_note || null, ...(it.academy ? { academy_progress: it.academy_progress?.trim() || null } : {}) };
    if (it.id) check(await sb.from('plan_items').update(row).eq('id', it.id));
    else it.id = check(await sb.from('plan_items').insert({ ...row, plan_id: plan.id, student_id: sid, source: '추가', sort_order: 50 + k, academy: !!it.academy, created_by: me }).select('id').single()).id;
  }
  const c = check(await sb.from('coachings').upsert({
    student_id: sid, scheduled_on: s.scheduled, held_on: s.absent ? null : s.heldOn, kind: s.absent ? '결석' : s.heldOn > s.scheduled ? '보강' : '정규',
    is_new: false, is_leaving: !!s.isLeaving, summary_raw: s.summary || null, check_items: [], closed_plan_id: plan.id, new_plan_id: null, author: me,
  }, { onConflict: 'student_id,scheduled_on' }).select('id').single());
  const mid = s.items.map((i) => ({ id: i.id, subject: i.subject, detail: i.subject_detail || '', title: i.title.trim(), rate: i.final_rate ?? null, ok: midOk(i), ...(i._ok != null ? { set: true } : {}), note: i.final_note || '',
    ...(i.academy ? { academy: { done: i.acStat?.done ?? null, total: i.acStat?.total ?? null, progress: i.academy_progress?.trim() || '' } } : {}) }));
  const old = s.report?.stats || {}, same = JSON.stringify((old.mid || []).map((x) => x.ok)) === JSON.stringify(mid.map((x) => x.ok));
  check(await sb.from('reports').upsert({
    coaching_id: c.id, student_id: sid, period_start: plan.start_date, period_end: s.absent ? s.scheduled : s.heldOn, is_absent: !!s.absent,
    rates: [], next_plan: [], check_items: [], author: me,
    stats: { kind: '점검', camp: s.camp.camp, plan_id: plan.id, mid, makeup: s.makeup, until: s.camp.until, next: s.camp.next, ...(same && old.badged ? { badged: true } : {}) },
  }, { onConflict: 'coaching_id' }));
  return c.id;
}
