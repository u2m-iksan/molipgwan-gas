// 상담 화면 왼쪽 "상담 참고사항" 패널
//  ① 계획 이행도 (최근 마감 계획)  ② 과목별 순공시간 (학생 스톱워치)  ③ 최근 시험 요약 · 성적 · 시험 총평
// 학생 화면(스톱워치·진행률)과 성적 입력(5-6)을 만들면 데이터가 채워진다.
import { loadCampGoal, planEnd } from '../data/camp.js';
import { $, esc, X } from '../ui.js';
import { sb } from '../sb.js';
import { today, addDays, short } from '../date.js';
import { loadStudentExams, summarize, subjectTrend } from '../data/exams.js';
import { summaryCard } from '../views/exam-summary.js';

const check = (r) => { if (r.error) throw r.error; return r.data || []; };
const empty = (m) => `<div class="ep-empty">${m}</div>`;
const dur = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
const md = (d) => short(d).replace(/\(.\)/, '');

function goalHtml(stu) {
  const tags = (arr, cls) => (arr || []).map((x) => `<span class="ep-tag ${cls}">${esc(x)}</span>`).join('');
  const habits = (stu.habits || []).filter(Boolean);
  if (!stu.goal && !stu.strong_subjects?.length && !stu.weak_subjects?.length && !habits.length) return empty('신규생 상담에서 입력합니다.');
  return `${stu.goal ? `<p class="ep-goal">${esc(stu.goal)}</p>` : ''}
    ${stu.strong_subjects?.length || stu.weak_subjects?.length ? `<div class="ep-tags">${tags(stu.strong_subjects, 'st')}${tags(stu.weak_subjects, 'wk')}</div>` : ''}
    ${habits.length ? `<ol class="ep-habits">${habits.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}`;
}

export async function refPanel(el, stu, { onClose } = {}) {
  el.innerHTML = `
    <div class="ep-head"><h4>상담 참고사항</h4><button type="button" class="icon-btn sm ep-x" aria-label="접기">${X}</button></div>
    <div class="ep-body">
      <section class="ep-sec" data-s="camp" hidden><h5></h5></section>
      <section class="ep-sec"><h5>학생 목표</h5>${goalHtml(stu)}</section>
      <section class="ep-sec" data-s="rate"><h5>계획 이행도</h5>${empty('불러오는 중')}</section>
      <section class="ep-sec" data-s="time"><h5>과목별 순공시간</h5>${empty('불러오는 중')}</section>
      <section class="ep-sec" data-s="exam"><h5>최근 시험</h5>${empty('불러오는 중')}</section>
      <section class="ep-sec" data-s="fb"><h5>성적 피드백</h5>${empty('등록된 피드백이 없습니다.')}</section>
    </div>`;
  $('.ep-x', el).addEventListener('click', () => onClose?.());
  const fill = (s, html) => { const sec = $(`[data-s=${s}]`, el); sec.innerHTML = sec.querySelector('h5').outerHTML + html; };
  const safe = (s, fn) => fn().catch((e) => fill(s, empty('불러오기 실패: ' + esc(e.message))));

  loadCampGoal(stu.id).then((g) => { if (!g) return; const x = $('[data-s=camp]', el); x.innerHTML = `<h5>${esc(g.camp)} 목표</h5><p class="ep-goal">${esc(g.goal)}</p>`; x.hidden = false; }).catch(() => {});

  // ① 계획 이행도: 최근 마감 계획 4개 (평균 + 과목별)
  safe('rate', async () => {
    const plans = check(await sb.from('plans').select('id,start_date,due_date,status').eq('student_id', stu.id)
      .eq('status', '마감').order('start_date', { ascending: false }).limit(4));
    if (!plans.length) return fill('rate', empty('마감된 계획이 없습니다.'));
    const items = check(await sb.from('plan_items').select('plan_id,subject,final_rate').in('plan_id', plans.map((p) => p.id)));
    fill('rate', `<ul class="ep-rates">${plans.map((p) => {
      const its = items.filter((i) => i.plan_id === p.id && i.final_rate != null);
      const avg = its.length ? Math.round(its.reduce((a, i) => a + i.final_rate, 0) / its.length) : null;
      const low = avg != null && avg <= 49 ? 'low' : '';
      return `<li>
        <div class="ep-row"><span class="ep-date">${md(p.start_date)} ~ ${p.due_date ? md(planEnd(p)) : ''}</span>
          <b class="${low}">${avg != null ? avg + '%' : '-'}</b></div>
        <span class="ep-bar"><i class="${low}" style="width:${avg ?? 0}%"></i></span>
        ${its.length ? `<p class="ep-subs">${its.map((i) => `${esc(i.subject)} <b class="${i.final_rate <= 49 ? 'low' : ''}">${i.final_rate}</b>`).join(', ')}</p>` : ''}
      </li>`;
    }).join('')}</ul>`);
  });

  // ② 과목별 순공시간: 진행 중인 계획 기간 (없으면 최근 7일)
  safe('time', async () => {
    const open = check(await sb.from('plans').select('start_date').eq('student_id', stu.id).neq('status', '마감').limit(1))[0];
    const from = open?.start_date && open.start_date <= today() ? open.start_date : addDays(today(), -6);
    const rows = check(await sb.from('study_sessions').select('subject,net_seconds,study_date').eq('student_id', stu.id).gte('study_date', from));
    const by = new Map();
    for (const r of rows) if (r.net_seconds) by.set(r.subject, (by.get(r.subject) || 0) + r.net_seconds);
    const list = [...by.entries()].sort((a, b) => b[1] - a[1]);
    const total = list.reduce((a, [, s]) => a + s, 0);
    const max = list[0]?.[1] || 1;
    fill('time', `<p class="ep-label">${md(from)} ~ 오늘${total ? `, 합계 ${dur(total)}` : ''}</p>
      ${list.length ? `<ul class="ep-times">${list.map(([s, sec]) => `
        <li><span class="ep-sub">${esc(s)}</span><span class="ep-bar"><i style="width:${Math.round((sec / max) * 100)}%"></i></span><b>${dur(sec)}</b></li>`).join('')}</ul>`
        : empty('스톱워치 기록이 없습니다.')}`);
  });

  // ③ 최근 시험: 변화 · 잘 본 과목 · 보완할 과목 + 성적표 · 과목 메모 · 시험 총평
  safe('exam', async () => {
    const exams = await loadStudentExams(stu.id);
    const sum = summarize(exams);
    if (!sum) return fill('exam', empty('등록된 성적이 없습니다.'));
    const ex = sum.latest;
    const ARW = { up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>', down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>' };
    // 과목별 흐름: 평균, 가장 최근, 직전 대비 등락. 못 본 과목(평균이 낮은 과목)부터
    const trend = subjectTrend(exams).map((g) => `<div class="ep-tr">
      <div class="ep-tr-h"><span>${g.mock ? '모의고사' : '내신'}</span><span>평균</span><span>최근</span><span>등락</span></div>
      ${[...g.rows].sort((a, b) => a.avgV - b.avgV).map((r) => `<div class="ep-tr-r">
        <b>${esc(r.name)}<small>${r.n}회</small></b>
        <span class="ep-tr-a">${esc(r.avg)}</span>
        <span class="ep-tr-l"><strong>${esc(r.last)}</strong></span>
        <span class="ep-tr-c ${r.k || ''}">${r.k === 'up' || r.k === 'down' ? `${ARW[r.k]}${esc(r.diff)}` : r.k === 'same' ? '유지' : '-'}</span>
        ${r.note ? `<p class="ep-tr-n">${esc(r.note)}</p>` : ''}
      </div>`).join('')}</div>`).join('');
    fill('exam', `${trend}
      <p class="ep-label">${esc(ex.school_year)} ${esc(ex.exam_type)}, ${esc(ex.grade)}${sum.prev ? `<small>, ${esc(sum.prev.exam_type)} 대비</small>` : ''}</p>
      ${summaryCard(sum, { compact: true })}
      ${ex.feedback ? `<p class="ep-fb">${esc(ex.feedback)}</p>` : ''}`);
  });
}
