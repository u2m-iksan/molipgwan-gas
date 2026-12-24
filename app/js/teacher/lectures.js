// 상담 화면의 인강 관리 (따로 칸을 두지 않고 지난 계획 · 다음 계획 두 단 안에 들어감)
//  다음 계획: 과목 칩 옆의 인강 칩을 누르면 그 강좌가 계획 한 줄로 들어오고, 그 줄에서 '몇 강까지'나 번호를 눌러 고름
//  지난 계획: 지난번에 넣은 강의 번호가 그 항목 아래에 떠서, 들은 것을 눌러 표시 → 이행률이 자동으로 채워짐
import { $, $$, esc, sheet, toast, X } from '../ui.js';
import { today } from '../date.js';
import { SUBJECTS } from '../data/students.js';
import { loadLectures, saveLecture, saveLessons, removeLecture, lecState, lecProgress, lessonText, lecItemPrefix } from '../data/lectures.js';

const PLAY = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" style="flex:none"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
const PEN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>';
const MODES = [['plan', '계획'], ['done', '들음'], ['skip', '스킵']];
const WIN = 14;   // 번호판에 한 번에 보이는 강의 수 (전체 보기로 펼침)

// box = { list, mode: {id: 'plan'}, all: Set(전체 보기로 펼친 강좌) } — 상담 화면이 들고 있음
export async function loadLecBox(box, stu, scheduled) {
  if (box.list) return box;
  box.list = await loadLectures(stu.id); box.mode = {}; box.all = new Set(); box.stu = stu; box.on = scheduled;
  // 지난 상담에서 넣은 계획은 '지난 계획'으로 내려 둠 (들었는지 확인하고, 이번 계획은 새로 고름)
  for (const l of box.list) { const s = lecState(l); l._s = box.mid ? { ...s, last: s.plan_on && s.plan_on > scheduled ? s.last : s.plan, plan: [] } : s.plan_on && s.plan_on < scheduled ? { ...s, last: s.plan, plan: [] } : s; }
  return box;
}
export const lecOf = (box, item) => (box.list || []).find((l) => l.id === item._lec || (item.title || '').startsWith(lecItemPrefix(l))) || null;
const prog = (l) => lecProgress({ ...l, lessons: l._s });
const sub = (l) => [l.teacher, l.site].filter(Boolean).join(', ');

/* ---------- 다음 계획: 과목 칩 옆의 인강 칩 ---------- */
export function lecChips(box, taken) {
  const live = (box.list || []).filter((l) => l.status === '수강' && !taken.includes(l));
  return `${live.map((l) => `<button type="button" class="chip-t lc-chip" data-fx="lcc:${esc(l.id)}" data-lec-add="${esc(l.id)}">${PLAY}${esc(l.title)}<em>${prog(l).pct}%</em></button>`).join('')}
    <button type="button" class="chip-t" data-lec-new>+ 인강</button>`;
}

/* ---------- 다음 계획: 인강 한 줄 ---------- */
export function lecItem(box, l, k) {
  const s = l._s, p = prog(l), mode = box.mode[l.id] || 'plan', total = Number(l.total) || 0;
  const left = l.target_date ? Math.ceil((Date.parse(l.target_date) - Date.parse(today())) / 86400000) : null;
  const first = nextOf(l) || total;
  let from = Math.max(1, Math.min(first - 2, total - WIN + 1)), to = Math.min(total, from + WIN - 1);
  if (box.all.has(l.id)) { from = 1; to = total; }
  const cls = (n) => (s.skip.includes(n) ? 'skip' : s.done.includes(n) ? 'done' : s.plan.includes(n) ? 'plan' : '');
  const nums = []; for (let n = from; n <= to; n++) nums.push(n);
  return `<div class="cs-item lc-item" data-fx="li:${esc(l.id)}" data-k="${k}" data-lec="${esc(l.id)}">
    <div class="lc-top">
      <span class="cs-sub">${esc(l.subject_detail ? `${l.subject} ${l.subject_detail}` : l.subject || '기타')}</span>
      <span class="lc-name">${PLAY}<b>${esc(l.title)}</b><small>${esc(sub(l))}</small></span>
      <span class="lc-pct"><b>${p.pct}%</b><small>${p.done}/${p.total}강</small></span>
      <button type="button" class="icon-btn sm" data-lec-edit="${esc(l.id)}" aria-label="인강 수정" title="인강 수정">${PEN}</button>
      <button type="button" class="icon-btn sm" data-del-next="${k}" aria-label="삭제">${X}</button>
    </div>
    <span class="lc-bar"><i style="width:${p.pct}%"></i></span>
    <div class="lc-tools">
      <label class="lc-upto"><div class="input sm"><input inputmode="numeric" maxlength="3" data-lec-upto placeholder="${first}" aria-label="이번 주 몇 강까지"></div><span>강까지</span><button type="button" class="btn btn-gray btn-sm" data-lec-apply>듣기</button></label>
      <div class="lc-mode" role="group" aria-label="번호를 누르면">${MODES.map(([v, t]) => `<button type="button" data-lec-mode="${v}" data-fx="lm:${esc(l.id)}:${v}" data-fx-s="${mode === v ? 1 : 0}" data-fx-in="0" class="${mode === v ? 'on' : ''}">${t}</button>`).join('')}</div>
    </div>
    <div class="lc-grid">${nums.map((n) => `<button type="button" class="lc-n ${cls(n)}" data-fx="ln:${esc(l.id)}:${n}" data-fx-s="${cls(n)}" data-fx-in="0" data-lec-n="${n}">${n}</button>`).join('')}${total > WIN ? `<button type="button" class="lc-more" data-lec-all>${box.all.has(l.id) ? '접기' : `전체 ${total}강`}</button>` : ''}</div>
    <p class="lc-sum">${s.plan.length ? `<b>${esc(lessonText(s.plan))}</b><span>${s.plan.length}강</span>` : '<span>들을 강의를 골라 주세요</span>'}${l.target_date ? `<em${left < 0 ? ' class="late"' : ''}>목표 ${Number(l.target_date.slice(5, 7))}/${Number(l.target_date.slice(8, 10))}, ${left >= 0 ? `${left}일 남음` : `${-left}일 지남`}</em>` : ''}</p>
  </div>`;
}
// 아직 안 들은 첫 강
const nextOf = (l) => { const s = l._s; for (let n = 1; n <= (Number(l.total) || 0); n++) if (!s.done.includes(n) && !s.skip.includes(n)) return n; return 0; };

