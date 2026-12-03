// 신청 · 대기자 (SQL 36) + 정원
import { sb } from '../sb.js';
function check(res) { if (res.error) throw res.error; return res.data; }

export const WL_STATUS = ['대기', '연락함', '등록', '포기'];
const OPEN = ['대기', '연락함'];   // 순번이 있는 상태

export async function loadCapacity() {
  const r = await sb.from('app_settings').select('value').eq('key', 'capacity').maybeSingle();
  return Number(r.data?.value?.n) || 11;
}
export async function saveCapacity(n) { check(await sb.from('app_settings').upsert({ key: 'capacity', value: { n } })); }

// 표가 아직 없으면(SQL 36 전) null
export async function loadWaitlist() {
  let r; try { r = await sb.from('waitlist').select('*'); } catch { return null; }
  if (r.error) return null;
  const rows = r.data || [];
  const open = rows.filter((x) => OPEN.includes(x.status))
    .sort((a, b) => a.position - b.position || (a.applied_on < b.applied_on ? -1 : a.applied_on > b.applied_on ? 1 : 0) || (a.created_at < b.created_at ? -1 : 1));
  const done = rows.filter((x) => !OPEN.includes(x.status)).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  return { open, done };
}
export const isOpen = (x) => OPEN.includes(x.status);

export async function addWait(f, pos) {
  return check(await sb.from('waitlist').insert({ ...f, position: pos }).select('*').single());
}
export async function updateWait(id, f) {
  check(await sb.from('waitlist').update({ ...f, updated_at: new Date().toISOString() }).eq('id', id));
}
export async function removeWait(id) { check(await sb.from('waitlist').delete().eq('id', id)); }
// 순번 다시 매기기 (1, 2, 3 …)
export async function reorder(ids) {
  await Promise.all(ids.map((id, i) => sb.from('waitlist').update({ position: i + 1 }).eq('id', id).then(check)));
}
