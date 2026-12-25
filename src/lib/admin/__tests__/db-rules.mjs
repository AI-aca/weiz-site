/**
 * 가짜 응답(mock.mjs)이 흉내 내는 DB 규칙 — 실제 DB 의 트리거 · 행 수준 보안(RLS) · 검사 제약을 그대로 옮겼다.
 * 화면이 실제 DB 가 거절할 값을 보내면 가짜 응답도 같은 코드 · 같은 한국어 문구로 거절해 시험이 실패하게 한다.
 *
 * 근거(이 파일을 고치면 아래 SQL 과 같은지 다시 본다):
 *   - supabase/review-flow.sql  same_content · posts_guard(묶음 A) · events_guard(묶음 E) · results_guard(묶음 F)
 *   - supabase/posts.sql        posts_touch(updated_at · published_at), posts_consent_check, posts_write(can_manage)
 *   - supabase/schema.sql       can_manage(통합 관리자 전부, 센터 관리자는 자기 센터), events_write · results_write
 *   - review-flow.sql           posts/events_return_reason_len(1~300자)
 *   - review-flow.sql 묶음 B    posts_template_lock(틀은 만든 뒤 바꿀 수 없음) · posts_template_type_check(틀 ↔ 영역, admission-info.sql 묶음 IA 반영) · posts_template_data_check(객체 · jsonb 글자 200,000바이트 이하)
 *                               · posts_newsletter_check(소식지 ⇔ newsletter_month). 유일 색인 posts_newsletter_month_uq 는 다른 줄을 봐야 해서
 *                               mock.mjs 가 newsletterClash 로 본다.
 *   - supabase/event-notice.sql(5단계) 5A events 제약 · events_touch · same_content 마감 칸 제외, 5B events_guard 마감(is_closed),
 *                               5C posts_event_required · posts_event_lock · event_pair_check(짝 — mock.mjs 가 쓰기 뒤 pairCheck 로 본다),
 *                               5D event_notice_create · event_notice_set_status · event_notice_delete(rpcCall — 한 거래처럼 모두 되거나 하나도 안 됨),
 *                               5E inquiries_event_guard · inquiries_event_kind_check(inquiryInsertCheck), capacity int 형변환(22P02)
 *   - supabase/event-notice-update.sql(5G) event_notice_update(rpcCall — 보낸 키만 · 빈 글자 → null · 두 줄 updated_at 충돌 P0001 ·
 *                               안 보이는 글 P0002 · 고칠 수 없는 줄 42501 · 트리거 · 제약 · 짝 검사, 실패면 두 줄 모두 그대로)
 *   - supabase/posts.sql        title 1~200자(posts_title_check)
 *   - supabase/result-entries.sql(9단계) result_entries 쓰기(result_entries_check · result_entries_guard · 생성 칸 · RLS · 제약)와
 *                               실명 함수 result_entries_private — 규칙은 verify/fake-results.mjs 한 곳(방문자 가짜 서버와 같이 씀).
 *                               dbWrite('result_entries', …) · rpcCall('result_entries_private') 가 그쪽으로 넘긴다.
 *   - supabase/post-views.sql(묶음 PV, Item 156) post_views 읽기(postViewsRead — 방문자 권한 없음 42501 · RLS can_manage · 고른 칸 · posts!inner 잇기 ·
 *                               거르기 · 순서 · 줄 수)와 함수 increment_post_view(rpcCall — anon 만, 공개 글만 1 올림, void)
 * 흉내 내지 않는 것: auth.uid() 로 적는 *_by · author_id 칸(가짜 사용자 id 를 그대로 적음), 그 밖의 표(posts · events · results · result_entries 만).
 *   단 requestedBy: true 면 posts_guard 처럼 → pending 으로 바뀔 때 requested_by := 로그인한 관리자 id(review-flow.sql 고치기 · 상태 기록).
 */
import { entryWrite, resultRpc } from '../../../../verify/fake-results.mjs';
import { eventChanges, normPostValue, postChanges } from '../edit-request.ts';
// 묶음 IE(예약 내용 고치기 · 직접 넣기) 함수 흉내 — tables.inquiry_edit_bundle 이 있을 때만
import { inquiryEditRpc } from './inquiry-edit-rules.mjs';

/** 이 규칙을 적용하는 표 */
export const GUARDED = new Set(['posts', 'events', 'results', 'result_entries']);

/** same_content 에서 빼는 칸(review-flow.sql) */
const NOT_CONTENT = ['status', 'is_visible', 'updated_at', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by', 'return_reason', 'is_closed', 'closed_at', 'closed_by'];

const norm = (v) => JSON.stringify(v === undefined ? null : v);

/**
 * octet_length(jsonb::text) — jsonb 글자는 쉼표 · 쌍점 뒤에 빈칸 하나를 넣는다({"a": [1, 2]}). 칸 순서는 크기와 무관.
 * @param {unknown} v
 */
export function jsonbBytes(v) {
  const text = (x) =>
    Array.isArray(x)
      ? `[${x.map(text).join(', ')}]`
      : x && typeof x === 'object'
        ? `{${Object.entries(x)
            .filter(([, y]) => y !== undefined)
            .map(([k, y]) => `${JSON.stringify(k)}: ${text(y)}`)
            .join(', ')}}`
        : JSON.stringify(x ?? null);
  return Buffer.byteLength(text(v), 'utf8');
}

/** public.same_content(to_jsonb(old), to_jsonb(new)) */
export function sameContent(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !NOT_CONTENT.includes(k)));
  for (const k of keys) if (norm(a[k]) !== norm(b[k])) return false;
  return true;
}

/** public.can_manage(center_id) */
export function canManage(admin, centerId) {
  return canManageAll(admin, centerId);
}

function canManageAll(admin, centerId) {
  if (!admin) return false;
  // admin.center_ids: 묶음 MC(supabase/multi-center.sql)의 대표 + 더 맡은 센터 흉내(시험이 줄 때만 — 없으면 대표 센터 하나)
  if (admin.role === 'manager' && centerId && Array.isArray(admin.center_ids) && admin.center_ids.includes(centerId)) return true;
  return admin.role === 'owner' || (admin.role === 'manager' && admin.center_id === (centerId ?? null));
}

class DbError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const deny = (message) => {
  throw new DbError('42501', message);
};
const check = (message) => {
  throw new DbError('23514', message);
};

const NOUN = { posts: '글', events: '일정' };