/* ---------- 지난 계획: 그 인강 항목 아래의 번호 (들은 것 표시) ---------- */
export function lecPrev(box, l) {
  const s = l._s; if (!s.last.length) return '';
  const got = s.last.filter((n) => s.done.includes(n)).length;
  return `<div class="lc-prev" data-fx="lp:${esc(l.id)}" data-lec="${esc(l.id)}"><span class="lc-prev-h">${PLAY}들은 강의 ${got}/${s.last.length}</span>
    <div class="lc-grid">${s.last.map((n) => `<button type="button" class="lc-n ${s.done.includes(n) ? 'done' : ''}" data-fx="lq:${esc(l.id)}:${n}" data-fx-s="${s.done.includes(n) ? 1 : 0}" data-fx-in="0" data-lec-prev="${n}">${n}</button>`).join('')}
      ${got < s.last.length ? '<button type="button" class="lc-more" data-lec-prevall>다 들음</button>' : ''}</div></div>`;
}
export const lecPrevRate = (l) => { const s = l._s; return s.last.length ? Math.round((s.last.filter((n) => s.done.includes(n)).length / s.last.length) * 100) : null; };

/* ---------- 이벤트 (상담 화면 전체에 한 번) ----------
   h.add(l): 인강 칩을 누름 · h.plan(l, old): 이번 계획이 바뀜 · h.prev(l): 지난 계획의 들음 표시가 바뀜 · h.redraw(): 모양만 바뀜 */
