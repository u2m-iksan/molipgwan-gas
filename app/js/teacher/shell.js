// 선생님 화면 틀: 상단바(메뉴) + 본문. 메뉴는 주소 #/xxx 로 이동.
import { mount, $, $$, esc, BRAND } from '../ui.js';
import { reloadApp } from '../app-role.js';
import { autoSync } from '../data/school-sync.js';
import { renderCoaching } from './coaching.js';
import { renderConsultPage } from './consult-page.js';
import { openBoard } from './board.js';
import { openLive } from './live.js';
import { renderExams } from './exams.js';
import { renderOverview } from './overview.js';
import { renderSettings } from './settings.js';
import { renderPlans } from './plans.js';
import { renderParents } from './parents.js';
import { renderRewards } from './rewards.js';
import { renderStudents } from './students.js';
import { openInbox, countInbox } from './inbox.js';
import { purgeOld } from '../data/chat.js';

const TABS = [
  { id: 'overview', label: '전체 현황' },
  { id: 'students', label: '학생' },
  { id: 'plans', label: '이행도 관리' },
  { id: 'coaching', label: '코칭' },
  { id: 'parents', label: '학부모 안내' },
  { id: 'exams', label: '성적 관리' },
  { id: 'rewards', label: '코인' },
  { id: 'settings', label: '설정' },
];
const READY = { students: renderStudents, coaching: renderCoaching, consult: renderConsultPage, exams: renderExams, overview: renderOverview, settings: renderSettings, plans: renderPlans, parents: renderParents, rewards: renderRewards, reports: renderParents, chat: renderParents };
const PARENT = { consult: 'coaching', reports: 'parents', chat: 'parents' };   // 하위 화면 → 메뉴 강조
const DEFAULT_TAB = 'overview';

export function renderTeacher({ me, onLogout }) {
  autoSync().then(() => {}).catch(() => {});   // 학사일정 앱에서 시험 · 방학 (하루 한 번)
  purgeOld();   // 정리 작업: 토요일 자동 하원 · 30일 지난 채팅 (SQL 20)
  const current = () => {
    const id = location.hash.replace(/^#\//, '').split('?')[0];
    return TABS.some((t) => t.id === id) || READY[id] ? id : DEFAULT_TAB;
  };

  mount(`
    <div class="t-app">
      <header class="top"><div class="top-in">
        <a href="#/overview" class="brand-link" id="t-home" aria-label="전체 현황으로">${BRAND}</a>
        <nav class="t-nav" aria-label="선생님 메뉴">
          ${TABS.map((t) => `<a href="#/${t.id}" class="t-tab" data-tab="${t.id}">${t.label}</a>`).join('')}
        </nav>
        <div class="spacer"></div>
        <button type="button" class="t-board" id="board" aria-label="전자칠판" title="전자칠판"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8 20h8M12 16.5V20"/></svg></button>
        <button type="button" class="t-board" id="live" aria-label="현황판" title="현황판"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg></button>
        <button type="button" class="t-board t-bell" id="bell" aria-label="알림" title="학생 신청 · 학원 일정 변경"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg><i class="t-bell-n" id="bell-n" hidden></i></button>
        <span class="chip t-me">${esc(me.name)} 선생님</span>
        <button type="button" class="chip muted" id="lo">로그아웃</button>
      </div></header>
      <main class="page" id="t-body"></main>
    </div>`);

  $('#board').addEventListener('click', () => openBoard());
  $('#live').addEventListener('click', () => openLive());
  // 알림: 학생 신청 + 학원 일정 변경 (30초마다 숫자)
  async function paintBell() {
    const n = await countInbox().catch(() => 0), b = $('#bell-n'); if (!b) return;
    b.textContent = n > 99 ? '99+' : n; b.hidden = !n;
  }
  $('#bell').addEventListener('click', () => openInbox({ me, onChange: () => { paintBell(); if (current() === 'overview') show(); } }));
  paintBell();
  const bt = setInterval(() => { if (!document.querySelector('.t-app')) return clearInterval(bt); paintBell(); }, 30000);
  $('#lo').addEventListener('click', () => { window.removeEventListener('hashchange', show); onLogout(); });

  let lastTab = null;
  function show() {
    const tab = current();
    $$('.t-tab').forEach((a) => a.classList.toggle('on', a.dataset.tab === (PARENT[tab] || tab)));
    document.querySelector('.t-tab.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: lastTab === null ? 'instant' : 'smooth' });
    document.body.classList.toggle('has-foot', tab === 'consult');
    const body = $('#t-body');
    if (!body) return;
    const view = READY[tab];
    const paint = () => {
      body.classList.remove('swap'); void body.offsetWidth; body.classList.add('swap');
      body.classList.remove('ch-open');
      if (lastTab !== null && lastTab !== tab) window.scrollTo({ top: 0, behavior: 'instant' });
      lastTab = tab;
      if (view) view(body, { me });
      else body.innerHTML = `<div class="card empty"><b>${esc(TABS.find((t) => t.id === tab).label)}</b>준비 중입니다.</div>`;
    };
    // 탭 바꿀 때: 이전 화면이 뚝 사라지지 않고 부드럽게 겹쳐 바뀜 (지원 브라우저만)
    if (document.startViewTransition && lastTab !== null && lastTab !== tab && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.classList.add('vt-tab');
      const vt = document.startViewTransition(paint);
      vt.finished.finally(() => document.documentElement.classList.remove('vt-tab'));
    } else paint();
  }


  window.addEventListener('hashchange', show);
  // 좌상단 로고: 전체 현황 (이미 거기면 새로 고침 + 맨 위로)
  $('#t-home').addEventListener('click', (e) => { if (/^#\/overview/.test(location.hash) || !location.hash) { e.preventDefault(); show(); } scrollTo({ top: 0, behavior: 'smooth' }); });
  // 학생 · 학부모 화면 보기(#/as/…)는 앱을 그 화면으로 새로 띄움
  window.addEventListener('hashchange', function pv(e) {
    if (!/^#\/as\//.test(location.hash)) return;
    window.removeEventListener('hashchange', pv);
    try { sessionStorage.setItem('molip-pv-back', new URL(e.oldURL).hash); } catch { /* */ }
    reloadApp(location.hash);
  });
  show();
}
