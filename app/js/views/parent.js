// 학부모 화면
//  메인: 자녀별 지금 상태(등원 체크 = 몰입 중) + 최근 보고서(공개되면 바로 뜸) + 문의는 카카오톡 채널 + 이번 주 계획 · 시간표
//  (시트 버전: 채팅 없음)
import { mount, $, $$, esc, BRAND } from '../ui.js';
import { sb } from '../sb.js';
import { short, today, mondayOf, DOW, hm, isoDow } from '../date.js';
import { openReportViewer } from './report-viewer.js';
import { segBar } from './progress-bar.js';
import { academyStat } from '../data/academy.js';
import { loadOpenPlan } from '../data/student.js';
import { getKakao } from '../data/chat.js';
import { openHistory } from './history.js';
import { mountPushCard } from './push-card.js';
import { PREVIEW } from '../app-role.js';
import { weekGrid } from '../teacher/schedule-editor.js';
import { loadStudentSchedules, loadVacations, withTerm } from '../data/schedules.js';
import { nowBlock, outInfo, isClosedNow } from '../data/att-rules.js';

const md = (d) => (d ? short(d).replace(/\(.\)/, '') : '');
const KAKAO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4C7 4 3 7.1 3 11c0 2.5 1.7 4.7 4.2 6l-1 3.6 4.1-2.7c.6.1 1.1.1 1.7.1 5 0 9-3.1 9-7s-4-7-9-7z"/></svg>';

