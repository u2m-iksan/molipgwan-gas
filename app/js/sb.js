// 구글 시트(Apps Script) 연결 — 수파베이스와 같은 모양(sb.from · sb.rpc · sb.auth)으로 흉내
//  · 내 권한으로 볼 수 있는 표는 폰에 통째로 받아 두고(localStorage) 조회는 폰에서 바로
//  · 쓰기는 폰에 먼저 반영 → 서버(시트)로는 모아서 뒤에서 보냄
//  · 12초마다 '바뀐 표 번호'만 확인 → 바뀐 표만 다시 받음
import ENGINE from './engine.js';
import { SCHEMA } from './schema.js';
import { KEY_SUFFIX, reloadApp } from './app-role.js';

export const SUPABASE_URL = '';
const KEY = 'molip-gas' + KEY_SUFFIX;
const S = { db: {}, ver: {}, token: null, email: null, me: null, win: {} };

/* ---------- 서버 호출 ---------- */
const call = (fn, ...args) => new Promise((res, rej) => {
  const g = window.google?.script?.run;
  if (!g) return rej(new Error('서버 연결 없음'));
  g.withSuccessHandler((r) => {
    if (!(r && r.__error)) return res(r);
    // 로그인이 풀렸으면(비밀번호 변경, 계정 다시 만듦 등) 어느 화면에서든 바로 로그인 화면으로
    if (r.code === 'auth' && fn !== 'login' && S.token) { clearSession(); window.dispatchEvent(new CustomEvent('molip-auth')); }
    rej(Object.assign(new Error(r.__error), { code: r.code }));
  })
    .withFailureHandler((e) => rej(e instanceof Error ? e : new Error(String(e?.message || e))))
    .api(fn, S.token, args);
});

/* ---------- 폰 저장 ---------- */
function loadLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const v = JSON.parse(raw);
    Object.assign(S, { db: v.db || {}, ver: v.ver || {}, token: v.token || null, email: v.email || null, me: v.me || null, win: v.win || {} });
  } catch { /* 깨진 저장값은 무시 */ }
}
let saveT = 0;
function saveLocal() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify({ db: S.db, ver: S.ver, token: S.token, email: S.email, me: S.me, win: S.win })); }
    catch { try { localStorage.removeItem(KEY); } catch { /* 용량 초과 */ } }
  }, 300);
}
loadLocal();

/* ---------- 처음 받기, 새로 받기 ---------- */
let ready = null;            // 화면이 쓸 데이터가 준비됐는지
let fresh = null;            // 서버 최신본 받은 뒤
function setSnapshot(snap) {
  for (const t in snap.tables) S.db[t] = snap.tables[t];
  Object.assign(S.ver, snap.ver || {});
  Object.assign(S.win, snap.win || {});
  saveLocal();
}
function boot() {
  if (!S.token) { ready = Promise.resolve(); return; }
  fresh = call('snapshot').then((snap) => { setSnapshot(snap); }).catch((e) => {
    throw e;
  });
  // 폰에 지난 데이터가 있으면 바로 그걸로 시작 (최신본은 뒤에서)
  ready = Object.keys(S.db).length ? Promise.resolve() : fresh.catch(() => {});
}
boot();

