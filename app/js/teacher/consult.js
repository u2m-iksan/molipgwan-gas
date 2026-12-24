// 상담 화면 (전체 페이지 #/consult?sid=…&on=…): ① 상담 (지난 계획 이행도 → 다음 계획 → 총평) ② 보고 (GPT 정돈 → 학부모 카드 공개)
import { $, $$, esc, toast, sheet, X, flashDone, saveState, fadeOut, popIn, celebrate } from '../ui.js';
import { today, short, addDays } from '../date.js';
import { refPanel } from './ref-panel.js';
import { loadExtra } from '../data/extra.js';
import { segBar } from '../views/progress-bar.js';
import { SUBJECTS } from '../data/students.js';
import { loadLecBox, lecOf, lecChips, lecItem, lecPrev, lecPrevRate, wireLec } from './lectures.js';
import { lecItemPrefix, lecItemTitle, saveLessons } from '../data/lectures.js';
import { sb } from '../sb.js';
import { loadStudentSchedules, loadVacations, withTerm } from '../data/schedules.js';
import { hasAcademy, matches, academyStat, dayLabel, AC_MARK, AC_CLS, liveAcademy } from '../data/academy.js';
import {
  loadConsult, loadCarryCandidates, saveConsult, saveConsultTx, saveReport, computeReportStats,
  buildPrompt, parseGpt, reportSubjects, noticeText,
} from '../data/coaching.js';
import { loadCamp, saveMid, midOk, planEnd, satOf } from '../data/camp.js';
import { mountReport, autoBadges, badgesOf, BADGE_ORDER } from '../views/report-card.js';
import { openReportViewer } from '../views/report-viewer.js';
import { mountSend } from './send-report.js';


async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}

const SIDE_KEY = 'molip-ref-side';
const PEN_S = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const PANEL_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/></svg>';

