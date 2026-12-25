/**
 * 활동 로그(/admin/logs/, 총괄 관리자만 — Item 155, 원장님 승인 2026-12-17 1안) 화면의 순수 함수 · 이름표.
 * DB: supabase/audit-logs.sql(표 audit_logs — 활성 총괄 관리자만 읽고, 누구도 고치거나 지우지 못한다).
 * 화면 그리기는 ./screens/logs.ts. 이 파일은 DOM 을 쓰지 않는다(단위 시험 __tests__/logs.test.ts 가 바로 읽는다).
 */

export interface LogOption {
  value: string;
  label: string;
}

/** 한 번에 읽는 줄 수(더 보기 단추로 이어 붙인다 — 시각 · 번호 기준 키셋) */
export const PAGE_SIZE = 30;

/** 종류(category) — supabase/audit-logs.sql audit_logs_category_chk 와 같은 값 */
export const CATEGORY_OPTIONS: readonly LogOption[] = [
  { value: 'post', label: '글(공지·이야기·입시)' },
  { value: 'event', label: '설명회·간담회·행사' },
  { value: 'inquiry', label: '예약함' },
  { value: 'result', label: '합격 실적' },
  { value: 'center', label: '센터 정보' },
  { value: 'account', label: '관리자 계정' },
  { value: 'ai', label: 'AI 실행' },
  { value: 'system', label: '시스템' },
];

/** 목록 꼬리표에 쓰는 짧은 이름 */
export const CATEGORY_SHORT: Readonly<Record<string, string>> = {
  post: '글',
  event: '설명회',
  inquiry: '예약함',
  result: '합격 실적',
  center: '센터 정보',
  account: '관리자 계정',
  ai: 'AI',
  system: '시스템',
};

/** 대상(target_type) — 기록한 표 이름 */
export const TARGET_OPTIONS: readonly LogOption[] = [
  { value: 'posts', label: '글' },
  { value: 'events', label: '설명회·간담회·행사 일정' },
  { value: 'inquiries', label: '예약' },
  { value: 'result_entries', label: '합격 실적(학생별)' },
  { value: 'results', label: '합격 실적(합계)' },
  { value: 'result_settings', label: '합격 실적 보기 설정' },
  { value: 'centers', label: '센터 정보' },
  { value: 'center_tuition', label: '교습비' },
  { value: 'admins', label: '관리자 계정' },
  { value: 'admin_approvals', label: '사전 등록·권한 요청' },
  { value: 'ai_limits', label: 'AI 사용 상한' },
  { value: 'ai_runs', label: 'AI 실행 기록' },
  { value: 'whub_ingest_logs', label: 'W-HUB 수신' },
  { value: 'site', label: '사이트 다시 만들기' },
];

export const ROLE_LABEL: Readonly<Record<string, string>> = {
  owner: '총괄 관리자',
  manager: '센터 관리자',
  system: '시스템',
};

