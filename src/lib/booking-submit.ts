/**
 * 예약을 보내는 규칙 — DB 행 만들기 · 스팸 1단계 · DB 거절 문구 · 신청할 수 있는 설명회 읽기(docs/06).
 * 칸 검사 · 고르기 값 · 화면 글자 · 제출(submitInquiry)은 ./booking.ts. 이 파일은 [예약하기] 때 늦게 받는 조각(forms booking-send.ts · posts/reserve.ts)만 쓴다 —
 * booking.ts 에 두면 쓰지 않는 첫 화면 묶음에도 들어가므로(모듈은 한 조각에만 담김) 나눴다(첫 화면 JS 예산, PR 344 채점 감점 4).
 * Supabase 클라이언트는 호출하는 쪽이 getSupabase() 로 받아 넘긴다. import 는 ./booking.ts · ./post-event.ts · ./josa.ts 뿐이라 node --test 로 바로 시험한다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { clean, formatInterest, normalizePhone, type ConsultMethod, type InquiryInput, type InquiryKind, type InquiryRow, type InquirySubject, type UpcomingEvent } from './booking.ts';
import { euroRo } from './josa.ts';
import { fetchNoticeTitles, withNoticeTitles } from './notice-title.ts';
import { canApply, EVENT_PUBLIC_COLUMNS, EVENT_PUBLIC_COLUMNS_LEGACY, EVENTS_LIST_LABEL, isMissingEventTargetColumn, toPostEvent } from './post-event.ts';

// ── DB 행 ─────────────────────────────────────────────────

/** 검증을 통과한 입력으로 행을 만든다. 종류에 맞지 않는 칸은 null 로 비운다. */
export function toInquiryRow(input: InquiryInput): InquiryRow {
  const kind = clean(input.kind) as InquiryKind;
  return {
    center_id: clean(input.center_id),
    kind,
    event_id: kind === 'event' ? clean(input.event_id) : null,
    subject: kind === 'test' ? (clean(input.subject) as InquirySubject) : null,
    method: kind === 'consult' ? (clean(input.method) as ConsultMethod) : null,
    preferred_date: kind === 'event' ? null : clean(input.preferred_date),
    preferred_time: kind === 'event' ? null : clean(input.preferred_time),
    student_name: clean(input.student_name),
    school: clean(input.school),
    grade: clean(input.grade),
    parent_phone: normalizePhone(input.parent_phone),
    message: kind === 'event' ? null : formatInterest(input.interests, input.interest_other),
    privacy_agreed: true,
  };
}

// ── 스팸 1단계 ────────────────────────────────────────────

export const MIN_FILL_MS = 3_000;
export const RESUBMIT_MS = 60_000;

/**
 * - honeypot: 숨은 website 칸이 채워짐 → 보내지 않고 성공 화면만 보여 준다(봇에게 차단 사실을 알리지 않음).
 * - too-fast: 페이지 진입 후 3초 안에 제출.
 * - repeat: 1분 안에 같은 예약을 다시 제출(lastSubmitAt — 견주기는 lib/booking-more repeatBlock, 방문자 점검 1220 가-1).
 */
export type SpamVerdict = 'ok' | 'honeypot' | 'too-fast' | 'repeat';

export function spamCheck(args: {
  honeypot: string;
  loadedAt: number;
  now: number;
  lastSubmitAt: number | null;
}): SpamVerdict {
  if (args.honeypot.trim() !== '') return 'honeypot';
  if (args.now - args.loadedAt < MIN_FILL_MS) return 'too-fast';
  if (args.lastSubmitAt !== null && args.now - args.lastSubmitAt >= 0 && args.now - args.lastSubmitAt < RESUBMIT_MS)
    return 'repeat';
  return 'ok';
}

// ── DB 거절 문구 · 신청할 수 있는 설명회 ───────────────────

type Client = Pick<SupabaseClient, 'from'>;