let pollT = 0, pulling = false;
async function poll() {
  if (!S.token || pulling || document.hidden) return;
  pulling = true;
  try {
    await flush();
    const seq = writeSeq;
    const ver = await call('versions');
    const changed = Object.keys(ver).filter((t) => ver[t] !== S.ver[t] && (t in S.db || S.ver[t] != null));
    if (changed.length) {
      const snap = await call('pull', changed);
      // 받아 오는 사이에 이 기기에서 뭔가 저장했으면, 방금 받은 것은 그 저장 전 모습 → 덮어쓰지 않고 버림
      //  (덮어쓰면 방금 옮긴 코칭 · 체크가 잠깐 예전으로 돌아가 보임). 저장이 끝난 뒤 곧 다시 받음
      if (seq !== writeSeq || queue.length) { setTimeout(poll, 1500); return; }
      setSnapshot(snap);
      window.dispatchEvent(new CustomEvent('molip-data', { detail: changed }));
    }
  } catch { /* 다음 번에 다시 */ } finally { pulling = false; }
}
function startPoll() { clearInterval(pollT); pollT = setInterval(poll, 12000); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
if (S.token) startPoll();

/* ---------- 쓰기 보내기 (모아서) ---------- */
let queue = [], flushT = 0, flushing = null, writeSeq = 0;
function enqueue(op) { writeSeq++; queue.push(op); clearTimeout(flushT); flushT = setTimeout(flush, 150); }
async function flush() {
  if (flushing) await flushing.catch(() => {});
  if (!queue.length) return;
  const ops = queue; queue = [];
  flushing = call('write', ops).then((r) => { Object.assign(S.ver, r.ver || {}); saveLocal(); })
    .catch(async (e) => {
      window.dispatchEvent(new CustomEvent('molip-save-error', { detail: e.message }));
      // 실패하면 그 표들을 서버 것으로 되돌림
      try { setSnapshot(await call('pull', [...new Set(ops.map((o) => o.table))])); } catch { /* 연결 끊김 */ }
      throw e;
    });
  return flushing;
}
addEventListener('pagehide', () => { if (queue.length) flush(); });

/* ---------- 기본값 ---------- */
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
}));
const nowIso = () => new Date().toISOString();
const todayKst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
function withDefaults(t, row) {
  const cols = SCHEMA[t] || {};
  const out = {};
  for (const c in cols) {
    const d = cols[c].d;
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      if (d.$ === 'uuid') out[c] = uuid();
      else if (d.$ === 'now') out[c] = nowIso();
      else if (d.$ === 'today') out[c] = todayKst();
      else out[c] = null;
    } else out[c] = d === undefined ? null : (Array.isArray(d) ? [...d] : d);
  }
  if (cols.id && cols.id.k === 'num') out.id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  if (!cols.id && !(t in ENGINE.PK) && out.id === undefined) out.id = uuid();
  return Object.assign(out, row);
}
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const rowsOf = (t) => (S.db[t] = S.db[t] || []);
function cascade(t, gone) {
  for (const [ct, col] of ENGINE.CASCADE[t] || []) {
    const key = t === 'families' ? 'id' : t === 'students' ? 'id' : 'id';
    const ids = new Set(gone.map((r) => r[key]));
    const rows = rowsOf(ct);
    const del = rows.filter((r) => ids.has(r[col]));
    if (!del.length) continue;
    S.db[ct] = rows.filter((r) => !ids.has(r[col]));
    cascade(ct, del);
  }
}
const err = (message) => ({ data: null, error: { message } });

// DB 제약 흉내 (한 학생에 열린 계획은 하나)
function constraint(t) {
  if (t !== 'plans') return null;
  const seen = {};
  for (const r of rowsOf('plans')) if (r.status !== '마감') { if (seen[r.student_id]) return 'duplicate key value violates unique constraint "plans_one_open"'; seen[r.student_id] = 1; }
  return null;
}

/* ---------- sb.from(...) ---------- */
function from(t) {
  const q = { table: t, mode: 'select', filters: [], order: [], limit: null, single: false, maybe: false, vals: null, onConflict: null, ret: false };
  const b = {
    select() { if (q.mode !== 'select') q.ret = true; return b; },
    insert(v) { q.mode = 'insert'; q.vals = v; return b; },
    update(v) { q.mode = 'update'; q.vals = v; return b; },
    upsert(v, o) { q.mode = 'upsert'; q.vals = v; q.onConflict = o?.onConflict ? o.onConflict.split(',').map((s) => s.trim()) : null; q.ignore = !!o?.ignoreDuplicates; return b; },
    delete() { q.mode = 'delete'; return b; },
    eq(c, v) { q.filters.push(['eq', c, v]); return b; },
    neq(c, v) { q.filters.push(['neq', c, v]); return b; },
    gt(c, v) { q.filters.push(['gt', c, v]); return b; },
    gte(c, v) { q.filters.push(['gte', c, v]); return b; },
    lt(c, v) { q.filters.push(['lt', c, v]); return b; },
    lte(c, v) { q.filters.push(['lte', c, v]); return b; },
    in(c, a) { q.filters.push(['in', c, a]); return b; },
    is(c, v) { q.filters.push(['is', c, v]); return b; },
    not(c, op, v) { q.filters.push(['not', c, op, v]); return b; },
    or(s) { q.filters.push(['or', s]); return b; },
    like(c, p) { q.filters.push(['like', c, p]); return b; },
    ilike(c, p) { q.filters.push(['ilike', c, p]); return b; },
    contains(c, a) { q.filters.push(['contains', c, a]); return b; },
    match(o) { for (const k in o) q.filters.push(['eq', k, o[k]]); return b; },
    filter(c, op, v) { q.filters.push([op, c, v]); return b; },
    order(c, o) { q.order.push([c, !(o && o.ascending === false)]); return b; },
    limit(n) { q.limit = n; return b; },
    range(a, z) { q.offset = a; q.limit = z - a + 1; return b; },
    single() { q.single = true; return b; },
    maybeSingle() { q.maybe = true; return b; },
    abortSignal() { return b; },
    then(res, rej) { return run(q).then(res, rej); },
  };
  return b;
}

