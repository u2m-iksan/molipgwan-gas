// 전자칠판 (다크 전체 화면): 큰 시계 · 지금 시간대 · 오늘 코칭 순서(가로, > 로 이어짐)
import { $, esc } from '../ui.js';
import { mondayOf, DOW, today, isoDow, hm, toMin } from '../date.js';
import { loadStudents } from '../data/students.js';
import { loadCoachingRows, loadCoachMoves, coachTypeOf, getPeriods, DEFAULT_PERIODS } from '../data/schedules.js';

const pad = (n) => String(n).padStart(2, '0');
const kst = () => { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); return d; };

export async function openBoard() {
  const el = document.createElement('div');
  el.className = 'bd';
  el.innerHTML = `<div class="bd-in">
    <div class="bd-top"><span class="bd-logo">U2M</span><button type="button" class="bd-x" id="bd-x" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="bd-clock"><div class="bd-time" id="bd-time"></div><p class="bd-date" id="bd-date"></p></div>
    <section class="bd-card bd-now"><div class="bd-now-h"><b id="bd-slot"></b><span id="bd-range"></span></div>
      <div class="bd-bar"><i id="bd-fill"></i></div><p class="bd-left" id="bd-left"></p></section>
    <section class="bd-card bd-co"><h4>오늘 코칭 순서</h4><ol class="bd-coach" id="bd-coach"><li class="bd-muted">불러오는 중</li></ol></section>
    </div>`;
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => el.classList.add('open'));
  try { await el.requestFullscreen?.(); } catch {}

  let alive = true;
  let periods = DEFAULT_PERIODS;
  getPeriods().then((p) => { periods = p; }).catch(() => {});
  const close = () => {
    alive = false; clearInterval(t);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    el.classList.remove('open'); document.body.style.overflow = '';
    setTimeout(() => el.remove(), 250);
  };
  $('#bd-x', el).addEventListener('click', close);
  document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', k); if (alive) close(); } });

  function tick() {
    const n = kst(), h = n.getHours(), m = n.getMinutes(), s = n.getSeconds();
    $('#bd-time', el).textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;
    $('#bd-date', el).textContent = `${n.getFullYear()}년 ${n.getMonth() + 1}월 ${n.getDate()}일 (${DOW[isoDow(today())]})`;
    // 지금 교시 (설정 '교시 시간표', 기존 앱과 같은 표) — 쉬는 시간이면 다음 교시까지
    const nowS = h * 3600 + m * 60 + s;
    const P = periods.map((p) => ({ ...p, a: toMin(p.start) * 60, b: toMin(p.end) * 60 }));
    const cur = P.find((p) => nowS >= p.a && nowS < p.b);
    const next = P.find((p) => p.a > nowS);
    let label, range, pct, left, leftLabel = '남은 시간';
    if (cur) { label = cur.label; range = `${cur.start} – ${cur.end}`; pct = (nowS - cur.a) / (cur.b - cur.a); left = cur.b - nowS; }
    else if (next) {
      const prev = [...P].reverse().find((p) => p.b <= nowS);
      label = prev ? '쉬는 시간' : '시작 전'; range = `다음 ${next.label} ${next.start}`;
      const from = prev ? prev.b : next.a - 3600; pct = Math.max(0, (nowS - from) / (next.a - from)); left = next.a - nowS; leftLabel = `${next.label}까지`;
    } else { label = '오늘 일정 종료'; range = ''; pct = 1; left = 0; }
    $('#bd-slot', el).textContent = label;
    $('#bd-range', el).textContent = range;
    $('#bd-fill', el).style.width = `${Math.min(100, pct * 100)}%`;
    $('#bd-left', el).textContent = left > 0 ? `${leftLabel} ${left >= 3600 ? `${Math.floor(left / 3600)}:` : ''}${pad(Math.floor(left / 60) % 60)}:${pad(left % 60)}` : '';
  }
  // 오늘 코칭 순서
  try {
    const [students, slots] = await Promise.all([loadStudents(), loadCoachingRows()]);
    const d = isoDow(today());
    const by = new Map(students.filter((x) => x.status === '재원').map((x) => [x.id, x]));
    const mv = await loadCoachMoves(slots, mondayOf(today()));   // 이번 주만 보강이면 그 날 · 그 시간
    const list = slots.map((r) => (mv.has(r.id) ? { ...r, ...mv.get(r.id) } : r)).filter((r) => !r.off && r.weekday === d && by.has(r.student_id))
      .map((r) => ({ s: by.get(r.student_id), slot: r })).sort((a, b) => toMin(a.slot.start_time) - toMin(b.slot.start_time));
    const nowMin = kst().getHours() * 60 + kst().getMinutes();
    $('#bd-coach', el).innerHTML = list.length ? list.map(({ s, slot }) => {
      const st = toMin(slot.start_time), en = toMin(slot.end_time);
      const cls = nowMin >= en ? 'done' : nowMin >= st ? 'now' : '';
      return `<li class="${cls}"><b>${esc(s.name)}</b><span>${hm(slot.start_time)}${coachTypeOf(slot) ? ` ${coachTypeOf(slot)}` : ''}</span></li>`;
    }).join('<li class="bd-gt" aria-hidden="true">&gt;</li>') : '<li class="bd-muted">오늘 코칭이 없습니다.</li>';
  } catch { $('#bd-coach', el).innerHTML = '<li class="bd-muted">불러오기 실패</li>'; }

  tick();
  const t = setInterval(tick, 1000);
}
