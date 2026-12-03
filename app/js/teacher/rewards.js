// 선생님 · 콩·코인: 학생별 콩 · 코인 / 콩 주기 · 상점 차감 · 룰렛 / 학습왕(몰입 시간) 정산 / 월별 우수자 / 룰렛 상품
import { $, $$, esc, toast, sheet, X } from '../ui.js';
import { short, today } from '../date.js';
import { loadStudents } from '../data/students.js';
import {
  loadWallet, walletOf, giveBean, removeBean, addCoins, loadPrizes, savePrizes, spin, loadLucky, setGiven,
  moliRank, loadHonorees, kingPaid, kingSettle, honorRecalc, shopCost, setShopCost, monthOf, prevMonth, hmin, SPIN_COST,
} from '../data/rewards.js';

const MED = ['🥇', '🥈', '🥉'];
const md = (d) => short(d).replace(/\(.\)/, '');
const KIND = { 등원: '제시간 등원', 상담: '상담 이행도 90%+', 학습왕: '학습왕', 이전: '이전 앱', 선생님: '선생님' };
const GR = ['중1', '중2', '중3', '고1', '고2', '고3'];
const gi = (g) => { const k = GR.indexOf(g); return k < 0 ? 9 : k; };

export async function renderRewards(body, { me } = {}) {
  body.innerHTML = `
    <div class="t-head"><h2>콩·코인</h2></div>
    <div class="rw-grid">
      <section class="card rw-sec" id="rw-st"><div class="set-h"><h3>학생별 콩 · 코인</h3><span id="rw-shop"></span></div><div class="empty">불러오는 중</div></section>
      <div class="rw-col">
        <section class="card rw-sec" id="rw-king"><div class="empty">불러오는 중</div></section>
        <section class="card rw-sec" id="rw-hon"></section>
        <section class="card rw-sec" id="rw-luck"></section>
        <section class="card rw-sec" id="rw-prize"></section>
      </div>
    </div>`;
  const st = { students: [], w: { beans: [], coins: [] }, cost: 1, kingMonth: monthOf(), prizes: [], lucky: [] };

  async function loadAll() {
    const [students, w, cost, prizes, lucky] = await Promise.all([loadStudents(), loadWallet(), shopCost(), loadPrizes(), loadLucky()]);
    st.students = students.filter((s) => s.status !== '퇴원').sort((a, b) => gi(a.grade) - gi(b.grade) || a.name.localeCompare(b.name, 'ko'));
    Object.assign(st, { w, cost, prizes, lucky });
    drawStudents(); drawShop(); drawLucky(); drawPrizes();
  }

  /* ---------- 학생별 ---------- */
  function drawStudents() {
    const box = $('#rw-st');
    const rows = st.students.map((s) => ({ s, w: walletOf(s.id, st.w) }));
    box.querySelector('.empty, .rw-tbl')?.remove();
    box.insertAdjacentHTML('beforeend', `<div class="rw-tbl">
      <div class="rw-tr rw-th"><span>학생</span><span>콩</span><span>코인</span><span>누적</span><span></span></div>
      ${rows.map(({ s, w }) => `<div class="rw-tr" data-sid="${esc(s.id)}">
        <button type="button" class="rw-name" data-hist><b>${esc(s.name)}</b><small>${esc(s.grade || '')}${s.status === '휴원' ? ' · 휴원' : ''}</small></button>
        <span class="rw-n bean">${w.beans}</span><span class="rw-n">${w.coin}</span><span class="rw-n sub">${w.total}</span>
        <span class="rw-act">
          <button type="button" class="btn btn-gray btn-sm" data-bean>콩 +1</button>
          <button type="button" class="btn btn-gray btn-sm" data-shop${w.coin < st.cost ? ' disabled' : ''}>상점 −${st.cost}</button>
          <button type="button" class="btn btn-sm rw-spin" data-spin${w.coin < SPIN_COST ? ' disabled' : ''}>룰렛</button>
        </span></div>`).join('') || '<div class="empty">학생이 없습니다</div>'}
    </div>`);
  }
  $('#rw-st').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-sid]'); if (!row) return;
    const s = st.students.find((x) => x.id === row.dataset.sid);
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.hist !== undefined) return openHist(s);
    if (b.dataset.bean !== undefined) {
      b.disabled = true;
      try { await giveBean(s.id, { kind: '선생님', note: '선생님이 준 콩', by: me?.email }); toast(`${s.name} 콩 +1 · 코인 +1`); st.w = await loadWallet(); drawStudents(); }
      catch (ex) { toast('실패: ' + ex.message, 'bad'); b.disabled = false; }
    }
    if (b.dataset.shop !== undefined) {
      if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = `${s.name} −${st.cost} 확인`; setTimeout(() => { if (b.isConnected) { b.classList.remove('arm'); b.textContent = `상점 −${st.cost}`; } }, 3000); return; }
      b.disabled = true;
      try { await addCoins(s.id, -st.cost, '상점', null, me?.email); toast(`${s.name} 코인 ${st.cost}개 차감`); st.w = await loadWallet(); drawStudents(); }
      catch (ex) { toast('실패: ' + ex.message, 'bad'); b.disabled = false; }
    }
    if (b.dataset.spin !== undefined) openSpin(s);
  });
  function drawShop() {
    $('#rw-shop').innerHTML = `상점 차감 <span class="rw-seg">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-cost="${n}" class="${n === st.cost ? 'on' : ''}">${n}</button>`).join('')}</span>`;
  }
  $('#rw-shop').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cost]'); if (!b) return;
    st.cost = Number(b.dataset.cost); drawShop(); drawStudents();
    try { await setShopCost(st.cost); } catch (ex) { toast('저장 실패: ' + ex.message, 'bad'); }
  });

  // 학생 기록: 콩(빼기 가능) · 코인
  function openHist(s) {
    const beans = st.w.beans.filter((b) => b.student_id === s.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const coins = st.w.coins.filter((c) => c.student_id === s.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const w = walletOf(s.id, st.w);
    const m = sheet(`<div class="drawer" role="dialog" aria-label="${esc(s.name)} 콩·코인">
      <div class="drawer-head"><h3>${esc(s.name)} <small class="rw-hs">콩 ${w.beans} · 코인 ${w.coin} · 누적 ${w.total}</small></h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body">
        <h4 class="rw-h4">콩</h4>
        <ul class="rw-log">${beans.map((b) => `<li data-b="${esc(b.id)}"><b>${esc(KIND[b.kind] || b.kind)}</b><span>${esc(b.kind === '이전' ? b.note || '' : b.kind === '선생님' ? '' : b.note || '')}</span><em>${md(b.on_date)}</em>
          <button type="button" class="icon-btn sm" data-rm aria-label="콩 빼기">${X}</button></li>`).join('') || '<li class="rw-none">없음</li>'}</ul>
        <h4 class="rw-h4">코인</h4>
        <ul class="rw-log">${coins.map((c) => `<li><b class="${c.delta < 0 ? 'neg' : 'pos'}">${c.delta > 0 ? '+' : ''}${c.delta}</b><span>${esc(c.reason || '')}${c.note && c.reason !== '콩' ? ' · ' + esc(c.note) : ''}</span><em>${md(c.on_date)}</em></li>`).join('') || '<li class="rw-none">없음</li>'}</ul>
      </div></div>`);
    $$('[data-rm]', m).forEach((btn) => btn.addEventListener('click', async () => {
      if (!btn.classList.contains('arm')) { btn.classList.add('arm'); btn.title = '한 번 더 누르면 빠짐'; return; }
      const bean = beans.find((x) => x.id === btn.closest('[data-b]').dataset.b);
      try { await removeBean(bean); toast('콩을 뺐습니다 (코인 −1)'); st.w = await loadWallet(); drawStudents(); m.close(); openHist(s); }
      catch (ex) { toast('실패: ' + ex.message, 'bad'); }
    }));
  }

  /* ---------- 룰렛 ---------- */
  function openSpin(s) {
    const items = st.prizes.filter((p) => Number(p.stock) > 0 && Number(p.weight) > 0);
    if (!items.length) return toast('남은 상품이 없습니다. 오른쪽 룰렛 상품에서 잔여를 채워 주세요.', 'bad');
    const w = walletOf(s.id, st.w);
    const m = sheet(`<div class="modal modal-s rw-sp" role="dialog" aria-label="룰렛">
      <div class="drawer-head"><h3>룰렛 · ${esc(s.name)}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body">
        <div class="rw-wheel" id="sp-w"><span class="rw-em" id="sp-e">🎁</span><b id="sp-n">뽑아 보세요</b></div>
        <p class="rw-sp-sub">코인 ${w.coin}개 · 한 번에 ${SPIN_COST}개</p>
        <button type="button" class="btn btn-primary rw-go" id="sp-go">돌리기</button>
      </div></div>`, 'center');
    $('#sp-go', m).addEventListener('click', async () => {
      const go = $('#sp-go', m); go.disabled = true; go.textContent = '돌아가는 중…';
      let k = 0, res = null, err = null;
      const minEnd = Date.now() + 1800;
      $('#sp-w', m).classList.add('on');
      const tm = setInterval(() => {
        const it = items[k++ % items.length];
        $('#sp-e', m).textContent = it.emoji || '🎁'; $('#sp-n', m).textContent = it.name;
        if ((res || err) && Date.now() >= minEnd) finish();
      }, 90);
      spin(s.id).then((r) => { res = r; }).catch((e2) => { err = e2; });
      async function finish() {
        clearInterval(tm); $('#sp-w', m).classList.remove('on');
        if (err) { toast(err.message, 'bad'); go.disabled = false; go.textContent = '돌리기'; return; }
        $('#sp-e', m).textContent = res.emoji || '🎁'; $('#sp-n', m).textContent = res.prize;
        $('#sp-w', m).classList.add('win');
        [st.w, st.prizes, st.lucky] = await Promise.all([loadWallet(), loadPrizes(), loadLucky()]);
        drawStudents(); drawPrizes(); drawLucky();
        const left = walletOf(s.id, st.w).coin;
        $('.rw-sp-sub', m).textContent = `남은 코인 ${left}개`;
        go.textContent = left >= SPIN_COST ? '한 번 더' : '닫기';
        go.disabled = false;
        if (left < SPIN_COST) go.onclick = () => m.close();
        $('#sp-w', m).addEventListener('animationend', () => $('#sp-w', m)?.classList.remove('win'), { once: true });
      }
    });
  }

  /* ---------- 학습왕 ---------- */
  async function drawKing() {
    const box = $('#rw-king'), mo = st.kingMonth;
    const [rank, paid] = await Promise.all([moliRank(mo).catch(() => []), kingPaid(mo).catch(() => null)]);
    const cur = mo === monthOf();
    box.innerHTML = `<div class="set-h"><h3>${Number(mo.slice(5))}월 학습왕</h3><span>몰입 시간 (등원~하원, 외출 뺌)</span>
        <span class="rw-seg rw-mo"><button type="button" data-mo="${prevMonth()}" class="${!cur ? 'on' : ''}">지난 달</button><button type="button" data-mo="${monthOf()}" class="${cur ? 'on' : ''}">이번 달</button></span></div>
      <ol class="rw-rank">${rank.slice(0, 10).map((r, i) => `<li class="${i < 3 ? 'top' : ''}"><i>${MED[i] || i + 1}</i><b>${esc(r.name)}</b><small>${esc(r.grade || '')}</small><span>${hmin(r.minutes)}</span></li>`).join('') || '<li class="rw-none">기록이 없습니다</li>'}</ol>
      <div class="rw-kf">${paid ? `<span class="rw-done">정산 완료 · ${(paid.top || []).map(esc).join(', ')}</span>`
        : `<button type="button" class="btn btn-primary btn-sm" id="k-pay"${rank.length ? '' : ' disabled'}>정산하기</button><small>1·2·3위 코인 3·2·1개 + 콩 1개 · 달마다 한 번</small>`}</div>`;
  }
  $('#rw-king').addEventListener('click', async (e) => {
    const mb = e.target.closest('[data-mo]');
    if (mb) { st.kingMonth = mb.dataset.mo; return drawKing(); }
    const p = e.target.closest('#k-pay'); if (!p) return;
    if (!p.classList.contains('arm')) { p.classList.add('arm'); p.textContent = '한 번 더 누르면 정산'; return; }
    p.disabled = true;
    try { const top = await kingSettle(st.kingMonth); toast(`정산했습니다: ${top.map((x) => x.name).join(', ')}`); st.w = await loadWallet(); drawStudents(); drawKing(); }
    catch (ex) { toast('정산 실패: ' + ex.message, 'bad'); p.disabled = false; }
  });

  /* ---------- 월별 우수자 ---------- */
  async function drawHon() {
    const hon = await loadHonorees().catch(() => []);
    const months = [...new Set(hon.map((h) => h.month))].sort().reverse();
    $('#rw-hon').innerHTML = `<div class="set-h"><h3>월별 우수자</h3><span>달이 바뀌면 지난달 1~3위가 자동으로 저장</span><button type="button" class="link-s" id="h-re">지난달 다시 계산</button></div>
      <div class="rw-hon">${months.map((mo) => `<div><small>${mo.slice(2, 4)}.${mo.slice(5)}</small>${hon.filter((h) => h.month === mo).sort((a, b) => a.rank - b.rank).map((h) => `<span>${MED[h.rank - 1] || ''} ${esc(h.name)}<em>${hmin(h.minutes)}</em></span>`).join('')}</div>`).join('') || '<p class="rw-none">아직 없습니다</p>'}</div>`;
  }
  $('#rw-hon').addEventListener('click', async (e) => {
    const b = e.target.closest('#h-re'); if (!b) return;
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = `${prevMonth()} 다시 계산할까요?`; return; }
    try { await honorRecalc(prevMonth()); toast('다시 계산했습니다'); drawHon(); } catch (ex) { toast('실패: ' + ex.message, 'bad'); }
  });

  /* ---------- 룰렛 당첨 (전달) ---------- */
  function drawLucky() {
    const name = new Map(st.students.map((s) => [s.id, s.name]));
    const wait = st.lucky.filter((l) => !l.given_at);
    const recent = st.lucky.filter((l) => l.given_at).slice(0, 5);
    $('#rw-luck').innerHTML = `<div class="set-h"><h3>룰렛 당첨</h3><span>${wait.length ? `전달 대기 ${wait.length}건` : '대기 없음'}</span></div>
      <ul class="rw-log">${[...wait, ...recent].map((l) => `<li data-l="${esc(l.id)}"><b>${esc(l.prize)}</b><span>${esc(name.get(l.student_id) || '')}</span><em>${md(l.on_date)}</em>
        <button type="button" class="btn btn-sm ${l.given_at ? 'btn-gray' : 'btn-primary'}" data-give>${l.given_at ? '전달함' : '전달'}</button></li>`).join('') || '<li class="rw-none">없음</li>'}</ul>`;
  }
  $('#rw-luck').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-give]'); if (!b) return;
    const l = st.lucky.find((x) => x.id === b.closest('[data-l]').dataset.l);
    try { await setGiven(l.id, !l.given_at); l.given_at = l.given_at ? null : new Date().toISOString(); drawLucky(); } catch (ex) { toast('실패: ' + ex.message, 'bad'); }
  });

  /* ---------- 룰렛 상품 ---------- */
  function drawPrizes() {
    $('#rw-prize').innerHTML = `<div class="set-h"><h3>룰렛 상품</h3><span>확률 = 가중치 비율 · 잔여 0이면 안 나옴</span></div>
      <div class="rw-pz"><div class="rw-pr rw-th"><span></span><span>상품</span><span>가중치</span><span>잔여</span><span></span></div>
      ${st.prizes.map((p, i) => row(p, i)).join('')}</div>
      <div class="rw-pf"><button type="button" class="link-s" id="pz-add">+ 상품 추가</button><button type="button" class="btn btn-primary btn-sm" id="pz-save">저장</button></div>`;
    function row(p, i) {
      const tw = st.prizes.filter((x) => Number(x.stock) > 0).reduce((a, x) => a + (Number(x.weight) || 0), 0);
      const pct = Number(p.stock) > 0 && tw ? Math.round((Number(p.weight) / tw) * 100) : 0;
      return `<div class="rw-pr" data-i="${i}"><input class="pz-e" value="${esc(p.emoji || '🎁')}" maxlength="4" aria-label="이모지"><input class="pz-n" value="${esc(p.name || '')}" placeholder="상품 이름">
        <label class="pz-w"><input type="number" min="0" value="${Number(p.weight) || 0}"><small>${pct}%</small></label><input class="pz-s" type="number" min="0" value="${Number(p.stock) || 0}">
        <button type="button" class="icon-btn sm" data-del aria-label="삭제">${X}</button></div>`;
    }
  }
  const readPrizes = () => $$('#rw-prize .rw-pr[data-i]').map((r) => ({
    ...st.prizes[Number(r.dataset.i)], emoji: $('.pz-e', r).value.trim(), name: $('.pz-n', r).value, weight: Number($('.pz-w input', r).value) || 0, stock: Number($('.pz-s', r).value) || 0,
  }));
  $('#rw-prize').addEventListener('click', async (e) => {
    if (e.target.closest('#pz-add')) { st.prizes = [...readPrizes(), { name: '', emoji: '🎁', weight: 1, stock: 1 }]; drawPrizes(); $$('#rw-prize .pz-n').pop()?.focus(); return; }
    const del = e.target.closest('[data-del]');
    if (del) { const list = readPrizes(); list.splice(Number(del.closest('[data-i]').dataset.i), 1); st.prizes = list; drawPrizes(); return; }
    const sv = e.target.closest('#pz-save'); if (!sv) return;
    const list = readPrizes().filter((p) => p.name.trim());
    sv.disabled = true;
    try { await savePrizes(list); st.prizes = await loadPrizes(); drawPrizes(); toast('저장했습니다'); }
    catch (ex) { toast('저장 실패: ' + ex.message, 'bad'); sv.disabled = false; }
  });

  try { await loadAll(); } catch (e) { $('#rw-st').innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; }
  drawKing(); drawHon();
  void today;
}
