// 선생님 · 학생 관리: 목록 / 등록·수정(오른쪽 패널) / 기존 시트에서 가져오기
import { sb } from '../sb.js';
import { studentDevices, kickDevice } from '../device.js';
import { $, $$, esc, toast, sheet, X } from '../ui.js';
import {
  GRADES, STATUSES, SUBJECTS, TRAITS, digits, fmtPhone, validPhone,
  loadStudents, createStudent, updateStudent, deleteStudent, parseSheet, setStatus,
} from '../data/students.js';
import { renderScheduleEditor, openSide } from './schedule-editor.js';
import { renderNotes } from './notes-pane.js';
import { loadNoteSummary } from '../data/notes.js';
import { mountSchoolPicker } from '../views/school-picker.js';
import { addCustomSchool, schoolKey } from '../data/school-sync.js';
import { seatPlan, loadCapacity, saveCapacity, loadWaitlist, addWait, updateWait, removeWait, reorder, enrollDue, futureId, withSchedule, findStudent, lacks, splitName } from '../data/waitlist.js';
import { today, short } from '../date.js';

const STATUS_PILL = { 재원: 'pill-green', 휴원: 'pill-orange', 퇴원: 'pill-gray' };

export async function renderStudents(body, { me } = {}) {
  const state = { list: [], status: '재원', level: '전체', q: '', sort: 'name', cap: 11, wl: null };

  body.innerHTML = `
    <div class="t-head">
      <h2>전체 학생 <span class="count" id="cnt"></span></h2>
      <div class="spacer"></div>
      <button type="button" class="btn btn-gray btn-sm" id="imp">가져오기</button>
      <button type="button" class="btn btn-primary btn-sm" id="add">학생 등록</button>
    </div>
    <div class="wl-sum" id="wl-sum"></div>
    <div class="t-tools">
      <div class="seg" id="segStatus">${['재원', '휴원', '전체', '대기'].map((s) => `<button type="button" data-v="${s}"${s === '대기' ? ' hidden' : ''}>${s}</button>`).join('')}</div>
      <div class="seg" id="segLevel">${['전체', '중등', '고등'].map((s) => `<button type="button" data-v="${s}">${s}</button>`).join('')}</div>
            <div class="seg" id="segSort" hidden></div>
      <div class="search"><input id="q" type="search" placeholder="이름, 학교, 번호 검색" aria-label="검색"></div>
    </div>
    <div class="card table-card"><div class="table-wrap" id="tbl"><div class="empty">불러오는 중</div></div></div>
    <div class="st-out" id="st-out" hidden></div>`;

  const seg = (id, key) => {
    const el = $(id);
    const paint = () => $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === state[key]));
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state[key] = b.dataset.v; paint(); draw(); });
    paint();
  };
  seg('#segStatus', 'status');
  seg('#segLevel', 'level');
  seg('#segSort', 'sort');
  $('#q').addEventListener('input', (e) => { state.q = e.target.value.trim(); draw(); });
  $('#add').addEventListener('click', () => (state.status === '대기' ? openWait(null) : openEditor(null)));
  $('#imp').addEventListener('click', openImport);

  async function reload() {
    const up = await enrollDue().catch(() => []);   // 오늘이 등원 예정일인 대기 학생 → 명단에
    if (up.length) toast(`${up.join(', ')} 학생 명단에 올라갔습니다`);
    try { [state.list, state.wl, state.cap, state.notes] = await Promise.all([loadStudents(), loadWaitlist(), loadCapacity().catch(() => 11), loadNoteSummary().then((x) => x.count).catch(() => new Map())]);
      state.wlSched = state.wl ? await withSchedule(state.wl.soon.map((w) => futureId(w, state.list))).catch(() => new Set()) : new Set();
      // 퇴원 예정일이 된 학생은 자동으로 퇴원
      for (const s of state.list.filter((x) => x.leave_on && x.leave_on <= today() && x.status !== '퇴원')) { try { await setStatus(s.id, '퇴원'); s.status = '퇴원'; } catch { /* 다음에 다시 */ } }
      draw(); }
    catch (e) { $('#tbl').innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; }
  }

  function filtered() {
    const q = state.q, qd = digits(q);
    return state.list.filter((s) =>
      s.status !== '퇴원' && (state.status === '전체' || s.status === state.status) &&
      (state.level === '전체' || s.grade.startsWith(state.level === '중등' ? '중' : '고')) &&
      (!q || s.name.includes(q) || (s.school || '').includes(q) || (s.seat_no || '') === q ||
        (qd.length >= 3 && (digits(s.parent_phone).includes(qd) || digits(s.student_phone).includes(qd)))));
  }

  const bySeat = (a, b) => {
    if (!a.seat_no !== !b.seat_no) return a.seat_no ? -1 : 1;
    return String(a.seat_no || '').localeCompare(String(b.seat_no || ''), 'ko', { numeric: true }) || a.name.localeCompare(b.name, 'ko');
  };

  /* ---------- 정원, 대기 요약 ---------- */
  function paintSum() {
    const wl = state.wl, act = state.list.filter((x) => x.status === '재원'), active = act.length;
    const seat = seatPlan(state.cap, act, (wl?.soon || []).filter((w) => findStudent(w, state.list)?.status !== '재원')), { free, soon, out } = seat;
    const note = seat.over ? `<i class="no">${short(seat.over.on)} ${seat.over.n}석 초과</i>` : free > 0 && seat.from ? `<i>${short(seat.from)}부터</i>` : '';
    const next = wl?.open[0];
    const wbtn = $('#segStatus [data-v="대기"]');
    wbtn.hidden = !wl; if (wl) wbtn.textContent = `대기 ${wl.open.length}`;
    $('#add').textContent = state.status === '대기' ? '대기 등록' : '학생 등록';
    $('#imp').hidden = state.status === '대기';
    $('#wl-sum').innerHTML = `
      <button type="button" class="wl-c" id="wl-cap" title="정원 바꾸기"><span>정원</span><b>${state.cap}<i>석</i></b></button>
      <div class="wl-c"><span>재원</span><b>${active}<i>명${soon ? ` + 예정 ${soon}` : ''}${out ? ` - 퇴원 ${out}` : ''}</i></b></div>
      <div class="wl-c${free > 0 ? ' ok' : free < 0 ? ' over' : ''}"><span>${free < 0 ? '정원 초과' : '빈자리'}</span><b>${Math.abs(free)}<i>석</i>${note}</b></div>
      ${wl ? `<button type="button" class="wl-c" data-go-wait><span>대기</span><b>${wl.open.length}<i>명</i></b></button>
      <button type="button" class="wl-c wl-next${next && free > 0 ? ' call' : ''}" data-go-wait><span>${next && free > 0 ? '연락할 차례' : '다음 대기'}</span><b class="nm">${next ? esc(next.name) : '-'}${next?.grade ? `<i>${esc(next.grade)}</i>` : ''}</b></button>` : ''}`;
  }
  $('#wl-sum').addEventListener('click', async (e) => {
    if (e.target.closest('[data-go-wait]')) { state.status = '대기'; $$('#segStatus button').forEach((b) => b.classList.toggle('on', b.dataset.v === '대기')); draw(); return; }
    if (!e.target.closest('#wl-cap')) return;
    const v = prompt('몰입관 정원(총 좌석 수)', String(state.cap));
    const n = Number(v);
    if (!v || !Number.isInteger(n) || n < 1 || n > 200) return;
    try { await saveCapacity(n); state.cap = n; paintSum(); toast(`정원 ${n}석`); } catch (ex) { toast('저장 실패: ' + ex.message, 'bad'); }
  });

  /* ---------- 대기자 목록 ---------- */
  let pastOpen = false;
  const CHEV_D = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  function drawWait() {
    const q = state.q, qd = digits(q), wl = state.wl;
    const hit = (x) => (state.level === '전체' || (x.grade || '').startsWith(state.level === '중등' ? '중' : '고')) &&
      (!q || x.name.includes(q) || (x.school || '').includes(q) || (qd.length >= 3 && (digits(x.parent_phone).includes(qd) || digits(x.student_phone).includes(qd))));
    const open = wl.open.filter(hit), soon = wl.soon.filter(hit), past = wl.past.filter(hit);
    const nameOf = (x) => { const n = splitName(x.name); return `<b>${esc(n.name)}</b>${n.math ? ' <span class="st-non" title="수학학원 비재원생">비</span>' : ''}`; };
    const line = (x, right) => `<li data-wid="${esc(x.id)}" data-fx="wl:${esc(x.id)}"><button type="button" class="st-out-n" data-open>${nameOf(x)}<span>${esc([x.grade, x.school].filter(Boolean).join(', '))}</span></button>${right}</li>`;
    const btn = (k, t, cls = 'btn-gray') => `<button type="button" class="btn ${cls} btn-sm" data-w="${k}">${t}</button>`;
    const row = (x, k) => `<tr data-wid="${esc(x.id)}" tabindex="0" data-fx="wl:${esc(x.id)}">
      <td><span class="wl-no"><b>${k + 1}</b>${!q ? `<span class="wl-mv"><button type="button" data-mv="-1" aria-label="위로"${k ? '' : ' disabled'}>▲</button><button type="button" data-mv="1" aria-label="아래로"${k < open.length - 1 ? '' : ' disabled'}>▼</button></span>` : ''}</span></td>
      <td>${nameOf(x)}</td>
      <td>${esc(x.grade || '')}</td>
      <td class="m-hide">${esc(x.school || '')}</td>
      <td class="m-hide">${esc(x.parent_phone || '')}</td>
      <td class="sub m-hide">${short(x.applied_on)}</td>
      <td class="wl-start m-hide">${x.start_on ? esc(short(x.start_on)) : ''}</td>
      <td class="sub m-hide wl-memo" title="${esc(x.memo || '')}">${esc(x.memo || '')}</td>
      <td class="wl-act"><span><button type="button" class="wl-call${x.status === '연락함' ? ' on' : ''}" data-w="call" data-fx="wc:${esc(x.id)}" data-fx-s="${x.status === '연락함' ? 1 : ''}" data-fx-in="0" aria-pressed="${x.status === '연락함'}">연락함</button>${btn('reg', '등록', 'btn-primary')}${btn('quit', '포기')}</span></td>
    </tr>`;
    $('#tbl').innerHTML = (soon.length ? `<div class="st-out wl-soon"><h4>등원 예정 <b>${soon.length}명</b></h4><ul>${soon.map((x) => { const no = lacks(x);
      return line(x, `<span class="wl-when${no.length ? ' no' : ''}">${no.length ? `${no.join(', ')} 입력 필요` : `${short(x.start_on)} 등원 예정`}</span>${btn('sched', state.wlSched?.has(futureId(x, state.list)) ? '일정' : '일정 넣기', state.wlSched?.has(futureId(x, state.list)) ? 'btn-gray' : 'btn-primary')}${btn('reg', no.length ? '입력' : '날짜 변경')}${btn('back', '대기로')}`); }).join('')}</ul></div>` : '')
      + (open.length ? `<table class="tbl wl-tbl"><thead><tr><th>순번</th><th>이름</th><th>학년</th><th class="m-hide">학교</th><th class="m-hide">학부모 번호</th><th class="m-hide">신청일</th><th class="m-hide">희망 시작</th><th class="m-hide">메모</th><th></th></tr></thead><tbody>${open.map(row).join('')}</tbody></table>`
        : `<div class="empty">${wl.open.length ? '조건에 맞는 대기자가 없습니다.' : '<b>대기자가 없습니다</b>오른쪽 위 [대기 등록]으로 추가하세요.'}</div>`)
      + (past.length ? `<div class="st-out wl-past"><button type="button" class="st-out-h" id="wl-past-h" aria-expanded="${pastOpen}">지난 대기 <b>${past.length}명</b>${CHEV_D}</button>
        <div class="st-out-b${pastOpen ? '' : ' shut'}"><div class="st-out-in"><ul>${past.map((x) => { const s = x.status === '등록' && findStudent(x, state.list);
    return line(x, x.status !== '등록' ? `<span class="st-out-d">포기</span>${btn('back', '다시 대기')}` : s ? `<span class="wl-when ok">명단에 있음${s.status === '재원' ? '' : `, ${esc(s.status)}`}</span>`
      : `<span class="wl-when no">명단에 없음</span>${btn('reg', '등록', 'btn-primary')}${btn('back', '다시 대기')}`); }).join('')}</ul></div></div></div>` : '');
    $('#wl-past-h')?.addEventListener('click', (e) => { pastOpen = !pastOpen; $('.wl-past .st-out-b').classList.toggle('shut', !pastOpen); e.currentTarget.setAttribute('aria-expanded', String(pastOpen)); });
    $$('#tbl [data-wid]').forEach((el) => {
      const x = [...wl.open, ...wl.soon, ...wl.past].find((w) => w.id === el.dataset.wid);
      el.addEventListener('click', async (e) => {
        const mv = e.target.closest('[data-mv]');
        if (mv) {
          const ids = wl.open.map((w) => w.id), i = ids.indexOf(x.id), j = i + Number(mv.dataset.mv);
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          wl.open = ids.map((id) => wl.open.find((w) => w.id === id)); wl.open.forEach((w, n) => { w.position = n + 1; });
          draw();
          try { await reorder(ids); } catch (ex) { toast('순번 저장 실패: ' + ex.message, 'bad'); reload(); }
          return;
        }
        const w = e.target.closest('[data-w]');
        if (!w) { if (el.tagName === 'TR' || e.target.closest('[data-open]')) openWait(x); return; }
        const k = w.dataset.w;
        if (k === 'reg') return openReg(x);
        if (k === 'sched') return openSched(x);
        w.disabled = true;
        try {
          if (k === 'call') await updateWait(x.id, { status: x.status === '연락함' ? '대기' : '연락함' });
          if (k === 'quit') { await updateWait(x.id, { status: '포기' }); toast(`${x.name} 지난 대기로 옮겼습니다`); }
          if (k === 'back') { await updateWait(x.id, { status: '대기', student_id: null }); toast(`${x.name} 다시 대기`); }
          reload();
        } catch (ex) { w.disabled = false; toast('저장 실패: ' + ex.message, 'bad'); }
      });
      if (el.tagName === 'TR') el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) openWait(x); });
    });
  }

  // 등원 예정 학생의 일정 미리 넣기 (재원생과 같은 시간표 편집). 그날 명단에 올라가면 그대로 이어짐
  function openSched(w) {
    const { name } = splitName(w.name), stu = { ...w, name, id: futureId(w, state.list) };
    const panel = sheet(`<div class="modal modal-lg" role="dialog" aria-label="${esc(name)} 일정">
      <div class="drawer-head"><h3>${esc(name)} <span class="h-sub">${esc([w.grade, `${short(w.start_on)} 등원 예정`].filter(Boolean).join(', '))}</span></h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="pane" id="sched"></div></div>`, 'center');
    openSide(stu.id);
    renderScheduleEditor($('#sched', panel), stu, { canCoach: true });
    const wait = setInterval(() => { if (!panel.isConnected) { clearInterval(wait); if ($('#tbl')) reload(); } }, 300);   // 닫으면 목록 새로
  }

  // 등록: 등원 예정일만 정하면 끝 (학년 · 학부모 번호가 비어 있으면 그것만 더). 그날 자동으로 명단에 올라감
  function openReg(w) {
    const no = lacks(w), f = { grade: w.grade || '' }, same = !findStudent(w, state.list) && state.list.find((s) => s.name.trim() === splitName(w.name).name);
    const panel = sheet(`<div class="modal modal-s" role="dialog" aria-label="등록">
      <div class="drawer-head"><h3>${esc(splitName(w.name).name)} <span class="h-sub">등록</span></h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body">
        <div class="field"><label for="r-on">등원 예정일</label><div class="input"><input type="date" id="r-on" value="${esc(w.start_on && w.start_on >= today() ? w.start_on : today())}" min="${today()}"></div></div>
        ${no.includes('학년') ? `<div class="field"><span class="lbl">학년</span><div class="seg seg-wide" id="r-g">${GRADES.map((g) => `<button type="button" data-v="${g}">${g}</button>`).join('')}</div></div>` : ''}
        ${no.includes('학부모 번호') ? `<div class="field"><label for="r-pp">학부모 휴대폰</label><div class="input"><input id="r-pp" inputmode="tel" value="${esc(w.parent_phone || '')}"></div></div>` : ''}
        ${same ? `<p class="desc-s">명단에 이름이 같은 학생이 있습니다 (${esc([same.grade, same.parent_phone].filter(Boolean).join(', '))}). 같은 학생이면 등록하지 마세요.</p>` : ''}
        <p class="err" id="r-err" role="alert"></p>
      </div>
      <div class="drawer-foot"><div class="spacer"></div><button type="button" class="btn btn-gray btn-sm" data-close>취소</button><button type="button" class="btn btn-primary btn-sm" id="r-go">등록</button></div></div>`, 'center');
    $('#r-g', panel)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; f.grade = b.dataset.v; $$('#r-g button', panel).forEach((x) => x.classList.toggle('on', x === b)); });
    $('#r-go', panel).addEventListener('click', async (e) => {
      const err = $('#r-err', panel), on = $('#r-on', panel).value, pp = $('#r-pp', panel) ? fmtPhone($('#r-pp', panel).value) : w.parent_phone;
      if (!on) return (err.textContent = '등원 예정일을 입력하세요.');
      if (on < today()) return (err.textContent = '오늘 이후 날짜를 고르세요.');
      if (!f.grade) return (err.textContent = '학년을 선택하세요.');
      if (!validPhone(pp)) return (err.textContent = '학부모 휴대폰 번호를 확인하세요.');
      const b = e.currentTarget; b.disabled = true;
      try {
        await updateWait(w.id, { status: '등록', start_on: on, student_id: null, grade: f.grade, parent_phone: pp });
        panel.close(); if (on > today()) toast(`${splitName(w.name).name} ${short(on)} 등원 예정`);
        reload();
      } catch (ex) { err.textContent = '저장 실패: ' + ex.message; b.disabled = false; }
    });
  }

  function openWait(w) {
    const f = w ? { ...w } : { name: '', grade: '', school: '', student_phone: '', parent_phone: '', applied_on: today(), status: '대기', memo: '' };
    const isOpen = w && state.wl.open.includes(w), isSoonW = w && state.wl.soon.includes(w);
    const panel = sheet(`
      <div class="modal modal-m" role="dialog" aria-label="${w ? esc(w.name) : '대기 등록'}">
        <div class="drawer-head"><h3>${w ? `${esc(w.name)} <span class="h-sub">${isOpen ? `대기 ${state.wl.open.indexOf(w) + 1}순위` : isSoonW ? `${short(w.start_on)} 등원 예정` : '지난 대기'}</span>` : '대기 등록'}</h3>
          <button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
        <div class="drawer-body">
          <div class="row2">
            <div class="field"><label for="w-name">학생 이름</label><div class="input"><input id="w-name" value="${esc(f.name)}" autocomplete="off"></div></div>
            <div class="field"><span class="lbl">학년</span><div class="seg seg-wide" id="w-grade">${GRADES.map((g) => `<button type="button" data-v="${g}">${g}</button>`).join('')}</div></div>
          </div>
          <div class="row2">
            <div class="field"><label for="w-date">신청일</label><div class="input"><input type="date" id="w-date" value="${esc(f.applied_on)}"></div></div>
            <div class="field"${w && !isOpen ? ' hidden' : ''}><label for="w-start">희망 시작일 <span class="opt">선택</span></label><div class="input"><input type="date" id="w-start" value="${esc(f.start_on || '')}"></div></div>
          </div>
          <div class="field"><label for="w-school">학교</label><div class="input"><input id="w-school" value="${esc(f.school || '')}" autocomplete="off"></div></div>
          <div class="row2">
            <div class="field"><label for="w-pp">학부모 연락처</label><div class="input"><input id="w-pp" inputmode="tel" value="${esc(f.parent_phone || '')}"></div></div>
            <div class="field"><label for="w-sp">학생 연락처 <span class="opt">선택</span></label><div class="input"><input id="w-sp" inputmode="tel" value="${esc(f.student_phone || '')}"></div></div>
          </div>
          <div class="field"><label for="w-memo">메모 <span class="opt">연락 기록 등</span></label><textarea id="w-memo" class="textarea" rows="3">${esc(f.memo || '')}</textarea></div>
          <p class="err" id="w-err"></p>
        </div>
        <div class="drawer-foot">
          ${w ? '<button type="button" class="btn btn-gray" id="w-del">삭제</button>' : ''}
          <div class="spacer"></div>
          <button type="button" class="btn btn-primary" id="w-save">${w ? '저장' : '대기 등록'}</button>
        </div>
      </div>`, 'center');
    mountSchoolPicker($('#w-school', panel));
    const gr = $('#w-grade', panel), paintG = () => $$('button', gr).forEach((b) => b.classList.toggle('on', b.dataset.v === f.grade));
    gr.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; f.grade = b.dataset.v; paintG(); });
    paintG();
    $('#w-save', panel).addEventListener('click', async (e) => {
      const err = $('#w-err', panel), v = (id) => $(id, panel).value.trim();
      const data = { name: v('#w-name'), grade: f.grade || null, school: v('#w-school') || null, parent_phone: fmtPhone(v('#w-pp')) || null, student_phone: fmtPhone(v('#w-sp')) || null,
        applied_on: v('#w-date') || today(), memo: v('#w-memo') || null };
      // 희망 시작일은 대기 중일 때만 고침 (등원 예정은 [날짜 변경]으로, 지난 대기는 자동으로 올라가지 않게 그대로 둠)
      if (!w || isOpen) data.start_on = v('#w-start') || null;
      if (!data.name) return (err.textContent = '이름을 입력하세요.');
      if (data.parent_phone && !validPhone(data.parent_phone)) return (err.textContent = '학부모 연락처를 확인하세요.');
      if (data.student_phone && !validPhone(data.student_phone)) return (err.textContent = '학생 연락처를 확인하세요.');
      const btn = e.currentTarget; btn.disabled = true;
      try {
        if (w) await updateWait(w.id, data);
        else await addWait({ ...data, status: '대기' }, (state.wl.open.at(-1)?.position || state.wl.open.length) + 1);
        panel.close(); toast(w ? '저장되었습니다' : `${data.name} 대기 ${state.wl.open.length + 1}순위로 등록`); reload();
      } catch (ex) { err.textContent = '저장 실패: ' + ex.message; btn.disabled = false; }
    });
    $('#w-del', panel)?.addEventListener('click', async () => {
      if (!confirm(`${w.name} 대기 기록을 삭제할까요? 되돌릴 수 없습니다.`)) return;
      try { await removeWait(w.id); panel.close(); toast('삭제되었습니다'); reload(); } catch (ex) { toast('삭제 실패: ' + ex.message, 'bad'); }
    });
    if (!w) setTimeout(() => $('#w-name', panel).focus(), 50);
  }

  const IC_MEMO = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 5h14v10H9l-4 4V5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  // 메모 수 = 쌓인 메모 + 예전 지도 메모(있으면 1)
  const noteN = (s) => (state.notes?.get(s.id) || 0) + (s.trait_note ? 1 : 0);
  /* ---------- 퇴원생 보관함 (목록 아래, 눌러서 펼침) ---------- */
  let outOpen = false;
  function drawOut() {
    const box = $('#st-out'), q = state.q;
    const out = state.list.filter((s) => s.status === '퇴원' && (!q || s.name.includes(q) || (s.school || '').includes(q))).sort((a, b) => (b.leave_on || '').localeCompare(a.leave_on || '') || a.name.localeCompare(b.name, 'ko'));
    box.hidden = state.status === '대기' || !out.length;
    if (box.hidden) return;
    box.innerHTML = `<button type="button" class="st-out-h" id="st-out-h" aria-expanded="${outOpen}">퇴원생 <b>${out.length}명</b><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="st-out-b${outOpen ? '' : ' shut'}"><div class="st-out-in"><ul>${out.map((s) => `<li data-id="${esc(s.id)}"><button type="button" class="st-out-n" data-open><b>${esc(s.name)}</b><span>${esc([s.grade, s.school].filter(Boolean).join(', '))}</span></button>
        <span class="st-out-d">${s.leave_on ? `${short(s.leave_on)} 퇴원` : ''}</span><button type="button" class="btn btn-gray btn-sm" data-back>복귀</button></li>`).join('')}</ul></div></div>`;
    $('#st-out-h').addEventListener('click', (e) => { outOpen = !outOpen; $('.st-out-b', box).classList.toggle('shut', !outOpen); e.currentTarget.setAttribute('aria-expanded', String(outOpen)); });
    $$('li', box).forEach((li) => {
      const s = state.list.find((x) => x.id === li.dataset.id);
      $('[data-open]', li).addEventListener('click', () => { noteKind = '메모'; openEditor(s); });
      $('[data-back]', li).addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try { await setStatus(s.id, '재원'); toast(`${s.name} 복귀`); reload(); } catch (x) { e.currentTarget.disabled = false; toast('실패: ' + x.message, 'bad'); }
      });
    });
  }
  function draw() {
    paintSum(); drawOut();
    if (state.status === '대기') {
      $('#segSort').hidden = true;
      $('#cnt').textContent = `대기 ${state.wl?.open.length || 0}명`;
      if (!state.wl) { $('#tbl').innerHTML = '<div class="empty">대기자 표가 아직 없습니다. SQL 36을 실행하세요.</div>'; return; }
      return drawWait();
    }
    const rows = filtered().sort(state.sort === 'seat' ? bySeat : (a, b) => a.name.localeCompare(b.name, 'ko'));
    const active = state.list.filter((s) => s.status === '재원').length;
    $('#cnt').textContent = `재원 ${active}명`;
    if (!rows.length) {
      $('#tbl').innerHTML = `<div class="empty">${state.list.length ? '조건에 맞는 학생이 없습니다.' : '<b>등록된 학생이 없습니다</b>학생 등록 또는 가져오기로 추가하세요.'}</div>`;
      return;
    }
    const allIn = rows.every((s) => s.status === '재원');   // 전부 재원이면 상태 칸은 뺌
    $('#tbl').innerHTML = `
      <table class="tbl">
        <thead><tr><th>이름</th><th>학년</th><th class="m-hide">학교</th><th class="m-hide">학부모 번호</th><th>로그인</th><th class="m-hide">학생 번호</th>${allIn ? '' : '<th>상태</th>'}<th class="st-mc">메모</th></tr></thead>
        <tbody>${rows.map((s) => `
          <tr data-id="${esc(s.id)}" tabindex="0">
            
            <td><b>${esc(s.name)}</b>${s.math === '비재원' ? ' <span class="st-non" title="수학학원 비재원생">비</span>' : ''}${s.leave_on && s.status !== '퇴원' ? ` <span class="st-leave">${short(s.leave_on)} 퇴원 예정</span>` : ''}${s.siblings.length ? ` <span class="tag" title="형제: ${esc(s.siblings.join(', '))}">형제 ${s.siblings.length}</span>` : ''}</td>
            <td>${esc(s.grade)}</td>
            <td class="m-hide">${esc(s.school || '')}</td>
            <td class="m-hide">${esc(s.parent_phone)}</td>
            <td><span class="code">${esc(s.login_code)}</span></td>
            <td class="sub m-hide">${esc(s.student_phone || '')}</td>
            ${allIn ? '' : `<td>${s.status === '재원' ? '' : `<span class="pill ${STATUS_PILL[s.status]}">${esc(s.status)}</span>`}</td>`}
            <td class="st-mc"><button type="button" class="st-memo${noteN(s) ? ' has' : ''}" data-memo aria-label="${esc(s.name)} 메모${noteN(s) ? ` ${noteN(s)}개` : ''}" title="메모">${IC_MEMO}${noteN(s) ? `<em>${noteN(s)}</em>` : ''}</button></td>
          </tr>`).join('')}
        </tbody>
      </table>`;
    $$('#tbl tbody tr').forEach((tr) => {
      const open = () => { noteKind = '메모'; openEditor(state.list.find((s) => s.id === tr.dataset.id)); };
      tr.addEventListener('click', async (e) => {
        if (e.target.closest('[data-memo]')) return open2(tr.dataset.id, 'memo');
        open();
      });
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  /* ---------- 등록, 수정 패널 ---------- */
  let lastTab = 'sched', noteKind = '메모', open2 = () => {};
  function openEditor(stu, swap = null, from = null) {
    const f = stu ? { ...stu, traits: [...(stu.traits || [])] }
      : { name: '', seat_no: '', grade: '', school: '', parent_phone: '', student_phone: '', status: '재원', traits: [], avoid_subject: '', trait_note: '', ...(from?.pre || {}) };
    f.strong_subjects = [...(f.strong_subjects || [])]; f.weak_subjects = [...(f.weak_subjects || [])];
    const habits = [0, 1, 2].map((i) => (f.habits || [])[i] || '');

    const panel = sheet(`
      <div class="modal ${stu ? 'modal-lg' : 'modal-m'}" role="dialog" aria-label="${stu ? esc(stu.name) : '학생 등록'}">
        <div class="drawer-head"><h3>${stu ? `${esc(stu.name)} <span class="h-sub">${esc(stu.grade)}</span>` : '학생 등록'}</h3>
          ${stu ? `<div class="pv-links"><a class="btn btn-gray btn-sm" href="#/as/s/${stu.id}" data-pv>학생 화면<span class="m-hide">보기</span></a><a class="btn btn-gray btn-sm" href="#/as/p/${stu.family_id}" data-pv>학부모 화면<span class="m-hide">보기</span></a></div>` : ''}
          <button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
        ${stu ? `<div class="drawer-tabs seg seg-wide" id="d-tabs"><button type="button" data-v="sched" class="on">일정</button><button type="button" data-v="info">정보, 메모<span id="d-memo-n"></span></button></div>` : ''}
        <div class="pane${stu ? ' pane-im' : ''}" id="info2"${stu ? ' hidden' : ''}>
        <form class="pane" id="ed" novalidate>
        <div class="drawer-body">
          <div class="row2">
            <div class="field"><label for="f-name">이름</label><div class="input"><input id="f-name" value="${esc(f.name)}" autocomplete="off"></div></div>
            <div class="field field-s" hidden><label for="f-seat">자리번호</label><div class="input"><input id="f-seat" value="${esc(f.seat_no || '')}" autocomplete="off"></div>
              <p class="hint" id="f-seat-hint"></p></div>
          </div>
          <div class="field"><span class="lbl">학년</span><div class="seg seg-wide" id="f-grade">${GRADES.map((g) => `<button type="button" data-v="${g}">${g}</button>`).join('')}</div></div>
          <div class="field"><label for="f-school">학교</label><div class="input"><input id="f-school" value="${esc(f.school || '')}" autocomplete="off" placeholder="학교 검색, 없으면 새로 추가"></div></div>
          <div class="field"><label for="f-pp">학부모 휴대폰</label><div class="input"><input id="f-pp" inputmode="numeric" value="${esc(f.parent_phone)}" autocomplete="off" placeholder="010-0000-0000"></div>
            <p class="hint" id="f-pp-hint"></p>
            ${stu ? '<div class="devs" id="f-devs" hidden></div>' : ''}</div>
          <div class="field"><label for="f-sp">학생 휴대폰 <span class="opt">선택</span></label><div class="input"><input id="f-sp" inputmode="numeric" value="${esc(f.student_phone || '')}" autocomplete="off"></div></div>
          <div class="field"><span class="lbl">상태</span><div class="seg seg-wide" id="f-status">${STATUSES.map((s) => `<button type="button" data-v="${s}">${s}</button>`).join('')}</div></div>
          <div class="field" id="f-ret-wrap"><label for="f-ret">복귀 예정일 <span class="opt">휴원</span></label><div class="input"><input id="f-ret" type="date" value="${esc(f.return_on || '')}"></div></div>
          <div class="field" id="f-leave-wrap"><label for="f-leave">퇴원 예정일 <span class="opt">그날부터 자동으로 퇴원</span></label><div class="input"><input id="f-leave" type="date" value="${esc(f.leave_on || '')}"></div></div>
          <div class="field"><span class="lbl">개인 코칭 <span class="opt">안 하면 학생, 학부모 화면에 계획, 리포트 없이 시간표, 타이머, 채팅만</span></span><div class="seg seg-wide" id="f-coach"><button type="button" data-v="y">코칭 함</button><button type="button" data-v="n">코칭 안 함</button></div></div>
          <div class="field"><span class="lbl">수학학원</span><div class="seg seg-wide" id="f-math"><button type="button" data-v="재원">재원생</button><button type="button" data-v="비재원">비재원생</button></div></div>
          <div class="field"><label for="f-goal">학생 목표</label><textarea id="f-goal" class="textarea" rows="2" placeholder="예: 2학기 기말 수학 1등급, 수능 국어 2등급">${esc(f.goal || '')}</textarea></div>
          <div class="field"><span class="lbl">자신 있는 과목</span><div class="chips" id="f-strong">${SUBJECTS.map((x) => `<button type="button" class="chip-t" data-v="${x}">${x}</button>`).join('')}</div></div>
          <div class="field"><span class="lbl">약점 과목</span><div class="chips" id="f-weak">${SUBJECTS.map((x) => `<button type="button" class="chip-t" data-v="${x}">${x}</button>`).join('')}</div></div>
          <div class="field"><span class="lbl">몰입관에서 만들 공부 습관 <span class="opt">최대 3개</span></span>
            <div class="np-habits">${habits.map((h, k) => `<div class="np-habit"><span class="np-n">${k + 1}</span><div class="input grow"><input data-habit="${k}" value="${esc(h)}" placeholder="${k ? '' : '예: 매일 스톱워치 3시간 이상'}"></div></div>`).join('')}</div></div>
          <p class="err" id="f-err" role="alert"></p>
        </div>
        <div class="drawer-foot">
          ${stu ? '<button type="button" class="btn btn-sm btn-danger-text" id="f-del">삭제</button>' : ''}
          <div class="spacer"></div>
          <button type="button" class="btn btn-gray btn-sm" data-close>취소</button>
          <button type="submit" class="btn btn-primary btn-sm" id="f-save">${stu ? '저장' : '등록'}</button>
        </div>
        </form>
        ${stu ? '<div class="pane" id="memo"></div>' : ''}
        </div>
        <div class="pane" id="sched"${stu ? '' : ' hidden'}></div>
      </div>`, 'center', swap ? { instant: true } : undefined);
    if (swap) swap.remove();   // 옆 학생으로 넘길 때: 새 창을 바로 띄우고 이전 창은 지움 (깜빡임 없이)
    if (stu) {
      // 양옆 < > · 키보드 ← → · 좌우 스와이프로 목록 순서대로 이전 / 다음 학생
      const ids = $$('#tbl tbody tr').map((tr) => tr.dataset.id);
      const at = ids.indexOf(stu.id);
      const onArrow = (e) => {
        if (!document.body.contains(panel)) return document.removeEventListener('keydown', onArrow);
        if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('.gp')) return;
        if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1);
      };
      const go = (d) => {
        const id = ids[at + d]; const n = id && state.list.find((x) => x.id === id);
        if (!n) return;
        document.removeEventListener('keydown', onArrow);
        openEditor(n, panel);
      };
      if (ids.length > 1 && at >= 0) {
        panel.insertAdjacentHTML('beforeend', `<button type="button" class="sheet-nav prev" aria-label="이전 학생"${at > 0 ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
          <button type="button" class="sheet-nav next" aria-label="다음 학생"${at < ids.length - 1 ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`);
        $('.sheet-nav.prev', panel).addEventListener('click', () => go(-1));
        $('.sheet-nav.next', panel).addEventListener('click', () => go(1));
      }
      document.addEventListener('keydown', onArrow);
      const box = $('.modal', panel);
      let sx = null, sy = 0;
      box.addEventListener('touchstart', (e) => {
        sx = e.target.closest('.wk-scroll, input, textarea, .seg, .sp-box') ? null : e.touches[0].clientX; sy = e.touches[0].clientY;
      }, { passive: true });
      box.addEventListener('touchend', (e) => {
        if (sx == null) return;
        const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) go(dx < 0 ? 1 : -1);
      });
      const tabs = $('#d-tabs', panel);
      tabs.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        lastTab = b.dataset.v;
        $$('button', tabs).forEach((x) => x.classList.toggle('on', x === b));
        $('#info2', panel).hidden = b.dataset.v !== 'info';
        $('#sched', panel).hidden = b.dataset.v !== 'sched';
        if (b.dataset.v === 'sched') renderScheduleEditor($('#sched', panel), stu, { canCoach: true });
        if (b.dataset.v === 'info') renderNotes($('#memo', panel), stu, { me, kind: noteKind, onPinned: reload, onCount: (n) => { const c = $('#d-memo-n', panel); if (c) c.textContent = n ? ` ${n}` : ''; } });
      });
      if (lastTab === 'info' || lastTab === 'memo') { lastTab = 'info'; $('#d-tabs [data-v="info"]', panel).click(); }
      else renderScheduleEditor($('#sched', panel), stu, { canCoach: true });
    }

    const pick = (id, key) => {
      const el = $(id, panel);
      const paint = () => $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === f[key]));
      el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; f[key] = b.dataset.v; paint(); });
      paint();
    };
    pick('#f-grade', 'grade');
    pick('#f-status', 'status');
    f.coachYN = f.coaching === false ? 'n' : 'y';
    pick('#f-coach', 'coachYN');
    pick('#f-math', 'math');
    const retWrap = $('#f-ret-wrap', panel);
    const paintRet = () => { retWrap.hidden = f.status !== '휴원'; $('#f-leave-wrap', panel).hidden = f.status === '퇴원'; };
    $('#f-status', panel).addEventListener('click', () => setTimeout(paintRet));
    paintRet();

    const one = (id, key) => {
      const el = $(id, panel);
      const paint = () => $$('button', el).forEach((b) => b.classList.toggle('on', f[key][0] === b.dataset.v));
      el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; f[key] = f[key][0] === b.dataset.v ? [] : [b.dataset.v]; paint(); });
      paint();
    };
    one('#f-strong', 'strong_subjects');
    one('#f-weak', 'weak_subjects');

    // 학부모 번호 입력 → 자동 서식 + 로그인 번호 · 형제 안내
    const pp = $('#f-pp', panel), hint = $('#f-pp-hint', panel);
    const phoneHint = () => {
      const d = digits(pp.value);
      if (!validPhone(d)) { hint.textContent = ''; return; }
      const sibs = state.list.filter((s) => digits(s.parent_phone) === d && (!stu || s.id !== stu.id)).map((s) => s.name);
      const shared = new Set(state.list.filter((s) => s.login_code === d.slice(-4) && digits(s.parent_phone) !== d).map((s) => s.family_id)).size;
      hint.innerHTML = `로그인 번호 <b>${d.slice(-4)}</b>` +
        (sibs.length ? `, 형제로 연결: ${esc(sibs.join(', '))}` : '') +
        (shared ? `, 같은 로그인 번호 사용 가족 ${shared}곳` : '');
    };
    const autoFormat = (inp) => inp.addEventListener('blur', () => { if (digits(inp.value)) inp.value = fmtPhone(inp.value); });
    autoFormat(pp); autoFormat($('#f-sp', panel));
    pp.addEventListener('input', phoneHint);
    phoneHint();

    // 로그인된 학생 기기 (SQL 25): 학생 앱엔 로그아웃이 없으니 여기서 기기별로 풀어줌
    const devs = $('#f-devs', panel);
    const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
    const drawDevs = async () => {
      if (!devs) return;
      const list = await studentDevices(stu.id);
      if (list === null) return;   // SQL 25 전
      devs.hidden = false;
      devs.innerHTML = `<p class="devs-h">로그인된 학생 기기 <b>${list.length}대</b></p>` + (list.length
        ? `<ul>${list.map((d) => `<li><span>${esc(d.label || '기기')}</span><small>마지막 사용 ${ago(d.last_seen)}</small>
            ${d.kick ? '<em>로그아웃 대기 중</em>' : `<button type="button" class="link-s" data-kick="${esc(d.id)}">로그아웃시키기</button>`}</li>`).join('')}</ul>`
        : '');
      devs.querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try { await kickDevice(b.dataset.kick); toast('1분 안에 그 기기가 로그아웃됩니다'); drawDevs(); }
        catch (x) { b.disabled = false; toast('실패: ' + x.message, 'bad'); }
      }));
    };
    if (stu) drawDevs();

    // 자리번호 중복 안내 (재원 학생 기준)
    const seat = $('#f-seat', panel), seatHint = $('#f-seat-hint', panel);
    const seatCheck = () => {
      const v = seat.value.trim();
      const who = v && state.list.find((s) => s.status === '재원' && (s.seat_no || '') === v && (!stu || s.id !== stu.id));
      seatHint.textContent = who ? `${who.name} 사용 중` : '';
    };
    seat.addEventListener('input', seatCheck);
    seatCheck();

    // 삭제: 두 번 눌러 확인
    const del = $('#f-del', panel);
    if (del) {
      let armed = false;
      del.addEventListener('click', async () => {
        if (!armed) { armed = true; del.textContent = '한 번 더 누르면 삭제'; setTimeout(() => { armed = false; del.textContent = '삭제'; }, 3000); return; }
        del.disabled = true;
        try { await deleteStudent(stu); panel.close(); toast(`${stu.name} 삭제됨`); reload(); }
        catch (e) { $('#f-err', panel).textContent = '삭제 실패: ' + e.message; del.disabled = false; }
      });
    }

    mountSchoolPicker($('#f-school', panel));
    $('#ed', panel).addEventListener('submit', async (e) => {
      e.preventDefault();
      f.name = $('#f-name', panel).value; f.school = schoolKey($('#f-school', panel).value); f.seat_no = $('#f-seat', panel).value;
      f.parent_phone = pp.value; f.student_phone = $('#f-sp', panel).value;
      f.goal = $('#f-goal', panel).value;
      f.return_on = f.status === '휴원' ? $('#f-ret', panel).value : '';
      f.leave_on = f.status === '퇴원' ? '' : $('#f-leave', panel).value;
      f.coaching = f.coachYN !== 'n';
      f.habits = $$('[data-habit]', panel).map((i) => i.value.trim()).filter(Boolean);
      const err = $('#f-err', panel);
      if (!f.name.trim()) return (err.textContent = '이름을 입력하세요.');
      if (!GRADES.includes(f.grade)) return (err.textContent = '학년을 선택하세요.');
      if (!validPhone(f.parent_phone)) return (err.textContent = '학부모 휴대폰 번호를 확인하세요.');
      if (digits(f.student_phone) && !validPhone(f.student_phone)) return (err.textContent = '학생 휴대폰 번호를 확인하세요.');
      const btn = $('#f-save', panel); btn.disabled = true; err.textContent = '';
      try {
        if (f.school) addCustomSchool(f.school).catch(() => {});   // 목록에 없던 학교면 직접 추가 목록에
        if (stu) await updateStudent(stu.id, f, stu);
        else { const made = await createStudent(f); await from?.onCreated?.(made?.id || (typeof made === 'string' ? made : null)); }
        panel.close(); toast(stu ? '저장되었습니다' : `${f.name.trim()} 등록됨`); reload();
      } catch (ex) { err.textContent = '저장 실패: ' + ex.message; btn.disabled = false; }
    });
    if (!stu) setTimeout(() => $('#f-name', panel).focus(), 50);
  }

  /* ---------- 가져오기 ---------- */
  function openImport() {
    let parsed = [];
    const panel = sheet(`
      <div class="modal" role="dialog" aria-label="학생 가져오기">
        <div class="drawer-head"><h3>기존 시트에서 가져오기</h3>
          <button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
        <div class="drawer-body">
          <p class="desc-s">기존 학생 시트를 첫 행(머리글)부터 전체 선택해 복사한 뒤 아래에 붙여넣으세요.</p>
          <textarea id="im-text" class="textarea mono" rows="5" placeholder="여기에 붙여넣기 (Ctrl+V)"></textarea>
          <label class="check"><input type="checkbox" id="im-skip" checked> 퇴원 학생 제외</label>
          <div id="im-prev"></div>
          <p class="err" id="im-err" role="alert"></p>
        </div>
        <div class="drawer-foot"><span class="sub" id="im-sum"></span><div class="spacer"></div>
          <button type="button" class="btn btn-gray btn-sm" data-close>취소</button>
          <button type="button" class="btn btn-primary btn-sm" id="im-go" disabled>가져오기</button></div>
      </div>`, 'center');

    const text = $('#im-text', panel), prev = $('#im-prev', panel), go = $('#im-go', panel), err = $('#im-err', panel);
    const existing = new Set(state.list.map((s) => s.name + '|' + digits(s.parent_phone)));

    function preview() {
      err.textContent = '';
      if (!text.value.trim()) { prev.innerHTML = ''; go.disabled = true; $('#im-sum', panel).textContent = ''; return; }
      const r = parseSheet(text.value);
      if (r.error) { err.textContent = r.error; prev.innerHTML = ''; go.disabled = true; return; }
      const skipOut = $('#im-skip', panel).checked;
      parsed = r.items.map((it) => ({
        ...it,
        state: it.problem ? 'bad' : (skipOut && it.status === '퇴원') ? 'skip'
          : existing.has(it.name + '|' + digits(it.parent_phone)) ? 'dup' : 'new',
      }));
      const n = parsed.filter((p) => p.state === 'new');
      const fams = new Set(n.map((p) => digits(p.parent_phone))).size;
      const label = { new: ['신규', 'pill-blue'], dup: ['이미 등록', 'pill-gray'], skip: ['제외', 'pill-gray'], bad: ['오류', 'pill-red'] };
      prev.innerHTML = `<div class="table-wrap prev"><table class="tbl tbl-s">
        <thead><tr><th>이름</th><th>학년</th><th>학교</th><th>학부모 번호</th><th>상태</th><th></th></tr></thead>
        <tbody>${parsed.map((p) => `<tr class="${p.state === 'new' ? '' : 'dim'}"><td>${esc(p.seat_no || '')}</td><td>${esc(p.name)}</td><td>${esc(p.grade)}</td><td>${esc(p.school)}</td>
          <td>${esc(fmtPhone(p.parent_phone))}</td><td>${esc(p.status)}</td>
          <td><span class="pill ${label[p.state][1]}">${p.problem ? esc(p.problem) : label[p.state][0]}</span></td></tr>`).join('')}</tbody></table></div>`;
      $('#im-sum', panel).textContent = `신규 ${n.length}명, ${fams}가족`;
      go.disabled = !n.length;
      go.textContent = n.length ? `${n.length}명 가져오기` : '가져오기';
    }
    text.addEventListener('input', preview);
    $('#im-skip', panel).addEventListener('change', preview);

    go.addEventListener('click', async () => {
      const todo = parsed.filter((p) => p.state === 'new');
      go.disabled = true; text.disabled = true;
      let done = 0;
      try {
        for (const p of todo) {
          await createStudent({ ...p, traits: [] });
          done += 1; go.textContent = `${done} / ${todo.length}`;
        }
        panel.close(); toast(`${done}명 가져왔습니다`); reload();
      } catch (e) {
        err.textContent = `${done}명 저장 후 실패: ${e.message}`; reload();
      }
    });
    setTimeout(() => text.focus(), 50);
  }

  const onNotes = () => { if (!$('#tbl')) return window.removeEventListener('notes-changed', onNotes); loadNoteSummary().then((x) => { state.notes = x.count; if (state.status !== '대기') draw(); }).catch(() => {}); };
  window.addEventListener('notes-changed', onNotes);
  await reload();
  //  tab: 'memo' 로 열면 메모 탭부터 · kind: 그 창에서 쓰는 메모의 종류 ('미등원' = 미등원 목록에서 연 경우)
  open2 = (id, tab, kind) => { const s = state.list.find((x) => x.id === id); if (!s) return; const keep = lastTab; if (tab) lastTab = tab; noteKind = kind || '메모'; openEditor(s); if (tab) lastTab = keep; };
  const openId = new URLSearchParams(location.hash.split('?')[1] || '').get('open');
  if (openId) { history.replaceState(null, '', '#/overview'); open2(openId); }
  return { open: open2, reload };
}
