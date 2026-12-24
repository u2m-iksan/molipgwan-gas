// 키오스크 (학원 태블릿): 학생 이름 목록 → 이름 누르기 → [등원하기] — 코드 입력 없음
//  선생님이 로그인해야 켜짐 · 나가기는 선생님 비밀번호
import { enrollDue } from '../data/waitlist.js';
import { mount, $, esc, BRAND, toast, celebrate } from '../ui.js';
import { sb, teacherEmail } from '../sb.js';
import { today, isoDow, toMin, toTime, hm } from '../date.js';
import { isOpenDay } from '../data/att-rules.js';
import { reloadApp, ROOT } from '../app-role.js';
import { checkinBean } from '../data/rewards.js';
import { endOpenSessions } from '../data/student.js';
import { outPlan, nowMin, closeMin, acadName, todayAcademies, todayOutRequests } from '../data/outing.js';

const KEY = 'molip-kiosk';
export const kioskOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setKiosk = (on) => { try { on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* */ } };

const clock = () => new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
const GRADE = ['초', '중1', '중2', '중3', '고1', '고2', '고3', 'N수'];
const gIdx = (g) => { const k = GRADE.findIndex((x) => String(g || '').startsWith(x)); return k < 0 ? 99 : k; };

// 화면 꺼짐 막기: 되면 Wake Lock, 안 되면(앱 안 화면 등) 소리 없는 짧은 영상을 계속 재생
let wake = null, vid = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); return; } } catch { /* 막힘 → 영상 */ }
  if (vid) { vid.play().catch(() => {}); return; }
  vid = document.createElement('video');
  Object.assign(vid, { muted: true, loop: true, playsInline: true, src: `${ROOT}media/keep.mp4` });
  vid.setAttribute('playsinline', ''); vid.setAttribute('muted', '');
  Object.assign(vid.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0.01', pointerEvents: 'none', bottom: '0', left: '0' });
  document.body.appendChild(vid);
  vid.play().catch(() => {});
}
function stopAwake() { try { wake?.release(); } catch { /* */ } wake = null; if (vid) { vid.pause(); vid.remove(); vid = null; } }

