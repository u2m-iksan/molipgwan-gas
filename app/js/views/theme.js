// 학생 테마: '기본' / '병맛'
//  기능은 하나도 안 바뀜 — 글자(말투)와 겉모습만 바뀜
//  글자는 화면에 그려진 문장을 그대로 바꿔 끼움 (원래 문장은 기억해 뒀다가 기본으로 돌아가면 되돌림)
import { sb } from '../sb.js';

export const THEMES = ['기본', '병맛'];
const KEY = (sid) => `molip_theme_${sid}`;

const FUN = {
  '몰입관': '몰입관 (탈출 불가)',
  '등원 체크': '출근 도장 쾅',
  '다시 등원': '또 왔다 또',
  '외출': '잠깐 탈주',
  '복귀': '탈주 실패 (복귀)',
  '하원': '퇴근각',
  '신청': '제발 🙏',
  '오늘 공부시간': '오늘 엉덩이 붙인 시간',
  '계획 공부': '계획대로 한 척',
  '이번 주 순공': '주간 찐 공부',
  '다음 코칭': '심판의 날',
  '이번주 계획': '이번 주 숙제 폭탄',
  '시간표': '끌려갈 곳',
  '이번 주 시간표': '이번 주 끌려갈 곳',
  '지난 기록': '흑역사 보기',
  '했어요': '해치움',
  '학원 숙제': '학원 숙제 (빚)',
  '계획 말고 한 공부': '시키지도 않은 공부 (기특)',
  "스톱워치에서 '기타'로 잰 공부": '누가 시켰냐고요? 아무도요',
  '지금까지 얼마나 했나요?': '솔직히 얼마나 했어?',
  '무엇을 공부할지 고르고 시작하세요': '오늘은 뭘 조져볼까',
  '시작': '조지러 가기 🔥',
  '일시정지': '잠깐 숨 좀',
  '계속': '다시 달려',
  '종료': '오늘은 여기까지',
  '오늘 순공': '오늘 뇌 혹사 시간',
  '이번 세션': '이번 판',
  '계속 공부 중인가요?': '자는 거 아니지?',
  '계획 말고': '자유 영혼',
  '내 코인': '내 지갑 💸',
  '코인': '💰',
  '지금 코인': '통장 잔고',
  '지금까지 받은 코인': '평생 번 돈',
  '몰입 시간': '엉덩이 시간',
  '월별 우수자': '명예의 전당 🏆',
  '룰렛 당첨': '운빨 기록',
  '코인 기록': '입출금 내역',
  '내 순위': '내 등수',
  '이번 달 내 몰입 기록은 아직 없어요': '이번 달 기록 0… 앱 지운 거 아니죠?',
  '내 신청': '내가 빈 소원',
  '신청하기': '제발 부탁드려요 🙏',
  '하루 못 와요': '오늘은 도저히 무리…',
  '학원 말고 잠깐 나가요': '잠깐 세상 구경 좀',
  '이번 주 상담 시간을 바꾸고 싶어요': '심판의 날 좀 미뤄주세요',
  '코칭 변경': '심판 연기 신청',
  '어느 학원에 가나요?': '어느 학원으로 탈주?',
  '나가는 시각': '탈주 시각',
  '돌아오는 시각': '귀환 예정',
  '원하는 상담 시간': '심판받고 싶은 시간',
  '이 기기에서 로그아웃할까요?': '진짜 가게? 🥲',
  '로그아웃': '도망가기',
  '불러오는 중': '뇌 로딩 중…',
  '계획 세우기': '야망 세우기',
  '계획 저장': '야망 박제',
};
const FUN_RE = [
  [/^(\d+)월 학습왕$/, '$1월 엉덩이 장인'],
  [/^(.+) 공부 중$/, '$1 조지는 중 🔥'],
  [/^(등원|외출|복귀|하원|다시 등원) 처리되었습니다$/, '$1 완료. 기록은 영원하다 📝'],
  [/^(.+) 체크$/, '$1 도장 찍기'],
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
function loadFont() {
  if (document.getElementById('fun-font')) return;
  const l = document.createElement('link');
  l.id = 'fun-font'; l.rel = 'stylesheet'; l.href = 'https://cdn.jsdelivr.net/npm/@fontsource/jua@5/index.css';
  document.head.append(l);
  // 글꼴이 실제로 들어왔을 때만 동글 글꼴 굵기로 (못 받으면 원래 글꼴 그대로)
  document.fonts?.load('20px Jua', '공부').then((f) => { if (f.length) document.body.classList.add('jua-ok'); }).catch(() => {});
}

export function applyTheme(name) {
  cur = THEMES.includes(name) ? name : '기본';
  const fun = cur === '병맛';
  document.body.dataset.theme = fun ? 'fun' : '';
  if (fun) {
    loadFont();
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