async function run(q) {
  await ready;
  if (!S.token && !['teachers'].includes(q.table)) return err('로그인이 필요합니다');
  const t = q.table, rows = rowsOf(t);
  let out = [];
  if (q.mode === 'select') {
    out = clone(ENGINE.select(rows, q));
  } else if (q.mode === 'insert') {
    const list = (Array.isArray(q.vals) ? q.vals : [q.vals]).map((r) => withDefaults(t, r));
    const pk = ENGINE.pk(t);
    for (const r of list) if (rows.some((x) => pk.every((k) => ENGINE.same(x[k], r[k])))) return err(`duplicate key value violates unique constraint "${t}_pkey"`);
    rows.push(...list);
    const c = constraint(t); if (c) { S.db[t] = rows.filter((r) => !list.includes(r)); return err(c); }
    enqueue({ table: t, mode: 'insert', rows: clone(list) });
    out = clone(list);
  } else if (q.mode === 'update') {
    const hit = rows.filter((r) => ENGINE.matches(r, q.filters));
    const before = clone(hit);
    const vals = { ...q.vals };
    if (SCHEMA[t]?.updated_at && !('updated_at' in vals)) vals.updated_at = nowIso();
    hit.forEach((r) => Object.assign(r, clone(vals)));
    const c = constraint(t); if (c) { hit.forEach((r, i) => Object.assign(r, before[i])); return err(c); }
    if (hit.length) enqueue({ table: t, mode: 'update', filters: q.filters, vals });
    out = clone(hit);
  } else if (q.mode === 'upsert') {
    const keys = q.onConflict || ENGINE.pk(t);
    const list = Array.isArray(q.vals) ? q.vals : [q.vals];
    const sent = [];
    for (const one of list) {
      const ex = rows.find((r) => keys.every((k) => ENGINE.same(r[k], one[k])));
      if (ex) {
        if (q.ignore) continue;
        Object.assign(ex, clone(one));
        if (SCHEMA[t]?.updated_at && !('updated_at' in one)) ex.updated_at = nowIso();
        out.push(clone(ex)); sent.push(clone(ex));
      } else {
        const r = withDefaults(t, one); rows.push(r); out.push(clone(r)); sent.push(clone(r));
      }
    }
    const c = constraint(t); if (c) return err(c);
    if (sent.length) enqueue({ table: t, mode: 'upsert', rows: sent, keys });
  } else if (q.mode === 'delete') {
    const gone = rows.filter((r) => ENGINE.matches(r, q.filters));
    S.db[t] = rows.filter((r) => !gone.includes(r));
    cascade(t, gone);
    if (gone.length) enqueue({ table: t, mode: 'delete', filters: q.filters });
    out = q.ret ? clone(gone) : [];
  }
  if (q.mode !== 'select') saveLocal();
  if (q.single) {
    if (out.length !== 1) return err(out.length ? 'JSON object requested, multiple (or no) rows returned' : 'JSON object requested, multiple (or no) rows returned');
    return { data: out[0], error: null };
  }
  if (q.maybe) return { data: out[0] || null, error: null };
  return { data: out, error: null };
}

/* ---------- sb.rpc(...) ---------- */
// 서버에서 해야 하는 것 (로그인 확인 · 등원 코드 · 선생님 계정)
const SERVER_RPC = new Set(['family_code_exists', 'parent_lookup', 'check_in', 'current_checkin_code', 'admin_update_teacher',
  'admin_delete_teacher', 'admin_create_teacher', 'housekeeping', 'promote_grades', 'spin', 'moli_rank', 'king_settle', 'honor_recalc']);
