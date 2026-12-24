// 학기 / 방학(윈터/썸머스쿨)을 따로 봄: 학기 = 주 1회, 방학 = 주 2회(플랜 코칭 · 점검 코칭). 지금 어느 쪽인지는 설정에 적어 둔 기간으로 자동
// 선생님 · 코칭: 맨 위 이전/현재/다음 타임 → 아래 코칭 요일별 시간표(보기용)
// 이름을 누르면 상담이 열림 · [시간 변경]을 켜면 학생을 끌어다(또는 눌러서) 다른 칸으로 옮겨 코칭 시간을 바꿈 (오늘부터 적용)
import { $, $$, esc, toast, sheet, X } from '../ui.js';
import { DOW, DAYS, today, isoDow, toMin, toTime, hm, mondayOf, addDays, short, slotOver } from '../date.js';
import { loadStudents } from '../data/students.js';
import { modeLabel, weekDays } from '../data/att-rules.js';
import { loadWeekCoachings, loadOpenPlans, scheduledOn } from '../data/coaching.js';
import { getCoachConfig, saveCoachConfig, slotTimes, loadCoachingRows, loadAllFixedSchedules, setCoachingSlot, loadCoachMoves, setCoachMakeup, coachMode, COACH_TYPES, coachTypeOf, mealOf } from '../data/schedules.js';

