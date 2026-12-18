// 앱 시작점: 로그인 상태를 보고 알맞은 화면으로
//   로그아웃 상태: 역할 고르기 → (학생·학부모) 4자리 / (선생님) 아이디·비밀번호
//   가족 로그인 후: 학생 → 이름 고르기(1명이면 바로) / 학부모 → 번호 겹칠 때만 가족 고르기
import { whoAmI, signOut, setRole, getRole, savedPick, savePick } from './auth.js';
import { sb, isParentEmail } from './sb.js';
import { renderRole, renderFamilyLogin, renderTeacherLogin } from './views/login.js';
import { renderWho } from './views/who.js';
import { renderUnknown } from './views/home.js';
import { renderStudentHome } from './views/student.js';
import { renderParentHome } from './views/parent.js';
import { renderTeacher } from './teacher/shell.js';
import { inAppGate } from './views/inapp-gate.js';
import { FIXED_ROLE, PREVIEW, GAS, reloadApp } from './app-role.js';
import { esc } from './ui.js';
import { renderKiosk, kioskOn, setKiosk } from './views/kiosk.js';
import { setHours } from './data/att-rules.js';

async function logout() {
  await signOut();
  route();
}

function showLogin() {
  // 역할별 링크: 고르기 없이 바로 그 로그인 ('처음으로' = 이 로그인 처음부터)
  if (FIXED_ROLE) {
    setRole(FIXED_ROLE);
    if (FIXED_ROLE === 'teacher') return renderTeacherLogin({ onDone: route, onBack: showLogin });
    return renderFamilyLogin({ role: FIXED_ROLE, onDone: route, onBack: showLogin });
  }
  renderRole({
    // 키오스크: 선생님 로그인 후 켜짐
    onKiosk: GAS ? () => { setKiosk(true); setRole('teacher'); renderTeacherLogin({ onDone: route, onBack: () => { setKiosk(false); logout(); } }); } : null,
    onPick: (role) => {
      setRole(role);
      if (role === 'teacher') renderTeacherLogin({ onDone: route, onBack: logout });
      else renderFamilyLogin({ role, onDone: route, onBack: logout });
    },
  });
}

// 학부모용: 자녀를 가족별로 묶기 (번호가 같은 가족이 여럿일 수 있음)
function groupFamilies(students) {
  const map = new Map();
  for (const s of students) {
    if (!map.has(s.family_id)) map.set(s.family_id, []);
    map.get(s.family_id).push(s);
  }
  return [...map.entries()].map(([id, kids]) => ({ id, kids }));
}

