// 상담 · 계획 · 학부모 보고
// 계획 한 장 = 상담일 ~ 다음 상담일. 상담 1회 = 지난 계획 마감 + 새 계획 + 보고 1개.
import { sb } from '../sb.js';
import { today, addDays, mondayOf, short } from '../date.js';
import { loadVacations, loadOverrides, applyOverrides, coachView } from './schedules.js';
import { syncConsultBean } from './rewards.js';
import { GAS, LINKS } from '../app-role.js';

function check(res) { if (res.error) throw res.error; return res.data; }
const byOrder = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0);

/* ---------- 상담일 ---------- */
// 이번 주(월 기준) 코칭 요일 날짜
export const scheduledOn = (weekday, base = today()) => addDays(mondayOf(base), weekday - 1);

/* ---------- 이번 주 상담 현황 (코칭 탭용) ---------- */
// Map(studentId → coaching row) : 이번 주 예정일 기준
export async function loadWeekCoachings(base = today()) {
  const mon = mondayOf(base);
  const rows = check(await sb.from('coachings').select('id,student_id,scheduled_on,held_on,kind')
    .gte('scheduled_on', mon).lte('scheduled_on', addDays(mon, 6)));
  // 2단계(보고 작성)까지 끝났는지: 피드백·총평이 있거나 공개됨
  const reps = rows.length ? check(await sb.from('reports').select('coaching_id,summary,subject_feedback,published_at').in('coaching_id', rows.map((r) => r.id))) : [];
  const byC = new Map(reps.map((x) => [x.coaching_id, x]));
  for (const r of rows) { const x = byC.get(r.id); r.reported = !!(x && (x.summary || (x.subject_feedback || []).length || x.published_at)); }
  // 방학에는 한 주에 두 번이라 날짜별로도 찾을 수 있게
  const map = new Map(rows.map((r) => [r.student_id, r]));
  map.byDate = new Map(rows.map((r) => [`${r.student_id}|${r.scheduled_on}`, r]));
  return map;
}
// 진행 중인 계획: Map(studentId → plan)
export async function loadOpenPlans() {
  const rows = check(await sb.from('plans').select('id,student_id,start_date,due_date,author_role,status').neq('status', '마감'));
  return new Map(rows.map((r) => [r.student_id, r]));
}

/* ---------- 상담 화면 데이터 ---------- */
// 반환: { coaching, report, prevPlan, prevItems, newPlan, newItems, progress: Map(itemId → [{on_date,pct}]), subjects }
//  openFrom: 이 날짜부터 시작한 열린 계획은 '새 계획'으로 봄 (윈터/썸머스쿨 플랜 코칭은 그 주 월요일)
export async function loadConsult(studentId, scheduled, openFrom = scheduled) {
  const [coaching, plans, subjects] = await Promise.all([
    sb.from('coachings').select('*').eq('student_id', studentId).eq('scheduled_on', scheduled).maybeSingle().then(check),
    sb.from('plans').select('*').eq('student_id', studentId).order('start_date', { ascending: false }).limit(6).then(check),
    sb.from('student_subjects').select('*').eq('student_id', studentId).order('sort_order').then(check),
  ]);
  plans.sort((a, b) => (a.start_date < b.start_date ? 1 : -1));
  const find = (id) => plans.find((p) => p.id === id) || null;

  let prevPlan = null, newPlan = null;
  if (coaching) {
    // 오래된 상담은 최근 6개 계획 밖에 있을 수 있으니 없으면 직접 불러옴
    const miss = [coaching.closed_plan_id, coaching.new_plan_id].filter((id) => id && !find(id));
    if (miss.length) plans.push(...check(await sb.from('plans').select('*').in('id', miss)));
    prevPlan = find(coaching.closed_plan_id);
    newPlan = find(coaching.new_plan_id);
  } else {
    const open = plans.find((p) => p.status !== '마감');
    if (open && open.start_date >= openFrom) {
      newPlan = open;                                    // 학생이 미리 세운 자율 계획
      prevPlan = plans.find((p) => p !== open && p.start_date < open.start_date) || null;
    } else {
      prevPlan = open || plans.find((p) => p.start_date < scheduled) || null;
    }
  }

  const ids = [prevPlan?.id, newPlan?.id].filter(Boolean);
  const items = ids.length ? check(await sb.from('plan_items').select('*').in('plan_id', ids)) : [];
  const prevItems = items.filter((i) => i.plan_id === prevPlan?.id).sort(byOrder);
  const newItems = items.filter((i) => i.plan_id === newPlan?.id).sort(byOrder);

  const progress = new Map();
  if (prevItems.length) {
    const rows = check(await sb.from('plan_progress').select('item_id,on_date,pct').in('item_id', prevItems.map((i) => i.id)));
    rows.sort((a, b) => (a.on_date < b.on_date ? -1 : 1));
    for (const r of rows) { if (!progress.has(r.item_id)) progress.set(r.item_id, []); progress.get(r.item_id).push(r); }
  }

  const report = coaching
    ? check(await sb.from('reports').select('*').eq('coaching_id', coaching.id).maybeSingle())
    : null;

  return { coaching, report, prevPlan, prevItems, newPlan, newItems, progress, subjects };
}

