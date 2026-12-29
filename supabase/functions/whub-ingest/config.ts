/**
 * whub-ingest 설정 한 곳(항목 100 W-HUB 내신 분석 · 우수자 이미지 수신, 설계 design-prep.md 2.1). 순수 모듈(Deno · Node 둘 다).
 *
 * 비밀 값(Supabase Edge Function Secrets, 값은 저장소에 없다)
 *   WHUB_INGEST_MODE    off(기본 — 값 없음 · 모르는 값 포함) / live(받기). live 가 아니면 모든 요청을 503 으로 돌려보낸다(DB · 저장소에 닿지 않음)
 *   WHUB_INGEST_SECRET  W-HUB 송신 서버와 같은 공유 비밀 값(HMAC-SHA256 키). 32자보다 짧으면 "없음"으로 본다
 *   WHUB_POLISH_MODE    내신분석 말투 다듬기(polish.ts): off(기본 — 값 없음 · 모르는 값 포함) / fake(제미나이를 부르지 않고 가짜 응답) / live(실제 호출)
 *   WHUB_POLISH_USER_ID AI 기록(ai_runs.user_id)에 부른 사람으로 적을 원장님 계정 번호(admins.id, uuid). 없거나 꼴이 다르면 다듬지 않는다
 *   GEMINI_API_KEY      제미나이 키(live 에서만 읽음 — ai-write 와 같은 값) · AI_TRIAL_SKIP_PRIMARY (시험 때만, _shared/model-fallback.ts)
 *   다듬기는 DB 의 ai_limits(켜짐 · 하루 상한)도 함께 본다.
 * 크기 · 허용 값 상한은 여기서만 정한다(시험: config.test.mjs).
 */

/** 서명 시각 허용 폭(초): |지금 - x-whub-timestamp| 가 이보다 크면 401 */
export const TIMESTAMP_TOLERANCE_SEC = 300;

/** 요청 본문 상한(이미지 base64 10MB ≈ 13.4MB + 다른 칸 여유). Content-Length 가 넘으면 본문을 읽기 전에 413 */
export const BODY_MAX_BYTES = 15 * 1024 * 1024;

/** 이미지 디코드 상한(버킷 media 의 file_size_limit 10485760 과 같은 값 — supabase/storage-policies.sql) */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** 이미지 base64 글자 수 상한(10MB 를 base64 로 쓴 길이) */
export const IMAGE_MAX_BASE64 = Math.ceil(IMAGE_MAX_BYTES / 3) * 4;

/** 공유 비밀 값 최소 길이(32바이트 이상 난수 — 설계 5.1 승인 2) */
export const SECRET_MIN_LENGTH = 32;

/** 받는 센터(우리 5개 센터 코드 — HANDOFF 3절 URL 경로와 같음) */
export const ALLOWED_CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'] as const;
export type CenterId = (typeof ALLOWED_CENTERS)[number];

/** 과목(수학 · 과학만 — HANDOFF 3절) */
export const ALLOWED_SUBJECTS = ['수학', '과학'] as const;

/** 학기 */
export const ALLOWED_SEMESTERS = ['1학기', '2학기'] as const;

/** 학년(공통). 유형 B(우수자)는 HONORS_EXTRA_GRADES 도 받는다 */
export const ALLOWED_GRADES = ['중1', '중2', '중3', '고1', '고2', '고3'] as const;
/** 유형 B 에서만 받는 범위 학년(W-HUB 추가 합의 2026-12-13) */
export const HONORS_EXTRA_GRADES = ['전체', '중등 전체'] as const;
/** 유형 B 에서만 받는 학교 이름(센터 전체 우수자 — W-HUB 추가 합의 2026-12-13) */
export const HONORS_ALL_SCHOOL = '센터 전체';

/** 받는 이미지 형식 → 저장 확장자(버킷 media allowed_mime_types 안의 이미지 셋) */
export const IMAGE_EXT: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
export const ALLOWED_IMAGE_MIME = Object.keys(IMAGE_EXT);

/** 저장 버킷 · 경로 머리(media/{center_id}/exams/{hash}.{ext} — storage-policies.sql 경로 규칙) */
export const STORAGE_BUCKET = 'media';
export const storagePath = (centerId: string, hash: string, ext: string) => `${centerId}/exams/${hash}.${ext}`;

/**
 * 유형 C(내신 우수자 명단 — 그림 없이 명단만 받아 홈페이지가 그린다, 원장님 2026-12-14). W-HUB 와 맞춘 값.
 *   묶음 이름은 닫힌 목록(겹치지 않음), 묶음마다 받는 학년이 정해져 있다(중1 묶음 → 중1 줄만, 고등 → 고1~고3).
 *   점수는 90~100(원장님: 90점 이상자만), 소수는 둘째 자리까지.
 */
