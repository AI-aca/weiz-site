/**
 * 가짜 DB 의 묶음 IE 함수(supabase/inquiry-admin-edit.sql — 예약 내용 고치기 · 관리자 직접 예약 넣기) 흉내. db-rules.mjs rpcCall 이 먼저 부른다.
 * tables.inquiry_edit_bundle 이 있어야 함수가 있다(없으면 PGRST202 — 묶음 미적용 DB, 화면은 "준비 중").
 * 판정은 SQL 과 같은 순서: 권한(can_manage — 여러 센터 흉내 admin.center_ids) → 칸 → 일요일 → 일정(공개 · 센터 · 마감 · 기간 · 정원, p_full_ok 면 넘김 —
 * 시작한 일정 · 다른 센터 일정은 넘기지 못함) → 반영. 반영한 줄은 tables.inquiries 에 남는다(목록을 다시 읽으면 보인다).
 * 정확한 DB 규칙은 supabase/tests/inquiry-admin-edit-test.sql(PGlite)이 본다. 여기서는 화면 흐름에 필요한 만큼만.
 */
import { canManage } from './db-rules.mjs';

const EDIT_KEYS = ['student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'subject', 'method', 'event_id'];
const CREATE_KEYS = ['center_id', 'kind', 'event_id', 'subject', 'method', 'preferred_date', 'preferred_time', 'student_name', 'school', 'grade', 'parent_phone', 'message', 'privacy_verbal'];
const SUNDAY = '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.';
const fail = (code, message) => ({ error: { code, message } });
const isSunday = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
const seats = (tables, eventId, skipId = null) =>
  (tables.inquiries ?? []).filter((r) => r.event_id === eventId && r.id !== skipId && !['canceled', 'no_show'].includes(r.status ?? 'new')).length;

/** 일정 판정(inquiries_event_guard · inquiries_event_move 와 같은 글) */
function eventCheck(tables, eventId, centerId, fullOk, now, skipId, moving) {
  const e = (tables.events ?? []).find((x) => x.id === eventId);
  if (!e || (e.status ?? 'published') !== 'published') return fail('42501', moving ? '옮길 수 없는 설명회입니다(공개되지 않았거나 없음).' : '신청할 수 없는 설명회입니다.');
  if (e.center_id && e.center_id !== centerId) return fail('42501', moving ? '이 예약 센터의 설명회가 아닙니다.' : '고른 센터의 설명회가 아닙니다.');
  if (fullOk) {
    if (now >= e.event_at) return fail('42501', '이미 시작했거나 지난 설명회입니다.');
  } else {
    if (e.is_closed) return fail('42501', e.closed_reason === 'full' ? '정원이 차서 신청이 마감된 설명회입니다.' : '신청이 마감된 설명회입니다.');
    if (now >= (e.apply_until ?? e.event_at)) return fail('42501', '신청 기간이 끝난 설명회입니다.');
  }
  if (e.capacity != null) {
    const n = seats(tables, eventId, skipId);
    if (n >= e.capacity && !e.over_capacity_ok && !fullOk) return fail('42501', '정원이 차서 신청이 마감된 설명회입니다.');
    if (!e.is_closed && !e.over_capacity_ok && n + 1 >= e.capacity) Object.assign(e, { is_closed: true, closed_reason: 'full' });
  }
  return { event: e };
}

function checkValues(kind, v, isNew) {
  const has = (k) => isNew || k in v;
  const t = (k) => String(v[k] ?? '').trim();
  if (has('student_name') && (t('student_name').length < 2 || t('student_name').length > 20)) return fail('22023', '학생 이름은 2~20자로 적어 주세요.');
  if (has('grade') && !t('grade')) return fail('22023', '학년을 골라 주세요.');
  if (has('parent_phone') && !/^01[016789][0-9]{7,8}$/.test(String(v.parent_phone ?? ''))) return fail('22023', '학부모 휴대전화 번호를 확인해 주세요.');
  if (kind === 'event') {
    if (has('event_id') && !t('event_id')) return fail('22023', '참석할 설명회를 골라 주세요.');
    if (t('preferred_date') || t('preferred_time') || t('subject') || t('method')) return fail('22023', '설명회 참석 예약은 희망 일시 · 과목 · 상담 방식 · 관심 분야를 받지 않습니다.');
  } else {
    if (t('event_id')) return fail('22023', '설명회 참석 예약만 일정을 고를 수 있습니다.');
    if (has('preferred_date') && !/^\d{4}-\d{2}-\d{2}$/.test(t('preferred_date'))) return fail('22023', '희망 날짜를 골라 주세요.');
    if (has('preferred_date') && isSunday(t('preferred_date'))) return fail('22023', SUNDAY);
  }
  return null;
}

export function inquiryEditRpc({ fn, args, admin, tables, now }) {
  if (!['inquiry_admin_ready', 'inquiry_admin_update', 'inquiry_admin_create'].includes(fn)) return null;
  const bundle = tables.inquiry_edit_bundle;
  if (!bundle) return fail('PGRST202', `Could not find the function public.${fn} in the schema cache`);
  if (bundle.fail) return fail(bundle.fail.code, bundle.fail.message);
  // 시험이 고정한 "지금"(일정 시작 · 신청 기간 판정) — 없으면 mock 시각
  const at = bundle.now ?? now;
  if (fn === 'inquiry_admin_ready') return { data: !!admin };
  if (!admin) return fail('42501', 'permission denied for function ' + fn);
  const v = args.p_values ?? {};
  const fullOk = args.p_full_ok === true;

  if (fn === 'inquiry_admin_update') {
    const bad = Object.keys(v).find((k) => !EDIT_KEYS.includes(k));
    if (bad) return fail('22023', `고칠 수 없는 칸입니다: ${bad}`);
    const row = (tables.inquiries ?? []).find((r) => r.id === args.p_id);
    if (!row || !canManage(admin, row.center_id)) return fail('42501', '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).');
    const bad2 = checkValues(row.kind, v, false);
    if (bad2) return bad2;
    let moved = false;
    let fromClosed = false;
    if ('event_id' in v && v.event_id !== row.event_id) {
      moved = true;
      fromClosed = !!(tables.events ?? []).find((e) => e.id === row.event_id)?.is_closed;
      const r = eventCheck(tables, v.event_id, row.center_id, fullOk, at, row.id, true);
      if (r.error) return r;
      row.events = { title: r.event.title, event_at: r.event.event_at };
    }
    for (const k of Object.keys(v)) row[k] = typeof v[k] === 'string' ? v[k].trim() : v[k];
    tables.audit_logs ??= [];
    tables.audit_logs.push({ id: `log-ie-${tables.audit_logs.length + 1}`, created_at: now, actor_id: admin.id, action: 'inquiry.update', target_type: 'inquiries', target_id: row.id, center_id: row.center_id, meta: { fields: Object.keys(v) } });
    return { data: { moved, from_closed: moved && fromClosed } };
  }

  // inquiry_admin_create
  const bad = Object.keys(v).find((k) => !CREATE_KEYS.includes(k));
  if (bad) return fail('22023', `넣을 수 없는 칸입니다: ${bad}`);
  if (!['test', 'consult', 'event'].includes(v.kind)) return fail('22023', '예약 종류를 골라 주세요.');
  if (!v.center_id || !canManage(admin, v.center_id)) return fail('42501', '맡은 센터에만 예약을 넣을 수 있습니다.');
  if (v.privacy_verbal !== true) return fail('22023', '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.');
  const rest = { ...v };
  for (const k of ['privacy_verbal', 'center_id', 'kind']) delete rest[k];
  const bad2 = checkValues(v.kind, rest, true);
  if (bad2) return bad2;
  let events = null;
  if (v.kind === 'event') {
    const r = eventCheck(tables, v.event_id, v.center_id, fullOk, at, null, false);
    if (r.error) return r;
    events = { title: r.event.title, event_at: r.event.event_at };
  }
  tables.inquiries ??= [];
  const id = `inq-new-${tables.inquiries.length + 1}`;
  tables.inquiries.unshift({
    id, center_id: v.center_id, kind: v.kind, event_id: v.kind === 'event' ? v.event_id : null,
    subject: v.kind === 'test' ? v.subject : null, method: v.kind === 'consult' ? v.method : null,
    preferred_date: v.kind === 'event' ? null : v.preferred_date, preferred_time: v.kind === 'event' ? null : v.preferred_time,
    student_name: String(v.student_name).trim(), school: String(v.school ?? '').trim(), grade: v.grade, parent_phone: v.parent_phone,
    message: v.kind === 'event' ? null : (v.message ?? null), privacy_agreed: true, status: 'new', admin_memo: null, created_at: now, events,
    entered_by: admin.id, entered_by_name: admin.name, privacy_method: 'verbal',
  });
  tables.audit_logs ??= [];
  tables.audit_logs.push({ id: `log-ie-${tables.audit_logs.length + 1}`, created_at: now, actor_id: admin.id, action: 'inquiry.create', target_type: 'inquiries', target_id: id, center_id: v.center_id, meta: { kind: v.kind } });
  return { data: id };
}