// 지난 계획들 (이월 가져오기용): 마감된 최근 계획 2개의 항목
export async function loadCarryCandidates(studentId, excludeIds = []) {
  const plans = check(await sb.from('plans').select('id,start_date,due_date').eq('student_id', studentId)
    .order('start_date', { ascending: false }).limit(4)).filter((p) => !excludeIds.includes(p.id)).slice(0, 2);
  if (!plans.length) return [];
  const items = check(await sb.from('plan_items').select('*').in('plan_id', plans.map((p) => p.id)));
  return plans.map((p) => ({ ...p, items: items.filter((i) => i.plan_id === p.id).sort(byOrder) }));
}

/* ---------- 저장 ---------- */
// s = { student, scheduled, heldOn, absent, isNew, isLeaving, summary, checkItems,
//       prevPlan, prevItems:[{id,subject,subject_detail,title,final_rate,final_note}],
//       newPlan, newItems:[{id?,subject,subject_detail,title,detail,source,carried_from}], removedIds:[], subjects }
export async function saveConsult(s, me) {
  const sid = s.student.id;

  // 1) 지난 계획: 최종 이행률 기록, 마감 (결석이면 마감하지 않음 → 계획이 다음 상담까지 이어짐)
  for (const it of s.prevItems) {
    check(await sb.from('plan_items').update({
      final_rate: it.final_rate ?? null, final_note: it.final_note || null,
      ...(it.academy ? { academy_progress: it.academy_progress?.trim() || null } : {}),
      // 상담 때 지난 계획 내용을 고친 경우 (과목 · 세부 과목 · 분량)
      ...(it._edited ? { subject: it.subject, subject_detail: (it.subject_detail || '').trim() || null, title: (it.title || '').trim() || '(내용 없음)' } : {}),
    }).eq('id', it.id));
  }
  // 상담 때 지운 지난 계획 항목
  if (s.removedPrevIds?.length) check(await sb.from('plan_items').delete().in('id', s.removedPrevIds));
  if (s.prevPlan && !s.absent && s.prevPlan.status !== '마감') {
    check(await sb.from('plans').update({ status: '마감', closed_at: new Date().toISOString() }).eq('id', s.prevPlan.id));
  }

  // 2) 새 계획
  // 학생 1명당 '마감 안 된 계획'은 1개만 가능(plans_one_open).
  //  · 지난 상담을 다시 저장할 때: 그 상담의 새 계획은 이미 다음 상담에서 마감됐으므로 다시 열지 않음
  //  · 다음 상담이 이미 있으면: 새로 만드는 계획도 마감 상태로 기록
  //  · 이전 저장이 중간에 실패해 남은 계획(어느 상담에도 안 묶임)은 다시 씀
  let newPlanId = s.newPlan?.id || null;
  const due = s.camp?.due || addDays(s.scheduled, 7);
  if (!s.absent || newPlanId) {
    if (newPlanId) {
      const cur = check(await sb.from('plans').select('status').eq('id', newPlanId).maybeSingle());
      check(await sb.from('plans').update({
        due_date: s.newPlan.due_date || due, ...(cur && cur.status !== '마감' ? { status: '확정' } : {}),
      }).eq('id', newPlanId));
    } else if (s.newItems.length) {
      const later = check(await sb.from('coachings').select('id').eq('student_id', sid).gt('scheduled_on', s.scheduled).limit(1));
      const open = later.length ? [] : check(await sb.from('plans').select('id').eq('student_id', sid).neq('status', '마감'))
        .filter((p) => p.id !== s.prevPlan?.id);
      let orphan = null;
      if (open.length) {
        const used = check(await sb.from('coachings').select('id').eq('student_id', sid).eq('new_plan_id', open[0].id).limit(1));
        if (!used.length) orphan = open[0];
      }
      if (orphan) {
        check(await sb.from('plans').update({ status: '확정', due_date: due }).eq('id', orphan.id));
        // 실패한 저장에서 들어간 같은 항목은 지우고 다시 넣음
        const old = check(await sb.from('plan_items').select('id,subject,title').eq('plan_id', orphan.id));
        const dup = old.filter((o) => s.newItems.some((it) => !it.id && it.subject === o.subject && it.title.trim() === o.title)).map((o) => o.id);
        if (dup.length) check(await sb.from('plan_items').delete().in('id', dup));
        newPlanId = orphan.id;
      } else if (open.length) {
        throw new Error('이 학생은 이미 진행 중인 다음 계획이 있습니다. 이행도 관리에서 확인해 주세요.');
      } else {
        const p = check(await sb.from('plans').insert({
          student_id: sid, start_date: s.heldOn || s.scheduled, due_date: due,
          author_role: '선생님', status: later.length ? '마감' : '확정', created_by: me,
          ...(later.length ? { closed_at: new Date().toISOString() } : {}),
        }).select('id').single());
        newPlanId = p.id;
      }
    }
    if (s.removedIds.length) check(await sb.from('plan_items').delete().in('id', s.removedIds));
    for (const [i, it] of s.newItems.entries()) {
      const row = {
        subject: it.subject, subject_detail: it.subject_detail || null, title: it.title.trim(),
        detail: it.detail?.trim() || null, sort_order: i, academy: !!it.academy,
      };
      if (it.id) check(await sb.from('plan_items').update(row).eq('id', it.id));
      else check(await sb.from('plan_items').insert({
        ...row, plan_id: newPlanId, student_id: sid, source: it.source || '계획',
        carried_from: it.carried_from || null, created_by: me,
      }));
    }
    // 학생 과목 목록에 없는 과목 추가
    const key = (x) => `${x.subject}|${x.subject_detail || ''}`;
    const have = new Set(s.subjects.map(key));
    const add = [];
    for (const it of s.newItems) if (!have.has(key(it))) { have.add(key(it)); add.push({ student_id: sid, subject: it.subject, subject_detail: it.subject_detail || null, sort_order: have.size }); }
    if (add.length) check(await sb.from('student_subjects').insert(add));
  }

  // 3) 상담 기록
  const kind = s.absent ? '결석' : (s.heldOn > s.scheduled ? '보강' : '정규');
  const coaching = check(await sb.from('coachings').upsert({
    student_id: sid, scheduled_on: s.scheduled, held_on: s.absent ? null : s.heldOn, kind,
    is_new: s.isNew, is_leaving: s.isLeaving, summary_raw: s.summary || null, check_items: s.checkItems,
    closed_plan_id: s.prevPlan?.id || null, new_plan_id: newPlanId, author: me,
  }, { onConflict: 'student_id,scheduled_on' }).select('id').single());

  // 4) 보고 (숫자·계획은 저장 시점으로 고정)
  // 학원 숙제 항목: 해간 횟수 · 학원 진도 · 피드백도 함께 (학부모 보고에 표시)
  const rates = (s.camp?.stats.first ? [] : s.prevItems).map((i) => ({
    subject: i.subject, detail: i.subject_detail || '', title: i.title, rate: i.final_rate ?? null, ...(i._mid != null ? { mid: i._mid } : {}),
    ...(i.academy ? { academy: { done: i.acStat?.done ?? null, total: i.acStat?.total ?? null, progress: i.academy_progress?.trim() || '', note: i.final_note?.trim() || '' } } : {}),
  }));
  const next_plan = s.newItems.map((i) => ({ subject: i.subject, detail: i.subject_detail || '', title: i.title.trim(), ...(i.academy ? { academy: true } : {}), ...((i.why || '').trim() ? { why: i.why.trim() } : {}) }));
  check(await sb.from('reports').upsert({
    coaching_id: coaching.id, student_id: sid,
    period_start: s.prevPlan?.start_date || null, period_end: s.absent ? s.scheduled : s.heldOn,
    is_absent: s.absent, rates, next_plan, check_items: s.checkItems, author: me,
    // 이행도 생략(다음 계획 중심 보고) · 껐으면 원래 보고로 되돌림
    ...(s.camp ? { stats: { ...s.camp.keep, ...s.camp.stats, ...(s.isNew ? { is_new: true, profile: s.profile || {} } : {}) }, ...(s.camp.stats.first || s.planOnly ? { badges: [], badge: '없음' } : {}) } : s.isNew ? { stats: { is_new: true, profile: s.profile || {} } } : s.planOnly ? { stats: { plan_only: true }, badges: [], badge: '없음' } : s.wasPlanOnly ? { stats: null } : {}),
  }, { onConflict: 'coaching_id' }));
  // 코인: 모든 과목 이행도 90% 이상
  try { await syncConsultBean(sid, coaching.id, { rates, absent: s.absent, on: s.heldOn, by: me }); } catch { /* 코인은 실패해도 상담 저장은 그대로 */ }

  return coaching.id;
}

