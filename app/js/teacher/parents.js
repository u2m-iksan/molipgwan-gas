// 학부모 안내 (시트 버전: 채팅 없음) — 2단
//  ① 학생: 주간 보고 현황(누르면 거르기) + 학생 목록(보고 상태)
//  ② 이번 주 보고서: 이미지 저장 → 카톡 채널로 보내고 [보냈어요] · 미리보기
import { $, $$, esc, sheet, X } from '../ui.js';
import { today, mondayOf, addDays, short, DOW, hm, slotOver } from '../date.js';
import { loadWeekReports } from '../data/coaching.js';
import { loadStudents } from '../data/students.js';
import { mountReport, badgesOf } from '../views/report-card.js';
import { mountSend } from './send-report.js';
import { openReportViewer } from '../views/report-viewer.js';

const md = (d) => short(d).replace(/\(.\)/, '');
const dow = (d) => DOW[(new Date(d + 'T00:00:00Z').getUTCDay() || 7)];
const kst = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString();
const stamp = (iso) => kst(iso).slice(5, 16).replace('-', '/').replace('T', ' ');
const CHEV_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const CHEV_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const EXPAND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
const STATE = {
  // draft = 보고서 이미지 아직 안 만듦 · pub = 이미지는 저장했는데 카톡 채널로 보냈다고 표시 안 함
  wait: ['상담 전', 'pill-gray'], miss: ['보강 필요', 'pill-red'], draft: ['보고서 저장 전', 'pill-orange'],
  pub: ['카톡 전송 전', 'pill-red'], sent: ['전송 완료', 'pill-green'], none: ['', ''],
};
const ORDER = { miss: 0, draft: 1, pub: 2, wait: 3, sent: 4, none: 5 };
const TILES = [
  ['done', '상담함', (x) => !!x.c, ''],
  ['pub', '보낼 것', (x) => x.state === 'pub', 'hot-r'],
  ['sent', '보냄', (x) => x.state === 'sent', ''],
];