/** posts_guard · events_guard 의 지우기 · 새 줄 · 고치기(글과 일정은 문구만 다르다) */
function reviewGuard(table, op, isOwner, old, row, now, uid = null, requestedBy = false) {
  const noun = NOUN[table];
  const publishDenied = table === 'posts' ? '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' : '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.';
  if (op === 'DELETE') {
    if (!isOwner && ((old.status ?? 'draft') !== 'draft' || old.published_at)) deny(`확인 대기 중이거나 공개된 적이 있는 ${noun}은 총괄 관리자만 지울 수 있습니다.`);
    return null;
  }
  const status = (r) => r.status ?? 'draft';
  if (op === 'INSERT') {
    if (table === 'events' && status(row) === 'draft' && row.is_visible === true) row.status = 'published';
    if (table === 'events') Object.assign(row, row.is_closed === true ? { closed_at: now, closed_by: uid } : { is_closed: false, closed_at: null, closed_by: null });
    Object.assign(row, { requested_at: null, requested_by: null, reviewed_at: null, reviewed_by: null, return_reason: null });
    if (table === 'events' || !isOwner) row.published_at = null;
    if (!isOwner && status(row) === 'published') deny(publishDenied);
    if (status(row) === 'pending') row.requested_at = now;
    else if (status(row) === 'published') {
      row.reviewed_at = now;
      if (table === 'events') row.published_at = now;
    }
    return row;
  }
  // UPDATE
  if (table === 'events' && status(row) === status(old) && norm(row.is_visible) !== norm(old.is_visible)) {
    row.status = row.is_visible === true ? 'published' : 'draft';
  }
  const reason = typeof row.return_reason === 'string' && row.return_reason.trim() ? row.return_reason.trim() : null;
  for (const k of ['requested_at', 'requested_by', 'reviewed_at', 'reviewed_by', 'return_reason']) row[k] = old[k] ?? null;
  if (table === 'posts') row.author_id = old.author_id ?? null;
  if (table === 'events' || !isOwner) row.published_at = old.published_at ?? null;
  if (table === 'events') {
    // 5B ①: 마감 기록은 트리거만 적는다(화면이 보낸 closed_at · closed_by 는 버림)
    row.closed_at = old.closed_at ?? null;
    row.closed_by = old.closed_by ?? null;
    if (norm(row.is_closed ?? false) !== norm(old.is_closed ?? false)) Object.assign(row, row.is_closed === true ? { closed_at: now, closed_by: uid } : { closed_at: null, closed_by: null });
  }

  if (!isOwner && table === 'events' && (status(old) === 'published' || status(old) === 'pending')) {
    // 5B ②: 운영실 · 공개/확인 대기 일정 — 내용 그대로 + 상태 그대로(마감만) 또는 임시저장(내리기 · 요청 취소)
    if (!(status(row) === 'draft' || status(row) === status(old)) || !sameContent(old, row)) {
      deny(status(old) === 'published' ? '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.' : '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.');
    }
  } else if (!isOwner) {
    if (status(old) === 'published') {
      if (status(row) !== 'draft' || !sameContent(old, row)) deny(`공개된 ${noun}은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.`);
    } else if (status(old) === 'pending') {
      if (status(row) !== 'draft' || !sameContent(old, row)) deny(`확인 대기 중인 ${noun}은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.`);
    } else if (status(row) === 'published') deny(publishDenied);
  }
  if (status(row) !== status(old)) {
    if (status(row) === 'pending') Object.assign(row, { requested_at: now, return_reason: null }, requestedBy ? { requested_by: uid } : {});
    else if (status(row) === 'published') {
      Object.assign(row, { reviewed_at: now, return_reason: null });
      if (table === 'events') row.published_at = old.published_at ?? now;
    } else if (status(row) === 'draft' && status(old) === 'pending' && isOwner) {
      if (!reason) check('돌려보낼 때는 사유를 한 줄 적어 주세요.');
      Object.assign(row, { return_reason: reason, reviewed_at: now });
    }
  }
  return row;
}

/** results_guard: 센터 관리자는 숨긴 줄만 넣고 고친다. 보이는 줄은 숨기기만, 지우기 불가. */
function resultsGuard(op, isOwner, old, row) {
  if (isOwner) return row;
  if (op === 'DELETE') {
    if (old.is_visible === true) deny('공개 중인 실적은 총괄 관리자만 지울 수 있습니다.');
    return null;
  }
  if (op === 'INSERT') {
    if (row.is_visible === true) deny('실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.');
    return row;
  }
  if (old.is_visible === true) {
    if (row.is_visible === true || !sameContent(old, row)) deny('공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.');
  } else if (row.is_visible === true) deny('실적 공개는 총괄 관리자만 할 수 있습니다.');
  return row;
}

/**
 * 쓰기 한 줄을 DB 처럼 판정한다.
 * - op: 'INSERT' | 'UPDATE' | 'DELETE', old: 지금 줄(INSERT 는 null), values: 화면이 보낸 값(DELETE 는 null)
 * - 돌려줌: { skip: true }(RLS 로 고칠 · 지울 줄이 안 보임 → 0줄), { error: { code, message } }(거절), { row }(트리거가 적은 뒤의 줄, DELETE 는 null)
 */
