// (앱 · 서버 공용 · src/engine.js 복사본)
// ── 공용 엔진: 표(배열)에 대한 조회·쓰기 (앱 · Apps Script 서버 같은 코드) ──
// 필터는 [연산, 칸, 값] 배열 → 직렬화되어 서버로 그대로 전달
var ENGINE = (function () {
  var PK = {
    family_private: ['family_id'], student_private: ['student_id'], app_settings: ['key'], teachers: ['email'],
    plan_progress: ['item_id', 'on_date'], consult_presence: ['student_id', 'scheduled_on', 'editor'],
    weekly_plans: ['student_id', 'week_start'], neis_schools: ['school'], push_config: ['key'], devices: ['id'],
    push_subscriptions: ['endpoint'], prefs: ['student_id'],
  };
  // 지울 때 같이 지울 것 (DB 의 on delete cascade)
  var CASCADE = {
    families: [['students', 'family_id'], ['family_private', 'family_id']],
    students: [['student_private', 'student_id'], ['schedules', 'student_id'], ['schedule_overrides', 'student_id'], ['plans', 'student_id'],
      ['plan_items', 'student_id'], ['plan_progress', 'student_id'], ['coachings', 'student_id'], ['reports', 'student_id'], ['study_sessions', 'student_id'],
      ['attendance', 'student_id'], ['exams', 'student_id'], ['extra_study', 'student_id'], ['student_subjects', 'student_id'], ['schedule_requests', 'student_id'],
      ['messages', 'student_id'], ['student_notices', 'student_id'], ['consult_presence', 'student_id'], ['student_notes', 'student_id'], ['lectures', 'student_id']],
    plans: [['plan_items', 'plan_id']],
    plan_items: [['plan_progress', 'item_id']],
    exams: [['exam_scores', 'exam_id']],
    schedules: [['schedule_overrides', 'schedule_id']],
  };
  function pk(t) { return PK[t] || ['id']; }
  function nz(v) { return v === undefined ? null : v; }
  function cmp(a, b) { a = nz(a); b = nz(b); if (a === b) return 0; if (a === null) return 1; if (b === null) return -1; return a > b ? 1 : -1; }
  function lit(v) { if (v === 'null') return null; if (v === 'true') return true; if (v === 'false') return false; return v; }
  function same(a, b) { a = nz(a); b = nz(b); if (a === b) return true; if (a === null || b === null) return false; return String(a) === String(b); }
  // "valid_to.is.null,valid_to.gte.2026-01-01" (최상위 쉼표만)
  function parseOr(s) {
    var parts = [], depth = 0, cur = '';
    for (var i = 0; i < s.length; i++) { var c = s[i]; if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && !depth) { parts.push(cur); cur = ''; } else cur += c; }
    if (cur) parts.push(cur);
    return parts.map(function (p) {
      var m = /^and\((.*)\)$/.exec(p);
      if (m) return ['and', parseOr(m[1])];
      var a = p.split('.'), col = a[0], op = a[1], val = a.slice(2).join('.');
      if (op === 'in') return ['in', col, val.replace(/^\(|\)$/g, '').split(',').map(lit)];
      return [op, col, lit(val)];
    });
  }
  function test(r, f) {
    var op = f[0], v = r[f[1]];
    switch (op) {
      case 'eq': return same(v, f[2]);
      case 'neq': return !same(v, f[2]);
      case 'gt': return v != null && cmp(v, f[2]) > 0;
      case 'gte': return v != null && cmp(v, f[2]) >= 0;
      case 'lt': return v != null && cmp(v, f[2]) < 0;
      case 'lte': return v != null && cmp(v, f[2]) <= 0;
      case 'in': return (f[2] || []).some(function (x) { return same(v, x); });
      case 'is': return nz(v) === f[2];
      case 'not': return !test(r, [f[2], f[1], f[3]]);
      case 'like': case 'ilike': {
        var re = new RegExp('^' + String(f[2]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', op === 'ilike' ? 'i' : '');
        return v != null && re.test(String(v));
      }
      case 'contains': return Array.isArray(v) && (f[2] || []).every(function (x) { return v.indexOf(x) >= 0; });
      case 'or': return parseOr(f[1]).some(function (g) { return g[0] === 'and' ? g[1].every(function (h) { return test(r, h); }) : test(r, g); });
      case 'and': return f[1].every(function (h) { return test(r, h); });
    }
    return true;
  }
  function matches(r, filters) { for (var i = 0; i < filters.length; i++) if (!test(r, filters[i])) return false; return true; }
  function select(rows, q) {
    var out = rows.filter(function (r) { return matches(r, q.filters || []); });
    var ord = q.order || [];
    if (ord.length) out.sort(function (a, b) {
      for (var i = 0; i < ord.length; i++) { var c = cmp(a[ord[i][0]], b[ord[i][0]]); if (c) return ord[i][1] ? c : -c; }
      return 0;
    });
    if (q.offset) out = out.slice(q.offset);
    if (q.limit != null) out = out.slice(0, q.limit);
    return out;
  }
  return { PK: PK, CASCADE: CASCADE, pk: pk, matches: matches, select: select, same: same };
})();
if (typeof module !== 'undefined') module.exports = ENGINE;
export default ENGINE;