// 버전 표시 (오른쪽 아래 작게): 화면 = GitHub 에 올린 시각 · 서버 = 붙여넣은 Code.gs 시각
if (window.MOLIP_VER && !document.getElementById('ver-tag')) {
  const v = window.MOLIP_VER, el = document.createElement('div');
  el.id = 'ver-tag'; el.textContent = `화면 ${v.app || '-'}, 서버 ${v.server || '-'}`;
  document.body.appendChild(el);
}
// 로그인이 풀리면 열려 있던 창을 닫고 로그인 화면으로
window.addEventListener('molip-auth', () => { document.querySelectorAll('.overlay').forEach((e) => e.remove()); route(); });
async function route() {
  let me;
  try { me = await whoAmI(); }
  catch {
    if (window.molipFail) { window.__failShown = 0; return window.molipFail(); }
    document.getElementById('app').innerHTML =
      '<div class="splash">연결 오류가 발생했습니다. 새로고침하세요.</div>';
    return;
  }

  if (!me) return showLogin();
  // 운영 시간 · 휴원일 (설정)
  try { const { data } = await sb.from('app_settings').select('value').eq('key', 'hours'); setHours(data?.[0]?.value); } catch { /* 기본값 */ }
  // 역할별 링크에 다른 역할 계정이 남아 있으면 그 링크의 로그인으로
  if (FIXED_ROLE === 'teacher' && me.role !== 'teacher') return logout();
  if (FIXED_ROLE && FIXED_ROLE !== 'teacher' && me.role === 'teacher') return logout();
  if (me.role === 'teacher' && kioskOn()) return renderKiosk({ me });
  if (me.role === 'teacher') {
    const pv = location.hash.match(/^#\/as\/(s|p)\/([0-9a-f-]{36})/);
    if (pv) return renderPreview(pv[1], pv[2]);
    return renderTeacher({ me, onLogout: logout });
  }
  if (me.role !== 'family') return renderUnknown({ onLogout: logout });

  const { email, students } = me;
  // 학부모 계정(p…)은 항상 학부모 화면 · 학생 번호 계정으로 학부모 화면은 SQL 21 이후엔 다시 로그인(비밀번호 분리)
  let role = isParentEmail(email) ? 'parent' : FIXED_ROLE || getRole();
  if (FIXED_ROLE && role !== FIXED_ROLE) return logout();   // 학생 링크에 학부모 계정 등
  if (role === 'parent' && !isParentEmail(email)) {
    const { error } = await sb.rpc('parent_mode');
    if (!error) return logout();
  }
  if (role !== 'student' && role !== 'parent') return logout();   // 역할 정보가 없으면 처음부터
  const pick = savedPick(email);
  const choose = (id) => { savePick(email, id); route(); };

  if (role === 'student') {
    const stu = students.find((s) => s.id === pick) || (students.length === 1 ? students[0] : null);
    if (stu) return renderStudentHome({ student: stu, onLogout: logout });
    return renderWho({
      title: '학생 선택',
      items: students.map((s) => ({ id: s.id, initial: s.name.slice(-1), label: s.name, sub: s.grade })),
      onPick: choose, onLogout: logout,
    });
  }

  // 학부모
  const fams = groupFamilies(students);
  const fam = fams.find((f) => f.id === pick) || (fams.length === 1 ? fams[0] : null);
  if (fam) return renderParentHome({ students: fam.kids, onLogout: logout });
  renderWho({
    title: '자녀 선택',
    items: fams.map((f) => ({
      id: f.id, initial: f.kids[0].name.slice(-1),
      label: f.kids.map((k) => k.name).join(', '),
      sub: f.kids.map((k) => k.grade).join(', '),
    })),
    onPick: choose, onLogout: logout,
  });
}

/* 선생님: 학생, 학부모 화면 그대로 열어보기 (#/as/s/학생id, #/as/p/가족id) */
async function renderPreview(kind, id) {
  const back = () => {
    let h = '';
    try { h = sessionStorage.getItem('molip-pv-back') || ''; } catch { /* */ }
    reloadApp(/^#\/as\//.test(h) ? '' : h);
  };
  const q = sb.from('students').select('*');
  const { data, error } = await (kind === 's' ? q.eq('id', id) : q.eq('family_id', id).neq('status', '퇴원').order('name'));
  if (error || !data?.length) { back(); return; }
  PREVIEW.on = true;
  if (kind === 's') await renderStudentHome({ student: data[0], onLogout: back });
  else await renderParentHome({ students: data, onLogout: back });
  document.body.classList.add('is-preview');
  document.body.insertAdjacentHTML('beforeend', `<div class="pv-bar" role="status"><span><b>${esc(data.map((s) => s.name).join(', '))}</b> ${kind === 's' ? '학생' : '학부모'} 화면</span><button type="button" id="pv-x">선생님 화면으로</button></div>`);
  document.getElementById('pv-x').addEventListener('click', back);
}

// Apps Script: 맨 위 창 주소의 #경로를 앱 안으로 (미리보기 · 새로 띄우기 후 같은 화면)
const topHash = () => new Promise((res) => {
  try { window.google.script.url.getLocation((l) => { if (l && l.hash && !location.hash) history.replaceState(null, '', '#' + l.hash); res(); }); setTimeout(res, 1500); }
  catch { res(); }
});
// 하얀 화면 막기: 첫 화면이 그려지면 표시 · 오류가 나서 화면이 비면 '다시 불러오기'
const blank = () => { const a = document.getElementById('app'); return !a || (!a.children.length || !a.innerText.trim()) && !document.querySelector('.sheet, .modal, .drawer, .kiosk, .lv, .bd'); };
const guard = (why) => { if (blank()) (window.molipFail || (() => { document.getElementById('app').innerHTML = '<div class="splash">화면을 불러오지 못했어요. 새로고침하세요.</div>'; }))(why); };
addEventListener('error', () => setTimeout(() => guard('error'), 300));
addEventListener('unhandledrejection', () => setTimeout(() => guard('promise'), 300));
setInterval(() => { if (window.__booted) guard('watch'); }, 5000);
const boot = (p) => p.then(() => { window.__booted = 1; }, (e) => { window.__booted = 1; console.error(e); guard('route'); });
if (GAS) topHash().then(() => boot(route()));              // 알림이 없어서 앱 안 브라우저(카톡 등)도 그대로 씀
else if (!inAppGate()) route();   // 카톡 등 앱 안 브라우저면 크롬 · 사파리로 열게