export function dbWrite({ table, op, admin, old, values, now, requestedBy = false }) {
  // 9단계 실적 줄: verify/fake-results.mjs(트리거 · 생성 칸 · 칸 권한 · RLS · 제약 · 외래키)
  if (table === 'result_entries') return entryWrite({ op, admin, old, values, now });
  const isOwner = admin?.role === 'owner';
  // RLS(using): 고치기 · 지우기는 다룰 수 있는 줄만 보인다
  if (old && !canManage(admin, old.center_id)) return { skip: true };
  const row = op === 'DELETE' ? null : { ...(old ?? {}), ...values };
  try {
    let saved;
    if (table === 'results') saved = resultsGuard(op, isOwner, old, row);
    else saved = reviewGuard(table, op, isOwner, old, row, now, admin?.id ?? null, requestedBy);
    if (saved) {
      if (table === 'posts') {
        // posts_event_lock(5C): 안내 글의 일정 연결은 바꿀 수 없다
        if (op === 'UPDATE' && Object.hasOwn(values, 'event_id') && norm(values.event_id) !== norm(old.event_id)) deny('안내 글의 일정 연결은 바꿀 수 없습니다.');
        // posts_event_required(5C): 설명회·간담회 틀 글은 일정 연결 필수
        if ((saved.template ?? null) === 'event_notice' && !saved.event_id) check('new row for relation "posts" violates check constraint "posts_event_required"');
        // posts_template_lock: before update of template — 보낸 값에 template 이 있고 옛 값과 다르면 거절(원장님 포함)
        if (op === 'UPDATE' && Object.hasOwn(values, 'template') && norm(values.template) !== norm(old.template)) deny('글 틀은 만든 뒤 바꿀 수 없습니다.');
        const tpl = saved.template ?? null;
        const NOTICE_T = ['newsletter', 'class_open', 'event_notice', 'general_notice'];
        const STORY_T = ['result_news', 'admission_story', 'class_look', 'study_note'];
        // supabase/admission-info.sql 묶음 IA(운영 DB 적용 2026-12-09): admission_info ↔ admission 짝을 더함
        if (tpl !== null && !((NOTICE_T.includes(tpl) && saved.type === 'notice') || (STORY_T.includes(tpl) && saved.type === 'story') || (tpl === 'admission_info' && saved.type === 'admission'))) {
          check('new row for relation "posts" violates check constraint "posts_template_type_check"');
        }
        // posts_newsletter_check: 소식지 ⇔ newsletter_month, 그 달 1일 · 센터 필수
        const nm = saved.newsletter_month ?? null;
        if ((tpl === 'newsletter') !== (nm !== null) || (nm !== null && (!/^\d{4}-\d{2}-01$/.test(String(nm)) || !saved.center_id))) {
          check('new row for relation "posts" violates check constraint "posts_newsletter_check"');
        }
        const td = saved.template_data ?? null;
        if (td !== null && (typeof td !== 'object' || Array.isArray(td) || jsonbBytes(td) > 200000)) check('new row for relation "posts" violates check constraint "posts_template_data_check"');
        // posts.sql: title text not null check (char_length(title) between 1 and 200) — 이름 없는 열 제약은 posts_title_check
        if (saved.title == null) throw new DbError('23502', 'null value in column "title" of relation "posts" violates not-null constraint');
        if ([...String(saved.title)].length < 1 || [...String(saved.title)].length > 200) check('new row for relation "posts" violates check constraint "posts_title_check"');
        saved.updated_at = now; // posts_touch
        if (saved.status === 'published' && !saved.published_at) saved.published_at = now;
        if (saved.status === 'published' && saved.category === '내신 우수자' && saved.consent_confirmed !== true) {
          check('new row for relation "posts" violates check constraint "posts_consent_check"');
        }
      }
      if (table === 'events') {
        saved.is_visible = saved.status === 'published';
        saved.kind ??= 'briefing';
        saved.is_closed ??= false;
        saved.updated_at = now; // events_touch(고칠 때) · 기본값 now()(넣을 때)
        eventChecks(saved);
      }
      if ((table === 'posts' || table === 'events') && saved.return_reason != null && (saved.return_reason.length < 1 || saved.return_reason.length > 300)) {
        check(`new row for relation "${table}" violates check constraint "${table}_return_reason_len"`);
      }
      // RLS(with check): 새 값도 다룰 수 있는 센터여야 한다
      if (!canManage(admin, saved.center_id)) deny(`new row violates row-level security policy for table "${table}"`);
    }
    return { row: saved };
  } catch (e) {
    if (e instanceof DbError) return { error: { code: e.code, message: e.message } };
    throw e;
  }
}

/**
 * 유일 색인 posts_newsletter_month_uq(center_id, newsletter_month) where template = 'newsletter' — 같은 센터 · 같은 달 소식지가 이미 있으면
 * 실제 DB 와 같은 코드(23505) · 문구를 돌려준다. rows: 표의 지금 줄들, saved: 저장될 줄, selfId: 고치는 줄의 id(새 줄은 null).
 */
export function newsletterClash(rows, saved, selfId) {
  if (!saved || saved.template !== 'newsletter') return null;
  const other = rows.find((r) => r.template === 'newsletter' && String(r.id) !== String(selfId) && r.center_id === saved.center_id && r.newsletter_month === saved.newsletter_month);
  return other ? { code: '23505', message: 'duplicate key value violates unique constraint "posts_newsletter_month_uq"' } : null;
}

/** events 제약(event-notice.sql 5A): 종류 · 제목 길이 · 장소 · 대상 · 정원 · 끝 시각 · 신청 마감 */
function eventChecks(e) {
  const bad = (name) => check(`new row for relation "events" violates check constraint "${name}"`);
  const len = (v) => [...String(v ?? '')].length;
  if (!['briefing', 'meeting', 'other'].includes(e.kind)) bad('events_kind_check');
  if (len(e.title) < 1 || len(e.title) > 200) bad('events_title_len');
  if (e.location != null && len(e.location) > 100) bad('events_location_len');
  if (e.target != null && len(e.target) > 60) bad('events_target_len');
  const VALID_GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'];
  if (e.target_grades != null) {
    if (!Array.isArray(e.target_grades) || e.target_grades.length > 12 || !e.target_grades.every((g) => typeof g === 'string' && VALID_GRADES.includes(g))) {
      bad('events_target_grades_check');
    }
  }
  // capacity 는 int 칸 — 정수 글자가 아니면 제약보다 먼저 형변환이 거절한다(event_notice_create · update 의 (->>'capacity')::int · PostgREST 의 int 칸 넣기).
  // 실제 SQL 처럼 글자로 본다: '12' · ' 12 ' · '+12' 는 통과, '12.0' · '1e3' · 'true' · 12.5 는 22P02, int 범위 밖은 22003.
  if (e.capacity != null) {
    const text = String(e.capacity);
    if (typeof e.capacity === 'boolean' || !/^\s*[+-]?\d+\s*$/.test(text)) throw new DbError('22P02', `invalid input syntax for type integer: "${text}"`);
    if (Math.abs(Number(text)) > 2147483647) throw new DbError('22003', `value "${text.trim()}" is out of range for type integer`);
  }
  if (e.capacity != null && !(Number(e.capacity) >= 1 && Number(e.capacity) <= 10000)) bad('events_capacity_chk');
  if (e.ends_at != null && !(Date.parse(e.ends_at) > Date.parse(e.event_at))) bad('events_ends_chk');
  if (e.apply_until != null && !(Date.parse(e.apply_until) <= Date.parse(e.event_at))) bad('events_apply_chk');
}

