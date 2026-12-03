// 학생: 내 코인 · 이번 달 학습왕 · 룰렛 당첨 · 월별 우수자 + 로그아웃
import { $, esc, sheet, toast, X } from '../ui.js';
import { short } from '../date.js';
import { loadWallet, walletOf, moliRank, loadHonorees, loadLucky, monthOf, hmin } from '../data/rewards.js';

const honTable = (hon, months, fmt, withTime) => `<div class="hn"><div class="hn-h"><span></span><span>1위</span><span>2위</span><span>3위</span></div>${months.map((mo) => {
  const row = hon.filter((h) => h.month === mo).sort((a, b) => a.rank - b.rank);
  return `<div class="hn-r"><small>${fmt(mo)}</small>${[1, 2, 3].map((k) => { const h = row.find((x) => x.rank === k); return `<span>${h ? `<b>${esc(h.name)}</b>${withTime ? `<em>${hmin(h.minutes)}</em>` : ''}` : '<em>-</em>'}</span>`; }).join('')}</div>`;
}).join('')}</div>`;
const rkRow = (i, name, sub, val, me) => `<li class="${i === 0 ? 'first' : ''}${me ? ' me' : ''}"><i class="rk-n${i < 3 ? ' top' : ''}">${i + 1}</i><b>${name}</b>${sub ? `<small>${sub}</small>` : '<small></small>'}<span>${val}</span></li>`;
const md = (d) => short(d).replace(/\(.\)/, '');
const KIND = { 등원: '제시간 등원', 상담: '상담 이행도 90%+', 학습왕: '학습왕', 이전: '이전 앱', 선생님: '선생님', 룰렛: '룰렛', 상점: '상점', 차감: '코인 차감' };

export async function openMyRewards(student, { onLogout } = {}) {
  const m = sheet(`<div class="modal modal-m mr" role="dialog" aria-label="내 코인">
    <div class="drawer-head"><h3>내 코인</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body" id="mr-b"><div class="empty">불러오는 중</div></div>
    ${onLogout ? '<div class="mr-foot"><button type="button" class="btn btn-gray" id="mr-out">로그아웃</button></div>' : ''}
  </div>`, 'center');
  $('#mr-out', m)?.addEventListener('click', () => {
    const b = $('#mr-out', m);
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '한 번 더 누르면 로그아웃'; setTimeout(() => { b.classList.remove('arm'); b.textContent = '로그아웃'; }, 3000); return; }
    m.close(); onLogout?.();
  });
  try {
    const month = monthOf();
    const [w, rank, hon, lucky] = await Promise.all([loadWallet([student.id]), moliRank(month).catch(() => []), loadHonorees().catch(() => []), loadLucky([student.id]).catch(() => [])]);
    const me = walletOf(student.id, w);
    const myIdx = rank.findIndex((r) => r.student_id === student.id);
    const coins = w.coins.filter((c) => c.student_id === student.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const months = [...new Set(hon.map((h) => h.month))].slice(0, 6);
    $('#mr-b', m).innerHTML = `
      <div class="mr-wal two">
        <div><span>지금 코인</span><b>${me.coin}</b></div>
        <div><span>지금까지 받은 코인</span><b>${me.total}</b></div>
      </div>
      <p class="mr-how">상담에서 모든 과목 이행도 90% 이상이거나 등원 기준 시각 안에 등원하면 코인 1개. 룰렛은 코인 5개.</p>
      <section class="mr-sec"><h4>${Number(month.slice(5))}월 학습왕 <small>몰입 시간</small></h4>
        ${myIdx >= 0 ? `<div class="mr-mine"><span>내 순위</span><b>${myIdx + 1}위</b><em>${hmin(rank[myIdx].minutes)}</em></div>` : '<p class="mr-none">이번 달 내 몰입 기록은 아직 없어요</p>'}
        <ol class="rk">${rank.slice(0, 5).map((r, i) => rkRow(i, esc(r.name), '', hmin(r.minutes), r.student_id === student.id)).join('')}</ol>
      </section>
      ${lucky.length ? `<section class="mr-sec"><h4>룰렛 당첨</h4><ul class="mr-list">${lucky.slice(0, 8).map((l) => `<li><b>${esc(l.prize)}</b><span>${md(l.on_date)}</span><em class="${l.given_at ? 'ok' : ''}">${l.given_at ? '받음' : '대기'}</em></li>`).join('')}</ul></section>` : ''}
      ${coins.length ? `<section class="mr-sec"><h4>코인 기록</h4><ul class="mr-list">${coins.slice(0, 10).map((c) => `<li><b class="${c.delta < 0 ? 'neg' : 'pos'}">${c.delta > 0 ? '+' : ''}${c.delta}</b><span>${c.reason === '이전' ? esc(c.note || '이전 앱') : `${esc(KIND[c.reason] || c.reason || '')}${c.note && c.reason !== '등원' ? ' ' + esc(c.note) : ''}`}</span><em>${md(c.on_date)}</em></li>`).join('')}</ul></section>` : ''}
      ${months.length ? `<section class="mr-sec"><h4>월별 우수자</h4>${honTable(hon, months, (mo) => `${Number(mo.slice(5))}월`, false)}</section>` : ''}`;
  } catch (e) { $('#mr-b', m).innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; toast('불러오기 실패'); }
}
