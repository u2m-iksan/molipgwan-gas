// 선생님 · 전체 현황(상황판): 자리순 학생 카드, 빨강·주황·초록 + 몰입 중 · 오늘 순공 · (토) 등원 상태
import { renderStudents } from './students.js';
import { $, $$, esc, toast, sheet, X, fadeOut } from '../ui.js';
import { teacherAttendance, deleteAttendance, editOuting } from '../data/student.js';
import { isoDow, today } from '../date.js';
import { loadOverview, judge } from '../data/overview.js';
import { shortWhy } from '../data/att-rules.js';
import { loadOpenRequests, checkRequests } from '../data/schedules.js';
import { loadPending, loadRecentDecided, decide, undoDecide, reqWhen, markAbsent, unmarkAbsent } from '../data/requests.js';
import { housekeepNow } from '../data/chat.js';
import { sb } from '../sb.js';
import { openOutSheet } from '../views/out-sheet.js';
import { loadStudents } from '../data/students.js';
import { loadNoteSummary, setContact } from '../data/notes.js';

const COLOR = { red: '확인 필요', orange: '주의', green: '양호' };
const bySeat = (a, b) => {
  return a.name.localeCompare(b.name, 'ko');
};
const hm = (sec) => { const m = Math.floor(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
const clock = () => new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });

