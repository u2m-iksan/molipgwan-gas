// 선생님 · 학생 관리: 코칭 / 이행도 / 성적을 한 탭에
//  위 세 칸이 탭이자 요약 (오늘 코칭 · 확인 필요 · 성적 미입력) — 세 화면을 한꺼번에 그려 두고 보이는 것만 바꿈 (탭을 눌러도 다시 안 불러옴)
import { $, $$ } from '../ui.js';
import { renderCoaching } from './coaching.js';
import { renderPlans } from './plans.js';
import { renderExams } from './exams.js';

const PARTS = [
  { id: 'coaching', label: '코칭', what: '오늘', sub: '이번 주 코칭 시간표', view: renderCoaching },
  { id: 'plans', label: '이행도', what: '확인 필요', sub: '이번 주 계획', view: renderPlans, warn: true },
  { id: 'exams', label: '성적', what: '미입력', sub: '시험 성적', view: renderExams, warn: true },
];
const KEY = 'molip-manage-tab';
const saved = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };

export const manageAt = (tab) => (body, ctx) => renderManage(body, ctx, tab);
export function renderManage(body, ctx, want) {
  const first = PARTS.some((p) => p.id === want) ? want : PARTS.some((p) => p.id === saved()) ? saved() : 'coaching';
  body.innerHTML = `
    <div class="t-head"><h2>학생 관리</h2></div>
    <div class="mg-tabs" role="tablist">${PARTS.map((p) => `<button type="button" class="mg-tab" role="tab" data-mg="${p.id}">
      <span class="mg-l"><b>${p.label}</b><small data-sub>${p.sub}</small></span>
      <span class="mg-n${p.warn ? ' warn' : ''}"><small>${p.what}</small><b data-n>-</b></span></button>`).join('')}</div>
    ${PARTS.map((p) => `<section class="mg-body" data-part="${p.id}" hidden></section>`).join('')}`;
  const show = (id) => {
    $$('.mg-tab', body).forEach((b) => { const on = b.dataset.mg === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    $$('.mg-body', body).forEach((s) => { s.hidden = s.dataset.part !== id; });
    try { sessionStorage.setItem(KEY, id); } catch { /* */ }
  };
  $('.mg-tabs', body).addEventListener('click', (e) => { const b = e.target.closest('[data-mg]'); if (b) show(b.dataset.mg); });
  // 각 화면이 숫자를 알려 줌 (mg-n 이벤트)
  body.addEventListener('mg-n', (e) => {
    const b = $(`.mg-tab[data-mg="${e.detail.tab}"]`, body); if (!b) return;
    $('[data-n]', b).textContent = e.detail.n; $('.mg-n', b).classList.toggle('zero', !e.detail.n);
    if (e.detail.sub) $('[data-sub]', b).textContent = e.detail.sub;
  });
  show(first);
  for (const p of PARTS) { try { p.view($(`.mg-body[data-part="${p.id}"]`, body), ctx); } catch (e) { console.error(e); } }
}
export const mgCount = (el, tab, n, sub) => el?.dispatchEvent(new CustomEvent('mg-n', { bubbles: true, detail: { tab, n, sub } }));