const dateLabel = () => new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' });
export async function renderKiosk({ me }) {
  keepAwake();
  // 자동 재생이 막힌 기기: 처음 화면을 누를 때 다시 / 다른 앱 갔다 오면 다시
  addEventListener('pointerdown', keepAwake, { once: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && document.querySelector('.kiosk')) keepAwake(); });
  mount(`
    <main class="kiosk kiosk-list">
      <header class="kl-h"><div><span class="kl-brand">U2M 몰입관</span><h1>이름을 눌러 주세요</h1></div><div class="kl-now"><span class="kiosk-clock" id="k-clock">${clock()}</span><small id="k-date">${dateLabel()}</small></div></header>
      <p class="kl-sum" id="k-sum"></p>
      <div class="kl-grid" id="k-grid"><p class="kl-load">불러오는 중</p></div>
      <footer class="kl-f"><button type="button" class="kl-full" id="k-full" aria-label="전체 화면" title="전체 화면"></button><button type="button" class="link" id="k-exit">키오스크 끄기</button></footer>
      <div class="kl-sheet" id="k-sheet" hidden></div>
    </main>`);
  const tick = setInterval(() => { const c = $('#k-clock'); if (!c) return clearInterval(tick); c.textContent = clock(); $('#k-date').textContent = dateLabel(); }, 10000);
  let list = [], state = new Map();
  async function load() {
    await enrollDue().catch(() => {});   // 오늘이 등원 예정일인 대기 학생을 명단에
    const [{ data: st }, { data: att }] = await Promise.all([
      sb.from('students').select('*').neq('status', '퇴원'),
      sb.from('attendance').select('student_id,kind,at').eq('on_date', today()).order('at'),
    ]);
    list = (st || []).filter((x) => x.status !== '휴원').sort((a, b) => gIdx(a.grade) - gIdx(b.grade) || a.name.localeCompare(b.name, 'ko'));
    state = new Map(); for (const a of att || []) state.set(a.student_id, a.kind);
    draw();
  }
  const LBL = { 등원: '몰입 중', 복귀: '몰입 중', 외출: '외출 중', 하원: '하원' };
  function draw() {
    $('#k-grid').innerHTML = list.map((x) => {
      const k = state.get(x.id), cls = k === '외출' ? 'out' : k === '하원' ? 'off' : k ? 'in' : '';
      return `<button type="button" class="kl-n ${cls}" data-fx="kn:${esc(x.id)}" data-fx-s="${cls}" data-fx-in="0" data-id="${esc(x.id)}"><span class="kl-nm"><b>${esc(x.name)}</b><i>${esc(x.grade || '')}</i></span><small>${k ? LBL[k] : '눌러서 등원'}</small></button>`;
    }).join('') || '<p class="kl-load">학생이 없습니다</p>';
    const cnt = (f) => list.filter((x) => f(state.get(x.id))).length;
    $('#k-sum').innerHTML = `<span>등원 <b class="ok">${cnt((k) => k === '등원' || k === '복귀')}</b></span><span>아직 <b>${cnt((k) => !k)}</b></span><span>외출 ${cnt((k) => k === '외출')}</span><span>하원 ${cnt((k) => k === '하원')}</span>`;
  }
  const close = () => { const sh = $('#k-sheet'); sh.hidden = true; sh.innerHTML = ''; };
  // 저장 → 화면 반영 → 축하
  async function save(x, kind, extra = {}, label = kind) {
    if (kind === '등원' && !isOpenDay(isoDow(today()))) { toast('오늘은 학원을 열지 않는 날입니다.', 'bad'); return false; }
    const { error } = await sb.from('attendance').insert({ student_id: x.id, on_date: today(), kind, at: new Date().toISOString(), auto: false, memo: '키오스크', ...extra });
    if (error) { toast('저장 실패: ' + error.message, 'bad'); return false; }
    if (kind === '하원') await endOpenSessions(x.id);   // 켜 둔 스톱워치도 같이 멈춤
    state.set(x.id, kind); close(); draw();
    const bean = kind === '등원' && await checkinBean(x, me.email);
    celebrate(`${x.name} ${label}`, bean ? `${clock()} 제시간 등원 코인 +1` : clock(), bean ? 1600 : 1300);
    return true;
  }
  function openSheet(x) {
    const k = state.get(x.id), here = k === '등원' || k === '복귀';
    const sh = $('#k-sheet'); sh.hidden = false;
    const head = `<b>${esc(x.name)}</b><span>${esc(x.grade || '')}</span>`;
    const paint = (inner) => {
      const still = sh.querySelector('.kl-card') ? ' kl-still' : '';   // 화면만 바뀔 때는 다시 튀어나오지 않게
      sh.innerHTML = `<div class="kl-card${still}">${head}${inner}</div>`;
      sh.querySelector('[data-x]')?.addEventListener('click', close);
      sh.querySelector('[data-back]')?.addEventListener('click', home);
    };
    const busy = (el) => { sh.querySelectorAll('button').forEach((b) => { b.disabled = true; }); return el; };
    // 첫 화면: 등원 중이면 학원 / 외출 / 하원, 아니면 등원(복귀)
    function home() {
      if (!here) {
        const kind = k === '외출' ? '복귀' : '등원';
        paint(`${k === '하원' ? '<p>오늘 하원했습니다. 다시 왔다면 등원하기를 누르세요.</p>' : ''}
          <div class="kl-btns"><button type="button" class="btn btn-gray" data-x>취소</button><button type="button" class="btn btn-primary" data-go>${kind}하기</button></div>`);
        sh.querySelector('[data-go]').addEventListener('click', (ev) => { busy(ev.currentTarget); save(x, kind).then((ok) => { if (!ok) home(); }); });
        return;
      }
      paint(`<div class="kl-acts kl-2"><button type="button" data-a="out"><b>외출</b></button>
          <button type="button" data-a="off"><b>하원</b></button></div>
        <div class="kl-btns"><button type="button" class="btn btn-gray" data-x>취소</button></div>`);
      sh.querySelector('.kl-acts').addEventListener('click', (ev) => {
        const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return;
        if (a === 'off') { busy(); save(x, '하원').then((ok) => { if (!ok) home(); }); } else out();
      });
    }
    // 외출: 사유를 여러 개 고르면 (학원 · 식사 · 앱에서 신청한 외출) 복귀 시각을 합쳐서 계산
    async function out() {
      paint('<p>불러오는 중</p>');
      const [acads, reqs] = await Promise.all([todayAcademies(x), todayOutRequests(x.id)]);
      const nm = acadName;
      const pick = new Set();   // 'a0' 학원, 'm' 식사, 'r0' 신청
      const draw2 = () => {
        const plan = outPlan(nowMin(), isoDow(today()) <= 5, acads.filter((_, i) => pick.has('a' + i)), pick.has('m'), reqs.filter((_, i) => pick.has('r' + i)), nm);
        const late = !!plan && plan.back >= closeMin();   // 운영 시간 안에 못 돌아오면 하원
        const row = (key, name, sub) => `<button type="button" data-k="${key}" class="${pick.has(key) ? 'on' : ''}"><i class="kl-ck" aria-hidden="true"></i><b>${esc(name)}</b><span>${esc(sub)}</span></button>`;
        paint(`<div class="kl-list kl-multi">
            ${acads.map((r, i) => row('a' + i, nm(r), `${hm(r.start_time)} ~ ${hm(r.end_time)}`)).join('')}
            ${row('m', '식사', '')}
            ${reqs.map((r, i) => row('r' + i, r.reason || '기타', `${r.start_time ? hm(r.start_time) : ''} ~ ${hm(r.end_time)}${r.status === '대기' ? ' 승인 대기' : ''}`)).join('')}
          </div>
          ${reqs.length ? '' : '<p class="kl-note">그 밖의 외출은 앱에서 먼저 신청해 주세요.</p>'}
          ${!plan ? '<p class="kl-note">사유를 모두 골라 주세요.</p>'
    : late ? `<div class="kl-cf"><strong>하원</strong><em>운영 종료 ${toTime(closeMin())} 전에 돌아올 수 없어 하원으로 처리됩니다.</em></div>`
      : `<div class="kl-cf"><strong>${toTime(plan.back)}</strong><small>까지 돌아와 주세요</small><em>${esc(plan.why.join(', '))}</em></div>`}
          <div class="kl-btns"><button type="button" class="btn btn-gray" data-back>이전</button><button type="button" class="btn btn-primary" data-go${plan ? '' : ' disabled'}>${late ? '하원하기' : '외출하기'}</button></div>`);
        sh.querySelector('.kl-list').addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-k]'); if (!b) return;
          pick.has(b.dataset.k) ? pick.delete(b.dataset.k) : pick.add(b.dataset.k); draw2();
        });
        sh.querySelector('[data-go]').addEventListener('click', () => {
          if (!plan) return; busy();
          (late ? save(x, '하원', { reason: plan.reason }) : save(x, '외출', { reason: plan.reason, expect_back: toTime(plan.back) })).then((ok) => { if (!ok) home(); });
        });
      };
      draw2();
    }
    home();
  }
  $('#k-sheet').addEventListener('click', (ev) => { if (ev.target === ev.currentTarget) close(); });
  $('#k-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    openSheet(list.find((y) => y.id === b.dataset.id));
  });
  await load();
  // 다른 기기(학생 앱)에서 등원한 것도 반영
  const poll = setInterval(() => { if (!$('#k-grid')) return clearInterval(poll); if ($('#k-sheet').hidden) load().catch(() => {}); }, 30000);

  // 끄기: 선생님 비밀번호 확인
  // 전체 화면 (다시 누르면 원래대로)
  const FS_IN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/></svg>';
  const FS_OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4"/></svg>';
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const paintFs = () => { const b = $('#k-full'); if (!b) return document.removeEventListener('fullscreenchange', paintFs); b.innerHTML = fsEl() ? FS_OUT : FS_IN; b.setAttribute('aria-label', fsEl() ? '전체 화면 끄기' : '전체 화면'); b.title = b.getAttribute('aria-label'); };
  paintFs(); document.addEventListener('fullscreenchange', paintFs);
  $('#k-full').addEventListener('click', async () => {
    const d = document.documentElement;
    try {
      if (fsEl()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else await (d.requestFullscreen || d.webkitRequestFullscreen).call(d);
    } catch { toast('이 기기에서는 전체 화면을 켤 수 없습니다.'); }
    paintFs();
  });
  $('#k-exit').addEventListener('click', async () => {
    const pw = prompt('키오스크를 끄려면 선생님 비밀번호를 입력하세요');
    if (!pw) return;
    const { error } = await sb.auth.signInWithPassword({ email: me.email, password: pw });
    if (error) return toast('비밀번호가 맞지 않습니다', 'bad');
    stopAwake(); setKiosk(false); reloadApp('');
  });
}
export { teacherEmail };