export function wireLec(body, box, h) {
  const persist = (l) => saveLessons(l.id, box.mid ? { ...lecState(l), done: l._s.done } : { ...l._s, plan_on: box.on }).catch((e) => toast('저장 실패: ' + e.message, 'bad'));
  const tog = (arr, n) => (arr.includes(n) ? arr.filter((x) => x !== n) : [...arr, n]);
  const find = (el) => box.list.find((l) => l.id === el.closest('[data-lec]')?.dataset.lec);
  const apply = (row) => {
    const l = find(row), s = l._s, inp = row.querySelector('[data-lec-upto]'), v = Number(inp.value); if (!v) return inp.focus();
    const to = Math.min(v, Number(l.total) || 0), add = [];
    for (let n = 1; n <= to; n++) if (!s.done.includes(n) && !s.skip.includes(n)) add.push(n);
    if (!add.length) return toast(`${to}강까지는 이미 다 들었습니다`);
    s.plan = add; persist(l); h.plan(l);
  };
  body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('[data-lec-upto]')) { e.preventDefault(); apply(e.target.closest('[data-lec]')); } });
  body.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset;
    if (d.lecNew != null) return openForm(null);
    if (d.lecAdd) return h.add(box.list.find((l) => l.id === d.lecAdd));
    if (d.lecEdit) return openForm(box.list.find((l) => l.id === d.lecEdit));
    const l = t.closest('[data-lec]') && find(t); if (!l) return;
    const s = l._s;
    if (d.lecMode) { box.mode[l.id] = d.lecMode; return h.redraw(); }
    if (d.lecAll != null) { box.all.has(l.id) ? box.all.delete(l.id) : box.all.add(l.id); return h.redraw(); }
    if (d.lecApply != null) return apply(t.closest('[data-lec]'));
    if (d.lecN) {
      const n = Number(d.lecN), mode = box.mode[l.id] || 'plan';
      if (mode === 'plan') { if (s.done.includes(n) || s.skip.includes(n)) return toast('이미 들었거나 스킵한 강의입니다'); s.plan = tog(s.plan, n); }
      if (mode === 'done') { s.done = tog(s.done, n); s.plan = s.plan.filter((x) => x !== n); s.skip = s.skip.filter((x) => x !== n); }
      if (mode === 'skip') { s.skip = tog(s.skip, n); s.plan = s.plan.filter((x) => x !== n); s.done = s.done.filter((x) => x !== n); }
      persist(l); return h.plan(l);
    }
    if (d.lecPrev) { s.done = tog(s.done, Number(d.lecPrev)); persist(l); return h.prev(l); }
    if (d.lecPrevall != null) { s.done = [...new Set([...s.done, ...s.last])]; persist(l); return h.prev(l); }
  });

  /* 등록 · 수정 */
  function openForm(l) {
    const f = l || { student_id: box.stu.id, subject: '수학', status: '수강' };
    const m = sheet(`<form class="modal modal-s" id="lf" novalidate role="dialog" aria-label="인강 ${l ? '수정' : '등록'}">
      <div class="drawer-head"><h3>인강 ${l ? '수정' : '등록'}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body">
        <div class="row2"><div class="field"><label for="lf-site">사이트</label><div class="input"><input id="lf-site" value="${esc(f.site || '')}" placeholder="예: 메가스터디" maxlength="20"></div></div>
          <div class="field"><label for="lf-tc">선생님</label><div class="input"><input id="lf-tc" value="${esc(f.teacher || '')}" placeholder="예: 현우진" maxlength="20"></div></div></div>
        <div class="row2"><div class="field"><label for="lf-sub">과목</label><div class="input"><select id="lf-sub">${SUBJECTS.map((x) => `<option${x === f.subject ? ' selected' : ''}>${x}</option>`).join('')}</select></div></div>
          <div class="field"><label for="lf-det">세부 과목</label><div class="input"><input id="lf-det" value="${esc(f.subject_detail || '')}" placeholder="예: 미적분" maxlength="20"></div></div></div>
        <div class="field"><label for="lf-title">강좌명</label><div class="input"><input id="lf-title" value="${esc(f.title || '')}" placeholder="예: 뉴런 미적분" maxlength="40" required></div></div>
        <div class="row2"><div class="field"><label for="lf-total">총 강수</label><div class="input"><input id="lf-total" inputmode="numeric" maxlength="3" value="${f.total || ''}" placeholder="예: 50" required></div></div>
          <div class="field"><label for="lf-goal">목표 완강</label><div class="input"><input type="date" id="lf-goal" value="${f.target_date || ''}"></div></div></div>
        ${l ? `<div class="field"><span class="lbl">상태</span><div class="gf-opts" id="lf-st">${['수강', '완강', '중단'].map((x) => `<button type="button" data-v="${x}" class="${f.status === x ? 'on' : ''}">${x}</button>`).join('')}</div></div>` : ''}
        <p class="err" id="lf-e" role="alert"></p>
      </div>
      <div class="drawer-foot">${l ? '<button type="button" class="btn btn-danger-text btn-sm" id="lf-del">삭제</button>' : ''}<div class="spacer"></div>
        <button type="button" class="btn btn-gray btn-sm" data-close>취소</button><button type="submit" class="btn btn-primary btn-sm">${l ? '저장' : '등록'}</button></div>
    </form>`, 'center');
    let status = f.status || '수강';
    $('#lf-st', m)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; status = b.dataset.v; $$('#lf-st button', m).forEach((x) => x.classList.toggle('on', x === b)); });
    $('#lf-del', m)?.addEventListener('click', async (e) => {
      const b = e.currentTarget; if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '삭제 확인'; return; }
      try { await removeLecture(l.id); l._s.plan = []; h.plan(l); box.list = box.list.filter((x) => x !== l); m.close(); h.redraw(); } catch (x) { toast('삭제 실패: ' + x.message, 'bad'); }
    });
    $('#lf', m).addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#lf-e', m), title = $('#lf-title', m).value.trim(), total = Number($('#lf-total', m).value);
      if (!title) return (err.textContent = '강좌명을 넣어 주세요.');
      if (!total || total < 1 || total > 300) return (err.textContent = '총 강수를 1~300 사이로 넣어 주세요.');
      const row = { ...f, site: $('#lf-site', m).value.trim(), teacher: $('#lf-tc', m).value.trim(), subject: $('#lf-sub', m).value, subject_detail: $('#lf-det', m).value.trim() || null, title, total, target_date: $('#lf-goal', m).value || null, status };
      const btn = e.submitter; if (btn) btn.disabled = true;
      try {
        const old = l ? { ...l } : null, { _s, ...plain } = row;
        const id = await saveLecture(plain);
        m.close();
        if (l) { Object.assign(l, row); if (status !== '수강') l._s.plan = []; h.plan(l, old); }
        else { const n = { ...row, id, lessons: {}, _s: { done: [], skip: [], plan: [], last: [], plan_on: null } }; box.list = [...box.list, n]; h.add(n); }
      } catch (x) { err.textContent = '저장 실패: ' + x.message; if (btn) btn.disabled = false; }
    });
  }
}
