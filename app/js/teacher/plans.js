// 이행도 관리: 재원생 전체의 이번 계획(상담일 ~ 다음 상담일)과 진행률을 한 화면에
//  코칭 요일별로 묶음 · 카드 = 학생 1명 · 항목별 진행률(학원 숙제는 n/m회) · 평균
//  빨간 테두리(맨 앞): 계획 없음 / 기간 지남 / 진행률 최근 2일 미입력 (전체 현황과 같은 기준)
//  같은 등급 안에서는 학년 순(중1 → 고3) → 이름 가나다순
import { planEnd } from '../data/camp.js';
import { $, $$, esc } from '../ui.js';
import { loadExtra } from '../data/extra.js';
import { today, short, DOW, hm, mondayOf, addDays, slotOver } from '../date.js';
import { loadAllPlans, loadWeekCoachings } from '../data/coaching.js';
import { academyStat, AC_CLS, matches, liveAcademy } from '../data/academy.js';
import { withTerm } from '../data/schedules.js';
import { segBar } from '../views/progress-bar.js';
import { lastDays } from '../data/overview.js';

const md = (d) => short(d).replace(/\(.\)/, '');
const level = (g) => (String(g || '').startsWith('중') ? '중등' : '고등');
const gradeRank = (g) => { const m = String(g || '').match(/^(초|중|고)\s*(\d)/); return m ? { 초: 0, 중: 10, 고: 20 }[m[1]] + Number(m[2]) : 99; };

