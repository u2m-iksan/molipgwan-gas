// 학생 일정 편집 (선생님 학생 관리에서 사용, 학생 화면에서도 재사용 예정)
//   맨 위: 월~일 주간 시간표(08~23시)  →  아래: 코칭 타임 · 일정 목록 | 일정 추가
//   반복 일정: 학교 / 학원 / 기타 × 요일 × 시간 × 기간(계속 · 이번 주만 · 기간 지정)
import { openGapForm } from '../views/gap-form.js';
import { $, $$, esc, toast, fadeOut, sheet, X } from '../ui.js';
import { DOW, today, addMonths, addDays, mondayOf, isoDow, short, hm, toMin } from '../date.js';
import {
  loadStudentSchedules, groupSchedules, addSchedule, endSchedule, periodLabel,
  getCoachConfig, slotTimes, loadCoachingRows, setCoachingSlot, coachMode, COACH_TYPES, coachTypeOf, termFn, termOk, termLabel, GAP, GAP_LABEL, ARRIVE, gapArrivals, dayTimes, saveDayTimes, logScheduleRequest, loadVacations, withTerm, isVacation,
} from '../data/schedules.js';
import { subjectLabel, ACADEMY_DETAILS } from '../data/academy.js';
import { SUBJECTS } from '../data/students.js';
import { wireGridEdit } from '../views/grid-edit.js';
import { weekDays } from '../data/att-rules.js';

const CATS = ['학교', '학원', '기타'];
const CAT_PILL = { 학교: 'pill-gray', 학원: 'pill-blue', 기타: 'pill-orange', 코칭: 'pill-green' };
const DAY_START = 8 * 60, DAY_END = 23 * 60, HOUR_PX = 40;