export async function renderOverview(body, { me } = {}) {
  const st = { filter: '전체', level: '전체', data: null, list: [], timer: null };
  const sat = true;   // 매일 출결 기준 (전엔 토요일만)

  body.innerHTML = `
    <div class="t-head"><h2>전체 현황 <span class="count" id="ov-at"></span></h2><div class="spacer"></div>
      <div class="seg" id="ov-l">${['전체', '중등', '고등'].map((l) => `<button type="button" data-v="${l}">${l}</button>`).join('')}</div></div>
    <div class="mg-tabs mg-5" id="ov-f"></div>
    <div id="ov-ret"></div>
    <div id="ov-grid" class="ov-grid"><div class="card empty">불러오는 중</div></div>
    <div id="ov-stu" class="ov-stu"></div>`;
  // 학생 관리: 현황 카드 아래 전체 학생 목록 (카드 누르면 학생 정보 열기)
  const stuApi = renderStudents($('#ov-stu'), { me });

  $('#ov-f').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.filter = b.dataset.v; paint(); });
  const lv = $('#ov-l');
  lv.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.level = b.dataset.v; paint(); });

  // 학생 신청 (결석 · 외출 · 코칭 변경) → 승인 · 반려
  async function loadRq() {
    const box = $('#ov-rq'); if (!box) return;
    let list = [], done = [];
    try { [list, done] = await Promise.all([loadPending(), loadRecentDecided(3)]); } catch { box.innerHTML = ''; return; }
    if (!list.length && !done.length) { box.innerHTML = ''; return; }
    const stu = (id) => st.list.find((s) => s.id === id) || {};
    const KP = { 결석: 'pill-red', 외출: 'pill-orange', '코칭 변경': 'pill-blue' };
    box.innerHTML = `<section class="card ov-req ov-rq"><div class="ov-req-h"><h3>학생 신청 ${list.length ? `<span>${list.length}</span>` : ''}</h3></div>
      <ul>${list.map((r) => `<li data-rq="${esc(r.id)}"><span class="pill ${KP[r.kind] || 'pill-gray'}">${esc(r.kind)}</span>
        <b>${esc(stu(r.student_id).name || '')}</b><span class="ov-req-s">${esc(reqWhen(r))}${r.reason ? `, ${esc(r.reason)}` : ''}</span>
        <span class="ov-rq-b"><button type="button" class="btn btn-sm btn-gray" data-no>반려</button><button type="button" class="btn btn-sm btn-primary" data-ok>승인</button></span></li>`).join('')}
      ${done.map((r) => `<li class="done" data-rq="${esc(r.id)}"><span class="pill pill-gray">${esc(r.kind)}</span>
        <b>${esc(stu(r.student_id).name || '')}</b><span class="ov-req-s">${esc(reqWhen(r))}, <em class="${r.status === '승인' ? 'ok' : 'no'}">${esc(r.status)}</em>${r.kind === '코칭 변경' && r.status === '승인' ? ', 코칭 탭에서 옮겨 주세요' : ''}</span>
        <button type="button" class="link-s" data-undo>되돌리기</button></li>`).join('')}</ul></section>`;
    const all = [...list, ...done];
    box.querySelectorAll('[data-rq]').forEach((li) => li.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const r = all.find((x) => x.id === li.dataset.rq);
      b.disabled = true;
      try {
        if (b.dataset.undo !== undefined) await undoDecide(r);
        else await decide(r, b.dataset.ok !== undefined, me?.name || '선생님');
        toast(b.dataset.undo !== undefined ? '되돌렸습니다' : b.dataset.ok !== undefined ? '승인했습니다' : '반려했습니다');
        load();
      } catch (ex) { toast('저장 실패: ' + ex.message); b.disabled = false; }
    }));
  }

  // 학원 일정 변경 알림 (학생이 바꾼 것, 선생님 확인 전)
  async function loadReq() {
    const box = $('#ov-req'); if (!box) return;
    let reqs = [];
    try { reqs = await loadOpenRequests(); } catch { box.innerHTML = ''; return; }
    if (!reqs.length) { box.innerHTML = ''; return; }
    const name = (id) => st.list.find((s) => s.id === id)?.name || '';
    const when = (t) => !t ? '' : new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    box.innerHTML = `<section class="card ov-req"><div class="ov-req-h"><h3>학원 일정 변경 <span>${reqs.length}</span></h3>
        <button type="button" class="btn btn-gray btn-sm" id="req-all">모두 확인</button></div>
      <ul>${reqs.map((r) => `<li><span class="pill ${/취소|삭제/.test(r.action) ? 'pill-red' : r.action === '변경' || r.action === '휴강' ? 'pill-orange' : 'pill-blue'}">${esc(r.action)}</span>
        <b>${esc(name(r.student_id))}</b><span class="ov-req-s">${esc(r.summary)}</span><time>${when(r.created_at)}</time>
        <button type="button" class="link-s" data-req="${esc(r.id)}">확인</button></li>`).join('')}</ul></section>`;
    const done = async (ids) => { try { await checkRequests(ids, me?.name || '선생님'); loadReq(); } catch (e) { toast('저장 실패: ' + e.message); } };
    $('#req-all').addEventListener('click', () => done(reqs.map((r) => r.id)));
    box.querySelectorAll('[data-req]').forEach((b) => b.addEventListener('click', () => done([b.dataset.req])));
  }

  // 학생 상태 정리: 복귀일이 지난 휴원생 → 재원 / 상담에서 '이번 주로 퇴원' 표시한 재원생 → 퇴원
  async function loadRet() {
    const box = $('#ov-ret'); if (!box) return;
    let ret = [], leave = [];
    try {
      const t = today();
      const [hu, lv] = await Promise.all([
        sb.from('students').select('id,name,grade,return_on').eq('status', '휴원').lte('return_on', t),
        sb.from('coachings').select('student_id,scheduled_on').eq('is_leaving', true).lte('scheduled_on', t),
      ]);
      ret = hu.data || [];
      const ids = [...new Set((lv.data || []).map((x) => x.student_id))];
      if (ids.length) leave = ((await sb.from('students').select('id,name,grade').eq('status', '재원').in('id', ids)).data || []);
    } catch { box.innerHTML = ''; return; }
    if (!ret.length && !leave.length) { box.innerHTML = ''; return; }
    const row = (s, kind) => `<li><span class="pill ${kind === 'ret' ? 'pill-blue' : 'pill-gray'}">${kind === 'ret' ? '복귀일 지남' : '퇴원 예정'}</span>
      <b>${esc(s.name)}</b><span class="ov-req-s">${esc(s.grade || '')}${kind === 'ret' ? `, 복귀 예정 ${Number(s.return_on.slice(5, 7))}/${Number(s.return_on.slice(8))}` : ', 상담에서 이번 주로 퇴원 표시'}</span>
      <button type="button" class="link-s" data-st="${kind === 'ret' ? '재원' : '퇴원'}" data-sid="${esc(s.id)}">${kind === 'ret' ? '재원으로' : '퇴원 처리'}</button></li>`;
    box.innerHTML = `<section class="card ov-req"><div class="ov-req-h"><h3>학생 상태 확인 <span>${ret.length + leave.length}</span></h3></div>
      <ul>${ret.map((s) => row(s, 'ret')).join('')}${leave.map((s) => row(s, 'leave')).join('')}</ul></section>`;
    box.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      const patch = b.dataset.st === '재원' ? { status: '재원', return_on: null } : { status: '퇴원' };
      const { error } = await sb.from('students').update(patch).eq('id', b.dataset.sid);
      if (error) { b.disabled = false; return toast('저장 실패: ' + error.message, 'bad'); }
      toast(b.dataset.st === '재원' ? '재원으로 바꿨습니다' : '퇴원 처리했습니다');
      await fadeOut(b.closest('li')); loadRet(); load(); stuApi.then((a) => a?.reload?.());
    }));
  }

  // 토요일 출결 수정 (선생님): 오늘 기록 보기·삭제 + 등원/외출/복귀/하원 추가(시각 지정)
  function attEditor(stu) {
    if (!stu) return;
    const nowT = () => new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
    const f = { kind: '등원', reason: '', time: nowT(), back: '' };
    const m = sheet(`<div class="modal modal-m" role="dialog" aria-label="출결 수정">
      <div class="drawer-head"><h3>${esc(stu.name)} <span class="h-sub">오늘 출결</span></h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body" id="ae"></div></div>`, 'center');
    const tm = (iso) => new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
    const draw = () => {
      const rows = stu.attRows || [];
      $('#ae', m).innerHTML = `
        <ul class="ae-list">${rows.length ? rows.map((r) => `<li><time>${tm(r.at)}</time><b>${esc(r.kind)}</b>
          <span>${esc([shortWhy(r.reason), r.expect_back ? r.expect_back.slice(0, 5) + ' 복귀 예정' : '', r.auto ? '자동' : ''].filter(Boolean).join(', '))}</span>
          <button type="button" class="icon-btn sm" data-del="${esc(r.id)}" aria-label="삭제">${X}</button></li>`).join('') : '<li class="sub">기록이 없습니다.</li>'}</ul>
        <div class="field"><span class="lbl">추가</span><div class="seg seg-wide" id="ae-k">${['등원', '외출', '복귀', '하원'].map((k) => `<button type="button" data-v="${k}" class="${f.kind === k ? 'on' : ''}">${k}</button>`).join('')}</div></div>
        <div class="row2"><div class="field"><label for="ae-t">시각</label><div class="input"><input type="time" id="ae-t" value="${f.time}"></div></div>
          ${f.kind === '외출' ? `<div class="field"><label for="ae-b">복귀 예정</label><div class="input"><input type="time" id="ae-b" value="${f.back}"></div></div>` : ''}</div>
        ${['외출', '하원'].includes(f.kind) ? `<div class="field"><span class="lbl">사유</span><div class="seg seg-wide" id="ae-r">${['학원', '식사', '기타'].map((r) => `<button type="button" data-v="${r}" class="${f.reason === r ? 'on' : ''}">${r}</button>`).join('')}</div></div>` : ''}
        <p class="err" id="ae-err"></p>
        <button type="button" class="btn btn-primary btn-block" id="ae-go">${f.kind} 기록</button>`;
    };
    draw();
    const reload = async () => { await load(); stu = st.list.find((x) => x.id === stu.id) || stu; draw(); };
    m.addEventListener('input', (e) => { if (e.target.id === 'ae-t') f.time = e.target.value; if (e.target.id === 'ae-b') f.back = e.target.value; });
    m.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.closest('#ae-k')) { f.kind = b.dataset.v; f.reason = ''; return draw(); }
      if (b.closest('#ae-r')) { f.reason = b.dataset.v; return draw(); }
      if (b.dataset.del) { try { await deleteAttendance(b.dataset.del); await fadeOut(b.closest('li') || b.parentElement); toast('삭제되었습니다'); reload(); } catch (x) { toast('삭제 실패: ' + x.message); } return; }
      if (b.id === 'ae-go') {
        if (!f.time) return ($('#ae-err', m).textContent = '시각을 입력하세요.');
        try { await teacherAttendance(stu.id, f); toast(`${f.kind} 기록되었습니다`); f.time = nowT(); f.back = ''; reload(); }
        catch (x) { $('#ae-err', m).textContent = '저장 실패: ' + x.message; }
      }
    });
  }

  async function load() {
    if (sat && new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hour12: false }) >= 20) await housekeepNow();
    try { st.data = await loadOverview(); }
    catch (e) { $('#ov-grid').innerHTML = `<div class="card empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    st.list = judge(st.data).sort(bySeat);
    loadRet();
    $('#ov-at') && ($('#ov-at').textContent = `${clock()} 기준`);
    paint();
  }

  function paint() {
    const grid = $('#ov-grid'); if (!grid) return;
    const lvl = st.list.filter((s) => st.level === '전체' || s.grade.startsWith(st.level === '중등' ? '중' : '고'));
    // 위 다섯 칸 = 요약이자 필터 (전체 / 등원 / 지각 / 등원 예정 / 하원)
    //  지각 = 등원 시각이 지났는데 안 옴(무단) + 외출했다가 복귀 시각을 넘김
    //  등원 예정 = 아직 등원 시각 전이거나, 학교 · 학원 일정 때문에 못 오는 중 (사유가 카드에 보임)
    const came = (s) => (s.attRows || []).length > 0;
    const left = (s) => s.att?.kind === '하원' || (came(s) && s.closed) || s.absent;   // 하원(자동 하원 포함) · 운영 끝난 뒤 · 오늘 결석
    const lateBack = (s) => came(s) && !left(s) && s.att?.kind === '외출' && s.alert?.kind === 'late';
    const noShow = (s) => !came(s) && !s.absent;
    const G = { on: (s) => came(s) && !left(s) && !lateBack(s), late: (s) => lateBack(s) || (noShow(s) && s.alert?.kind === 'late'),
      wait: (s) => noShow(s) && s.alert?.kind !== 'late', gone: left };
    const cnt = (f) => lvl.filter(f).length;
    const redN = cnt((s) => s.color === 'red'), outN = cnt((s) => G.on(s) && s.att?.kind === '외출'), backN = cnt(lateBack), busyN = cnt((s) => G.wait(s) && s.alert?.kind === 'sched');
    const tiles = [['전체', '전체', lvl.length, redN ? `계획 확인 ${redN}명` : '재원생', false],
      ['on', '등원', cnt(G.on), `몰입 중 ${cnt((s) => G.on(s) && s.on)}명${outN ? ` 외출 ${outN}명` : ''}`, false],
      ['late', '지각', cnt(G.late), backN ? `미복귀 ${backN}명` : cnt(G.late) ? '연락 필요' : '없음', cnt(G.late) > 0],
      ['wait', '등원 예정', cnt(G.wait), busyN ? `일정 중 ${busyN}명` : '등원 전', false],
      ['gone', '하원', cnt(G.gone), cnt((s) => s.absent) ? `결석 ${cnt((s) => s.absent)}명` : '오늘 귀가', false]];
    $('#ov-f').innerHTML = tiles.map(([v, label, c, sub, warn]) => `<button type="button" class="mg-tab${st.filter === v ? ' on' : ''}" data-v="${v}" aria-pressed="${st.filter === v}">
      <span class="mg-l"><b>${label}</b><small>${sub}</small></span><span class="mg-n${warn ? ' warn' : ''}${c ? '' : ' zero'}"><b>${c}</b></span></button>`).join('');
    $$('button', lv).forEach((b) => b.classList.toggle('on', b.dataset.v === st.level));
    const list = lvl.filter((s) => st.filter === '전체' || G[st.filter](s));
    if (!list.length) { grid.innerHTML = `<div class="card empty">${st.list.length ? '해당 학생이 없습니다.' : '재원 학생이 없습니다.'}</div>`; return; }
    // 오늘 등원한 학생 / 아직 안 온 학생으로 나눔
    //  등원: 몰입 중 → 외출 → 하원 · 미등원: 늦은 학생 → 일정 중(학교·학원) → 등원 예정 · 각각 이름순
    const inRank = (s) => (s.on ? 0 : s.att?.kind === '외출' ? 1 : s.att?.kind === '하원' ? 2 : 1);
    const waitRank = (s) => (s.alert?.kind === 'late' ? 0 : s.autoOut ? 1 : 2);
    const by = (f) => (x, y) => (f(x) - f(y)) || bySeat(x, y);
    if (st.filter === 'late') return paintAbsent(grid, list.filter(G.late).sort(by(waitRank)));   // 지각: 연락용 목록
    const groups = [['등원', list.filter(G.on).sort(by(inRank)), 'on'], ['지각', list.filter(G.late).sort(by(waitRank)), 'off'], ['등원 예정', list.filter(G.wait).sort(by(waitRank)), 'wait'], ['하원', list.filter(left), 'gone']];
    grid.innerHTML = groups.filter(([, a]) => a.length).map(([t, a, k]) => `
      <section class="ov-sec ${k}"><h3>${t}<span>${a.length}</span></h3>
        <div class="ov-cards">${a.map(card).join('')}</div></section>`).join('');
    $$('.ov-card', grid).forEach((c) => c.addEventListener('click', (e) => {
      const q = e.target.closest('[data-do]');
      if (q) return quickAtt(st.list.find((x) => x.id === c.dataset.id), q.dataset.do, q);
      const a = e.target.closest('[data-att]');
      if (a) return attEditor(st.list.find((x) => x.id === a.dataset.att));
      stuApi.then((api) => api?.open(c.dataset.id));
    }));
  }

  /* ---------- 미등원 목록: 전화 → 연락 결과(O 받음 / X 안 받음) → 메모 ---------- */
  const IC_O = (c) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="6.5" fill="none" stroke="${c}" stroke-width="2.2"/></svg>`;
  const IC_X = (c) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  const IC_MEMO = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 5h14v10H9l-4 4V5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  const hhmm = (iso) => new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
  async function paintAbsent(grid, list) {
    if (!st.phones) { grid.innerHTML = '<div class="card empty">불러오는 중</div>'; }
    try {
      const [ph, notes] = await Promise.all([st.phones || loadStudents().then((l) => new Map(l.map((x) => [x.id, x]))), loadNoteSummary()]);
      st.phones = ph; st.notes = notes;
    } catch (e) { grid.innerHTML = `<div class="card empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    if (st.filter !== 'late' || !$('#ov-grid')) return;
    const nowMin = (() => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); return n.getHours() * 60 + n.getMinutes(); })();
    const t2 = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    const dur = (n) => (n >= 60 ? `${Math.floor(n / 60)}시간${n % 60 ? ` ${n % 60}분` : ''}` : `${n}분`);
    const tel = (p) => (p ? `<a class="ab-tel" href="tel:${esc(p.replace(/[^0-9+]/g, ''))}">${esc(p)}</a>` : '<span class="ab-tel none">없음</span>');
    const ck = (s, target) => {
      const n = st.notes.contact.get(`${s.id}|${target}`);
      return n ? `<button type="button" class="ab-ck ${n.result === 'o' ? 'ok' : 'no'}" data-fx="ck:${esc(s.id)}:${target}" data-ct="${target}" data-r="" aria-label="${target} ${n.result === 'o' ? '받음' : '안 받음'}, 다시 고르기">${n.result === 'o' ? IC_O('currentColor') : IC_X('currentColor')}${hhmm(n.created_at)}</button>`
        : `<span class="ab-ox"><button type="button" data-ct="${target}" data-r="o" aria-label="${target} 받음">${IC_O('#B0B8C1')}</button><button type="button" data-ct="${target}" data-r="x" aria-label="${target} 안 받음">${IC_X('#B0B8C1')}</button></span>`;
    };
    grid.innerHTML = `<section class="ov-sec off"><h3>지각<span>${list.length}</span></h3>
      <div class="card ab"><div class="ab-row ab-head"><span>학생</span><span>학생 번호</span><span>부모님 번호</span><span>학생 연락</span><span>부모님 연락</span><span>메모</span><span></span></div>
      ${list.map((s) => { const p = st.phones.get(s.id) || {}, late = s.alert?.kind === 'late', n = st.notes.count.get(s.id) || 0, last = st.notes.last.get(s.id);
        const away = s.att?.kind === '외출';   // 외출했다가 복귀 시각을 넘긴 학생
        const sub = away ? `외출, ${s.alert.text}` : late ? `${t2(s.alert.exp)} 등원 예정, ${dur(Math.max(0, nowMin - s.alert.exp))} 지남` : s.alert?.exp != null ? `${t2(s.alert.exp)} 등원 예정` : (s.alert?.text || '');
        return `<div class="ab-item" data-fx="ab:${esc(s.id)}" data-id="${esc(s.id)}"><div class="ab-row">
          <span class="ab-who"><span><b>${esc(s.name)}</b><small>${esc(s.grade)}</small></span><em class="${late ? 'late' : ''}">${esc(sub)}</em></span>
          ${tel(p.student_phone)}${tel(p.parent_phone)}${ck(s, '학생')}${ck(s, '부모님')}
          <button type="button" class="ab-memo${n ? ' has' : ''}" data-memo>${IC_MEMO}메모${n ? ` ${n}` : ''}</button>
          <span class="ab-acts">${away ? '<button type="button" class="ab-in" data-in="수정">수정</button>' : ''}<button type="button" class="ab-in" data-in="${away ? '복귀' : '등원'}">${away ? '복귀' : '등원'}</button></span></div>
          ${last ? `<p class="ab-last"><b>오늘 메모</b> ${hhmm(last.created_at)} ${esc(last.body || '')}</p>` : ''}</div>`; }).join('')}</div></section>`;
    $$('.ab-item', grid).forEach((row) => row.addEventListener('click', async (e) => {
      const s = st.list.find((x) => x.id === row.dataset.id); if (!s) return;
      const c = e.target.closest('[data-ct]');
      if (c) { c.disabled = true; try { await setContact(s.id, c.dataset.ct, c.dataset.r || null, me?.name); } catch (x) { toast('저장 실패: ' + x.message); c.disabled = false; } return; }
      if (e.target.closest('[data-memo]')) return stuApi.then((api) => api?.open(s.id, 'memo', '미등원'));
      const q = e.target.closest('[data-in]');
      if (q) return quickAtt(s, q.dataset.in || '등원', q);
    }));
  }
  // 메모 · 연락이 바뀌면 (학생 창에서 적은 것 포함) 목록을 다시 그림
  const onNotes = () => { if (!$('#ov-grid')) return window.removeEventListener('notes-changed', onNotes); if (st.filter === 'late') paint(); };
  window.addEventListener('notes-changed', onNotes);

  // 카드에서 바로 누르는 출결: 지금 상태에서 할 수 있는 것만
  const quick = (s) => { const k = s.att?.kind; if (s.absent) return ['결석 취소']; if (!s.closed && !(s.attRows || []).length) return ['등원', '결석']; return s.closed && k !== '등원' && k !== '복귀' && k !== '외출' ? [] : !k || k === '하원' ? ['등원'] : k === '외출' ? ['수정', '복귀', '하원'] : ['외출', '하원']; };
  const nowT = () => new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
  async function quickAtt(stu, kind, el) {
    const put = async (f) => {
      try { await teacherAttendance(stu.id, { time: nowT(), ...f }); toast(`${stu.name} ${f.kind} ${nowT()}`); await load(); }
      catch (x) { toast('저장 실패: ' + x.message); }
    };
    if (kind === '결석 취소') {
      try { await unmarkAbsent(stu.id); toast(`${stu.name} 결석 취소`); await load(); } catch (x) { toast('실패: ' + x.message); }
      return;
    }
    if (kind === '결석') {   // 한 번 더 눌러 확인
      if (!el.classList.contains('arm')) { el.classList.add('arm'); el.textContent = '결석 확인'; setTimeout(() => { if (el.isConnected) { el.classList.remove('arm'); el.textContent = '결석'; } }, 3000); return; }
      try { await markAbsent(stu.id, me?.name); toast(`${stu.name} 오늘 결석`); await load(); } catch (x) { toast('실패: ' + x.message); }
      return;
    }
    if (kind === '수정') return openOutSheet(stu, { teacher: true, edit: stu.att, onPick: async (r) => {
      try { await editOuting(stu.att, r); toast(r.kind === '하원' ? `${stu.name} 하원으로 수정` : `${stu.name} ${r.back} 복귀 예정으로 수정`); await load(); } catch (x) { toast('저장 실패: ' + x.message); }
    } });
    if (kind === '외출') return openOutSheet(stu, { teacher: true, onPick: (r) => put(r) });
    if (kind === '하원' && !el.classList.contains('arm')) {   // 하원은 한 번 더 눌러 확인 (스톱워치가 멈춤)
      el.classList.add('arm'); el.textContent = '하원 확인'; setTimeout(() => { if (el.isConnected) { el.classList.remove('arm'); el.textContent = '하원'; } }, 3000); return;
    }
    put({ kind });
  }

  function card(s) {
    const on = s.on, run = s.active && !s.active.paused_at;
    const t = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(11, 16);
    // 오른쪽 위: 지금 상태 하나만
    const state = on ? `<span class="oc-st on" title="${run ? `${esc(s.active.subject)} 몰입 중` : '몰입 중'}"><i></i><span>${run ? `${esc(s.active.subject)} 몰입 중` : '몰입 중'}</span></span>`
      : s.closed ? '' : !sat && s.active ? '<span class="oc-st pause">일시정지</span>' : '';
    // 토요일 출결 (눌러서 수정)
    // 외출: 어디 + 복귀 예정 (짧게 한 줄)
    const attPill = s.absent ? '<span class="pill pill-gray">결석</span>' : s.out ? `<span class="pill ${s.autoOut ? (s.out.name === '결석' ? 'pill-red' : 'pill-gray') : 'pill-orange'}" title="${s.autoOut ? '일정 시간이라 자동 표시' : esc(`외출, ${s.out.name}${s.out.back ? ` ~${s.out.back}` : ''}`)}"><span class="pl-t">${esc(s.autoOut ? s.out.name : (!s.out.name || s.out.name === '기타' || s.out.name === '외출' ? '외출' : s.out.name))}</span>${s.out.back && s.out.name !== '결석' ? `<small>~${s.out.back}</small>` : ''}</span>`
      : !s.att ? (s.alert?.kind === 'late' ? '<span class="pill pill-red">지각</span>' : `<span class="pill pill-gray">${s.alert?.exp != null ? `${String(Math.floor(s.alert.exp / 60)).padStart(2, '0')}:${String(s.alert.exp % 60).padStart(2, '0')} 등원 예정` : esc(s.alert?.text || '등원 전')}</span>`)
        : s.att.kind === '하원' ? `<span class="pill pill-gray">하원 ${t(s.att.at)}</span>` : `<span class="pill pill-green">${esc(s.att.kind)} ${t(s.att.at)}</span>`;
    const issues = [...(s.alert?.text && s.alert.kind !== 'sched' && s.alert.kind !== 'expect' ? [[s.alert.kind === 'late' ? 'red' : 'orange', s.alert.text]] : []), ...s.reasons.map((r) => [s.color, r])];
    return `<button type="button" class="ov-card oc${s.att?.kind === '외출' && !s.closed ? ' is-away' : ''}" data-fx="ov:${st.filter}:${st.level}:${esc(s.id)}:${s.absent ? 'x' : !(s.attRows || []).length ? 'w' : s.att?.kind === '하원' ? 'g' : 'i'}" data-fx-s="${esc(s.att?.kind || '')}" data-id="${esc(s.id)}">
      <div class="oc-h"><b class="oc-name">${esc(s.name)}</b><span class="oc-grade">${esc(s.grade)}</span>${state}</div>
      <div class="oc-time"><span>오늘 순공</span><b>${s.todaySec ? hm(s.todaySec) : '-'}</b></div>
      ${issues.length ? `<ul class="oc-iss">${issues.map(([, x]) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<div class="oc-ok">특이사항 없음</div>'}
      ${sat ? `<div class="oc-att"><span class="ov-att" data-att="${esc(s.id)}" role="button" tabindex="0" title="출결 기록 고치기">${attPill}</span><span class="oc-acts">${quick(s).map((k) => `<span class="oc-act" role="button" tabindex="0" data-do="${k}">${k}</span>`).join('')}</span></div>` : ''}
    </button>`;
  }

  await load();
  // 1분마다 갱신 (화면을 떠나면 멈춤)
  const token = {}; body._view = token;
  let day = today();
  st.timer = setInterval(() => {
    if (body._view !== token || !$('#ov-grid')) return clearInterval(st.timer);
    if (day !== today()) { day = today(); stuApi.then((a) => a?.reload?.()).then(load); return; }   // 날이 바뀜: 등원 예정 · 퇴원 예정 처리
    load();
  }, 60000);
  stuApi.then(() => { if ($('#ov-grid')) load(); });   // 방금 명단에 올라간 학생까지
}