/**
 * event_pair_check(5C, 지연 검사 — 거래 끝): 연결된 안내 글과 일정은 상태 · 센터가 같다. 일정이 남아 있는데 안내 글만 지우면 거절.
 * posts · events: 거래가 끝난 뒤의 표, removedPosts: 이번 거래에서 지운 글. 맞으면 null, 아니면 { code, message }.
 */
export function pairCheck(posts, events, removedPosts = []) {
  for (const p of removedPosts) {
    if (p.event_id && events.some((e) => String(e.id) === String(p.event_id))) {
      return { code: '23503', message: '설명회·간담회 안내 글만 따로 지울 수 없습니다. 일정과 함께 지우세요.' };
    }
  }
  for (const p of posts) {
    if (!p.event_id) continue;
    const e = events.find((x) => String(x.id) === String(p.event_id));
    if (!e) continue;
    if ((e.center_id ?? null) !== (p.center_id ?? null)) return { code: '23514', message: '안내 글과 일정의 센터가 다릅니다.' };
    if ((e.status ?? 'draft') !== (p.status ?? 'draft')) return { code: '23514', message: '안내 글과 일정은 함께 확인 요청 · 공개 · 내리기 합니다.' };
  }
  return null;
}

/**
 * 신청 넣기(inquiries INSERT) 판정 — event-notice.sql 5E(inquiries_event_guard · inquiries_event_kind_check).
 * 예약 양식 시험(forms e2e)도 같은 판정을 쓰도록 공용 시험 도우미(src/lib/__tests__/inquiry-guard.mjs)에 두고 여기서 다시 내보낸다.
 */
export { inquiryInsertCheck } from '../../__tests__/inquiry-guard.mjs';

/** 외래키 posts.event_id → events(id): 연결된 글이 있는 일정은 지울 수 없다(지울 때 동작 없음) */
export function eventFk(posts, eventId) {
  return posts.some((p) => String(p.event_id) === String(eventId))
    ? { code: '23503', message: 'update or delete on table "events" violates foreign key constraint "posts_event_id_fkey" on table "posts"' }
    : null;
}

const clone = (rows) => rows.map((r) => ({ ...r }));

/** ->> 를 nullif(…, '') 로 받는 칸: 빈 글자 → null */
const blank = (v) => (v === '' || v === undefined || v === null ? null : v);
/**
 * (->>'capacity')::int 흉내: ->> 는 jsonb 값을 글자로 꺼낸다(12.0 → '12.0', true → 'true'). 정수 글자만 수로 바꾸고, 그 밖은 글자 그대로 넘겨
 * eventChecks 가 실제 SQL 처럼 22P02 로 거절하게 한다. null 은 null.
 */
const intText = (v) => (v === null ? null : /^\s*[+-]?\d+\s*$/.test(String(v)) ? Number(String(v)) : String(v));
const toBool = (v) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : false);
/**
 * 5G event_notice_update 가 받는 키와 바꾸는 방식(supabase/event-notice-update.sql 의 case when e ? '키' then …). 없는 키는 그대로, 그 밖의 키는 무시.
 * kind · title · event_at 은 그대로 넣는다(null 이면 not null 칸 — 23502). capacity 는 ::int(정수가 아니면 eventChecks 가 22P02).
 */
const EVENT_UPDATE = {
  kind: (v) => notNull('events', 'kind', v),
  title: (v) => notNull('events', 'title', v),
  event_at: (v) => notNull('events', 'event_at', v),
  ends_at: blank,
  apply_until: blank,
  location: blank,
  target: blank,
  target_grades: (v) => (Array.isArray(v) ? v : []),
  enrolled_only: toBool,
  capacity: (v) => intText(blank(v)),
  body: blank,
};
const POST_UPDATE = {
  category: blank,
  title: (v) => v ?? null,
  summary: blank,
  body: (v) => (v === undefined || v === null ? '' : v), // coalesce(p->>'body', '')
  cover_url: blank,
  images: (v) => v ?? [], // coalesce(nullif(p->'images', 'null'), '[]')
  attachments: (v) => v ?? [],
  pinned: toBool, // coalesce((p->>'pinned')::boolean, false)
  consent_confirmed: toBool,
  template_data: (v) => v ?? null, // nullif(p->'template_data', 'null')
};
function notNull(table, col, v) {
  if (v === undefined || v === null) throw { code: '23502', message: `null value in column "${col}" of relation "${table}" violates not-null constraint` };
  return v;
}
/** 보낸 키만 골라 SQL 과 같은 값으로 */
function updateValues(src, spec) {
  const out = {};
  for (const [k, cast] of Object.entries(spec)) if (src && Object.hasOwn(src, k)) out[k] = cast(src[k]);
  return out;
}
const CONFLICT = '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.';

/**
 * 5D 함수 흉내(security invoker — RLS · 트리거를 부른 사람 기준으로): 표의 복사본에서 돌리고, 모두 통과하면(짝 검사 포함) 표에 반영한다.
 * 돌려줌: { data } 또는 { error: { code, message } }(이때 표는 그대로 — 한 거래가 통째로 취소된 것과 같다).
 */
/**
 * increment_post_view(supabase/post-views.sql PV-3): 실행 권한은 anon 만(로그인 관리자는 42501 — 본인 열람 제외).
 * 공개(published) 글이면 tables.post_views 의 그 글 줄을 1 올리고(없으면 만든다), 아니면 아무것도 하지 않는다. 돌려주는 값 없음(null).
 */
function incrementPostView({ args, admin, tables, now }) {
  if (admin) return { error: { code: '42501', message: 'permission denied for function increment_post_view' } };
  const id = Number(args.p_post_id);
  if (!Number.isSafeInteger(id) || id <= 0) return { data: null };
  const post = (tables.posts ?? []).find((p) => Number(p.id) === id);
  if (!post || (post.status ?? 'draft') !== 'published') return { data: null };
  tables.post_views ??= [];
  const row = tables.post_views.find((r) => Number(r.post_id) === id);
  if (row) {
    row.views = Number(row.views) + 1;
    row.updated_at = now;
  } else tables.post_views.push({ post_id: id, views: 1, updated_at: now });
  return { data: null };
}

/**
 * post_views 읽기(supabase/post-views.sql PV-2): 방문자(anon)는 표 권한이 없어 42501. 관리자는 RLS post_views_read —
 * 이어진 글(posts)이 있고 can_manage(글의 center_id)인 줄만. 주소 조건: post_id=in.(…)/eq. · views=gt. · posts.status=eq. ·
 * posts.center_id=eq.(posts!inner 로 이어 읽을 때 — 맞지 않는 줄은 빠진다) · order(views.desc,post_id.desc) · limit.
 * 고른 칸: post_id · views · updated_at, posts!inner(…) 면 그 글의 고른 칸을 posts 에 붙인다.
 * 돌려줌: { data } 또는 { error }.
 */
