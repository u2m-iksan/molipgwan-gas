// 학생 신청: 결석 · 외출 · 코칭 변경 → 선생님 승인
//  승인하면: 결석 = 그날 하루 '결석' 일정(미등원 · 지각으로 안 뜸) / 외출 = 그 시간 '외출' 일정 / 코칭 변경 = 확인만(코칭 탭에서 옮김)
import { sb } from '../sb.js';
import { today } from '../date.js';

const check = (r) => { if (r.error) throw r.error; return r.data ?? []; };
export const REQ_KINDS = ['결석', '외출', '코칭 변경'];

export async function loadMyRequests(sid) {
  return check(await sb.from('requests').select('*').eq('student_id', sid).order('created_at', { ascending: false }));
}
export async function addRequest(row) {
  return check(await sb.from('requests').insert({ ...row, status: '대기', created_at: new Date().toISOString() }).select('*').single());
}
export async function cancelRequest(id) { check(await sb.from('requests').delete().eq('id', id).eq('status', '대기')); }
export async function loadPending() {
  return check(await sb.from('requests').select('*').eq('status', '대기').order('created_at'));
}
export async function loadRecentDecided(days = 7) {
  const from = new Date(Date.now() - days * 864e5).toISOString();
  return check(await sb.from('requests').select('*').neq('status', '대기').gte('decided_at', from).order('decided_at', { ascending: false }));
}
export async function decide(req, ok, by) {
  let override_id = null;
  if (ok && (req.kind === '결석' || req.kind === '외출')) {
    const row = {
      student_id: req.student_id, on_date: req.on_date, action: '추가', category: '기타',
      title: req.kind === '결석' ? '결석' : `외출${req.reason ? ' · ' + req.reason : ''}`,
      start_time: req.kind === '결석' ? '06:00' : req.start_time, end_time: req.kind === '결석' ? '23:00' : req.end_time,
      note: `신청 승인 (${by || '선생님'})`, created_at: new Date().toISOString(),
    };
    override_id = check(await sb.from('schedule_overrides').insert(row).select('id').single()).id;
  }
  check(await sb.from('requests').update({ status: ok ? '승인' : '반려', override_id, decided_by: by || null, decided_at: new Date().toISOString() }).eq('id', req.id));
}
// 승인 취소 → 다시 대기 (만든 일정도 지움)
export async function undoDecide(req) {
  if (req.override_id) check(await sb.from('schedule_overrides').delete().eq('id', req.override_id));
  check(await sb.from('requests').update({ status: '대기', override_id: null, decided_by: null, decided_at: null }).eq('id', req.id));
}
export const reqWhen = (r) => {
  const d = r.on_date ? `${Number(r.on_date.slice(5, 7))}/${Number(r.on_date.slice(8))}` : '';
  if (r.kind === '외출') return `${d} ${r.start_time || ''}~${r.end_time || ''}`;
  if (r.kind === '코칭 변경') return `${d} → ${r.want || ''}`;
  return d;
};
export const isToday = (r) => r.on_date === today();
