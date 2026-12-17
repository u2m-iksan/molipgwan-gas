// 선생님 알림 (상단 종 버튼): 학생 신청(결석 · 외출 · 코칭 변경) 승인 · 반려 + 학원 일정 변경 확인
import { $, esc, sheet, toast, X } from '../ui.js';
import { sb } from '../sb.js';
import { loadPending, loadRecentDecided, decide, undoDecide, reqWhen, wantSlot, isNotice } from '../data/requests.js';
import { loadOpenRequests, checkRequests, loadGapMissing, GAP_LABEL } from '../data/schedules.js';
import { loadLate } from '../data/overview.js';

const KP = { 결석: 'pill-red', 외출: 'pill-orange', '코칭 변경': 'pill-blue' };
const when = (t) => (!t ? '' : new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }));

// 처리할 것 개수 (신청 대기 + 확인 안 한 학원 일정 변경)
export async function countInbox() {
  const [a, b, c, d] = await Promise.all([loadPending().catch(() => []), loadOpenRequests().catch(() => []), loadLate().catch(() => []), loadGapMissing().catch(() => [])]);
  return a.length + b.length + c.length + d.length;
}

export function openInbox({ me, onChange } = {}) {
  const m = sheet(`<div class="modal modal-m ib" role="dialog" aria-label="알림">
    <div class="drawer-head"><h3>알림</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body" id="ib-b"><div class="empty">불러오는 중</div></div></div>`, 'center');
  const by = me?.name || '선생님';
  let names = new Map();

  async function draw() {
    let pend = [], done = [], acad = [], late = [], gapMiss = [];
    try {
      const [st, a, b, c] = await Promise.all([sb.from('students').select('id,name'), loadPending(), loadRecentDecided(3), loadOpenRequests()]);
      names = new Map((st.data || []).map((s) => [s.id, s.name])); pend = a; done = b; acad = c;
      late = await loadLate().catch(() => []);
      gapMiss = await loadGapMissing().catch(() => []);
    } catch (e) { $('#ib-b', m).innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    const nm = (id) => esc(names.get(id) || '');
    const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    const hmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    const dur = (n) => (n >= 60 ? `${Math.floor(n / 60)}시간${n % 60 ? ` ${n % 60}분` : ''}` : `${n}분`);
    $('#ib-b', m).innerHTML = `
      ${late.length ? `<section class="ib-sec"><h4>미등원 <span class="ib-n">${late.length}</span></h4>
        <ul class="ib-list">${late.map((s) => `<li><span class="pill pill-red">미등원</span>
          <div class="ib-t"><b>${esc(s.name)}</b><span>${hmm(s.exp)} 예정, ${dur(s.late)} 지남</span></div></li>`).join('')}</ul></section>` : ''}
      ${gapMiss.length ? `<section class="ib-sec"><h4>${GAP_LABEL} 시간표 미제출 <span class="ib-n">${gapMiss.length}</span></h4>
        <ul class="ib-list">${gapMiss.map((s) => `<li><span class="pill pill-gray">미제출</span>
          <div class="ib-t"><b>${esc(s.name)}</b><span>${esc(s.grade || '')} ${md(s.gap.start)} ~ ${md(s.gap.end)}</span></div>
          <a class="btn btn-sm btn-gray" href="#/students?open=${esc(s.id)}" data-close>열기</a></li>`).join('')}</ul></section>` : ''}
      <section class="ib-sec"><h4>학생 신청 ${pend.length ? `<span class="ib-n">${pend.length}</span>` : ''}</h4>
        <ul class="ib-list">${pend.map((r) => `<li data-rq="${esc(r.id)}"><span class="pill ${KP[r.kind] || 'pill-gray'}">${esc(r.kind)}</span>
          <div class="ib-t"><b>${nm(r.student_id)}</b><span>${esc(reqWhen(r))}${r.reason ? `, ${esc(r.reason)}` : ''}</span></div>
          <span class="ib-b">${isNotice(r) ? '<button type="button" class="btn btn-sm btn-gray" data-ok>확인</button>' : '<button type="button" class="btn btn-sm btn-gray" data-no>반려</button><button type="button" class="btn btn-sm btn-primary" data-ok>승인</button>'}</span></li>`).join('')
          || '<li class="ib-none">새 신청이 없습니다</li>'}
        ${done.map((r) => `<li class="done" data-rq="${esc(r.id)}"><span class="pill pill-gray">${esc(r.kind)}</span>
          <div class="ib-t"><b>${nm(r.student_id)}</b><span>${esc(reqWhen(r))}, <em class="${r.status === '승인' ? 'ok' : 'no'}">${isNotice(r) ? '확인함' : esc(r.status)}</em>${r.kind === '코칭 변경' && r.status === '승인' ? (wantSlot(r) ? ', 그 주 코칭을 옮겼어요' : ', 코칭 탭에서 옮겨 주세요') : ''}</span></div>
          ${isNotice(r) ? '' : '<button type="button" class="link-s" data-undo>되돌리기</button>'}</li>`).join('')}</ul></section>
      <section class="ib-sec"><h4>학원 일정 변경 ${acad.length ? `<span class="ib-n">${acad.length}</span>` : ''}${acad.length > 1 ? '<button type="button" class="link-s" id="ib-all">모두 확인</button>' : ''}</h4>
        <ul class="ib-list">${acad.map((r) => `<li data-ac="${esc(r.id)}"><span class="pill ${/취소|삭제/.test(r.action) ? 'pill-red' : r.action === '변경' || r.action === '휴강' ? 'pill-orange' : 'pill-blue'}">${esc(r.action)}</span>
          <div class="ib-t"><b>${nm(r.student_id)}</b><span>${esc(r.summary)}, ${when(r.created_at)}</span></div>
          <button type="button" class="btn btn-sm btn-gray" data-chk>확인</button></li>`).join('') || '<li class="ib-none">새 변경이 없습니다</li>'}</ul></section>`;
    const all = [...pend, ...done];
    $('#ib-b', m).querySelectorAll('[data-rq] button').forEach((b) => b.addEventListener('click', async () => {
      const r = all.find((x) => x.id === b.closest('[data-rq]').dataset.rq);
      b.disabled = true;
      try {
        if (b.dataset.undo !== undefined) await undoDecide(r);
        else await decide(r, b.dataset.ok !== undefined, by);
        toast(b.dataset.undo !== undefined ? '되돌렸습니다' : isNotice(r) ? '확인했습니다' : b.dataset.ok !== undefined ? '승인했습니다' : '반려했습니다');
        await draw(); onChange?.();
      } catch (ex) { toast('저장 실패: ' + ex.message); b.disabled = false; }
    }));
    const chk = async (ids) => { try { await checkRequests(ids, by); await draw(); onChange?.(); } catch (ex) { toast('저장 실패: ' + ex.message); } };
    $('#ib-b', m).querySelectorAll('[data-chk]').forEach((b) => b.addEventListener('click', () => chk([b.closest('[data-ac]').dataset.ac])));
    $('#ib-all', m)?.addEventListener('click', () => chk(acad.map((r) => r.id)));
  }
  draw();
}
