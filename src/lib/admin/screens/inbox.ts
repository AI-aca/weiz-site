/** 예약함 화면 설정(docs/08). 수강신청은 쓰지 않는다(원장님 결정 2026-11-30). 칸 이름은 supabase/schema.sql 과 같다. */
import { accessLostText } from '../access';
import type { AdminContext } from '../boot';
import { parseInterest } from '../../booking';
import { GUARDIAN_ADMIN_HINT } from '../../privacy';
import { formatDate, formatDateTime, formatDay, formatEventAt, formatPhone, h } from '../dom';
import {
  INQUIRY_KIND,
  INQUIRY_STATUS,
  INQUIRY_STATUS_NEW,
  labelOf,
  METHOD,
} from '../labels';
import { exportReady, logExport } from '../export-log';
import { canDeleteInquiry, deleteInquiry, deleteOutcomeText, INQUIRY_DELETE_TEXT } from '../inquiry-delete';
import { canHideInquiry, HIDDEN_COLUMN, hideOutcomeText, INQUIRY_HIDE_TEXT, isMissingHiddenColumn, setInquiryHidden } from '../inquiry-hide';
import { mountSubmissions, type Submission, type SubmissionConfig } from '../submissions';
import { adminEntryLabel, entryText, INQUIRY_ENTRY_COLUMNS } from '../inquiry-edit';
import { ATTEND_LABEL, DONE_OR_ATTEND, inquiryStatusLabel, inquirySubjectLabel } from '../inbox-more';
import { inquiryFind } from './inbox-find';
import { createButton, editBlock, editReadiness, setInboxExtras } from './inbox-edit';
import { inboxExtras, type InboxExtras } from './inbox-tools';

/** 글자 찾기 목록 칸(카드: 이름 · 종류 · 상태 · 센터 · 연락처(가림) · 학교 · 학년 · 희망 일시 · 접수 · 관심 분야 꼬리표 · 설명회 이름 · 일시(관리자 점검 1219 A-2), 찾기: 이름 · 학교 · 연락처) */
export const INQUIRY_LIST_COLUMNS = 'id,center_id,kind,status,student_name,school,grade,parent_phone,preferred_date,preferred_time,message,created_at,event_id,events(title,event_at)';
/** 글자 찾기 1단계 칸(찾기 비교: 이름 · 학교 · 연락처) — 상한까지 이 칸만 읽고, 맞은 줄 중 화면에 보일 줄만 INQUIRY_LIST_COLUMNS 로 */
export const INQUIRY_MATCH_COLUMNS = 'id,student_name,school,parent_phone';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

interface EventRef {
  title?: string;
  event_at?: string;
}

const eventOf = (row: Submission): EventRef | null => (row.events as EventRef | null) ?? null;

/**
 * 관심 분야(원장님 결정 2026-12-14): message 가 "관심 분야: … / 기타: …" 꼴이면 고른 분야를 꼬리표로, 기타 글은 그 옆 글자로.
 * 꼴이 다른 예전 "궁금한 점" 글은 "문의 내용" 으로 글 그대로. 글은 모두 h() 가 글자로 넣는다(이스케이프).
 */
function interestRow(row: Submission): [string, string | Node][] {
  const parsed = parseInterest(str(row.message));
  if (parsed) {
    const tags = parsed.picks.filter((p) => !(p === '기타' && parsed.other));
    return [
      [
        '관심 분야',
        h(
          'span',
          { class: 'adm-badges' },
          tags.map((t) => h('span', { class: 'adm-badge adm-badge--soft' }, t)),
          parsed.other ? h('span', {}, `기타: ${parsed.other}`) : null,
        ),
      ],
    ];
  }
  if (str(row.message)) return [['문의 내용', str(row.message)]];
  return row.kind === 'event' ? [] : [['관심 분야', '']];
}

