// 키오스크 (학원 태블릿): 학생 이름 목록 → 이름 누르기 → [등원하기] — 코드 입력 없음
//  선생님이 로그인해야 켜짐 · 나가기는 선생님 비밀번호
import { mount, $, esc, BRAND, toast, celebrate } from '../ui.js';
import { sb, teacherEmail } from '../sb.js';
import { today, isoDow, toMin, toTime, hm } from '../date.js';
import { loadStudentSchedules, loadVacations, withTerm, termOk, todayWithOverrides } from '../data/schedules.js';
import { reloadApp, ROOT } from '../app-role.js';
import { checkinBean } from '../data/rewards.js';
import { endOpenSessions } from '../data/student.js';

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
      <footer class="kl-f"><button type="button" class="link" id="k-exit">키오스크 끄기</button></footer>
      <div class="kl-sheet" id="k-sheet" hidden></div>
    </main>`);
  const tick = setInterval(() => { const c = $('#k-clock'); if (!c) return clearInterval(tick); c.textContent = clock(); $('#k-date').textContent = dateLabel(); }, 10000);
  let list = [], state = new Map();
  async function load() {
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
      return `<button type="button" class="kl-n ${cls}" data-id="${esc(x.id)}"><span class="kl-nm"><b>${esc(x.name)}</b><i>${esc(x.grade || '')}</i></span><small>${k ? LBL[k] : '눌러서 등원'}</small></button>`;
    }).join('') || '<p class="kl-load">학생이 없습니다</p>';
    const cnt = (f) => list.filter((x) => f(state.get(x.id))).length;
    $('#k-sum').innerHTML = `<span>등원 <b class="ok">${cnt((k) => k === '등원' || k === '복귀')}</b></span><span>아직 <b>${cnt((k) => !k)}</b></span><span>외출 ${cnt((k) => k === '외출')}</span><span>하원 ${cnt((k) => k === '하원')}</span>`;
  }
  const close = () => { const sh = $('#k-sheet'); sh.hidden = true; sh.innerHTML = ''; };
  // 저장 → 화면 반영 → 축하
  async function save(x, kind, extra = {}, label = kind) {
    const { error } = await sb.from('attendance').insert({ student_id: x.id, on_date: today(), kind, at: new Date().toISOString(), auto: false, memo: '키오스크', ...extra });
    if (error) { toast('저장 실패: ' + error.message, 'bad'); return false; }
    if (kind === '하원') await endOpenSessions(x.id);   // 켜 둔 스톱워치도 같이 멈춤
    state.set(x.id, kind); close(); draw();
    const bean = kind === '등원' && await checkinBean(x, me.email);
    celebrate(`${x.name} ${label}`, bean ? `${clock()} 제시간 등원 코인 +1` : clock(), bean ? 1600 : 1300);
    return true;
  }
  const nowMin = () => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })); return n.getHours() * 60 + n.getMinutes(); };
  const CAP = 23 * 60 + 50;
  // 오늘 남은 학원 (학기 / 방학 · 보강 · 휴강 반영)
  async function academies(x) {
    try {
      const t = today(), rows = withTerm(await loadStudentSchedules(x.id), x.school, await loadVacations());
      const day = rows.filter((r) => r.weekday === isoDow(t) && r.valid_from <= t && (!r.valid_to || r.valid_to >= t) && termOk(r, rows.termAt(t)));
      return (await todayWithOverrides(day, t)).filter((r) => r.category === '학원' && toMin(r.end_time) > nowMin()).sort((a, b) => (a.start_time < b.start_time ? -1 : 1));
    } catch { return []; }
  }
  function openSheet(x) {
    const k = state.get(x.id), here = k === '등원' || k === '복귀';
    const sh = $('#k-sheet'); sh.hidden = false;
    const head = `<b>${esc(x.name)}</b><span>${esc(x.grade || '')}</span>`;
    const paint = (inner) => {
      sh.innerHTML = `<div class="kl-card">${head}${inner}</div>`;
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
      paint(`<div class="kl-acts"><button type="button" data-a="acad"><b>학원</b></button>
          <button type="button" data-a="out"><b>외출</b></button>
          <button type="button" data-a="off"><b>하원</b></button></div>
        <div class="kl-btns"><button type="button" class="btn btn-gray" data-x>취소</button></div>`);
      sh.querySelector('.kl-acts').addEventListener('click', (ev) => {
        const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return;
        if (a === 'off') { busy(); save(x, '하원').then((ok) => { if (!ok) home(); }); } else if (a === 'acad') acad(); else out();
      });
    }
    // 학원: 오늘 남은 학원을 고르면 복귀 예정 = 끝나고 20분 뒤
    async function acad() {
      paint('<p>불러오는 중</p>');
      const list = await academies(x);
      const nm = (r) => r.title || (r.subject ? `${r.subject}학원` : '학원');
      const bk = (r) => toTime(Math.min(toMin(r.end_time) + 20, CAP));
      paint(`${list.length ? `<div class="kl-list">${list.map((r, i) => `<button type="button" data-k="${i}"><b>${esc(nm(r))}</b><span>${hm(r.start_time)} ~ ${hm(r.end_time)}</span><em>${bk(r)} 복귀</em></button>`).join('')}</div>`
        : '<p>오늘 남은 학원 일정이 없습니다. 시간표에 없는 학원이면 외출로 기록하세요.</p>'}
        <div class="kl-btns"><button type="button" class="btn btn-gray" data-back>이전</button></div>`);
      sh.querySelector('.kl-list')?.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-k]'); if (!b) return;
        const r = list[Number(b.dataset.k)]; busy();
        save(x, '외출', { reason: `학원 ${nm(r)}`, expect_back: bk(r) }, '학원').then((ok) => { if (!ok) home(); });
      });
    }
    // 외출: 사유 → 돌아오는 시각
    function out() {
      let reason = null;
      const draw2 = () => {
        paint(`<div class="kl-q"><span>사유</span><div class="kl-opts" id="k-why">${['식사', '병원', '기타'].map((r) => `<button type="button" data-r="${r}" class="${reason === r ? 'on' : ''}">${r}</button>`).join('')}</div></div>
          <div class="kl-q"><span>돌아오는 시각</span><div class="kl-opts" id="k-back">${[30, 60, 120].map((m) => `<button type="button" data-m="${m}"${reason ? '' : ' disabled'}>${m < 60 ? `${m}분` : `${m / 60}시간`} 뒤</button>`).join('')}</div></div>
          <div class="kl-btns"><button type="button" class="btn btn-gray" data-back>이전</button></div>`);
        sh.querySelector('#k-why').addEventListener('click', (ev) => { const b = ev.target.closest('[data-r]'); if (b) { reason = b.dataset.r; draw2(); } });
        sh.querySelector('#k-back').addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-m]'); if (!b || !reason) return; busy();
          save(x, '외출', { reason, expect_back: toTime(Math.min(Math.ceil((nowMin() + Number(b.dataset.m)) / 10) * 10, CAP)) }).then((ok) => { if (!ok) home(); });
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
  $('#k-exit').addEventListener('click', async () => {
    const pw = prompt('키오스크를 끄려면 선생님 비밀번호를 입력하세요');
    if (!pw) return;
    const { error } = await sb.auth.signInWithPassword({ email: me.email, password: pw });
    if (error) return toast('비밀번호가 맞지 않습니다', 'bad');
    stopAwake(); setKiosk(false); reloadApp('');
  });
}
export { teacherEmail };