// student: 학생 화면용 — 학원 일정만 추가·변경·삭제, 바꿀 때마다 선생님 확인 목록(schedule_requests)에 기록
const IC_DAYS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5v14M12 5v14M19 5v14"/></svg>';
const IC_LIST = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';
const IC_FOLD = '<svg class="se-fold-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
export const openSide = (id) => { sideOpen = id; };   // 처음부터 일정 관리 칸을 펴서 열기
let sideOpen = null;   // 일정 관리 칸을 펴 둔 학생 (다른 학생을 열면 다시 시간표만)
const seView = () => { try { return localStorage.getItem('molip-se-view') === 'list' ? 'list' : 'day'; } catch { return 'day'; } };
export async function renderScheduleEditor(root, stu, { canCoach = false, week = null, student = false, editIdx = null, adding = false } = {}) {
  const keepScroll = $('.drawer-body', root)?.scrollTop || 0;   // 다시 그릴 때 스크롤 위치 유지
  if (!root.firstElementChild) root.innerHTML = '<div class="drawer-body"><div class="empty">불러오는 중</div></div>';
  let rows, cfg = null, allSlots = [], vac = [];
  try {
    [rows, cfg, allSlots, vac] = await Promise.all([
      loadStudentSchedules(stu.id),
      canCoach ? getCoachConfig() : null,
      canCoach ? loadCoachingRows() : [],
      loadVacations(),
    ]);
    withTerm(rows, stu.school, vac);
  } catch (e) { root.innerHTML = `<div class="drawer-body"><p class="err">불러오기 실패: ${esc(e.message)}</p></div>`; return; }

  const t = today();
  const thisMon = mondayOf(t);
  const mon = week && week >= addDays(thisMon, -28) ? week : thisMon;
  // 코칭: 학기 = 하나, 방학 = 플랜 · 점검 (지금 운영 중인 쪽만)
  const cTypes = COACH_TYPES[coachMode()];
  const coachOf = (type) => rows.filter((r) => r.category === '코칭' && r.valid_from <= t && (!r.valid_to || r.valid_to >= t) && (cTypes.length === 1 || coachTypeOf({ ...r, term: '방학' }) === type)).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];
  const groups = groupSchedules(rows.filter((r) => r.category !== '코칭' && r.category !== ARRIVE && !r.makeup && (!r.valid_to || r.valid_to >= t)));
  // 기간이 정해진 일정만 따로: 이번 주만 · ~12/31까지 · 12/1부터
  const md2 = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const curTerm = termFn(stu.school, vac)(t);
  const gap = rows.gap, gapArr = gapArrivals(rows);   // 방학 사이(겨울 · 봄방학이 나뉜 학교만)
  // 요일 줄이기: 3일 이상 이어지면 '월~금'
  const dayRun = (ws) => {
    const w = [...ws].sort((a, b) => a - b), out = [];
    for (let i = 0; i < w.length; ) {
      let j = i; while (j + 1 < w.length && w[j + 1] === w[j] + 1) j++;
      out.push(j - i >= 2 ? `${DOW[w[i]]}~${DOW[w[j]]}` : w.slice(i, j + 1).map((d) => DOW[d]).join(' '));
      i = j + 1;
    }
    return out.join(' ');
  };
  const limitLabel = (g) => {
    if (g.valid_to) return g.valid_from >= thisMon && g.valid_to <= addDays(thisMon, 6) ? '이번 주만' : `~${md2(g.valid_to)}까지`;
    return g.valid_from > t ? `${md2(g.valid_from)}부터` : '';
  };
  const f = { category: '학원', weekdays: [], period: 'always', term: '', same: true, time: { start: '', end: '' }, times: {} };
  const again = (opts = {}) => renderScheduleEditor(root, stu, { canCoach, student, week: mon, ...opts });
  const editing = editIdx != null ? groups[editIdx] : null;
  if (editing) { f.category = editing.category; f.weekdays = [...editing.weekdays]; f.time = { start: hm(editing.start_time), end: hm(editing.end_time) }; f.term = editing.term || ''; f.period = editing.valid_to ? 'range' : 'always'; f.subject = editing.subject || (editing.subject === '' ? '기타' : null); f.detail = editing.subject_detail || null; }
  const mine = (g) => !student || g.category === '학원';
  // 학원은 이름을 따로 적지 않음: 과목(+ 세부 과목명)으로 자동 — '수학학원', '수학 미적분', '생명과학학원'
  const acTitle = () => { const dt = ($('#a-dt', root)?.value || '').trim(), sub = f.subject === '기타' ? '' : f.subject;
    return ACADEMY_DETAILS[f.subject] ? `${f.detail || f.subject}학원` : dt ? `${sub ? sub + ' ' : ''}${dt}` : `${sub || '기타 '}학원`; };
  const summary = (title, days, start, end) => `${title} ${days.map((d) => DOW[d]).join(' ')} ${hm(start)}~${hm(end)}`;
  const log = (action, text) => (student ? logScheduleRequest(stu.id, action, text).catch(() => {}) : null);

  // 요일별 보기: 월~토 한 줄씩, 그날 가는 곳을 시간순으로 (지금 시기 것만 · 학교는 아래 하교 칸에 있으니 뺌)
  function dayHtml() {
    const vis = groups.map((g, i) => [g, i]).filter(([g]) => g.category !== '코칭' && g.category !== '학교' && (!g.term || g.term === curTerm) && g.valid_from <= addDays(thisMon, 6));
    if (!vis.length) return '<p class="se-none">등록된 일정이 없습니다</p>';
    return `<div class="se-days">${weekDays().map((d) => {
      const day = vis.filter(([g]) => g.weekdays.includes(d)).sort((a, b) => (hm(a[0].start_time) < hm(b[0].start_time) ? -1 : 1));
      return `<div class="se-day${d === isoDow(t) ? ' is-today' : ''}"><h5>${DOW[d]}</h5><div class="se-dl">${day.map(([g, i]) => `<button type="button" class="se-dv" data-pick="${i}"${mine(g) ? '' : ' disabled'}>
        <b>${esc(g.title)}</b><span>${hm(g.start_time)}<i>~</i>${hm(g.end_time)}</span></button>`).join('') || '<span class="se-dn">없음</span>'}</div></div>`;
    }).join('')}</div>`;
  }
  // 같은 이름끼리 한 줄: 이름(과목) | 요일 · 시간 줄들 | ›   (학기만 · 방학만이면 작게 표시)
  function listHtml() {
    const vis = groups.map((g, i) => [g, i]).filter(([g]) => g.category !== '코칭');
    const blocks = new Map();
    for (const [g, i] of vis) {
      const k = `${g.category}|${g.title}`;
      if (!blocks.has(k)) blocks.set(k, []);
      // 학기 · 방학 둘 다 같은 시간이면 한 번만
      const dup = blocks.get(k).find(([x]) => x.start_time === g.start_time && x.end_time === g.end_time && x.weekdays.join() === g.weekdays.join());
      if (!dup) blocks.get(k).push([g, i]);
    }
    const ORD = { 학교: 0, 학원: 1, 기타: 2 };
    const list = [...blocks.values()].sort((a, b) => (ORD[a[0][0].category] - ORD[b[0][0].category]) || a[0][0].title.localeCompare(b[0][0].title, 'ko'));
    if (!list.length) return '<p class="se-none">등록된 일정이 없습니다</p>';
    const termTxt = (g) => (g.category === '학교' ? '' : termLabel(g.term));
    return `<div class="se-list">${list.map((bl) => {
      const g0 = bl[0][0], ro = !mine(g0);
      // 지금(학기/방학)에 해당하는 줄 먼저 · 아닌 줄은 흐리게 아래로
      const now = (g) => (!g.term || g.term === curTerm || g.category === '학교' ? 0 : 1);
      bl.sort((a, b) => now(a[0]) - now(b[0]) || a[0].weekdays[0] - b[0].weekdays[0] || (a[0].start_time < b[0].start_time ? -1 : 1));
      const sub = g0.category === '학원' ? (g0.subject ? subjectLabel(g0) : '') : g0.category === '기타' ? '기타' : '';
      return `<div class="se-row${ro ? ' ro' : ''}">
        <div class="se-name"><b>${esc(g0.title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
        <div class="se-lines">${bl.map(([g, i]) => { const tl = [termTxt(g), limitLabel(g)].filter(Boolean).join(', '); return `<button type="button" class="se-line${now(g) ? ' later' : ''}" data-pick="${i}"${ro ? ' disabled' : ''}>
          <span class="se-d">${dayRun(g.weekdays)}</span><span class="se-t">${hm(g.start_time)} – ${hm(g.end_time)}</span>${tl ? `<span class="se-x">${esc(tl)}</span>` : '<span class="se-x"></span>'}${ro ? '' : '<i class="se-chev" aria-hidden="true"></i>'}</button>`; }).join('')}</div>
      </div>`;
    }).join('')}</div>`;
  }

  root.innerHTML = `
    <div class="drawer-body${student || editing || adding ? '' : ' se-2col' + (sideOpen === stu.id ? '' : ' se-only')}">
      <section class="wk"${student || editing || adding ? ' hidden' : ''}>
        <div class="wk-head">
          <h4>주간 시간표</h4>
          <div class="wk-nav2">
            <button type="button" class="icon-btn sm" id="wkPrev" aria-label="이전 주"${mon <= addDays(thisMon, -28) ? ' disabled' : ''}>${CHEV_L}</button>
            <span class="wk-label">${mon === thisMon ? '이번 주' : mon === addDays(thisMon, 7) ? '다음 주' : mon === addDays(thisMon, -7) ? '지난 주' : ''} ${short(mon)} ~ ${short(addDays(mon, 5))}</span>
            <button type="button" class="icon-btn sm" id="wkNext" aria-label="다음 주">${CHEV_R}</button>
            ${[0, 1, 2, 3, 4, 5, 6].some((i) => isVacation(stu.school, addDays(mon, i), vac)) ? '<span class="pill pill-green">방학</span>' : ''}
          </div>
          <div class="spacer"></div>
          <div class="wk-legend">${['학교', '학원', '기타', '코칭'].map((c) => `<span class="lg lg-${c}">${c}</span>`).join('')}</div>
          ${student ? '' : `<button type="button" class="btn-mk" id="se-side" aria-expanded="${sideOpen === stu.id}">${sideOpen === stu.id ? '시간표만 보기' : '일정 관리'}</button>`}
          ${mon >= thisMon ? `<button type="button" class="btn-mk" data-makeup="${mon === thisMon ? t : mon}">+ 이번 주 일정</button>` : '<span class="wk-lock">지난 주, 보기만</span>'}
        </div>
        <div class="wk-scroll">${weekGrid(rows, mon, t, HOUR_PX, { fitH: Math.round(Math.min(520, Math.max(300, innerHeight * 0.46))), squeezeSchool: true , nowLine: true })}</div>
      </section>

      <div class="sched-cols${editing || adding ? ' focus' : ''}">
        <div>
          <div class="sched-sec">
            <h4>코칭${cTypes.length > 1 ? ' <small class="h-sub">윈터/썸머스쿨</small>' : ''}</h4>
            ${cTypes.map((type, k) => { const coach = coachOf(type); return `<div class="sched-row">
              <span class="pill ${CAT_PILL['코칭']}">${type || '코칭'}</span>
              <div class="sched-main">${coach ? `<b>${DOW[coach.weekday]}요일 ${hm(coach.start_time)}~${hm(coach.end_time)}</b>` : '<span class="sub">미배정</span>'}
                <span class="sub" data-cw="${k}"></span></div>
              ${canCoach && coach ? `<button type="button" class="btn btn-sm btn-danger-text" data-cx="${k}">해제</button>` : ''}
            </div>
            ${canCoach ? `<div class="coach-pick" data-cp="${k}">
              <div class="seg" data-cd>${[...cfg.days].sort().map((d) => `<button type="button" data-v="${d}">${DOW[d]}</button>`).join('')}</div>
              <div class="input"><select data-ct aria-label="코칭 시간"></select></div>
              <button type="button" class="btn btn-primary btn-sm" data-cs>${coach ? '변경' : '배정'}</button>
            </div>` : ''}`; }).join('')}
          </div>

          ${curTerm === GAP ? '' : `<div class="sched-sec ha-sec">
            <h4>${curTerm === '학기' ? '하교, 등원' : '등원'} <small class="h-sub">${curTerm === '학기' ? '학기 중' : '방학 중'}</small><button type="button" class="link-s ha-mode" id="ha-mode"></button></h4>
            <div class="ha" id="ha"></div>
            <div class="ha-foot"><p class="err" id="ha-err" role="alert"></p><button type="button" class="btn btn-primary btn-sm" id="ha-save" disabled>저장</button></div>
          </div>`}
          <div class="sched-sec se-sec">
            <h4>다니는 곳<span class="se-view" id="se-view" role="group" aria-label="보기">
              <button type="button" data-v="day" aria-label="요일별로 보기" title="요일별">${IC_DAYS}</button><button type="button" data-v="list" aria-label="목록으로 보기" title="목록">${IC_LIST}</button></span></h4>
            <div id="se-box">${seView() === 'day' ? dayHtml() : listHtml()}</div>
          </div>
          ${gap ? `<div class="sched-sec gap-sec">
            <h4>${GAP_LABEL} <small class="h-sub">${short(gap.start)} ~ ${short(gap.end)}</small></h4>
            <div class="sched-row">
              <div class="sched-main">${gapArr.length ? `<b>평일 ${hm(gapArr.find((r) => r.weekday <= 5)?.start_time || '')} 등원</b>${gapArr.find((r) => r.weekday === 6) ? `<span class="sub">토요일 ${hm(gapArr.find((r) => r.weekday === 6).start_time)}</span>` : ''}` : '<span class="gap-no">시간표 미제출</span>'}</div>
              <button type="button" class="btn btn-sm ${gapArr.length ? 'btn-gray' : 'btn-primary'}" id="gap-open">${gapArr.length ? '수정' : '제출'}</button>
            </div></div>` : ''}
        </div>

        ${!editing && !adding ? `<div class="sched-add se-start">
          <button type="button" class="btn btn-primary" id="a-open">${student ? '학원 추가' : '일정 추가'}</button>
          
        </div>` : ''}
        <div class="sched-add se-steps"${!editing && !adding ? ' hidden' : ''}>
          <div class="st-h"><h4>${editing ? `${esc(editing.title)} 변경` : student ? '학원 추가' : '일정 추가'}</h4><span class="st-n" id="st-n">1 / 3</span></div>
          <div class="st-dots" id="st-dots"><i class="on"></i><i></i><i></i></div>
          <div data-step="1">
          ${student ? '' : `<div class="field"><span class="lbl">구분</span><div class="seg seg-wide" id="a-cat">${CATS.map((c) => `<button type="button" data-v="${c}">${c}</button>`).join('')}</div></div>`}
          <div class="field" id="a-titlew"><label for="a-title">이름</label><div class="input"><input id="a-title" placeholder="예: 학교, 운동" autocomplete="off" value="${esc(editing?.title || '')}"></div></div>
          <div class="field" id="a-subw"><span class="lbl">과목</span>
            <div class="chips" id="a-sub">${[...SUBJECTS.filter((x) => x !== '기타'), '기타'].map((x) => `<button type="button" class="chip-t" data-v="${x}">${x}</button>`).join('')}</div>
            <div class="chips sub-det" id="a-det" hidden></div></div>
          <div class="field" id="a-dtw" hidden><label for="a-dt">세부 과목명 <span class="opt">선택</span></label><div class="input"><input id="a-dt" placeholder="예: 미적분, 문법" maxlength="14" autocomplete="off"></div></div>
          </div>
          <div data-step="2" hidden>
          <div class="field"><span class="lbl">요일 <span class="opt">여러 개 골라도 돼요</span></span>
            <div class="chips days" id="a-days">${weekDays().map((d) => `<button type="button" class="chip-t" data-v="${d}">${DOW[d]}</button>`).join('')}</div></div>
          <div class="field"><span class="lbl">시간<button type="button" class="link-s t-mode" id="a-same" hidden></button></span>
            <div id="a-times"></div></div>
          </div>
          <div data-step="3" hidden>
          <div class="field"><span class="lbl">언제까지</span>
            <div class="seg seg-wide" id="a-period"><button type="button" data-v="always">계속</button><button type="button" data-v="week">이번 주만</button><button type="button" data-v="range">기간 지정</button></div></div>
          <div class="row2" id="a-range" hidden>
            <div class="field"><label for="a-from">시작일</label><div class="input"><input id="a-from" type="date" value="${t}"></div></div>
            <div class="field"><label for="a-to">종료일</label><div class="input"><input id="a-to" type="date" value="${addDays(addMonths(t, 1), -1)}"></div></div>
          </div>
          <div class="field"><span class="lbl">학기, 방학 <span class="opt">잘 모르면 '항상'</span></span>
            <div class="seg seg-wide" id="a-term"><button type="button" data-v="">항상</button><button type="button" data-v="학기">학기 중</button><button type="button" data-v="방학">방학 중</button>${gap ? `<button type="button" data-v="${GAP}">${GAP_LABEL}</button>` : ''}</div></div>
          </div>
          <p class="err" id="a-err" role="alert"></p>
          <div class="sched-btns"><button type="button" class="btn btn-gray" id="a-back">취소</button>
          <button type="button" class="btn btn-primary" id="a-next">다음</button>
          <button type="button" class="btn btn-primary" id="a-go" hidden>${editing ? '변경' : '추가'}</button></div>
        </div>
      </div>
    </div>`;

  $('.drawer-body', root).scrollTop = keepScroll;
  $('#wkPrev', root).addEventListener('click', () => again({ week: addDays(mon, -7) }));
  $('#wkNext', root).addEventListener('click', () => again({ week: addDays(mon, 7) }));
  // 시간표 블럭 · 빈 칸 눌러서 휴강 · 보강
  if (mon >= thisMon && !student) wireGridEdit($('.wk', root), { rows, stu, isStudent: student, onChanged: () => again() });   // 지난 주는 잠금

  /* ---------- 코칭 타임 배정 ---------- */
  if (canCoach) cTypes.forEach((type, k) => {
    const coach = coachOf(type), box = $(`[data-cp="${k}"]`, root), warn = $(`[data-cw="${k}"]`, root);
    const pick = { day: coach?.weekday ?? [...cfg.days].sort()[0], time: coach ? hm(coach.start_time) : null };
    const count = (d, tm) => allSlots.filter((r) => r.student_id !== stu.id && r.weekday === d && hm(r.start_time) === tm).length;
    const fixed = rows.filter((r) => r.category !== '코칭' && r.valid_from <= t && !(type && r.category === '학교'));   // 방학에는 학교 수업과 겹침을 안 봄
    const clash = (d, tm) => fixed.find((r) => r.weekday === d && toMin(r.start_time) < toMin(tm) + cfg.minutes && toMin(r.end_time) > toMin(tm));
    const sel = $('[data-ct]', box);
    const drawPick = () => {
      $$('[data-cd] button', box).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === pick.day));
      sel.innerHTML = slotTimes(cfg, pick.day).map((tm) => {
        const n = count(pick.day, tm), c = clash(pick.day, tm);
        return `<option value="${tm}"${tm === pick.time ? ' selected' : ''}>${tm}${n ? ` ${n}명` : ''}${c ? ` ${c.title} 겹침` : ''}</option>`;
      }).join('');
      if (!pick.time || !slotTimes(cfg, pick.day).includes(pick.time)) pick.time = sel.value;
      const c = clash(pick.day, pick.time);
      warn.textContent = c ? `선택한 시간이 ${c.title}(${hm(c.start_time)}~${hm(c.end_time)})과 겹칩니다.` : '';
    };
    $('[data-cd]', box).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { pick.day = Number(b.dataset.v); drawPick(); } });
    sel.addEventListener('change', (e) => { pick.time = e.target.value; drawPick(); });
    drawPick();
    const nm = type ? `${type} 코칭` : '코칭';
    $('[data-cs]', box).addEventListener('click', async () => {
      try { await setCoachingSlot(stu.id, { weekday: pick.day, start: pick.time }, cfg, { type }); toast(`${nm} ${DOW[pick.day]} ${pick.time}`); again(); }
      catch (e) { toast('저장 실패: ' + e.message); }
    });
    $(`[data-cx="${k}"]`, root)?.addEventListener('click', async () => {
      try { await setCoachingSlot(stu.id, null, cfg, { type }); toast(`${nm} 배정 해제`); again(); }
      catch (e) { toast('저장 실패: ' + e.message); }
    });
  });

  $('#gap-open', root)?.addEventListener('click', () => openGapForm(stu, { gap, rows, teacher: !student, onSaved: again }));

  /* ---------- 첫 화면은 시간표만, 버튼으로 일정 관리 칸을 펴고 접음 ---------- */
  $('#se-side', root)?.addEventListener('click', (e) => {
    const body = $('.drawer-body', root), open = body.classList.contains('se-only');
    sideOpen = open ? stu.id : null; body.classList.toggle('se-only', !open);
    e.currentTarget.textContent = open ? '시간표만 보기' : '일정 관리'; e.currentTarget.setAttribute('aria-expanded', String(open));
    if (open) { const c = $('.sched-cols', root); c.classList.remove('fx-in'); void c.offsetWidth; c.classList.add('fx-in'); }
  });
  /* ---------- 다니는 곳: 요일별 / 목록 ---------- */
  $$('#se-view button', root).forEach((b) => b.classList.toggle('on', b.dataset.v === seView()));
  $('#se-view', root).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.v === seView()) return;
    try { localStorage.setItem('molip-se-view', b.dataset.v); } catch { /* 저장 못 해도 됨 */ }
    again();
  });

  /* ---------- 요일별 하교 · 몰입관 등원 시각 ---------- */
  if ($('#ha', root)) {
    const school = curTerm === '학기', cur = dayTimes(rows, curTerm, t), DAYS = [1, 2, 3, 4, 5];
    const val = Object.fromEntries(DAYS.map((d) => [d, { out: cur[d].out, in: cur[d].in }]));
    const allSame = () => DAYS.every((d) => val[d].out === val[1].out && val[d].in === val[1].in);
    let same = allSame();
    const inp = (d, k) => `<div class="input"><input type="time" step="600" data-t10 data-ha="${k}" data-d="${d}" value="${val[d || 1][k]}" aria-label="${d ? DOW[d] + '요일 ' : ''}${k === 'out' ? '하교' : '몰입관 등원'}"></div>`;
    const draw = () => {
      $('#ha-mode', root).textContent = same ? '요일마다 다르게' : '모두 같은 시간';
      $('#ha', root).innerHTML = `<div class="ha-row ha-head${school ? '' : ' one'}"><span></span>${school ? '<span>하교</span>' : ''}<span>몰입관 등원</span></div>
        ${(same ? [0] : DAYS).map((d) => `<div class="ha-row${school ? '' : ' one'}"><span class="ha-d">${d ? DOW[d] : '월~금'}</span>${school ? inp(d, 'out') : ''}${inp(d, 'in')}</div>`).join('')}`;
    };
    const dirty = () => DAYS.some((d) => val[d].out !== cur[d].out || val[d].in !== cur[d].in);
    draw();
    $('#ha', root).addEventListener('input', (e) => {
      const i = e.target.closest('[data-ha]'); if (!i) return;
      const d = Number(i.dataset.d);
      (d ? [d] : DAYS).forEach((x) => { val[x][i.dataset.ha] = i.value; });
      $('#ha-err', root).textContent = ''; $('#ha-save', root).disabled = !dirty();
    });
    $('#ha-mode', root).addEventListener('click', () => { same = !same; if (same) DAYS.forEach((d) => { val[d] = { ...val[1] }; }); draw(); $('#ha-save', root).disabled = !dirty(); });
    $('#ha-save', root).addEventListener('click', async (e) => {
      const bad = DAYS.find((d) => val[d].out && val[d].in && toMin(val[d].in) <= toMin(val[d].out));
      if (bad) return ($('#ha-err', root).textContent = `${DOW[bad]}요일 등원 시각이 하교보다 늦어야 합니다.`);
      e.currentTarget.disabled = true;
      try {
        await saveDayTimes(stu.id, curTerm, cur, val);
        const txt = DAYS.filter((d) => val[d].out !== cur[d].out || val[d].in !== cur[d].in).map((d) => `${DOW[d]}${school && val[d].out ? ` 하교 ${val[d].out}` : ''}${val[d].in ? ` 등원 ${val[d].in}` : ''}`).join(', ');
        await log('변경', `하교, 등원 시각: ${txt}`);
        toast('저장했습니다'); again();
      } catch (x) { $('#ha-err', root).textContent = '저장 실패: ' + x.message; e.currentTarget.disabled = false; }
    });
  }

  /* ---------- 일정 추가 ---------- */
  const paint = () => {
    if (student) f.category = '학원';
    $$('#a-cat button', root).forEach((b) => b.classList.toggle('on', b.dataset.v === f.category));
    $$('#a-days button', root).forEach((b) => b.classList.toggle('on', f.weekdays.includes(Number(b.dataset.v))));
    $$('#a-period button', root).forEach((b) => b.classList.toggle('on', b.dataset.v === f.period));
    $('#a-range', root).hidden = f.period !== 'range';
    $$('#a-term button', root).forEach((b) => b.classList.toggle('on', b.dataset.v === f.term));
    // 학원 과목: 직접 선택 (과학·사회는 세부 과목까지)
    $('#a-subw', root).hidden = f.category !== '학원';
    $('#a-titlew', root).hidden = f.category === '학원';
    $('#a-dtw', root).hidden = f.category !== '학원' || !f.subject || !!ACADEMY_DETAILS[f.subject];
    $$('#a-sub button', root).forEach((b) => b.classList.toggle('on', b.dataset.v === f.subject));
    const dets = ACADEMY_DETAILS[f.subject], det = $('#a-det', root);
    det.hidden = !dets;
    if (dets) det.innerHTML = dets.map((x) => `<button type="button" class="chip-t${x === f.detail ? ' on' : ''}" data-v="${x}">${x}</button>`).join('');
  };
  $('#a-sub', root).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (f.subject !== b.dataset.v) f.detail = null;
    f.subject = b.dataset.v; $('#a-err', root).textContent = ''; paint();
  });
  $('#a-det', root).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    f.detail = f.detail === b.dataset.v ? null : b.dataset.v; paint();
  });
  // 단계: 1 이름·과목 → 2 요일·시간 → 3 언제까지 (기본값 그대로 추가 가능)
  let step = 1;
  const showStep = () => {
    $$('[data-step]', root).forEach((x) => { x.hidden = Number(x.dataset.step) !== step; });
    $$('#st-dots i', root).forEach((x, i) => x.classList.toggle('on', i < step));
    $('#st-n', root).textContent = `${step} / 3`;
    $('#a-back', root).textContent = step === 1 ? '취소' : '이전';
    $('#a-next', root).hidden = step === 3; $('#a-go', root).hidden = step !== 3;
    $('#a-err', root).textContent = '';
  };
  const stepOk = () => {
    const err = $('#a-err', root);
    if (step === 1) {
      if (f.category !== '학원' && !$('#a-title', root).value.trim()) return (err.textContent = '이름을 입력하세요.', false);
      if (f.category === '학원' && !f.subject) return (err.textContent = '과목을 고르세요.', false);
    }
    if (step === 2) {
      if (!f.weekdays.length) return (err.textContent = '요일을 고르세요.', false);
      const bad = f.weekdays.some((d) => { const v = tOf(d); return !v.start || !v.end || toMin(v.end) <= toMin(v.start); });
      if (bad) return (err.textContent = '시간을 확인하세요.', false);
    }
    return true;
  };
  $('#a-open', root)?.addEventListener('click', () => again({ adding: true }));
  // 고치는 학원: 이름에서 세부 과목명 되살림 ('수학 미적분' → 미적분)
  if (editing?.category === '학원' && !ACADEMY_DETAILS[f.subject] && editing.title && !/학원$/.test(editing.title)) $('#a-dt', root).value = editing.title.replace(new RegExp('^' + (f.subject || '') + '\\s*'), '');
  if ((adding || editing) && f.category !== '학원') setTimeout(() => $('#a-title', root)?.focus(), 50);
  $('#a-next', root).addEventListener('click', () => { if (stepOk()) { step++; showStep(); } });
  $('#a-back', root).addEventListener('click', () => { if (step > 1) { step--; showStep(); } else again({ editIdx: null }); });
  showStep();
  $$('[data-edit]', root).forEach((b) => b.addEventListener('click', () => again({ editIdx: Number(b.dataset.edit) })));
  $('#a-cat', root)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { f.category = b.dataset.v; paint(); drawTimes(); } });
  $('#a-term', root).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { f.term = b.dataset.v; paint(); } });
  $('#a-period', root).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { f.period = b.dataset.v; paint(); } });
  $('#a-days', root).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = Number(b.dataset.v);
    f.weekdays = f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d].sort();
    paint(); drawTimes();
  });
  // 시간: 기본은 고른 요일 모두 같은 시간, "요일마다 다르게"를 누르면 요일별로 입력
  const tOf = (d) => (f.same ? f.time : (f.times[d] ||= { ...f.time }));
  const tStep = () => (f.category === '학원' ? 'step="1800" data-t30' : 'step="600" data-t10');   // 학원은 30분 단위
  function drawTimes() {
    const multi = f.weekdays.length > 1;
    if (!multi) f.same = true;
    const sw = $('#a-same', root); sw.hidden = !multi; sw.textContent = f.same ? '요일마다 다르게' : '모두 같은 시간';
    const row = (d) => { const v = tOf(d); return `<div class="t-row">${d ? `<span class="t-day">${DOW[d]}</span>` : ''}
      <div class="input"><input type="time" ${tStep()} data-t="start" data-d="${d}" value="${v.start}" aria-label="시작"></div><span class="t-sep">~</span>
      <div class="input"><input type="time" ${tStep()} data-t="end" data-d="${d}" value="${v.end}" aria-label="종료"></div></div>`; };
    $('#a-times', root).innerHTML = f.same || !multi ? row(0) : f.weekdays.map(row).join('');
  }
  $('#a-times', root).addEventListener('input', (e) => { const i = e.target.closest('[data-t]'); if (i) tOf(Number(i.dataset.d))[i.dataset.t] = i.value; });
  $('#a-same', root).addEventListener('click', () => {
    if (f.same) f.weekdays.forEach((d) => { f.times[d] = { ...f.time }; });   // 같은 시간에서 시작
    f.same = !f.same; drawTimes();
  });
  paint(); drawTimes();

  $('#a-go', root).addEventListener('click', async () => {
    const err = $('#a-err', root);
    const title = f.category === '학원' ? (f.subject ? acTitle() : '') : $('#a-title', root).value.trim();
    const from = $('#a-from', root).value, to = $('#a-to', root).value;
    if (!title) return (err.textContent = f.category === '학원' ? '과목을 선택하세요.' : '이름을 입력하세요.');
    if (!f.weekdays.length) return (err.textContent = '요일을 선택하세요.');
    // 같은 시간끼리 묶어서 저장
    const slots = new Map();
    for (const d of f.weekdays) { const v = tOf(d); const k = `${v.start}|${v.end}`; if (!slots.has(k)) slots.set(k, { ...v, days: [] }); slots.get(k).days.push(d); }
    if ([...slots.values()].some((v) => !v.start || !v.end || toMin(v.end) <= toMin(v.start))) return (err.textContent = '시간을 확인하세요.');
    if (f.period === 'range' && (!from || !to || to < from)) return (err.textContent = '기간을 확인하세요.');
    if (f.category === '학원' && !f.subject) return (err.textContent = '과목을 선택하세요.');
    const btn = $('#a-go', root); btn.disabled = true; err.textContent = '';
    try {
      if (editing) await endSchedule(editing);
      // 과목: 기타 = '' (학원 숙제 연결 안 함)
      const ac = f.category === '학원';
      const subject = ac ? (f.subject === '기타' ? '' : f.subject) : null;
      const subject_detail = ac && ACADEMY_DETAILS[f.subject] ? f.detail : null;
      for (const v of slots.values()) await addSchedule({ student_id: stu.id, category: f.category, title, weekdays: v.days, start: v.start, end: v.end, period: f.period, from, to, subject, subject_detail, term: f.term || null });
      const now = [...slots.values()].map((v) => summary(title, v.days, v.start, v.end)).join(', ');
      if (editing) await log('변경', `${summary(editing.title, editing.weekdays, editing.start_time, editing.end_time)} → ${now}`);
      else await log('추가', now);
      toast(editing ? '일정이 변경되었습니다' : '일정이 추가되었습니다'); again({ editIdx: null });
    } catch (e) { err.textContent = '저장 실패: ' + e.message; btn.disabled = false; }
  });

  // 일정 줄을 누르면 할 일을 하나씩
  $$('[data-pick]', root).forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.pick), g = groups[i];
    const m = sheet(`<div class="modal modal-s se-act" role="dialog" aria-label="${esc(g.title)}">
      <div class="drawer-head"><h3>${esc(g.title)}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
      <div class="drawer-body"><p class="se-act-w">${dayRun(g.weekdays)}, ${hm(g.start_time)} – ${hm(g.end_time)}</p>
        <button type="button" class="se-big" id="sx-edit"><b>시간, 요일 바꾸기</b><span>바뀐 시간으로 다시 정해요</span></button>
        <button type="button" class="se-big warn" id="sx-del"><b>그만 다녀요</b><span>오늘부터 시간표에서 빠져요</span></button>
      </div></div>`, 'center');
    $('#sx-edit', m).addEventListener('click', () => { m.close(); again({ editIdx: i }); });
    $('#sx-del', m).addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!btn.classList.contains('arm')) { btn.classList.add('arm'); btn.querySelector('span').textContent = '한 번 더 누르면 빠져요'; return; }
      btn.disabled = true;
      try { await endSchedule(g); await log('삭제', summary(g.title, g.weekdays, g.start_time, g.end_time)); m.close(); toast(`${g.title}을(를) 뺐어요`); again({ editIdx: null }); }
      catch (x) { toast('삭제 실패: ' + x.message); btn.disabled = false; }
    });
  }));

  // 삭제: 두 번 눌러 확인 (이미 시작된 일정은 어제까지로 종료되어 기록 보존)
  $$('[data-del]', root).forEach((b) => {
    let armed = false;
    b.addEventListener('click', async () => {
      if (!armed) { armed = true; b.classList.add('armed'); setTimeout(() => { armed = false; b.classList.remove('armed'); }, 3000); return; }
      const g = groups[Number(b.dataset.del)];
      try { await endSchedule(g); await log('삭제', summary(g.title, g.weekdays, g.start_time, g.end_time)); await fadeOut(b.closest('.sched-row') || b.closest('li')); toast('일정이 삭제되었습니다'); again({ editIdx: null }); }
      catch (e) { toast('삭제 실패: ' + e.message); }
    });
  });
}

