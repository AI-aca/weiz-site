/**
 * 가짜 응답(mock.mjs)이 흉내 내는 DB 규칙 — 실제 DB 의 트리거 · 행 수준 보안(RLS) · 검사 제약을 그대로 옮겼다.
 * 화면이 실제 DB 가 거절할 값을 보내면 가짜 응답도 같은 코드 · 같은 한국어 문구로 거절해 시험이 실패하게 한다.
 *
 * 근거(이 파일을 고치면 아래 SQL 과 같은지 다시 본다):
 *   - supabase/review-flow.sql  same_content · posts_guard(묶음 A) · events_guard(묶음 E) · results_guard(묶음 F)
 *   - supabase/posts.sql        posts_touch(updated_at · published_at), posts_consent_check, posts_write(can_manage)
 *   - supabase/schema.sql       can_manage(통합 관리자 전부, 센터 관리자는 자기 센터), events_write · results_write
 *   - review-flow.sql           posts/events_return_reason_len(1~300자)
 *   - review-flow.sql 묶음 B    posts_template_lock(틀은 만든 뒤 바꿀 수 없음) · posts_template_type_check(틀 ↔ 영역) · posts_template_data_check(객체 · jsonb 글자 200,000바이트 이하)
 *                               · posts_newsletter_check(소식지 ⇔ newsletter_month). 유일 색인 posts_newsletter_month_uq 는 다른 줄을 봐야 해서
 *                               mock.mjs 가 newsletterClash 로 본다.
 * 흉내 내지 않는 것: auth.uid() 로 적는 *_by · author_id 칸(가짜 사용자 id 를 그대로 적음), 그 밖의 표(posts · events · results 만).
 */

/** 이 규칙을 적용하는 표 */
export const GUARDED = new Set(['posts', 'events', 'results']);

/** same_content 에서 빼는 칸(review-flow.sql) */
const NOT_CONTENT = ['status', 'is_visible', 'updated_at', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by', 'return_reason'];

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
  if (!admin) return false;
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
function reviewGuard(table, op, isOwner, old, row, now) {
  const noun = NOUN[table];
  const publishDenied = table === 'posts' ? '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' : '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.';
  if (op === 'DELETE') {
    if (!isOwner && ((old.status ?? 'draft') !== 'draft' || old.published_at)) deny(`확인 대기 중이거나 공개된 적이 있는 ${noun}은 원장님만 지울 수 있습니다.`);
    return null;
  }
  const status = (r) => r.status ?? 'draft';
  if (op === 'INSERT') {
    if (table === 'events' && status(row) === 'draft' && row.is_visible === true) row.status = 'published';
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

  if (!isOwner) {
    if (status(old) === 'published') {
      if (status(row) !== 'draft' || !sameContent(old, row)) deny(`공개된 ${noun}은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.`);
    } else if (status(old) === 'pending') {
      if (status(row) !== 'draft' || !sameContent(old, row)) deny(`확인 대기 중인 ${noun}은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.`);
    } else if (status(row) === 'published') deny(publishDenied);
  }
  if (status(row) !== status(old)) {
    if (status(row) === 'pending') Object.assign(row, { requested_at: now, return_reason: null });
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
    if (old.is_visible === true) deny('공개 중인 실적은 원장님만 지울 수 있습니다.');
    return null;
  }
  if (op === 'INSERT') {
    if (row.is_visible === true) deny('실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.');
    return row;
  }
  if (old.is_visible === true) {
    if (row.is_visible === true || !sameContent(old, row)) deny('공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.');
  } else if (row.is_visible === true) deny('실적 공개는 원장님만 할 수 있습니다.');
  return row;
}

/**
 * 쓰기 한 줄을 DB 처럼 판정한다.
 * - op: 'INSERT' | 'UPDATE' | 'DELETE', old: 지금 줄(INSERT 는 null), values: 화면이 보낸 값(DELETE 는 null)
 * - 돌려줌: { skip: true }(RLS 로 고칠 · 지울 줄이 안 보임 → 0줄), { error: { code, message } }(거절), { row }(트리거가 적은 뒤의 줄, DELETE 는 null)
 */
export function dbWrite({ table, op, admin, old, values, now }) {
  const isOwner = admin?.role === 'owner';
  // RLS(using): 고치기 · 지우기는 다룰 수 있는 줄만 보인다
  if (old && !canManage(admin, old.center_id)) return { skip: true };
  const row = op === 'DELETE' ? null : { ...(old ?? {}), ...values };
  try {
    let saved;
    if (table === 'results') saved = resultsGuard(op, isOwner, old, row);
    else saved = reviewGuard(table, op, isOwner, old, row, now);
    if (saved) {
      if (table === 'posts') {
        // posts_template_lock: before update of template — 보낸 값에 template 이 있고 옛 값과 다르면 거절(원장님 포함)
        if (op === 'UPDATE' && Object.hasOwn(values, 'template') && norm(values.template) !== norm(old.template)) deny('글 틀은 만든 뒤 바꿀 수 없습니다.');
        const tpl = saved.template ?? null;
        const NOTICE_T = ['newsletter', 'class_open', 'event_notice', 'general_notice'];
        const STORY_T = ['result_news', 'admission_story', 'class_look', 'study_note'];
        if (tpl !== null && !((NOTICE_T.includes(tpl) && saved.type === 'notice') || (STORY_T.includes(tpl) && saved.type === 'story'))) {
          check('new row for relation "posts" violates check constraint "posts_template_type_check"');
        }
        // posts_newsletter_check: 소식지 ⇔ newsletter_month, 그 달 1일 · 센터 필수
        const nm = saved.newsletter_month ?? null;
        if ((tpl === 'newsletter') !== (nm !== null) || (nm !== null && (!/^\d{4}-\d{2}-01$/.test(String(nm)) || !saved.center_id))) {
          check('new row for relation "posts" violates check constraint "posts_newsletter_check"');
        }
        const td = saved.template_data ?? null;
        if (td !== null && (typeof td !== 'object' || Array.isArray(td) || jsonbBytes(td) > 200000)) check('new row for relation "posts" violates check constraint "posts_template_data_check"');
        saved.updated_at = now; // posts_touch
        if (saved.status === 'published' && !saved.published_at) saved.published_at = now;
        if (saved.status === 'published' && saved.category === '내신 우수자' && saved.consent_confirmed !== true) {
          check('new row for relation "posts" violates check constraint "posts_consent_check"');
        }
      }
      if (table === 'events') saved.is_visible = saved.status === 'published';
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
