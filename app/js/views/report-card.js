// 학부모 주간 보고서 (선생님 미리보기 · 학부모 앱 공용) — 사이드바형
// 왼쪽: 로고 · 학생 · 평균 이행도 · 이번 주 배지 / 오른쪽: 계획 이행도 · 과목별 피드백 · 총평
// 폭 794 고정, 높이는 내용만큼 → mountReport 가 들어갈 자리 폭에 맞춰 축소
import { esc } from '../ui.js';
import { short } from '../date.js';

/* ---------- 배지 (기존 스캘럽 모양 통일, 색·아이콘만 다름) ---------- */
const SEAL = 'M50 4 L61 12 L74 9 L79 22 L92 28 L89 41 L96 52 L87 62 L88 76 L74 78 L66 90 L54 84 L41 92 L33 80 L19 80 L17 66 L6 57 L13 45 L8 32 L21 28 L26 15 L39 17 Z';
const seal = (bg, fg, inner, sw = 7) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SEAL}" fill="${bg}"/><g fill="none" stroke="${fg}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;

export const BADGES = {
  최우수: { color: '#B8861C', icon: seal('#F3DC97', '#B8861C', '<path d="M50 30 L56 44 L71 45 L59 55 L63 70 L50 62 L37 70 L41 55 L29 45 L44 44 Z"/>', 5), title: '이번 주 최우수 학생', sub: () => '선생님 선정' },
  우수: { color: '#3B8B3A', icon: seal('#C3EE9E', '#3B8B3A', '<path d="M34 51 L45 62 L67 39"/>'), title: '이번 주 우수 학생', sub: () => '계획 이행도 90% 이상' },
  성장: { color: '#1D5FC4', icon: seal('#BFDBFE', '#1D5FC4', '<path d="M32 64 L46 50 L55 58 L69 40"/><path d="M58 40 L69 40 L69 51"/>'), title: '성장', sub: (s) => (s?.prev_avg != null && s?.avg != null ? `평균 이행도 +${s.avg - s.prev_avg}%p` : '지난번보다 이행도 상승') },
  기록왕: { color: '#6B3FC1', icon: seal('#E4D4FB', '#6B3FC1', '<circle cx="50" cy="55" r="16"/><path d="M50 55 L50 46"/><path d="M45 33 L55 33"/><path d="M50 33 L50 39"/>'), title: '기록왕', sub: () => '순공시간 10시간 이상' },
  꾸준함: { color: '#C2510E', icon: seal('#FFD9C2', '#C2510E', '<path d="M50 30 C58 40 66 46 66 57 A16 16 0 0 1 34 57 C34 49 40 45 42 38 C46 44 48 46 50 47 C51 41 50 36 50 30 Z"/>', 5), title: '꾸준함', sub: (s) => (s?.days_needed ? `${s.days_needed}일 매일 스톱워치 기록` : '매일 스톱워치 기록') },
};
export const BADGE_ORDER = ['최우수', '우수', '성장', '기록왕', '꾸준함', '주말등원'];
export const WEEKEND = { color: '#D92D3A', icon: '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 18 L85 79 H15 Z" fill="#F8C2C8" stroke="#F8C2C8" stroke-width="20" stroke-linejoin="round"/><g fill="none" stroke="#D92D3A" stroke-width="7.5" stroke-linecap="round"><path d="M50 37 V56"/><path d="M50 71 V71.2"/></g></svg>', title: '토요일 등원 필수', sub: '주중에 못한 학습 보충' };

// 자동 판정 (기간 = 지난 상담 ~ 이번 상담)
export const RULE = { goodRate: 90, growth: 10, studyHours: 10 };
export function autoBadges(rates, stats) {
  const rs = (rates || []).filter((x) => x.rate != null);
  const out = [];
  if (rs.length && rs.every((x) => x.rate >= RULE.goodRate)) out.push('우수');
  if (stats?.avg != null && stats?.prev_avg != null && stats.avg - stats.prev_avg >= RULE.growth) out.push('성장');
  if ((stats?.study_seconds || 0) >= RULE.studyHours * 3600) out.push('기록왕');
  if (stats?.days_needed && stats.days_studied >= stats.days_needed) out.push('꾸준함');
  if (rs.some((x) => x.rate < RULE.goodRate)) out.push('주말등원');
  return out;
}
// 예전 보고(배지 1개 칸)와 호환
export const badgesOf = (r) => (r.badges?.length ? r.badges : (r.badge && r.badge !== '없음' ? [r.badge] : []));

