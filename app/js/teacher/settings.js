// 선생님 · 설정: 선생님 관리 / 교시 시간표(전자칠판) / 학년 올리기
//  학교별 학사일정(방학 · 시험 · 휴업, 직접 입력)
import { mountPushCard } from '../views/push-card.js';
import { $, $$, esc, toast, X, fadeOut } from '../ui.js';
import { loadStudents } from '../data/students.js';
import { getPeriods, savePeriods, DEFAULT_PERIODS } from '../data/schedules.js';
import { loadTeachers, addTeacher, removeTeacher, updateTeacher, changeMyPassword, teacherId, promoteGrades, lastPromoted, NEXT_GRADE, EVENT_KINDS, loadSchoolEvents, addSchoolEvents, deleteSchoolEvent } from '../data/settings.js';
import { toMin, today, short, addDays } from '../date.js';
import { sb } from '../sb.js';
import { DEFAULT_HOURS, setHours, modeLabel, modeOn } from '../data/att-rules.js';
import { getKakao, saveKakao } from '../data/chat.js';
import { LINKS, reloadApp } from '../app-role.js';
import { getSync, setVacMode, setJoin, runSync, removeCustomSchool } from '../data/school-sync.js';

export async function renderSettings(body, { me } = {}) {
  body.innerHTML = `
    <div class="t-head"><h2>설정</h2></div>
    <div class="set-cols">
      <div class="set-col">
        <section class="card set-sec" id="s-hours"><div class="set-h"><h3>운영 시간, 휴원일</h3><span>등원 기준, 자동 하원</span></div><div class="empty">불러오는 중</div></section>
        <section class="card set-sec" id="s-per"><div class="set-h"><h3>교시 시간표</h3><span>전자칠판</span></div><div class="empty">불러오는 중</div></section>
        <section class="card set-sec" id="s-kakao"><div class="set-h"><h3>카카오톡 채널</h3><span>학부모 화면의 문의 버튼</span></div>
          <div class="field"><label for="k-url">채널 주소</label><div class="k-row"><div class="input"><input id="k-url" placeholder="예: https://pf.kakao.com/_xxxx" autocomplete="off"></div>
          <button type="button" class="btn btn-primary" id="k-save">저장</button></div></div></section>
        <section class="card set-sec" id="s-grade"><div class="set-h"><h3>학년 올리기</h3><span>새 학년도 시작 때 1회</span></div></section>
      </div>
      <div class="set-col">
        <section class="card set-sec" id="s-teach"><div class="set-h"><h3>선생님 관리</h3></div><div class="empty">불러오는 중</div></section>
        <section class="card set-sec" id="s-links"><div class="set-h"><h3>앱 링크</h3><button type="button" class="link-s" id="lk-all">전체 복사</button></div>
          <ul class="lk-list">${LINKS.map((l, i) => `<li><b>${l.label}</b><span class="lk-url">${esc(l.url.replace(/^https?:\/\//, ''))}</span><button type="button" class="btn btn-gray btn-sm" data-lk="${i}">복사</button></li>`).join('')}</ul></section>
        <section class="card set-sec" id="s-cal"><div class="set-h"><h3>학교별 학사일정</h3><span>방학, 시험, 휴업</span></div><div class="empty">불러오는 중</div></section>
        <section class="card set-sec" id="s-push" hidden><div id="s-push-c"></div></section>
      </div>
    </div>`;
  // 앱 링크 복사
  const copy = async (text, msg) => {
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    toast(msg);
  };
  $$('[data-lk]', body).forEach((b) => b.addEventListener('click', () => { const l = LINKS[Number(b.dataset.lk)]; copy(l.url, `${l.label} 링크를 복사했어요`); }));
  $('#lk-all', body).addEventListener('click', () => copy('[U2M 몰입관 앱]\n' + LINKS.map((l) => `${l.label}: ${l.url}`).join('\n'), '링크 3개를 복사했어요'));
  let per = [], editing = null;
  const PEN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
  drawTeachers(); drawPeriods(); drawGrade(); drawCal(); drawHours(); mountPushCard($('#s-push-c'), 'teacher');
  getKakao().then((u) => { const i = $('#k-url'); if (i) i.value = u; }).catch(() => {});
  $('#k-save').addEventListener('click', async () => {
    const u = $('#k-url').value.trim();
    if (u && !/^https?:\/\//.test(u)) return toast('주소는 https:// 로 시작해야 합니다');
    try { await saveKakao(u); toast('저장했습니다'); } catch (x) { toast('저장 실패: ' + x.message); }
  });

  /* ---------- 선생님 관리 ---------- */
  async function drawTeachers() {
    const el = $('#s-teach'); if (!el) return;
    let list = [];
    try { list = await loadTeachers(); } catch (e) { el.innerHTML = `<div class="empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    el.innerHTML = `<div class="set-h"><h3>선생님 관리</h3><span>${list.length}명</span></div>
      <ul class="set-list">${list.map((t, i) => editing === t.email ? `<li class="t-edit">
          <div class="row3">
            <div class="field"><label>이름</label><div class="input sm"><input id="e-name" value="${esc(t.name)}" autocomplete="off"></div></div>
            <div class="field"><label>아이디</label><div class="input sm"><input id="e-id" value="${esc(teacherId(t.email))}" autocomplete="off"></div></div>
            <div class="field"><label>새 비밀번호 <span class="opt">바꿀 때만</span></label><div class="input sm"><input id="e-pw" type="password" autocomplete="new-password" placeholder="6자 이상"></div></div>
          </div>
          <p class="err" id="e-err"></p>
          <div class="t-edit-b"><button type="button" class="btn btn-gray btn-sm" id="e-cancel">취소</button><button type="button" class="btn btn-primary btn-sm" id="e-save" data-email="${esc(t.email)}">저장</button></div>
        </li>` : `<li><b>${esc(t.name)}</b><span class="code">${esc(teacherId(t.email))}</span>
        ${t.email === me?.email ? '<span class="pill pill-blue">나</span>' : ''}
        <span class="t-acts"><button type="button" class="icon-btn sm" data-ed="${esc(t.email)}" aria-label="수정">${PEN}</button>
        ${t.email === me?.email ? '<span class="t-ph"></span>' : `<button type="button" class="icon-btn sm" data-rm="${esc(t.email)}" aria-label="삭제">${X}</button>`}</span></li>`).join('')}</ul>
      <div class="set-form">
        <h4>선생님 추가</h4>
        <div class="row3">
          <div class="field"><label for="t-name">이름</label><div class="input"><input id="t-name" autocomplete="off"></div></div>
          <div class="field"><label for="t-id">아이디</label><div class="input"><input id="t-id" autocomplete="off" placeholder="영문·숫자"></div></div>
          <div class="field"><label for="t-pw">비밀번호</label><div class="input"><input id="t-pw" type="password" autocomplete="new-password" placeholder="6자 이상"></div></div>
        </div>
        <p class="err" id="t-err"></p>
        <button type="button" class="btn btn-primary btn-sm" id="t-add">추가</button>
      </div>
      <div class="set-form">
        <h4>내 비밀번호 변경</h4>
        <div class="row3">
          <div class="field"><label for="p-new">새 비밀번호</label><div class="input"><input id="p-new" type="password" autocomplete="new-password" placeholder="6자 이상"></div></div>
          <div class="field"><label for="p-new2">새 비밀번호 확인</label><div class="input"><input id="p-new2" type="password" autocomplete="new-password"></div></div>
          <div class="field set-btn-f"><button type="button" class="btn btn-gray btn-sm" id="p-go">변경</button></div>
        </div>
        <p class="err" id="p-err"></p>
      </div>`;
    $$('[data-ed]', el).forEach((b) => b.addEventListener('click', () => { editing = b.dataset.ed; drawTeachers(); }));
    $('#e-cancel', el)?.addEventListener('click', () => { editing = null; drawTeachers(); });
    $('#e-save', el)?.addEventListener('click', async (e) => {
      const old = e.currentTarget.dataset.email, err = $('#e-err', el); err.textContent = '';
      const name = $('#e-name', el).value.trim(), id = $('#e-id', el).value.trim().toLowerCase(), pw = $('#e-pw', el).value;
      if (!name) return (err.textContent = '이름을 입력하세요.');
      if (!/^[a-z0-9._-]{2,20}$/.test(id)) return (err.textContent = '아이디는 영문 소문자·숫자 2~20자로 입력하세요.');
      if (pw && pw.length < 6) return (err.textContent = '비밀번호는 6자 이상이어야 합니다.');
      const idChanged = id !== teacherId(old);
      try {
        await updateTeacher(old, { id: idChanged ? id : null, name, password: pw || null });
        editing = null;
        if (old === me?.email && (idChanged || pw)) { toast('변경되었습니다. 다시 로그인하세요'); setTimeout(() => reloadApp(), 900); return; }
        toast('변경되었습니다'); drawTeachers();
      } catch (x) { err.textContent = '변경 실패: ' + x.message; }
    });
    $$('[data-rm]', el).forEach((b) => {
      let armed = false;
      b.addEventListener('click', async () => {
        if (!armed) { armed = true; b.classList.add('armed'); toast('한 번 더 누르면 삭제됩니다'); setTimeout(() => { armed = false; b.classList.remove('armed'); }, 3000); return; }
        try { await removeTeacher(b.dataset.rm); await fadeOut(b.closest('li')); toast('삭제되었습니다'); drawTeachers(); } catch (e) { toast('삭제 실패: ' + e.message); }
      });
    });
    $('#t-add', el).addEventListener('click', async (e) => {
      const name = $('#t-name', el).value.trim(), id = $('#t-id', el).value.trim().toLowerCase(), password = $('#t-pw', el).value;
      const err = $('#t-err', el); err.textContent = '';
      if (!name) return (err.textContent = '이름을 입력하세요.');
      if (!/^[a-z0-9._-]{2,20}$/.test(id)) return (err.textContent = '아이디는 영문 소문자·숫자 2~20자로 입력하세요.');
      if (password.length < 6) return (err.textContent = '비밀번호는 6자 이상이어야 합니다.');
      const btn = e.currentTarget; btn.disabled = true;
      try { await addTeacher({ id, name, password }); toast(`${name} 선생님이 추가되었습니다`); drawTeachers(); }
      catch (x) { err.textContent = x.message; btn.disabled = false; }
    });
    $('#p-go', el).addEventListener('click', async () => {
      const a = $('#p-new', el).value, b = $('#p-new2', el).value, err = $('#p-err', el);
      err.textContent = '';
      if (a.length < 6) return (err.textContent = '비밀번호는 6자 이상이어야 합니다.');
      if (a !== b) return (err.textContent = '두 비밀번호가 다릅니다.');
      try { await changeMyPassword(a); toast('비밀번호가 변경되었습니다'); $('#p-new', el).value = ''; $('#p-new2', el).value = ''; }
      catch (x) { err.textContent = '변경 실패: ' + x.message; }
    });
  }

  /* ---------- 교시 시간표 ---------- */
  async function drawPeriods(reset = false) {
    const el = $('#s-per'); if (!el) return;
    if (!per.length || reset) { try { per = reset ? DEFAULT_PERIODS.map((p) => ({ ...p })) : (await getPeriods()).map((p) => ({ ...p })); } catch { per = DEFAULT_PERIODS.map((p) => ({ ...p })); } }
    el.innerHTML = `<div class="set-h"><h3>교시 시간표</h3><span>전자칠판에 지금 교시, 남은 시간 표시</span></div>
      <div class="per-h"><span>이름</span><span>시작</span><span>끝</span><span></span></div>
      <div class="per-list">${per.map((p, i) => `<div class="per-row">
        <div class="input sm"><input data-i="${i}" data-f="label" value="${esc(p.label)}"></div>
        <div class="input sm"><input type="time" step="600" data-t10 data-i="${i}" data-f="start" value="${esc(p.start)}"></div>
        <div class="input sm"><input type="time" step="600" data-t10 data-i="${i}" data-f="end" value="${esc(p.end)}"></div>
        <button type="button" class="icon-btn sm" data-del="${i}" aria-label="삭제">${X}</button></div>`).join('')}</div>
      <div class="set-acts"><button type="button" class="link-s" id="per-add">+ 교시 추가</button>
        <button type="button" class="link-s sub" id="per-reset">기본값으로</button><div class="spacer"></div>
        <p class="err" id="per-err"></p><button type="button" class="btn btn-primary btn-sm" id="per-save">저장</button></div>`;
    el.oninput = (e) => { const t = e.target; if (t.dataset.i != null) per[Number(t.dataset.i)][t.dataset.f] = t.value; };
    el.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.del != null) { per.splice(Number(b.dataset.del), 1); return drawPeriods(); }
      if (b.id === 'per-add') { const last = per[per.length - 1]; per.push({ label: `${per.length + 1}교시`, start: last?.end || '08:00', end: last?.end || '09:00' }); return drawPeriods(); }
      if (b.id === 'per-reset') return drawPeriods(true);
      if (b.id === 'per-save') {
        const err = $('#per-err', el); err.textContent = '';
        const list = per.map((p) => ({ label: p.label.trim(), start: p.start, end: p.end })).sort((a, c) => toMin(a.start) - toMin(c.start));
        const bad = list.find((p, i) => !p.label || !p.start || !p.end || toMin(p.end) <= toMin(p.start) || (i && toMin(p.start) < toMin(list[i - 1].end)));
        if (bad) return (err.textContent = `${bad.label || '이름 없음'}: 시간을 확인하세요 (끝 > 시작, 앞 교시와 겹침 없음).`);
        try { await savePeriods(list); per = list; toast('교시 시간표가 저장되었습니다'); drawPeriods(); } catch (x) { err.textContent = '저장 실패: ' + x.message; }
      }
    };
  }

  /* ---------- 학년 올리기 ---------- */
  //  새 학년도(3월) 1회 · 재원·휴원 학생 · 고3은 그대로 두거나 졸업(퇴원) 처리 · 올해 이미 했으면 경고
  async function drawGrade() {
    const el = $('#s-grade'); if (!el) return;
    let list = [], last = null;
    try { [list, last] = await Promise.all([loadStudents().then((l) => l.filter((s) => s.status !== '퇴원')), lastPromoted().catch(() => null)]); }
    catch (e) { el.insertAdjacentHTML('beforeend', `<div class="empty">불러오기 실패</div>`); return; }
    const n = (g) => list.filter((s) => s.grade === g).length;
    const year = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul', year: 'numeric' }));
    const done = last && last.year === year;
    const toHigh = list.filter((s) => s.grade === '중3');
    el.innerHTML = `<div class="set-h"><h3>학년 올리기</h3><span>새 학년도 시작 때 1회, 재원·휴원 학생</span></div>
      ${done ? `<p class="g-warn">${year}년에 이미 올렸습니다 (${short(String(last.at).slice(0, 10))}). 다시 누르면 한 학년 더 올라갑니다.</p>` : ''}
      <div class="grade-flow">${Object.entries(NEXT_GRADE).map(([a, b]) => `<div><span>${a}</span><i>→</i><span>${b}</span><b>${n(a)}명</b></div>`).join('')}
        <div class="dim" id="g-hs"><span>고3</span><i></i><span id="g-hs-to">그대로</span><b>${n('고3')}명</b></div></div>
      <label class="g-grad"><input type="checkbox" id="g-grad"> 고3은 졸업 처리 (퇴원으로 바꿈)</label>
      ${toHigh.length ? `<p class="hint">중3 → 고1 ${toHigh.length}명은 학생 정보에서 학교 이름을 고등학교로 바꿔야 합니다.</p>` : ''}
      <button type="button" class="btn btn-gray btn-sm" id="g-go">전체 학년 올리기</button>`;
    $('#g-grad', el).addEventListener('change', (e) => { $('#g-hs-to', el).textContent = e.target.checked ? '졸업(퇴원)' : '그대로'; });
    let armed = false;
    $('#g-go', el).addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!armed) { armed = true; b.textContent = '한 번 더 누르면 실행'; b.classList.add('btn-danger'); setTimeout(() => { armed = false; b.textContent = '전체 학년 올리기'; b.classList.remove('btn-danger'); }, 4000); return; }
      b.disabled = true;
      try {
        const r = await promoteGrades(list, $('#g-grad', el).checked);
        toast(r ? `${r.moved}명 학년을 올렸습니다${r.graduated ? `, ${r.graduated}명 졸업` : ''}` : '학년을 올렸습니다');
        drawGrade();
      } catch (x) { toast('실패: ' + x.message, 'bad'); b.disabled = false; }
    });
  }

  /* ---------- 학교별 학사일정 ---------- */
  //  학교 = 재원생 학교 이름 그대로 · 여러 학교 한 번에 추가 가능
  const cal = { schools: [], kind: '방학', all: false };
  async function drawCal() {
    const el = $('#s-cal'); if (!el) return;
    let stu = [], evs = [];
    let sync = null;
    try { [stu, evs, sync] = await Promise.all([loadStudents(), loadSchoolEvents(), getSync().catch(() => null)]); }
    catch (e) { el.innerHTML = `<div class="set-h"><h3>학교별 학사일정</h3></div><div class="empty">불러오기 실패: ${esc(e.message)}</div>`; return; }
    const t = today();
    const count = new Map();
    for (const s of stu.filter((x) => x.status === '재원' && x.school)) count.set(s.school, (count.get(s.school) || 0) + 1);
    // 기본은 학생 학교 + 직접 추가 · 직접 입력한 일정이 있는 학교만, [모든 학교]를 켜면 학사일정 앱 학교 전부
    for (const e of evs) if (!count.has(e.school) && e.source !== 'sync') count.set(e.school, 0);
    for (const c of sync?.custom || []) if (!count.has(c)) count.set(c, 0);   // 직접 추가한 학교 (학사일정 직접 입력)
    const others = [...new Set(evs.filter((e) => !count.has(e.school)).map((e) => e.school))];
    if (cal.all) others.forEach((x) => count.set(x, 0));
    const schools = [...count.keys()].sort((a, b) => (count.get(b) > 0) - (count.get(a) > 0) || a.localeCompare(b, 'ko'));
    const md = (d) => short(d).replace(/\(.\)/, '');
    const dday = (e) => (e.end_date < t ? '' : e.start_date <= t ? '<em class="cal-now">진행 중</em>'
      : `<em>D-${Math.round((new Date(e.start_date) - new Date(t)) / 86400000)}</em>`);
    const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
    const syncBox = !sync ? '' : `<div class="sync">
      <div class="sync-top"><div class="sync-t"><b>학사일정 앱에서 가져오기</b>
        <span>${sync.last ? `마지막 ${ago(sync.last)}` : ''}</span></div>
        <button type="button" class="btn btn-primary btn-sm" id="sy-run">지금 가져오기</button></div>
      <div class="sync-opt"><span class="lbl">방학 기준</span>
        <div class="seg" id="sy-vac"><button type="button" data-v="neis" class="${sync.vac !== 'est' ? 'on' : ''}">나이스 등록</button><button type="button" data-v="est" class="${sync.vac === 'est' ? 'on' : ''}">추정치</button></div>
        </div>
      <label class="sync-join"><input type="checkbox" id="sy-join"${sync.join !== false ? ' checked' : ''}><span><b>겨울방학과 봄방학 이어서 보기</b></span></label>
      ${sync.result?.length ? `<p class="sync-sum">학교 <b>${sync.result.length}</b>곳, 방학 <b>${sync.result.reduce((a, r) => a + (r.vac || 0), 0)}</b>개
        ${others.length || cal.all ? `<button type="button" class="link-s" id="sy-all">${cal.all ? '학생 학교만 보기' : `모든 학교 보기 (+${others.length})`}</button>` : ''}</p>` : ''}
    </div>`;
    el.innerHTML = `<div class="set-h"><h3>학교별 학사일정</h3><span>방학, 시험, 휴업</span></div>
      ${syncBox}
      <div class="cal-form">
        <div class="field"><span class="lbl">학교</span>
          <div class="chips" id="c-sch">${schools.map((x) => `<button type="button" class="chip-t" data-v="${esc(x)}">${esc(x)}${count.get(x) ? ` <small>${count.get(x)}</small>` : ''}</button>`).join('') || '<span class="sub-s">학생 정보에 학교가 없습니다.</span>'}</div></div>
        <div class="cal-row">
          <div class="field"><span class="lbl">구분</span><div class="seg" id="c-kind">${EVENT_KINDS.map((k) => `<button type="button" data-v="${k}">${k}</button>`).join('')}</div></div>
          <div class="field grow"><label for="c-title">이름 <span class="opt">선택</span></label><div class="input"><input id="c-title" placeholder="예: 겨울방학, 2학기 기말고사" autocomplete="off"></div></div>
          <div class="field"><label for="c-from">시작</label><div class="input"><input id="c-from" type="date"></div></div>
          <div class="field"><label for="c-to">끝</label><div class="input"><input id="c-to" type="date"></div></div>
          <button type="button" class="btn btn-primary" id="c-add">추가</button>
        </div>
        <p class="err" id="c-err"></p>
      </div>
      <div class="cal-grid">${schools.map((x) => {
        const list = evs.filter((e) => e.school === x);
        // 직접 추가한 학교인데 다니는 학생 · 일정이 없으면 목록에서 뺄 수 있음
        const canDrop = (sync?.custom || []).includes(x) && !count.get(x) && !list.length;
        return `<div class="cal-sch"><h4>${esc(x)}${canDrop ? `<button type="button" class="cal-drop" data-drop="${esc(x)}">목록에서 빼기</button>` : ''}</h4>${list.length ? `<ul>${list.map((e) => `<li class="${e.end_date < t ? 'past' : ''}">
          <span class="cal-k k-${esc(e.kind)}">${esc(e.kind)}</span>${e.source === 'sync' ? '<i class="cal-auto" title="학사일정 앱에서 가져옴">자동</i>' : ''}
          <div class="cal-t"><b>${esc(e.title || e.kind)}</b><span>${md(e.start_date)}${e.end_date !== e.start_date ? ` – ${md(e.end_date)}` : ''}</span></div>
          ${dday(e)}<button type="button" class="icon-btn sm" data-del="${esc(e.id)}" aria-label="삭제">${X}</button></li>`).join('')}</ul>` : '<p class="sub-s">등록된 일정이 없습니다.</p>'}</div>`;
      }).join('')}</div>`;
    // 학사일정 앱 가져오기
    const doSync = async (b) => {
      if (b) { b.disabled = true; b.textContent = '가져오는 중…'; }
      try {
        const res = await runSync(), bad = res.filter((r) => r.error).length;
        toast(`${res.length - bad}개 학교 가져옴${bad ? `, ${bad}개 학교 못 찾음` : ''}`, bad ? 'bad' : undefined);
      } catch (x) { toast(x.message, 'bad'); }
      drawCal();
    };
    $('#sy-run', el)?.addEventListener('click', (e) => doSync(e.currentTarget));
    $$('[data-drop]', el).forEach((b) => b.addEventListener('click', async () => {
      try { await removeCustomSchool(b.dataset.drop); toast(`${b.dataset.drop} 목록에서 뺐어요`); drawCal(); } catch (x) { toast('실패: ' + x.message, 'bad'); }
    }));
    $('#sy-all', el)?.addEventListener('click', () => { cal.all = !cal.all; drawCal(); });
    $('#sy-join', el)?.addEventListener('change', async (e) => {
      try { await setJoin(e.target.checked); doSync($('#sy-run', el)); } catch (x) { toast('저장 실패: ' + x.message, 'bad'); }
    });
    $('#sy-vac', el)?.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]'); if (!b || b.classList.contains('on')) return;
      $$('#sy-vac button', el).forEach((x) => x.classList.toggle('on', x === b));
      try { await setVacMode(b.dataset.v); doSync($('#sy-run', el)); } catch (x) { toast('저장 실패: ' + x.message, 'bad'); }
    });
    const paint = () => {
      $$('#c-sch [data-v]', el).forEach((b) => b.classList.toggle('on', cal.schools.includes(b.dataset.v)));
      $$('#c-kind button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === cal.kind));
    };
    paint();
    $('#c-sch', el).addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      const v = b.dataset.v; cal.schools = cal.schools.includes(v) ? cal.schools.filter((x) => x !== v) : [...cal.schools, v]; paint();
    });
    $('#c-kind', el).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { cal.kind = b.dataset.v; paint(); } });
    $('#c-from', el).addEventListener('change', (e) => { const to = $('#c-to', el); if (!to.value || to.value < e.target.value) to.value = e.target.value; });
    $('#c-add', el).addEventListener('click', async () => {
      const err = $('#c-err', el); err.textContent = '';
      const from = $('#c-from', el).value, to = $('#c-to', el).value || from, title = $('#c-title', el).value.trim();
      if (!cal.schools.length) return (err.textContent = '학교를 선택하세요.');
      if (!from || to < from) return (err.textContent = '날짜를 확인하세요.');
      try {
        await addSchoolEvents(cal.schools.map((school) => ({ school, kind: cal.kind, title: title || null, start_date: from, end_date: to })));
        toast(`${cal.schools.length}개 학교에 추가했습니다`); drawCal();
      } catch (x) { err.textContent = '저장 실패: ' + x.message; }
    });
    $$('[data-del]', el).forEach((b) => {
      let armed = false;
      b.addEventListener('click', async () => {
        if (!armed) { armed = true; b.classList.add('armed'); setTimeout(() => { armed = false; b.classList.remove('armed'); }, 3000); return; }
        try { await deleteSchoolEvent(b.dataset.del); await fadeOut(b.closest('li')); toast('삭제했습니다'); drawCal(); } catch (x) { toast('삭제 실패: ' + x.message); }
      });
    });
  }

  /* ---------- 운영 시간, 휴원일 ---------- */
  var hrs = null, hView = null;   // var: 위에서 먼저 불림
  async function drawHours() {
    const el = $('#s-hours'); if (!el) return;
    if (!hrs) {
      try { const r = await sb.from('app_settings').select('value').eq('key', 'hours'); hrs = JSON.parse(JSON.stringify({ ...DEFAULT_HOURS, ...(r.data?.[0]?.value || {}) })); }
      catch { hrs = JSON.parse(JSON.stringify(DEFAULT_HOURS)); }
      if (!Array.isArray(hrs.schools)) hrs.schools = hrs.mode === '방학' ? [{ name: '', start: today(), end: today() }] : [];   // 예전 설정: 손으로 켜 둔 상태를 기간으로 옮김
      hView = modeOn(hrs);
    }
    const DN = ['', '월', '화', '수', '목', '금', '토', '일'];
    const hrDays = () => (Array.isArray(hrs.days) && hrs.days.length ? hrs.days : [1, 2, 3, 4, 5, 6]);
    const sch = [...(hrs.schools || [])].sort((a, b) => (a.start < b.start ? -1 : 1));
    const off = [...(hrs.off || [])].sort((a, b) => (a.date < b.date ? -1 : 1)).filter((o) => o.date >= addDays(today(), -7));
    el.innerHTML = `<div class="set-h"><h3>운영 시간, 휴원일</h3><span>등원 기준, 자동 하원</span></div>
      <div class="hr-mode"><span>지금 운영</span><b>${modeLabel(modeOn(hrs))}</b>${(() => { const t0 = today(), cur = sch.find((p) => p.start <= t0 && t0 <= p.end), nx = sch.find((p) => p.start > t0);
        return cur ? `<em>${short(cur.end)}까지</em>` : nx ? `<em>${short(nx.start)}부터 윈터/썸머스쿨</em>` : ''; })()}</div>
      <h4 class="hr-h4">윈터/썸머스쿨 기간</h4>
      <ul class="hr-off">${sch.map((p) => `<li><b>${short(p.start)} ~ ${short(p.end)}</b><span>${esc(p.name || '')}${p.end < today() ? ' 끝남' : ''}</span><button type="button" class="icon-btn sm" data-sch="${esc(p.start)}" aria-label="삭제">${X}</button></li>`).join('') || '<li class="sub-s">없음</li>'}</ul>
      <div class="hr-add hr-add4"><input id="hr-sn" placeholder="이름 (예: 2027 윈터스쿨)" maxlength="20"><input type="date" id="hr-ss" aria-label="시작일"><input type="date" id="hr-se" aria-label="끝나는 날"><button type="button" class="btn btn-gray btn-sm" id="hr-sadd">추가</button></div>
      <p class="err" id="hr-serr" role="alert"></p>
      <div class="hr-tabs" id="hr-view">${['학기', '방학'].map((m) => `<button type="button" data-v="${m}" class="${hView === m ? 'on' : ''}">${modeLabel(m)} 운영 시간</button>`).join('')}</div>
      <h4 class="hr-h4">여는 요일</h4>
      <div class="chips hr-days" id="hr-days">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<button type="button" class="chip-t${hrDays().includes(d) ? ' on' : ''}" data-fx="hd:${d}" data-fx-s="${hrDays().includes(d) ? 1 : 0}" data-fx-in="0" data-v="${d}" aria-pressed="${hrDays().includes(d)}">${DN[d]}</button>`).join('')}</div>
      <div class="hr-grid">${hrDays().map((d) => { const v = (hrs[hView] || {})[d] || (hrs[hView] ||= {}, hrs[hView][d] = [...(DEFAULT_HOURS[hView][d] || ['10:00', '18:00'])]); return `<div class="hr-row"><b>${DN[d]}</b>
        <input type="time" step="600" data-t10 data-d="${d}" data-i="0" value="${v[0]}"><span>~</span><input type="time" step="600" data-t10 data-d="${d}" data-i="1" value="${v[1]}"></div>`; }).join('')}</div>
      <p class="sub-s">시작 시각은 등원 기준, 끝 시각은 자동 하원 시각입니다.</p>
      ${!hrDays().includes(6) ? '' : hView === '학기' ? `<div class="hr-sat"><b>토요일 등원 기준</b><input type="time" step="600" data-t10 id="hr-sat" value="${esc(hrs.sat_arrive || '08:00')}" aria-label="토요일 등원 기준 시각"></div>`
        : '<div class="hr-sat"><b>토요일 등원 기준</b><span>자율 등원</span></div>'}
      <h4 class="hr-h4">휴원일</h4>
      <ul class="hr-off">${off.map((o) => `<li><b>${short(o.date)}</b><span>${esc(o.memo || '')}</span><button type="button" class="icon-btn sm" data-off="${esc(o.date)}" aria-label="삭제">${X}</button></li>`).join('') || '<li class="sub-s">없음</li>'}</ul>
      <div class="hr-add"><input type="date" id="hr-d" min="${today()}"><input id="hr-m" placeholder="메모 (예: 학원 행사)" maxlength="30"><button type="button" class="btn btn-gray btn-sm" id="hr-add">추가</button></div>
      <div class="hr-f"><p class="err" id="hr-err"></p><button type="button" class="btn btn-primary btn-sm" id="hr-save">저장</button></div>`;
    // 기간 · 휴원일은 누르는 즉시 저장 (다른 데이터가 들어와 화면이 다시 그려져도 사라지지 않게)
    const persist = async (msg) => {
      try {
        hrs.mode = modeOn(hrs);
        const { error } = await sb.from('app_settings').upsert({ key: 'hours', value: hrs, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        if (error) throw error;
        setHours(hrs); toast(msg);
      } catch (x) { toast('저장 실패: ' + x.message); }
    };
    $('#hr-sadd', el).addEventListener('click', () => {
      const a = $('#hr-ss', el).value, b = $('#hr-se', el).value;
      const bad = (t) => { $('#hr-serr', el).textContent = t; };   // 바로 아래에 이유를 보여 줌
      if (!a || !b) return bad('시작일과 끝나는 날을 모두 고르세요.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return bad('날짜를 다시 확인해 주세요. 연도는 네 자리입니다.');
      if (b < a) return bad('끝나는 날이 시작일보다 빠릅니다.');
      if ((hrs.schools || []).some((p) => p.start <= b && a <= p.end)) return bad('다른 기간과 겹칩니다.');
      hrs.schools = [...(hrs.schools || []), { name: $('#hr-sn', el).value.trim(), start: a, end: b }]; drawHours(); persist('기간을 추가했습니다');
    });
    $$('[data-sch]', el).forEach((b) => b.addEventListener('click', () => { hrs.schools = (hrs.schools || []).filter((p) => p.start !== b.dataset.sch); drawHours(); persist('기간을 지웠습니다'); }));
    $('#hr-view', el).addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { hView = b.dataset.v; drawHours(); } });
    $$('.hr-grid input', el).forEach((i) => i.addEventListener('change', () => { hrs[hView] = hrs[hView] || {}; const d = i.dataset.d; hrs[hView][d] = hrs[hView][d] || ['', '']; hrs[hView][d][Number(i.dataset.i)] = i.value; }));
    $('#hr-add', el).addEventListener('click', () => {
      const d = $('#hr-d', el).value; if (!d) return toast('날짜를 고르세요');
      hrs.off = [...(hrs.off || []).filter((o) => o.date !== d), { date: d, memo: $('#hr-m', el).value.trim() }]; drawHours(); persist('휴원일을 추가했습니다');
    });
    $$('[data-off]', el).forEach((b) => b.addEventListener('click', () => { hrs.off = (hrs.off || []).filter((o) => o.date !== b.dataset.off); drawHours(); persist('휴원일을 지웠습니다'); }));
    // 여는 요일: 누르면 바로 저장 (하나는 남아야 함)
    $('#hr-days', el).addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      const d = Number(b.dataset.v), cur = hrDays();
      if (cur.includes(d) && cur.length === 1) return toast('여는 요일이 하나는 있어야 합니다');
      hrs.days = (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]).sort((a, b2) => a - b2);
      drawHours(); persist(`${DN[d]}요일을 ${hrs.days.includes(d) ? '여는 날로 했습니다' : '쉬는 날로 했습니다'}`);
    });
    $('#hr-sat', el)?.addEventListener('input', (e) => { hrs.sat_arrive = e.target.value || '08:00'; });
    $('#hr-save', el).addEventListener('click', async (e) => {
      const err = $('#hr-err', el); err.textContent = '';
      for (const m of ['학기', '방학']) for (const d of hrDays()) { const v = hrs[m]?.[d] || (hrs[m][d] = [...(DEFAULT_HOURS[m][d] || ['10:00', '18:00'])]); if (!v || !v[0] || !v[1] || v[1] <= v[0]) return (err.textContent = `${modeLabel(m)} ${DN[d]}요일 시간을 확인하세요.`); }
      const btn = e.currentTarget; btn.disabled = true;
      try {
        hrs.mode = modeOn(hrs);   // 예전 서버용으로 지금 상태도 같이 적어 둠
        const { error } = await sb.from('app_settings').upsert({ key: 'hours', value: hrs, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        if (error) throw error;
        setHours(hrs); toast('저장했습니다');
      } catch (x) { err.textContent = '저장 실패: ' + x.message; }
      btn.disabled = false;
    });
  }
}
