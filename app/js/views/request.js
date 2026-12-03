// 학생: 결석 · 외출 · 코칭 변경 신청 + 내 신청 목록
import { $, $$, esc, sheet, toast, X } from '../ui.js';
import { today, addDays } from '../date.js';
import { REQ_KINDS, loadMyRequests, addRequest, cancelRequest, reqWhen } from '../data/requests.js';

const PILL = { 대기: 'pill-orange', 승인: 'pill-green', 반려: 'pill-red' };
const HINT = {
  결석: '승인되면 그날은 미등원 · 지각으로 뜨지 않아요.',
  외출: '학원 말고 따로 나가야 할 때. 승인되면 그 시간은 외출로 떠요.',
  '코칭 변경': '이번 주 상담 시간을 바꾸고 싶을 때. 선생님이 확인하고 옮겨 줘요.',
};

export function openRequests(student) {
  const st = { kind: '결석' };
  const m = sheet(`<div class="modal modal-m rq" role="dialog" aria-label="신청">
    <div class="drawer-head"><h3>신청</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body">
      <div class="rq-kinds" id="rq-k">${REQ_KINDS.map((k) => `<button type="button" data-k="${k}" class="${k === st.kind ? 'on' : ''}">${k}</button>`).join('')}</div>
      <p class="rq-hint" id="rq-h"></p>
      <form id="rq-f" class="rq-f">
        <label class="rq-l">날짜<input type="date" id="rq-d" value="${today()}" min="${today()}" max="${addDays(today(), 60)}" required></label>
        <div class="rq-t" id="rq-t"><label class="rq-l">나가는 시각<input type="time" id="rq-s" step="600" value="18:00"></label><label class="rq-l">돌아오는 시각<input type="time" id="rq-e" step="600" value="19:00"></label></div>
        <label class="rq-l" id="rq-w">원하는 상담 시간<input id="rq-wv" placeholder="예: 목요일 21:00 이후" maxlength="40"></label>
        <label class="rq-l">사유<input id="rq-r" placeholder="예: 병원 · 가족 행사" maxlength="60"></label>
        <p class="err" id="rq-err" role="alert"></p>
        <button type="submit" class="btn btn-primary rq-go">신청하기</button>
      </form>
      <h4 class="rq-h4">내 신청</h4>
      <ul class="rq-list" id="rq-list"><li class="rq-none">불러오는 중</li></ul>
    </div></div>`, 'center');
  const paintKind = () => {
    $$('#rq-k button', m).forEach((b) => b.classList.toggle('on', b.dataset.k === st.kind));
    $('#rq-h', m).textContent = HINT[st.kind];
    $('#rq-t', m).hidden = st.kind !== '외출';
    $('#rq-w', m).hidden = st.kind !== '코칭 변경';
    $('#rq-d', m).previousSibling.textContent = st.kind === '코칭 변경' ? '원래 상담 날짜' : '날짜';
  };
  paintKind();
  $('#rq-k', m).addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { st.kind = b.dataset.k; paintKind(); } });

  async function drawList() {
    try {
      const list = await loadMyRequests(student.id);
      $('#rq-list', m).innerHTML = list.slice(0, 12).map((r) => `<li><span class="pill ${PILL[r.status] || 'pill-gray'}">${esc(r.status)}</span>
        <b>${esc(r.kind)}</b><span class="rq-w">${esc(reqWhen(r))}${r.reason ? ` · ${esc(r.reason)}` : ''}</span>
        ${r.status === '대기' ? `<button type="button" class="link-s" data-cancel="${esc(r.id)}">취소</button>` : ''}</li>`).join('') || '<li class="rq-none">아직 신청이 없어요</li>';
    } catch (e) { $('#rq-list', m).innerHTML = `<li class="rq-none">불러오기 실패: ${esc(e.message)}</li>`; }
  }
  drawList();
  $('#rq-list', m).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cancel]'); if (!b) return;
    try { await cancelRequest(b.dataset.cancel); toast('신청을 취소했어요'); drawList(); } catch (ex) { toast('취소 실패: ' + ex.message); }
  });
  $('#rq-f', m).addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#rq-err', m); err.textContent = '';
    const row = { student_id: student.id, kind: st.kind, on_date: $('#rq-d', m).value, reason: $('#rq-r', m).value.trim() || null };
    if (!row.on_date) return (err.textContent = '날짜를 고르세요.');
    if (st.kind === '외출') {
      row.start_time = $('#rq-s', m).value; row.end_time = $('#rq-e', m).value;
      if (!row.start_time || !row.end_time || row.end_time <= row.start_time) return (err.textContent = '돌아오는 시각이 나가는 시각보다 늦어야 해요.');
    }
    if (st.kind === '코칭 변경') { row.want = $('#rq-wv', m).value.trim(); if (!row.want) return (err.textContent = '원하는 상담 시간을 적어 주세요.'); }
    if (st.kind !== '코칭 변경' && !row.reason) return (err.textContent = '사유를 적어 주세요.');
    const btn = $('.rq-go', m); btn.disabled = true;
    try { await addRequest(row); toast('신청했어요. 선생님이 확인하면 알려줘요.'); $('#rq-r', m).value = ''; $('#rq-wv', m).value = ''; drawList(); }
    catch (ex) { err.textContent = '신청 실패: ' + ex.message; }
    btn.disabled = false;
  });
}