export const HONORS_LIST_GROUPS = ['중1', '중2', '중3', '고등'] as const;
export const HONORS_LIST_GROUP_GRADES: Readonly<Record<(typeof HONORS_LIST_GROUPS)[number], readonly string[]>> = {
  중1: ['중1'],
  중2: ['중2'],
  중3: ['중3'],
  고등: ['고1', '고2', '고3'],
};
export const HONORS_LIST_LIMITS = {
  groups: 4,
  groupRows: 200,
  totalRows: 500,
  criteria: 40,
  name: { min: 2, max: 20 },
  school: 40,
  scoreMin: 90,
  scoreMax: 100,
} as const;
/**
 * 명단 학교 칸의 끝 글자(학교 이름 꼴). 이 가운데 하나로 끝나지 않으면 422 bad_row_school_form(guard.ts).
 * "학교"가 초등학교 · 중학교 · 고등학교 · 국제학교를 모두 덮고, 초 · 중 · 고는 줄인 이름(가짜초 · 가짜중 · 가짜고)이다.
 * W-HUB 가 보내는 실제 학교 이름 꼴을 받으면 이 목록만 고친다.
 * W-HUB 우수자 그림은 고등 묶음에서 학교 이름 뒤에 학년을 붙여 쓴다(예: 가짜고2) — 끝의 숫자 한 자는 떼고 본다(HONORS_LIST_SCHOOL_GRADE_TAIL).
 * W-HUB 명단 발신은 학교 칸에 학년을 붙이지 않는다(W-HUB 봇 확인 2026-12-14) — 허용은 해가 없어 그대로 둔다.
 */
export const HONORS_LIST_SCHOOL_ENDINGS: readonly string[] = ['학교', '초', '중', '고'];
export const HONORS_LIST_SCHOOL_GRADE_TAIL = /[0-9]$/;

/** 이 줄 수까지는 명단 묶음을 처음부터 펼쳐 둔다(넘으면 모두 접고 묶음 제목 · 인원만 보인다 — render.ts) */
export const HONORS_LIST_OPEN_MAX = 40;

/** 유형 → 글 분류(src/lib/posts.ts STORY_CATEGORIES 와 같은 이름) */
export const KIND_CATEGORY = {
  exam_analysis: '내신분석',
  exam_honors: '내신 우수자',
  exam_honors_list: '내신 우수자',
} as const;
export type IngestKind = keyof typeof KIND_CATEGORY;
export const KINDS = Object.keys(KIND_CATEGORY) as IngestKind[];

export type IngestMode = 'off' | 'live';

export interface IngestEnv {
  WHUB_INGEST_MODE?: string;
  WHUB_INGEST_SECRET?: string;
  WHUB_POLISH_MODE?: string;
  WHUB_POLISH_USER_ID?: string;
  GEMINI_API_KEY?: string;
  AI_TRIAL_SKIP_PRIMARY?: string;
}

export interface IngestConfig {
  mode: IngestMode;
  /** 쓸 수 있는 공유 비밀 값이 있나(값 자체는 담지 않는다) */
  hasSecret: boolean;
}

/** 비밀 값 → 설정. live 가 아닌 값(빈 값 · 오타 · on · true 등)은 모두 off. */
export function readConfig(env: IngestEnv): IngestConfig {
  const mode: IngestMode = (env.WHUB_INGEST_MODE ?? '').trim().toLowerCase() === 'live' ? 'live' : 'off';
  return { mode, hasSecret: hasSecret(env.WHUB_INGEST_SECRET) };
}

export interface PolishConfig {
  mode: 'off' | 'fake' | 'live';
  hasKey: boolean;
  userId: string | null;
}

/** 말투 다듬기 설정. 모르는 값은 모두 off */
export function readPolishConfig(env: IngestEnv): PolishConfig {
  const mode = (env.WHUB_POLISH_MODE ?? '').trim().toLowerCase();
  const user = (env.WHUB_POLISH_USER_ID ?? '').trim();
  return {
    mode: mode === 'fake' || mode === 'live' ? mode : 'off',
    hasKey: Boolean((env.GEMINI_API_KEY ?? '').trim()),
    userId: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user) ? user : null,
  };
}

/** 공유 비밀 값이 쓸 만한가(앞뒤 빈칸을 뺀 길이 32 이상) */
export function hasSecret(secret: string | null | undefined): boolean {
  return typeof secret === 'string' && secret.trim().length >= SECRET_MIN_LENGTH;
}

/** Content-Length 머리가 상한을 넘나. 없거나 숫자 꼴이 아니면 false(그때는 읽은 바이트 수로 다시 본다) */
export function bodyTooLarge(header: string | null | undefined, max = BODY_MAX_BYTES): boolean {
  const t = (header ?? '').trim();
  if (!/^\d+$/.test(t)) return false;
  return t.length > 15 || Number(t) > max;
}
