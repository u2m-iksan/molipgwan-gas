// 학생 메모 · 미등원 연락 기록 (선생님만 봄)
//  kind: '메모' (직접 쓴 것) · '미등원' (미등원 목록에서 쓴 것) · '연락' (연락 O / X 를 누르면 자동으로 남는 줄)
//  연락: target '학생' | '부모님', result 'o'(받음) | 'x'(안 받음). 하루 단위 — 그날 것만 목록의 버튼에 보임
import { sb } from '../sb.js';
import { today } from '../date.js';

const check = (r) => { if (r.error) throw r.error; return r.data || []; };
const changed = () => window.dispatchEvent(new Event('notes-changed'));
export const isContact = (n) => n.kind === '연락';
export const contactText = (n) => `${n.target} 연락, ${n.result === 'o' ? '받음' : '안 받음'}`;

export async function loadNotes(studentId) {
  return check(await sb.from('student_notes').select('*').eq('student_id', studentId)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}
// 미등원 목록용: 오늘의 연락 결과 · 학생별 메모 수 · 오늘 마지막 메모
export async function loadNoteSummary() {
  const rows = check(await sb.from('student_notes').select('*')).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const t = today(), contact = new Map(), count = new Map(), last = new Map();
  for (const n of rows) {
    if (isContact(n)) { if (n.on_date === t) contact.set(`${n.student_id}|${n.target}`, n); continue; }
    count.set(n.student_id, (count.get(n.student_id) || 0) + 1);
    if (n.on_date === t) last.set(n.student_id, n);
  }
  return { contact, count, last };
}
export async function addNote({ student_id, body, kind = '메모', author }) {
  check(await sb.from('student_notes').insert({ student_id, kind, body: body.trim(), on_date: today(), author: author || '선생님' }));
  changed();
}
export async function removeNote(id) { check(await sb.from('student_notes').delete().eq('id', id)); changed(); }
// 연락 결과 고르기 (result 가 없으면 오늘 것을 지워 다시 고를 수 있게)
export async function setContact(studentId, target, result, author) {
  const old = check(await sb.from('student_notes').select('id,kind,target,on_date').eq('student_id', studentId))
    .filter((n) => n.kind === '연락' && n.target === target && n.on_date === today()).map((n) => n.id);
  if (old.length) check(await sb.from('student_notes').delete().in('id', old));
  if (result) check(await sb.from('student_notes').insert({ student_id: studentId, kind: '연락', target, result, on_date: today(), author: author || '선생님' }));
  changed();
}