/* ---------- 상담 저장 (DB 함수 한 번, SQL 20) ---------- */
// 전부 저장되거나 전부 안 됨. 함수가 아직 없으면(SQL 20 안 돌림) null → 예전 방식으로 저장
export function reportRows(prevItems, newItems) {
  const rates = prevItems.map((i) => ({
    subject: i.subject, detail: i.subject_detail || '', title: (i.title || '').trim(), rate: i.final_rate ?? null,
    ...(i.academy ? { academy: { done: i.acStat?.done ?? null, total: i.acStat?.total ?? null, progress: i.academy_progress?.trim() || '', note: i.final_note?.trim() || '' } } : {}),
  }));
  const next_plan = newItems.map((i) => ({ subject: i.subject, detail: i.subject_detail || '', title: i.title.trim(), ...(i.academy ? { academy: true } : {}) }));
  return { rates, next_plan };
}
export async function saveConsultTx(s, me) {
  const { rates, next_plan } = reportRows(s.prevItems, s.newItems);
  const payload = {
    student_id: s.student.id, scheduled: s.scheduled, held_on: s.heldOn || null, absent: !!s.absent, is_new: !!s.isNew,
    is_leaving: !!s.isLeaving, summary: s.summary || null, check_items: s.checkItems || [], profile: s.profile || null, me,
    prev_plan_id: s.prevPlan?.id || null, new_plan_id: s.newPlan?.id || null,
    prev_items: s.prevItems.map((i) => ({ id: i.id || null, subject: i.subject, subject_detail: i.subject_detail || null, title: i.title,
      final_rate: i.final_rate ?? null, final_note: i.final_note || null, academy: !!i.academy, academy_progress: i.academy_progress || null, edited: !!i._edited })),
    removed_prev_ids: s.removedPrevIds || [],
    new_items: s.newItems.map((i) => ({ id: i.id || null, subject: i.subject, subject_detail: i.subject_detail || null, title: i.title,
      detail: i.detail || null, academy: !!i.academy, source: i.source || '계획', carried_from: i.carried_from || null })),
    removed_ids: s.removedIds || [], rates, next_plan, plan_only: !!s.planOnly,
  };
  const { data, error } = await sb.rpc('save_consult', { p: payload });
  if (error) {
    if (error.code === 'PGRST202' || /save_consult/.test(error.message || '') && /find|exist/i.test(error.message || '')) return null;
    throw error;
  }
  return data;
}