export async function renderParents(body) {
  const thisMon = mondayOf(today());
  const st = { mon: thisMon, students: [], week: null, rows: [], cur: null, q: '', f: null };
  const token = {}; body._view = token;
  body.innerHTML = `
    <div class="t-head"><h2>학부모 안내</h2></div>
    <div class="mg-tabs" id="pg-tiles"></div>
    <div class="pg3 pg2">
      <aside class="card pg-col pg-list">
        <div class="wk-nav pg-wk"><button type="button" class="icon-btn sm" id="pg-prev" aria-label="이전 주">${CHEV_L}</button>
          <span id="pg-wk"></span>
          <button type="button" class="icon-btn sm" id="pg-next" aria-label="다음 주">${CHEV_R}</button></div>
        <div class="search"><input id="pg-q" type="search" placeholder="이름 검색" aria-label="학생 검색"></div>
        <ul class="pg-stu" id="pg-stu"><li class="empty">불러오는 중</li></ul>
      </aside>
      <section class="card pg-col pg-rep" id="pg-rep"><div class="pg-none"><i class="pg-ic rep"></i>학생을 고르면 이번 주 보고서가 보입니다.</div></section>
    </div>`;

  $('#pg-prev').addEventListener('click', () => { st.mon = addDays(st.mon, -7); loadWeek(); });
  $('#pg-next').addEventListener('click', () => { if (st.mon < thisMon) { st.mon = addDays(st.mon, 7); loadWeek(); } });
  $('#pg-q').addEventListener('input', (e) => { st.q = e.target.value.trim(); drawList(); });
  $('#pg-tiles').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    st.f = st.f === b.dataset.f ? null : b.dataset.f; drawTiles(); drawList();
  });

  try { st.students = (await loadStudents()).filter((s) => s.status !== '퇴원'); }
  catch (e) { $('#pg-stu').innerHTML = `<li class="empty">불러오기 실패: ${esc(e.message)}</li>`; return; }


  async function loadWeek() {
    $('#pg-wk').textContent = `${st.mon === thisMon ? '이번 주 ' : ''}${md(st.mon)} – ${md(addDays(st.mon, 6))}`;
    $('#pg-next').disabled = st.mon >= thisMon;
    try { st.week = await loadWeekReports(st.mon); }
    catch (e) { $('#pg-stu').innerHTML = `<li class="empty">불러오기 실패: ${esc(e.message)}</li>`; return; }
    build(); drawTiles(); drawList();
    if (st.cur) drawReport();
  }

  // 학생마다: 이번 주 상담·보고 상태 + 대화
  function build() {
    const d = st.week, mon = st.mon;
    //  한 줄 = 학생의 상담 한 번. 한 주에 두 번(플랜 · 점검)이면 두 줄
    st.rows = st.students.flatMap((s) => {
      const slots = d.slotList.get(s.id) || [], left = [...(d.coachingList.get(s.id) || [])];
      const take = (fn) => { const i = left.findIndex(fn); return i < 0 ? null : left.splice(i, 1)[0]; };
      const units = slots.map((slot) => ({ slot, c: take((c) => c.scheduled_on === addDays(mon, slot.weekday - 1)) }));
      for (const u of units) if (!u.c) u.c = take(() => true);          // 다른 날 한 상담(보강)은 남은 칸에
      for (const c of left) units.push({ slot: null, c });
      if (!units.length) units.push({ slot: null, c: null });
      return units.map(({ slot, c }) => {
        const r = c ? d.reports.get(c.id) || null : null;
        const on = c?.scheduled_on || (slot ? addDays(mon, slot.weekday - 1) : null);
        const state = !c ? (slot ? (slotOver(on, slot.end_time) ? 'miss' : 'wait') : 'none') : !r ? 'draft' : r.sent_at ? 'sent' : r.published_at ? 'pub' : 'draft';
        const type = units.length > 1 && slot ? (slot.title || '').replace(' 코칭', '') : '';
        return { key: `${s.id}|${on || ''}|${type}`, s, c, r, slot, on, state, type };
      });
    });
  }

  function drawTiles() {
    $('#pg-tiles').innerHTML = TILES.map(([k, label, fn, hot]) => {
      const n = st.rows.filter(fn).length;
      return `<button type="button" class="mg-tab${st.f === k ? ' on' : ''}" data-f="${k}" aria-pressed="${st.f === k}">
        <span class="mg-l"><b>${label}</b></span><span class="mg-n${hot && n ? ' warn' : ''}${n ? '' : ' zero'}"><b>${n}</b></span></button>`;
    }).join('');
  }

  function drawList() {
    const q = st.q.toLowerCase();
    const fn = TILES.find(([k]) => k === st.f)?.[2] || (() => true);
    const list = st.rows.filter((x) => fn(x) && (!q || x.s.name.toLowerCase().includes(q)))
      .sort((a, b) => ORDER[a.state] - ORDER[b.state]
        || a.s.name.localeCompare(b.s.name, 'ko'));
    const el = $('#pg-stu'); if (!el) return;
    if (!list.length) { el.innerHTML = `<li class="empty">${st.f ? '해당하는 학생이 없습니다.' : '검색 결과가 없습니다.'}</li>`; return; }
    el.innerHTML = list.map((x) => {
      const [lbl, cls] = STATE[x.state];
      const sub = x.on ? `${x.type ? x.type + ' ' : ''}상담 ${md(x.on)}(${dow(x.on)})${x.slot && !x.c ? ` ${hm(x.slot.start_time)}` : ''}` : '이번 주 상담 없음';
      return `<li><button type="button" class="pg-item${st.cur?.id === x.s.id && rowOf(x.s.id) === x ? ' on' : ''}" data-id="${esc(x.s.id)}" data-key="${esc(x.key)}">
        <div class="pg-top"><b>${esc(x.s.name)}</b><small>${esc(x.s.grade || '')}</small>
          ${lbl ? `<span class="pill ${cls}">${lbl}</span>` : ''}</div>
        <div class="pg-last"><span>${sub}</span></div>
      </button></li>`;
    }).join('');
  }

  $('#pg-stu').addEventListener('click', (e) => {
    const b = e.target.closest('.pg-item'); if (!b) return;
    st.curKey = b.dataset.key; open(st.students.find((s) => s.id === b.dataset.id));
  });

  function rowOf(id) { return st.rows.find((x) => x.s.id === id && x.key === st.curKey) || st.rows.find((x) => x.s.id === id); }

  // ② 보고서
  function drawReport() {
    const x = rowOf(st.cur.id), el = $('#pg-rep');
    const [lbl, cls] = STATE[x.state];
    const head = `<div class="pg-h"><button type="button" class="icon-btn pg-back" id="pg-back" aria-label="목록"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div><b>${esc(x.s.name)}, 이번 주 보고서</b><small>${md(st.mon)} – ${md(addDays(st.mon, 6))}</small></div>
      ${lbl ? `<span class="pill ${cls}">${lbl}</span>` : ''}</div>`;
    // 상담을 한 학생만 상담 화면으로 (안 한 학생은 학생 관리 > 코칭에서 상담부터)
    const consult = x.on && x.c ? `<a class="btn btn-sm btn-gray" href="#/consult?sid=${esc(x.s.id)}&on=${x.on}">상담 열기</a>` : '';
    let main;
    if (x.r?.published_at || x.r) {
      const badges = badgesOf(x.r);
      const mid = x.r.stats?.kind === '점검', rates = ((mid ? x.r.stats.mid : x.r.rates) || []).filter((r) => r.rate != null);
      const avg = rates.length ? Math.round(rates.reduce((a, r) => a + r.rate, 0) / rates.length) : null;
      main = `<dl class="pg-meta">
          <div><dt>상담일</dt><dd>${md(x.on)}(${dow(x.on)}), ${esc(x.c.kind || '')}</dd></div>
          <div><dt>${mid ? '중간' : '평균'} 이행도</dt><dd>${avg != null ? `<b class="${avg >= 90 ? 'g' : avg < 50 ? 'r' : ''}">${avg}%</b>` : '-'}</dd></div>
          ${badges.length ? `<div><dt>배지</dt><dd>${badges.map((b) => `<span class="rp-bd">${esc(b)}</span>`).join('')}</dd></div>` : ''}
        </dl>
        <div class="pg-send" id="pg-send"></div>
        <div class="pg-prev"><div class="pg-prev-h"><span>미리보기</span><button type="button" class="btn btn-sm btn-gray" id="pg-big">${EXPAND}크게 보기</button></div>
          <div class="pg-paper" id="pg-paper"></div></div>`;
    } else {
      const msg = x.state === 'none' ? '이번 주 상담 일정이 없습니다.'
        : x.state === 'wait' ? `${md(x.on)}(${dow(x.on)}) ${x.slot ? hm(x.slot.start_time) : ''} 상담 예정입니다.`
          : x.state === 'miss' ? `${md(x.on)}(${dow(x.on)}) 상담이 아직 기록되지 않았습니다.`
            : '상담은 저장됐고 보고서를 작성 중입니다.';
      main = `<div class="pg-empty"><p>${msg}</p>${x.c ? consult : x.state === 'none' ? '' : '<p class="pg-first">상담을 먼저 진행해 주세요.</p>'}</div>`;
    }
    el.innerHTML = `${head}<div class="pg-body">${main}</div>${x.r && consult ? `<div class="pg-foot">${consult}</div>` : ''}`;
    $('#pg-back', el).addEventListener('click', () => { body.classList.remove('pg-open'); st.cur = null; drawList(); });
    if (x.r) {
      mountReport($('#pg-paper', el), x.r, x.s);
      mountSend($('#pg-send', el), { report: x.r, student: x.s, compact: true, onChange: () => { build(); drawTiles(); drawList(); drawReport(); } });
      $('#pg-big', el).addEventListener('click', () => openReportViewer(x.r, x.s, `${x.s.name} ${md(x.on)} 보고서`));
    }
  }

  function open(s) {
    st.cur = s; drawList(); drawReport();
    body.classList.add('pg-open');
  }

  await loadWeek();
  const openId = new URLSearchParams(location.hash.split('?')[1] || '').get('sid');
  const first = openId ? st.students.find((s) => s.id === openId) : null;
  if (first) open(first);
  else if (matchMedia('(min-width:1101px)').matches) {
    // 넓은 화면: 맨 위(처리할 보고) 학생을 바로 열어 둠
    const top = $('#pg-stu .pg-item'); if (top) open(st.students.find((s) => s.id === top.dataset.id));
  }
}
