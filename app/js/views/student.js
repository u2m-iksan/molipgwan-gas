// 학생 앱 (태블릿 가로 우선): 위 = 등원 체크 · 이름 / 왼쪽 = 시간표 / 오른쪽 = 이번주 계획 + 오늘 진행률 / 오른쪽 아래 = 스톱워치
// 폰: 오늘 공부시간(누르면 스톱워치) + [시간표 | 이번주 계획] 옆으로 넘기기, 세로 스크롤 없음
import { mount, $, $$, esc, toast, sheet, BRAND, X, celebrate } from '../ui.js';
import { PREVIEW } from '../app-role.js';
import { DOW, today, mondayOf, short, isoDow, toMin, toTime, hm, addDays } from '../date.js';
import { loadStudentSchedules, loadVacations, withTerm, termOk, todayWithOverrides } from '../data/schedules.js';
import { wireGridEdit } from './grid-edit.js';
const PEN_I = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
import { weekGrid, renderScheduleEditor } from '../teacher/schedule-editor.js';
import { academyStat, dayLabel, AC_MARK, AC_CLS, AC_PCT, acOf } from '../data/academy.js';
import { segBar } from './progress-bar.js';
import { openStopwatch, clock } from './stopwatch.js';
import { openSelfPlan } from './self-plan.js';
import { openPlanChange } from './plan-change.js';
import { purgeOld } from '../data/chat.js';
import { pushGate } from './push-gate.js';
import { heartbeat } from '../device.js';
import { sb } from '../sb.js';
import { lastDays } from '../data/overview.js';
import { openMyRewards } from './my-rewards.js';
import { openRequests } from './request.js';
import { loadWallet, walletOf, checkinBean } from '../data/rewards.js';
import { openHistory } from './history.js';
import { openOutSheet } from './out-sheet.js';
import { loadLectures, lecState, lecItemPrefix, lecName, saveLessons } from '../data/lectures.js';
import { openGapForm, gapSnoozed } from './gap-form.js';
import { gapArrivals } from '../data/schedules.js';
import { loadExtra, addExtra, removeExtra } from '../data/extra.js';
import {
  loadOpenPlan, saveProgress, loadAttendance, attState, isSaturday, checkIn, addAttendance, autoCheckout,
  loadSessions, elapsedSec, needsCheck, loadWeekDone, selfPlanNeed, loadPlanTime,
} from '../data/student.js';

const REASONS = ['학원', '식사', '기타'];
const SUM = `<div><span>계획 공부</span><b class="sum-pct">-</b></div>
        <button type="button" class="sum-wk" data-wk><span>이번 주 순공<em>›</em></span><b class="sum-week">-</b></button>
        <div><span>다음 코칭</span><b class="sum-coach">-</b></div>`;
const md = (d) => short(d).replace(/\(.\)/, '');

