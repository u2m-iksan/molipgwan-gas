// 학생: 이번 주 계획 바꾸기
//  선생님이 매일 있지 않아서 승인을 기다리지 않고 바로 적용 · 대신 바꾼 항목은 진행률 0%로 돌아가고 바뀐 내용이 선생님 알림에 남음
import { $, esc, sheet, toast, X } from '../ui.js';
import { sb } from '../sb.js';
import { today } from '../date.js';
import { SUBJECTS } from '../data/students.js';
import { saveProgress } from '../data/student.js';
import { addRequest } from '../data/requests.js';

const check = (r) => { if (r.error) throw r.error; return r.data; };

export function openPlanChange(student, { plan, items = [], onSaved }) {
  const rows = items.filter((i) => !i.academy).map((i) => ({ item: i, subject: i.subject, title: i.title, gone: false }));
  const subs = [...new Set([...items.map((i) => i.subject), ...SUBJECTS].filter(Boolean))];
  let armed = false;

  const m = sheet(`<div class="modal modal-m pc" role="dialog" aria-label="계획 바꾸기">
    <div class="drawer-head"><h3>계획 바꾸기</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body">
      <p class="pc-warn">바꾸면 바로 적용돼요. 바꾼 항목은 진행률이 0%로 돌아가고, 바뀐 내용은 선생님께 전달돼요.</p>
      <div class="pc-list" id="pc-list"></div>
      <button type="button" class="btn btn-gray btn-sm" id="pc-add">항목 추가</button>
      <label class="rq-l">바꾸는 이유<input id="pc-r" placeholder="예: 학교 수행평가가 겹쳤어요" maxlength="60"></label>
      <p class="err" id="pc-err" role="alert"></p>
      <button type="button" class="btn btn-primary btn-block" id="pc-go">계획 바꾸기</button>
    </div></div>`, 'center');

  const disarm = () => { armed = false; const b = $('#pc-go', m); if (b) b.textContent = '계획 바꾸기'; };
  function draw() {
    $('#pc-list', m).innerHTML = rows.map((r, k) => `<div class="pc-row${r.gone ? ' gone' : ''}" data-k="${k}">
      ${r.item ? `<span class="pc-sub">${esc(r.subject)}</span>` : `<select class="pc-sub" data-f="subject" aria-label="과목">${subs.map((s) => `<option${s === r.subject ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>`}
      <input data-f="title" value="${esc(r.title)}" placeholder="무엇을 얼마나" maxlength="60" aria-label="${esc(r.subject)} 계획"${r.gone ? ' disabled' : ''}>
      <button type="button" class="pc-x" data-x aria-label="${r.gone ? '다시 넣기' : '빼기'}">${r.gone ? '되살리기' : '빼기'}</button></div>`).join('')
      || '<p class="sub-s">바꿀 수 있는 항목이 없어요. 항목 추가로 새로 넣을 수 있어요.</p>';
  }
  draw();

  $('#pc-list', m).addEventListener('input', (e) => {
    const row = e.target.closest('[data-k]'); if (!row || !e.target.dataset.f) return;
    rows[Number(row.dataset.k)][e.target.dataset.f] = e.target.value; disarm();
  });
  $('#pc-list', m).addEventListener('click', (e) => {
    if (!e.target.closest('[data-x]')) return;
    const k = Number(e.target.closest('[data-k]').dataset.k);
    if (rows[k].item) rows[k].gone = !rows[k].gone; else rows.splice(k, 1);
    disarm(); draw();
  });
  $('#pc-add', m).addEventListener('click', () => { rows.push({ item: null, subject: subs[0] || '기타', title: '', gone: false }); disarm(); draw(); $('#pc-list', m).querySelector('.pc-row:last-child input')?.focus(); });
  $('#pc-r', m).addEventListener('input', disarm);

  $('#pc-go', m).addEventListener('click', async () => {
    const err = $('#pc-err', m), btn = $('#pc-go', m); err.textContent = '';
    const reason = $('#pc-r', m).value.trim();
    const edits = rows.filter((r) => r.item && !r.gone && r.title.trim() !== r.item.title);
    const outs = rows.filter((r) => r.item && r.gone);
    const adds = rows.filter((r) => !r.item);
    if (rows.some((r) => !r.gone && !r.title.trim())) return (err.textContent = '비어 있는 항목이 있어요.');
    if (!edits.length && !outs.length && !adds.length) return (err.textContent = '바뀐 내용이 없어요.');
    if (!reason) return (err.textContent = '바꾸는 이유를 적어 주세요.');
    if (!armed) { armed = true; btn.textContent = '한 번 더 누르면 바로 바뀌어요'; return; }
    btn.disabled = true;
    try {
      const log = [];
      for (const r of edits) {
        check(await sb.from('plan_items').update({ title: r.title.trim() }).eq('id', r.item.id));
        await saveProgress(r.item, 0);
        log.push(`${r.subject} ${r.item.title} → ${r.title.trim()}`);
      }
      for (const r of outs) { check(await sb.from('plan_items').delete().eq('id', r.item.id)); log.push(`${r.subject} ${r.item.title} 뺌`); }
      if (adds.length) {
        const base = items.reduce((a, i) => Math.max(a, i.sort_order ?? 0), 0);
        check(await sb.from('plan_items').insert(adds.map((r, k) => ({ plan_id: plan.id, student_id: student.id, subject: r.subject, subject_detail: null,
          title: r.title.trim(), detail: null, sort_order: base + 1 + k, source: '계획', academy: false }))));
        adds.forEach((r) => log.push(`${r.subject} ${r.title.trim()} 추가`));
      }
      // 선생님 알림에 남김 (확인용 · 이미 적용된 상태)
      await addRequest({ student_id: student.id, kind: '계획 변경', on_date: today(), reason, want: log.join(', ').slice(0, 300) }).catch(() => {});
      toast('계획을 바꿨어요. 선생님께 전달됐어요.');
      m.close(); onSaved?.();
    } catch (ex) { err.textContent = '저장 실패: ' + ex.message; btn.disabled = false; disarm(); }
  });
}