export async function renderPlans(body) {
  const st = { f: '전체', lv: '전체', q: '', data: null, open: new Set() };
  body.innerHTML = `
    <div class="t-head"><h2>이행도 관리 <span class="count" id="pl-cnt"></span></h2></div>
    <div class="t-tools">
      <div class="seg" id="pl-f"></div>
      <div class="seg" id="pl-l">${['전체', '중등', '고등'].map((l) => `<button type="button" data-v="${l}">${l}</button>`).join('')}</div>
      <div class="search"><input id="pl-q" type="search" placeholder="이름 검색" aria-label="검색"></div>
    </div>
    <div id="pl-list" class="pl-list"><div class="card empty">불러오는 중</div></div>`;

  let week = new Map();
  try { [st.data, week] = await Promise.all([loadAllPlans(), loadWeekCoachings().catch(() => new Map())]); }
  catch (e) { $('#pl-list').innerHTML = `<div class="card empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
  const extra = await loadExtra(st.data.students.map((x) => x.id), addDays(mondayOf(today()), -14));

  const t = today(), win = lastDays(2);
  // 학생별 요약
  const rows = st.data.students.map((s) => {
    const plan = st.data.plans.get(s.id) || null;
    const items = plan ? st.data.items.get(plan.id) || [] : [];
    // 그 학생 학원 일정만 (학기 / 방학 반영)
    const mySched = withTerm(st.data.sched.filter((r) => r.student_id === s.id), s.school, st.data.vac);
    const its = items.map((i) => {
      const h = st.data.progress.get(i.id) || [];
      if (i.academy) {
        const a = academyStat(i, plan, mySched, h);
        return { ...i, h, a, pct: a.rate };
      }
      return { ...i, h, pct: h.length ? h[h.length - 1].pct : 0 };
    });
    // 다니는 학원은 계획에 안 넣었어도 학원 숙제 칸을 자동으로 (보기용 · 체크는 상담에서 계획에 넣은 뒤)
    const per = plan || { start_date: mondayOf(t), due_date: addDays(mondayOf(t), 7) };
    const seen = new Set();
    const live = liveAcademy(mySched, per.start_date, 14);   // 이 기간(학기 / 방학)에 실제로 가는 학원만
    for (const r of mySched) {
      if (r.category !== '학원' || !r.subject || r.makeup || !live(r)) continue;
      const k = `${r.subject}|${r.subject_detail || ''}`; if (seen.has(k)) continue; seen.add(k);
      const v = { id: 'auto:' + k, subject: r.subject, subject_detail: r.subject_detail || null, title: '학원 숙제', academy: true, auto: true };
      if (its.some((i) => i.academy && matches(i, r))) continue;
      const a = academyStat(v, per, mySched, []);
      its.push({ ...v, h: [], a, pct: null });
    }
    const vals = its.filter((i) => !i.auto).map((i) => i.pct).filter((v) => v != null);
    const avg = vals.length ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : null;
    const state = !plan ? 'none' : plan.due_date && plan.due_date < t ? 'over' : 'ok';
    // 진행률 최근 2일 미입력 (계획 시작 이후 날짜만 · 학원 숙제 항목 제외)
    let miss = 0;   // (시트 버전) 매일 진행률 입력이 없어서 쓰지 않음
    if (false) {
      const days = win.filter((x) => x >= plan.start_date);
      const normal = its.filter((i) => !i.academy);
      if (days.length && normal.length && !normal.some((i) => i.h.some((p) => days.includes(p.on_date)))) miss = days.length;
    }
    // 이번 주 상담 전인데 계획에 직접 할 항목(학원 숙제 말고)이 없으면 → 확인 필요 (학원만 다니는 학생도 빨간색)
    const consulted = !!week.get(s.id)?.held_on;
    const preConsult = !consulted && !its.some((i) => !i.academy);
    // 코칭 끝나고 10분 지났는데 이번 주 상담 기록 없음 → 보강 필요
    const coach = st.data.coach.get(s.id);
    //  한 주에 두 번이면 코칭마다 그날 기록이 있는지 봄
    const mine = (st.data.coachAll || []).filter((r) => r.student_id === s.id);
    const dayOf = (r) => addDays(mondayOf(t), r.weekday - 1);
    const missed = mine.length > 1
      ? mine.some((r) => slotOver(dayOf(r), r.end_time) && !week.byDate?.has(`${s.id}|${dayOf(r)}`))
      : !consulted && !!coach && slotOver(addDays(mondayOf(t), coach.weekday - 1), coach.end_time);
    const red = state !== 'ok' || miss > 0 || preConsult || missed;
    const exFrom = plan?.start_date && plan.start_date <= t ? plan.start_date : mondayOf(t);
    const ex = extra.filter((x) => x.student_id === s.id && x.on_date >= exFrom);
    return { s, plan, its, avg, state, miss, red, preConsult, missed, coach, ex };
  });
  { const av = rows.filter((r) => r.avg != null); body.dispatchEvent(new CustomEvent('mg-n', { bubbles: true, detail: { tab: 'plans', n: rows.filter((r) => r.red).length, sub: av.length ? `이번 주 평균 ${Math.round(av.reduce((a, r) => a + r.avg, 0) / av.length)}%` : '이번 주 계획' } })); }
  const order = { none: 0, over: 1, ok: 2 };
  rows.sort((a, b) => (b.red - a.red) || gradeRank(a.s.grade) - gradeRank(b.s.grade) || a.s.name.localeCompare(b.s.name, 'ko') || order[a.state] - order[b.state]);

  const FILTERS = [['전체', () => true], ['확인 필요', (r) => r.red], ['계획 없음', (r) => r.state !== 'ok'], ['50% 미만', (r) => r.state === 'ok' && r.avg != null && r.avg < 50], ['학생 작성', (r) => r.plan?.author_role === '학생']];
  const seg = $('#pl-f');
  const paintSeg = () => {
    seg.innerHTML = FILTERS.map(([k, fn]) => `<button type="button" data-v="${k}" class="${st.f === k ? 'on' : ''}">${k} <span>${rows.filter(fn).length}</span></button>`).join('');
    $$('#pl-l button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.lv));
  };
  seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.f = b.dataset.v; draw(); } });
  $('#pl-l').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.lv = b.dataset.v; draw(); } });
  $('#pl-q').addEventListener('input', (e) => { st.q = e.target.value.trim(); draw(); });

  const tone = (v) => (v == null ? '' : v >= 80 ? 'g' : v >= 50 ? '' : 'r');
  const itemHtml = (i) => `<li class="pl-it">
      <span class="pl-sub">${esc(i.subject)}${i.subject_detail ? `<small>${esc(i.subject_detail)}</small>` : ''}</span>
      <div class="pl-tt"><p>${esc(i.title)}${i.academy && i.title.trim() !== '학원 숙제' ? '<em class="pl-ac">학원 숙제</em>' : ''}</p>
        ${i.academy ? `<div class="pl-acd">${i.a.dates.map((d) => { const v = i.a.checks.get(d); return `<span class="${v ? AC_CLS[v] : d > t ? 'fut' : ''}">${DOW[new Date(d + 'T00:00:00Z').getUTCDay() || 7]}</span>`; }).join('') || '<span class="none">학원 일정 없음</span>'}</div>` : segBar(i.h, { legend: false })}</div>
      <b class="pl-pct ${tone(i.pct)}">${i.auto ? '<small class="pl-auto">자동</small>' : i.academy ? (i.a.total ? `${i.a.done}/${i.a.total}` : '-') : `${i.pct}%`}</b></li>`;

  function card(r) {
    const { s, plan } = r;
    // 머리줄: 왼쪽(자리·이름·학년·기간·코칭·표시)은 길면 줄바꿈 · 오른쪽 위 평균 이행도는 항상 고정
    const head = `<div class="pl-h">
        <div class="pl-hl">
          <b class="pl-name">${esc(s.name)}</b><span class="pl-g">${esc(s.grade || '')}</span>
          ${plan ? `<span class="pl-per">${md(plan.start_date)} – ${plan.due_date ? md(planEnd(plan)) : ''}</span>${plan.author_role === '학생' ? '<span class="pill pill-gray">학생 작성</span>' : ''}` : ''}
          ${r.coach ? `<span class="pl-coach">코칭 ${DOW[r.coach.weekday]} ${hm(r.coach.start_time)}</span>` : ''}
          ${r.state === 'over' ? '<span class="pill pill-red">기간 지남</span>' : ''}
          ${r.miss ? `<span class="pill pill-red">진행률 ${r.miss}일 미입력</span>` : ''}
          ${r.missed ? '<span class="pill pill-red">보강 필요</span>' : r.preConsult && r.state === 'ok' ? '<span class="pill pill-red">상담 전</span>' : ''}
        </div>
        ${r.state === 'none' ? '<b class="pl-avg pl-avg-none">계획 없음</b>' : r.avg != null ? `<b class="pl-avg cu ${tone(r.avg)}">${r.avg}<i>%</i></b>` : ''}
      </div>`;
    const exH = r.ex.length ? `<div class="pl-ex"><span class="pl-ex-h">계획 말고 한 공부</span>${r.ex.map((x) => `<p><b>${esc(x.subject)}</b><span>${esc(x.note)}</span><small>${md(x.on_date)}</small></p>`).join('')}</div>` : '';
    if (!plan) return `<section class="card pl-card none red">${head}${r.its.length ? `<ul class="pl-its">${r.its.map(itemHtml).join('')}</ul>` : ''}${exH}</section>`;
    return `<section class="card pl-card ${r.state}${r.red ? ' red' : ''}">${head}
      ${r.its.length ? `<ul class="pl-its">${r.its.map(itemHtml).join('')}</ul>` : '<p class="pl-empty">항목이 없습니다.</p>'}${exH}</section>`;
  }

  function draw() {
    paintSeg();
    const fn = FILTERS.find(([k]) => k === st.f)[1];
    const q = st.q.toLowerCase();
    const list = rows.filter(fn).filter((r) => st.lv === '전체' || level(r.s.grade) === st.lv)
      .filter((r) => !q || r.s.name.toLowerCase().includes(q));
    $('#pl-cnt').textContent = `${list.length}명`;
    // 코칭 요일별로 묶기 (월 → 일, 코칭 미배정은 맨 뒤)
    const groups = new Map();
    for (const r of list) { const k = r.coach ? r.coach.weekday : 99; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const keys = [...groups.keys()].sort((a, b) => a - b);
    const td = new Date(t + 'T00:00:00Z').getUTCDay() || 7;
    $('#pl-list').innerHTML = list.length ? keys.map((k) => {
      const g = groups.get(k), redN = g.filter((r) => r.red).length;
      return `<div class="pl-day">
        <h3 class="pl-day-h">${k === 99 ? '코칭 미배정' : `${DOW[k]}요일 코칭`}${k === td ? '<span class="today">오늘</span>' : ''}
          <span class="pl-day-n">${g.length}명${redN ? `, <b>확인 필요 ${redN}</b>` : ''}</span></h3>
        <div class="pl-day-list">${g.map(card).join('')}</div></div>`;
    }).join('') : '<div class="card empty">조건에 맞는 학생이 없습니다.</div>';
  }
  draw();
}
