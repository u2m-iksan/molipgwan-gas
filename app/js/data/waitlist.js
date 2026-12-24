// 신청 · 대기자 (SQL 36) + 정원
//  흐름: 대기 · 연락함(순번) → 등록(등원 예정일 정함) → 그날 자동으로 학생 명단에 올라감(student_id 연결). 포기 = 지난 대기로
//  대기 기록은 명단에 올라간 뒤에도 지우지 않음
import { sb } from '../sb.js';
import { today } from '../date.js';
import { GRADES, digits, validPhone, loadStudents, createStudent } from './students.js';
function check(res) { if (res.error) throw res.error; return res.data; }

const OPEN = ['대기', '연락함'];   // 순번이 있는 상태

export async function loadCapacity() {
  const r = await sb.from('app_settings').select('value').eq('key', 'capacity').maybeSingle();
  return Number(r.data?.value?.n) || 11;
}
export async function saveCapacity(n) { check(await sb.from('app_settings').upsert({ key: 'capacity', value: { n } })); }

// 자리 계산: 퇴원 예정일에 나가고 등원 예정일에 들어오는 것을 날짜순으로 따라감 (같은 날이면 나가는 게 먼저)
//  → free: 예정이 다 끝난 뒤 남는 자리(음수 = 초과) · from: 그 자리가 나는 날(이미 비어 있으면 null) · over: 중간에 정원을 넘는 첫날 { on, n }
export function seatPlan(cap, active, soon) {
  const t = today(), ev = new Map(), add = (d, v) => { const k = d > t ? d : t; ev.set(k, (ev.get(k) || 0) + v); };
  const out = active.filter((s) => s.leave_on);
  for (const s of out) add(s.leave_on, -1);
  for (const w of soon) add(w.start_on, 1);
  let n = active.length + (ev.get(t) || 0), over = n > cap ? { on: t, n: n - cap } : null, from = n < cap ? t : null;
  for (const [d, v] of [...ev].filter(([k]) => k > t).sort(([a], [b]) => (a < b ? -1 : 1))) {
    n += v;
    if (n > cap && !over) over = { on: d, n: n - cap };
    from = n < cap ? from || d : null;
  }
  return { free: cap - n, soon: soon.length, out: out.length, from: from === t ? null : from, over: n > cap ? null : over };
}

// 표가 아직 없으면(SQL 36 전) null
export async function loadWaitlist() {
  let r; try { r = await sb.from('waitlist').select('*'); } catch { return null; }
  if (r.error) return null;
  const rows = r.data || [];
  const open = rows.filter((x) => OPEN.includes(x.status))
    .sort((a, b) => a.position - b.position || (a.applied_on < b.applied_on ? -1 : a.applied_on > b.applied_on ? 1 : 0) || (a.created_at < b.created_at ? -1 : 1));
  const rest = rows.filter((x) => !OPEN.includes(x.status));
  const soon = rest.filter(isSoon).sort((a, b) => (a.start_on < b.start_on ? -1 : a.start_on > b.start_on ? 1 : a.position - b.position));
  const past = rest.filter((x) => !isSoon(x)).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  return { open, soon, past };
}
// 등록하기로 하고 등원 예정일을 기다리는 중 (예전에 '등록'으로만 표시한 기록은 날짜가 없어서 여기 안 들어옴 → 자동으로 안 올림)
export const isSoon = (x) => x.status === '등록' && !x.student_id && !!x.start_on;
export const isOpen = (x) => OPEN.includes(x.status);

export async function addWait(f, pos) {
  return check(await sb.from('waitlist').insert({ ...f, position: pos }).select('*').single());
}
export async function updateWait(id, f) {
  check(await sb.from('waitlist').update({ ...f, updated_at: new Date().toISOString() }).eq('id', id));
}
export async function removeWait(id) {
  // 명단에 올라가지 않은 대기자를 지우면 미리 넣어 둔 일정도 같이 정리
  if (!check(await sb.from('students').select('id').eq('id', id)).length) for (const t of ['schedule_overrides', 'schedules']) {
    if (check(await sb.from(t).select('id').eq('student_id', id)).length) check(await sb.from(t).delete().eq('student_id', id));
  }
  check(await sb.from('waitlist').delete().eq('id', id));
}
// 등원 예정 학생의 일정은 앞으로 쓸 학생 번호로 미리 저장 (이미 명단에 있던 학생이면 그 학생 번호)
export const futureId = (w, students) => findStudent(w, students)?.id || w.id;
// 일정이 하나라도 들어 있는 번호들
export async function withSchedule(ids) {
  return new Set(ids.length ? check(await sb.from('schedules').select('student_id').in('student_id', ids)).map((r) => r.student_id) : []);
}
// 순번 다시 매기기 (1, 2, 3 …)
export async function reorder(ids) {
  await Promise.all(ids.map((id, i) => sb.from('waitlist').update({ position: i + 1 }).eq('id', id).then(check)));
}

/* ---------- 명단에 올리기 ---------- */
// '윤서준(비재원생)' → { name: '윤서준', math: '비재원' }
export function splitName(n) {
  const m = /^(.*?)\s*\(\s*비\s*재원생?\s*\)\s*$/.exec(String(n || '').trim());
  return m && m[1] ? { name: m[1].trim(), math: '비재원' } : { name: String(n || '').trim(), math: null };
}
// 이미 명단에 있는 그 학생 (연결된 학생, 없으면 이름 + 학부모 번호가 같은 학생)
export const findStudent = (w, students) => students.find((s) => s.id === w.student_id || s.id === w.id)
  || students.find((s) => s.name.trim() === splitName(w.name).name && digits(s.parent_phone) && digits(s.parent_phone) === digits(w.parent_phone)) || null;
// 명단에 올리는 데 모자란 것
export const lacks = (w) => [...(GRADES.includes(w.grade) ? [] : ['학년']), ...(validPhone(w.parent_phone) ? [] : ['학부모 번호'])];
async function enroll(w, students) {
  const { name, math } = splitName(w.name);
  let s = findStudent(w, students);
  if (s) { if (s.status !== '재원') check(await sb.from('students').update({ status: '재원', return_on: null, leave_on: null }).eq('id', s.id)); }
  else {
    s = { id: await createStudent({ id: w.id, name, math, grade: w.grade, school: w.school, parent_phone: w.parent_phone, student_phone: w.student_phone, status: '재원' }) };
    if ((w.memo || '').trim()) check(await sb.from('student_notes').insert({ id: w.id, student_id: s.id, kind: '메모', body: w.memo.trim(), on_date: today(), author: '대기 메모' }));
  }
  // 미리 넣어 둔 일정은 대기 번호(w.id)로 저장돼 있음 → 이미 있던 학생에게 연결된 경우 그 학생 것으로 옮김
  if (s.id !== w.id) for (const t of ['schedules', 'schedule_overrides']) {
    if (check(await sb.from(t).select('id').eq('student_id', w.id)).length) check(await sb.from(t).update({ student_id: s.id }).eq('student_id', w.id));
  }
  await updateWait(w.id, { student_id: s.id });
  return name;
}
// 등원 예정일이 된 학생을 명단에 올림 (선생님 화면 · 키오스크가 불러올 때마다 확인) → 올린 이름들
let busy = null;
export function enrollDue() {
  busy ||= (async () => {
    const out = [], due = ((await loadWaitlist())?.soon || []).filter((w) => w.start_on <= today() && !lacks(w).length);
    for (const w of due) { try { out.push(await enroll(w, await loadStudents())); } catch { /* 다음에 다시 */ } }
    return out;
  })().finally(() => { busy = null; });
  return busy;
}