/* ---------- 배지 판정용 숫자 (기간 = 지난 상담 ~ 이번 상담) ---------- */
// { avg, prev_avg, study_seconds, days_needed, days_studied }
const avgOf = (rates) => { const rs = (rates || []).filter((x) => x.rate != null); return rs.length ? Math.round(rs.reduce((a, x) => a + x.rate, 0) / rs.length) : null; };
export async function computeReportStats(report) {
  const end = report.period_end || today();
  const start = report.period_start || addDays(end, -7);
  const [sessions, reports] = await Promise.all([
    sb.from('study_sessions').select('study_date,net_seconds').eq('student_id', report.student_id).gte('study_date', start).then(check),
    sb.from('reports').select('id,period_end,rates,stats').eq('student_id', report.student_id).then(check),
  ]);
  const inRange = sessions.filter((x) => x.study_date < end && (x.net_seconds || 0) > 0);
  const studied = new Set(inRange.map((x) => x.study_date));
  let needed = 0, hit = 0;
  for (let d = start; d < end; d = addDays(d, 1)) {
    if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) continue;   // 일요일 제외
    needed++; if (studied.has(d)) hit++;
  }
  const prev = reports.filter((x) => x.id !== report.id && x.period_end && x.period_end < end && x.stats?.kind !== '점검')
    .sort((a, b) => (a.period_end < b.period_end ? 1 : -1))[0];
  return {
    avg: avgOf(report.rates), prev_avg: prev ? avgOf(prev.rates) : null,
    study_seconds: inRange.reduce((a, x) => a + x.net_seconds, 0), days_needed: needed, days_studied: hit,
  };
}