/** 그 종류에 받는 칸이면 줄을 두고, 받지 않는 칸은 값이 있을 때(예전 글)만 둔다 — 빈 "—" 줄을 만들지 않는다 */
function fieldRow(asked: boolean, label: string, raw: unknown, shown: string): [string, string][] {
  return asked || str(raw) ? [[label, shown]] : [];
}

function preferred(row: Submission): string {
  return [row.preferred_date ? formatDay(str(row.preferred_date)) : '', str(row.preferred_time)].filter(Boolean).join(' ');
}

export const inquiriesConfig: SubmissionConfig = {
  table: 'inquiries',
  noun: '예약',
  emptyNext: '방문자가 예약하면 이 목록에 나타납니다.',
  select: '*, events(title,event_at)',
  // 글자 찾기(최대 2000건)는 카드 · 찾기 비교에 쓰는 칸만 — 관리자 메모 · 숨긴 사람 · 동의 · 과목 · 방식 · 일정 잇기는 상세를 열 때 한 건만(PR #253 채점 막는 문제 #2).
  // message 는 카드의 관심 분야 꼬리표(parseInterest)에 쓴다
  listSelect: INQUIRY_LIST_COLUMNS,
  // 맞지 않는 줄의 학부모 자유 글(message)까지 받지 않게 2단계로(PR #253 채점 권고 #1)
  matchSelect: INQUIRY_MATCH_COLUMNS,
  centerColumn: 'center_id',
  statuses: INQUIRY_STATUS,
  memoColumn: 'admin_memo',
  filters: async () => [{ column: 'kind', label: '종류', options: [...INQUIRY_KIND] }],
  centerOf: (row) => str(row.center_id) || null,
  card: (row) => ({
    subtitle: labelOf(INQUIRY_KIND, str(row.kind)),
    badges: parseInterest(str(row.message))?.picks ?? [],
    meta: [
      [str(row.school), str(row.grade)].filter(Boolean).join(' '),
      preferred(row) ? `희망 ${preferred(row)}` : '',
      `접수 ${formatDateTime(str(row.created_at))}`,
      // 관리자가 넣은 예약(묶음 IE): 상세 창과 같은 글자(첫 채점 권고 7)
      adminEntryLabel(row),
    ],
  }),
  details: (row, ctx) => {
    const ev = eventOf(row);
    // 접수한 곳(묶음 IE — 칸이 없는 DB 면 줄 없음): 관리자가 넣은 예약은 넣은 사람 · 구두 안내
    const entry = entryText(row);
    return [
      ['센터', ctx.centerName(str(row.center_id))],
      ['종류', labelOf(INQUIRY_KIND, str(row.kind))],
      ...(ev ? ([['설명회·간담회·행사', `${ev.title ?? ''} (${formatEventAt(ev.event_at)})`]] as [string, string][]) : []),
      // 종류마다 받는 칸만 줄로(원장님 결정 2026-12-14): 과목은 진단 테스트만(설명회 참석은 live-ui-audit U2), 방식은 상담만, 희망 일시는 설명회 참석 아님.
      // 받지 않는 칸도 값이 있는 예전 글(과목이 저장된 예전 설명회 참석 등)은 그대로 보인다
      // 진단 테스트인데 과목이 비었으면(서버는 subject 없는 진단 예약도 받는다 — 화면 밖 요청) "—" 대신 "과목 미정"(내려받기 파일과 같은 글 — ../inbox-more.ts)
      ...fieldRow(row.kind === 'test', '과목', row.subject, inquirySubjectLabel(row.kind, row.subject)),
      ...fieldRow(row.kind === 'consult', '방식', row.method, labelOf(METHOD, str(row.method))),
      ...fieldRow(row.kind !== 'event', '희망 일시', preferred(row), preferred(row)),
      ['학생', str(row.student_name)],
      ['학교', str(row.school)],
      ['학년', str(row.grade)],
      ['학부모 연락처', formatPhone(str(row.parent_phone))],
      ...interestRow(row),
      ['접수', formatDateTime(str(row.created_at))],
      ...(entry ? ([['접수한 곳', entry.by]] as [string, string][]) : []),
      // 만 14세 미만이면 확인 전화에서 보호자 동의를 다시 확인한다(동의 묶음 · 처리방침 6절과 같은 약속, src/lib/privacy.ts)
      ['개인정보 동의', h('span', {}, row.privacy_agreed === true ? (entry?.consent ?? '동의함') : '—', h('span', { class: 'adm-help', style: 'display: block' }, GUARDIAN_ADMIN_HINT))],
    ];
  },
  // 설명회 참석 예약의 완료는 "참석"(관리자 점검 1219 B-6 — DB 값 done 그대로, 진단 테스트 · 상담은 "완료"). 종류를 모르는 상태 칩은 "완료 · 참석"
  statusLabel: (value, kind) => (value === 'done' ? (kind === 'event' ? ATTEND_LABEL : kind ? labelOf(INQUIRY_STATUS, value) : DONE_OR_ATTEND) : labelOf(INQUIRY_STATUS, value)),
  csv: {
    filename: 'inquiries',
    header: ['접수일시', '센터', '종류', '상태', '학생', '학교', '학년', '학부모 연락처', '과목', '방식', '희망일', '희망시간', '설명회·간담회·행사', '문의 내용', '관리자 메모', '접수한 곳'],
    row: (r, ctx) => [
      formatDateTime(str(r.created_at)),
      ctx.centerName(str(r.center_id)),
      labelOf(INQUIRY_KIND, str(r.kind)),
      // 상태 이름은 화면과 같게(설명회 참석 예약의 완료 = 참석)
      inquiryStatusLabel(r.kind, r.status),
      r.student_name,
      str(r.school),
      str(r.grade),
      formatPhone(r.parent_phone),
      // 과목이 빈 진단 예약은 상세와 같은 "과목 미정"(PR #278 채점 권고 R1), 다른 종류의 빈 과목은 "—" 그대로
      inquirySubjectLabel(r.kind, r.subject),
      labelOf(METHOD, str(r.method)),
      // 날짜 꼴은 관리자 화면 · 접수일시와 같은 "2026. 12. 23."(관리자 점검 1219 X-1 — 한 파일 안에 두 꼴이 섞이지 않게)
      r.preferred_date ? formatDate(str(r.preferred_date)) : '',
      str(r.preferred_time),
      eventOf(r)?.title ?? '',
      str(r.message),
      str(r.admin_memo),
      // 관리자가 넣은 예약은 "관리자가 넣음"(넣은 직원 이름은 빼고 — PR #265 채점 권고 4), 방문자 예약은 빈 칸(맨 끝 칸이라 예전 파일의 칸 차례는 그대로)
      adminEntryLabel(r, false),
    ],
  },
  // 상태 꼬리표 색(총괄 결정 D2): 새 예약 = 골드 테두리 · 예약확정 = 남색 칠 · 취소 · 불참 = 점선(오지 않은 예약) · 연락함 · 완료 = 기본
  statusTone: { new: 'adm-badge--wait', booked: 'adm-badge--on', no_show: 'adm-badge--draft', canceled: 'adm-badge--draft' },
  // 묶음 SX(Item 166): 센터 관리자도 자기 센터 명단 내려받기(서버 판정) · 내려받기 기록 · 불참 상태(../export-log.ts)
  gate: {
    ready: (ctx) => exportReady(ctx.supabase, 'inquiries', ctx.scope),
    newStatuses: INQUIRY_STATUS_NEW,
    log: (ctx, count, filters) => logExport(ctx.supabase, 'inquiries', ctx.scope, count, filters),
  },
  // 예약 지우기 두 단계(Item 160): ① 숨기기 · 다시 보이기 — 센터 관리자(자기 센터) · 총괄 관리자, 바로 되고 [되돌리기](../inquiry-hide.ts)
  hide: {
    column: HIDDEN_COLUMN,
    text: INQUIRY_HIDE_TEXT,
    can: (row, ctx) => canHideInquiry(ctx.admin, str(row.center_id) || null),
    isMissing: isMissingHiddenColumn,
    run: async (row, ctx, hidden) => {
      const outcome = await setInquiryHidden(ctx.supabase, row.id, hidden);
      const message = hideOutcomeText(outcome, row.student_name, hidden);
      if (outcome.kind === 'done') return { ok: true, message };
      const lost = outcome.kind === 'gone' || outcome.kind === 'denied' ? await accessLostText(ctx.supabase, str(row.center_id)) : null;
      if (lost) return { ok: false, message: lost };
      return { ok: false, message, reload: outcome.kind === 'gone' || outcome.kind === 'already', notReady: outcome.kind === 'notReady' };
    },
  },
  // 예약 내용 고치기 · 직접 예약 넣기(묶음 IE — ./inbox-edit.ts). 묶음이 없는 DB 면 두 단추만 "준비 중"
  edit: {
    ready: editReadiness,
    listColumns: INQUIRY_ENTRY_COLUMNS,
    block: (row, ctx, ready, refresh) => editBlock(row, ctx, ready as ReturnType<typeof editReadiness>, refresh),
    createButton: (ctx, ready, opened) => createButton(ctx, ready as ReturnType<typeof editReadiness>, opened),
  },
  // ② 완전 삭제 — 총괄 관리자만(../inquiry-delete.ts INQUIRY_DELETE_RULE), 확인 창에 이름 · 접수 일시 · "되돌릴 수 없습니다"
  remove: {
    label: INQUIRY_DELETE_TEXT.button,
    help: INQUIRY_DELETE_TEXT.help,
    can: (row, ctx) => canDeleteInquiry(ctx.admin, str(row.center_id) || null),
    confirm: (row) => INQUIRY_DELETE_TEXT.confirm(row.student_name, formatDateTime(str(row.created_at))),
    run: async (row, ctx) => {
      const outcome = await deleteInquiry(ctx.supabase, row.id);
      const lost = outcome.kind === 'gone' || outcome.kind === 'denied' ? await accessLostText(ctx.supabase, str(row.center_id)) : null;
      if (lost) return { ok: false, message: lost };
      const message = deleteOutcomeText(outcome, row.student_name);
      return outcome.kind === 'deleted' ? { ok: true, message } : { ok: false, message, reload: outcome.kind === 'gone' };
    },
  },
};

