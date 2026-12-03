// 학생 테마: '기본' / '병맛'
//  기능은 하나도 안 바뀜 — 글자(말투)와 겉모습만 바뀜
//  글자는 화면에 그려진 문장을 그대로 바꿔 끼움 (원래 문장은 기억해 뒀다가 기본으로 돌아가면 되돌림)
import { sb } from '../sb.js';

export const THEMES = ['기본', '병맛'];
const KEY = (sid) => `molip_theme_${sid}`;

// 공부하니처럼: 이름표(제목 · 버튼)는 그대로, 보조 문장 몇 군데만 살짝 웃기게
const FUN = {
  '이번 달 내 몰입 기록은 아직 없어요': '이번 달 기록 0. 앱 지운 거 아니죠?',
  '무엇을 공부할지 고르고 시작하세요': '한 과목만 골라서 시작해 봐요 🎯',
  "스톱워치에서 '기타'로 잰 공부": '시키지 않아도 하는 사람 🔥',
  '이 기기에서 로그아웃할까요?': '벌써 가요? 🥲',
  '지금까지 얼마나 했나요?': '솔직히 얼마나 했어요?',
  '계속 공부 중인가요?': '자는 거 아니죠? 👀',
};
const FUN_RE = [
  [/^(등원|외출|복귀|하원|다시 등원) 처리되었습니다$/, '$1 완료!'],
];

let cur = '기본', obs = null;
const touched = new Set();
const skip = (n) => { const p = n.parentElement; return !p || p.closest('input,textarea,select,script,style,[contenteditable],.no-fun'); };
function swap(n) {
  if (skip(n)) return;
  const raw = n.nodeValue, t = raw.trim();
  if (!t) return;
  if (n.__fun && raw === n.__fun) return;            // 이미 바꾼 것
  let v = FUN[t];
  if (v == null) for (const [re, to] of FUN_RE) if (re.test(t)) { v = t.replace(re, to); break; }
  if (v == null) return;
  n.__orig = raw; n.__fun = raw.replace(t, v); n.nodeValue = n.__fun; touched.add(n);
}
function walk(root) {
  if (root.nodeType === 3) return swap(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) swap(n);
}
export function applyTheme(name) {
  cur = THEMES.includes(name) ? name : '기본';
  const fun = cur === '병맛';
  document.body.dataset.theme = fun ? 'fun' : '';
  if (fun) {
    walk(document.body);
    if (!obs) {
      obs = new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') swap(m.target); else m.addedNodes.forEach(walk); } });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  } else {
    obs?.disconnect(); obs = null;
    touched.forEach((n) => { if (n.isConnected && n.nodeValue === n.__fun) n.nodeValue = n.__orig; delete n.__fun; delete n.__orig; });
    touched.clear();
  }
}
export const themeNow = () => cur;

// 저장: 학생 계정(prefs 표) + 이 기기(다음에 열 때 바로 적용)
export function cachedTheme(sid) { try { return localStorage.getItem(KEY(sid)) || '기본'; } catch { return '기본'; } }
export async function loadTheme(sid) {
  const r = await sb.from('prefs').select('*').eq('student_id', sid);
  const t = r.data?.[0]?.theme || '기본';
  try { localStorage.setItem(KEY(sid), t); } catch { /* 무시 */ }
  return t;
}
export async function saveTheme(sid, theme) {
  try { localStorage.setItem(KEY(sid), theme); } catch { /* 무시 */ }
  const r = await sb.from('prefs').upsert({ student_id: sid, theme, updated_at: new Date().toISOString() }, { onConflict: 'student_id' });
  if (r.error) throw r.error;
}