export function postViewsRead({ admin, tables, params }) {
  if (!admin) return { error: { code: '42501', message: 'permission denied for table post_views' } };
  const posts = new Map((tables.posts ?? []).map((p) => [Number(p.id), p]));
  const inList = (v) => (/^in\.\((.*)\)$/.exec(v ?? '')?.[1] ?? '').split(',').filter(Boolean).map((x) => x.replace(/^"|"$/g, ''));
  let rows = (tables.post_views ?? []).filter((r) => {
    const post = posts.get(Number(r.post_id));
    return post && canManage(admin, post.center_id ?? null);
  });
  const pid = params.get('post_id');
  if (pid?.startsWith('in.')) rows = rows.filter((r) => inList(pid).includes(String(r.post_id)));
  else if (pid?.startsWith('eq.')) rows = rows.filter((r) => String(r.post_id) === pid.slice(3));
  const gt = params.get('views');
  if (gt?.startsWith('gt.')) rows = rows.filter((r) => Number(r.views) > Number(gt.slice(3)));
  for (const col of ['status', 'center_id']) {
    const v = params.get(`posts.${col}`);
    if (v?.startsWith('eq.')) rows = rows.filter((r) => String(posts.get(Number(r.post_id))?.[col] ?? null) === v.slice(3));
  }
  const order = params.get('order');
  if (order) {
    const keys = order.split(',').map((o) => o.split('.'));
    rows = [...rows].sort((a, b) => {
      for (const [col, dir] of keys) {
        const d = Number(a[col]) - Number(b[col]);
        if (d) return dir === 'desc' ? -d : d;
      }
      return 0;
    });
  }
  const limit = Number(params.get('limit'));
  if (Number.isInteger(limit) && limit > 0) rows = rows.slice(0, limit);
  const select = params.get('select') ?? '*';
  const embed = /posts!inner\(([^)]*)\)/.exec(select);
  const own = select.replace(/,?posts!inner\([^)]*\)/, '').split(',').filter(Boolean);
  const pick = (obj, cols) => Object.fromEntries((cols.includes('*') ? Object.keys(obj) : cols).map((c) => [c, obj[c] ?? null]));
  const data = rows.map((r) => {
    const out = pick({ post_id: Number(r.post_id), views: Number(r.views), updated_at: r.updated_at ?? null }, own);
    if (embed) out.posts = pick(posts.get(Number(r.post_id)), embed[1].split(','));
    return out;
  });
  return { data };
}

/**
 * media_referenced(supabase/media-referenced.sql): 넘긴 주소 가운데 어느 글에라도(센터 · 상태 무관 — security definer) 붙은 것만.
 * 관리자만(아니면 42501), 200개 넘으면 22023. 견주기는 보관함 경로(쿼리 뗌 · 디코드).
 */
function mediaReferenced({ args, admin, tables }) {
  if (!admin) return { error: { code: '42501', message: 'media_referenced: 관리자만' } };
  const urls = Array.isArray(args.urls) ? args.urls : [];
  if (urls.length > 200) return { error: { code: '22023', message: 'media_referenced: 200개까지' } };
  const path = (u) => {
    const i = typeof u === 'string' ? u.indexOf('/storage/v1/object/public/media/') : -1;
    if (i < 0) return null;
    try {
      return decodeURIComponent(u.slice(i + 32).split('?')[0]);
    } catch {
      return null;
    }
  };
  const used = new Set();
  for (const p of tables.posts ?? []) {
    for (const v of [p.cover_url, ...(p.images ?? []).flatMap((x) => [x?.url, x?.thumb]), ...(p.attachments ?? []).map((x) => x?.url)]) {
      const k = path(v);
      if (k) used.add(k);
    }
  }
  return { data: [...new Set(urls.filter((u) => path(u) !== null && used.has(path(u))))].sort() };
}
/**
 * 묶음 SX 명단 내려받기 기록 함수(supabase/seats-export.sql admin_export_check · admin_export_log) — tables.seats_bundle 이 있을 때만 있다
 * (없으면 아래 rpcCall 끝의 PGRST202 — 묶음 미적용 DB). seats_bundle.logFail: 기록 함수가 그 코드로 실패(파일을 주지 않는지 볼 때).
 * 판정: 예약 명단 + 센터 = can_manage(센터), 예약 명단 + 센터 비움 = 총괄만, 합격 실적 = 총괄만. 기록은 tables.audit_logs 에 한 줄(누가 · 센터 · 건수 · 조건).
 */
function exportRpc({ fn, args, admin, tables, now }) {
  if (fn !== 'admin_export_check' && fn !== 'admin_export_log') return null;
  const bundle = tables.seats_bundle;
  if (!bundle) return { error: { code: 'PGRST202', message: `Could not find the function public.${fn}` } };
  const kind = args.p_kind;
  const center = args.p_center ?? null;
  const isOwner = admin?.role === 'owner';
  const allowed = kind === 'inquiries' ? (center === null ? isOwner : canManage(admin, center)) : kind === 'results' ? isOwner : false;
  if (fn === 'admin_export_check') return { data: allowed };
  if (!allowed) return { error: { code: '42501', message: '이 명단을 내려받을 권한이 없습니다.' } };
  if (bundle.logFail) return { error: { code: bundle.logFail, message: '[가짜] 기록 실패' } };
  const n = Number(args.p_count);
  if (!Number.isInteger(n) || n < 0) return { error: { code: '22023', message: '건수가 올바르지 않습니다.' } };
  tables.audit_logs ??= [];
  tables.audit_logs.push({
    id: `log-export-${tables.audit_logs.length + 1}`, created_at: now, actor_id: admin?.id ?? null,
    target_type: kind === 'inquiries' ? 'inquiry' : 'result', action: kind === 'inquiries' ? 'inquiry.export' : 'result.export',
    target_id: kind, center_id: center, meta: { rows: n, filters: args.p_filters ?? {} },
  });
  return { data: null };
}

