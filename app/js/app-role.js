// 역할별 링크 (/s/ 학생 · /p/ 학부모 · /t/ 선생님)
//  각 폴더의 index.html 이 window.MOLIP_ROLE · MOLIP_ROOT 를 정함 → 역할 고르기 없이 바로 그 로그인
//  로그인 정보 · 저장값도 역할별로 따로 (같은 폰에서 학부모 앱 · 학생 앱 동시에 로그인)
export const FIXED_ROLE = window.MOLIP_ROLE || null;
export const ROOT = window.MOLIP_ROOT || './';
export const KEY_SUFFIX = FIXED_ROLE ? '-' + FIXED_ROLE : '';
// 선생님이 학생 · 학부모 화면을 열어보는 중 (알림 · 기기 · 읽음 처리 안 함)
export const PREVIEW = { on: false };
// 앱 주소 (/molipgwan/) + 역할별 링크
// 구글 시트 버전(Apps Script): 링크 하나 + ?r=s|p|t 로 역할 고정
export const GAS = !!window.MOLIP_GAS;
export const APP_BASE = GAS ? String(window.MOLIP_BASE || '') : new URL(ROOT, location.href).href.replace(/[?#].*$/, '');
const roleUrl = (r) => (GAS ? `${APP_BASE}?r=${r}` : APP_BASE + r + '/');
export const LINKS = [
  { role: 'student', label: '학생', url: roleUrl('s') },
  { role: 'parent', label: '학부모', url: roleUrl('p') },
  { role: 'teacher', label: '선생님', url: roleUrl('t') },
];
// 앱 다시 띄우기 (Apps Script 안에서는 페이지 새로고침이 안 돼서 맨 위 창을 다시 엶)
export function reloadApp(hash) {
  if (GAS && window.MOLIP_URL) {
    const h = hash !== undefined ? hash : location.hash;
    // 주소가 # 뒤만 달라지면 브라우저가 새로 열지 않음 → 매번 다른 값(_)을 붙여 꼭 다시 열리게
    const base = window.MOLIP_URL + (window.MOLIP_URL.includes('?') ? '&' : '?') + '_=' + Date.now().toString(36);
    const url = base + (h && h !== '#' ? (h[0] === '#' ? h : '#' + h) : '');
    try { window.open(url, '_top'); return; } catch { /* 막히면 아래 */ }
  }
  location.reload();
}
