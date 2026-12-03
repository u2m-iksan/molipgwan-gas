// 키오스크 (학원 태블릿): 학생 번호 뒷 4자리 → 이름 → [등원하기] — 코드 입력 없음
//  선생님이 로그인해야 켜짐 · 나가기는 선생님 비밀번호
import { mount, $, $$, esc, BRAND, ICON, toast, celebrate } from '../ui.js';
import { sb, teacherEmail } from '../sb.js';
import { today } from '../date.js';
import { reloadApp } from '../app-role.js';

const KEY = 'molip-kiosk';
export const kioskOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setKiosk = (on) => { try { on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* */ } };

const last4 = (p) => String(p || '').replace(/\D/g, '').slice(-4);
const clock = () => new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });

export async function renderKiosk({ me }) {
  let code = '';
  mount(`
    <main class="auth kiosk">
      <div class="auth-card">
        ${BRAND}
        <h1 id="k-ttl">등원 체크</h1>
        <p class="desc" id="k-desc">내 휴대폰 번호 뒷 4자리</p>
        <div class="dots" id="k-dots">${'<i></i>'.repeat(4)}</div>
        <p class="err" id="k-err" role="alert"></p>
        <div class="kiosk-pick" id="k-pick" hidden></div>
        <div class="keypad" id="k-pad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('')}
          <span></span><button type="button" data-k="0">0</button>
          <button type="button" data-k="del" aria-label="지우기">${ICON.del}</button>
        </div>
        <div class="foot"><span class="kiosk-clock" id="k-clock">${clock()}</span><button type="button" class="link" id="k-exit">키오스크 끄기</button></div>
      </div>
    </main>`);
  const tick = setInterval(() => { const c = $('#k-clock'); if (!c) return clearInterval(tick); c.textContent = clock(); }, 10000);
  const paint = () => $$('#k-dots i').forEach((d, i) => d.classList.toggle('on', i < code.length));
  const reset = () => { code = ''; paint(); $('#k-pick').hidden = true; $('#k-pad').hidden = false; $('#k-desc').textContent = '내 휴대폰 번호 뒷 4자리'; $('#k-ttl').textContent = '등원 체크'; };

  async function find(c) {
    const [{ data: st }, { data: sp }, { data: fp }] = await Promise.all([
      sb.from('students').select('id,name,grade,family_id,status').neq('status', '퇴원'),
      sb.from('student_private').select('student_id,student_phone'),
      sb.from('family_private').select('family_id,login_code'),
    ]);
    const mine = new Set((sp || []).filter((x) => last4(x.student_phone) === c).map((x) => x.student_id));
    // 휴대폰이 없는 학생은 학부모 번호로도 찾음
    const fam = new Set((fp || []).filter((x) => x.login_code === c).map((x) => x.family_id));
    return (st || []).filter((s) => mine.has(s.id) || (fam.has(s.family_id) && !(sp || []).some((x) => x.student_id === s.id && last4(x.student_phone))));
  }
  async function stateOf(sid) {
    const { data } = await sb.from('attendance').select('kind,at').eq('student_id', sid).eq('on_date', today()).order('at');
    return data?.length ? data[data.length - 1].kind : null;
  }
  async function pick(list) {
    const box = $('#k-pick');
    const rows = await Promise.all(list.map(async (s) => ({ s, k: await stateOf(s.id) })));
    $('#k-pad').hidden = true; box.hidden = false;
    $('#k-ttl').textContent = list.length > 1 ? '이름을 고르세요' : '등원 체크';
    $('#k-desc').textContent = '';
    box.innerHTML = rows.map(({ s, k }) => {
      const label = k === '외출' ? '복귀하기' : k === '등원' || k === '복귀' ? '이미 등원했어요' : '등원하기';
      return `<div class="kp-row"><b>${esc(s.name)}</b><span>${esc(s.grade || '')}</span>
        <button type="button" class="btn ${k === '등원' || k === '복귀' ? 'btn-gray' : 'btn-primary'}" data-go="${esc(s.id)}" data-kind="${k === '외출' ? '복귀' : '등원'}"${k === '등원' || k === '복귀' ? ' disabled' : ''}>${label}</button></div>`;
    }).join('') + '<button type="button" class="link kp-back" id="k-back">다시 입력</button>';
    $('#k-back').addEventListener('click', reset);
    $$('[data-go]', box).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      const s = list.find((x) => x.id === b.dataset.go), kind = b.dataset.kind;
      const { error } = await sb.from('attendance').insert({ student_id: s.id, on_date: today(), kind, at: new Date().toISOString(), auto: false, memo: '키오스크' });
      if (error) { b.disabled = false; return toast('저장 실패: ' + error.message, 'bad'); }
      celebrate(`${s.name} ${kind}`, clock(), 1300);
      setTimeout(reset, 1400);
    }));
  }
  $('#k-pad').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#k-err').textContent = '';
    if (b.dataset.k === 'del') code = code.slice(0, -1);
    else if (code.length < 4) code += b.dataset.k;
    paint();
    if (code.length < 4) return;
    const list = await find(code);
    if (!list.length) { $('#k-err').textContent = '등록된 번호가 없어요. 선생님께 말해 주세요.'; code = ''; paint(); return; }
    pick(list);
  });
  // 끄기: 선생님 비밀번호 확인
  $('#k-exit').addEventListener('click', async () => {
    const pw = prompt('키오스크를 끄려면 선생님 비밀번호를 입력하세요');
    if (!pw) return;
    const { error } = await sb.auth.signInWithPassword({ email: me.email, password: pw });
    if (error) return toast('비밀번호가 맞지 않습니다', 'bad');
    setKiosk(false); reloadApp('');
  });
}
export { teacherEmail };