/** 작업(action) 이름 — DB 트리거(supabase/audit-logs.sql)와 서버 함수(invite-admin · whub-ingest · rebuild-site)가 적는 값 */
export const ACTION_LABEL: Readonly<Record<string, string>> = {
  'post.create': '글 새로 만듦',
  'post.update': '글 고침',
  'post.request_review': '글 확인 요청',
  'post.publish': '글 공개',
  'post.return': '글 돌려보냄',
  'post.cancel_request': '글 확인 요청 취소',
  'post.unpublish': '글 내림',
  'post.status_change': '글 상태 변경',
  'post.delete': '글 삭제',
  'post.edit_request': '공개 글 수정 요청',
  'post.edit_withdraw': '수정 요청 거둠',
  'post.edit_return': '수정 요청 돌려보냄',
  'post.edit_apply': '수정 요청 반영',
  'event.create': '일정 새로 만듦',
  'event.update': '일정 고침',
  'event.request_review': '일정 확인 요청',
  'event.publish': '일정 공개',
  'event.return': '일정 돌려보냄',
  'event.cancel_request': '일정 확인 요청 취소',
  'event.unpublish': '일정 내림',
  'event.status_change': '일정 상태 변경',
  'event.close': '신청 마감',
  'event.reopen': '신청 다시 받기',
  'event.autoclose': '정원이 차서 자동 마감',
  'event.delete': '일정 삭제',
  'inquiry.create': '예약 관리자 입력',
  'inquiry.status_change': '예약 상태 변경',
  'inquiry.memo_update': '예약 메모 수정',
  'inquiry.update': '예약 내용 수정',
  'inquiry.hide': '예약 숨김',
  'inquiry.unhide': '예약 다시 보이기',
  'inquiry.delete': '예약 완전 삭제',
  'inquiry.export': '예약 명단 내려받기',
  'result.create': '실적 추가',
  'result.update': '실적 고침',
  'result.publish': '실적 공개',
  'result.hide': '실적 숨김',
  'result.delete': '실적 삭제',
  'result.bulk_import': '실적 붙여넣기',
  'result.bulk_publish': '실적 일괄 공개',
  'result.bulk_hide': '실적 일괄 숨김',
  'result.bulk_update': '실적 일괄 고침',
  'result.bulk_delete': '실적 일괄 삭제',
  'result.export': '합격 실적 내려받기',
  'result_settings.update': '실적 보기 설정 변경',
  'center.create': '센터 추가',
  'center.update': '센터 정보 수정',
  'center.delete': '센터 삭제',
  'tuition.update': '교습비 고침',
  'tuition.revert': '교습비 되돌림',
  'ai_limits.update': 'AI 사용 상한 변경',
  'ai.write': 'AI 문장 만들기',
  'ai.extract': 'AI 자료 읽기',
  'ai.image': 'AI 이미지 만들기',
  'account.pre_approve': '관리자 사전 등록',
  'account.cancel_pre_approve': '사전 등록 취소',
  'account.request_access': '관리자 권한 요청',
  'account.claim': '첫 로그인 편입',
  'account.approve': '권한 요청 승인',
  'account.reject': '권한 요청 거절',
  'account.update': '관리자 정보 변경',
  'account.disable': '관리자 비활성화',
  'account.enable': '관리자 다시 활성화',
  'whub.ingest': 'W-HUB 자료 받음',
  'site.rebuild': '사이트 다시 만들기',
};

/** 바뀐 칸 이름(meta.fields) → 화면 이름. 값은 기록하지 않는다(칸 이름만). 모르는 칸은 그대로 */
export const FIELD_LABEL: Readonly<Record<string, string>> = {
  title: '제목',
  summary: '요약',
  body: '본문',
  type: '글 종류',
  category: '분류',
  cover_url: '대표 이미지',
  images: '사진',
  attachments: '첨부 파일',
  pinned: '맨 위 고정',
  status: '상태',
  center_id: '센터',
  center_ids: '함께 보일 센터',
  consent_confirmed: '동의 확인',
  template: '틀',
  template_data: '틀 내용',
  return_reason: '돌려보낸 사유',
  event_id: '연결 일정',
  event_at: '일시',
  ends_at: '끝나는 시각',
  apply_until: '신청 마감 시각',
  target: '대상',
  target_grades: '대상 학년',
  enrolled_only: '재원생 대상',
  location: '장소',
  capacity: '정원',
  is_visible: '공개',
  is_closed: '신청 마감',
  kind: '종류',
  subject: '과목',
  method: '방식',
  preferred_date: '희망일',
  preferred_time: '희망 시간',
  student_name: '학생 이름',
  school: '학교',
  grade: '학년',
  parent_phone: '학부모 연락처',
  message: '문의 내용',
  admin_memo: '관리자 메모',
  name: '이름',
  address: '주소',
  phone: '전화',
  hours: '운영 시간',
  map_url: '지도 링크',
  lat: '위도',
  lng: '경도',
  corp_name: '상호',
  ceo_name: '대표자',
  biz_no: '사업자등록번호',
  academy_reg_no: '학원 등록번호',
  privacy_officer: '개인정보 보호책임자',
  privacy_contact: '보호책임자 연락처',
  subjects: '개설 과목',
  sort_order: '차례',
  institution: '학교·기관',
  detail: '과정·대회 이름',
  school_year: '학년도',
  year_before: '이전 묶음',
  origin_school: '출신 학교',
  origin_grade: '출신 학년',
  is_priority: '우선선발',
  is_early: '조기합격',
  memo: '비고',
  sort_key: '순서',
  import_batch: '가져온 묶음',
  year: '연도',
  count: '인원',
  enabled: 'AI 사용',
  per_user_day: '사람별 하루',
  per_center_day: '센터별 하루',
  total_day: '전체 하루',
  per_post_tries: '글당 횟수',
  year_view: '연도별 보기',
  periods: '기간 단추',
  current_year: '올해 학년도',
  range_from: '기간 시작',
  rows: '과정 · 금액',
  as_of: '기준일',
  added: '더한 줄 수',
  removed: '뺀 줄 수',
  role: '권한',
  is_active: '활성',
  closed_weekdays: '정기 휴무 요일',
  kakao_url: '카카오톡 채널 주소',
  closed_reason: '마감 까닭',
  over_capacity_ok: '정원을 넘겨 받기',
  entered_by: '넣은 관리자',
  entered_by_name: '넣은 관리자 이름',
  privacy_agreed: '개인정보 동의',
  privacy_method: '동의 받은 방법',
  author_id: '글쓴이',
  newsletter_month: '소식지 달',
  scope: '적용 범위',
  extract_user_day: 'AI 자료 읽기 사람별 하루',
  extract_center_day: 'AI 자료 읽기 센터별 하루',
  extract_total_day: 'AI 자료 읽기 전체 하루',
  image_user_day: 'AI 이미지 사람별 하루',
  image_center_day: 'AI 이미지 센터별 하루',
  image_total_day: 'AI 이미지 전체 하루',
  prev_rows: '되돌리기용 앞 표',
  prev_as_of: '되돌리기용 앞 기준일',
};