const SEEN = new Set();
// 코칭 종류 표시: 선 아이콘 + 글자 (플랜 = 연필, 점검 = 돋보기)
const svg = (d) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MEAL_IC = svg('<path d="M7 3v8M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3M7 11v10"/><path d="M17 21V3c-2.2 1.2-3.5 3.6-3.5 6.5S15 13 17 13"/>');
const TY_IC = { 플랜: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'), 점검: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/><path d="M8.6 11.2l1.7 1.7 3.1-3.3"/>') };
export async function renderCoaching(body) {
  const thisMon = mondayOf(today());
  const WEEKS = 4;   // 이번 주 포함 4주까지 넘겨 보기
  const st = { term: coachMode(), cfg: null, students: [], rows: [], moves: new Map(), fixed: [], done: new Map(), open: new Map(), mon: thisMon, edit: false, sel: null, busy: false, hl: null };
  const live = () => st.term === coachMode();          // 지금 운영 중인 쪽을 보고 있는지
  const isNow = () => st.mon === thisMon && live();
  const types = () => COACH_TYPES[st.term];
  const md = (d) => short(d).replace(/\(.\)/, '');
  const weekName = (mon) => `${Number(mon.slice(5, 7))}월 ${Math.ceil(Number(mon.slice(8, 10)) / 7)}주`;
  const onDay = (weekday) => scheduledOn(weekday, st.mon);
  const token = {}; body._view = token;   // 다른 탭으로 바뀌면 타이머 중지용

  body.innerHTML = `
    <div class="t-head">
      <div class="wk-nav co-wk"><button type="button" class="icon-btn sm" id="co-prev" aria-label="이전 주"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
        <h2 id="co-title"></h2>
        <button type="button" class="icon-btn sm" id="co-next" aria-label="다음 주"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></div>
      <span class="count" id="cfgLabel"></span>
      <div class="co-stat" id="co-stat"></div>
      <div class="spacer"></div>
      <div class="seg co-term" id="co-term">${['학기', '방학'].map((m) => `<button type="button" data-m="${m}">${modeLabel(m)}${m === coachMode() ? '<i title="지금 운영 중"></i>' : ''}</button>`).join('')}</div>
      <button type="button" class="btn btn-gray btn-sm" id="co-today" hidden>이번 주로</button>
      <button type="button" class="btn btn-gray btn-sm" id="co-mk">+ 보강</button>
      <button type="button" class="btn btn-gray btn-sm" id="cfgBtn">설정</button>
    </div>
    <div class="co-editbar" id="co-editbar" hidden><span id="co-edit-t"></span>
      <button type="button" class="btn btn-primary btn-sm" id="co-done">완료</button></div>
    <section class="now-row" id="now"></section>
    <div class="coach-wrap">
      <div class="card table-card coach-grid" id="grid"><div class="empty">불러오는 중</div></div>
      <aside class="card coach-side" id="side"></aside>
    </div>`;

  $('#cfgBtn').addEventListener('click', openSettings);
  $('#co-mk').addEventListener('click', () => openMakeup());
  $('#co-stat').addEventListener('click', (e) => { const b = e.target.closest('[data-hl]'); if (!b || b.disabled) return; st.hl = st.hl === b.dataset.hl ? null : b.dataset.hl; draw(); });
  const paintTerm = () => {
    $$('#co-term button').forEach((b) => b.classList.toggle('on', b.dataset.m === st.term));
    $('#co-edit-t').innerHTML = `옮길 칸을 누르세요, <b>${live() ? '오늘부터 적용' : `${modeLabel(st.term)} 기간이 되면 적용`}</b>, 미배정 칸에 놓으면 해제`;
  };
  $('#co-term').addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]'); if (!b || b.dataset.m === st.term) return;
    st.term = b.dataset.m; st.sel = null; st.mon = thisMon; paintTerm(); reload();
  });
  paintTerm();
  const setEdit = (on) => {
    st.edit = on; st.sel = null;
    if (on && st.mon !== thisMon) { st.mon = thisMon; reload(); }
    $('#co-editbar').hidden = !on;
    $('.coach-wrap').classList.toggle('picking', on);
    if (st.cfg) draw();
  };
  $('#co-done').addEventListener('click', () => setEdit(false));
  const go = (mon) => { st.mon = mon; reload(); };
  $('#co-prev').addEventListener('click', () => { if (st.mon > addDays(thisMon, -7 * (WEEKS - 1))) go(addDays(st.mon, -7)); });
  $('#co-next').addEventListener('click', () => { if (st.mon < thisMon) go(addDays(st.mon, 7)); });
  $('#co-today').addEventListener('click', () => go(thisMon));
  function paintWeek() {
    $('#co-title').textContent = live() ? `${weekName(st.mon)} 코칭` : `${modeLabel(st.term)} 코칭 배정`;
    $('#co-prev').hidden = $('#co-next').hidden = !live();
    $('#co-prev').disabled = st.mon <= addDays(thisMon, -7 * (WEEKS - 1));
    $('#co-next').disabled = st.mon >= thisMon;
    $('#co-today').hidden = st.mon === thisMon;
    $('#now').hidden = !isNow();
    $('#co-mk').hidden = !isNow();
  }

  async function reload() {
    try {
      const term = st.term;
      const [cfg, students, rows, fixed, done, open] = await Promise.all([
        getCoachConfig(term), loadStudents(), loadCoachingRows(term), loadAllFixedSchedules(), loadWeekCoachings(st.mon), loadOpenPlans()]);
      if (term !== st.term) return;   // 불러오는 사이 학기 / 방학을 바꿈
      Object.assign(st, { cfg, students: students.filter((s) => s.status === '재원' && s.coaching !== false), rows, fixed: fixed.filter((f) => (!f.term || f.term === term) && !(term === '방학' && f.category === '학교')), done, open });   // 방학에는 학교 수업과 겹침을 안 봄
      // 승인된 코칭 변경: 이 주에만 다른 날짜 · 시간으로 옮긴 코칭 (매주 코칭 시간은 그대로)
      st.moves = live() ? await loadCoachMoves(st.rows, st.mon) : new Map();
      draw();
    } catch (e) {
      $('#grid').innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`;
    }
  }

  // 이 주에 그 학생이 앉는 칸: 옮긴 코칭이 있으면 그 칸, 없으면 매주 코칭 시간
  //  한 칸에 앉는 단위 = 학생 × 코칭 종류 (학기: 하나, 방학: 플랜 · 점검)
  const units = () => st.students.flatMap((s) => types().map((type) => {
    const row = st.rows.find((r) => r.student_id === s.id && coachTypeOf(r) === type);
    const mv = row && st.moves.get(row.id);
    return { key: `${s.id}|${type}`, s, type, row, slot: row ? (mv ? { ...row, ...mv } : row) : null };
  }));
  const unitOf = (key) => units().find((u) => u.key === key);
  const who = (d, t) => units().filter((u) => u.slot && u.slot.weekday === d && hm(u.slot.start_time) === t && (!u.slot.off || doneOf(u)));   // 보강으로 돌려 둔 학생은 칸에서 뺌
  // 그 코칭의 이번 주 상담 기록 (날짜로 찾고, 학기에는 그 주 아무 날이나)
  //  보강으로 옮긴 코칭은 원래 날짜로 적힌 기록도 봄. 결석으로 적어 둔 뒤 보강을 잡았으면 아직 안 한 것
  const recOf = (u) => (live() && u.slot ? st.done.byDate?.get(`${u.s.id}|${onDay(u.slot.weekday)}`) || (u.slot.moved && st.done.byDate?.get(`${u.s.id}|${onDay(u.row.weekday)}`)) || (st.term === '학기' ? st.done.get(u.s.id) : null) : null);
  const doneOf = (u) => { const r = recOf(u); return r && (u.slot.moved || u.slot.off) && r.kind === '결석' ? null : r || null; };
  // 표에 그릴 요일 · 시간: 설정한 것 + 이번 주 보강이 있는 요일 · 시간
  const mkUnits = () => units().filter((u) => u.slot?.moved);
  const gridDays = () => [...new Set([...st.cfg.days, ...mkUnits().map((u) => u.slot.weekday)])].sort((a, b) => a - b);
  const gridTimes = () => [...new Set([...slotTimes(st.cfg), ...mkUnits().map((u) => hm(u.slot.start_time))])].sort();

  function conflict(sid, slot) {
    const a = toMin(slot.start_time), b = toMin(slot.end_time);
    return st.fixed.find((f) => f.student_id === sid && f.weekday === slot.weekday && toMin(f.start_time) < b && toMin(f.end_time) > a);
  }

  const chip = (u, big = false) => {
    const { s, slot } = u;
    const c = slot && conflict(s.id, slot);
    const dn = doneOf(u);
    // 결석 · 2단계까지 완료(초록 ●) · 1단계만(주황 ▲)
    const state = dn ? (dn.kind === '결석' ? ' absent' : dn.reported ? ' done' : ' half') : (slot && isNow() && slotOver(onDay(slot.weekday), slot.end_time) ? ' miss' : '');
    // 체크는 처음 생길 때만 톡 튀게 (1분마다 다시 그려도 그대로)
    const ck = dn ? `${u.key}:${st.mon}:${state}` : '';
    const old = ck && SEEN.has(ck); if (ck) SEEN.add(ck);
    const hit = st.hl && dn && (st.hl === 'done' ? (dn.reported || dn.kind === '결석') : !(dn.reported || dn.kind === '결석'));
    return `<button type="button" class="stu${big ? ' big' : ''}${c ? ' warn' : ''}${state}${old ? ' ck-old' : ''}${hit ? ' hit' : ''}" data-key="${esc(u.key)}"
      title="${esc(`${s.name} ${s.grade}`)}${c ? esc(`, ${c.title} ${hm(c.start_time)}~${hm(c.end_time)}와 겹침`) : ''}">
      ${dn ? `<span class="ok-ic" aria-label="${dn.kind === '결석' ? '결석' : dn.reported ? '상담 완료' : '1단계만 저장'}">${dn.kind === '결석' ? '결' : dn.reported ? '✓' : '!'}</span>` : ''}<span class="nm">${esc(s.name)}</span>${u.type ? `<em class="co-ty">${TY_IC[u.type]}${u.type}</em>` : ''}<small>${esc(s.grade)}</small>${slot?.moved ? '<em class="co-mk">보강</em>' : ''}</button>`;
  };

  /* ---------- 이전, 현재, 다음 타임 ---------- */
  function nowSlots() {
    const { cfg } = st;
    const all = [], has = new Set(mkUnits().map((u) => `${u.slot.weekday}|${hm(u.slot.start_time)}`)), reg = slotTimes(cfg);
    for (const d of gridDays()) for (const t of gridTimes()) if (has.has(`${d}|${t}`) || (cfg.days.includes(d) && reg.includes(t) && !mealOf(d, t, cfg.minutes))) all.push({ d, t, s: (d - 1) * 1440 + toMin(t) });
    all.sort((a, b) => a.s - b.s);
    if (!all.length) return {};
    const clock = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });
    const nowAbs = (isoDow(today()) - 1) * 1440 + toMin(clock);
    const cur = all.find((x) => x.s <= nowAbs && nowAbs < x.s + cfg.minutes);
    const prev = [...all].reverse().find((x) => x.s + cfg.minutes <= nowAbs) || all[all.length - 1];
    const next = all.find((x) => x.s > nowAbs) || all[0];
    return { prev, cur, next };
  }

  function drawNow() {
    const el = $('#now');
    if (!el) return;
    const { prev, cur, next } = nowSlots();
    const todayDow = isoDow(today());
    const label = (x) => `${x.d === todayDow ? '오늘' : DOW[x.d] + '요일'} ${x.t}~${toTime(toMin(x.t) + st.cfg.minutes)}`;
    const card = (title, x, cls) => {
      const list = x ? who(x.d, x.t) : [];
      return `<div class="now-card ${cls}">
        <div class="now-top"><span class="now-tag">${title}</span><span class="now-time">${x ? label(x) : '진행 중인 타임 없음'}</span></div>
        <div class="now-list">${x ? (list.map((u) => chip(u, true)).join('') || '<span class="sub">배정 없음</span>') : ''}</div>
      </div>`;
    };
    el.innerHTML = card('이전', prev, 'prev') + card('현재', cur, 'cur') + card('다음', next, 'next');
    $$('.stu', el).forEach(wireChip);
  }

  function wireChip(b) {
    b.addEventListener('click', () => {
      if (st.edit) { st.sel = st.sel === b.dataset.key ? null : b.dataset.key; $$('.coach-wrap .stu').forEach((x) => x.classList.toggle('sel', x.dataset.key === st.sel)); return; }
      const u = unitOf(b.dataset.key); if (!u) return;
      if (!u.slot) { setEdit(true); st.sel = u.key; draw(); return; }   // 미배정 → 바로 배정 모드
      if (!live()) return toast(`${modeLabel(st.term)} 기간이 시작되면 상담을 열 수 있습니다`);
      // 보강은 원래 상담일 기록으로 엶 (다음 계획 마감 · 이번 주 집계가 그대로 맞음)
      const on = recOf(u)?.scheduled_on || onDay(u.slot.moved ? u.row.weekday : u.slot.weekday);
      location.hash = `#/consult?sid=${u.s.id}&on=${on}`;
    });
  }

  /* ---------- 시간표 ---------- */
  function draw() {
    const { cfg } = st;
    const days = gridDays();
    const times = gridTimes();
    $('#cfgLabel').textContent = `${md(st.mon)} – ${md(addDays(st.mon, 6))}, ${[...cfg.days].sort().map((d) => DOW[d]).join(' ')} ${cfg.start}~${cfg.end}`;
    if (!live()) $('#cfgLabel').textContent = `${days.map((d) => DOW[d]).join(' ')} ${cfg.start}~${cfg.end}, 지금은 ${modeLabel(coachMode())} 운영 중`;
    paintWeek();
    if (isNow()) drawNow();

    const { cur } = nowSlots();
    const td = isoDow(today());
    // 식사 시간(모든 요일이 식사인 타임)은 한 줄로 묶어 막음. 일부 요일만 식사면 그 칸만 막음
    const rows = [];
    for (const t of times) {
      const ms = days.map((d) => mealOf(d, t, cfg.minutes));
      const full = ms.every(Boolean) ? ms[0] : null, last = rows[rows.length - 1];
      if (full && last?.meal && last.meal[0] === full[0]) continue;
      rows.push(full ? { meal: full } : { t });
    }
    $('#grid').innerHTML = `
      <table class="tt" data-fx="tt:${st.term}:${st.mon}">
        <thead><tr><th class="tt-time"></th>${days.map((d) => `<th${isNow() && d === td ? ' class="is-today"' : ''}>${DOW[d]}요일 <small class="tt-date">${md(onDay(d)).replace(/^\d+\//, '')}일</small>${isNow() && d === td ? ' <span class="today">오늘</span>' : ''}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => (r.meal ? `
          <tr class="tt-meal"><th class="tt-time">${toTime(r.meal[0])}<small>~${toTime(r.meal[1])}</small></th>
            <td colspan="${days.length}"><div class="meal-in">${MEAL_IC}<b>${r.meal[0] < 900 ? '점심' : '저녁'} 식사</b><span>코칭 없음</span></div></td></tr>` : `
          <tr><th class="tt-time">${r.t}<small>~${toTime(toMin(r.t) + cfg.minutes)}</small></th>
            ${days.map((d) => {
              const ml = mealOf(d, r.t, cfg.minutes);
              if (ml) {   // 일부 요일만 식사(평일 저녁 · 토요일은 아님): 평일 칸을 가로 · 세로로 묶어 한 덩어리로
                const blocked = days.filter((x) => mealOf(x, r.t, cfg.minutes));
                const span = times.filter((x) => { const m2 = mealOf(d, x, cfg.minutes); return m2 && m2[0] === ml[0]; });
                if (d !== blocked[0] || r.t !== span[0]) return '';
                return `<td class="meal-cell" colspan="${blocked.length}" rowspan="${span.length}"><div class="meal-in">${MEAL_IC}<b>${ml[0] < 900 ? '점심' : '저녁'} 식사</b><span>${toTime(ml[0])}~${toTime(ml[1])} 코칭 없음</span></div></td>`;
              }
              const list = who(d, r.t);
              const isCur = isNow() && cur && cur.d === d && cur.t === r.t;
              return `<td class="cell${list.length > 1 ? ' multi' : ''}${isCur ? ' cur' : ''}${isNow() && d === td ? ' is-today' : ''}" data-d="${d}" data-t="${r.t}"><div class="cell-in">${list.map((u) => chip(u)).join('')}</div></td>`;
            }).join('')}</tr>`)).join('')}
        </tbody>
      </table>`;

    const inGrid = (sl) => sl && days.includes(sl.weekday) && times.includes(hm(sl.start_time)) && !mealOf(sl.weekday, hm(sl.start_time), cfg.minutes);
    const all = units(), set = all.filter((u) => u.slot);
    const none = all.filter((u) => !u.slot);
    const out = set.filter((u) => !inGrid(u.slot));
    const makeup = live() ? set.filter((u) => u.slot.off ? !doneOf(u) : slotOver(onDay(u.slot.weekday), u.slot.end_time) && !doneOf(u)) : [];
    const fin = (u) => { const d = doneOf(u); return d && (d.reported || d.kind === '결석'); };
    const doneN = set.filter(fin).length;
    const halfN = set.filter((u) => doneOf(u) && !fin(u)).length;
    const unit = st.term === '방학' ? '회' : '명';   // 윈터/썸머스쿨은 한 학생이 주 2회
    if (isNow()) body.dispatchEvent(new CustomEvent('mg-n', { bubbles: true, detail: { tab: 'coaching', n: set.filter((u) => u.slot.weekday === td).length, sub: halfN ? `보고 작성 전 ${halfN}${unit}` : `이번 주 완료 ${doneN}${unit}` } }));
    const noneBy = types().map((type) => [type, none.filter((u) => u.type === type)]);
    if (st.hl === 'half' && !halfN) st.hl = null;
    $('#co-stat').innerHTML = live() ? `<button type="button" class="co-sb${st.hl === 'done' ? ' on' : ''}" data-hl="done" aria-pressed="${st.hl === 'done'}"><span>상담 완료</span><b>${doneN}</b><small>/ ${set.length}${unit}</small></button>
      <button type="button" class="co-sb${st.hl === 'half' ? ' on' : ''}${halfN ? ' warn' : ''}" data-hl="half" aria-pressed="${st.hl === 'half'}"${halfN ? '' : ' disabled'}><span>보고 작성 전</span><b>${halfN}</b></button>` : '';
    $('.coach-wrap').classList.toggle('hl', !!st.hl);
    $('#side').innerHTML = `
      ${makeup.length || isNow() ? `<div class="side-sec" id="co-need"><h4${makeup.length ? ' class="red"' : ''}>${st.mon === thisMon ? '보강 필요' : '상담 안 함'} ${makeup.length}</h4>
        ${st.mon === thisMon ? '<p class="sub-s">학생을 여기로 끌어다 놓으면 이번 주만 보강으로 돌려집니다.</p>' : ''}
        <div class="stu-list">${makeup.map((u) => { const p = st.open.get(u.s.id);
          const self = p && p.author_role === '학생' && p.start_date >= onDay(u.slot.weekday);
          return chip(u) + `<span class="was ${u.slot.off && !slotOver(onDay(u.slot.weekday), u.slot.end_time) ? 'pre">원래 ' + DOW[u.slot.weekday] + ' ' + hm(u.slot.start_time) + '</span>' : self ? 'ok">계획 작성함</span>' : '">계획 미작성</span>'}`; }).join('')}</div></div>` : ''}
      ${out.length ? `<div class="side-sec"><h4 class="red">재배정 필요 ${out.length}</h4>
        <p class="sub-s">현재 설정 밖의 시간에 배정되어 있습니다.</p>
        <div class="stu-list">${out.map((u) => chip(u) + `<span class="was">${DOW[u.slot.weekday]} ${hm(u.slot.start_time)}</span>`).join('')}</div></div>` : ''}
      <div class="side-sec co-none" id="co-none"><h4>미배정 ${none.length}</h4>
        ${none.length ? noneBy.filter(([, l]) => l.length).map(([type, l]) => `${type ? `<p class="co-none-t">${type} 코칭 ${l.length}</p>` : ''}<div class="stu-list">${l.map((u) => chip(u)).join('')}</div>`).join('')
    : '<p class="sub-s">모든 학생이 배정되었습니다.</p>'}</div>`;

    $$('#grid .stu, #side .stu').forEach(wireChip);
    wireEdit();   // 끌어서 옮기기는 항상 (누른 다음 칸을 눌러 옮기는 건 배정 모드에서만)
  }

  /* ---------- 시간 변경 (편집 모드) ---------- */
  // 이번 주만 옮기는 경우: '보강 필요'에서 끌어옴 · 이미 보강인 학생 · 결석으로 적힌 학생
  async function makeupTo(u, slot) {
    const { s, row } = u, back = slot && row.weekday === slot.weekday && hm(row.start_time) === slot.start;   // 원래 칸으로 = 보강 취소
    if (back && !u.slot.moved && !u.slot.off) { st.sel = null; return draw(); }
    if (slot && slot !== 'off' && !back && onDay(slot.weekday) < today()) { st.sel = null; toast('이미 지난 날에는 보강을 넣을 수 없습니다', 'bad'); return draw(); }
    st.busy = true;
    try {
      const to = slot === 'off' ? 'off' : slot && !back ? { date: onDay(slot.weekday), start: slot.start } : null;
      await setCoachMakeup(row, st.mon, to, st.cfg.minutes, st.moves.get(row.id));
      st.moves = await loadCoachMoves(st.rows, st.mon);
      const c = to && to !== 'off' && conflict(s.id, { weekday: slot.weekday, start_time: slot.start, end_time: toTime(toMin(slot.start) + st.cfg.minutes) });
      toast(to === 'off' ? `${s.name} 이번 주 보강으로 돌렸습니다` : to ? `${s.name} 이번 주만 ${DOW[slot.weekday]} ${slot.start} 보강${c ? ` ${c.title}와 겹쳐요` : ''}` : `${s.name} 보강 취소`, c ? 'bad' : undefined);
    } catch (e) { toast('저장 실패: ' + e.message, 'bad'); }
    st.busy = false; st.sel = null; draw();
  }
  async function moveTo(key, slot, fromSide = false) {
    if (st.busy) return;
    const u = unitOf(key); if (!u) return;
    if (slot === 'off') {   // '보강 필요'에 놓음
      if (!u.row || u.slot.off) { st.sel = null; return draw(); }
      if (doneOf(u)) { st.sel = null; toast('이번 주 상담을 이미 한 학생입니다', 'bad'); return draw(); }
      return makeupTo(u, 'off');
    }
    if (isNow() && u.row && (u.slot.moved || u.slot.off || (slot && (fromSide || recOf(u)?.kind === '결석')))) return makeupTo(u, slot);
    const { s, row: cur } = u;
    if (slot && cur && cur.weekday === slot.weekday && hm(cur.start_time) === slot.start) { st.sel = null; draw(); return; }
    if (!slot && !cur) { st.sel = null; draw(); return; }
    st.busy = true;
    try {
      await setCoachingSlot(s.id, slot, st.cfg, { term: st.term, type: u.type });
      st.rows = await loadCoachingRows(st.term);
      const c = slot && conflict(s.id, { weekday: slot.weekday, start_time: slot.start, end_time: toTime(toMin(slot.start) + st.cfg.minutes) });
      const nm = `${s.name}${u.type ? ` ${u.type}` : ''}`;
      toast(slot ? `${nm} → ${DOW[slot.weekday]} ${slot.start}${c ? ` ${c.title}와 겹쳐요` : ''}` : `${nm} 코칭 배정 해제`, c ? 'bad' : undefined);
    } catch (e) { toast('저장 실패: ' + e.message, 'bad'); }
    st.busy = false; st.sel = null; draw();
  }
  function wireEdit() {
    const can = st.mon === thisMon;   // 지난 주를 볼 때는 옮기지 않음
    $$('#grid .stu, #side .stu').forEach((b) => {
      b.draggable = can;
      if (b.dataset.key === st.sel) b.classList.add('sel');
      b.addEventListener('dragstart', (e) => { st.drag = b.dataset.key; st.dragMk = !!b.closest('#co-need'); e.dataTransfer.setData('text/plain', b.dataset.key); e.dataTransfer.effectAllowed = 'move'; b.classList.add('drag'); $('.coach-wrap').classList.add('dragging'); });
      b.addEventListener('dragend', () => { b.classList.remove('drag'); st.drag = null; $('.coach-wrap')?.classList.remove('dragging'); $$('.coach-wrap .over').forEach((x) => x.classList.remove('over')); });
    });
    if (!can) return;
    const drop = (el, slotAt) => {
      el.addEventListener('dragover', (e) => { if (!st.drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('over'); });
      el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
      el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); const key = e.dataTransfer.getData('text/plain') || st.drag; if (key) moveTo(key, slotAt(), st.dragMk); });
      el.addEventListener('click', (e) => { if (!st.edit || e.target.closest('.stu') || !st.sel) return; moveTo(st.sel, slotAt()); });
    };
    $$('#grid td.cell').forEach((td) => drop(td, () => ({ weekday: Number(td.dataset.d), start: td.dataset.t })));
    const none = $('#co-none'); if (none) drop(none, () => null);
    const need = $('#co-need'); if (need && isNow()) drop(need, () => 'off');
  }

  // 다른 기기에서 코칭 · 상담이 바뀌면 바로 반영 (끌고 있거나 저장 중이면 건드리지 않음)
  const onData = (e) => {
    if (body._view !== token) return window.removeEventListener('molip-data', onData);
    if (st.busy || st.drag || !(e.detail || []).some((t) => ['schedules', 'schedule_overrides', 'coachings', 'reports', 'students'].includes(t))) return;
    reload();
  };
  window.addEventListener('molip-data', onData);

  // 1분마다 이전/현재/다음 갱신 (탭을 떠나면 자동 중지)
  const timer = setInterval(() => {
    if (body._view !== token) return clearInterval(timer);
    if (st.cfg && isNow()) draw();
  }, 60000);

  /* ---------- 이번 주만 보강 (학생 · 요일 · 시간을 직접 고름) ---------- */
  function openMakeup() {
    const list = units().filter((u) => u.row).sort((a, b) => a.s.name.localeCompare(b.s.name, 'ko'));
    if (!list.length) return toast('코칭 시간이 배정된 학생이 없습니다');
    const f = { key: list[0].key, d: isoDow(today()), t: st.cfg.start };
    const need = list.find((u) => slotOver(onDay(u.slot.weekday), u.slot.end_time) && !doneOf(u)) || list.find((u) => u.slot.off); if (need) f.key = need.key;
    const panel = sheet(`<div class="modal modal-s" role="dialog" aria-label="이번 주 보강">
      <div class="drawer-head"><h3>코칭 보강 <span class="h-sub">이번 주만</span></h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body">
        <div class="field"><label for="mk-s">학생</label><div class="input"><select id="mk-s">${list.map((u) => `<option value="${esc(u.key)}"${u.key === f.key ? ' selected' : ''}>${esc(u.s.name)}${u.type ? ` ${u.type}` : ''} (${esc(u.s.grade)}, 매주 ${DOW[u.row.weekday]} ${hm(u.row.start_time)})</option>`).join('')}</select></div></div>
        <div id="mk-now"></div>
        <div class="field"><span class="lbl">요일</span><div class="chips" id="mk-d">${weekDays().map((d) => `<button type="button" class="chip-t" data-v="${d}"${onDay(d) < today() ? ' disabled' : ''}>${DOW[d]} ${md(onDay(d))}</button>`).join('')}</div></div>
        <div class="field"><label for="mk-t">시작 시각</label><div class="input"><input type="time" id="mk-t" value="${f.t}" step="600" data-t10></div></div>
        <p class="err" id="mk-err" role="alert"></p>
      </div>
      <div class="drawer-foot"><button type="button" class="btn btn-gray btn-sm" id="mk-off">시간은 나중에</button><div class="spacer"></div><button type="button" class="btn btn-gray btn-sm" data-close>취소</button><button type="button" class="btn btn-primary btn-sm" id="mk-go">보강 넣기</button></div></div>`, 'center');
    const paint = () => {
      $$('#mk-d button', panel).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === f.d));
      const u = unitOf(f.key);
      $('#mk-off', panel).hidden = !!u?.slot.off;
      $('#mk-now', panel).innerHTML = u?.slot.moved || u?.slot.off ? `<div class="mk-now"><span>${u.slot.off ? '보강 시간 정하기 전' : `지금 ${DOW[u.slot.weekday]} ${hm(u.slot.start_time)} 보강`}</span><button type="button" class="btn btn-gray btn-sm" id="mk-del">보강 취소</button></div>` : '';
      $('#mk-del', panel)?.addEventListener('click', () => { panel.close(); makeupTo(u, null); });
    };
    $('#mk-s', panel).addEventListener('change', (e) => { f.key = e.target.value; paint(); });
    $('#mk-d', panel).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { f.d = Number(b.dataset.v); paint(); } });
    $('#mk-off', panel).addEventListener('click', () => { panel.close(); moveTo(f.key, 'off'); });
    $('#mk-go', panel).addEventListener('click', () => {
      const t = $('#mk-t', panel).value, u = unitOf(f.key);
      if (!t) return ($('#mk-err', panel).textContent = '시작 시각을 입력하세요.');
      if (mealOf(f.d, t, st.cfg.minutes)) return ($('#mk-err', panel).textContent = '식사 시간과 겹칩니다.');
      if (st.busy || !u) return;
      panel.close(); makeupTo(u, { weekday: f.d, start: t });
    });
    paint();
  }

  /* ---------- 설정 ---------- */
  function openSettings() {
    const c = { ...st.cfg, days: [...st.cfg.days] };
    const opts = [];
    for (let m = 8 * 60; m <= 24 * 60; m += 30) opts.push(toTime(m));
    const panel = sheet(`
      <form class="modal modal-s" id="cf" novalidate>
        <div class="drawer-head"><h3>코칭 설정 <span class="h-sub">${modeLabel(st.term)}</span></h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
        <div class="drawer-body">
          <div class="field"><span class="lbl">코칭 요일</span>
            <div class="chips" id="c-days">${DAYS.map((d) => `<button type="button" class="chip-t" data-v="${d}">${DOW[d]}</button>`).join('')}</div></div>
          <div class="row2">
            <div class="field"><label for="c-start">시작</label><div class="input"><select id="c-start">${opts.map((o) => `<option${o === c.start ? ' selected' : ''}>${o}</option>`).join('')}</select></div></div>
            <div class="field"><label for="c-end">종료</label><div class="input"><select id="c-end">${opts.map((o) => `<option${o === c.end ? ' selected' : ''}>${o}</option>`).join('')}</select></div></div>
          </div>
          <div class="field"><span class="lbl">한 타임</span>
            <div class="seg seg-wide" id="c-min">${[20, 30, 40, 60].map((m) => `<button type="button" data-v="${m}">${m}분</button>`).join('')}</div></div>
          <p class="err" id="c-err" role="alert"></p>
        </div>
        <div class="drawer-foot"><div class="spacer"></div>
          <button type="button" class="btn btn-gray btn-sm" data-close>취소</button>
          <button type="submit" class="btn btn-primary btn-sm">저장</button></div>
      </form>`, 'center');

    const paint = () => {
      $$('#c-days button', panel).forEach((b) => b.classList.toggle('on', c.days.includes(Number(b.dataset.v))));
      $$('#c-min button', panel).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === c.minutes));
    };
    $('#c-days', panel).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const d = Number(b.dataset.v);
      c.days = c.days.includes(d) ? c.days.filter((x) => x !== d) : [...c.days, d].sort();
      paint();
    });
    $('#c-min', panel).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { c.minutes = Number(b.dataset.v); paint(); } });
    paint();

    $('#cf', panel).addEventListener('submit', async (e) => {
      e.preventDefault();
      c.start = $('#c-start', panel).value; c.end = $('#c-end', panel).value;
      const err = $('#c-err', panel);
      if (!c.days.length) return (err.textContent = '요일을 하나 이상 선택하세요.');
      if (toMin(c.end) - toMin(c.start) < c.minutes) return (err.textContent = '시작·종료 시각을 확인하세요.');
      try { await saveCoachConfig(c, st.term); panel.close(); toast('설정이 저장되었습니다'); st.cfg = c; draw(); }
      catch (ex) { err.textContent = '저장 실패: ' + ex.message; }
    });
  }

  await reload();
}
