// 보고서 보내기 (카카오톡 채널): ① 보고서 이미지 저장 → ② 채널로 보내고 [보냈어요]
//  상담 화면 3단계와 학부모 안내 탭(보고서 칸)에서 같이 씀
import { saveReportImage } from './report-image.js';
import { $, celebrate } from '../ui.js';
import { saveReport } from '../data/coaching.js';

const kst = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString();
const stamp = (iso) => kst(iso).slice(5, 16).replace('-', '/').replace('T', ' ');

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t); t.select();
    try { const ok = document.execCommand('copy'); t.remove(); return ok; } catch { t.remove(); return false; }
  }
}

export const sendState = (r) => (!r ? 'none' : r.sent_at ? 'sent' : r.published_at ? 'pub' : 'draft');

// el 에 전송 칸을 그림. getReport(): 최신 보고서(작성 중 내용 포함), onChange(r): 저장된 뒤
export function mountSend(el, { report, student, getReport, beforePublish, onChange, compact = false }) {
  const r = report;
  function draw() {
    const s = sendState(r);
    const saved = !!r.published_at;
    el.innerHTML = `
      <div class="sd${compact ? ' compact' : ''}">
        <ol class="sd-flow"><li class="${saved ? 'done' : 'cur'}"><i>${saved ? '✓' : 1}</i><span>보고서 이미지 저장${saved ? `<small>${stamp(r.published_at)}</small>` : ''}</span></li>
          <li class="${s === 'sent' ? 'done' : saved ? 'cur' : ''}"><i>${s === 'sent' ? '✓' : 2}</i><span>카톡 채널로 보내기${r.sent_at ? `<small>${stamp(r.sent_at)}</small>` : ''}</span></li></ol>
        <p class="err" id="sd-err" role="alert"></p>
        <div class="sd-acts">
          <button type="button" class="btn ${s === 'sent' ? 'btn-gray' : 'btn-primary'} btn-sm" id="sd-img">${saved ? '이미지 다시 저장' : '보고서 이미지 저장'}</button>
          ${saved && s !== 'sent' ? '<button type="button" class="btn btn-gray btn-sm" id="sd-sent">보냈어요</button>' : ''}
        </div>
        ${s !== 'sent' ? '<p class="sd-hint">이미지를 저장해서 카카오톡 채널로 보낸 뒤 [보냈어요]를 누르세요.</p>' : ''}
      </div>`;
    $('#sd-img', el).addEventListener('click', async (e) => {
      const btn = e.currentTarget, err = $('#sd-err', el); err.textContent = '';
      const cur = getReport ? getReport() : r;
      if (!cur.summary && !(cur.subject_feedback || []).length && !cur.is_absent) return (err.textContent = '2단계에서 피드백이나 총평을 먼저 작성하세요.');
      btn.disabled = true;
      try {
        if (!r.published_at) {
          const patch = { ...(beforePublish ? beforePublish() : {}), published_at: new Date().toISOString() };
          Object.assign(r, await saveReport(r.coaching_id, patch));
        }
        await saveReportImage({ ...r, ...cur, published_at: r.published_at }, student);
        draw(); onChange?.(r);
      } catch (x) { err.textContent = '이미지 만들기 실패: ' + x.message; btn.disabled = false; }
    });
    $('#sd-sent', el)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try { Object.assign(r, await saveReport(r.coaching_id, { sent_at: new Date().toISOString() })); celebrate('', '', 950); draw(); onChange?.(r); }
      catch (x) { $('#sd-err', el).textContent = '저장 실패: ' + x.message; btn.disabled = false; }
    });
  }
  draw();
  return { redraw: draw };
}
