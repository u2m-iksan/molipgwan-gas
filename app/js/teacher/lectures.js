// 상담 화면의 인강 관리
//  강좌를 누르면 강의 번호판이 펼쳐짐 → '몇 강까지'를 넣거나 번호를 눌러 이번 계획에 넣음 (스킵 · 들음도 번호를 눌러 표시)
//  이번 계획에 넣은 강의는 onPlan 으로 알려 다음 계획 항목에 자동으로 들어감
import { $, $$, esc, sheet, toast, X } from '../ui.js';
import { short, today } from '../date.js';
import { SUBJECTS } from '../data/students.js';
import { loadLectures, saveLecture, saveLessons, setLectureStatus, removeLecture, lecState, lecProgress, lessonText, lecName } from '../data/lectures.js';

const MODES = [['plan', '이번 계획'], ['done', '들음'], ['skip', '스킵']];

// box: 상담 화면이 들고 있는 상태 { list, open, mode } — 화면을 다시 그려도 펼친 강좌 · 고른 방식이 유지됨
export async function mountLectures(el, stu, scheduled, box, { onPlan } = {}) {
  if (!box.list) {
    el.innerHTML = '<div class="cs-empty">불러오는 중</div>';
    try { box.list = await loadLectures(stu.id); } catch (e) { el.innerHTML = `<div class="cs-empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    box.open = box.open || new Set(); box.mode = box.mode || {};
    // 지난 상담에서 넣은 계획은 '지난 계획'으로 내려 둠 (들었는지 확인하고, 이번 계획은 새로 고름)
    for (const l of box.list) { const s = lecState(l); l._s = s.plan_on && s.plan_on < scheduled ? { ...s, last: s.plan.filter((n) => !s.done.includes(n)), plan: [] } : { ...s, last: [] }; }
  }
  const stOf = (l) => l._s;
  const persist = async (l, tell = true) => {
    const s = stOf(l);
    try { await saveLessons(l.id, { ...s, plan_on: scheduled }); l.lessons = { done: s.done, skip: s.skip, plan: s.plan, plan_on: scheduled }; }
    catch (e) { toast('저장 실패: ' + e.message, 'bad'); }
    if (tell) onPlan?.(l, s.plan);
  };
  const draw = () => {
    const live = box.list.filter((l) => l.status === '수강'), rest = box.list.filter((l) => l.status !== '수강');
    el.innerHTML = `${live.map(card).join('') || '<div class="cs-empty">등록된 인강이 없습니다.</div>'}
      ${rest.length ? `<p class="lc-rest">${rest.map((l) => `<button type="button" class="link-s" data-edit="${esc(l.id)}">${esc(lecName(l))} ${esc(l.status)}</button>`).join('')}</p>` : ''}
      <button type="button" class="link-s cs-add" id="lc-add">+ 인강 등록</button>`;
    wire();
  };
  const card = (l) => {
    const s = stOf(l), p = lecProgress({ ...l, lessons: s }), open = box.open.has(l.id), mode = box.mode[l.id] || 'plan';
    const left = l.target_date ? Math.ceil((Date.parse(l.target_date) - Date.parse(today())) / 86400000) : null;
    const cls = (n) => (s.skip.includes(n) ? 'skip' : s.done.includes(n) ? 'done' : s.plan.includes(n) ? 'plan' : s.last.includes(n) ? 'last' : '');
    return `<div class="lc${open ? ' open' : ''}" data-id="${esc(l.id)}">
      <button type="button" class="lc-h" data-toggle aria-expanded="${open}">
        <span class="lc-t"><b>${esc(l.title)}</b><small>${esc([l.subject_detail || l.subject, l.teacher, l.site].filter(Boolean).join(', '))}</small></span>
        <span class="lc-p"><b>${p.pct}%</b><small>${p.done}/${p.total}강</small></span>
        <span class="lc-bar"><i style="width:${p.pct}%"></i></span>
        <span class="lc-m">${s.plan.length ? `<em class="on">이번 계획 ${esc(lessonText(s.plan))}</em>` : '<em>이번 계획 없음</em>'}${l.target_date ? `<em${left != null && left < 0 ? ' class="late"' : ''}>목표 ${short(l.target_date).replace(/\\(.\\)/, '')}${left != null ? (left >= 0 ? `, ${left}일 남음` : `, ${-left}일 지남`) : ''}</em>` : ''}</span>
      </button>
      ${open ? `<div class="lc-b">
        ${s.last.length ? `<div class="lc-last"><span>지난 계획 <b>${esc(lessonText(s.last))}</b></span><button type="button" class="btn btn-gray btn-sm" data-lastdone>다 들음</button></div>` : ''}
        <div class="lc-tools">
          <label class="lc-upto"><span>이번 주</span><div class="input sm"><input inputmode="numeric" maxlength="3" data-upto placeholder="${nextOf(l) || ''}"></div><span>강까지</span><button type="button" class="btn btn-gray btn-sm" data-apply>넣기</button></label>
          <div class="lc-mode" role="group" aria-label="번호를 누르면">${MODES.map(([v, t]) => `<button type="button" data-mode="${v}" class="${mode === v ? 'on' : ''}">${t}</button>`).join('')}</div>
          <button type="button" class="link-s" data-edit="${esc(l.id)}">수정</button>
        </div>
        <div class="lc-grid">${Array.from({ length: Number(l.total) || 0 }, (_, i) => `<button type="button" class="lc-n ${cls(i + 1)}" data-n="${i + 1}">${i + 1}</button>`).join('')}</div>
      </div>` : ''}</div>`;
  };
  // 아직 안 들은 첫 강
  const nextOf = (l) => { const s = stOf(l); for (let n = 1; n <= (Number(l.total) || 0); n++) if (!s.done.includes(n) && !s.skip.includes(n)) return n; return 0; };
  const wire = () => {
    $('#lc-add', el).addEventListener('click', () => openForm(null));
    $$('[data-edit]', el).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openForm(box.list.find((l) => l.id === b.dataset.edit)); }));
    $$('.lc', el).forEach((c) => {
      const l = box.list.find((x) => x.id === c.dataset.id), s = stOf(l);
      $('[data-toggle]', c).addEventListener('click', () => { box.open.has(l.id) ? box.open.delete(l.id) : box.open.add(l.id); draw(); });
      if (!box.open.has(l.id)) return;
      $$('[data-mode]', c).forEach((b) => b.addEventListener('click', () => { box.mode[l.id] = b.dataset.mode; draw(); }));
      const tog = (arr, n) => (arr.includes(n) ? arr.filter((x) => x !== n) : [...arr, n]);
      $('.lc-grid', c).addEventListener('click', (e) => {
        const b = e.target.closest('[data-n]'); if (!b) return;
        const n = Number(b.dataset.n), mode = box.mode[l.id] || 'plan';
        if (mode === 'plan') { if (s.done.includes(n) || s.skip.includes(n)) return toast('이미 들었거나 스킵한 강의입니다'); s.plan = tog(s.plan, n); }
        if (mode === 'done') { s.done = tog(s.done, n); s.plan = s.plan.filter((x) => x !== n); s.last = s.last.filter((x) => x !== n); s.skip = s.skip.filter((x) => x !== n); }
        if (mode === 'skip') { s.skip = tog(s.skip, n); s.plan = s.plan.filter((x) => x !== n); s.done = s.done.filter((x) => x !== n); s.last = s.last.filter((x) => x !== n); }
        draw(); persist(l);
      });
      const apply = () => {
        const v = Number($('[data-upto]', c).value); if (!v) return $('[data-upto]', c).focus();
        const to = Math.min(v, Number(l.total) || 0), add = [];
        for (let n = 1; n <= to; n++) if (!s.done.includes(n) && !s.skip.includes(n)) add.push(n);
        if (!add.length) return toast(`${to}강까지는 이미 다 들었습니다`);
        s.plan = add; draw(); persist(l);
      };
      $('[data-apply]', c).addEventListener('click', apply);
      $('[data-upto]', c).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
      $('[data-lastdone]', c)?.addEventListener('click', () => { s.done = [...new Set([...s.done, ...s.last])]; s.last = []; draw(); persist(l); });
    });
  };

  /* ---------- 등록 · 수정 ---------- */
  function openForm(l) {
    const f = l || { student_id: stu.id, subject: '수학', status: '수강' };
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
      try { await removeLecture(l.id); box.list = box.list.filter((x) => x !== l); onPlan?.(l, []); m.close(); draw(); } catch (x) { toast('삭제 실패: ' + x.message, 'bad'); }
    });
    $('#lf', m).addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#lf-e', m), title = $('#lf-title', m).value.trim(), total = Number($('#lf-total', m).value);
      if (!title) return (err.textContent = '강좌명을 넣어 주세요.');
      if (!total || total < 1 || total > 300) return (err.textContent = '총 강수를 1~300 사이로 넣어 주세요.');
      const row = { ...f, site: $('#lf-site', m).value, teacher: $('#lf-tc', m).value, subject: $('#lf-sub', m).value, subject_detail: $('#lf-det', m).value, title, total, target_date: $('#lf-goal', m).value || null, status };
      const btn = e.submitter; if (btn) btn.disabled = true;
      try {
        const old = l ? { ...l } : null;
        const id = await saveLecture(row);
        if (l) { Object.assign(l, row, { subject_detail: row.subject_detail.trim() || null }); if (old.status !== status && status !== '수강') l._s.plan = []; onPlan?.(l, l.status === '수강' ? l._s.plan : [], old); }
        else { box.list = [...box.list, { ...row, id, lessons: {}, _s: { done: [], skip: [], plan: [], last: [], plan_on: null } }]; box.open.add(id); }
        m.close(); draw();
      } catch (x) { err.textContent = '저장 실패: ' + x.message; if (btn) btn.disabled = false; }
    });
  }
  draw();
}
