/**
 * ai-image 설정 한 곳(자료로 만들기 W-J — AI 대표 이미지, 계획서 Rw7Kp3Nx9Bq2Lt5.md 1-6 · 1-8 · 1-10, 사전 조사 wij-prep.md 2장).
 * 순수 모듈(Deno · Node 둘 다). 모델 · 규격 · 상한 · 동작 방식을 여기서만 정한다.
 *
 * 원장님 결정: 2026-12-09 대표 이미지는 AI 로 만든다(I3) · 2026-12-12 모델 gemini-nano-banana-3, 1K 고정.
 *
 * 비밀 값(Supabase Edge Function Secrets, 값은 저장소에 없다 — ai-write · ai-extract 와 따로 켠다)
 *   AI_IMAGE_MODE           off(기본 — 값 없음 · 모르는 값 포함) / fake(제미나이를 부르지 않고 가짜 그림) / live(실제 호출)
 *                           DB 제약 ai_runs_mode_chk 가 fake · live 만 받는다 — 'real' 같은 다른 낱말은 off 로 읽는다.
 *   GEMINI_API_KEY          제미나이 키(live 에서만 읽음). 없으면 live 도 "쓸 수 없음"(reason off, code no_key)
 *   ADMIN_ALLOWED_ORIGINS   (선택) 부를 수 있는 사이트 주소(ai-write 와 같은 값)
 * 하루 상한(사람 · 센터 · 전체)은 DB ai_limits 의 image_* 칸이 정한다(묶음 AE, 처음 null = 꺼짐).
 * 글 1건당 횟수(MAX_PER_POST)는 DB 함수가 image 목적에는 세지 않으므로 이 함수(handler.ts)가 ai_runs 를 세어 지킨다(DB 변경 없음).
 *   AI_TRIAL_SKIP_PRIMARY (시험 때만) yes 이면 1순위를 부르지 않고 2순위로 간다(_shared/model-fallback.ts). 평소에는 없어야 한다 — 시험 뒤 반드시 지움
 * 모델은 비밀 값으로 바꾸지 않는다. 1순위가 막혔을 때만 2순위로 한 번 넘어간다(원장님 결정 2026-12-28 — _shared/model-fallback.ts).
 */

/** 그림 만드는 모델 1순위(원장님 결정 2026-12-12). 2순위 gemini-nano-banana-2.1 은 _shared/model-fallback.ts */
export const MODEL = 'gemini-nano-banana-3';
/** 만든 그림 검사(사람 · 글자 · 로고 · 네이비 바탕)에 쓰는 글 모델 1순위(ai-write · ai-extract 와 같은 모델 · 같은 2순위) */
export const CHECK_MODEL = 'gemini-4-neon';
/** 검사 모델 생각 정도(비용 상한 — 예/아니오 판정이라 low) */
export const CHECK_THINKING_LEVEL = 'low';

/** 그림 크기 · 비율(1K 고정, 글 페이지 .post__cover 의 aspect-ratio 3 / 2 와 같게) */
export const IMAGE_SIZE = '1K';
export const ASPECT_RATIO = '3:2';
/** 받은 그림의 가로 ÷ 세로가 1.5 에서 이만큼(비율) 넘게 벗어나면 거절 */
export const RATIO_TOLERANCE = 0.05;
/** 받은 그림 바이트 상한(1K PNG 는 보통 2MB 안 — 응답 크기를 묶는다) */
export const IMAGE_MAX_BYTES = 6 * 1024 * 1024;
/** 받는 그림 형식 */
export const IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** 프롬프트 판: 지시 · 검사 모양을 바꾸면 올린다(ai_runs.prompt_version, 40자까지) */
export const PROMPT_VERSION = 'ai-image-2026-12-14-a';
/** 기록의 목적(ai_runs.purpose — 묶음 AE) */
export const PURPOSE = 'image';
/** 기록의 틀 이름(ai_runs.template, 1~40자) */
export const RUN_TEMPLATE = 'image_cover';
/** 글 1건당 최대 횟수(처음 1 + 다시 2, 계획서 1-6 "글마다 1장 · 다시 2번") */
export const MAX_PER_POST = 3;

/** 제미나이 generateContent 주소 */
export const GEMINI_ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

/** 제미나이를 기다리는 전체 시간(그림 + 검사, 다시 시도 포함). Supabase 요청 대기 한도 150초 안 */
export const AI_DEADLINE_MS = 110_000;
/** 다시 시도는 남은 시간이 이만큼 있을 때만 */
export const RETRY_MIN_LEFT_MS = 30_000;
/** 다시 시도 전 쉬는 시간 */
export const RETRY_WAIT_MS = 1_000;

/** 요청 본문 상한(그림을 받지 않는 작은 요청). Content-Length 가 넘으면 JSON 을 읽기 전에 거절 */
export const BODY_MAX_BYTES = 16 * 1024;

/** Content-Length 머리가 상한을 넘나. 없거나 숫자 꼴이 아니면 false(그때는 parseRequest 가 칸 길이를 막는다) */
export function bodyTooLarge(header: string | null | undefined, max = BODY_MAX_BYTES): boolean {
  const t = (header ?? '').trim();
  if (!/^\d+$/.test(t)) return false;
  return t.length > 15 || Number(t) > max;
}

/**
 * 그림 분위기(정물 소품 묶음). 글 제목 · 분류 · 틀은 이 다섯 가운데 하나를 고르는 데만 쓰고,
 * 원문 글자는 그림 지시(prompt.ts)에 넣지 않는다(그림 속 글자 위험을 처음부터 막음).
 */
export const THEMES = ['math', 'science', 'notice', 'event', 'study'] as const;
export type Theme = (typeof THEMES)[number];

// ── 동작 방식 ─────────────────────────────────────────

export type AiMode = 'off' | 'fake' | 'live';

export interface ImageEnv {
  AI_IMAGE_MODE?: string;
  GEMINI_API_KEY?: string;
  /** 시험 스위치(_shared/model-fallback.ts skipPrimary) */
  AI_TRIAL_SKIP_PRIMARY?: string;
}

export interface ImageConfig {
  mode: AiMode;
  /** live 에서 키가 있나(키 값 자체는 담지 않는다) */
  hasKey: boolean;
}

/** 비밀 값 → 설정. 모르는 값('real' 포함)은 안전한 쪽(off)으로 읽는다 */
export function readConfig(env: ImageEnv): ImageConfig {
  const raw = (env.AI_IMAGE_MODE ?? '').trim().toLowerCase();
  const mode: AiMode = raw === 'fake' || raw === 'live' ? raw : 'off';
  return { mode, hasKey: Boolean((env.GEMINI_API_KEY ?? '').trim()) };
}