/* ---------- 주간 시간표 (월~일 × 08~23시) ----------
   opt.fitH: 본문 높이(px)를 지정하면 그 높이에 맞춤
   opt.squeezeSchool: 학교 있는 주중은 학교 시간을 줄이고 오후·저녁을 크게 (주말은 고르게, 시간 눈금 따로) */
// 지금 시각(분, 한국 시간)
const nowMin = () => { const k = new Date(Date.now() + 9 * 3600e3); return k.getUTCHours() * 60 + k.getUTCMinutes(); };
// 1분마다 파란 줄 위치만 옮김 (시간표를 다시 그리지 않음)
setInterval(() => {
  document.querySelectorAll('.wk-now').forEach((el) => {
    const top = Number(el.dataset.y0) + (nowMin() - Number(el.dataset.m0)) * Number(el.dataset.rate);
    el.style.top = `${Math.min(Number(el.dataset.max), Math.max(0, top))}px`;
  });
}, 60000);

// 점선 = 처음부터 기간을 정한 일정(이번 주만 · 기간 지정 · 그날만 기타). 시간을 바꾸느라 끝낸 일정(나중에 끝 날짜를 넣은 것)은 점선 아님
const isTemp = (it) => {
  if (!it.valid_to || (it.makeup && it.category === '학원')) return false;
  if (it.makeup) return true;
  const ended = it.created_at && it.updated_at && Date.parse(it.updated_at) - Date.parse(it.created_at) > 60000;
  return !ended;
};
export function weekGrid(rows, mon, t, hourPx = HOUR_PX, opt = {}) {
  const RANGE = DAY_END - DAY_START;
  const termAt = opt.termAt || rows.termAt;
  const H = opt.fitH ?? (RANGE / 60) * hourPx;
  const sun = addDays(mon, 6);
  const dayItems = (d) => {
    const date = addDays(mon, d - 1);
    // 그 날짜에 유효한 일정. '계속' 일정은 그 주 안에 시작했으면 주 전체에 표시(주간 패턴으로 보기)
    return rows
      .filter((r) => r.weekday === d && (r.valid_to ? r.valid_from <= date && r.valid_to >= date : r.valid_from <= sun))
      // 이번 주 중간에 바꾼 일정: 바꾸기 전 날짜엔 새 일정을 미리 안 보여줌 (두 개로 보이는 것 방지)
      //  바꾼 것으로 보는 경우 — 이번 주에 끝난 같은 종류 일정이 있고, 코칭이거나 · 이름이 같거나 · 같은 요일에 그날 실제로 있던 일정
      .filter((r) => r.valid_to || r.valid_from <= date || !rows.some((o) => o !== r && !o.makeup && o.category === r.category
        && o.valid_to && o.valid_to >= mon && o.valid_to < r.valid_from
        && (r.category === '코칭' || o.title === r.title || (o.weekday === r.weekday && o.valid_from <= date && o.valid_to >= date))))
      .filter((r) => r.category !== ARRIVE && (!termAt || termOk(r, termAt(date))))   // 학기 / 방학 / 방학 사이
      .filter((r) => toMin(r.end_time) > DAY_START && toMin(r.start_time) < DAY_END)
      .sort((a, b) => toMin(a.start_time) - toMin(b.start_time));
  };
  const WD = weekDays(), items = WD.map(dayItems);   // 일요일은 여는 날일 때만 보임

  // 눈금(scale): 분 → 높이(px)
  const mkScale = (sq) => {
    const units = (RANGE - (sq ? (sq.to - sq.from) * (1 - sq.ratio) : 0)) / 60;
    const px = H / units;
    const y = (m) => {
      m = Math.min(Math.max(m, DAY_START), DAY_END);
      if (!sq) return ((m - DAY_START) / 60) * px;
      const inSq = Math.max(0, Math.min(m, sq.to) - sq.from);
      return (((m - DAY_START) - inSq + inSq * sq.ratio) / 60) * px;
    };
    const inSqH = (h) => !!sq && h * 60 > sq.from && h * 60 < sq.to;
    return { y, px, inSqH };
  };
  let sq = null;
  if (opt.squeezeSchool) {
    const sch = items.slice(0, 5).flat().filter((r) => r.category === '학교');
    if (sch.length) sq = {
      from: Math.max(DAY_START, Math.min(...sch.map((r) => toMin(r.start_time)))),
      to: Math.min(DAY_END, Math.max(...sch.map((r) => toMin(r.end_time)))), ratio: 0.35,
    };
  }
  const W = mkScale(sq), E = opt.splitWeekend ? mkScale(null) : W;
  const split = !!sq && !!opt.splitWeekend;   // 주중·주말 눈금이 다르면 주말 앞에 눈금 한 줄 더
  const hours = [];
  for (let h = DAY_START / 60; h <= DAY_END / 60; h++) hours.push(h);

  const lines = (S) => hours.map((h) => `<i class="wk-ln${S.inSqH(h) ? ' sq' : ''}" style="top:${S.y(h * 60)}px"></i>`).join('');
  const axis = (S, cls = '') => `<div class="wk-axis${cls}"><div class="wk-day"></div><div class="wk-body" style="height:${H}px">
      ${hours.filter((h) => !S.inSqH(h) || h % 2 === 0).map((h) => `<span style="top:${S.y(h * 60)}px">${h}</span>`).join('')}</div></div>`;

  const col = (d) => {
    const S = d <= 5 ? W : E;
    const date = addDays(mon, d - 1);
    const its = items[d - 1];
    // 겹치는 일정끼리만 나란히 (겹침 묶음별로 칸 나누기)
    let cluster = [], clusterEnd = -1;
    const flush = () => { const n = Math.max(...cluster.map((c) => c._lane)) + 1; cluster.forEach((c) => { c._n = n; }); cluster = []; };
    const offAt = (it) => !!it._off?.has(date);
    const ovl = (a, b) => toMin(a.start_time) < toMin(b.end_time) && toMin(b.start_time) < toMin(a.end_time);
    const offs = its.filter(offAt);
    for (const it of its) {
      // 휴강 블럭은 칸 나누기에서 빼고, 겹치는 일정이 있으면 서로 80% 로 엇갈려 쌓음
      if (offAt(it)) { it._lane = 0; it._n = 1; it._stack = its.some((o) => o !== it && !offAt(o) && ovl(o, it)) ? 'under' : null; continue; }
      it._stack = offs.some((o) => ovl(o, it)) ? 'over' : null;
      const s0 = toMin(it.start_time);
      if (cluster.length && s0 >= clusterEnd) flush();
      const used = cluster.filter((c) => toMin(c.end_time) > s0).map((c) => c._lane);
      let li = 0; while (used.includes(li)) li++;
      it._lane = li; cluster.push(it);
      clusterEnd = Math.max(clusterEnd, toMin(it.end_time));
    }
    if (cluster.length) flush();
    const blocks = its.map((it) => {
      const n = it._n || 1;
      const top = S.y(toMin(it.start_time)), h = Math.max(16, S.y(toMin(it.end_time)) - top);
      const off = offAt(it), thin = h < 40;
      // 겹칠 때: 휴강은 제자리에서 같은 비율로 90% 축소(가운데) + 흐리게, 겹친 일정은 원래 자리 그대로 그 위에
      const geo = `left:calc(${(it._lane / n) * 100}% + 2px);width:calc(${100 / n}% - 4px)`;
      return `<div class="blk blk-${it.category}${isTemp(it) ? ' temp' : ''}${thin ? ' thin' : ''}${off ? ' off' : ''}${it._stack ? ' st-' + it._stack : ''}${it.makeup && it.category === '학원' ? ' mk' : ''}" data-sid="${esc(String(it.id))}" data-date="${date}" style="top:${top}px;height:${h - 2}px;${geo}"
        title="${esc(`${it.title} ${hm(it.start_time)}~${hm(it.end_time)}`)}">
        ${(() => { const tag = off ? '<em class="blk-tag">휴강</em>' : it.makeup && it.category === '학원' ? '<em class="blk-tag">보강</em>' : ''; const name = esc(it.category === '코칭' ? `${/^(플랜|점검) 코칭$/.test(it.title || '') ? it.title.slice(0, 2) : '코칭'} ${hm(it.start_time)}` : it.title);
          return thin ? `<b>${tag}${name}</b>` : `${tag}<b>${name}</b><span>${hm(it.start_time)}~<wbr>${hm(it.end_time)}</span>`; })()}</div>`;
    }).join('');
    // 지금 시각 파란 줄 (오늘 칸, 시간표 범위 안일 때)
    let now = '';
    if (opt.nowLine && date === t) {
      const m = nowMin();
      if (m >= DAY_START && m <= DAY_END) {
        const y0 = S.y(m), rate = (S.y(Math.min(DAY_END, m + 30)) - y0) / Math.max(1, Math.min(DAY_END, m + 30) - m);
        now = `<i class="wk-now" style="top:${y0}px" data-m0="${m}" data-y0="${y0}" data-rate="${rate}" data-max="${H}" aria-hidden="true"></i>`;
      }
    }
    const ticks = [];
    for (let m = DAY_START; m <= DAY_END; m += 30) ticks.push([m, Math.round(S.y(m))]);
    const vac = termAt?.(date) === '방학';
    const arr = rows.find((r) => r.category === ARRIVE && r.term === (termAt?.(date) || '학기') && r.weekday === d && r.valid_from <= date && (!r.valid_to || r.valid_to >= date)) || null;
    const arrive = arr && toMin(arr.start_time) >= DAY_START && toMin(arr.start_time) <= DAY_END ? `<i class="wk-arr" style="top:${S.y(toMin(arr.start_time))}px">등원 ${hm(arr.start_time)}</i>` : '';
    return `<div class="wk-col${date === t ? ' today-col' : ''}${d >= 6 && !split ? ' wk-wkend' : ''}${vac ? ' vac' : ''}">
      <div class="wk-day">${DOW[d]}<span>${Number(date.slice(8))}</span></div>
      <div class="wk-body" style="height:${H}px" data-date="${date}" data-ticks="${ticks.map((x) => x.join(':')).join(',')}">${lines(S)}${blocks}${arrive}${now}${rows.schoolAt?.(date) ? '<i class="wk-school" title="방학 중 등교일">학교</i>' : ''}</div></div>`;
  };

  const wkend = WD.filter((d) => d > 5);
  return `<div class="wk-grid${split ? ' split' : ''}${wkend.length > 1 ? ' wk-7' : ''}">
    ${axis(W)}${[1, 2, 3, 4, 5].map(col).join('')}${split ? axis(E, ' wk-axis2') : ''}${wkend.map(col).join('')}
  </div>`;
}

const PEN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
const CHEV_L = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const CHEV_R = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