/* ---------- 도우미 ---------- */
const tone = (v) => (v == null ? 'none' : v >= 90 ? 'g' : v >= 50 ? 'a' : 'r');
const dot = (d) => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); return `${y}. ${m}. ${dd}`; };
const md = (d) => short(d).replace(/\(.\)/, '');

function ring(avg) {
  const R = 54, C = 2 * Math.PI * R, v = avg ?? 0;
  return `<svg class="wr-ring" viewBox="0 0 128 128" aria-hidden="true">
    <circle cx="64" cy="64" r="${R}" class="trk"/>
    <circle cx="64" cy="64" r="${R}" class="val" stroke-dasharray="${(C * v) / 100} ${C}" transform="rotate(-90 64 64)"/>
  </svg>`;
}

/* ---------- 보고서 ---------- */
// 학원 숙제 항목: 해간 횟수 · 학원 진도
const acLine = (x) => {
  const a = x.academy; if (!a) return '';
  const parts = [a.total ? `학원 숙제 ${a.done}/${a.total}회` : '학원 숙제', a.progress ? `진도 ${a.progress}` : ''].filter(Boolean);
  return `<em class="wr-ac">${esc(parts.join(', '))}</em>`;
};
export function reportCard(r, student) {
  if (r.stats?.is_new) return newReportCard(r, student);
  if (r.stats?.kind === '점검') return midReportCard(r, student);
  if (r.stats?.kind === '플랜') return campPlanCard(r, student);
  if (r.stats?.plan_only) return planReportCard(r, student);
  const rates = (r.rates || []).filter((x) => x.rate != null);
  const avg = rates.length ? Math.round(rates.reduce((a, x) => a + x.rate, 0) / rates.length) : null;
  const done = rates.filter((x) => x.rate >= 90).length, low = rates.filter((x) => x.rate < 50).length;
  const fb = (r.subject_feedback || []).filter((x) => x.text);
  const list = badgesOf(r);
  const earned = BADGE_ORDER.filter((k) => k !== '주말등원' && list.includes(k) && BADGES[k]);
  const stats = { ...(r.stats || {}), avg };
  const period = r.period_start ? `${md(r.period_start)} – ${md(r.period_end)}` : (r.period_end ? md(r.period_end) : '');

  return `<article class="wr">
    <aside class="wr-side">
      <span class="wr-logo">U2M</span>
      <h3 class="wr-name">${esc(student.name)}<span>${student.grade ? `${esc(student.grade)}, ` : ''}${period}</span></h3>
      ${avg != null ? `<div class="wr-avg">${ring(avg)}<div class="wr-avg-tx"><small>평균 이행도</small><b>${avg}<i>%</i></b></div></div>` : ''}
      ${earned.length ? '<p class="wr-side-h">이번 주 배지</p>' : ''}
      ${earned.length || list.includes('주말등원') ? `<ul class="wr-badges${earned.length ? '' : ' solo'}">${[...earned.map((k) => BADGES[k]), ...(list.includes('주말등원') ? [WEEKEND] : [])].map((b) => `<li${b === WEEKEND ? ' class="must"' : ''}><span class="wr-b-ic">${b.icon}</span>
          <div><b style="color:${b.color}">${b.title}</b><small>${typeof b.sub === 'function' ? b.sub(stats) : b.sub}</small></div></li>`).join('')}</ul>` : ''}
    </aside>

    <main class="wr-main">
      <div class="wr-mh"><h2>주간 학습 보고서</h2><span>상담일 ${dot(r.period_end)}</span></div>
      ${r.is_absent ? '<p class="wr-absent">이번 상담에 결석하였습니다. 학생이 입력한 진행률을 기준으로 안내드립니다.</p>' : ''}

      ${rates.length ? `<section class="wr-sec">
        <h4>계획 이행도<small>${done ? `달성 ${done}` : ''}${done && low ? ', ' : ''}${low ? `보완 ${low}` : ''}</small></h4>
        <ul class="wr-bars">${rates.map((x) => `<li class="${tone(x.rate)}">
          <span class="wr-s">${esc(x.subject)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</span>
          <div>${x.academy && (x.title || '').trim() === '학원 숙제' ? '' : `<p>${esc(x.title)}</p>`}${acLine(x)}<span class="wr-bar"><i style="width:${Math.max(2, x.rate)}%"></i></span></div>
          <b>${x.rate}%</b></li>`).join('')}</ul>
      </section>` : ''}

      ${fb.length ? `<section class="wr-sec">
        <h4>과목별 피드백</h4>
        <ul class="wr-fb">${fb.map((x) => `<li><b>${esc(x.subject)}</b><span>${esc(x.text)}</span></li>`).join('')}</ul>
      </section>` : ''}

      ${r.summary ? `<section class="wr-sec">
        <h4>총평</h4>
        <p class="wr-sum">${esc(r.summary)}</p>
      </section>` : ''}
    </main>
  </article>`;
}

