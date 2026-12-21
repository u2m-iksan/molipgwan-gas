// 학생 신청: 결석 · 외출 · 코칭 변경 → 선생님 승인
//  승인하면: 결석 = 그날 하루 '결석' 일정(미등원 · 지각으로 안 뜸) / 외출 = 그 시간 '외출' 일정 / 코칭 변경 = 확인만(코칭 탭에서 옮김)
import { sb } from '../sb.js';
import { today, isoDow, toMin, toTime, DOW } from '../date.js';
import { loadCoachingRows, getCoachConfig } from './schedules.js';

const check = (r) => { if (r.error) throw r.error; return r.data ?? []; };
export const REQ_KINDS = ['결석', '외출'];
// '계획 변경'은 신청이 아니라 알림: 학생이 계획을 바꾸면 바로 적용되고 선생님은 확인만 (views/plan-change.js)
export const isNotice = (r) => r.kind === '계획 변경';
export const statusLabel = (r) => (isNotice(r) ? (r.status === '대기' ? '전달됨' : '선생님 확인') : r.status);

export async function loadMyRequests(sid) {
  return check(await sb.from('requests').select('*').eq('student_id', sid).order('created_at', { ascending: false }));
}
// 결석만 선생님 승인 · 외출은 신청하는 즉시 그 시간 '외출' 일정으로 등록 (자동 승인)
export async function addRequest(row) {
  const now = new Date().toISOString();
  if (row.kind === '외출') {
    const override_id = check(await sb.from('schedule_overrides').insert({ student_id: row.student_id, on_date: row.on_date, action: '추가', category: '기타',
      title: `외출${row.reason ? ', ' + row.reason : ''}`, start_time: row.start_time, end_time: row.end_time, note: '신청 자동 승인', created_at: now }).select('id').single()).id;
    return check(await sb.from('requests').insert({ ...row, status: '승인', override_id, decided_by: '자동', decided_at: now, created_at: now }).select('*').single());
  }
  return check(await sb.from('requests').insert({ ...row, status: '대기', created_at: now }).select('*').single());
}
// 자동 승인된 외출을 학생이 취소 (만든 일정도 지움)
export async function cancelAuto(req) {
  if (req.override_id) check(await sb.from('schedule_overrides').delete().eq('id', req.override_id));
  check(await sb.from('requests').delete().eq('id', req.id));
}
export async function cancelRequest(id) { check(await sb.from('requests').delete().eq('id', id).eq('status', '대기')); }
export async function loadPending() {
  return check(await sb.from('requests').select('*').eq('status', '대기').order('created_at'));
}
export async function loadRecentDecided(days = 7) {
  const from = new Date(Date.now() - days * 864e5).toISOString();
  return check(await sb.from('requests').select('*').neq('status', '대기').gte('decided_at', from).order('decided_at', { ascending: false }));
}
// 코칭 변경 신청의 옮길 날짜와 시간 ('2026-12-17 21:00') → { date, time } / 예전 글자 신청이면 null
export const wantSlot = (r) => { const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(r?.want || ''); return m ? { date: m[1], time: m[2] } : null; };
const reqNote = (req) => `req:${req.id}`;
// 코칭 변경 승인 = 그 주만 옮김: 원래 날짜 코칭은 쉬고(취소) 옮길 날짜에 코칭 일정 추가 (매주 코칭 시간은 그대로)
export async function decide(req, ok, by) {
  let override_id = null;
  const w = req.kind === '코칭 변경' ? wantSlot(req) : null;
  if (ok && w) {
    const [slots, cfg] = await Promise.all([loadCoachingRows(), getCoachConfig()]);
    // 방학에는 코칭이 둘(플랜 · 점검): 신청한 날짜의 요일에 있는 코칭을 옮김
    const mine = slots.filter((r) => r.student_id === req.student_id);
    const cur = mine.find((r) => r.weekday === isoDow(req.on_date)) || mine[0];
    const base = { student_id: req.student_id, category: '코칭', note: reqNote(req), created_at: new Date().toISOString() };
    if (cur && cur.weekday === isoDow(req.on_date)) check(await sb.from('schedule_overrides').insert({ ...base, schedule_id: cur.id, on_date: req.on_date, action: '취소', title: cur.title || '대면 코칭' }));
    override_id = check(await sb.from('schedule_overrides').insert({ ...base, on_date: w.date, action: '추가', title: cur?.title || '대면 코칭',
      start_time: w.time, end_time: toTime(toMin(w.time) + (cfg.minutes || 30)) }).select('id').single()).id;
  }
  if (ok && (req.kind === '결석' || req.kind === '외출')) {
    const row = {
      student_id: req.student_id, on_date: req.on_date, action: '추가', category: '기타',
      title: req.kind === '결석' ? '결석' : `외출${req.reason ? ', ' + req.reason : ''}`,
      start_time: req.kind === '결석' ? '06:00' : req.start_time, end_time: req.kind === '결석' ? '23:00' : req.end_time,
      note: `신청 승인 (${by || '선생님'})`, created_at: new Date().toISOString(),
    };
    override_id = check(await sb.from('schedule_overrides').insert(row).select('id').single()).id;
  }
  check(await sb.from('requests').update({ status: ok ? '승인' : '반려', override_id, decided_by: by || null, decided_at: new Date().toISOString() }).eq('id', req.id));
}
// 선생님이 바로 결석 처리 (신청 없이): 그날 하루 '결석' 일정 → 지각으로 안 뜨고 하원 쪽에 표시
export async function markAbsent(studentId, by, date = today()) {
  check(await sb.from('schedule_overrides').insert({ student_id: studentId, on_date: date, action: '추가', category: '기타', title: '결석',
    start_time: '06:00', end_time: '23:00', note: `선생님 처리 (${by || '선생님'})`, created_at: new Date().toISOString() }));
}
// 결석 취소: 그날 '결석' 일정을 지움 (학생 신청을 승인한 것이면 그 신청은 다시 대기로)
export async function unmarkAbsent(studentId, date = today()) {
  const rows = check(await sb.from('schedule_overrides').select('id').eq('student_id', studentId).eq('on_date', date).eq('title', '결석'));
  for (const r of rows) {
    check(await sb.from('requests').update({ status: '대기', override_id: null, decided_by: null, decided_at: null }).eq('override_id', r.id));
    check(await sb.from('schedule_overrides').delete().eq('id', r.id));
  }
}
// 승인 취소 → 다시 대기 (만든 일정도 지움)
export async function undoDecide(req) {
  if (req.override_id) check(await sb.from('schedule_overrides').delete().eq('id', req.override_id));
  if (req.kind === '코칭 변경') check(await sb.from('schedule_overrides').delete().eq('student_id', req.student_id).eq('note', reqNote(req)));
  check(await sb.from('requests').update({ status: '대기', override_id: null, decided_by: null, decided_at: null }).eq('id', req.id));
}
export const reqWhen = (r) => {
  if (r.kind === '계획 변경') return r.want || '';
  const d = r.on_date ? `${Number(r.on_date.slice(5, 7))}/${Number(r.on_date.slice(8))}` : '';
  if (r.kind === '외출') return `${d} ${r.start_time || ''}~${r.end_time || ''}`;
  if (r.kind === '코칭 변경') { const w = wantSlot(r); return `${d} → ${w ? `${Number(w.date.slice(5, 7))}/${Number(w.date.slice(8))} ${DOW[isoDow(w.date)]} ${w.time}` : r.want || ''}`; }
  return d;
};
export const isToday = (r) => r.on_date === today();