const STATUS_LABEL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  post: { draft: '임시저장', pending: '확인 대기', published: '공개' },
  event: { draft: '임시저장', pending: '확인 대기', published: '공개' },
  inquiry: { new: '새 예약', contacted: '연락함', booked: '예약확정', done: '완료', no_show: '불참', canceled: '취소' },
};

const POST_TYPE: Readonly<Record<string, string>> = { notice: '공지사항', story: '센터 이야기', admission: '입시정보' };
const INQUIRY_KIND: Readonly<Record<string, string>> = { test: '진단 테스트', consult: '상담', event: '설명회·간담회·행사 참석' };
const OUTCOME: Readonly<Record<string, string>> = { passed: '통과', rejected: '검사에 걸림', failed: '실패', succeeded: '성공' };

export const actionLabel = (action: string): string => ACTION_LABEL[action] ?? action;
export const targetLabel = (type: string): string => TARGET_OPTIONS.find((o) => o.value === type)?.label ?? type;
export const fieldLabel = (key: string): string => FIELD_LABEL[key] ?? key;

// ── 기간 ─────────────────────────────────────────────

export type Period = 'today' | 'yesterday' | '7d' | '30d' | 'all' | 'custom';

export const PERIOD_OPTIONS: readonly { value: Period; label: string }[] = [
  { value: 'today', label: '오늘' },
  // "누가 어제 무엇을 했나"를 날짜 두 번 고르지 않고(관리자 점검 1219 D-5)
  { value: 'yesterday', label: '어제' },
  { value: '7d', label: '최근 7일' },
  { value: '30d', label: '최근 30일' },
  { value: 'all', label: '전체' },
  { value: 'custom', label: '직접 선택' },
];

export const DEFAULT_PERIOD: Period = '7d';

const DAY_MS = 86_400_000;
const KST_MS = 9 * 3_600_000;

