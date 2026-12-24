// 외출 사유 고르기 (학생 앱 · 선생님 전체 현황 공통, 키오스크와 같은 규칙)
//  사유 여러 개 → 복귀 시각 계산 · 운영 종료를 넘으면 하원
//  edit: 이미 나간 외출 기록 → 사유를 다시 고르면 나간 시각 기준으로 복귀 시각을 다시 계산
//  teacher: '기타'를 신청 없이 고르고 복귀 시각을 직접 정할 수 있음
import { $, esc, sheet, X } from '../ui.js';
import { today, isoDow, toMin, toTime, hm } from '../date.js';
import { outPlan, nowMin, closeMin, acadName, todayAcademies, todayOutRequests } from '../data/outing.js';

export async function openOutSheet(student, { teacher = false, edit = null, onPick }) {
  const m = sheet(`<div class="modal modal-s" role="dialog" aria-label="${edit ? '외출 수정' : '외출'}">
    <div class="drawer-head"><h3>${teacher ? `${esc(student.name)} <span class="h-sub">${edit ? '외출 수정' : '외출'}</span>` : '외출'}</h3><button type="button" class="icon-btn" data-close aria-label="닫기">${X}</button></div>
    <div class="drawer-body" id="om"><p class="desc-s">불러오는 중</p></div></div>`, 'center');
  const base0 = edit ? toMin(new Date(edit.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' })) : null;
  const at0 = () => base0 ?? nowMin();
  const [acads, reqs] = await Promise.all([todayAcademies(student, at0()), todayOutRequests(student.id, at0())]);
  const pick = new Set(), body = $('#om', m); if (!body) return;
  let why = '';   // 선생님이 적은 기타 사유
  let own = toTime(Math.min(Math.ceil((nowMin() + 60) / 10) * 10, 23 * 60 + 50));
  if (edit) {   // 나갈 때 고른 것부터 체크해 둠
    const rest = [];
    for (const p of String(edit.reason || '').split(',').map((x) => x.trim()).filter(Boolean)) {
      const a = acads.findIndex((r, i) => !pick.has('a' + i) && `학원 ${acadName(r)}` === p), q = reqs.findIndex((r) => (r.reason || '기타') === p);
      if (a >= 0) pick.add('a' + a); else if (p === '식사') pick.add('m'); else if (q >= 0) pick.add('r' + q); else if (!/^학원( |$)/.test(p)) rest.push(p);
    }
    if (rest.length) { pick.add('x'); why = rest.join(', ') === '기타' ? '' : rest.join(', '); if (edit.expect_back) own = hm(edit.expect_back); }
  }
  const draw = () => {
    let plan = outPlan(at0(), isoDow(today()) <= 5, acads.filter((_, i) => pick.has('a' + i)), pick.has('m'), reqs.filter((_, i) => pick.has('r' + i)));
    if (pick.has('x')) {
      const t = toMin(own || '00:00'), base = plan || { back: 0, why: [], reason: '' };
      plan = { back: Math.max(base.back, t), why: t >= base.back ? ['직접 정한 시각'] : base.why, reason: [base.reason, why.trim() || '기타'].filter(Boolean).join(', ') };
    }
    const late = !!plan && plan.back >= closeMin();
    const row = (key, name, sub) => `<button type="button" data-k="${key}" class="${pick.has(key) ? 'on' : ''}"><i class="kl-ck" aria-hidden="true"></i><b>${esc(name)}</b><span>${esc(sub)}</span></button>`;
    body.innerHTML = `<div class="kl-list kl-multi">
        ${acads.map((r, i) => row('a' + i, acadName(r), `${hm(r.start_time)} ~ ${hm(r.end_time)}`)).join('')}
        ${row('m', '식사', '')}
        ${reqs.map((r, i) => row('r' + i, r.reason || '기타', `${r.start_time ? hm(r.start_time) : ''} ~ ${hm(r.end_time)}${r.status === '대기' ? ' 승인 대기' : ''}`)).join('')}
        ${teacher ? row('x', '기타', '') : ''}
      </div>
      ${teacher && pick.has('x') ? `<div class="row2 om-own"><div class="field"><label for="om-w">사유</label><div class="input"><input id="om-w" value="${esc(why)}" placeholder="예: 병원" maxlength="20"></div></div>
        <div class="field"><label for="om-t">복귀 시각</label><div class="input"><input type="time" id="om-t" value="${own}" step="600" data-t10></div></div></div>` : ''}
      ${teacher || reqs.length ? '' : '<p class="kl-note">그 밖의 외출은 신청 메뉴에서 먼저 신청해 주세요.</p>'}
      ${!plan ? '<p class="kl-note">사유를 모두 골라 주세요.</p>'
    : late ? `<div class="kl-cf"><strong>하원</strong><em>운영 종료 ${toTime(closeMin())} 전에 돌아올 수 없어 하원으로 처리됩니다.</em></div>`
      : `<div class="kl-cf"><strong>${toTime(plan.back)}</strong><small>${teacher ? '복귀 예정' : '까지 돌아와 주세요'}</small><em>${esc(plan.why.join(', '))}</em></div>`}
      <button type="button" class="btn btn-primary btn-block" id="om-go"${plan ? '' : ' disabled'}>${late ? (edit ? '하원으로 수정' : '하원하기') : edit ? '수정' : '외출하기'}</button>`;
    $('.kl-list', body).addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-k]'); if (!b) return;
      pick.has(b.dataset.k) ? pick.delete(b.dataset.k) : pick.add(b.dataset.k); draw();
    });
    $('#om-w', body)?.addEventListener('input', (ev) => { why = ev.target.value; plan.reason = [plan.reason.split(', ').slice(0, -1).join(', '), why.trim() || '기타'].filter(Boolean).join(', '); });
    $('#om-t', body)?.addEventListener('change', (ev) => { own = ev.target.value || own; draw(); });
    $('#om-go', body).addEventListener('click', () => {
      if (!plan) return; m.close();
      onPick(late ? { kind: '하원', reason: plan.reason } : { kind: '외출', reason: plan.reason, back: toTime(plan.back) });
    });
  };
  draw();
}