export async function saveReport(coachingId, patch) {
  return check(await sb.from('reports').update(patch).eq('coaching_id', coachingId).select('*').single());
}

/* ---------- GPT ---------- */
export function reportSubjects(report) {
  const S = report.stats?.is_new ? null : report.stats;
  if (S?.kind === '점검') return [...new Set((S.mid || []).map((r) => r.subject))];
  if (S?.kind === '플랜') return S.first ? [...new Set((report.next_plan || []).map((r) => r.subject))] : [];
  const src = report.rates?.length && !report.stats?.plan_only ? report.rates : report.next_plan || [];
  return [...new Set(src.map((r) => r.subject))];
}

export function buildPrompt({ student, scheduled, report, prevItems, summary, checkItems, extra = [] }) {
  if (report.stats?.is_new) return buildNewPrompt({ student, scheduled, report, summary });
  if (report.stats?.kind) return buildCampPrompt({ student, scheduled, report, summary, extra });
  const subs = reportSubjects(report);
  const lines = [];
  lines.push('아래는 학원 학습 코칭 상담 기록입니다. 학부모에게 보낼 문장으로 정돈해 주세요.');
  lines.push('');
  lines.push('[규칙]');
  lines.push('- 아래 출력 형식 그대로만 답합니다. 머리말·맺음말·꾸밈 기호를 넣지 않습니다.');
  lines.push('- 과목별 피드백은 과목마다 2문장 이내, 총평은 3문장 이내로 씁니다.');
  lines.push('- 학부모께 드리는 정중한 존댓말(~습니다)로 씁니다. 이모지·과장 표현을 쓰지 않습니다.');
  lines.push('- 기록에 없는 내용을 지어내지 않습니다. 이행률 숫자는 문장에 넣지 않아도 됩니다.');
  lines.push('');
  lines.push('[출력 형식]');
  for (const s of subs) lines.push(`[${s}] 피드백`);
  lines.push('[총평] 총평');
  lines.push('');
  lines.push('[상담 기록]');
  lines.push(`학생: ${student.name} (${student.grade})`);
  lines.push(`상담일: ${short(scheduled)}${report.is_absent ? ', 상담 결석' : ''}`);
  if (report.stats?.plan_only) lines.push('지난 계획 이행도: 이번 상담에서는 점검하지 않음 (지난주 결석 또는 시험 직후). 이행도 이야기는 쓰지 말고 다음 계획과 공부 방향 중심으로 씁니다.');
  else if (prevItems.length) {
    lines.push('지난 계획 이행도:');
    for (const i of prevItems) {
      const sub = i.subject + (i.subject_detail ? `(${i.subject_detail})` : '');
      if (i.academy) {
        const ra = (report.rates || []).find((x) => x.subject === i.subject && x.title === i.title)?.academy;
        const st = ra?.total ? `학원 숙제 ${ra.done}/${ra.total}회 해감` : '학원 숙제';
        lines.push(`- ${sub} | ${i.title.trim() === '학원 숙제' ? '' : `범위: ${i.title} | `}${st}${i.academy_progress ? ` | 학원 진도: ${i.academy_progress}` : ''}${i.final_note ? ` | 선생님 메모: ${i.final_note}` : ''}`);
      } else lines.push(`- ${sub} | ${i.title} | ${i.final_rate ?? '-'}%${i.final_note ? ` | ${i.final_note}` : ''}`);
    }
  } else lines.push('지난 계획 이행도: 없음 (신규생)');
  if (extra.length) {
    lines.push('계획 말고 학생이 스스로 더 한 공부 (이행률에는 안 넣음):');
    for (const x of extra) lines.push(`- ${x.subject} | ${x.note}`);
  }
  if (report.next_plan?.length) {
    lines.push('다음 계획:');
    for (const i of report.next_plan) lines.push(`- ${i.subject}${i.detail ? `(${i.detail})` : ''} | ${i.academy ? (i.title === '학원 숙제' ? '학원 숙제' : `학원 숙제, ${i.title}`) : i.title}`);
  }
  lines.push(`선생님 총평 원문: ${summary || '(없음)'}`);
  if (checkItems.length) lines.push(`다음 점검사항: ${checkItems.join(' / ')}`);
  return lines.join('\n');
}

