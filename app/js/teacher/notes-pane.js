// 학생 창의 메모 탭: 입력칸 + 지금까지 쌓인 메모 (직접 쓴 메모는 크게, 연락 기록은 작고 옅게)
import { $, $$, esc, toast } from '../ui.js';
import { short } from '../date.js';
import { loadNotes, addNote, removeNote, isContact, contactText } from '../data/notes.js';
import { clearTraitNote } from '../data/students.js';

const UP = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 18V6M6.5 11.5L12 6l5.5 5.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const O = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';
const XI = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const when = (iso) => { const d = new Date(iso), k = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
  const ymd = `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`;
  return `${short(ymd)} ${String(k.getHours()).padStart(2, '0')}:${String(k.getMinutes()).padStart(2, '0')}`; };

// kind: 새로 쓰는 메모의 종류 ('미등원' = 미등원 목록에서 연 경우) · onCount(n): 탭의 숫자 갱신
export async function renderNotes(el, stu, { me, kind = '메모', onCount, onPinned } = {}) {
  el.innerHTML = `<div class="drawer-body nt">
    <form class="nt-box" id="nt-f"><textarea id="nt-t" rows="2" placeholder="메모를 적으세요" aria-label="메모"></textarea>
      <button type="submit" class="nt-send" aria-label="메모 저장">${UP}</button></form>
    <ul class="nt-list" id="nt-l"><li class="nt-none">불러오는 중</li></ul></div>`;
  const draw = async () => {
    let rows = [];
    try { rows = await loadNotes(stu.id); } catch (e) { $('#nt-l', el).innerHTML = `<li class="nt-none">불러오기 실패: ${esc(e.message)}</li>`; return; }
    onCount?.(rows.filter((n) => !isContact(n)).length);
    // 예전에 학생 정보에 적어 둔 지도 메모는 맨 위에 그대로 (지우면 사라짐)
    const pinned = stu.trait_note ? `<li class="nt-memo nt-pin" data-fx="nt:pin"><div class="nt-h"><b class="nt-d">지도 메모</b><span class="nt-w"></span><button type="button" class="link-s" data-pin-del>삭제</button></div><p>${esc(stu.trait_note)}</p></li>` : '';
    $('#nt-l', el).innerHTML = pinned + rows.map((n) => (isContact(n)
      ? `<li class="nt-auto ${n.result === 'o' ? 'ok' : 'no'}" data-fx="nt:${esc(n.id)}">${n.result === 'o' ? O : XI}<span class="nt-d">${when(n.created_at)}</span><span>${esc(contactText(n))}</span></li>`
      : `<li class="nt-memo" data-fx="nt:${esc(n.id)}"><div class="nt-h"><b class="nt-d">${when(n.created_at)}</b><span class="nt-k${n.kind === '미등원' ? ' red' : ''}">${esc(n.kind)}</span><span class="nt-w">${esc(n.author || '')}</span>
          <button type="button" class="link-s" data-del="${esc(n.id)}">삭제</button></div><p>${esc(n.body || '')}</p></li>`)).join('') || (pinned ? '' : '<li class="nt-none">아직 메모가 없습니다</li>');
    $('[data-pin-del]', el)?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '삭제 확인'; return; }
      try { await clearTraitNote(stu.id); stu.trait_note = null; onPinned?.(); draw(); } catch (x) { toast('삭제 실패: ' + x.message); }
    });
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', async () => {
      if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '삭제 확인'; return; }
      try { await removeNote(b.dataset.del); draw(); } catch (e) { toast('삭제 실패: ' + e.message); }
    }));
  };
  const ta = $('#nt-t', el);
  const save = async () => {
    const body = ta.value.trim(); if (!body) return ta.focus();
    try { await addNote({ student_id: stu.id, body, kind, author: me?.name }); ta.value = ''; draw(); }
    catch (e) { toast('저장 실패: ' + e.message); }
  };
  $('#nt-f', el).addEventListener('submit', (e) => { e.preventDefault(); save(); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } });   // Enter 저장 · Shift+Enter 줄바꿈
  await draw();
}