/* ---------- 다음 계획 중심 보고서 (이행도 생략: 지난주 결석 · 시험 직후) ---------- */
function planReportCard(r, student) {
  const plan = r.next_plan || [], fb = (r.subject_feedback || []).filter((x) => x.text);
  const subs = [...new Set(plan.map((x) => x.subject))];
  return `<article class="wr">
    <aside class="wr-side">
      <span class="wr-logo">U2M</span>
      <h3 class="wr-name">${esc(student.name)}<span>${student.grade ? `${esc(student.grade)}, ` : ''}${r.period_end ? `${md(r.period_end)} 상담` : ''}</span></h3>
      ${plan.length ? `<div class="wr-pn"><small>다음 주 계획</small><b>${plan.length}<i>개</i></b><span>${esc(subs.join(', '))}</span></div>` : ''}
    </aside>
    <main class="wr-main">
      <div class="wr-mh"><h2>주간 학습 보고서</h2><span>상담일 ${dot(r.period_end)}</span></div>
      <p class="wr-note">이번 상담은 지난 계획 점검 없이 다음 주 계획을 세웠습니다.</p>
      ${plan.length ? `<section class="wr-sec"><h4>다음 주 계획</h4>
        <ul class="wr-fb wr-plan">${plan.map((x) => `<li><b>${esc(x.subject)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</b><span>${esc(x.academy && x.title !== '학원 숙제' ? `학원 숙제, ${x.title}` : x.title)}</span></li>`).join('')}</ul></section>` : ''}
      ${fb.length ? `<section class="wr-sec"><h4>과목별 피드백</h4>
        <ul class="wr-fb">${fb.map((x) => `<li><b>${esc(x.subject)}</b><span>${esc(x.text)}</span></li>`).join('')}</ul></section>` : ''}
      ${r.summary ? `<section class="wr-sec"><h4>총평</h4><p class="wr-sum">${esc(r.summary)}</p></section>` : ''}
    </main>
  </article>`;
}