export function renderConsult(root, stu, scheduled, { onSaved } = {}) {
  const panel = root;
  const wide = () => window.innerWidth > 720;
  const sideOpen = wide() && localStorage.getItem(SIDE_KEY) === '1';   // 폰에서는 항상 접힌 채로 시작
  root.innerHTML = `
    <div class="cp">
      <header class="cp-head">
        <a href="#/coaching" class="cp-back" aria-label="코칭으로"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a>
        <div class="cp-title">
          <h2>${esc(stu.name)}</h2>
          <p id="cp-sub">${esc(stu.grade)}, ${short(scheduled)} 상담</p>
        </div>
        <div class="cp-tools">
          <button type="button" class="btn btn-gray btn-sm cp-ref${sideOpen ? ' on' : ''}" id="cp-toggle" aria-pressed="${sideOpen}">${PANEL_IC}참고사항</button>
          <a class="btn btn-gray btn-sm" href="#/students?open=${esc(stu.id)}">일정</a>
        </div>
      </header>
      <div class="cp-busy" id="cp-busy" role="status" hidden></div>
      <div class="cp-wrap${sideOpen ? ' side-open' : ''}" id="cp-wrap">
        <aside class="cp-side" id="cp-side" aria-label="상담 참고사항"></aside>
        <div class="cp-main">
          <div class="pane" id="p-c"><div class="cp-body"><div class="empty">불러오는 중</div></div></div>
          <div class="pane" id="p-r" hidden></div>
          <div class="pane" id="p-s" hidden></div>
        </div>
      </div>
    </div>`;

  // 왼쪽 상담 참고사항 패널 (이행도 · 순공시간 · 성적)
  const wrap = $('#cp-wrap', root);
  refPanel($('#cp-side', root), stu, { onClose: () => setSide(false) });
  function setSide(on) {
    wrap.classList.toggle('side-open', on);
    const b = $('#cp-toggle', root); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    if (wide()) localStorage.setItem(SIDE_KEY, on ? '1' : '0');
  }
  $('#cp-toggle', root).addEventListener('click', () => {
    if (wide()) return setSide(!wrap.classList.contains('side-open'));
    // 폰: 왼쪽에서 밀려 나오는 패널
    const d = sheet('<aside class="drawer drawer-left cp-side-m" aria-label="상담 참고사항"></aside>', 'left');
    refPanel($('.cp-side-m', d), stu, { onClose: () => d.close() });
  });

  const st = {
    d: null, me: null,
    heldOn: today(), absent: false, isNew: false, isLeaving: false, skipPrev: false,
    prevItems: [], newItems: [], removedIds: [], removedPrevIds: [], summary: '', checkItems: [],
    carry: null, report: null, coachingId: null, lec: {},
    camp: null, first: false, goal: '', makeup: [],   // 윈터/썸머스쿨: 플랜 코칭 / 점검 코칭
    profile: { goal: stu.goal || '', strong: [...(stu.strong_subjects || [])], weak: [...(stu.weak_subjects || [])], habits: stu.habits?.length ? [...stu.habits] : [''] },
  };

  /* ---------- 같은 상담을 다른 선생님이 열고 있으면 경고 (SQL 20, 30초마다 확인, 표 없으면 조용히 생략) ---------- */
  (async () => {
    const ses = await sb.auth.getSession().catch(() => null);
    const email = ses?.data?.session?.user?.email; if (!email) return;
    const name = (await sb.from('teachers').select('name').eq('email', email).maybeSingle()).data?.name || '';
    const key = { student_id: stu.id, scheduled_on: scheduled, editor: email };
    let alive = true;
    const beat = async () => {
      if (!document.body.contains(root)) { alive = false; sb.from('consult_presence').delete().match(key).then(() => {}, () => {}); return; }
      const up = await sb.from('consult_presence').upsert({ ...key, editor_name: name, seen_at: new Date().toISOString() }, { onConflict: 'student_id,scheduled_on,editor' });
      if (up.error) { alive = false; return; }   // SQL 20 전
      const since = new Date(Date.now() - 90e3).toISOString();
      const { data } = await sb.from('consult_presence').select('editor,editor_name').eq('student_id', stu.id).eq('scheduled_on', scheduled).neq('editor', email).gte('seen_at', since);
      const box = $('#cp-busy', root); if (!box) return;
      const others = (data || []).map((x) => `${x.editor_name || x.editor.split('@')[0].replace(/^t-/, '')} 선생님`);
      box.hidden = !others.length;
      box.innerHTML = others.length ? `<b>${esc(others.join(', '))}</b>도 지금 이 상담을 열어 두었습니다. 동시에 저장하면 나중에 저장한 내용으로 덮어씁니다.` : '';
    };
    await beat();
    const t = setInterval(() => { if (!alive) return clearInterval(t); beat(); }, 30000);
    addEventListener('pagehide', () => sb.from('consult_presence').delete().match(key), { once: true });
  })();

  /* ---------- 작성 중 내용 임시저장 (이 기기) — 다른 화면으로 가거나 창을 닫아도 유실 안 됨 ---------- */
  const DKEY = `molip-draft:${stu.id}:${scheduled}`;
  const DFIELDS = ['heldOn', 'absent', 'isNew', 'isLeaving', 'skipPrev', 'summary', 'checkItems', 'profile', 'prevItems', 'newItems', 'removedIds', 'removedPrevIds', 'first', 'goal', 'makeup'];
  let dTimer = 0, dReady = false;
  const readDraft = () => { try { return JSON.parse(localStorage.getItem(DKEY) || 'null'); } catch { return null; } };
  const clearDraft = () => { clearTimeout(dTimer); try { localStorage.removeItem(DKEY); } catch { /* 무시 */ } };
  const queueDraft = () => {
    if (!dReady) return;
    const ss = saveState($('#cs-draft', panel));
    ss.saving('임시저장 중');
    clearTimeout(dTimer);
    dTimer = setTimeout(() => {
      try {
        const snap = { ts: Date.now(), kind: st.camp?.kind || '' }; DFIELDS.forEach((k) => { snap[k] = st[k]; });
        localStorage.setItem(DKEY, JSON.stringify(snap));
        ss.saved('임시저장됨');
      } catch { ss.failed('임시저장 실패'); }
    }, 600);
  };
  panel.addEventListener('input', (e) => { if (e.target.closest('#p-c')) queueDraft(); });
  panel.addEventListener('click', (e) => { if (e.target.closest('#p-c button:not(#cs-save):not([href])')) setTimeout(queueDraft, 0); });

  /* ---------- 단계: ① 상담 → ② 프롬프트, 보고 저장 → ③ 전송(선택) ---------- */
  st.tab = 'c';
  const STEPS = [['c', '상담'], ['r', '프롬프트, 저장'], ['s', '전송', '선택']];
  const stepDone = (k) => (k === 'c' ? !!st.coachingId
    : k === 'r' ? !!(st.report && (st.report.summary || (st.report.subject_feedback || []).length || st.report.published_at))
      : !!st.report?.sent_at);
  const ckSeen = new Set();   // 이미 보여 준 단계 체크 (다시 그려도 안 튀게)
  const stepsHtml = () => `<ol class="cs-steps" aria-label="상담 단계">${STEPS.map(([k, label, opt], i) => `
    <li class="${st.tab === k ? 'cur' : ''}${stepDone(k) ? ' done' : ''}${stepDone(k) && ckSeen.has(k) ? ' ck-old' : ''}"><button type="button" data-step="${k}"${st.tab === k ? ' aria-current="step"' : ''}>
      <i>${stepDone(k) && st.tab !== k ? '✓' : i + 1}</i><span>${label}${opt ? `<small>${opt}</small>` : ''}</span></button></li>`).join('<li class="sep" aria-hidden="true"></li>')}</ol>`;
  function paintSteps() {
    const h = stepsHtml();
    $$('.cs-steps-slot', panel).forEach((x) => { x.innerHTML = h; });
    STEPS.forEach(([k]) => { if (stepDone(k) && st.tab !== k) ckSeen.add(k); else if (!stepDone(k)) ckSeen.delete(k); });
  }
  async function showTab(v) {
    if (v === st.tab) return;
    if ((v === 'r' || v === 's') && !st.report) return toast('1단계 상담을 먼저 저장하세요');
    if (st.tab === 'r' && st.flushReport) await st.flushReport();
    const ORD = { c: 0, r: 1, s: 2 }, fwd = ORD[v] > ORD[st.tab];
    st.tab = v;
    $('#p-c', panel).hidden = v !== 'c';
    $('#p-r', panel).hidden = v !== 'r';
    $('#p-s', panel).hidden = v !== 's';
    if (v === 'r' && !st.rDrawn) { drawReport(); st.rDrawn = true; }
    if (v === 's') drawSend();
    // 단계 넘어갈 때 부드럽게: 앞으로는 오른쪽에서, 뒤로는 왼쪽에서
    const pn = $('#p-' + v, panel);
    pn.classList.remove('in-fwd', 'in-back'); void pn.offsetWidth; pn.classList.add(fwd ? 'in-fwd' : 'in-back');
    paintSteps();
    window.scrollTo(0, 0);
  }
  panel.addEventListener('click', (e) => { const b = e.target.closest('.cs-steps [data-step]'); if (b) showTab(b.dataset.step); });

  /* ---------- 불러오기 ---------- */
  (async () => {
    try {
      st.camp = await loadCamp(stu, scheduled);
      const [d, ses, sched0, vac] = await Promise.all([loadConsult(stu.id, scheduled, openFrom()), sb.auth.getSession(), loadStudentSchedules(stu.id).catch(() => []), loadVacations()]);
      st.d = d; st.me = ses?.data?.session?.user?.email || null;
      st.extra = await loadExtra(stu.id, d.prevPlan?.start_date || addDays(scheduled, -7), scheduled);
      const sched = withTerm(sched0, stu.school, vac);
      st.sched = sched; st.acHas = (i) => hasAcademy(i, sched);
      if (st.camp) $('#cp-sub', root).textContent = `${stu.grade}, ${short(scheduled)} ${st.camp.kind} 코칭`;
      const c = d.coaching;
      if (c) {
        Object.assign(st, {
          heldOn: c.held_on || today(), absent: c.kind === '결석', isNew: c.is_new, isLeaving: c.is_leaving,
          summary: c.summary_raw || '', coachingId: c.id,
        });
      }   // 신규생은 선생님이 직접 체크 (기존 재원생은 지난 계획을 직접 입력)
      st.report = d.report;
      // 이행도 생략: 저장된 상담이면 그 값 그대로, 처음 여는 상담이면 지난 계획이 두 주 가까이 묵었을 때(지난주 결석 · 시험 주간 뒤) 자동으로 켬
      st.skipPrev = c ? !!d.report?.stats?.plan_only : !!(d.prevPlan && d.prevPlan.start_date <= addDays(scheduled, -12));
      hydrate(true);
      if (st.first) st.skipPrev = false;
      if (!d.newPlan && !isMid()) seedAcademy();
      const dr = readDraft();
      if (dr && (dr.kind || '') === (st.camp?.kind || '') && (!c || !c.created_at || dr.ts > Date.parse(c.created_at))) {
        DFIELDS.forEach((k) => { if (dr[k] !== undefined) st[k] = dr[k]; });
        toast('작성 중이던 내용을 이어서 불러왔습니다');
      } else if (dr) clearDraft();
      st.lec.mid = isMid();
      await loadLecBox(st.lec, stu, scheduled).catch(() => { st.lec.list = st.lec.list || []; st.lec.mode = {}; st.lec.all = new Set(); st.lec.stu = stu; st.lec.on = scheduled; });
      wireLec($('#p-c', panel), st.lec, lecHandlers);
      drawConsult();
      dReady = true;
      if (dr && readDraft()) saveState($('#cs-draft', panel)).saved('임시저장됨');
    } catch (e) {
      $('#p-c .cp-body', panel).innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`;
    }
  })();

  const isMid = () => st.camp?.kind === '점검';
  const openFrom = () => (st.camp?.kind === '플랜' ? st.camp.mon : scheduled);
  // 불러온 계획 → 화면 상태. 점검은 저장해 둔 중간 이행도, 플랜은 중간 이행도(옆에 표시)와 보완 학습을 붙임
  function hydrate(fresh) {
    const d = st.d, S = d.report?.stats?.kind ? d.report.stats : null, mid = isMid();
    const last = (id) => { const h = d.progress.get(id); return h?.length ? h[h.length - 1].pct : null; };
    const acRate = (i) => (i.academy && d.prevPlan ? academyStat(i, d.prevPlan, st.sched, d.progress.get(i.id), !mid && d.prevPlan.due_date ? d.prevPlan.due_date : today()).rate : null);
    const rep = st.camp && !mid && d.prevPlan ? st.camp.midRep(d.prevPlan.id) : null, midOf = new Map(((mid ? S : rep?.stats)?.mid || []).map((x) => [x.id, x]));
    st.prevItems = d.prevItems.map((i) => {
      const m = midOf.get(i.id), auto = fresh ? (i.academy ? acRate(i) : last(i.id)) : null;
      if (mid) return m ? { ...i, final_rate: m.rate, final_note: m.note, ...(m.set ? { _ok: m.ok } : {}) } : { ...i, final_rate: auto };
      return { ...i, final_rate: i.final_rate ?? auto, ...(m?.rate != null ? { _mid: m.rate } : {}) };
    });
    const why = (i) => (d.report?.next_plan || []).find((x) => x.subject === i.subject && x.title === (i.title || '').trim())?.why || '';
    st.newItems = d.newItems.map((i) => ({ ...i, why: why(i) }));
    if (!st.camp) return;
    st.makeup = (S && !d.report.is_absent ? S.makeup : rep?.stats.makeup || []).map((x) => ({ ...x }));
    st.first = !mid && (S ? !!S.first : st.camp.firstDefault && !st.isNew && !st.absent);
    st.goal = S?.goal || '';
  }

  // 다음 계획 기본: 다니는 학원 과목마다 칸 하나 (과목 · 세부 과목 · 학원 숙제 켜짐)
  function seedAcademy() {
    const t = today(), seen = new Set();
    const live = liveAcademy(st.sched, t);   // 앞으로 2주 안에 실제로 가는 학원만 (방학 전용 학원은 학기 중엔 빼기)
    const acs = (st.sched || []).filter((r) => r.category === '학원' && r.subject && live(r));
    const add = [];
    for (const r of acs) {
      const k = `${r.subject}|${r.subject_detail || ''}`; if (seen.has(k)) continue; seen.add(k);
      if (st.newItems.some((i) => matches(i, r))) continue;
      add.push({ subject: r.subject, subject_detail: r.subject_detail || null, title: '', detail: '', source: '계획', academy: true, acSeed: true });
    }
    st.newItems = [...add, ...st.newItems];
  }

  /* ---------- ① 상담 ---------- */
  const subOpts = (v) => SUBJECTS.map((s) => `<option${s === v ? ' selected' : ''}>${s}</option>`).join('');
  const subLabel = (i) => `${esc(i.subject)}${i.subject_detail ? `<small>${esc(i.subject_detail)}</small>` : ''}`;

  // 신규생: 목표 · 자신 있는 과목 · 약점 과목 · 만들고 싶은 공부 습관 (학생 정보에 저장)
  function newProfileHtml() {
    const P = st.profile;
    const chips = (key) => SUBJECTS.map((x) => `<button type="button" class="chip-t${P[key].includes(x) ? ' on' : ''}" data-pf="${key}" data-v="${x}">${x}</button>`).join('');
    return `<section class="cs-card" id="np">
      <div class="cs-card-h"><h4>신규생 정보</h4><span class="cs-meta">학생 정보에 저장, 상담 참고사항에 표시</span></div>
      <div class="np-grid">
        <div class="field"><label for="np-goal">학생 목표</label>
          <textarea class="textarea" id="np-goal" rows="3" placeholder="예: 2학기 기말 수학 1등급, 수능 국어 2등급">${esc(P.goal)}</textarea></div>
        <div>
          <div class="field"><span class="lbl">자신 있는 과목<span class="opt">1개</span></span><div class="chips">${chips('strong')}</div></div>
          <div class="field"><span class="lbl">약점 과목<span class="opt">1개</span></span><div class="chips">${chips('weak')}</div></div>
        </div>
      </div>
      <div class="field"><span class="lbl">몰입관에서 만들고 싶은 공부 습관<span class="opt">1~3개</span></span>
        <div class="np-habits">${P.habits.map((h, k) => `<div class="np-habit"><span class="np-n">${k + 1}</span>
          <div class="input sm grow"><input data-habit="${k}" value="${esc(h)}" placeholder="예: 매일 스톱워치 3시간 이상"></div>
          ${P.habits.length > 1 ? `<button type="button" class="icon-btn sm" data-habit-del="${k}" aria-label="삭제">${X}</button>` : ''}</div>`).join('')}</div>
        ${P.habits.length < 3 ? '<button type="button" class="link-s cs-add" id="np-add">+ 습관 추가</button>' : ''}
      </div>
    </section>`;
  }

  function prevMeta() {
    const p = st.d.prevPlan; if (!p) return '';
    return `<span class="cs-meta">${p.author_role === '학생' ? '<span class="pill pill-gray">학생 작성</span>' : ''}${short(p.start_date)} ~ ${p.due_date ? short(planEnd(p)) : ''}</span>`;
  }

  // 학원 숙제: 학원 간 날마다 ✓/✗ + n/m회
  function acHist(i, h) {
    const a = academyStat(i, st.d.prevPlan, st.sched || [], h, st.d.prevPlan.due_date || today());
    if (!a.dates.length) return '<div class="cs-hist none">학원 숙제, 기간 안에 학원 일정 없음</div>';
    return `<div class="ac-hist"><span class="ac-tag">학원 숙제 ${a.done}/${a.total}회</span>${a.dates.map((d) => {
      const v = a.checks.get(d);
      return `<span class="ac-d ${v ? AC_CLS[v] : ''}">${dayLabel(d)}${v ? ' ' + AC_MARK[v] : ''}</span>`;
    }).join('')}</div>`;
  }

  function prevHtml() {
    const { prevPlan } = st.d, mid = isMid();
    if (mid && !prevPlan) return '<div class="cs-empty">진행 중인 계획이 없습니다.</div>';
    // 지난 계획이 없으면(이전 시스템에서 옮겨 오는 학생 등) 직접 입력 → 저장 시 마감된 계획으로 기록
    if (!prevPlan && !st.prevItems.length) return `<div class="cs-empty">지난 계획이 없습니다.
      <button type="button" class="btn btn-gray btn-sm cs-manual" id="prev-add">지난 계획 직접 입력</button></div>`;
    return `
      <div class="cs-list" id="prev-list" data-fx="cs-prev">${st.prevItems.map((i, k) => {
        const h = i.id ? st.d.progress.get(i.id) || [] : [];
        return `<div class="cs-item" data-k="${k}">
          <div class="cs-item-top">
            ${i.id && !i._editing ? `<span class="cs-sub">${subLabel(i)}</span><span class="cs-title">${esc(i.title)}</span>`
              : `<div class="input sm cs-subsel"><select data-f="subject">${subOpts(i.subject)}</select></div>
                 ${i.id ? `<div class="input sm cs-detail"><input data-f="subject_detail" value="${esc(i.subject_detail || '')}" placeholder="세부 과목"></div>` : ''}
                 <div class="input sm grow"><input data-f="title" value="${esc(i.title)}" placeholder="${prevPlan ? '추가 항목' : '지난 계획 분량'}"></div>`}
            ${i._mid != null ? `<span class="cs-midr">중간 ${i._mid}%</span>` : ''}
            <div class="input sm rate"><input data-f="final_rate" inputmode="numeric" maxlength="3" value="${i.final_rate ?? ''}" placeholder="-"><em>%</em></div>
            ${mid ? okChip(i, k) : ''}
            ${i.id && !i._editing ? `<button type="button" class="icon-btn sm" data-edit-prev="${k}" aria-label="지난 계획 수정" title="지난 계획 수정">${PEN_S}</button>` : ''}
            ${!i.id || i._editing ? `<button type="button" class="icon-btn sm" data-del-prev="${k}" aria-label="삭제">${X}</button>` : ''}
          </div>
          ${i.academy && st.d.prevPlan ? acHist(i, h) : h.length ? segBar(h) : (i.id && !lecOf(st.lec, i)?._s.last.length ? '<div class="cs-hist none">진행률 입력 없음</div>' : '')}
          ${lecOf(st.lec, i) ? lecPrev(st.lec, lecOf(st.lec, i)) : ''}
          ${i.academy ? `<div class="ac-fb">
            <div class="input sm"><em>진도</em><input data-f="academy_progress" value="${esc(i.academy_progress || '')}" placeholder="예: 수특 6강까지"></div>
            <div class="input sm"><em>피드백</em><input data-f="final_note" value="${esc(i.final_note || '')}" placeholder="숙제 상태, 보완할 점"></div></div>`
            : `<div class="input sm"><input data-f="final_note" value="${esc(i.final_note || '')}" placeholder="세부 이행도"></div>`}
        </div>`;
      }).join('') || '<div class="cs-empty">항목이 없습니다.</div>'}</div>
      <button type="button" class="link-s cs-add" id="prev-add">+ 항목 추가</button>
      ${mid ? '' : mkResultHtml()}
      ${st.extra?.length ? `<div class="pl-ex cs-ex"><span class="pl-ex-h">학생이 적은 계획 말고 한 공부</span>${st.extra.map((x) => `<p><b>${esc(x.subject)}</b><span>${esc(x.note)}</span><small>${short(x.on_date).replace(/\(.\)/, '')}</small></p>`).join('')}</div>` : ''}`;
  }

  // 점검 코칭: 양호 / 보완 필요 (이행도로 자동, 눌러서 바꿈)
  const okChip = (i, k) => { const v = midOk(i); return `<button type="button" class="chip-t cs-ok${v === false ? ' bad' : ''}" data-ok="${k}"${v == null ? ' hidden' : ''}>${v === false ? '보완 필요' : '양호'}</button>`; };
  // 점검 코칭: 토요일까지 할 보완 학습
  function mkPlanHtml() {
    const subs = [...new Set(st.prevItems.map((i) => i.subject))];
    return `<div class="cs-quick">${subs.map((s) => `<button type="button" class="chip-t" data-mk-add="${esc(s)}">+ ${esc(s)}</button>`).join('')}</div>
      <div class="cs-list" id="mk-list">${st.makeup.map((m, k) => `<div class="cs-item cs-mk" data-m="${k}"><span class="cs-sub">${esc(m.subject)}</span>
        <div class="input sm grow"><input data-mk value="${esc(m.text)}" placeholder="보완할 분량, 방법" aria-label="${esc(m.subject)} 보완 학습"></div>
        <button type="button" class="icon-btn sm" data-mk-del="${k}" aria-label="삭제">${X}</button></div>`).join('') || '<div class="cs-empty">보완할 과목을 눌러 추가하세요.</div>'}</div>`;
  }
  // 플랜 코칭: 지난 점검 때 정한 보완 학습을 했는지. 안 한 것은 이번 주 계획으로 자동으로 넘어감
  function mkResultHtml() {
    if (!st.camp || !st.makeup.length || st.absent) return '';
    return `<div class="cs-mkr"><h5>보완 학습 결과</h5>${st.makeup.map((m, k) => `<div class="cs-mk" data-m="${k}"><span class="cs-sub">${esc(m.subject)}</span><span class="cs-title">${esc(m.text)}</span>
      <div class="cs-seg" role="group" aria-label="${esc(m.subject)} 보완 학습 결과"><button type="button" class="chip-t${m.done === true ? ' on' : ''}" data-mk-r="${k}:1">완료</button><button type="button" class="chip-t${m.done === false ? ' on bad' : ''}" data-mk-r="${k}:0">이번 주로 이어서</button></div></div>`).join('')}</div>`;
  }
  const whyHtml = (i) => (st.first ? `<div class="input sm cs-why"><input data-f="why" value="${esc(i.why || '')}" placeholder="이 분량으로 정한 까닭 (보고서에 들어감)"></div>` : '');

  function nextHtml() {
    if (st.absent && !st.d.newPlan) return `<div class="cs-empty">결석 처리 시 지난 계획이 다음 상담까지 이어집니다.</div>`;
    const mine = st.d.subjects.map((s) => ({ subject: s.subject, subject_detail: s.subject_detail }));
    return `
      <div class="cs-quick">${mine.map((s, k) => `<button type="button" class="chip-t" data-quick="${k}">+ ${esc(s.subject)}${s.subject_detail ? ' ' + esc(s.subject_detail) : ''}</button>`).join('')}
        <button type="button" class="chip-t" data-quick="-1">+ 과목</button>
        ${lecChips(st.lec, st.newItems.map((i) => lecOf(st.lec, i)).filter(Boolean))}</div>
      <div id="carry"></div>
      <div class="cs-list" id="next-list">${st.newItems.map((i, k) => (fold(i), lecOf(st.lec, i) ? lecItem(st.lec, lecOf(st.lec, i), k).replace(/<\/div>\s*$/, () => `${whyHtml(i)}</div>`) : `
        <div class="cs-item" data-k="${k}">
          <div class="cs-item-top">
            <div class="input sm cs-subsel"><select data-f="subject">${subOpts(i.subject)}</select></div>
            <div class="input sm cs-detail"><input data-f="subject_detail" value="${esc(i.subject_detail || '')}" placeholder="세부 과목"></div>
            ${i.source === '이월' ? '<span class="pill pill-orange">이월</span>' : ''}
            <button type="button" class="chip-t ac-chip${i.academy ? ' on' : ''}" data-ac="${k}" title="학원 가는 날마다 숙제 해갔는지 체크"${st.acHas?.(i) ? '' : ' hidden'}>학원 숙제</button>
            <button type="button" class="icon-btn sm" data-del-next="${k}" aria-label="삭제">${X}</button>
          </div>
          <div class="input sm"><input data-f="title" value="${esc(i.title)}" placeholder="${i.academy ? '숙제 범위, 메모 (선택)' : '분량, 메모 (예: 쎈 B단계 p.40–72, 오답 정리)'}"></div>
          ${whyHtml(i)}
        </div>`)).join('') || '<div class="cs-empty">위에서 과목을 눌러 추가하세요.</div>'}</div>`;
  }

  // 분량 + 세부 사항 → 한 칸으로 (예전에 따로 적은 세부 사항은 뒤에 붙임)
  function fold(i) { if ((i.detail || '').trim()) { i.title = [i.title, i.detail].map((x) => (x || '').trim()).filter(Boolean).join(', '); } i.detail = ''; }

  function drawConsult() {
    const body = $('#p-c', panel), mid = isMid(), camp = st.camp, one = st.isNew || st.first;
    body.innerHTML = `
      <div class="cp-body">
        <section class="cs-info">
          <div class="cs-info-g"><label for="cs-held">상담일</label>
            <div class="input sm cs-date"><input type="date" id="cs-held" value="${st.heldOn}"${st.absent ? ' disabled' : ''}></div></div>
          <span class="cs-div"></span>
          <div class="cs-info-g"><span class="lbl">구분</span>
            <div class="chips" id="cs-flags">
              ${camp && !mid ? `<button type="button" class="chip-t${st.first ? ' on' : ''}" data-fx="fl:first" data-fx-s="${st.first ? 1 : 0}" data-fx-in="0" data-flag="first">${camp.camp.replace('스쿨', '')} 첫 등원</button>` : ''}
              ${mid ? '' : `<button type="button" class="chip-t${st.isNew ? ' on' : ''}" data-fx="fl:isNew" data-fx-s="${st.isNew ? 1 : 0}" data-fx-in="0" data-flag="isNew">신규생</button>`}
              <button type="button" class="chip-t${st.absent ? ' on' : ''}" data-fx="fl:absent" data-fx-s="${st.absent ? 1 : 0}" data-fx-in="0" data-flag="absent">결석</button>
              <button type="button" class="chip-t${st.isLeaving ? ' on' : ''}" data-fx="fl:leave" data-fx-s="${st.isLeaving ? 1 : 0}" data-fx-in="0" data-flag="isLeaving">퇴원</button>
              ${one || mid ? '' : `<button type="button" class="chip-t${st.skipPrev ? ' on' : ''}" data-fx="fl:skip" data-fx-s="${st.skipPrev ? 1 : 0}" data-fx-in="0" data-flag="skipPrev" title="지난 계획은 점검하지 않고 다음 계획만 세웁니다 (지난주 결석, 시험 직후)">이행도 생략</button>`}
            </div></div>
          ${camp?.auto && !st.coachingId ? '<span class="cs-auto">이번 주 플랜 코칭 기록이 없어 계획부터 세웁니다</span>' : ''}
          <span class="cs-kind" id="cs-kind"></span>
        </section>
        ${st.first ? `<section class="cs-card"><div class="cs-card-h"><h4>${camp.camp} 목표</h4></div>
          <textarea class="textarea" id="cs-goal" rows="2" aria-label="${camp.camp} 목표" placeholder="예: 중3 1학기 수학을 쎈 C단계까지 끝내고, 매일 6시간 앉아 있는 습관 만들기">${esc(st.goal)}</textarea></section>` : ''}
        ${st.isNew ? newProfileHtml() : ''}
        <div class="cs-cols${one ? ' one' : ''}">
          ${one ? '' : `<section class="cs-card">
            <div class="cs-card-h"><h4>${mid ? '중간 이행도' : camp ? '지난주 최종 이행도' : '지난 계획 이행도'}</h4>${prevMeta()}</div>
            ${st.skipPrev ? '<div class="cs-empty" data-fx="cs-skip">이번 상담은 지난 계획 이행도를 점검하지 않습니다.</div>' : prevHtml()}
          </section>`}
          ${mid ? `<section class="cs-card"><div class="cs-card-h"><h4>보완 학습 계획</h4><span class="cs-meta">${short(camp.until)}까지</span></div>${st.absent ? '<div class="cs-empty">결석이면 보완 학습 계획을 넣지 않습니다.</div>' : mkPlanHtml()}</section>` : `<section class="cs-card">
            <div class="cs-card-h"><h4>${camp ? '이번 주 계획' : '다음 계획'}</h4>${camp ? `<span class="cs-meta">${short(camp.until)}까지</span>` : ''}${st.d.newPlan?.author_role === '학생' ? '<span class="pill pill-gray">학생 작성</span>' : ''}
              ${!(st.absent && !st.d.newPlan) && (st.d.prevPlan || st.carry) ? '<button type="button" class="link-s cs-carry" id="carry-btn">지난 계획에서 가져오기</button>' : ''}</div>
            ${nextHtml()}
          </section>`}
        </div>
        <section class="cs-card">
          <div class="cs-card-h"><h4>${mid ? '선생님 의견' : camp ? '선생님 한마디' : '총평'}</h4></div>
          <textarea class="textarea" id="cs-sum" rows="4" aria-label="${mid ? '선생님 의견' : camp ? '선생님 한마디' : '총평'}" placeholder="상담 내용, 학생 상태, 지도 방향">${esc(st.summary)}</textarea>
        </section>
      </div>
      <div class="cp-foot"><div class="cs-steps-slot">${stepsHtml()}</div><span class="save-st" id="cs-draft"></span><p class="err" id="cs-err" role="alert"></p><div class="spacer"></div>
        <a href="#/coaching" class="btn btn-gray btn-sm">목록</a>
        <button type="button" class="btn btn-primary btn-sm" id="cs-save">${st.coachingId ? '저장, 다음' : '상담 저장, 다음'}</button></div>`;
    paintKind();
    wireConsult(body);
  }

  /* ---------- 인강 (두 단 안에 들어감) ---------- */
  const redrawKeep = () => { const y = window.scrollY; drawConsult(); window.scrollTo(0, y); try { queueDraft(); } catch { /* 초안 저장은 없어도 됨 */ } };
  const lecIdx = (l, old) => st.newItems.findIndex((i) => i._lec === l.id || (i.title || '').startsWith(lecItemPrefix(old || l)));
  // 이번 계획에 넣은 강의 → 그 인강의 계획 줄 글자를 맞춤 (강의를 다 빼면 줄은 남고 저장 때 빠짐)
  function lecPlan(l, old) {
    const k = lecIdx(l, old), plan = l._s.plan, gone = l.status !== '수강' || !st.lec.list.includes(l);
    if (gone) { if (k >= 0) { const [it] = st.newItems.splice(k, 1); if (it.id) st.removedIds.push(it.id); } return redrawKeep(); }
    const v = { subject: l.subject || '기타', subject_detail: l.subject_detail || '', title: plan.length ? lecItemTitle(l, plan) : '', _lec: l.id };
    if (k >= 0) { const it = st.newItems[k]; if (!plan.length && it.id) { st.removedIds.push(it.id); delete it.id; } Object.assign(it, v); }
    else if (plan.length) st.newItems.push({ detail: '', source: '계획', academy: false, acManual: true, ...v });
    redrawKeep();
  }
  const lecHandlers = {
    add: (l) => { if (lecIdx(l) < 0) st.newItems.push({ detail: '', source: '계획', academy: false, acManual: true, subject: l.subject || '기타', subject_detail: l.subject_detail || '', title: '', _lec: l.id }); redrawKeep(); },
    plan: lecPlan,
    // 지난 계획에서 들은 강의를 표시하면 그 항목의 이행률을 맞춤
    prev: (l) => { const it = st.prevItems.find((i) => (i.title || '').startsWith(lecItemPrefix(l))); if (it) it.final_rate = lecPrevRate(l); redrawKeep(); },
    redraw: redrawKeep,
  };

  function paintKind() {
    const el = $('#cs-kind', panel); if (!el) return;
    const k = st.absent ? '결석' : (st.heldOn > scheduled ? '보강' : '정규');
    el.innerHTML = `<span class="pill ${k === '결석' ? 'pill-red' : k === '보강' ? 'pill-orange' : 'pill-blue'}">${k}</span>`;
  }

  function wireConsult(body) {
    const keepScroll = (fn) => { const y = window.scrollY; fn(); window.scrollTo(0, y); };

    $('#cs-held', body).addEventListener('change', (e) => { st.heldOn = e.target.value || today(); paintKind(); });
    $('#cs-flags', body).addEventListener('click', (e) => {
      const b = e.target.closest('[data-flag]'); if (!b) return;
      const on = !st[b.dataset.flag];   // 구분은 하나만: 하나를 켜면 나머지는 꺼짐
      ['first', 'isNew', 'absent', 'isLeaving', 'skipPrev'].forEach((k) => { st[k] = false; });
      st[b.dataset.flag] = on;
      keepScroll(drawConsult);
    });

    // 학원 숙제: 그 과목(과학·사회는 세부 과목까지) 학원이 있을 때만 칩 표시, 있으면 기본으로 켜짐 · 끄고 켜기 가능
    // 같은 과목 학원 숙제 칸이 이미 있으면 새로 넣는 건 자습으로
    const acTaken = (it) => st.newItems.some((x) => x !== it && x.academy && x.subject === it.subject);
    const acSync = (it, row) => {
      const has = !!st.acHas?.(it);
      if (!has) { it.academy = false; it.acManual = false; } else if (!it.acManual) it.academy = !acTaken(it);
      const chip = row?.querySelector('[data-ac]');
      if (chip) { chip.hidden = !has; chip.classList.toggle('on', it.academy); }
    };
    // 입력 → 상태 (다시 그리지 않음)
    const bind = (listSel, arr) => {
      const list = $(listSel, body); if (!list) return;
      list.addEventListener('input', (e) => {
        const f = e.target.dataset.f; if (!f) return;
        const it = arr()[Number(e.target.closest('[data-k]').dataset.k)];
        if (f === 'final_rate') {
          const v = e.target.value.replace(/\D/g, '').slice(0, 3);
          e.target.value = v;
          it.final_rate = v === '' ? null : Math.min(100, Number(v));
          if (isMid()) { const row = e.target.closest('[data-k]'); delete it._ok; row.querySelector('[data-ok]').outerHTML = okChip(it, row.dataset.k); }
        } else it[f] = e.target.value;
        // 과목을 바꾸면 학원 과목인지 다시 판정 (직접 바꾼 적 없을 때)
        if ((f === 'subject' || f === 'subject_detail') && listSel === '#next-list') acSync(it, e.target.closest('[data-k]'));
      });
      list.addEventListener('blur', (e) => {
        if (e.target.dataset.f === 'final_rate' && e.target.value) e.target.value = String(Math.min(100, Number(e.target.value)));
      }, true);
    };
    bind('#prev-list', () => st.prevItems);
    bind('#next-list', () => st.newItems);

    const onClick = async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.ok != null) { const it = st.prevItems[Number(t.dataset.ok)]; it._ok = !midOk(it); t.outerHTML = okChip(it, t.dataset.ok); return queueDraft(); }
      if (t.dataset.mkAdd != null) {
        st.makeup.push({ subject: t.dataset.mkAdd, text: '' }); keepScroll(drawConsult);
        const row = $$('#mk-list .cs-mk', panel).pop(); popIn(row); row?.querySelector('input')?.focus({ preventScroll: true }); return;
      }
      if (t.dataset.mkDel != null) { const k = Number(t.dataset.mkDel); fadeOut(t.closest('.cs-mk')).then(() => { st.makeup.splice(k, 1); keepScroll(drawConsult); queueDraft(); }); return; }
      if (t.dataset.mkR != null) {
        // 이어서 → 이번 주 계획에 한 줄 넣기, 완료 → 그렇게 넣은 줄 빼기
        const [k, v] = t.dataset.mkR.split(':').map(Number), m = st.makeup[k], at = st.newItems.findIndex((i) => i.source === '이월' && i.subject === m.subject && i.title === m.text);
        m.done = !!v;
        if (!v && at < 0) st.newItems.push({ subject: m.subject, subject_detail: m.detail || null, title: m.text, detail: '', source: '이월', academy: false, acManual: true });
        if (v && at >= 0) { const [it] = st.newItems.splice(at, 1); if (it.id) st.removedIds.push(it.id); }
        return keepScroll(drawConsult);
      }
      if (t.dataset.pf) {
        const key = t.dataset.pf, v = t.dataset.v;
        st.profile[key] = st.profile[key][0] === v ? [] : [v];   // 과목 1개만
        $$(`[data-pf=${key}]`, panel).forEach((x) => x.classList.toggle('on', st.profile[key][0] === x.dataset.v));
        return;
      }
      if (t.id === 'np-add') { st.profile.habits.push(''); return keepScroll(drawConsult); }
      if (t.dataset.habitDel != null) { st.profile.habits.splice(Number(t.dataset.habitDel), 1); return keepScroll(drawConsult); }
      if (t.id === 'prev-add') {
        st.prevItems.push({ subject: '수학', subject_detail: null, title: '', final_rate: null, final_note: '', source: '추가' });
        keepScroll(drawConsult);
        popIn($$('#prev-list .cs-item', panel).pop());
        return;
      }
      if (t.dataset.editPrev != null) {
        const it = st.prevItems[Number(t.dataset.editPrev)]; it._editing = true; it._edited = true;
        keepScroll(drawConsult); queueDraft();
        $(`#prev-list [data-k="${t.dataset.editPrev}"] [data-f=title]`, panel)?.focus({ preventScroll: true });
        return;
      }
      if (t.dataset.delPrev != null) {
        const k = Number(t.dataset.delPrev);
        fadeOut(t.closest('.cs-item')).then(() => {
          const [it] = st.prevItems.splice(k, 1);
          if (it?.id) st.removedPrevIds = [...(st.removedPrevIds || []), it.id];
          keepScroll(drawConsult); queueDraft();
        });
        return;
      }
      if (t.dataset.quick != null) {
        const s = Number(t.dataset.quick) >= 0 ? st.d.subjects[Number(t.dataset.quick)] : { subject: '국어', subject_detail: null };
        const it = { subject: s.subject, subject_detail: s.subject_detail, title: '', detail: '', source: '계획', academy: false };
        it.academy = !!st.acHas?.(s) && !acTaken(it);
        st.newItems.push(it);
        keepScroll(drawConsult);
        const last = $$('#next-list .cs-item', panel).pop();
        popIn(last);
        last?.querySelector('[data-f=title]')?.focus({ preventScroll: true });
        return;
      }
      if (t.dataset.ac != null) { const it = st.newItems[Number(t.dataset.ac)]; it.academy = !it.academy; it.acManual = true; t.classList.toggle('on', it.academy); return; }
      if (t.dataset.delNext != null) {
        const k = Number(t.dataset.delNext);
        fadeOut(t.closest('.cs-item')).then(() => {
          const [it] = st.newItems.splice(k, 1);
          if (it?.id) st.removedIds.push(it.id);
          // 인강 항목을 지우면 그 인강의 이번 계획도 비움
          const lc = it && (st.lec.list || []).find((l) => l.id === it._lec || (it.title || '').startsWith(lecItemPrefix(l)));
          if (lc?._s?.plan.length) { lc._s.plan = []; saveLessons(lc.id, { ...lc._s, plan_on: scheduled }).catch(() => {}); }
          keepScroll(drawConsult); queueDraft();
        });
        return;
      }
      if (t.id === 'carry-btn') return toggleCarry();
      if (t.id === 'cs-save') return save(t);
    };
    // 패널은 다시 그릴 때마다 내용이 바뀌므로, 매번 새로 생기는 요소에만 연결
    $('.cp-body', body).addEventListener('click', onClick);
    $('.cp-foot', body).addEventListener('click', onClick);
    $('#cs-sum', body).addEventListener('input', (e) => { st.summary = e.target.value; });
    $('#cs-goal', body)?.addEventListener('input', (e) => { st.goal = e.target.value; });
    $('#mk-list', body)?.addEventListener('input', (e) => { if (e.target.dataset.mk != null) st.makeup[Number(e.target.closest('[data-m]').dataset.m)].text = e.target.value; });
    $('#np', body)?.addEventListener('input', (e) => {
      if (e.target.id === 'np-goal') st.profile.goal = e.target.value;
      if (e.target.dataset.habit != null) st.profile.habits[Number(e.target.dataset.habit)] = e.target.value;
    });
  }



  async function toggleCarry() {
    const box = $('#carry', panel);
    if (box.innerHTML) { box.innerHTML = ''; return; }
    if (!st.carry) {
      box.innerHTML = '<div class="cs-empty">불러오는 중</div>';
      try { st.carry = await loadCarryCandidates(stu.id, st.d.newPlan ? [st.d.newPlan.id] : []); }
      catch (e) { box.innerHTML = `<div class="cs-empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    }
    const rateOf = (i) => st.prevItems.find((p) => p.id === i.id)?.final_rate ?? i.final_rate;
    box.innerHTML = `<div class="carry-box">${st.carry.map((p) => `
      <p class="cs-range">${short(p.start_date)} ~ ${p.due_date ? short(p.due_date) : ''}</p>
      ${p.items.map((i) => `<label class="carry-row"><input type="checkbox" value="${esc(i.id)}">
        <span class="cs-sub">${subLabel(i)}</span><span class="cs-title">${esc(i.title)}</span>
        ${rateOf(i) != null ? `<span class="rate-tag${rateOf(i) <= 49 ? ' low' : ''}">${rateOf(i)}%</span>` : ''}</label>`).join('')}`).join('')
      || '<div class="cs-empty">가져올 계획이 없습니다.</div>'}
      <div class="carry-foot"><button type="button" class="btn btn-primary btn-sm" id="carry-go">선택 항목 가져오기</button></div></div>`;
    $('#carry-go', box)?.addEventListener('click', () => {
      const ids = $$('input:checked', box).map((c) => c.value);
      const all = st.carry.flatMap((p) => p.items);
      for (const id of ids) {
        const i = all.find((x) => x.id === id);
        const row = { subject: i.subject, subject_detail: i.subject_detail, title: i.title, detail: i.detail || '', source: '이월', carried_from: i.id, academy: !!st.acHas?.(i) && (i.academy ?? true) };
        const k = st.newItems.findIndex((x) => x.acSeed && !x.title.trim() && x.subject === i.subject && (x.subject_detail || '') === (i.subject_detail || ''));
        if (k >= 0) st.newItems[k] = row; else st.newItems.push(row);
      }
      const y = window.scrollY; drawConsult(); window.scrollTo(0, y);
      if (ids.length) toast(`${ids.length}개 항목을 가져왔습니다`);
    });
  }

  async function save(btn) {
    const err = $('#cs-err', panel); err.textContent = '';
    if (isMid()) return saveMidCheck(btn);
    const bad = (m) => { toast(m, 'bad'); err.textContent = m; };
    const mkOn = st.camp && !st.first && !st.isNew && !st.absent && !st.skipPrev ? st.makeup : [];
    if (mkOn.some((m) => m.done == null)) return bad('보완 학습 결과를 골라 주세요.');
    // 이행도 생략: 지난 계획 항목은 그대로 두고 이행률만 비움
    const prevItems = st.prevItems.filter((i) => i.id || i.title.trim()).map((i) => (st.skipPrev ? { ...i, final_rate: null } : i));
    const newItems = st.newItems.map((i) => (i.academy && !i.title.trim() ? { ...i, title: '학원 숙제' } : i)).filter((i) => i.title.trim()).map((i) => ({ ...i, academy: !!i.academy && !!st.acHas?.(i) }));
    if (st.newItems.some((i) => !i.title.trim() && (i.detail || '').trim())) { toast('분량이 비어 있는 계획이 있습니다', 'bad'); return (err.textContent = '분량이 비어 있는 계획이 있습니다.'); }
    if (!st.absent && !newItems.length && !st.isLeaving) { toast('다음 계획을 하나 이상 입력하세요', 'bad'); return (err.textContent = '다음 계획을 하나 이상 입력하세요.'); }

    btn.disabled = true; btn.textContent = '저장 중';
    const old = st.report?.stats || {}, pp = st.d.prevPlan, keep = Object.fromEntries(['avg', 'prev_avg', 'study_seconds', 'days_needed', 'days_studied', 'badged'].filter((k) => old.kind && !old.first && k in old).map((k) => [k, old[k]]));
    const camp = st.camp && { due: st.camp.due, keep, stats: { kind: '플랜', camp: st.camp.camp, first: st.first, goal: st.first ? st.goal.trim() : '', makeup: mkOn, until: st.camp.until, next: st.camp.next,
      ...(st.skipPrev ? { plan_only: true } : {}), ...(pp && !st.first ? { from: pp.start_date, to: satOf(pp.start_date) } : {}) } };
    try {
      // 학원 숙제 횟수 (보고에 고정)
      if (st.d.prevPlan) for (const i of prevItems) if (i.academy) i.acStat = academyStat(i, st.d.prevPlan, st.sched || [], st.d.progress.get(i.id), st.d.prevPlan.due_date || today());
      const P = st.isNew ? st.profile : null;
      const prof = P ? { goal: P.goal.trim() || null, strong_subjects: P.strong, weak_subjects: P.weak, habits: P.habits.map((h) => h.trim()).filter(Boolean) } : null;
      // 1순위: DB 함수 한 번으로 저장 (중간에 끊겨도 반쪽 저장 없음)
      let coachingId = await saveConsultTx({ profile: prof,
        student: stu, scheduled, heldOn: st.heldOn, absent: st.absent, isNew: st.isNew, isLeaving: st.isLeaving,
        summary: st.summary.trim(), checkItems: st.checkItems, planOnly: !st.isNew && st.skipPrev, wasPlanOnly: !!st.report?.stats?.plan_only,
        prevPlan: st.isNew ? null : st.d.prevPlan, prevItems: st.isNew ? [] : prevItems, newPlan: st.d.newPlan,
        newItems, removedIds: st.removedIds, removedPrevIds: st.isNew ? [] : st.removedPrevIds,
      }, st.me);
      if (coachingId && prof) Object.assign(stu, prof);
      if (!coachingId) {
      // (SQL 20 전) 예전 방식: 상담 중 추가한 지난 계획 항목
      // 지난 계획 직접 입력분 → 마감된 계획 1장으로 기록 (기간: 상담일 7일 전 ~ 상담일)
      if (!st.d.prevPlan && !st.isNew && prevItems.some((i) => !i.id)) {
        const { data: pl, error: pe } = await sb.from('plans').insert({
          student_id: stu.id, start_date: addDays(scheduled, -7), due_date: scheduled,
          author_role: '선생님', status: '마감', closed_at: new Date().toISOString(), created_by: st.me,
        }).select('*').single();
        if (pe) throw pe;
        st.d.prevPlan = pl;
      }
      for (const it of prevItems) {
        if (it.id || !st.d.prevPlan || st.isNew) continue;
        const { data, error } = await sb.from('plan_items').insert({
          plan_id: st.d.prevPlan.id, student_id: stu.id, subject: it.subject, title: it.title.trim(),
          source: st.d.prevPlan.status === '마감' && !st.d.prevItems.length ? '계획' : '추가', created_by: st.me,
          final_rate: it.final_rate ?? null, final_note: it.final_note || null,
        }).select('*').single();
        if (error) throw error;
        it.id = data.id;
      }
      let profile = null;
      if (st.isNew) {
        const P = st.profile;
        profile = { goal: P.goal.trim() || null, strong_subjects: P.strong, weak_subjects: P.weak, habits: P.habits.map((h) => h.trim()).filter(Boolean) };
        const { error } = await sb.from('students').update(profile).eq('id', stu.id);
        if (error) throw error;
        Object.assign(stu, profile);
      }
      coachingId = await saveConsult({ profile, camp,
        student: stu, scheduled, heldOn: st.heldOn, absent: st.absent, isNew: st.isNew, isLeaving: st.isLeaving,
        summary: st.summary.trim(), checkItems: st.checkItems, planOnly: !st.isNew && st.skipPrev, wasPlanOnly: !!st.report?.stats?.plan_only,
        prevPlan: st.isNew ? null : st.d.prevPlan, prevItems: st.isNew ? [] : prevItems.filter((i) => i.id), newPlan: st.d.newPlan,
        newItems, removedIds: st.removedIds, removedPrevIds: st.isNew ? [] : st.removedPrevIds, subjects: st.d.subjects,
      }, st.me);
      }
      await afterSave(coachingId);
    } catch (e) { saveFail(btn, e); }
  }
  const saveFail = (btn, e) => {
    $('#cs-err', panel).textContent = '저장 실패: ' + e.message; toast('저장 실패: ' + e.message, 'bad'); console.error(e);
    btn.disabled = false; btn.textContent = st.coachingId ? '저장, 다음' : '상담 저장, 다음';
  };
  async function afterSave(coachingId) {
      st.d = await loadConsult(stu.id, scheduled, openFrom());
      st.coachingId = coachingId; st.report = st.d.report; st.removedIds = []; st.removedPrevIds = []; st.rDrawn = false;
      // 저장된 그대로 다시 불러옴 (새로 넣은 지난 계획 항목도 id를 받아 다시 저장해도 중복 안 됨)
      hydrate(false);
      clearDraft();
      onSaved?.();
      drawConsult();
      await celebrate('', '', 950);   // 체크만 → 사라지면 다음 단계
      showTab('r');
  }
  // 점검 코칭: 계획은 마감하지 않고 중간 이행도 · 보완 학습 계획만
  async function saveMidCheck(btn) {
    const items = st.prevItems.filter((i) => i.id || i.title.trim()), plan = st.d.prevPlan;
    if (!plan || !items.length) { toast('점검할 계획이 없습니다', 'bad'); return ($('#cs-err', panel).textContent = '점검할 계획이 없습니다.'); }
    btn.disabled = true; btn.textContent = '저장 중';
    try {
      for (const i of items) if (i.academy) i.acStat = academyStat(i, plan, st.sched || [], st.d.progress.get(i.id), today());
      const id = await saveMid({ student: stu, scheduled, heldOn: st.heldOn, absent: st.absent, isLeaving: st.isLeaving, summary: st.summary.trim(), plan, items, removedIds: st.removedPrevIds, report: st.report, camp: st.camp,
        makeup: st.absent ? [] : st.makeup.filter((m) => m.text.trim()).map((m) => ({ subject: m.subject, text: m.text.trim() })) }, st.me);
      await afterSave(id);
    } catch (e) { saveFail(btn, e); }
  }

  /* ---------- ③ 전송 (선택) ---------- */
  function drawSend() {
    const pane = $('#p-s', panel), r = st.report;
    pane.innerHTML = `
      <div class="cp-body">
        <div class="rp-cols">
          <div class="sd-wrap"><h3 class="sd-title">학부모에게 전송</h3>
            <p class="sd-sub">지금 보내도 되고, 나중에 <a href="#/parents?sid=${esc(stu.id)}" class="link-s">학부모 안내</a> 탭에서 보내도 됩니다.</p>
            <div id="sd-box"></div></div>
          <div class="rp-preview"><div class="rp-pv-h"><p class="lbl">학부모 화면</p><button type="button" class="link-s" id="sd-big">크게 보기</button></div><div id="sd-card"></div></div>
        </div>
      </div>
      <div class="cp-foot"><div class="cs-steps-slot">${stepsHtml()}</div><div class="spacer"></div>
        <a href="#/coaching" class="btn btn-gray btn-sm">코칭으로</a></div>`;
    mountReport($('#sd-card', pane), r, stu);
    $('#sd-big', pane).addEventListener('click', () => openReportViewer(r, stu));
    mountSend($('#sd-box', pane), { report: r, student: stu, onChange: () => { onSaved?.(); paintSteps(); } });
  }

  /* ---------- ② 보고 ---------- */
  function drawReport() {
    const r = st.report;
    const isNew = !!r.stats?.is_new, kind = isNew ? '' : r.stats?.kind || '', first = !!kind && !!r.stats.first, chk = kind === '점검';
    const keys = first ? [] : chk ? ['주말등원'] : kind ? BADGE_ORDER.filter((k) => k !== '주말등원') : BADGE_ORDER;
    const judge = !r.stats || (!!r.stats.kind && !r.stats.badged && !chk && !first), sumLabel = chk ? '선생님 의견' : kind ? '선생님 한마디' : '총평';
    const autoOf = () => (r.stats ? autoBadges(r.rates, r.stats).filter((k) => keys.includes(k)) : []);
    const subs = isNew ? [] : reportSubjects(r);   // 신규생은 총평만
    const fbOf = (s) => (r.subject_feedback || []).find((x) => x.subject === s)?.text || '';
    const extra = isNew || kind ? [] : (r.subject_feedback || []).filter((x) => !subs.includes(x.subject));
    const pane = $('#p-r', panel);
    // 배지: 처음 열 때 자동 판정(이행도·순공시간·기록 일수) → 선생님이 끄고 켤 수 있음
    let badges = r.stats ? badgesOf(r).filter((k) => keys.includes(k)) : [];
    if (chk && !r.stats.badged) { badges = (r.stats.mid || []).some((x) => x.ok === false) ? ['주말등원'] : []; r.stats.badged = true; }
    pane.innerHTML = `
      <div class="cp-body">
        <div class="rp-cols">
          <div class="rp-edit">
            <div class="rp-step"><span class="num">가</span><div class="grow"><b>프롬프트 복사</b><p class="sub-s">${isNew ? 'GPT에 붙여넣으면 신규생 총평이 정돈됩니다.' : first ? 'GPT에 붙여넣으면 과목별 설명과 선생님 한마디가 정돈됩니다.' : kind ? `GPT에 붙여넣으면 ${chk ? '과목별 피드백과 선생님 의견이' : '선생님 한마디가'} 정돈됩니다.` : 'GPT에 붙여넣으면 과목별 피드백과 총평이 정돈됩니다.'}</p></div>
              <button type="button" class="btn btn-gray btn-sm" id="rp-copy">복사</button></div>
            <div class="rp-step col"><div class="rp-step-h"><span class="num">나</span><b>GPT 결과 붙여넣기</b></div>
              <textarea class="textarea mono" id="rp-paste" rows="4" placeholder="[국어] …&#10;[총평] …"></textarea>
              <p class="hint" id="rp-parsed"></p></div>
            <div class="rp-step col"><div class="rp-step-h"><span class="num">다</span><b>확인, 수정</b></div>
              ${[...subs, ...extra.map((x) => x.subject)].map((s) => `
                <div class="field"><label>${esc(s)}<span class="opt">${first ? '분량을 정한 까닭, 2~3문장' : '2문장 이내'}</span></label>
                  <textarea class="textarea" rows="2" data-fb="${esc(s)}">${esc(fbOf(s))}</textarea></div>`).join('')}
              <div class="field"><label for="rp-sum">${sumLabel}<span class="opt">${isNew ? '과목별 공부 방향, 분량 자유' : '3문장 이내'}</span></label>
                <textarea class="textarea" id="rp-sum" rows="3">${esc(r.summary || '')}</textarea></div>
              <div class="field"${keys.length ? '' : ' hidden'}><span class="lbl">${chk ? '토요일 등원' : '배지'}<span class="opt">자동 판정, 눌러서 끄고 켜기</span></span>
                <div class="chips" id="rp-badge">${keys.map((k) => `<button type="button" class="chip-t" data-v="${k}">${k === '주말등원' ? '토요일 등원' : k}</button>`).join('')}</div>
                <p class="hint" id="rp-badge-hint"></p></div>
            </div>
          </div>
          <div class="rp-preview"><div class="rp-pv-h"><p class="lbl">학부모 화면</p><button type="button" class="link-s" id="rp-big">크게 보기</button></div><div id="rp-card"></div></div>
        </div>
      </div>
      <div class="cp-foot">
        <div class="cs-steps-slot">${stepsHtml()}</div><span class="save-st" id="rp-auto"></span><p class="err" id="rp-err" role="alert"></p><div class="spacer"></div>
        <button type="button" class="btn btn-gray btn-sm" id="rp-save">저장</button>
        <button type="button" class="btn btn-primary btn-sm" id="rp-next">저장, 다음</button>
      </div>`;

    const collect = () => {
      const fb = $$('[data-fb]', pane).map((t) => ({ subject: t.dataset.fb, text: t.value.trim() })).filter((x) => x.text);
      const main = ['최우수', '우수', '주말등원'].find((k) => badges.includes(k)) || '없음';   // 예전 칸(1개)도 채움
      return { subject_feedback: fb, summary: $('#rp-sum', pane).value.trim() || null, badges: [...badges], badge: main, stats: r.stats || null };
    };
    const preview = () => mountReport($('#rp-card', pane), { ...r, ...collect() }, stu);
    $('#rp-big', pane).addEventListener('click', () => openReportViewer({ ...r, ...collect() }, stu));
    const paintState = () => paintSteps();
    const paintBadges = () => {
      $$('#rp-badge button', pane).forEach((x) => x.classList.toggle('on', badges.includes(x.dataset.v)));
      if (chk || first) return;
      const auto = autoOf(), h = judge && !r.stats?.badged && r.stats?.days_needed == null ? null : r.stats;
      $('#rp-badge-hint', pane).textContent = h
        ? `자동: ${auto.join(', ') || '없음'}  (순공 ${Math.floor((h.study_seconds || 0) / 3600)}시간 ${Math.round(((h.study_seconds || 0) % 3600) / 60)}분, 기록 ${h.days_studied}/${h.days_needed}일${h.prev_avg != null ? `, 지난번 평균 ${h.prev_avg}%` : ''})`
        : '판정 중';
    };
    preview(); paintState(); paintBadges();
    if (judge) {
      computeReportStats(r).then((stats) => {
        r.stats = { ...(r.stats || {}), ...stats, ...(r.stats?.kind ? { badged: true } : {}) }; badges = autoOf();
        paintBadges(); preview();
      }).catch((e) => { $('#rp-badge-hint', pane).textContent = '자동 판정 실패: ' + e.message; });
    }

    $('.cp-body', pane).addEventListener('input', (e) => {
      if (e.target.id === 'rp-paste') {
        const g = parseGpt(e.target.value);
        let n = 0;
        for (const f of g.feedback) {
          const t = $$('[data-fb]', pane).find((x) => x.dataset.fb === f.subject);
          if (t) { t.value = f.text; n++; }
        }
        if (g.summary) $('#rp-sum', pane).value = g.summary;
        const miss = g.feedback.filter((f) => !subs.includes(f.subject)).map((f) => f.subject);
        $('#rp-parsed', pane).innerHTML = g.feedback.length || g.summary
          ? `과목 ${n}개${g.summary ? ', 총평' : ''} 반영${miss.length ? `, <b>${esc(miss.join(', '))}</b>은(는) 과목이 없어 제외` : ''}` : '';
      }
      dirty = true; preview(); autoSave();
    });
    $('#rp-badge', pane).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const k = b.dataset.v;
      badges = badges.includes(k) ? badges.filter((x) => x !== k) : [...badges, k];
      dirty = true; paintBadges(); preview(); autoSave();
    });
    $('#rp-copy', pane).addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const text = buildPrompt({ student: stu, scheduled, report: r, prevItems: st.d.prevItems, summary: st.summary.trim(), checkItems: st.checkItems, extra: st.extra || [] });
      if (await copy(text)) { flashDone(btn); toast('프롬프트를 복사했습니다'); } else toast('복사 실패');
    });

    let aTimer = 0, dirty = false;
    const ss = saveState($('#rp-auto', pane));
    const persist = async (extraPatch = {}) => {
      const err = $('#rp-err', pane); err.textContent = '';
      try {
        const saved = await saveReport(st.coachingId, { ...collect(), ...extraPatch });
        Object.assign(r, saved); dirty = false; paintState(); onSaved?.();
        return true;
      } catch (e) { err.textContent = '저장 실패: ' + e.message; toast('저장 실패: ' + e.message, 'bad'); console.error(e); return false; }
    };
    $('#rp-save', pane).addEventListener('click', async () => { clearTimeout(aTimer); if (await persist()) { toast('저장되었습니다'); ss.saved(); } });
    // 공개 전에는 입력을 멈추면 자동 저장 (공개 후에는 학부모 화면이 바뀌므로 직접 저장)
    function autoSave() {
      if (r.published_at) return;
      ss.saving('자동 저장 중');
      clearTimeout(aTimer);
      aTimer = setTimeout(async () => { (await persist()) ? ss.saved('자동 저장됨') : ss.failed(); }, 1400);
    }
    $('#rp-next', pane).addEventListener('click', async (e) => {
      clearTimeout(aTimer);
      const c = collect();
      if (!c.summary && !c.subject_feedback.length && !r.is_absent) { toast('피드백이나 총평을 입력하세요', 'bad'); return ($('#rp-err', pane).textContent = '피드백이나 총평을 입력하세요.'); }
      const btn = e.currentTarget;   // await 뒤에는 e.currentTarget 이 비어 있음
      btn.disabled = true;
      const ok = await persist();
      btn.disabled = false;
      if (ok) { ss.saved(); await celebrate('', '', 950); showTab('s'); }
    });
    // 다른 단계로 갈 때 작성 중인 내용 저장 (공개 전만 — 공개 후에는 직접 저장)
    st.flushReport = async () => {
      clearTimeout(aTimer);
      if (!r.published_at) await persist();
      else if (dirty) toast('공개된 보고는 [저장]을 눌러야 학부모 화면에 반영돼요', 'bad');
    };
  }

}