/**
 * 설명회 신청을 DB 가 거절했을 때(supabase/event-notice.sql 묶음 5E inquiries_event_guard, docs/06 "설명회 신청 조건")
 * 방문자에게 보일 문구. 거절 문구가 아니면 null(지금의 "잠시 후 다시 시도" 안내).
 */
export const EVENT_REJECT_TEXT: readonly { db: string; text: string }[] = [
  { db: '신청이 마감된 설명회입니다.', text: '고른 설명회·간담회·행사는 신청이 마감되었습니다. 목록을 새로 불러왔으니 다른 일정을 고르시거나 진단 테스트 · 상담으로 예약해 주세요.' },
  { db: '신청 기간이 끝난 설명회입니다.', text: '고른 설명회·간담회·행사는 신청 기간이 끝났습니다. 목록을 새로 불러왔으니 다른 일정을 골라 주세요.' },
  { db: '고른 센터의 설명회가 아닙니다.', text: '고른 설명회·간담회·행사는 이 센터의 일정이 아닙니다. 센터를 확인하고 일정을 다시 골라 주세요.' },
  { db: '신청할 수 없는 설명회입니다.', text: '고른 설명회·간담회·행사는 지금 신청할 수 없습니다. 목록을 새로 불러왔으니 다른 일정을 골라 주세요.' },
];

/**
 * 정원이 차서 닫힌 일정에 늦게 낸 신청(마지막 자리를 놓침 — supabase/seats-export.sql 묶음 SX 의 inquiries_event_guard).
 * 묶음이 없는 DB 는 이 문구를 보내지 않는다(관리자가 [마감]한 일정은 위 '신청이 마감된 설명회입니다.' 그대로).
 */
export const EVENT_FULL_DB = '정원이 차서 신청이 마감된 설명회입니다.';

/** 마지막 자리를 놓친 사람에게(네 예약 화면 같은 글 — 통합 메인 · 센터 메인 · /reserve/ · 글 안 예약 창): "방금 마감" + 센터 전화 */
export function eventFullText(phoneText: string): string {
  const phone = phoneText.trim() || '센터 전화';
  return `방금 마감되었습니다. 남은 자리는 ${phone}${euroRo(phone)} 문의해 주세요.`;
}

/**
 * 글 안 예약 창(posts/reserve.ts)의 설명회 거절 안내: 까닭(첫 문장)은 예약 화면(eventRejectText)과 같은 말, 끝말만 창에 맞게 —
 * 창 안에서는 일정을 다시 고를 수 없어 "목록을 새로 불러왔으니" 대신 일정 목록으로 안내한다. 정원이 차서 막 닫힘은 같은 "방금 마감" + 센터 전화.
 * 끝말이 목록 이야기가 아닌 거절("다른 센터" — 센터를 확인하고 다시 고르기, 창도 통합 설명회는 센터를 고른다)은 예약 화면 글 그대로(채점 #272 W6).
 * 거절 문구가 아니면 null(지금의 "잠시 후 다시 시도" 안내). 네 예약 곳 대조: polish-10 보고.
 * 끝말이 가리키는 곳은 화면에 있는 이름 그대로 "설명회·간담회·행사 일정 보기 →"이고, 창은 이 글자를 실제 링크(/events/, 센터가 정해져 있으면 ?center=)로 그린다
 * (화면 통일 점검 1219 가3 — 화면에 없는 이름 "설명회 목록"을 쓰지 않는다).
 */
export const POST_REJECT_LINK_TEXT = `${EVENTS_LIST_LABEL} →`;
export const POST_REJECT_TAIL = `다른 일정은 ${POST_REJECT_LINK_TEXT}에서 확인해 주세요.`;
export function eventRejectInPost(error: string | undefined, phoneText = '센터 전화'): string | null {
  if (!error) return null;
  if (error.includes(EVENT_FULL_DB)) return eventFullText(phoneText);
  const text = EVENT_REJECT_TEXT.find((r) => error.includes(r.db))?.text;
  if (!text) return null;
  if (!text.includes('목록을 새로 불러왔으니')) return text;
  const end = text.indexOf('. ');
  return `${end >= 0 ? text.slice(0, end + 1) : text} ${POST_REJECT_TAIL}`;
}