/* ---------- 윈터/썸머스쿨 보고서: 첫 상담 / 중간 점검 / 주간 플랜(지난주 최종 + 이번 주) ---------- */
export const reportTitle = (r) => { const S = r?.stats; return S?.is_new ? '신규생 상담 보고서' : S?.kind === '점검' ? '중간 점검 보고서' : S?.kind === '플랜' ? (S.first ? `${S.camp} 첫 상담 보고서` : '주간 플랜 보고서') : '주간 학습 보고서'; };
const wi = (p, c = '') => `<svg class="wr-i ${c}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const disc = '<circle cx="12" cy="12" r="9.2" fill="currentColor" stroke="none"/>';
const IC = { ok: wi(`${disc}<path d="M7.8 12.3l2.9 2.9 5.6-5.9" stroke="#fff"/>`, 'g'), go: wi(`${disc}<path d="M7.8 12h8M12.6 8.6L16 12l-3.4 3.4" stroke="#fff"/>`, 'r'), up: wi(`${disc}<path d="M12 7.2v5.6M12 16.4v.1" stroke="#fff" stroke-width="2.3"/>`, 'r'),
  box: wi('<rect x="4" y="4" width="16" height="16" rx="5"/>', 'bx'), clock: wi('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 'sd'), list: wi('<rect x="5" y="4.5" width="14" height="16" rx="3"/><path d="M9 3.5h6v3H9zM8.8 11.5h6.4M8.8 15.5h4.4"/>', 'sd') };
const acTitle = (x) => (x.academy && x.title !== '학원 숙제' ? `학원 숙제, ${x.title}` : x.title);
const pbTitle = (x) => (x.academy && x.title === '학원 숙제' ? acLine(x) : `<p>${esc(x.title)}</p>${acLine(x)}`);   // 학원 숙제는 횟수 줄에 이미 써 있음
const sec = (h, small, body) => `<section class="wr-sec"><h4>${h}${small ? `<small>${small}</small>` : ''}</h4>${body}</section>`;
const nextBox = (n) => (n ? `<div class="wr-next">${IC.clock}<small>${n.label}</small><b>${short(n.on)} ${n.time}</b></div>` : '');
const campShell = (r, student, sub, side, main) => `<article class="wr"><aside class="wr-side"><span class="wr-logo">U2M</span>
    <h3 class="wr-name">${esc(student.name)}<span>${student.grade ? `${esc(student.grade)}, ` : ''}${sub}</span></h3>${side}</aside>
  <main class="wr-main"><div class="wr-mh"><h2>${reportTitle(r)}</h2><span>상담일 ${dot(r.period_end)}</span></div>${main}</main></article>`;
const planList = (plan) => `<ul class="wr-fb wr-plan">${plan.map((x) => `<li><b>${esc(x.subject)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</b><span>${esc(acTitle(x))}</span></li>`).join('')}</ul>`;
const talk = (h, r) => (r.summary ? sec(h, '', `<p class="wr-sum">${esc(r.summary)}</p>`) : '');

function midReportCard(r, student) {
  const S = r.stats, mid = S.mid || [], bad = mid.filter((x) => x.ok === false).length, fb = (r.subject_feedback || []).filter((x) => x.text), until = S.until ? short(S.until) : '';
  const day = r.period_end ? short(r.period_end).match(/\((.)\)/)?.[1] : '';
  const side = `${mid.length ? `<div class="wr-mid"><small>중간 점검 결과</small><p class="g"><span>${IC.ok}양호</span><b>${mid.filter((x) => x.ok).length}</b></p><p class="r"><span>${IC.up}보완 필요</span><b>${bad}</b></p></div>` : ''}
    ${badgesOf(r).includes('주말등원') ? `<ul class="wr-badges camp"><li class="must"><span class="wr-b-ic">${WEEKEND.icon}</span><div><b style="color:${WEEKEND.color}">${WEEKEND.title}</b><small>${WEEKEND.sub}</small></div></li></ul>` : ''}${nextBox(S.next)}`;
  return campShell(r, student, `${md(r.period_start)} – ${S.until ? md(S.until) : ''}`, side,
    `${r.is_absent ? '<p class="wr-absent">이번 중간 점검에 결석하였습니다. 학생이 입력한 진행률을 기준으로 안내드립니다.</p>' : `<p class="wr-lead">이번 주 계획은 ${until}까지이며, 아래는 ${day}요일까지 진행한 중간 결과입니다.</p>`}
    ${mid.length ? sec('중간 이행도', '', `<ul class="wr-pb mid">${mid.map((x) => `<li><b>${esc(x.subject)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</b><div>${pbTitle(x)}<span class="wr-pbar"><i class="${x.ok === false ? 'r' : ''}" style="width:${x.rate ?? 0}%"></i></span></div><em class="${x.ok === false ? 'r' : ''}"><b>${x.rate != null ? `${x.rate}%` : '-'}</b>${x.ok === false ? IC.up : x.ok ? IC.ok : ''}</em></li>`).join('')}</ul>`) : ''}
    ${fb.length ? sec('과목별 피드백', '', `<ul class="wr-fb">${fb.map((x) => `<li><b>${esc(x.subject)}</b><span>${esc(x.text)}</span></li>`).join('')}</ul>`) : ''}
    ${S.makeup?.length ? sec('보완 학습 계획', `${until}까지`, `<ul class="wr-fb wr-wk">${S.makeup.map((m) => `<li><b>${esc(m.subject)}</b><span>${esc(m.text)}</span>${IC.box}</li>`).join('')}</ul>`) : ''}
    ${talk('선생님 의견', r)}`);
}

function campPlanCard(r, student) {
  const S = r.stats, plan = r.next_plan || [], rates = (r.rates || []).filter((x) => x.rate != null), until = S.until ? short(S.until) : '';
  const avg = rates.length ? Math.round(rates.reduce((a, x) => a + x.rate, 0) / rates.length) : null, last = !S.first && (rates.length || S.makeup?.length);
  const earned = S.first ? [] : BADGE_ORDER.filter((k) => k !== '주말등원' && badgesOf(r).includes(k) && BADGES[k]), stats = { ...S, avg };
  const side = `${avg != null && !S.first ? `<div class="wr-avg">${ring(avg)}<div class="wr-avg-tx"><small>최종 이행도</small><b>${avg}<i>%</i></b></div></div>`
    : plan.length ? `<div class="wr-pn">${IC.list}<small>이번 주 계획</small><b>${plan.length}<i>개</i></b><span>${esc([...new Set(plan.map((x) => x.subject))].join(', '))}</span></div>` : ''}
    ${earned.length ? `<p class="wr-side-h">지난주 배지</p><ul class="wr-badges">${earned.map((k) => { const b = BADGES[k]; return `<li><span class="wr-b-ic">${b.icon}</span><div><b style="color:${b.color}">${b.title}</b><small>${b.sub(stats)}</small></div></li>`; }).join('')}</ul>` : ''}${nextBox(S.next)}`;
  const absent = r.is_absent ? '<p class="wr-absent">이번 플랜 코칭에 결석하였습니다. 다음 상담에서 계획을 함께 세우겠습니다.</p>' : '';
  if (S.first) {
    // 과목별 학습 설계: 분량 + 그렇게 정한 까닭 (정돈한 글이 없으면 선생님 메모 그대로)
    const subs = [...new Set(plan.map((x) => x.subject))], say = (s) => (r.subject_feedback || []).find((x) => x.subject === s)?.text || plan.filter((x) => x.subject === s && x.why).map((x) => x.why).join(' ');
    return campShell(r, student, `${md(r.period_end)} – ${S.until ? md(S.until) : ''}`, side, `${absent}
      ${S.goal ? sec(`${S.camp} 목표`, '', `<p class="wr-goal">${esc(S.goal)}</p>`) : ''}
      ${plan.length ? sec('과목별 학습 설계', `${until}까지`, `<ul class="wr-why">${subs.map((s) => `<li><b>${esc(s)}</b><div>${plan.filter((x) => x.subject === s).map((x) => `<strong>${x.detail ? `${esc(x.detail)} ` : ''}${esc(acTitle(x))}</strong>`).join('')}${say(s) ? `<p>${esc(say(s))}</p>` : ''}</div></li>`).join('')}</ul>`) : ''}
      ${talk('선생님 한마디', r)}`);
  }
  const mids = rates.some((x) => x.mid != null);
  return campShell(r, student, `${md(r.period_end)} 상담`, side, `${absent}
    ${last ? `<div class="wr-part first"><h3>지난주 최종 점검${S.from ? `<small>${md(S.from)} – ${md(S.to)}</small>` : ''}</h3>
      ${rates.length ? sec('최종 이행도', '', `<ul class="wr-pb${mids ? ' fin' : ' mid'}">${rates.map((x) => `<li><b>${esc(x.subject)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</b><div>${pbTitle(x)}<span class="wr-pbar"><i class="${x.rate < 50 ? 'r' : ''}" style="width:${x.rate}%"></i>${x.mid != null ? `<i class="l" style="width:${Math.min(x.mid, x.rate)}%"></i>` : ''}</span></div><div class="wr-fin">${x.mid != null ? `<small>${x.mid}% →</small>` : ''}<b class="${x.rate < 50 ? 'r' : ''}">${x.rate}%</b></div></li>`).join('')}</ul>`) : ''}
      ${S.makeup?.length ? sec('보완 학습 결과', '', `<ul class="wr-fb wr-wk">${S.makeup.map((m) => `<li><b>${esc(m.subject)}</b><span>${esc(m.text)}</span><em class="${m.done ? 'g' : 'r'}">${m.done ? `완료${IC.ok}` : `이번 주로 이어서${IC.go}`}</em></li>`).join('')}</ul>`) : ''}</div>` : ''}
    ${plan.length ? (last ? `<div class="wr-part"><h3>이번 주 계획<small>${until}까지</small></h3><section class="wr-sec">${planList(plan)}</section></div>` : sec('이번 주 계획', `${until}까지`, planList(plan))) : ''}
    ${talk('선생님 한마디', r)}`);
}

/* ---------- 신규생 상담 보고서 ---------- */
function newReportCard(r, student) {
  const P = r.stats.profile || {};
  const plan = r.next_plan || [];
  const habits = (P.habits || []).filter(Boolean);
  const tile = (cls, label, v, icon) => `<div class="wr-tile ${cls}"><span class="wr-tile-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></span>
    <small>${label}</small><b>${v ? esc(v) : '-'}</b></div>`;
  return `<article class="wr">
    <aside class="wr-side">
      <span class="wr-logo">U2M</span>
      <h3 class="wr-name">${esc(student.name)}<span>${student.grade ? `${esc(student.grade)}, ` : ''}신규 상담</span></h3>
      ${P.strong_subjects?.length || P.weak_subjects?.length ? `<div class="wr-sw">
        ${tile('st', '자신 있는 과목', P.strong_subjects?.[0], '<path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>')}
        ${tile('wk', '보완할 과목', P.weak_subjects?.[0], '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="0.8"/>')}
      </div>` : ''}
    </aside>
    <main class="wr-main">
      <div class="wr-mh"><h2>신규생 상담 보고서</h2><span>상담일 ${dot(r.period_end)}</span></div>
      ${P.goal ? `<section class="wr-sec"><h4>학생 목표</h4><p class="wr-goal">${esc(P.goal)}</p></section>` : ''}
      ${habits.length ? `<section class="wr-sec"><h4>몰입관에서 만들 공부 습관</h4>
        <ol class="wr-habits">${habits.map((h, i) => `<li><b>${i + 1}</b><span>${esc(h)}</span></li>`).join('')}</ol></section>` : ''}
      ${plan.length ? `<section class="wr-sec"><h4>다음 주 계획</h4>
        <ul class="wr-fb">${plan.map((x) => `<li><b>${esc(x.subject)}${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</b><span>${esc(x.academy && x.title !== '학원 숙제' ? `학원 숙제, ${x.title}` : x.title)}</span></li>`).join('')}</ul></section>` : ''}
      ${r.summary ? `<section class="wr-sec"><h4>총평</h4><p class="wr-sum">${esc(r.summary)}</p></section>` : ''}
    </main>
  </article>`;
}

/* ---------- 폭 794 고정 → 들어갈 자리 폭에 맞춰 축소 ---------- */
export const A4_W = 794;
export function mountReport(el, r, student, { scale } = {}) {
  el._ro?.disconnect();
  el.classList.add('wr-fit');
  el.innerHTML = `<div class="wr-scale">${reportCard(r, student)}</div>`;
  const inner = el.firstElementChild;
  const fit = () => {
    const s = scale || el.clientWidth / A4_W;
    inner.style.transform = `scale(${s})`;
    el.style.height = `${Math.ceil(inner.offsetHeight * s)}px`;
    if (scale) el.style.width = `${Math.ceil(A4_W * s)}px`;
  };
  fit();
  if (!scale) { el._ro = new ResizeObserver(fit); el._ro.observe(el); }
}
