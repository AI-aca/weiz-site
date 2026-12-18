/**
 * 시험 전용: 신청 넣기(inquiries INSERT)를 DB 가 어떻게 판정하는지 흉내 낸다 — 실제 DB 에 닿지 않는다.
 * 관리자 가짜 DB 규칙(src/lib/admin/__tests__/db-rules.mjs · mock.mjs)과 예약 양식 브라우저 시험(src/components/forms/tests/forms.e2e.ts)이
 * 같은 판정을 쓰도록 공용 자리에 둔다(영역끼리 import 하지 않는다, AGENTS.md 3절).
 *
 * 원본: supabase/event-notice.sql 5E — 트리거 inquiries_event_guard(before insert, security definer — 숨긴 일정도 본다)
 * 뒤에 제약 inquiries_event_kind_check((kind = 'event') = (event_id is not null)). 시각은 DB 시계(now) 기준.
 * 묶음 SX(supabase/seats-export.sql — 정원 자동 마감): 일정에 capacity 와 seats(지금 신청 수 — 취소 · 불참 제외)가 있으면 DB 처럼 센다.
 *   이 신청으로 정원만큼 차면 받고 일정을 닫는다(is_closed · closed_reason 'full' — 같은 events 배열을 고쳐 두 화면이 같은 DB 를 보게).
 *   이미 찼으면(다시 연 일정 over_capacity_ok 가 아니면) 거절. 정원이 차서 닫힌 일정은 '정원이 차서 신청이 마감된 설명회입니다.'
 */

/** 정원이 차서 닫힌 일정에 늦게 낸 신청을 DB 가 거절하는 문구(supabase/seats-export.sql) */
export const EVENT_FULL_MESSAGE = '정원이 차서 신청이 마감된 설명회입니다.';

/**
 * events: 일정 표 전체(status · is_closed · center_id · apply_until · event_at), row: 넣을 신청 줄, now: ISO 시각.
 * 맞으면 null, 아니면 { code, message }(DB 와 같은 코드 · 문구).
 */
export function inquiryInsertCheck(events, row, now) {
  const no = (message) => ({ code: '42501', message });
  if (row.event_id != null) {
    const e = events.find((x) => String(x.id) === String(row.event_id));
    if (!e || (e.status ?? 'draft') !== 'published') return no('신청할 수 없는 설명회입니다.');
    if (e.center_id != null && e.center_id !== (row.center_id ?? null)) return no('고른 센터의 설명회가 아닙니다.');
    if (e.is_closed === true) return no(e.closed_reason === 'full' ? EVENT_FULL_MESSAGE : '신청이 마감된 설명회입니다.');
    if (Date.parse(now) >= Date.parse(e.apply_until ?? e.event_at)) return no('신청 기간이 끝난 설명회입니다.');
  }
  if ((row.kind === 'event') !== (row.event_id != null)) return { code: '23514', message: 'new row for relation "inquiries" violates check constraint "inquiries_event_kind_check"' };
  const e = row.event_id != null ? events.find((x) => String(x.id) === String(row.event_id)) : null;
  if (e && typeof e.capacity === 'number' && typeof e.seats === 'number') {
    if (e.seats >= e.capacity) {
      if (!e.over_capacity_ok) return no(EVENT_FULL_MESSAGE);
    } else if (e.seats + 1 >= e.capacity) {
      e.is_closed = true;
      e.closed_reason = 'full';
      e.over_capacity_ok = false;
    }
    e.seats += 1;
  }
  return null;
}

/** PostgREST 가 거절할 때의 HTTP 상태(권한 42501 → 403, 그 밖 → 400) */
export function inquiryRefuseStatus(error) {
  return error.code === '42501' ? 403 : 400;
}