export async function renderParentHome({ students, onLogout }) {
  const st = { cur: 0, view: 'home', sched: new Map(), live: new Map(), reps: new Map(), kakao: '' };
  mount(`<div class="pa">
    <header class="top"><div class="top-in">${BRAND}<div class="spacer"></div>
      ${PREVIEW.on ? '' : '<button type="button" class="chip muted" id="lo">로그아웃</button>'}</div></header>
    <main class="pa-page" id="pa"></main></div>`);
  $('#lo')?.addEventListener('click', onLogout);
  const root = $('#pa'); const token = {}; root._view = token;
  const kid = () => students[st.cur];

  /* ---------- 데이터 ---------- */
  // 오늘 진행 중인 스톱워치 → 몰입 중(과목) / 일시정지 / 아님
  async function loadLive() {
    try {
      const { data, error } = await sb.from('study_sessions').select('student_id,subject,ended_at,paused_at')
        .in('student_id', students.map((s) => s.id)).eq('study_date', today()).is('ended_at', null);
      if (error) throw error;
      st.live = new Map((data || []).map((r) => [r.student_id, r]));
    } catch { st.live = new Map(); }
    // 토요일은 등원(복귀) 상태 = 몰입 중
    st.att = new Map();
    if (true) {   // 출결: 매일
      try {
        const { data } = await sb.from('attendance').select('student_id,kind,at,reason,expect_back').in('student_id', students.map((s) => s.id)).eq('on_date', today()).order('at');
        (data || []).forEach((r) => st.att.set(r.student_id, r));
      } catch { /* 없음 */ }
    }
    await Promise.all(students.map((k) => loadSched(k).catch(() => [])));   // 지금 학원·학교 일정인지 (주중도)
  }
  async function loadSched(s) {
    if (st.sched.has(s.id)) return st.sched.get(s.id);
    const rows = withTerm(await loadStudentSchedules(s.id), s.school, await loadVacations());
    st.sched.set(s.id, rows); return rows;
  }
  // 공개된 보고서 (최근 순)
  async function loadReports() {
    try {
      const { data, error } = await sb.from('reports').select('*').in('student_id', students.map((x) => x.id)).not('published_at', 'is', null).order('published_at', { ascending: false });
      if (error) throw error;
      st.reps = new Map(students.map((x) => [x.id, (data || []).filter((r) => r.student_id === x.id)]));
    } catch { st.reps = new Map(); }
  }

  /* ---------- 메인 ---------- */
  const statusHtml = (s) => {
    const a = st.live.get(s.id);
    const sat = true, at = st.att?.get(s.id);   // 매일 출결 기준
    // 지금 일정 중(끝 + 이동 시간 포함)이면 '외출 · 학원명' — 선생님 현황판과 같은 기준
    //  학생 입력 우선: 토요일은 출결 기록, 주중은 스톱워치를 켜 두었으면 그걸 따름
    const t0 = today(), n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })), nowMin = n.getHours() * 60 + n.getMinutes();
    const todayRows = (st.sched.get(s.id) || []).filter((r) => r.weekday === isoDow(t0) && r.valid_from <= t0 && (!r.valid_to || r.valid_to >= t0) && !r._off?.has(t0) && (!r.term || !st.sched.get(s.id).termAt || r.term === st.sched.get(s.id).termAt(t0)));
    const closed = isClosedNow(isoDow(t0), nowMin);   // 운영 시간 밖(주중 23시~다음 날 6시) → 하원
    const nb = closed ? null : nowBlock(s, todayRows, nowMin);
    // 몰입 중 = 등원(복귀) 체크한 상태만. 외출은 외출 · 사유, 체크 전 일정 중이면 그 일정
    const on = !closed && !!at && (at.kind === '등원' || at.kind === '복귀');
    const out = !on && at?.kind === '외출' ? outInfo(s, at, todayRows, nowMin) : null;
    const blk = !on && !out && !at && nb ? nb : null;
    void sat;
    return `<button type="button" class="pa-kid${on ? ' on' : ''}${out ? ' out' : ''}${students[st.cur] === s ? ' cur' : ''}" data-k="${students.indexOf(s)}">
      <div class="pa-kid-h"><b>${esc(s.name)}</b><span>${esc(s.grade || '')}</span></div>
      <div class="pa-st"><i></i>${on ? (a && !a.paused_at ? `${esc(a.subject)} 몰입 중` : '몰입 중') : out ? `외출 · ${esc(out.name)}` : blk ? `${esc(blk.name)}${blk.moving ? ' 끝 · 이동 중' : ''}` : closed || at?.kind === '하원' ? '하원' : '아직 등원 전'}</div>
      ${out ? `<div class="pa-ret">${out.moving ? '이동 중 · ' : ''}${out.back ? `${out.back} 복귀 예정` : '복귀 시간 미정'}</div>` : ''}
    </button>`;
  };
  async function drawHome() {
    st.view = 'home';
    const nc = kid().coaching === false;   // 개인 코칭 안 하는 학생: 시간표 + 채팅만 (SQL 32)
    root.innerHTML = `
      <section class="pa-kids2">${students.map(statusHtml).join('')}</section>
      <div id="pa-push"></div>
      ${nc ? '' : '<section class="card pa-report" id="pa-report"></section>'}
      ${st.kakao ? `<a class="pa-kakao" href="${esc(st.kakao)}" target="_blank" rel="noopener">${KAKAO}<div><b>학습 문의</b><span>카카오톡 채널로 연결돼요</span></div><em>›</em></a>` : ''}
      ${nc ? '' : `<section class="card pa-plan" id="pa-plan"><div class="pa-tt-h"><h3>${students.length > 1 ? `${esc(kid().name)} ` : ''}이번 주 계획</h3><span id="pa-plan-p"></span></div><div class="pa-empty">불러오는 중</div></section>
      <button type="button" class="pa-histbar" id="pa-hist"><span>지난 계획 기록</span><small>최근 8주 이행도</small><em aria-hidden="true">›</em></button>`}
      <section class="card pa-tt"><div class="pa-tt-h"><h3>${students.length > 1 ? `${esc(kid().name)} ` : ''}이번 주 시간표</h3><span>${md(mondayOf(today()))} 주</span></div>
        <div class="pa-coach" id="pa-coach" hidden></div>
        <div id="pa-grid"><div class="pa-empty">불러오는 중</div></div></section>`;
    $('#pa-hist')?.addEventListener('click', () => openHistory(kid()));
    if (!PREVIEW.on) mountPushCard($('#pa-push'), 'parent');
    if (!nc) { drawReport(); drawPlan(); }
    $$('.pa-kid', root).forEach((b) => b.addEventListener('click', () => { st.cur = Number(b.dataset.k); drawHome(); }));
    try {
      const rows = await loadSched(kid());
      const g = $('#pa-grid'); if (!g || root._view !== token || st.view !== 'home') return;
      // 고정 상담 시간 (코칭 배정)
      const t = today();
      const c = rows.filter((r) => r.category === '코칭' && r.valid_from <= t && (!r.valid_to || r.valid_to >= t)).sort((x, y) => (x.valid_from < y.valid_from ? 1 : -1))[0];
      const cb = $('#pa-coach');
      if (cb && c) { cb.hidden = false; cb.innerHTML = `<span>정기 상담</span><b>매주 ${DOW[c.weekday]}요일 ${hm(c.start_time)}</b>`; }
      // 한 화면에 들어오게: 화면 높이에 맞춤
      const h = Math.round(Math.min(460, Math.max(320, innerHeight * 0.5)));
      g.innerHTML = weekGrid(rows, mondayOf(today()), today(), 40, { fitH: h, squeezeSchool: true, nowLine: true });
    } catch (e) { const g = $('#pa-grid'); if (g) g.innerHTML = `<div class="pa-empty">불러오기 실패: ${esc(e.message)}</div>`; }
  }

  /* ---------- 이번 주 계획 이행도 ---------- */
  async function drawPlan() {
    const box = $('#pa-plan'); if (!box) return;
    const k = kid();
    try {
      const [{ plan, items, progress }, rows] = await Promise.all([loadOpenPlan(k.id), loadSched(k)]);
      if (!$('#pa-plan') || kid() !== k) return;
      if (!plan || !items.length) { box.innerHTML = `<div class="pa-tt-h"><h3>${students.length > 1 ? `${esc(kid().name)} ` : ''}이번 주 계획</h3></div><p class="pa-none">진행 중인 계획이 없습니다.</p>`; return; }
      const its = items.map((i) => {
        const h = progress.get(i.id) || [];
        if (i.academy) { const a = academyStat(i, plan, rows, h); return { i, h, a, pct: a.rate }; }
        return { i, h, pct: h.length ? h[h.length - 1].pct : 0 };
      });
      const vals = its.map((x) => x.pct).filter((v) => v != null);
      const avg = vals.length ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : null;
      box.innerHTML = `<div class="pa-tt-h"><h3>${students.length > 1 ? `${esc(kid().name)} ` : ''}이번 주 계획</h3><span>${md(plan.start_date)} – ${plan.due_date ? md(plan.due_date) : ''}${avg != null ? ` · 평균 <b class="cu">${avg}%</b>` : ''}</span></div>
        <ul class="pa-its">${its.map((x) => `<li>
          <span class="pa-sub">${esc(x.i.subject)}${x.i.subject_detail ? `<small>${esc(x.i.subject_detail)}</small>` : ''}</span>
          <div class="pa-it-t"><p>${esc(x.i.title)}${x.i.academy && x.i.title.trim() !== '학원 숙제' ? '<em>학원 숙제</em>' : ''}</p>${x.i.academy ? '' : segBar(x.h, { legend: false })}</div>
          <b>${x.i.academy ? (x.a.total ? `${x.a.done}/${x.a.total}회` : '-') : `${x.pct}%`}</b></li>`).join('')}</ul>`;
    } catch (e) { box.innerHTML = `<div class="pa-tt-h"><h3>${students.length > 1 ? `${esc(kid().name)} ` : ''}이번 주 계획</h3></div><p class="pa-none">불러오기 실패: ${esc(e.message)}</p>`; }
  }

  /* ---------- 최근 보고서 (공개되면 바로) ---------- */
  function drawReport() {
    const box = $('#pa-report'); if (!box) return;
    const list = st.reps.get(kid().id) || [], r = list[0];
    const head = `<div class="pa-tt-h"><h3>${students.length > 1 ? `${esc(kid().name)} ` : ''}상담 보고서</h3>${r ? `<span>${md(r.period_end || r.published_at?.slice(0, 10))} 상담${r.read_at ? '' : ' · <b class="pa-new">새 보고서</b>'}</span>` : ''}</div>`;
    if (!r) { box.innerHTML = `${head}<p class="pa-none">아직 공개된 보고서가 없습니다.</p>`; return; }
    box.innerHTML = `${head}<button type="button" class="pa-paper" id="pa-paper" aria-label="보고서 크게 보기"></button>
      <div class="pa-rep-f"><button type="button" class="btn btn-primary" id="pa-open">크게 보기</button>
        ${list.length > 1 ? `<select id="pa-old" aria-label="지난 보고서">${list.map((x, i) => `<option value="${i}">${md(x.period_end)} 상담</option>`).join('')}</select>` : ''}</div>`;
    const sumOf = (x) => {
      const rs = (x.rates || []).filter((v) => v.rate != null), avg = rs.length ? Math.round(rs.reduce((a2, v) => a2 + v.rate, 0) / rs.length) : null;
      return `<div class="pa-sum">${x.is_absent ? '<b>이번 상담은 결석했습니다</b>' : avg != null ? `<span>평균 이행도</span><b class="${avg >= 90 ? 'g' : ''}">${avg}%</b>` : ''}
        ${(x.rates || []).length ? `<ul>${x.rates.map((v) => `<li><span>${esc(v.subject)}</span><em>${esc(v.title || '')}</em><b>${v.rate != null ? v.rate + '%' : '-'}</b></li>`).join('')}</ul>` : ''}
        ${x.summary ? `<p>${esc(x.summary)}</p>` : ''}</div>`;
    };
    const show = (x) => { $('#pa-paper', box).innerHTML = sumOf(x); if (!x.read_at) { sb.rpc('mark_report_read', { rid: x.id }).catch(() => {}); x.read_at = new Date().toISOString(); } };
    let cur = r; show(cur);
    const big = () => openReportViewer(cur, kid(), `${kid().name} ${md(cur.period_end)} 보고서`);
    $('#pa-open', box).addEventListener('click', big);
    $('#pa-paper', box).addEventListener('click', big);
    $('#pa-old', box)?.addEventListener('change', (e) => { cur = list[Number(e.target.value)]; show(cur); });
  }

  await Promise.all([loadLive(), loadReports(), getKakao().then((u) => { st.kakao = u || ''; }).catch(() => {})]);
  const firstNew = students.findIndex((x) => (st.reps.get(x.id) || [])[0] && !(st.reps.get(x.id) || [])[0].read_at);
  if (firstNew > 0) st.cur = firstNew;
  drawHome();
  // 상태는 1분마다 새로 (메인에 있을 때만 다시 그림)
  const t = setInterval(async () => {
    if (root._view !== token || !document.body.contains(root)) return clearInterval(t);
    const had = (st.reps.get(kid().id) || [])[0]?.id;
    await Promise.all([loadLive(), loadReports()]);
    if (st.view === 'home') {
      $$('.pa-kid', root).forEach((b) => { b.outerHTML = statusHtml(students[Number(b.dataset.k)]); });
      $$('.pa-kid', root).forEach((b) => b.addEventListener('click', () => { st.cur = Number(b.dataset.k); drawHome(); }));
      if ((st.reps.get(kid().id) || [])[0]?.id !== had) drawReport();
    }
  }, 60000);
}