export function rpcCall({ fn, args, admin, tables, now }) {
  const exported = exportRpc({ fn, args, admin, tables, now });
  if (exported) return exported;
  const inquiryEdit = inquiryEditRpc({ fn, args, admin, tables, now });
  if (inquiryEdit) return inquiryEdit;
  if (fn === 'media_referenced') return mediaReferenced({ args, admin, tables });
  if (fn === 'increment_post_view') return incrementPostView({ args, admin, tables, now });
  // 9단계 실명 함수(security definer, 읽기만): verify/fake-results.mjs
  const fixed = resultRpc({ fn, args, admin, tables });
  if (fixed) return fixed;
  const posts = clone(tables.posts ?? []);
  const events = clone(tables.events ?? []);
  const removed = [];
  let data = null;
  const fail = (code, message) => ({ error: { code, message } });
  const write = (table, op, old, values) => {
    const r = dbWrite({ table, op, admin, old, values, now });
    if (r.error) throw r.error;
    return r;
  };
  try {
    if (fn === 'event_notice_create') {
      const ev = args.p_event ?? {};
      const po = args.p_post ?? {};
      if (!['draft', 'pending', 'published'].includes(args.p_status ?? 'draft')) return fail('22023', '알 수 없는 상태입니다.');
      const center = ev.center_id || null;
      const evId = `ev-new-${events.length + 1}`;
      const e = write('events', 'INSERT', null, {
        center_id: center, kind: ev.kind || 'briefing', title: ev.title, event_at: ev.event_at, ends_at: ev.ends_at || null, apply_until: ev.apply_until || null,
        location: ev.location || null, target: ev.target || null,
        target_grades: Array.isArray(ev.target_grades) ? ev.target_grades : [],
        enrolled_only: toBool(ev.enrolled_only),
        capacity: intText(blank(ev.capacity)), body: ev.body || null, status: args.p_status ?? 'draft',
      });
      if (e.skip) return fail('42501', 'new row violates row-level security policy for table "events"');
      events.push({ id: evId, created_at: now, ...e.row });
      const postId = Math.max(700, ...posts.map((p) => Number(p.id) || 0)) + 1;
      const p = write('posts', 'INSERT', null, {
        type: 'notice', center_id: center, category: po.category || null, title: po.title, summary: po.summary || null, body: po.body ?? '', cover_url: po.cover_url || null,
        images: po.images ?? [], attachments: po.attachments ?? [], pinned: po.pinned === true, template: 'event_notice', template_data: po.template_data ?? null, event_id: evId, status: args.p_status ?? 'draft',
      });
      posts.push({ id: postId, created_at: now, ...p.row });
      data = postId;
    } else if (fn === 'event_notice_update') {
      // 5G(supabase/event-notice-update.sql): 일정 줄 → 글 줄 UPDATE 한 번씩, 어느 쪽이든 실패면 예외 → 둘 다 그대로(아래 반영 전에 돌아감)
      const st = args.p_status ?? null;
      if (st !== null && !['draft', 'pending', 'published'].includes(st)) return fail('22023', '알 수 없는 상태입니다.');
      const post = posts.find((p) => String(p.id) === String(args.p_post) && p.template === 'event_notice');
      // select … from posts(RLS posts_read: 공개 또는 can_manage) — 안 보이면 없는 것과 같다
      if (!post?.event_id || !((post.status ?? 'draft') === 'published' || canManage(admin, post.center_id))) return fail('P0002', '안내 글을 찾을 수 없습니다.');
      const ev = events.find((x) => String(x.id) === String(post.event_id));
      const evSeen = (r) => r && (r.is_visible === true || canManage(admin, r.center_id)); // events_read
      const postSeen = (r) => r && ((r.status ?? 'draft') === 'published' || canManage(admin, r.center_id)); // posts_read
      // update … where id and (updated_at 조건) — RLS(using can_manage)로 안 보이는 줄은 0줄
      const target = (row, at, seen, noun) => {
        if (row && canManage(admin, row.center_id) && (!at || row.updated_at === at)) return null;
        if (at && seen(row) && row.updated_at !== at) return fail('P0001', CONFLICT);
        return fail('42501', `${noun}을 찾을 수 없거나 이 ${noun}을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.`);
      };
      const e0 = target(ev, args.p_event_updated_at, evSeen, '일정');
      if (e0) return e0;
      const er = write('events', 'UPDATE', ev, { ...updateValues(args.p_event, EVENT_UPDATE), ...(st ? { status: st } : {}) });
      Object.assign(ev, er.row);
      const p0 = target(post, args.p_post_updated_at, postSeen, '글');
      if (p0) return p0;
      const pr = write('posts', 'UPDATE', post, { ...updateValues(args.p_post_values, POST_UPDATE), ...(st ? { status: st } : {}) });
      Object.assign(post, pr.row);
    } else if (fn === 'event_notice_set_status' || fn === 'event_notice_delete') {
      const post = posts.find((p) => String(p.id) === String(args.p_post) && p.template === 'event_notice');
      // 부른 사람이 읽을 수 있는 줄만(RLS select) — 남의 센터 글은 없는 것과 같다
      if (!post?.event_id || !(admin?.role === 'owner' || post.center_id === admin?.center_id || post.status === 'published')) return fail('P0002', '안내 글을 찾을 수 없습니다.');
      const ev = events.find((x) => String(x.id) === String(post.event_id));
      if (fn === 'event_notice_delete') {
        if ((tables.inquiries ?? []).some((q) => String(q.event_id) === String(post.event_id) && (admin?.role === 'owner' || q.center_id === admin?.center_id))) {
          return fail('23503', '신청이 있는 설명회·간담회는 지울 수 없습니다. 내리기를 쓰세요.');
        }
        const d = write('posts', 'DELETE', post, null);
        if (d.skip) return fail('P0001', '안내 글을 지우지 못했습니다.');
        posts.splice(posts.indexOf(post), 1);
        removed.push(post);
        if (ev) {
          const de = write('events', 'DELETE', ev, null);
          if (!de.skip) events.splice(events.indexOf(ev), 1);
        }
      } else {
        const to = { request: 'pending', publish: 'published', cancel: 'draft', unpublish: 'draft', return: 'draft' }[args.p_action];
        if (!to) return fail('22023', '알 수 없는 동작입니다.');
        const reason = args.p_action === 'return' ? { return_reason: args.p_reason ?? null } : {};
        if (!ev || (args.p_event_updated_at && ev.updated_at !== args.p_event_updated_at)) return fail('P0001', CONFLICT);
        const e = write('events', 'UPDATE', ev, { status: to, ...reason });
        if (e.skip) return fail('P0001', CONFLICT);
        Object.assign(ev, e.row);
        if (args.p_post_updated_at && post.updated_at !== args.p_post_updated_at) return fail('P0001', CONFLICT);
        const p = write('posts', 'UPDATE', post, { status: to, ...reason });
        if (p.skip) return fail('P0001', CONFLICT);
        Object.assign(post, p.row);
      }
    } else {
      return fail('PGRST202', `Could not find the function public.${fn}`);
    }
  } catch (e) {
    if (e && e.code) return { error: { code: e.code, message: e.message } };
    throw e;
  }
  const pair = pairCheck(posts, events, removed);
  if (pair) return { error: pair };
  tables.posts ??= [];
  tables.events ??= [];
  tables.posts.splice(0, tables.posts.length, ...posts);
  tables.events.splice(0, tables.events.length, ...events);
  return { data };
}

