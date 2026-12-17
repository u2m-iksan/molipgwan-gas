// 학생: 결석 · 외출 · 코칭 변경 신청 — ① 무엇을 → ② 날짜 · 사유 (한 화면에 한 가지)
import { $, esc, sheet, toast, X } from '../ui.js';
import { today, addDays, isoDow, DOW } from '../date.js';
import { getCoachConfig, slotTimes } from '../data/schedules.js';
import { loadMyRequests, addRequest, cancelRequest, reqWhen, isNotice, statusLabel } from '../data/requests.js';

const PILL = { 대기: 'pill-orange', 승인: 'pill-green', 반려: 'pill-red' };
const KINDS = [
  ['결석', '하루 쉽니다', '승인되면 그날은 미등원, 지각으로 안 떠요'],
  ['외출', '잠시 나갔다 옵니다', '병원, 집안일 등 정해진 시간만'],
  ['코칭 변경', '이번 주 코칭 시간을 옮깁니다', '선생님이 확인하고 옮겨 줘요'],
];

export function openRequests(student) {
  const m = sheet(`<div class="modal modal-m rq" role="dialog" aria-label="신청">
    <div class="drawer-head"><button type="button" class="icon-btn rq-back" id="rq-back" aria-label="뒤로" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h3 id="rq-t">신청</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body" id="rq-b"></div></div>`, 'center');
  const body = $('#rq-b', m);
  $('#rq-back', m).addEventListener('click', () => home());

  // ① 무엇을 신청할까요 + 내 신청
  async function home() {
    $('#rq-back', m).hidden = true; $('#rq-t', m).textContent = '신청';
    body.innerHTML = `<div class="rq-pick">${KINDS.map(([k, t, d]) => `<button type="button" data-k="${k}"><b>${k}</b><span>${t}</span><i class="se-chev" aria-hidden="true"></i></button>`).join('')}</div>
      <div id="rq-mine"></div>`;
    body.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => form(b.dataset.k)));
    try {
      const list = (await loadMyRequests(student.id)).slice(0, 6);
      if (!list.length || !$('#rq-mine', m)) return;
      $('#rq-mine', m).innerHTML = `<h4 class="rq-h4">내 신청</h4><ul class="rq-list">${list.map((r) => `<li><span class="pill ${PILL[r.status] || 'pill-gray'}">${esc(statusLabel(r))}</span>
        <b>${esc(r.kind)}</b><span class="rq-w">${esc(reqWhen(r))}${r.reason ? `, ${esc(r.reason)}` : ''}</span>
        ${r.status === '대기' && !isNotice(r) ? `<button type="button" class="link-s" data-cancel="${esc(r.id)}">취소</button>` : ''}</li>`).join('')}</ul>`;
      $('#rq-mine', m).addEventListener('click', async (e) => {
        const b = e.target.closest('[data-cancel]'); if (!b) return;
        try { await cancelRequest(b.dataset.cancel); toast('신청을 취소했어요'); home(); } catch (ex) { toast('취소 실패: ' + ex.message); }
      });
    } catch { /* 목록은 없어도 됨 */ }
  }

  // ② 날짜 · (시간) · 사유
  function form(kind) {
    let coachDays = null;
    $('#rq-back', m).hidden = false; $('#rq-t', m).textContent = kind;
    body.innerHTML = `<form id="rq-f" class="rq-f">
        <label class="rq-l">${kind === '코칭 변경' ? '원래 상담 날짜' : '날짜'}<input type="date" id="rq-d" value="${today()}" min="${today()}" max="${addDays(today(), 60)}" required></label>
        ${kind === '외출' ? '<div class="rq-t"><label class="rq-l">나가는 시각<input type="time" id="rq-s" step="600" value="18:00"></label><label class="rq-l">돌아오는 시각<input type="time" id="rq-e" step="600" value="19:00"></label></div>' : ''}
        ${kind === '코칭 변경' ? `<div class="rq-t"><label class="rq-l">옮길 날짜<input type="date" id="rq-wd" value="${today()}" min="${today()}" max="${addDays(today(), 60)}"></label><label class="rq-l">옮길 시간<select id="rq-wt"><option value="">불러오는 중</option></select></label></div>` : ''}
        <label class="rq-l">사유${kind === '코칭 변경' ? ' (선택)' : ''}<input id="rq-r" placeholder="예: 병원, 가족 행사" maxlength="60"></label>
        <p class="err" id="rq-err" role="alert"></p>
        <button type="submit" class="btn btn-primary rq-go">신청하기</button>
      </form>`;
    $('#rq-f', m).addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#rq-err', m); err.textContent = '';
      const row = { student_id: student.id, kind, on_date: $('#rq-d', m).value, reason: $('#rq-r', m).value.trim() || null };
      if (!row.on_date) return (err.textContent = '날짜를 고르세요.');
      if (kind === '외출') {
        row.start_time = $('#rq-s', m).value; row.end_time = $('#rq-e', m).value;
        if (!row.start_time || !row.end_time || row.end_time <= row.start_time) return (err.textContent = '돌아오는 시각이 나가는 시각보다 늦어야 해요.');
      }
      if (kind === '코칭 변경') {
        const wd = $('#rq-wd', m).value, wt = $('#rq-wt', m).value;
        if (!wd || !wt) return (err.textContent = '옮길 날짜와 시간을 고르세요.');
        if (coachDays && !coachDays.includes(isoDow(wd))) return (err.textContent = `코칭은 ${coachDays.map((x) => DOW[x]).join(', ')}요일에만 있어요.`);
        row.want = `${wd} ${wt}`;
      }
      if (kind !== '코칭 변경' && !row.reason) return (err.textContent = '사유를 적어 주세요.');
      const btn = $('.rq-go', m); btn.disabled = true;
      try { await addRequest(row); toast('신청했습니다. 선생님이 확인합니다.'); home(); }
      catch (ex) { err.textContent = '신청 실패: ' + ex.message; btn.disabled = false; }
    });
    // 코칭 변경: 고를 수 있는 시간 = 설정의 코칭 타임 (못 불러오면 30분 간격)
    if (kind === '코칭 변경') {
      const fill = (ts) => { const el = $('#rq-wt', m); if (el) el.innerHTML = '<option value="">시간 고르기</option>' + ts.map((t) => `<option value="${t}">${t}</option>`).join(''); };
      getCoachConfig().then((cfg) => { coachDays = [...cfg.days].sort(); fill(slotTimes(cfg, 1)); })   // 식사 시간 타임은 빼고
        .catch(() => fill(Array.from({ length: 13 }, (_, i) => `${String(16 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)));
    }
    setTimeout(() => $('#rq-r', m)?.focus(), 60);
  }
  home();
}