/** 카드에 설명회 이름 · 일시(A-2)와 같은 연락처 꼬리표(A-1)를 더한다 */
function withExtras(extras: InboxExtras): SubmissionConfig['card'] {
  return (row) => {
    const view = inquiriesConfig.card(row);
    const ev = extras.eventText(row);
    const same = extras.contactBadge(row);
    return { ...view, badges: same ? [...view.badges, same] : view.badges, meta: ev ? [`설명회: ${ev}`, ...view.meta] : view.meta };
  };
}

// 찾기 · 기간 · 설명회(Item 166): 화면을 새로 그릴 때마다(센터를 바꾸면 boot.ts 가 다시 그림) 새 칸 · 새 상태로.
// 관리자 점검 고침 2차(1219): 설명회 줄 · 자리, 같은 연락처, [참석 · 불참 한꺼번에 표시](./inbox-tools.ts)도 화면마다 새로
export const inquiriesScreen = (body: HTMLElement, ctx: AdminContext) => {
  const extras = inboxExtras();
  setInboxExtras(extras);
  mountSubmissions(body, ctx, {
    ...inquiriesConfig,
    find: inquiryFind(),
    card: withExtras(extras),
    afterLoad: extras.afterLoad,
    detailExtra: extras.detailExtra,
    statusChanged: extras.statusChanged,
    tools: extras.tools,
  });
};
