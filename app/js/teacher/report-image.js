// 보고서를 이미지(PNG)로 저장 → 카카오톡 채널로 보냄
//  html2canvas 로 화면 밖에 그린 보고서를 찍음 (폰: 공유 창 · 컴퓨터: 내려받기 · 둘 다 안 되면 이미지를 길게 눌러 저장)
import { esc, sheet, toast, X } from '../ui.js';
import { reportCard, A4_W } from '../views/report-card.js';

let h2c = null;
const load = async () => (h2c ||= (await import('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/+esm')).default);

export async function reportImage(r, student) {
  const html2canvas = await load();
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', width: `${A4_W}px`, background: '#fff' });
  box.innerHTML = reportCard(r, student);
  document.body.appendChild(box);
  try {
    await document.fonts?.ready;
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const canvas = await html2canvas(box.firstElementChild || box, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
    return await new Promise((res) => canvas.toBlob(res, 'image/png'));
  } finally { box.remove(); }
}

export async function saveReportImage(r, student) {
  const blob = await reportImage(r, student);
  const day = String(r.period_end || r.created_at || '').slice(5, 10).replace('-', '');
  const name = `${student.name}_상담보고서_${day}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  // 폰: 공유 창(카톡으로 바로) · 컴퓨터: 내려받기
  const mobile = matchMedia('(pointer: coarse)').matches;
  let done = false;
  if (mobile && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); done = true; } catch { /* 취소 · 막힘 */ }
  }
  if (!done) {
    try { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); } catch { /* 막힘 */ }
  }
  // 저장이 막힌 경우를 위해 이미지도 같이 보여줌
  const m = sheet(`<div class="modal modal-m ri" role="dialog" aria-label="보고서 이미지">
    <div class="drawer-head"><h3>보고서 이미지</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body"><p class="sub-s">${mobile ? '저장이 안 됐으면 이미지를 길게 눌러 저장하세요.' : '저장이 안 됐으면 이미지에서 오른쪽 클릭 → 이미지 저장.'} 저장한 이미지를 카카오톡 채널로 보내세요.</p>
      <img src="${url}" alt="${esc(name)}" class="ri-img"></div></div>`, 'center');
  const close = m.close; m.close = () => { close(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  toast('보고서 이미지를 만들었어요');
}