export async function renderStudentHome({ student, onLogout }) {
  const token = {};
  // 개인 코칭 안 하는 학생: 시간표 + 타이머만 (SQL 32)
  const noCoach = student.coaching === false;
  mount(`<div class="sa${noCoach ? ' no-coach' : ''}" id="sa">
    <header class="top"><div class="top-in">${BRAND}<div class="spacer"></div>
      <div class="sa-att" id="att"></div>
      <button type="button" class="chip sa-rq" id="rq">결석 신청</button>
      <button type="button" class="chip sa-wal" id="wal">코인 <b id="wal-c">0</b></button>
      <button type="button" class="chip sa-me" id="me">${esc(student.name)}</button>
      </div></header>
    <div class="sa-mtop">
      <button type="button" class="sa-today" id="today"><span class="sa-today-l"><i></i>오늘 공부시간</span><b id="today-t">0분</b><em>›</em></button>
      <div id="nag-m"></div>
      <div class="sa-sum" id="sum">
${SUM}
      </div>
      <div class="sa-pg" id="pg"><button type="button" data-p="0" class="on">이번주 계획</button><button type="button" data-p="1">시간표</button></div>
    </div>
    <main class="sa-main" id="sam">
      <section class="card sa-tt" id="tt"><div class="empty">불러오는 중</div></section>
      <div class="sa-col">
        <button type="button" class="sa-today sa-today-w" id="today2"><span class="sa-today-l"><i></i>오늘 공부시간</span><b id="today2-t">0분</b><em>›</em></button>
        <div class="sa-sum sa-sum-w">${SUM}</div>
        <section class="card sa-plan" id="plan"><div class="empty">불러오는 중</div></section>
      </div>
    </main>
  </div>`);
  const root = $('#sa'); root._view = token;
  // 이름 · 코인 칩 → 내 정보 (코인 · 학습왕 · 로그아웃)
  // 코인 칩 → 내 코인 창 / 이름 → 로그아웃
  $('#wal').addEventListener('click', () => openMyRewards(student));
  // 이름 → 로그아웃
  $('#me').addEventListener('click', () => {
    const m = sheet(`<div class="modal modal-s" role="dialog" aria-label="로그아웃">
      <div class="drawer-head"><h3>${esc(student.name)}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body"><p class="desc-s">이 기기에서 로그아웃할까요?</p><button type="button" class="btn btn-gray btn-block" id="lo-go">로그아웃</button></div></div>`, 'center');
    $('#lo-go', m).addEventListener('click', () => { m.close(); clearInterval(hb); onLogout(); });
  });
  $('#rq').addEventListener('click', () => openRequests(student));
  async function loadWallet_() {
    try {
      const w = walletOf(student.id, await loadWallet([student.id]));
      $('#wal-c').textContent = w.coin; $('#wal').hidden = false;
    } catch { /* 표가 없으면 숨김 */ }
  }
  loadWallet_();
  // 선생님이 학생 정보 창에서 이 기기를 풀어주면(1분 안) 로그아웃 (SQL 25)
  const beat = async () => {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session && await heartbeat(session.user.email, student.id)) { toast('선생님이 이 기기를 로그아웃했어요'); onLogout(); return true; }
    } catch { /* 연결 안 되면 다음에 */ }
    return false;
  };
  if (!PREVIEW.on) beat();
  const hb = PREVIEW.on ? 0 : setInterval(async () => {
    if (root._view !== token || !document.body.contains(root)) return clearInterval(hb);
    if (await beat()) clearInterval(hb);
  }, 60000);

  const st = { plan: null, items: [], progress: new Map(), att: [], sess: null, open: null };

  /* ---------- 등원 ---------- */
  async function loadAtt() {
    try {
      await purgeOld();   // 토요일 20:00 자동 하원 등 정리 (앱 열 때 1번)
      // 알림 받기 (등원 시간 · 공부 1시간마다) — SQL 23
      if (!PREVIEW.on) pushGate(student.id);   // 알림 안 켜져 있으면 켤 때까지 팝업 (강제)
      st.att = await loadAttendance(student.id);
      if (await autoCheckout(student.id, st.att)) st.att = await loadAttendance(student.id);
    } catch { st.att = []; }
    drawAtt();
  }
  function drawAtt() {
    const el = $('#att'); if (!el) return;
    const s = attState(st.att);
    const last = st.att[st.att.length - 1];
    const tm = last ? new Date(last.at).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    if (!s) { el.innerHTML = isSaturday() ? '<button type="button" class="att-btn need" id="att-in">등원 체크</button>' : ''; }
    else if (s === '하원') el.innerHTML = `<span class="att-state">${last.auto ? '자동 하원' : '하원'} ${tm}</span>
      <button type="button" class="att-btn" id="att-in">다시 등원</button>`;
    else if (s === '외출') el.innerHTML = `<span class="att-state out" title="${esc(`외출, ${last.reason || ''}${last.expect_back ? `, ${hm(last.expect_back)} 복귀 예정` : ''}`)}">외출<span class="att-x"> 중, ${esc(last.reason || '')}</span>${last.expect_back ? `, ${hm(last.expect_back)}<span class="att-x"> 복귀</span>` : ''}</span>
      <button type="button" class="att-btn" data-k="복귀">복귀</button><button type="button" class="att-btn" data-k="하원">하원</button>`;
    else el.innerHTML = `<span class="att-state in">등원 ${tm}</span>
      <button type="button" class="att-btn" data-k="외출">외출</button><button type="button" class="att-btn" data-k="하원">하원</button>`;
  }
  $('#att').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'att-in') return pinModal();
    const k = b.dataset.k;
    if (k === '복귀') return pinModal('복귀');   // 복귀도 전자칠판 코드로
    k === '외출' ? outModal() : reasonModal(k);
  });
  async function record(kind, reason = null, expectBack = null) {
    try { await addAttendance(student.id, kind, reason, false, expectBack); toast(`${kind} 처리되었습니다`); await loadAtt(); }
    catch (e) { toast('저장 실패: ' + e.message); }
  }
  function pinModal(kind = '등원') {
    let code = '';
    const m = sheet(`<div class="modal modal-s pin" role="dialog" aria-label="${kind} 체크">
      <div class="drawer-head"><h3>${kind} 체크</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body"><p class="desc-s">전자칠판의 등원 코드 4자리를 입력하세요.</p>
        <div class="dots" id="pd">${'<i></i>'.repeat(4)}</div><p class="err" id="pe" role="alert"></p>
        <div class="keypad" id="pk">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('')}
          <span></span><button type="button" data-n="0">0</button><button type="button" data-n="del" class="k-sub">지우기</button></div></div></div>`, 'center');
    const paint = () => $$('#pd i', m).forEach((d, i) => d.classList.toggle('on', i < code.length));
    $('#pk', m).addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      $('#pe', m).textContent = '';
      if (b.dataset.n === 'del') code = code.slice(0, -1);
      else if (code.length < 4) code += b.dataset.n;
      paint();
      if (code.length === 4) {
        try {
          const ok = await checkIn(student.id, code, kind);
          if (ok) {
            m.close(); toast(`${kind} 처리되었습니다`); loadAtt();
            if (kind === '등원' && await checkinBean(student)) { celebrate('제시간 등원', '코인 1개를 받았어요', 1400); loadWallet_(); }
          }
          else { $('#pe', m).textContent = '코드가 일치하지 않습니다.'; code = ''; paint(); }
        } catch (ex) { $('#pe', m).textContent = '확인 실패: ' + ex.message; code = ''; paint(); }
      }
    });
  }
  function reasonModal(kind) {
    const m = sheet(`<div class="modal modal-s" role="dialog" aria-label="${kind}">
      <div class="drawer-head"><h3>${kind}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body"><p class="desc-s">사유를 선택하세요.</p>
        <div class="reason">${REASONS.map((r) => `<button type="button" data-r="${r}">${r}</button>`).join('')}</div></div></div>`, 'center');
    $('.reason', m).addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      m.close(); record(kind, b.dataset.r);
    });
  }
  // 외출: 키오스크와 같은 규칙 (사유 여러 개 · 식사 시간 · 운영 종료 넘으면 하원)
  const outModal = () => openOutSheet(student, { onPick: (r) => record(r.kind, r.reason, r.back || null) });

  /* ---------- 시간표 (화면 높이에 맞춤) ---------- */
  async function loadTT() {
    const el = $('#tt');
    try {
      const rows = withTerm(await loadStudentSchedules(student.id), student.school, await loadVacations());
      st.sched = rows; paintSum(); drawPlan();
      // 방학 사이(겨울 · 봄방학이 나뉜 학교)가 2주 안으로 다가왔는데 시간표를 안 냈으면 제출 창
      if (!PREVIEW.on && rows.gap && rows.gap.start <= addDays(today(), 14) && !gapArrivals(rows).length && !gapSnoozed(student.id) && !st.gapAsked) {
        st.gapAsked = true;
        openGapForm(student, { gap: rows.gap, rows, ask: true, onSaved: () => loadTT() });
      }
      let lastKey = '';
      const draw = () => {
        if (root._view !== token || !$('#tt')) return;
        const key = `${el.clientWidth}x${el.clientHeight}`;
        if (key === lastKey && el.querySelector('.wk-grid')) return;   // 크기 그대로면 다시 그리지 않음
        lastKey = key;
        // 학교 있는 주중은 학교 시간을 줄이고 오후·저녁을 크게 (주말·학교 없는 주는 고르게)
        const paint = (h) => { el.innerHTML = `<div class="sa-h"><h3>이번 주 시간표</h3><span>${md(mondayOf(today()))} 주${rows.termAt?.(today()) === '방학' ? ', 방학' : ''}</span><div class="tt-acts"><button type="button" class="btn-mk" id="tt-new">+ 매주 일정</button><button type="button" class="btn-mk" data-makeup="${today()}">+ 이번 주만</button><button type="button" class="btn-pen" id="tt-edit" aria-label="하교, 등원, 학원 일정 수정" title="하교, 등원, 학원 일정 수정">${PEN_I}</button></div></div>${weekGrid(rows, mondayOf(today()), today(), 40, { fitH: h, squeezeSchool: true, nowLine: true })}`; };
        const min = innerWidth <= 820 ? 200 : 330;
        let h = Math.max(min, el.clientHeight - 100);
        paint(h);
        // 카드 안에 다 들어오게: 넘친 만큼 줄여서 다시 그리기 (23시까지 안 잘리게)
        const g = el.querySelector('.wk-grid');
        const pb = parseFloat(getComputedStyle(el).paddingBottom) || 0;
        const over = g.getBoundingClientRect().bottom - (el.getBoundingClientRect().bottom - pb);
        if (Math.abs(over) > 1) { h = Math.max(min, h - over); paint(h); }
        // 시간표에서 바로 휴강 · 보강 (선생님께 알림)
        wireGridEdit(el, { rows, stu: student, isStudent: true, onChanged: refresh });
      };
      const refresh = () => loadStudentSchedules(student.id).then((r) => {
        rows.splice(0, rows.length, ...r); rows.offs = r.offs; rows.offAt = r.offAt; lastKey = ''; draw();
      }).catch(() => {});
      draw();
      new ResizeObserver(() => draw()).observe($('.sa-main'));
      addEventListener('resize', draw);
      // 학원 일정 변경 (바로 반영 + 선생님 알림)
      el.addEventListener('click', (e) => {
        const add = !!e.target.closest('#tt-new');   // + 매주 일정 = 학원 추가 단계부터
        if (!add && !e.target.closest('#tt-edit')) return;
        const panel = sheet(`<div class="modal modal-lg" role="dialog" aria-label="내 일정">
          <div class="drawer-head"><h3>내 일정</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
          <div class="pane" id="se"></div></div>`, 'center');
        renderScheduleEditor($('#se', panel), student, { student: true, adding: add });
        const close = panel.close;
        panel.close = () => { close(); refresh(); };
      });
    } catch (e) { el.innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; }
  }

  /* ---------- 이번 계획 ---------- */
  async function loadPlan() {
    if (noCoach) return;
    try { Object.assign(st, await loadOpenPlan(student.id)); }
    catch (e) { $('#plan').innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    st.extra = await loadExtra(student.id, exFrom());
    st.lecs = st.items.some((i) => (i.title || '').startsWith('인강 ')) ? await loadLectures(student.id).catch(() => []) : [];
    await loadTime();
    drawPlan();
  }
  // 계획 기간 공부 시간 (항목별 · 기타)
  async function loadTime() { try { st.time = await loadPlanTime(student.id, exFrom()); } catch { st.time = { byItem: new Map(), etc: [] }; } }
  const dur = (sec) => { const m = Math.floor(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : m ? `${m}분` : '0분'; };
  /* ---------- 폰: 이번주 한눈 요약 (계획 공부, 이번 주 순공, 다음 코칭) ---------- */
  function paintSum() {
    const set = (k, v) => $$('.sum-' + k).forEach((e) => { e.textContent = v; });
    set('pct', st.items.length ? dur([...(st.time?.byItem || new Map()).values()].reduce((a, v) => a + v, 0)) : '-');
    const wk = (st.weekDone || 0) + (st.sess ? elapsedSec(st.sess) : 0) + (st.doneSec || 0) - (st.todayDoneInWeek || 0);
    const m = Math.floor(wk / 60);
    set('week', `${Math.floor(m / 60)}시간 ${m % 60}분`);
    set('coach', nextCoach());
  }
  function nextCoach() {
    const rows = (st.sched || []).filter((r) => r.category === '코칭');
    if (!rows.length) return '-';
    const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const now = n.getHours() * 60 + n.getMinutes();
    for (let k = 0; k < 14; k++) {
      const d = addDays(today(), k);
      const r = rows.find((x) => x.weekday === isoDow(d) && x.valid_from <= d && (!x.valid_to || x.valid_to >= d));
      if (!r || (k === 0 && toMin(r.end_time) <= now)) continue;
      return k === 0 ? `오늘 ${hm(r.start_time)}` : `D-${k}`;
    }
    return '-';
  }
  const ac = (i) => academyStat(i, st.plan, st.sched || [], st.progress.get(i.id));
  // 인강 항목: 계획에 넣은 강의 번호마다 들었는지 체크 (제목 '인강 선생님 강좌 4, 6~8강 (4강)' 에서 번호를 읽음)
  const lecFor = (i) => (st.lecs || []).find((l) => (i.title || '').startsWith(lecItemPrefix(l))) || null;
  const lecNums = (i, l) => {
    const t = (i.title || '').slice(lecItemPrefix(l).length).split('강')[0], out = [];
    for (const part of t.split(',')) { const [a, b] = part.split('~').map((x) => Number(x.trim())); if (a > 0) for (let n = a; n <= (b >= a ? b : a); n++) out.push(n); }
    return out;
  };
  const lastPct = (id) => {
    const it = st.items.find((x) => x.id === id);
    if (it?.academy && st.plan) return ac(it).rate ?? 0;
    const h = st.progress.get(id) || []; return h.length ? h[h.length - 1].pct : 0;
  };
  const todayPct = (id) => (st.progress.get(id) || []).find((r) => r.on_date === today())?.pct;
  // 진행률을 최근 2일(일요일 제외) 안 적었으면 알림 — 선생님 화면 빨간색 기준과 같음 (오늘 적으면 사라짐)
  function missDays() {
    if (!st.plan) return 0;
    const normal = st.items.filter((i) => !i.academy);
    if (!normal.length) return 0;
    const days = lastDays(2).filter((d) => d >= st.plan.start_date);
    if (!days.length) return 0;
    const has = (d) => normal.some((i) => (st.progress.get(i.id) || []).some((r) => r.on_date === d));
    if (has(today()) || days.some(has)) return 0;
    return days.length;
  }
  function paintNag() {
    const n = 0;   // (시트 버전) 매일 진행률 입력 없음
    const html = n ? `<button type="button" class="sa-nag" data-nag><i aria-hidden="true">!</i><span><b>진행률을 ${n}일째 안 적었어요</b><small>오늘 한 만큼 기록해 주세요. 비어 있으면 선생님 화면에 빨간색으로 떠요.</small></span><em aria-hidden="true">›</em></button>` : '';
    const m = $('#nag-m'); if (m) m.innerHTML = html;
    return html;
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#plan [data-hist]') && document.body.contains(root)) return void openHistory(student);
    if (!e.target.closest('[data-nag]') || !document.body.contains(root)) return;
    const pg = $('#pg [data-p="0"]');
    if (pg && getComputedStyle($('#pg')).display !== 'none') pg.click();
    const first = st.items.find((i) => !i.academy);
    if (first && st.open !== first.id) $(`[data-tg="${first.id}"]`)?.click();
    $('#plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  // 계획 말고 한 공부: 지금 계획 기간(없으면 이번 주)
  const exFrom = () => (st.plan?.start_date && st.plan.start_date <= today() ? st.plan.start_date : mondayOf(today()));
  const EX_SUBS = ['국어', '수학', '영어', '과학', '사회', '한국사', '기타'];
  // 계획 말고 한 공부 = 스톱워치 '기타'로 잰 것 (+ 전에 직접 적은 것)
  function exHtml() {
    const etc = st.time?.etc || [], old = st.extra || [];
    if (!etc.length && !old.length) return '';
    return `<section class="sa-ex">
      <div class="sa-ex-h"><b>계획 말고 한 공부</b></div>
      <ul class="sa-ex-l">${etc.map((x) => `<li><span class="sa-ex-s">${esc(x.subject)}</span><span class="sa-ex-n">${esc(x.memo || '-')}</span><small>${dur(x.sec)}</small></li>`).join('')}
        ${old.map((x) => `<li><span class="sa-ex-s">${esc(x.subject)}</span><span class="sa-ex-n">${esc(x.note)}</span><small>${md(x.on_date)}</small></li>`).join('')}</ul>
    </section>`;
  }

  function drawPlan() {
    const el = $('#plan');
    const nag = paintNag();
    // 보강 대상(상담일 지남 · 새 계획 없음) · 계획 없음 → 직접 계획 세우기
    const need = st.sched ? selfPlanNeed(st.plan, st.sched) : null;
    const spBtn = need ? `<div class="sa-self ${need.reason}"><div><b>${need.reason === 'makeup' ? '이번 주 상담을 하지 못했습니다' : '진행 중인 계획이 없습니다'}</b>
      <span>${need.reason === 'makeup' ? `다음 상담(${md(need.due)})까지의 계획을 직접 세우세요. 토요일 보강 때 함께 점검합니다.` : `다음 상담(${md(need.due)})까지의 계획을 직접 세우세요.`}</span></div>
      <button type="button" class="btn btn-primary btn-sm" id="sp-open">계획 세우기</button></div>` : '';
    if (!st.plan) {
      el.innerHTML = `<div class="sa-h"><h3>이번주 계획</h3><button type="button" class="link-s" data-hist>지난 기록</button></div>${spBtn || '<div class="sa-empty"><b>진행 중인 계획이 없습니다.</b>상담에서 계획을 세웁니다.</div>'}${exHtml()}`;
      $('#sp-open')?.addEventListener('click', () => openSelfPlan(student, { plan: null, items: [], sched: st.sched, need, onSaved: loadPlan }));
      paintSum();
      return;
    }
    const p = st.plan;
    el.innerHTML = `<div class="sa-h"><h3>이번주 계획</h3><span>${md(p.start_date)} – ${p.due_date ? md(p.due_date) : ''}</span><button type="button" class="link-s" data-hist>지난 기록</button></div>${spBtn}${nag ? `<div class="sa-nag-in">${nag}</div>` : ''}
      <ul class="sa-items">${st.items.map((i) => {
        if (i.academy) {
          // 학원 숙제: 학원 가는 날마다 해갔는지 체크
          const a = ac(i);
          return `<li class="sa-item ac" data-id="${esc(i.id)}">
            <div class="sa-item-h sw-h" data-sw="${esc(i.id)}" role="button" tabindex="0">
              <span class="sa-sub">${esc(i.subject)}${i.subject_detail ? `<small>${esc(i.subject_detail)}</small>` : ''}</span>
              <span class="sa-title">${esc(i.title)}${i.title.trim() === '학원 숙제' ? '' : '<em class="pl-ac">학원 숙제</em>'}</span>
              <b class="sa-pct">${a.total ? `${a.done}/${a.total}회` : '-'}</b>
            </div>
            <div class="sa-ac">${a.dates.length ? a.dates.map((d) => {
              const v = a.checks.get(d), fut = d > today(), just = st.justAc === `${i.id}:${d}`;
              return `<button type="button" class="sa-ac-d ${v ? AC_CLS[v] : ''}${just ? ' just' : ''}" data-ac-d="${d}"${fut ? ' disabled' : ''} aria-label="${dayLabel(d)} ${v ? { o: '해감', h: '반만 해감', x: '안 해감' }[v] : '체크 안 함'}">
                <span>${dayLabel(d)}</span><b>${v ? AC_MARK[v] : fut ? '예정' : '체크'}</b></button>`;
            }).join('') : '<span class="sa-ac-none">이번 기간에 학원 일정이 없습니다.</span>'}</div>
          </li>`;
        }
        const lec = lecFor(i), ln = lec ? lecNums(i, lec) : [];
        if (ln.length) {
          const done = lecState(lec).done, got = ln.filter((n) => done.includes(n)).length;
          return `<li class="sa-item ac lec" data-id="${esc(i.id)}">
            <div class="sa-item-h sw-h" data-sw="${esc(i.id)}" role="button" tabindex="0">
              <span class="sa-sub">${esc(i.subject)}${i.subject_detail ? `<small>${esc(i.subject_detail)}</small>` : ''}</span>
              <span class="sa-title">${esc(lecName(lec))}<em class="pl-ac">인강</em></span>
              <b class="sa-pct">${got}/${ln.length}강</b>
            </div>
            <div class="sa-ac">${ln.map((n) => { const on = done.includes(n);
              return `<button type="button" class="sa-ac-d ${on ? 'ok' : ''}${st.justAc === `${i.id}:${n}` ? ' just' : ''}" data-lec-n="${n}" aria-label="${n}강 ${on ? '들음' : '체크 안 함'}"><span>${n}강</span><b>${on ? 'O' : '체크'}</b></button>`; }).join('')}</div>
          </li>`;
        }
        // 공부한 시간 (계획 기간) · 누르면 이 항목으로 스톱워치
        const sec = st.time?.byItem.get(i.id) || 0, run = st.sess && !st.sess.ended_at && st.sess.plan_item_id === i.id;
        const pc = lastPct(i.id);
        return `<li class="sa-item sw-able${run ? ' running' : ''}" data-id="${esc(i.id)}">
          <div class="sa-row">
            <button type="button" class="sa-item-h" data-sw="${esc(i.id)}">
              <span class="sa-sub">${esc(i.subject)}${i.subject_detail ? `<small>${esc(i.subject_detail)}</small>` : ''}</span>
              <span class="sa-title">${esc(i.title)}${i.detail ? `<small>${esc(i.detail)}</small>` : ''}${run || sec ? `<small class="sa-tm">${run ? '<i class="sa-run"></i>공부 중, ' : ''}${sec ? dur(sec) : ''}</small>` : ''}</span>
            </button>
            <button type="button" class="sa-pctb${pc >= 100 ? ' full' : ''}" data-pct="${esc(i.id)}" aria-label="얼마나 했는지 입력"><b>${pc}%</b></button>
          </div>
          <div class="sa-bar2"><i style="width:${Math.min(100, pc)}%"></i></div>
        </li>`;
      }).join('') || '<div class="sa-empty">계획 항목이 없습니다.</div>'}</ul>${PREVIEW.on ? '' : '<div class="sa-pc"><span>계획이 바뀌었나요?</span><button type="button" class="btn btn-gray btn-sm" data-pc>계획 바꾸기</button></div>'}${exHtml()}`;
    $('[data-pc]', el)?.addEventListener('click', () => openPlanChange(student, { plan: p, items: st.items, onSaved: async () => { await loadPlan(); drawPlan(); } }));
    $('#sp-open')?.addEventListener('click', () => openSelfPlan(student, { plan: st.plan, items: st.items, sched: st.sched, need, onSaved: loadPlan }));
    paintSum();
  }
  $('#plan').addEventListener('submit', async (e) => {
    if (e.target.id !== 'ex-add') return;
    e.preventDefault();
    const note = $('#ex-note').value.trim(), subject = $('#ex-sub').value;
    if (!note) return void $('#ex-note').focus();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const row = await addExtra({ student_id: student.id, subject, note });
      st.extra = [...(st.extra || []), row];
      toast('적었어요'); drawPlan();
    } catch (ex) { toast('저장 실패: ' + ex.message); btn.disabled = false; }
  });
  $('#plan').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-ex-del]');
    if (del) {
      try { await removeExtra(del.dataset.exDel); st.extra = (st.extra || []).filter((x) => x.id !== del.dataset.exDel); drawPlan(); }
      catch (ex) { toast('삭제 실패: ' + ex.message); }
      return;
    }
    const lb = e.target.closest('[data-lec-n]');
    if (lb) {
      const item = st.items.find((i) => i.id === lb.closest('.sa-item').dataset.id), l = lecFor(item), n = Number(lb.dataset.lecN);
      const cur = lecState(l), done = cur.done.includes(n) ? cur.done.filter((x) => x !== n) : [...cur.done, n];
      try {
        await saveLessons(l.id, { ...cur, done });
        l.lessons = { ...(l.lessons || {}), done };
        const ln = lecNums(item, l), pct = Math.round((ln.filter((x) => done.includes(x)).length / ln.length) * 100);
        await saveProgress(item, pct);
        const h = (st.progress.get(item.id) || []).filter((r) => r.on_date !== today());
        h.push({ item_id: item.id, on_date: today(), pct }); st.progress.set(item.id, h);
        st.justAc = `${item.id}:${n}`; drawPlan(); st.justAc = null;
      } catch (ex) { toast('저장 실패: ' + ex.message); }
      return;
    }
    const acb = e.target.closest('[data-ac-d]');
    if (acb) {
      // 체크 안 함 → O(해감) → △(반만 · 50%) → X(안 해감) → O …
      const item = st.items.find((i) => i.id === acb.closest('.sa-item').dataset.id), d = acb.dataset.acD;
      const cur = (st.progress.get(item.id) || []).find((r) => r.on_date === d);
      const v = AC_PCT[!cur ? 'o' : { o: 'h', h: 'x', x: 'o' }[acOf(cur.pct)]];
      try {
        await saveProgress(item, v, d);
        const h = (st.progress.get(item.id) || []).filter((r) => r.on_date !== d);
        h.push({ item_id: item.id, on_date: d, pct: v }); h.sort((x, y) => (x.on_date < y.on_date ? -1 : 1));
        st.progress.set(item.id, h);
        st.justAc = `${item.id}:${d}`;   // 방금 누른 칸만 톡 튀게
        drawPlan(); st.justAc = null;
      } catch (ex) { toast('저장 실패: ' + ex.message); }
      return;
    }
    const pb = e.target.closest('[data-pct]');
    if (pb) return pickPct(st.items.find((i) => i.id === pb.dataset.pct));
    // 항목을 누르면 그 항목으로 스톱워치
    const sw = e.target.closest('[data-sw]');
    if (sw) openSW(st.items.find((i) => i.id === sw.dataset.sw));
  });

  // 이 항목을 지금까지 몇 % 했는지 (요일별 X · 그때그때 덮어씀, 상담 때 참고)
  function pickPct(item) {
    const cur = lastPct(item.id);
    const m = sheet(`<div class="modal modal-s pp" role="dialog" aria-label="얼마나 했나요">
      <div class="drawer-head"><h3>${esc(item.subject)}, ${esc(item.title)}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body"><p class="pp-q">지금까지 얼마나 했나요?</p>
        <div class="pp-grid">${[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((v) => `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${v}%</button>`).join('')}</div></div></div>`, 'center');
    m.querySelector('.pp-grid').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      const v = Number(b.dataset.v);
      try {
        await saveProgress(item, v);
        const h = (st.progress.get(item.id) || []).filter((r) => r.on_date !== today());
        h.push({ item_id: item.id, on_date: today(), pct: v });
        st.progress.set(item.id, h);
        m.close(); drawPlan(); toast(`${v}% 저장했어요`);
      } catch (ex) { toast('저장 실패: ' + ex.message); }
    });
  }

  /* ---------- 스톱워치 버튼 ---------- */
  async function loadSess() {
    try { const r = await loadSessions(student.id); st.sess = r.active; st.doneSec = r.doneSec; st.bySub = r.bySub; } catch { st.sess = null; }
    try { const w = await loadWeekDone(student.id); Object.assign(st, { weekDone: w.weekDone, todayDoneInWeek: w.todayDone, weekBySub: w.weekBySub, todayBySub: w.todayBySub }); } catch { /* 요약만 비움 */ }
    paintFab(); paintSum();
  }
  function paintFab() {
    // "오늘 공부시간" (오늘 누적 = 끝난 세션 + 지금 세션) — 폰은 위쪽, 태블릿·PC는 이번주 계획 위
    const sec = (st.doneSec || 0) + (st.sess ? elapsedSec(st.sess) : 0);
    const on = !!st.sess && !st.sess.paused_at;
    const txt = on ? clock(sec) : `${Math.floor(sec / 3600)}시간 ${Math.floor(sec / 60) % 60}분`;
    for (const id of ['today', 'today2']) {
      const b = $('#' + id); if (!b) continue;
      $('#' + id + '-t').textContent = txt; b.classList.toggle('on', on);
    }
    paintSum();
  }
  // 이번 주 과목별 순공 (끝난 세션 + 지금 세션)
  function weekModal() {
    const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    const wk = new Map(st.weekBySub || []), td = new Map(st.bySub || []);
    for (const [k, v] of st.todayBySub || []) add(wk, k, -v);
    for (const [k, v] of td) add(wk, k, v);
    if (st.sess) { const e = elapsedSec(st.sess); add(wk, st.sess.subject, e); add(td, st.sess.subject, e); }
    const rows = [...wk.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((a, [, v]) => a + v, 0), max = rows[0]?.[1] || 1;
    const hm_ = (sec) => { const m = Math.floor(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
    const mon = mondayOf(today());
    sheet(`<div class="modal modal-s" role="dialog" aria-label="이번 주 순공">
      <div class="drawer-head"><h3>이번 주 순공</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body">
        <div class="wk-total"><span>${md(mon)} – ${md(addDays(mon, 6))}</span><b>${hm_(total)}</b></div>
        ${rows.length ? `<ul class="wk-subs">${rows.map(([k, v]) => `<li>
          <span class="wk-s">${esc(k)}</span>
          <div class="wk-bar"><i style="width:${Math.max(3, Math.round((v / max) * 100))}%"></i></div>
          <span class="wk-v"><b>${hm_(v)}</b>${td.get(k) ? `<small>오늘 ${hm_(td.get(k))}</small>` : ''}</span></li>`).join('')}</ul>`
          : '<p class="sa-empty">이번 주 기록이 없습니다.</p>'}
      </div></div>`, 'center');
  }
  root.addEventListener('click', (e) => { if (e.target.closest('[data-wk]')) weekModal(); });
  let swOpen = false;
  function openSW(pick = null) {
    swOpen = true;
    openStopwatch(student, { items: st.plan ? st.items : [], pick, onChange: async () => { swOpen = false; await loadSess(); await loadTime(); drawPlan(); } });
  }
  $('#today2').addEventListener('click', () => openSW());
  $('#today').addEventListener('click', () => openSW());
  // 폰: 이번주 계획 | 시간표 옆으로 넘기기 (계획 실행이 우선이라 계획 먼저)
  const sam = $('#sam'), pg = $('#pg');
  pg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) sam.scrollTo({ left: Number(b.dataset.p) * sam.clientWidth, behavior: 'smooth' }); });
  // 폰: 흰 선택 표시가 손가락으로 넘기는 만큼 실시간으로 따라 움직임
  const ind = document.createElement('i'); ind.className = 'sa-pg-ind'; pg.prepend(ind);
  const follow = () => {
    const max = Math.max(1, sam.scrollWidth - sam.clientWidth), k = Math.min(1, Math.max(0, sam.scrollLeft / max));
    const b0 = pg.querySelector('[data-p="0"]'), b1 = pg.querySelector('[data-p="1"]');
    if (!b0?.offsetWidth) return;
    ind.style.width = `${b0.offsetWidth}px`;
    ind.style.transform = `translateX(${b0.offsetLeft + (b1.offsetLeft - b0.offsetLeft) * k}px)`;
  };
  sam.addEventListener('scroll', () => {
    const i = Math.round(sam.scrollLeft / Math.max(1, sam.clientWidth));
    $$('button', pg).forEach((b) => b.classList.toggle('on', Number(b.dataset.p) === i));
    follow();
  }, { passive: true });
  addEventListener('resize', follow); requestAnimationFrame(follow);
  // 2시간 확인 시점이 되면 스톱워치를 자동으로 열어 확인 팝업 표시
  const t = setInterval(() => {
    if (root._view !== token || !document.body.contains(root)) return clearInterval(t);
    paintFab();
    if (!swOpen && st.sess && !st.sess.paused_at && needsCheck(st.sess)) openSW();
  }, 1000);

  await Promise.all([loadAtt(), loadTT(), loadPlan(), loadSess()]);
}
