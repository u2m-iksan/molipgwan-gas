// 인강 관리: 학생이 듣는 인강(사이트 · 선생님 · 과목 · 강좌 · 총 강수 · 목표 완강)과 강의별 상태
//  lessons = { done: [들은 강], skip: [건너뛰는 강], plan: [이번 계획에 넣은 강], plan_on: 그 계획을 짠 상담 날짜, last: [그 전 계획에 넣었던 강] }
import { sb } from '../sb.js';

const check = (r) => { if (r.error) throw r.error; return r.data || []; };
const nums = (a) => [...new Set((a || []).map(Number).filter((n) => n > 0))].sort((x, y) => x - y);
export const lecState = (l) => ({ done: nums(l.lessons?.done), skip: nums(l.lessons?.skip), plan: nums(l.lessons?.plan), last: nums(l.lessons?.last), plan_on: l.lessons?.plan_on || null });
// 진도율: 들은 강 / (총 강수 - 건너뛰는 강)
export function lecProgress(l) {
  const s = lecState(l), total = Math.max(0, (Number(l.total) || 0) - s.skip.length), done = s.done.filter((n) => !s.skip.includes(n)).length;
  return { done, total, pct: total ? Math.min(100, Math.round((done / total) * 100)) : 0 };
}
// 27, 28, 29, 31 → '27~29, 31강'
export function lessonText(list) {
  const a = nums(list), out = [];
  for (let i = 0; i < a.length; i++) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(j > i + 1 ? `${a[i]}~${a[j]}` : j > i ? `${a[i]}, ${a[j]}` : `${a[i]}`); i = j; }
  return out.length ? `${out.join(', ')}강` : '';
}
export const lecName = (l) => [l.teacher, l.title].filter(Boolean).join(' ');
// 계획 항목에 들어가는 글 (이걸로 그 인강의 항목을 다시 찾음)
export const lecItemPrefix = (l) => `인강 ${lecName(l)} `;
export const lecItemTitle = (l, list) => `${lecItemPrefix(l)}${lessonText(list)} (${nums(list).length}강)`;

export async function loadLectures(studentId) {
  return check(await sb.from('lectures').select('*').eq('student_id', studentId)).sort((a, b) => (a.status === b.status ? (a.created_at < b.created_at ? -1 : 1) : a.status === '수강' ? -1 : 1));
}
export async function saveLecture(row) {
  const v = { site: (row.site || '').trim() || null, teacher: (row.teacher || '').trim() || null, subject: row.subject || null, subject_detail: (row.subject_detail || '').trim() || null,
    title: (row.title || '').trim(), total: Number(row.total) || 0, target_date: row.target_date || null, status: row.status || '수강' };
  if (row.id) { check(await sb.from('lectures').update(v).eq('id', row.id)); return row.id; }
  const r = await sb.from('lectures').insert({ ...v, student_id: row.student_id, lessons: {} }).select('*').single();
  if (r.error) throw r.error; return r.data.id;
}
export async function saveLessons(id, st) {
  check(await sb.from('lectures').update({ lessons: { done: nums(st.done), skip: nums(st.skip), plan: nums(st.plan), last: nums(st.last), plan_on: st.plan_on || null } }).eq('id', id));
}
export async function setLectureStatus(id, status) { check(await sb.from('lectures').update({ status }).eq('id', id)); }
export async function removeLecture(id) { check(await sb.from('lectures').delete().eq('id', id)); }
