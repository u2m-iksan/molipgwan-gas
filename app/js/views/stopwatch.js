// 스톱워치: 검은 전체 화면. 시작 시각을 서버에 저장 → 앱을 닫아도 계속 흐름
import { $, $$, esc, toast } from '../ui.js';
import { SUBJECTS } from '../data/students.js';
import { loadSessions, sesKey, elapsedSec, startSession, pauseSession, resumeSession, stopSession, needsCheck, isStale, sinceCheck, confirmSession, autoEnd, CHECK_SEC, GRACE_SEC } from '../data/student.js';

const pad = (n) => String(n).padStart(2, '0');
export const clock = (sec) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
const dur = (sec) => { const m = Math.floor(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };

// items: 이번 계획 항목 (학원 숙제 제외) → 항목을 눌러서 재거나 '기타' (과목 + 무엇을 했는지)
export async function openStopwatch(student, { items = [], pick = null, onChange } = {}) {
  const el = document.createElement('div');
  el.className = 'sw';
  el.innerHTML = '<div class="sw-in"><p class="sw-load">불러오는 중</p></div>';
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => el.classList.add('open'));
  try { await el.requestFullscreen?.(); } catch {}

  let s = null, doneSec = 0, byKey = new Map(), busy = false, timer = null;
  const opts = items.filter((i) => !i.academy);
  // 고른 것: { key, item?, subject, memo }
  let sel = pick ? { key: pick.id, item: pick, subject: pick.subject } : opts[0] ? { key: opts[0].id, item: opts[0], subject: opts[0].subject } : { key: '기타', subject: '수학', memo: '' };
  try {
    ({ active: s, doneSec, byKey } = await loadSessions(student.id));
    if (s) { const it = opts.find((i) => i.id === s.plan_item_id); sel = it ? { key: it.id, item: it, subject: it.subject } : { key: '기타', subject: s.subject, memo: s.memo || '' }; }
  }
  catch (e) { el.querySelector('.sw-in').innerHTML = `<p class="sw-load">불러오기 실패: ${esc(e.message)}</p>`; }

  const close = () => {
    clearInterval(timer);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    el.classList.remove('open');
    document.body.style.overflow = '';
    setTimeout(() => el.remove(), 250);
    onChange?.();
  };

  const subjects = [...new Set([...opts.map((i) => i.subject), ...SUBJECTS])];
  // 항목별 오늘 순공 (h:mm) — 버튼 아래
  const keySec = (k) => [...byKey].filter(([x]) => (k === '기타' ? x.startsWith('기타:') : x === k)).reduce((a, [, v]) => a + v, 0)
    + (s && (k === '기타' ? !s.plan_item_id : s.plan_item_id === k) ? elapsedSec(s) : 0);
  const keyT = (k) => { const v = keySec(k); return v >= 60 ? `${Math.floor(v / 3600)}:${pad(Math.floor(v / 60) % 60)}` : ''; };
  const label = () => (sel.item ? `${sel.item.subject} · ${sel.item.title}` : `${sel.subject}${sel.memo ? ` · ${sel.memo}` : ''}`);
  function draw() {
    const run = !!s, paused = !!s?.paused_at;
    el.innerHTML = `<div class="sw-in">
      <div class="sw-top">
        <span class="sw-today">${run ? `이번 세션 <b id="sw-sess">${dur(elapsedSec(s))}</b>` : ''}</span>
        <button type="button" class="sw-x" id="sw-x" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="sw-mid">
        <p class="sw-state ${run ? (paused ? 'paused' : 'on') : ''}">${run ? (paused ? '일시정지' : `${esc(label())} 공부 중`) : '무엇을 공부할지 고르고 시작하세요'}</p>
        <p class="sw-lbl">오늘 순공</p>
        <div class="sw-time" id="sw-time">${clock(doneSec + elapsedSec(s))}</div>
        <div class="sw-subs sw-items">${opts.map((i) => `<button type="button" data-key="${esc(i.id)}" class="${sel.key === i.id ? 'on' : ''}"${run && sel.key !== i.id ? ' disabled' : ''}><em>${esc(i.subject)}</em>${esc(i.title)}<small data-keyt="${esc(i.id)}">${keyT(i.id)}</small></button>`).join('')}
          <button type="button" data-key="기타" class="${sel.key === '기타' ? 'on' : ''}"${run && sel.key !== '기타' ? ' disabled' : ''}><em>계획 말고</em>기타<small data-keyt="기타">${keyT('기타')}</small></button></div>
        ${sel.key === '기타' && !run ? `<div class="sw-etc"><div class="sw-etc-s">${subjects.map((x) => `<button type="button" data-esub="${esc(x)}" class="${x === sel.subject ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>
          <input id="sw-memo" maxlength="60" placeholder="무엇을 했나요? (예: 마플 p.20–40)" value="${esc(sel.memo || '')}" autocomplete="off"></div>` : ''}
      </div>
      <div class="sw-btns">
        ${run ? `<button type="button" class="sw-b ghost" id="sw-pause">${paused ? '계속' : '일시정지'}</button>
                 <button type="button" class="sw-b stop" id="sw-stop">종료</button>`
              : '<button type="button" class="sw-b go" id="sw-go">시작</button>'}
      </div>
    </div>`;
    el.classList.toggle('running', run && !paused);
  }
  const tick = () => {
    // 큰 시계 = 오늘 누적 (끝난 세션 + 지금 세션) → 껐다 켜도 이어서 쌓임
    const t = $('#sw-time', el); if (t) t.textContent = clock(doneSec + elapsedSec(s));
    const ss = $('#sw-sess', el); if (ss) ss.textContent = dur(elapsedSec(s));
    if (s) { const k = s.plan_item_id || '기타', q = el.querySelector(`[data-keyt="${CSS.escape(k)}"]`); if (q) q.textContent = keyT(k); }
    checkTick();
  };
  // 2시간 확인 팝업 (10분 안에 응답 없으면 2시간만 기록하고 종료)
  function checkTick() {
    const box = $('#sw-check', el);
    if (!s || s.paused_at || !needsCheck(s)) { box?.remove(); return; }
    if (isStale(s)) {
      box?.remove();
      act(async () => { const done = await autoEnd(s); doneSec += done.net_seconds || 0; byKey.set(sesKey(s), (byKey.get(sesKey(s)) || 0) + (done.net_seconds || 0)); s = null; toast('응답이 없어 2시간까지만 기록되었습니다'); });
      return;
    }
    const left = CHECK_SEC + GRACE_SEC - sinceCheck(s);
    const msg = `${pad(Math.floor(left / 60))}:${pad(left % 60)} 안에 응답이 없으면 2시간까지만 기록하고 종료합니다.`;
    if (box) { $('#sw-check-t', box).textContent = msg; return; }
    el.insertAdjacentHTML('beforeend', `<div class="sw-check" id="sw-check"><div class="sw-check-in">
      <h3>계속 공부 중인가요?</h3><p id="sw-check-t">${msg}</p>
      <div class="sw-check-b"><button type="button" class="sw-b stop" id="sw-stop">종료</button><button type="button" class="sw-b go" id="sw-ok">계속</button></div>
    </div></div>`);
  }
  draw();
  timer = setInterval(tick, 1000);

  const act = async (fn) => {
    if (busy) return; busy = true;
    try { await fn(); } catch (e) { toast('저장 실패: ' + e.message); }
    busy = false; draw();
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'sw-x') return close();
    if (b.id === 'sw-ok') { $('#sw-check', el)?.remove(); return act(async () => { s = await confirmSession(s); }); }
    if (b.dataset.key && !s) {
      const it = opts.find((i) => i.id === b.dataset.key);
      sel = it ? { key: it.id, item: it, subject: it.subject } : { key: '기타', subject: sel.item ? (subjects[0] || '수학') : sel.subject, memo: sel.memo || '' };
      return draw();
    }
    if (b.dataset.esub) { sel.memo = $('#sw-memo', el)?.value || ''; sel.subject = b.dataset.esub; return draw(); }
    if (b.id === 'sw-go') {
      if (sel.key === '기타') { sel.memo = ($('#sw-memo', el)?.value || '').trim(); if (!sel.memo) { $('#sw-memo', el)?.focus(); return toast('무엇을 하는지 짧게 적어 주세요'); } }
      return act(async () => { s = await startSession(student.id, sel.subject, sel.item ? { plan_item_id: sel.item.id } : { memo: sel.memo }); });
    }
    if (b.id === 'sw-pause') return act(async () => { s = s.paused_at ? await resumeSession(s) : await pauseSession(s); });
    if (b.id === 'sw-stop') return $('#sw-check', el)?.remove(), act(async () => { const done = await stopSession(s); doneSec += done.net_seconds || 0; byKey.set(sesKey(s), (byKey.get(sesKey(s)) || 0) + (done.net_seconds || 0)); s = null; toast(`${dur(done.net_seconds || 0)} 기록되었습니다`); });
  });
  document.addEventListener('keydown', function onKey(e) { if (e.key === 'Escape' && el.isConnected) { document.removeEventListener('keydown', onKey); close(); } });
}