// 윈터/썸머스쿨: 첫 상담(목표 + 과목별 학습 설계) / 플랜(지난주 최종 + 이번 주 계획) / 점검(중간 점검)
function buildCampPrompt({ student, scheduled, report, summary, extra }) {
  const S = report.stats, chk = S.kind === '점검', subs = reportSubjects(report), L = [];
  const nm = (i) => `${i.subject}${i.detail ? `(${i.detail})` : ''}`, ti = (i) => (i.academy ? (i.title === '학원 숙제' ? '학원 숙제' : `학원 숙제, ${i.title}`) : i.title);
  L.push(`아래는 학원 ${S.camp} ${S.first ? '첫 상담' : chk ? '중간 점검' : '주간 플랜 상담'} 기록입니다. 학부모에게 보낼 문장으로 정돈해 주세요.`, '', '[규칙]');
  L.push('- 아래 출력 형식 그대로만 답합니다. 머리말·맺음말·꾸밈 기호를 넣지 않습니다.');
  if (S.first) L.push('- 과목마다 이번 주 분량을 왜 그렇게 정했는지 2~3문장으로 씁니다. 선생님 메모의 숫자와 근거를 그대로 살립니다.', '- 총평은 3문장 이내로, 첫 주에 무엇을 우선하는지 씁니다.');
  else if (chk) L.push('- 과목별 피드백은 과목마다 2문장 이내, 총평은 3문장 이내로 씁니다.', `- 계획은 토요일까지이며 지금은 중간 결과입니다. 끝난 것처럼 쓰지 말고, 보완이 필요한 과목은 토요일까지 무엇을 할지 씁니다.`);
  else L.push('- 총평만 4문장 이내로 씁니다. 중간 점검 뒤 달라진 점, 보완 학습 결과, 이번 주 방향을 잇습니다.');
  L.push('- 학부모께 드리는 정중한 존댓말(~습니다)로 씁니다. 이모지·과장 표현을 쓰지 않습니다.', '- 기록에 없는 내용을 지어내지 않습니다.', '', '[출력 형식]');
  for (const s of subs) L.push(`[${s}] ${S.first ? '설명' : '피드백'}`);
  L.push('[총평] 총평', '', '[상담 기록]', `학생: ${student.name} (${student.grade})`, `상담일: ${short(scheduled)}${report.is_absent ? ', 상담 결석' : ''}`);
  if (S.goal) L.push(`${S.camp} 목표: ${S.goal}`);
  if (chk) { L.push('이번 주 계획의 중간 이행도:'); for (const i of S.mid || []) L.push(`- ${nm(i)} | ${ti(i)} | ${i.rate ?? '-'}%, ${i.ok === false ? '보완 필요' : '양호'}${i.note ? ` | ${i.note}` : ''}`); if (S.makeup?.length) { L.push('토요일까지 할 보완 학습:'); for (const m of S.makeup) L.push(`- ${m.subject} | ${m.text}`); } }
  else {
    const rs = (report.rates || []).filter((x) => x.rate != null);
    if (rs.length) { L.push('지난주 이행도 (중간 점검 → 최종):'); for (const i of rs) L.push(`- ${nm(i)} | ${ti(i)} | ${i.mid != null ? `${i.mid}% → ` : ''}${i.rate}%`); }
    if (S.makeup?.length) { L.push('보완 학습 결과:'); for (const m of S.makeup) L.push(`- ${m.subject} | ${m.text} | ${m.done ? '완료' : '이번 주로 이어서'}`); }
    if (report.next_plan?.length) { L.push(`이번 주 계획 (${short(S.until)}까지):`); for (const i of report.next_plan) L.push(`- ${nm(i)} | ${ti(i)}${i.why ? ` | 정한 이유: ${i.why}` : ''}`); }
  }
  if (extra?.length && !S.first) { L.push('계획 말고 학생이 스스로 더 한 공부:'); for (const x of extra) L.push(`- ${x.subject} | ${x.note}`); }
  L.push(`선생님 총평 원문: ${summary || '(없음)'}`);
  return L.join('\n');
}

