/**
 * 목록형 관리 화면 설정(docs/08 메뉴 표): 설명회 · 합격 실적. 칸 이름은 supabase/schema.sql 과 같다.
 * 글(공지사항·센터 이야기·입시정보)은 screens/posts.ts.
 * 예전의 "방문자 화면에 보이기" 체크는 확인 흐름(review)으로 바뀌었다: 설명회는 상태(임시저장 · 확인 대기 · 공개),
 * 실적은 공개(is_visible)를 원장님만 켠다. 버튼은 resource.ts 가 역할 × 상태로 정한다(supabase/review-flow.sql).
 */
import type { AdminContext, Mount } from '../boot';
import { EVENT_GROUP } from '../../booking';
import { formatDateTime, formatEventAt } from '../dom';
import { PAIR_TEXT } from '../event-pair';
import { RESULT_CATEGORY_HINTS } from '../labels';
import { ENROLLED_BADGE, EVENT_KIND_LABEL, eventTargetText, isEventKind, normalizeTargetGrades } from '../post-event-input';
import { mountResource, type ResourceConfig, type Row } from '../resource';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

export const eventsConfig: ResourceConfig = {
  table: 'events',
  noun: '일정',
  editTitleNoun: EVENT_GROUP,
  allowCommon: true,
  review: 'events',
  order: [{ column: 'event_at', ascending: false }],
  fields: [
    { name: 'title', label: '제목', type: 'text', required: true, missing: '제목을 입력하세요.' },
    { name: 'event_at', label: '일시', type: 'datetime', required: true, missing: '일시를 입력하세요.' },
    { name: 'location', label: '장소', type: 'text' },
    { name: 'capacity', label: '정원', type: 'number', min: 1, help: '방문자에게 보이지 않습니다.' },
    { name: 'body', label: '내용', type: 'textarea', rows: 8 },
  ],
  card: (row) => {
    const at = str(row.event_at);
    // 지난 판정: 끝 시각(없으면 시작 시각) — 계획서 1-J
    const last = str(row.ends_at) || at;
    const past = last !== '' && new Date(last).getTime() < Date.now();
    const end = str(row.ends_at) ? formatDateTime(str(row.ends_at)).slice(-5) : '';
    const target = eventTargetText({ target_grades: normalizeTargetGrades(row.target_grades), target: str(row.target) });
    return {
      title: str(row.title),
      badges: [
        row.center_id === null ? '통합 일정' : '',
        isEventKind(row.kind) && row.kind !== 'briefing' ? EVENT_KIND_LABEL[row.kind] : '',
        row.enrolled_only === true ? ENROLLED_BADGE : '',
        past ? '지난 일정' : '',
        // 묶음 SX: 정원을 채운 신청으로 DB 가 닫은 일정은 따로 적는다(묶음이 없는 DB 는 closed_reason 칸이 없다)
        row.is_closed === true ? (row.closed_reason === 'full' ? PAIR_TEXT.autoClosed : '마감') : '',
      ].filter(Boolean),
      // 정원은 신청 수와 함께 "신청 n / 정원 m"으로(screens/events.ts)
      meta: [`${formatEventAt(at)}${end ? ` – ${end}` : ''}`, str(row.location), target ? `대상 ${target}` : ''],
    };
  },
};

export const resultsConfig: ResourceConfig = {
  table: 'results',
  noun: '합격 실적',
  review: 'results',
  order: [
    { column: 'year', ascending: false },
    { column: 'category', ascending: true },
    { column: 'created_at', ascending: false },
  ],
  pageSize: 50,
  // 옛 results 표 설정(9D 정리 때 함께 지움). 지금은 review.ts 가 칸(fields)만 쓰고 이 intro 는 어느 화면에도 그리지 않는다.
  // 학생별 줄 실적 화면 안내는 screens/results.ts. 숫자 기준 각주는 넣지 않는다(소유자 결정).
  intro:
    '우리 센터 실적만 입력합니다(본사 실적 입력 금지). 통합 메인의 합계는 공개한 실적을 자동으로 더합니다. 숨긴 실적은 합계에서 빠집니다. 공개는 총괄 관리자만 합니다.',
  fields: [
    { name: 'year', label: '연도', type: 'number', required: true, min: 2000, placeholder: '예: 2026' },
    {
      name: 'category',
      label: '카테고리',
      type: 'text',
      required: true,
      datalist: RESULT_CATEGORY_HINTS,
      help: '카테고리 이름은 아직 확정 전입니다. 같은 이름으로 입력해야 합계가 묶입니다.',
    },
    { name: 'school', label: '학교', type: 'text', placeholder: '예: 경기과학고' },
    { name: 'count', label: '인원(명)', type: 'number', required: true, min: 1 },
  ],
  card: (row) => ({
    title: `${num(row.year) ?? '—'} · ${str(row.category)}`,
    badges: [`${num(row.count) ?? 0}명`],
    meta: [str(row.school)],
  }),
};

export function resourceScreen(config: ResourceConfig): Mount {
  return (body: HTMLElement, ctx: AdminContext) => mountResource(body, ctx, config);
}

export type { Row };