/** 한국 날짜(YYYY-MM-DD)의 0시 → ISO 시각. 꼴이 틀리면 null */
export function kstDayStart(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const ms = Date.parse(`${ymd}T00:00:00+09:00`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** 지금 시각의 한국 날짜(YYYY-MM-DD) */
export function kstToday(nowMs: number): string {
  return new Date(nowMs + KST_MS).toISOString().slice(0, 10);
}

export interface Range {
  /** 이 시각 이상(gte) */
  from: string | null;
  /** 이 시각 미만(lt) */
  to: string | null;
}

/**
 * 기간 → 조회 범위(한국 시간 하루 단위). 오늘 · 어제(어제 0시 ~ 오늘 0시 전) · 최근 7일(오늘 포함 7일) · 최근 30일 · 전체(범위 없음) · 직접 선택(시작일 0시 ~ 종료일 다음 날 0시 전).
 * 직접 선택은 날짜 하나만 넣어도 된다(한쪽만 걸림). 시작일이 종료일보다 늦거나 꼴이 틀리면 { error }.
 */
export function periodRange(period: Period, nowMs: number, fromDay = '', toDay = ''): Range | { error: string } {
  const todayStart = Date.parse(`${kstToday(nowMs)}T00:00:00+09:00`);
  const back = (days: number): Range => ({ from: new Date(todayStart - days * DAY_MS).toISOString(), to: null });
  if (period === 'today') return back(0);
  if (period === 'yesterday') return { from: new Date(todayStart - DAY_MS).toISOString(), to: new Date(todayStart).toISOString() };
  if (period === '7d') return back(6);
  if (period === '30d') return back(29);
  if (period === 'all') return { from: null, to: null };
  const from = fromDay ? kstDayStart(fromDay) : null;
  const toStart = toDay ? kstDayStart(toDay) : null;
  if ((fromDay && !from) || (toDay && !toStart)) return { error: '날짜를 다시 고르세요.' };
  const to = toStart ? new Date(Date.parse(toStart) + DAY_MS).toISOString() : null;
  if (from && to && from >= to) return { error: '시작일이 종료일보다 늦습니다.' };
  return { from, to };
}

/** 건수 줄의 기간 글(직접 선택은 날짜) */
export function periodText(period: Period, fromDay = '', toDay = ''): string {
  if (period !== 'custom') return PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? '';
  const f = fromDay ? fromDay.replaceAll('-', '. ') + '.' : '';
  const t = toDay ? toDay.replaceAll('-', '. ') + '.' : '';
  if (f && t) return `${f} ~ ${t}`;
  if (f) return `${f}부터`;
  if (t) return `${t}까지`;
  return '전체';
}

/** "최근 7일 · 총 142건 (30건 표시)". 총 건수를 모르면 표시 건수만 */
export function countText(periodLabel: string, total: number | null, shown: number): string {
  const head = periodLabel ? `${periodLabel} · ` : '';
  if (total === null) return `${head}${shown}건`;
  return shown < total ? `${head}총 ${total}건 (${shown}건 표시)` : `${head}총 ${total}건`;
}

// ── 페이지 넘김 ─────────────────────────────────────────

export interface LogRow {
  id: number;
  created_at: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  center_id: string | null;
  category: string;
  action: string;
  target_type: string;
  target_id: string | null;
  summary: string;
  meta: Record<string, unknown> | null;
}

export const LOG_COLUMNS = 'id,created_at,actor_id,actor_name,actor_role,center_id,category,action,target_type,target_id,summary,meta';

/**
 * 다음 묶음 조건(PostgREST or=): 마지막 줄보다 앞선 시각, 같은 시각이면 더 작은 번호.
 * 시각에 : . + 가 들어 있어 큰따옴표로 묶는다. 번호는 정수만(아니면 null — 조회하지 않음).
 */
export function cursorFilter(last: Pick<LogRow, 'created_at' | 'id'>): string | null {
  if (!Number.isSafeInteger(last.id) || !/^[0-9T:.+\-Z ]+$/.test(last.created_at)) return null;
  const c = `"${last.created_at}"`;
  return `created_at.lt.${c},and(created_at.eq.${c},id.lt.${last.id})`;
}

// ── 상세 ─────────────────────────────────────────────

const show = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? '예' : '아니요';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  return JSON.stringify(v).slice(0, 200);
};

/**
 * 상세(펼침) 줄: 작업 · 대상 · 부가 정보(상태 전이 · 바뀐 칸 이름 · 건수 등). 값은 모두 글자로만 넣는다(화면이 textContent).
 * meta 에는 개인정보가 없다(DB 가 칸 이름 · 상태 · 건수만 적음). centerName: 센터 코드("songdo") → 이름(화면이 넘긴다).
 */
export function detailLines(row: Pick<LogRow, 'action' | 'target_type' | 'target_id' | 'category' | 'meta'>, centerName: (id: string) => string = (id) => id): [string, string][] {
  const out: [string, string][] = [
    ['작업', actionLabel(row.action)],
    ['대상', row.target_id ? `${targetLabel(row.target_type)} · ${row.target_id}` : targetLabel(row.target_type)],
  ];
  const meta = row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta) ? row.meta : {};
  const statuses = STATUS_LABEL[row.category] ?? {};
  const st = (v: unknown) => (typeof v === 'string' ? (statuses[v] ?? v) : show(v));
  const used = new Set<string>();
  if ('from' in meta || 'to' in meta) {
    out.push(['상태', 'from' in meta ? `${st(meta.from)} → ${st(meta.to)}` : st(meta.to)]);
    used.add('from').add('to');
  }
  if (typeof meta.type === 'string') {
    out.push(['글 종류', POST_TYPE[meta.type] ?? meta.type]);
    used.add('type');
  }
  if (typeof meta.kind === 'string') {
    out.push(['예약 종류', INQUIRY_KIND[meta.kind] ?? meta.kind]);
    used.add('kind');
  }
  if (Array.isArray(meta.fields)) {
    out.push(['바뀐 칸', meta.fields.length ? meta.fields.map((f) => fieldLabel(String(f))).join(', ') : '—']);
    used.add('fields');
  }
  // 수정 요청 · 반영(supabase/edit-requests.sql): 설명회 일정에서 바뀐 칸 이름
  if (Array.isArray(meta.event_fields)) {
    if (meta.event_fields.length) out.push(['바뀐 일정 칸', meta.event_fields.map((f) => fieldLabel(String(f))).join(', ')]);
    used.add('event_fields');
  }
  // 명단 내려받기(supabase/seats-export.sql admin_export_log): 건수 · 조건(서버가 쉬운 말로 적은 글 — 찾는 글은 없음)
  if (typeof meta.rows === 'number') {
    out.push(['내려받은 건수', `${meta.rows}건`]);
    used.add('rows');
  }
  if (typeof meta.conditions === 'string') {
    out.push(['조건', meta.conditions]);
    used.add('conditions');
  }
  if (typeof meta.count === 'number') {
    out.push(['건수', `${meta.count}건`]);
    used.add('count');
  }
  for (const [key, label] of [
    ['import_batch', '가져온 묶음'],
    ['published', '공개한 줄'],
    ['hidden', '숨긴 줄'],
    ['purpose', 'AI 목적'],
    ['template', '틀'],
    ['post_id', '글 번호'],
    ['role', '권한'],
    ['center', '센터'],
    ['email', '이메일(가림)'],
    ['reason', '사유'],
  ] as const) {
    if (key in meta) {
      const v = meta[key];
      out.push([label, key === 'role' && typeof v === 'string' ? (ROLE_LABEL[v] ?? v) : key === 'center' && typeof v === 'string' && v ? centerName(v) : show(v)]);
      used.add(key);
    }
  }
  for (const key of ['outcome', 'status']) {
    if (key in meta) {
      out.push(['결과', typeof meta[key] === 'string' ? (OUTCOME[meta[key] as string] ?? (meta[key] as string)) : show(meta[key])]);
      used.add(key);
    }
  }
  // 센터 묶음: 관리자 계정이면 맡은 센터, 글이면 함께 보일 센터 — 이름으로
  if (Array.isArray(meta.center_ids)) {
    out.push([row.category === 'account' ? '맡은 센터' : fieldLabel('center_ids'), meta.center_ids.map((c) => centerName(String(c))).join(' · ') || '—']);
    used.add('center_ids');
  }
  for (const [key, value] of Object.entries(meta)) if (!used.has(key)) out.push([fieldLabel(key), show(value)]);
  return out;
}

// ── 오류 ─────────────────────────────────────────────

/** 목록을 못 읽었을 때 글. 표 없음(묶음 AL 적용 전) · 권한 없음(총괄 관리자 아님 · 비활성)은 따로. 그 밖은 null(공통 오류 글) */
export function logsErrorText(error: { code?: string; message?: string; status?: number } | null | undefined): string | null {
  if (!error) return null;
  if (error.code === 'PGRST205' || error.code === '42P01') return '활동 로그를 남기는 자리가 서버에 아직 없습니다(준비 중).';
  if (error.code === '42501' || error.status === 403) return '총괄 관리자만 볼 수 있는 화면입니다.';
  return null;
}