// 신규생 상담: 총평 하나만 (과목별 앞으로의 공부 방향 중심)
function buildNewPrompt({ student, scheduled, report, summary }) {
  const P = report.stats?.profile || {};
  const L = [];
  L.push('아래는 학원 신규생 첫 상담 기록입니다. 학부모에게 보낼 총평으로 정돈해 주세요.');
  L.push('');
  L.push('[규칙]');
  L.push('- 아래 출력 형식 그대로만 답합니다. 머리말·맺음말·꾸밈 기호를 넣지 않습니다.');
  L.push('- 선생님 메모에 적힌 과목별 앞으로의 공부 방향이 과목마다 분명히 드러나게 씁니다.');
  L.push('- 학생 목표와 자신 있는 과목·보완할 과목, 만들어 갈 공부 습관을 자연스럽게 연결합니다.');
  L.push('- 분량은 내용에 맞게 정하되 한 문단으로, 읽기 편하게 씁니다.');
  L.push('- 학부모께 드리는 정중한 존댓말(~습니다)로 씁니다. 이모지·과장 표현을 쓰지 않습니다.');
  L.push('- 기록에 없는 내용을 지어내지 않습니다. 인사말과 "감사합니다" 같은 맺음말은 넣지 않습니다.');
  L.push('');
  L.push('[출력 형식]');
  L.push('[총평] 총평');
  L.push('');
  L.push('[상담 기록]');
  L.push(`학생: ${student.name} (${student.grade})`);
  L.push(`상담일: ${short(scheduled)}, 신규생 첫 상담`);
  if (P.goal) L.push(`학생 목표: ${P.goal}`);
  if (P.strong_subjects?.length) L.push(`자신 있는 과목: ${P.strong_subjects.join(', ')}`);
  if (P.weak_subjects?.length) L.push(`보완할 과목: ${P.weak_subjects.join(', ')}`);
  if (P.habits?.length) L.push(`몰입관에서 만들 공부 습관: ${P.habits.join(' / ')}`);
  if (report.next_plan?.length) {
    L.push('다음 주 계획:');
    for (const i of report.next_plan) L.push(`- ${i.subject}${i.detail ? `(${i.detail})` : ''} | ${i.academy ? (i.title === '학원 숙제' ? '학원 숙제' : `학원 숙제, ${i.title}`) : i.title}`);
  }
  L.push(`선생님 메모 (과목별 앞으로의 공부 방향): ${summary || '(없음)'}`);
  return L.join('\n');
}

// "[국어] …" 형식 → { feedback:[{subject,text}], summary }
export function parseGpt(text) {
  const out = []; let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*[-*•]\s*/, '').replace(/\*\*/g, '').trim();
    const m = line.match(/^\[\s*([^\]]+?)\s*\]\s*:?\s*(.*)$/);
    if (m) { cur = { subject: m[1], text: m[2] }; out.push(cur); }
    else if (cur && line) cur.text += (cur.text ? ' ' : '') + line;
  }
  const sum = out.filter((x) => x.subject === '총평');
  return {
    feedback: out.filter((x) => x.subject !== '총평' && x.text).map((x) => ({ subject: x.subject, text: x.text.trim() })),
    summary: sum.map((x) => x.text.trim()).join(' ') || null,
  };
}

export const APP_URL = GAS ? LINKS.find((l) => l.role === 'parent').url : 'https://u2m-iksan.github.io/molipgwan/p/';   // 학부모 전용 링크
export function noticeText(student, report) {
  const d = report.period_end ? short(report.period_end) : '';
  if (report.stats?.is_new) {
    return `[몰입관] ${student.name} 학생 신규 상담 결과가 등록되었습니다. 앞으로의 성장을 몰입관이 함께하겠습니다.\n다음 주부터는 매주 상담 후 주간 학습 보고서를 보내드립니다. 앱에서 확인해 주세요.\n${APP_URL}`;
  }
  if (report.stats?.kind && !report.stats.is_new) return `[몰입관] ${student.name} 학생${d ? ` ${d}` : ''} ${report.stats.first ? `${report.stats.camp} 첫 상담` : report.stats.kind === '점검' ? '중간 점검' : '주간 플랜'} 보고서가 등록되었습니다. 앱에서 확인해 주세요.\n${APP_URL}`;
  return `[몰입관] ${student.name} 학생${d ? ` ${d}` : ''} 상담 결과가 등록되었습니다. 앱에서 확인해 주세요.\n${APP_URL}`;
}

