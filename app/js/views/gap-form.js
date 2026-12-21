// 방학 사이 시간표 제출 (학생 앱 · 선생님 학생 창 공통)
//  겨울방학과 봄방학이 나뉜 학교만: 그 사이 등교 기간의 몰입관 등원 시각 + 학원 일정
import { $, $$, esc, sheet, toast, X } from '../ui.js';
import { short, hm, today } from '../date.js';
import { hoursOf } from '../data/att-rules.js';
import { GAP_LABEL, gapArrivals, saveGapPlan } from '../data/schedules.js';

const laterKey = (id) => `molip-gap-later-${id}`;
export const gapSnoozed = (id) => { try { return localStorage.getItem(laterKey(id)) === today(); } catch { return false; } };

// rows: 그 학생의 일정 전체 · gap: { start, end } · ask: 미제출이라 띄운 경우 (나중에 버튼)
export function openGapForm(student, { gap, rows, ask = false, teacher = false, onSaved } = {}) {
  const arr = gapArrivals(rows);
  const wd0 = arr.find((r) => r.weekday <= 5), sa0 = arr.find((r) => r.weekday === 6);
  const f = { weekday: wd0 ? hm(wd0.start_time) : '', saturday: sa0 ? hm(sa0.start_time) : hoursOf(6)[0], copy: arr.length ? '' : '학기' };
  const has = (rows || []).some((r) => r.term === '사이' && (r.category === '학원' || r.category === '기타'));
  const m = sheet(`<form class="modal modal-s" id="gf" novalidate role="dialog" aria-label="${GAP_LABEL} 시간표">
    <div class="drawer-head"><h3>${GAP_LABEL} 시간표${teacher ? ` <span class="h-sub">${esc(student.name)}</span>` : ''}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body">
      <p class="gf-when"><b>${short(gap.start)} ~ ${short(gap.end)}</b><span>겨울방학과 봄방학 사이 등교 기간</span></p>
      <div class="row2">
        <div class="field"><label for="gf-w">평일 몰입관 등원 시각</label><div class="input"><input type="time" id="gf-w" step="600" data-t10 value="${f.weekday}" required></div></div>
        <div class="field"><label for="gf-s">토요일 등원 시각</label><div class="input"><input type="time" id="gf-s" step="600" data-t10 value="${f.saturday}"></div></div>
      </div>
      <div class="field"><span class="lbl">이 기간 학원 일정</span>
        <div class="gf-opts" id="gf-c">
          <button type="button" data-v="학기">학기 때와 같음</button><button type="button" data-v="방학">방학 때와 같음</button><button type="button" data-v="">${has ? '지금 그대로' : '따로 입력'}</button></div></div>
      <p class="err" id="gf-e" role="alert"></p>
    </div>
    <div class="drawer-foot"><div class="spacer"></div>
      ${ask ? '<button type="button" class="btn btn-gray btn-sm" id="gf-later">나중에</button>' : '<button type="button" class="btn btn-gray btn-sm" data-close>취소</button>'}
      <button type="submit" class="btn btn-primary btn-sm">${arr.length ? '저장' : '제출'}</button></div>
  </form>`, 'center');
  const paint = () => { $$('#gf-c button', m).forEach((b) => b.classList.toggle('on', b.dataset.v === f.copy)); };
  $('#gf-c', m).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { f.copy = b.dataset.v; paint(); } });
  paint();
  $('#gf-later', m)?.addEventListener('click', () => { try { localStorage.setItem(laterKey(student.id), today()); } catch { /* 저장 못 해도 닫기 */ } m.close(); });
  $('#gf', m).addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#gf-e', m), w = $('#gf-w', m).value, s = $('#gf-s', m).value;
    if (!w) return (err.textContent = '평일 등원 시각을 넣어 주세요.');
    const btn = e.submitter || $('button[type=submit]', m); btn.disabled = true;
    try { await saveGapPlan(student.id, { weekday: w, saturday: s || null, copy: f.copy || null }); m.close(); toast(`${GAP_LABEL} 시간표를 ${arr.length ? '저장' : '제출'}했습니다`); onSaved?.(); }
    catch (x) { err.textContent = '저장 실패: ' + x.message; btn.disabled = false; }
  });
  return m;
}
