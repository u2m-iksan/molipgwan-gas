// 코인 · 룰렛 · 상점 · 학습왕 (콩 없이 코인만)
//  코인 +1 받는 때: ① 상담에서 모든 과목 이행도 90% 이상 ② 등원 기준 시각 안에 등원 ③ 선생님이 줌
//  코인 쓰는 곳: 룰렛 5개 · 상점(선생님이 차감, 기본 1개)
//  학습왕 = 이번 달 몰입 시간(등원~하원, 외출 뺌) 순위 · 정산하면 1·2·3위 코인 3·2·1
import { sb } from '../sb.js';
const check = (r) => { if (r.error) throw r.error; return r.data ?? []; };
import { today, isoDow, toMin, nowHM } from '../date.js';
import { expectedArrival } from './att-rules.js';
import { todayWithOverrides, loadVacations, termFn, termOk, coachView } from './schedules.js';

export const SPIN_COST = 5;
const nowIso = () => new Date().toISOString();

export async function loadWallet(studentIds) {
  let qc = sb.from('coins').select('*');
  if (studentIds) qc = qc.in('student_id', studentIds);
  return { coins: await qc.then(check) };
}
// 학생별 { coin(지금), total(누적: 받은 것만) }
export function walletOf(sid, w) {
  const cs = w.coins.filter((c) => c.student_id === sid);
  return {
    coin: cs.reduce((a, c) => a + (Number(c.delta) || 0), 0),
    total: cs.reduce((a, c) => a + Math.max(0, Number(c.delta) || 0), 0),
  };
}

// 코인 +1 (같은 ref 는 한 번만)
export async function giveCoin(sid, { kind, ref = null, note = null, on = today(), by = null }) {
  if (ref) {
    const ex = check(await sb.from('coins').select('id').eq('student_id', sid).eq('ref', ref));
    if (ex.length) return false;
  }
  check(await sb.from('coins').insert({ student_id: sid, on_date: on, delta: 1, reason: kind, ref, note, by, created_at: nowIso() }));
  return true;
}
export async function removeCoin(row) { check(await sb.from('coins').delete().eq('id', row.id)); }
export async function addCoins(sid, delta, reason, note = null, by = null) {
  check(await sb.from('coins').insert({ student_id: sid, on_date: today(), delta, reason, note, by, created_at: nowIso() }));
}

/* ---------- 자동 코인 ---------- */
// 오늘 그 학생 일정 (휴강 · 보강 · 학기/방학 반영)
async function todaySched(student, t = today()) {
  const rows = coachView(check(await sb.from('schedules').select('*').eq('student_id', student.id).eq('weekday', isoDow(t))));
  const vac = await loadVacations().catch(() => []);
  const ov = await todayWithOverrides(rows, t);
  return ov.filter((x) => x.student_id === student.id && x.valid_from <= t && (!x.valid_to || x.valid_to >= t) && termOk(x, termFn(student.school, vac)(t)));
}
// 등원 코인: 오늘 첫 등원이 등원 기준 시각(일정 끝 + 이동 시간 반영) 안이면 → true(받음)
export async function checkinBean(student, by = null) {
  try {
    const t = today();
    const att = check(await sb.from('attendance').select('kind,at').eq('student_id', student.id).eq('on_date', t).order('at'));
    const first = att.find((a) => a.kind === '등원');
    if (!first) return false;
    const atMin = toMin(new Date(first.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }));
    const exp = expectedArrival(student, await todaySched(student, t), isoDow(t));
    if (exp != null && atMin > exp) return false;   // 자율 등원일(윈터/썸머스쿨 토요일)은 기준 없음
    return await giveCoin(student.id, { kind: '등원', ref: `in:${t}`, note: `${nowHM()} 제시간 등원`, by });
  } catch { return false; }
}
// 상담 코인: 결석 아니고, 모든 과목(학원 숙제 포함) 이행도 90% 이상 → 코인 +1 / 다시 저장해서 조건이 깨지면 회수
export async function syncConsultBean(sid, coachingId, { rates, absent, on, by }) {
  const ok = !absent && rates.length > 0 && rates.every((r) => r.rate != null && r.rate >= 90);
  const ref = `consult:${coachingId}`;
  const ex = check(await sb.from('coins').select('*').eq('student_id', sid).eq('ref', ref));
  if (ok && !ex.length) await giveCoin(sid, { kind: '상담', ref, note: '이행도 모두 90% 이상', on: on || today(), by });
  if (!ok && ex.length) for (const c of ex) await removeCoin(c);
  return ok;
}

/* ---------- 룰렛, 상품 ---------- */
export async function loadPrizes() { return check(await sb.from('prizes').select('*').order('sort_order')); }
export async function savePrizes(list) {
  const cur = await loadPrizes();
  const keep = new Set(list.filter((p) => p.id).map((p) => p.id));
  const gone = cur.filter((p) => !keep.has(p.id)).map((p) => p.id);
  if (gone.length) check(await sb.from('prizes').delete().in('id', gone));
  const rows = list.map((p, i) => ({ ...(p.id ? { id: p.id } : {}), name: p.name.trim(), kind: p.kind || '간식', emoji: p.emoji || '🎁', weight: Number(p.weight) || 0, stock: Number(p.stock) || 0, sort_order: i }));
  if (rows.length) check(await sb.from('prizes').upsert(rows, { onConflict: 'id' }));
}
export async function spin(sid) {
  const { data, error } = await sb.rpc('spin', { sid });
  if (error) throw new Error(error.message);
  return data;
}
export async function loadLucky(sids) {
  let q = sb.from('lucky_log').select('*').order('on_date', { ascending: false }).order('created_at', { ascending: false });
  if (sids) q = q.in('student_id', sids);
  return check(await q);
}
export async function setGiven(id, given) { check(await sb.from('lucky_log').update({ given_at: given ? nowIso() : null }).eq('id', id)); }

/* ---------- 학습왕, 월별 우수자 ---------- */
export const monthOf = (d = today()) => d.slice(0, 7);
export const prevMonth = (m = monthOf()) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };
export async function moliRank(month = monthOf()) {
  const { data, error } = await sb.rpc('moli_rank', { month });
  if (error) throw new Error(error.message);
  return data || [];
}
export async function loadHonorees() { return check(await sb.from('honorees').select('*').order('month', { ascending: false }).order('rank')); }
export async function kingPaid(month) {
  const r = check(await sb.from('app_settings').select('key,value').eq('key', `king_paid_${month}`));
  return r[0]?.value || null;
}
export async function kingSettle(month) {
  const { data, error } = await sb.rpc('king_settle', { month });
  if (error) throw new Error(error.message);
  return data;
}
export async function honorRecalc(month) {
  const { error } = await sb.rpc('honor_recalc', { month });
  if (error) throw new Error(error.message);
}
// 상점 차감 단위 (1~5, 기본 1)
export async function shopCost() {
  const r = check(await sb.from('app_settings').select('value').eq('key', 'shop_cost'));
  return Math.min(5, Math.max(1, Number(r[0]?.value) || 1));
}
export async function setShopCost(n) {
  check(await sb.from('app_settings').upsert({ key: 'shop_cost', value: n, updated_at: nowIso() }, { onConflict: 'key' }));
}
export const hmin = (m) => { m = Math.round(m || 0); return `${Math.floor(m / 60)}시간 ${String(m % 60).padStart(2, '0')}분`; };