async function rpc(name, args = {}) {
  try {
    if (name === 'parent_mode' || name === 'claim_parent' || name === 'purge_old_messages') return { data: true, error: null };
    if (name === 'push_public_key') return { data: null, error: null };
    // 상담 저장은 앱의 단계별 저장으로 (DB 함수 없음 → 앱이 예전 방식으로 저장)
    if (name === 'save_consult') return { data: null, error: { code: 'PGRST202', message: 'save_consult not found' } };
    if (name === 'mark_report_read') {
      const r = rowsOf('reports').find((x) => x.id === args.rid);
      if (r && !r.read_at) await run({ table: 'reports', mode: 'update', filters: [['eq', 'id', args.rid], ['is', 'read_at', null]], vals: { read_at: nowIso() }, order: [] });
      return { data: null, error: null };
    }
    if (SERVER_RPC.has(name)) {
      await flush();
      const r = await call('rpc', name, args);
      keepLogin(r);
      if (r && r.tables) setSnapshot(r);
      return { data: r ? r.data : null, error: null };
    }
    return { data: null, error: { message: `지원하지 않는 기능: ${name}` } };
  } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
}

// 내 아이디 · 비밀번호를 바꾸면 서버가 새 로그인 표를 줌 → 바꿔 끼워서 로그인 유지
function keepLogin(r) {
  if (!r || !r.token) return;
  S.token = r.token;
  if (r.email) { S.email = r.email; if (S.me) S.me.email = r.email; }
  saveLocal();
}
/* ---------- sb.auth ---------- */
function clearSession() {
  S.token = null; S.email = null; S.me = null; S.db = {}; S.ver = {}; S.win = {};
  try { localStorage.removeItem(KEY); } catch { /* */ }
  clearInterval(pollT);
}
const auth = {
  async getSession() {
    await ready;
    return { data: { session: S.token ? { user: { email: S.email }, access_token: S.token } : null } };
  },
  async signInWithPassword({ email, password }) {
    try {
      const r = await call('login', email, password);
      S.token = r.token; S.email = email; S.me = r.me; S.db = {}; S.ver = {};
      setSnapshot(r.snap);
      ready = Promise.resolve(); startPoll();
      return { data: { session: { user: { email } } }, error: null };
    } catch (e) { return { data: null, error: { message: e.message || 'Invalid login credentials' } }; }
  },
  // 학생 · 학부모 '가입' = 로그인과 같음 (시트에는 따로 계정이 없음)
  async signUp({ email, password }) { const r = await auth.signInWithPassword({ email, password }); return r.error ? r : { data: { session: {} }, error: null }; },
  async updateUser({ password }) {
    try { keepLogin(await call('rpc', 'change_password', { password })); return { error: null }; } catch (e) { return { error: { message: e.message } }; }
  },
  async signOut() { clearSession(); return { error: null }; },
  onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
};

export const sb = { from, rpc, auth, flush, poll };

// 다른 계정 만들기용 (선생님 추가) → 서버에서 계정만 만듦
export const sbSide = () => ({
  auth: {
    async signUp({ email, password }) {
      const r = await rpc('admin_create_teacher', { email, password });
      return { error: r.error };
    },
    async signOut() { return { error: null }; },
  },
});

// 선생님: 아이디 kkb → t-kkb@molipgwan.app
export const teacherEmail = (id) => `t-${String(id).trim().toLowerCase()}@molipgwan.app`;
export const familyEmail = (code) => `f${code}@molipgwan.app`;
export const familyPassword = (code) => `molip-${code}-u2m`;
export const isTeacherEmail = (email) => /^t-/.test(email || '');
export const isFamilyEmail = (email) => /^(f\d{4}(\d{4})?|p\d{4}-[0-9a-f]{8})@/.test(email || '');
export const isParentEmail = (email) => /^p\d{4}-[0-9a-f]{8}@/.test(email || '');
export const parentEmail = (code, fid) => `p${code}-${String(fid).slice(0, 8)}@molipgwan.app`;
export const parentPassword = (code) => `molip-pa-${code}-u2m`;