// ── 공개 글 수정 요청(묶음 ER supabase/edit-requests.sql) ─────────────────────────
// tables.post_edit_requests 가 없으면 묶음 적용 전 DB(표 404 PGRST205 · 함수 404 PGRST202). 있으면 읽기는 RLS 처럼 can_manage(글의 센터) 줄만,
// 표에 직접 쓰기는 42501, 함수 넷은 DB 와 같은 판정으로 표 · 글 · 일정에 바로 반영한다(한 거래 — 실패면 그대로).
const ER_FAIL = (code, message) => ({ status: code === '42501' ? 403 : code === 'P0002' ? 404 : 400, json: { code, message, details: null, hint: null } });

export function editRequestRest({ table, method, params, body, admin, tables, accept = '', now }) {
  const isRpc = table.startsWith('post_edit_request_');
  if (!tables.post_edit_requests) {
    return isRpc
      ? { status: 404, json: { code: 'PGRST202', message: `Could not find the function public.${table} in the schema cache`, details: null, hint: null } }
      : { status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.post_edit_requests' in the schema cache", details: null, hint: null } };
  }
  const list = tables.post_edit_requests;
  const posts = tables.posts ?? [];
  const postOf = (id) => posts.find((p) => Number(p.id) === Number(id)) ?? null;
  // 묶음 MC 흉내(시험이 admin.center_ids 를 줄 때 — 여러 센터 관리자)까지 맨 위 canManage(supabase can_manage)와 같은 판정
  const canManage = (c) => !!admin && canManageAll(admin, c);
  if (!isRpc) {
    if (!admin) return { status: 401, json: { code: '42501', message: 'permission denied for table post_edit_requests', details: null, hint: null } };
    if (method !== 'GET') return ER_FAIL('42501', 'permission denied for table post_edit_requests');
    let rows = list.filter((r) => canManage(postOf(r.post_id)?.center_id ?? null));
    const pid = params.get('post_id');
    if (pid?.startsWith('eq.')) rows = rows.filter((r) => String(r.post_id) === pid.slice(3));
    else if (pid?.startsWith('in.')) {
      const ids = pid.slice(4, -1).split(',');
      rows = rows.filter((r) => ids.includes(String(r.post_id)));
    }
    const st = params.get('status');
    if (st?.startsWith('eq.')) rows = rows.filter((r) => r.status === st.slice(3));
    rows = rows.map((r) => structuredClone(r));
    if (accept.includes('vnd.pgrst.object')) return rows.length ? { json: rows[0] } : { status: 406, json: { code: 'PGRST116', message: 'no rows' } };
    return { json: rows };
  }
  if (!admin) return { status: 401, json: { code: '42501', message: `permission denied for function ${table}`, details: null, hint: null } };
  const a = body ?? {};
  const post = postOf(a.p_post);
  const idx = list.findIndex((r) => Number(r.post_id) === Number(a.p_post));
  const req = idx >= 0 ? list[idx] : null;
  const stale = (want) => want && req && req.updated_at !== want;
  const isOwner = admin.role === 'owner';
  if (table === 'post_edit_request_submit') {
    if (!post) return ER_FAIL('P0002', '글을 찾을 수 없습니다.');
    if (!canManage(post.center_id ?? null)) return ER_FAIL('42501', '이 글에 수정 요청을 보낼 권한이 없습니다.');
    if (post.status !== 'published') return ER_FAIL('55000', '공개 중인 글에만 수정 요청을 보냅니다. 공개 전 글은 바로 고치세요.');
    if (a.p_base_updated_at && post.updated_at && a.p_base_updated_at !== post.updated_at) return ER_FAIL('P0001', '다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.');
    if (a.p_post_values && Object.hasOwn(a.p_post_values, 'pinned') && (a.p_post_values.pinned === true) !== (post.pinned === true)) return ER_FAIL('22023', '맨 위 고정은 수정 요청으로 바꿀 수 없습니다. 총괄 관리자에게 부탁하세요.');
    const pv = postChanges(post, a.p_post_values ?? {});
    let ev = null;
    let evAt = null;
    if (post.template === 'event_notice') {
      const e = (tables.events ?? []).find((x) => String(x.id) === String(post.event_id)) ?? {};
      evAt = e.updated_at ?? null;
      ev = eventChanges(e, a.p_event_values ?? {});
      if (!Object.keys(ev).length) ev = null;
    } else if (a.p_event_values && Object.keys(a.p_event_values).length) return ER_FAIL('22023', '일정 칸은 설명회·간담회 안내 글에만 있습니다.');
    if (!Object.keys(pv).length && !ev) return ER_FAIL('22023', '바뀐 내용이 없습니다. 고친 뒤 보내세요.');
    if (req && (!a.p_request_updated_at || stale(a.p_request_updated_at))) return ER_FAIL('P0001', '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.');
    if (!req && a.p_request_updated_at) return ER_FAIL('P0001', '수정 요청이 이미 반영되었거나 거둬졌습니다. 보내지 않았습니다. 다시 열어 확인하세요.');
    const row = { post_id: Number(a.p_post), status: 'open', post_values: pv, event_values: ev, base_updated_at: post.updated_at ?? null, base_event_updated_at: evAt, requested_by: admin.id, requested_at: now, return_reason: null, reviewed_at: null, updated_at: now };
    if (req) list[idx] = row;
    else list.push(row);
    return { json: now };
  }
  if (table === 'post_edit_request_withdraw') {
    if (!post) return ER_FAIL('P0002', '글을 찾을 수 없습니다.');
    if (!canManage(post.center_id ?? null)) return ER_FAIL('42501', '이 글의 수정 요청을 거둘 권한이 없습니다.');
    if (!req) return ER_FAIL('P0002', '거둘 수정 요청이 없습니다. 이미 반영되었거나 거둬졌습니다.');
    if (stale(a.p_request_updated_at)) return ER_FAIL('P0001', '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 거두지 않았습니다. 다시 열어 확인하세요.');
    list.splice(idx, 1);
    return { json: null };
  }
  if (!isOwner) return ER_FAIL('42501', table === 'post_edit_request_return' ? '수정 요청은 총괄 관리자만 돌려보낼 수 있습니다.' : '수정 요청은 총괄 관리자만 반영할 수 있습니다.');
  if (!req) return ER_FAIL('P0002', '수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.');
  if (stale(a.p_request_updated_at)) return ER_FAIL('P0001', '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 다시 열어 확인하세요.');
  if (table === 'post_edit_request_return') {
    const why = String(a.p_reason ?? '').trim();
    if (!why) return ER_FAIL('23514', '돌려보낼 때는 사유를 한 줄 적어 주세요.');
    if (req.status !== 'open') return ER_FAIL('55000', '이미 돌려보낸 수정 요청입니다.');
    list[idx] = { ...req, status: 'returned', return_reason: why, reviewed_at: now, updated_at: now };
    return { json: null };
  }
  if (table === 'post_edit_request_apply') {
    if (req.status !== 'open') return ER_FAIL('55000', '돌려보낸 수정 요청은 반영할 수 없습니다. 센터 관리자가 다시 보내면 반영할 수 있습니다.');
    if (!post || post.status !== 'published') return ER_FAIL('55000', '이 글은 지금 공개 중이 아니라 반영하지 않았습니다. 돌려보내 주세요.');
    // 본 글 · 일정 시각(그 사이 바뀌면 거절) · 요청 뒤 바뀐 글은 다시 봄 확인(p_stale_ok) — supabase/edit-requests.sql 과 같은 판정
    if (!a.p_post_updated_at || !a.p_request_updated_at) return ER_FAIL('22023', '비교 화면에서 본 공개 글 시각이 없어 반영하지 않았습니다. 화면을 새로 열어 확인하세요.');
    const same = (x, y) => (x ? Date.parse(x) : null) === (y ? Date.parse(y) : null);
    if (!same(post.updated_at, a.p_post_updated_at)) return ER_FAIL('P0001', '비교 화면을 연 뒤 공개 글이 바뀌었습니다. 반영하지 않았습니다. 다시 열어 바뀐 곳을 확인하세요.');
    const ev = post.template === 'event_notice' ? (tables.events ?? []).find((x) => String(x.id) === String(post.event_id)) ?? null : null;
    if (ev && !same(ev.updated_at, a.p_event_updated_at)) return ER_FAIL('P0001', '비교 화면을 연 뒤 일정이 바뀌었습니다. 반영하지 않았습니다. 다시 열어 바뀐 곳을 확인하세요.');
    const moved = !same(post.updated_at, req.base_updated_at) || (ev && !same(ev.updated_at, req.base_event_updated_at));
    if (moved && a.p_stale_ok !== true) return ER_FAIL('P0001', '요청을 만든 뒤 공개 글이 바뀌었습니다. 반영하지 않았습니다. 바뀐 곳을 다시 보고 반영하거나 돌려보내세요.');
    for (const [k, v] of Object.entries(req.post_values)) post[k] = normPostValue(k, v);
    post.updated_at = now;
    if (req.event_values && ev) Object.assign(ev, req.event_values, { updated_at: now });
    list.splice(idx, 1);
    return { json: null };
  }
  return ER_FAIL('PGRST202', `Could not find the function public.${table}`);
}

/**
 * 교습비 표(묶음 TU supabase/center-tuition.sql): tables.center_tuition 이 없으면 적용 전 DB(404 PGRST205).
 * 표에서는 공개 세 칸만 읽히고(칸 권한), 바로 앞 판 · 고친 시각은 함수 center_tuition_private 가 그 센터를 관리하는 사람에게만 준다.
 * 넣기 · 고치기는 총괄만(정책), 보낸 고친 시각이 다르면 PT409, 고치면 앞 값을 prev_* 로(트리거). 줄 규칙은 PGlite 시험이 본다.
 */
export function tuitionRest({ table, method, params, body, admin, tables, accept, now }) {
  const list = tables.center_tuition;
  if (!list && table === 'center_tuition_private') return { status: 404, json: { code: 'PGRST202', message: 'Could not find the function public.center_tuition_private(p_center) in the schema cache', details: null, hint: null } };
  if (!list) return { status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.center_tuition' in the schema cache", details: null, hint: null } };
  const eq = (k) => params.get(k)?.replace(/^eq\./, '');
  const deny = { status: admin ? 403 : 401, json: { code: '42501', message: 'permission denied for table center_tuition', details: null, hint: null } };
  if (method === 'GET' || table === 'center_tuition_private') {
    const own = table === 'center_tuition_private';
    if (own ? !admin : (params.get('select') ?? '*').split(',').some((c) => !['center_id', 'as_of', 'rows'].includes(c))) return deny;
    const center = own ? body.p_center : eq('center_id');
    const mine = !own || admin.role === 'owner' || (admin.center_ids ?? [admin.center_id]).includes(center);
    const rows = list.filter((r) => mine && (!center || r.center_id === center));
    if (!accept.includes('vnd.pgrst.object')) return { json: rows };
    return rows.length ? { json: rows[0] } : { status: 406, json: { code: 'PGRST116', message: 'no rows', details: 'The result contains 0 rows' } };
  }
  if (method === 'POST') {
    if (admin?.role !== 'owner') return deny;
    if (list.some((r) => r.center_id === body.center_id)) return { status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "center_tuition_pkey"', details: null, hint: null } };
    list.push({ prev_as_of: null, prev_rows: null, ...body, updated_at: now });
    return { status: 201, json: [{ center_id: body.center_id }] };
  }
  if (method !== 'PATCH' || Object.keys(body).some((k) => !['as_of', 'rows', 'updated_at'].includes(k))) return deny;
  const row = list.find((r) => r.center_id === eq('center_id'));
  if (!row || admin?.role !== 'owner') return { json: [] };
  if (body.updated_at && body.updated_at !== row.updated_at) return { status: 409, json: { code: 'PT409', message: '그 사이 다른 곳에서 먼저 고쳤습니다.', details: null, hint: null } };
  Object.assign(row, { prev_as_of: row.as_of, prev_rows: row.rows, ...body, updated_at: now });
  return { json: [{ center_id: row.center_id }] };
}