/* ---------- 주간 계획 탭: 재원생 전체의 진행 중 계획 ---------- */
// { students, plans: Map(sid → plan), items: Map(planId → [item]), progress: Map(itemId → [{on_date,pct}]), sched: [학원 일정], coach: Map(sid → 코칭 일정) }
export async function loadAllPlans() {
  const [students, plans, sched] = await Promise.all([
    sb.from('students').select('*').eq('status', '재원').then(check).then((r) => r.filter((s) => s.coaching !== false)),   // 코칭 안 하는 학생 빼고 (SQL 32)
    sb.from('plans').select('id,student_id,start_date,due_date,author_role,status').neq('status', '마감').then(check),
    sb.from('schedules').select('*').in('category', ['학원', '코칭']).then(check).then(coachView),
  ]);
  const vac = await loadVacations();
  const t = today();
  // 휴강 · 보강 반영 (학원 숙제 날짜)
  applyOverrides(sched, await loadOverrides(students.map((s) => s.id), addDays(t, -21)));
  const live = sched.filter((r) => r.valid_from <= addDays(t, 7) && (!r.valid_to || r.valid_to >= t));
  const ids = plans.map((p) => p.id);
  const items = ids.length ? check(await sb.from('plan_items').select('*').in('plan_id', ids)) : [];
  const prog = items.length ? check(await sb.from('plan_progress').select('item_id,on_date,pct').in('item_id', items.map((i) => i.id))) : [];
  prog.sort((a, b) => (a.on_date < b.on_date ? -1 : 1));
  const group = (rows, key) => { const m = new Map(); for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); } return m; };
  const planBy = new Map();
  for (const p of plans) { const cur = planBy.get(p.student_id); if (!cur || p.start_date > cur.start_date) planBy.set(p.student_id, p); }
  const itemsBy = group(items, 'plan_id');
  for (const a of itemsBy.values()) a.sort(byOrder);
  return {
    students, plans: planBy, items: itemsBy, progress: group(prog, 'item_id'),
    sched: live.filter((r) => r.category === '학원'), vac,
    coach: new Map(live.filter((r) => r.category === '코칭').map((r) => [r.student_id, r])),
    coachAll: live.filter((r) => r.category === '코칭'),   // 한 주에 두 번(플랜 · 점검)인 학생은 둘 다
  };
}

/* ---------- 학부모 보고 탭: 한 주(월~일) 상담, 보고 현황 ---------- */
// { mon, students, slots: Map(sid → 코칭 일정), coachings: Map(sid → coaching), reports: Map(coachingId → report) }
export async function loadWeekReports(mon) {
  const sun = addDays(mon, 6);
  const [students, slots, coachings] = await Promise.all([
    sb.from('students').select('*').eq('status', '재원').then(check).then((r) => r.filter((s) => s.coaching !== false)),
    sb.from('schedules').select('student_id,category,title,term,weekday,start_time,valid_from,valid_to').eq('category', '코칭').then(check).then(coachView),
    sb.from('coachings').select('id,student_id,scheduled_on,held_on,kind').gte('scheduled_on', mon).lte('scheduled_on', sun).then(check),
  ]);
  const reports = coachings.length ? check(await sb.from('reports').select('*').in('coaching_id', coachings.map((c) => c.id))) : [];
  // 학생 · 코칭 종류별 가장 최근 배정 (윈터/썸머스쿨에는 플랜 · 점검 둘)
  const latest = new Map();
  for (const r of slots.filter((x) => x.valid_from <= sun && (!x.valid_to || x.valid_to >= mon))) {
    const k = `${r.student_id}|${r.title || ''}`, cur = latest.get(k); if (!cur || r.valid_from > cur.valid_from) latest.set(k, r);
  }
  const slotBy = new Map(), slotList = new Map(), cList = new Map();
  for (const r of [...latest.values()].sort((a, b) => a.weekday - b.weekday)) { if (!slotBy.has(r.student_id)) slotBy.set(r.student_id, r); slotList.set(r.student_id, [...(slotList.get(r.student_id) || []), r]); }
  for (const c of [...coachings].sort((a, b) => (a.scheduled_on < b.scheduled_on ? -1 : 1))) cList.set(c.student_id, [...(cList.get(c.student_id) || []), c]);
  return {
    mon, students, slots: slotBy, slotList, coachingList: cList,
    coachings: new Map(coachings.map((c) => [c.student_id, c])),
    reports: new Map(reports.map((r) => [r.coaching_id, r])),
  };
}