/** 거절 문구 → 방문자 안내. phoneText: 고른 센터 전화 글(정원이 차서 닫힘 안내에 넣는다 — 없으면 "센터 전화") */
export function eventRejectText(error: string | undefined, phoneText = '센터 전화'): string | null {
  if (!error) return null;
  // 정원 문구가 '신청이 마감된 설명회입니다.'를 품고 있어 먼저 본다
  if (error.includes(EVENT_FULL_DB)) return eventFullText(phoneText);
  return EVENT_REJECT_TEXT.find((r) => error.includes(r.db))?.text ?? null;
}

/**
 * 신청할 수 있는 설명회·간담회·행사: 선택한 센터 것 + 통합(center_id null) 가운데 공개 · 마감 아님 · 신청 마감 전(post-event.ts canApply).
 * 정원(capacity)은 읽지 않는다. 걸러도 목록을 띄운 뒤 마감될 수 있어 DB 가 한 번 더 막는다(eventRejectText).
 * 설정이 없거나(client null) 조회에 실패하면 null — 화면은 0건(종류 바꾸기 단추 안내)과 나눠
 * "불러오지 못했습니다" + 다시 불러오기를 보인다(최종 점검 2부 D 2-②, 2026-12-16). 센터 id 꼴이 틀리면 빈 목록.
 * 새 칸(target_grades · enrolled_only)이 아직 없는 운영 DB 에서는 기존 칸 목록으로 1회 다시 읽어 깨지지 않게 한다.
 */
export async function fetchUpcomingEvents(
  client: Client | null,
  centerId: string,
  now: Date = new Date(),
): Promise<UpcomingEvent[] | null> {
  if (!/^[a-z]+$/.test(centerId)) return [];
  return upcomingEvents(client, { centerId }, now);
}

/**
 * 주소(event=)로 고른 일정 하나 — 센터를 고르기 전에도 제목 · 일시를 보이려고(방문자 점검 1220 나-2). 거르기는 fetchUpcomingEvents 와 같다
 * (공개 · 마감 아님 · 신청 마감 전). 없거나 신청할 수 없으면 null, 조회 실패도 null(화면은 지금의 "센터를 고르면 …" 안내 그대로).
 */
export async function fetchUpcomingEvent(client: Client | null, id: string, now: Date = new Date()): Promise<UpcomingEvent | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await upcomingEvents(client, { id }, now))?.[0] ?? null;
}

async function upcomingEvents(client: Client | null, by: { centerId: string } | { id: string }, now: Date): Promise<UpcomingEvent[] | null> {
  if (!client) return null;
  try {
    const query = (cols: string) => {
      const q = client.from('events').select(cols).eq('is_visible', true).eq('is_closed', false).gte('event_at', now.toISOString());
      return ('id' in by ? q.eq('id', by.id) : q.or(`center_id.eq.${by.centerId},center_id.is.null`)).order('event_at').limit(50);
    };
    const titles = fetchNoticeTitles(client, 'id' in by ? by.id : undefined);
    let { data, error } = await query(EVENT_PUBLIC_COLUMNS);
    if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_PUBLIC_COLUMNS_LEGACY));
    if (error || !Array.isArray(data)) return null;
    const events = (data as unknown[])
      .map((r) => toPostEvent(r))
      .filter((e): e is NonNullable<typeof e> => e !== null && canApply(e, now.getTime()))
      .slice(0, 20);
    return withNoticeTitles(events, await titles).map((e) => ({
      id: e.id,
      kind: e.kind,
      title: e.title,
      event_at: e.event_at,
      center_id: e.center_id,
      ends_at: e.ends_at,
      location: e.location,
      target: e.target,
      target_grades: e.target_grades,
      enrolled_only: e.enrolled_only,
    }));
  } catch {
    return null;
  }
}
