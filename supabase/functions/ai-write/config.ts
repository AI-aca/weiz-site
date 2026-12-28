/**
 * ai-write 설정 한 곳(글 자동화 7단계 W3, 계획서 Ai7Nq4Wd9Kx2Lm6.md 1-B).
 * 모델 이름 · 생각 정도 · 프롬프트 판 · 시간 한도 · 연 틀을 여기서만 정한다. 순수 모듈(Deno · Node 둘 다).
 *
 * 비밀 값(Supabase Edge Function Secrets, 값은 저장소에 없다)
 *   AI_WRITE_MODE           off(기본 — 값 없음 · 모르는 값 포함) / fake(제미나이를 부르지 않고 가짜 응답) / live(실제 호출)
 *   GEMINI_API_KEY          제미나이 키(live 에서만 읽음). 없으면 live 도 "쓸 수 없음"(reason off)
 *   AI_WRITE_TEMPLATES      (선택) AI 를 여는 틀, 쉼표 구분. 기본 class_open 만. 받는 값은 AI_TEMPLATES 안의 것뿐(admission_info 도 여기서 열어야 쓸 수 있다)
 *   AI_WRITE_THINKING_LEVEL (선택) 생각 정도 low · medium · high · xhigh. 기본 high(문서 기본값). A5 시험에서 고른다
 *   ADMIN_ALLOWED_ORIGINS   (선택) 부를 수 있는 사이트 주소(invite-admin 과 같은 값)
 *   AI_TRIAL_SKIP_PRIMARY (시험 때만) yes 이면 1순위를 부르지 않고 2순위로 간다(_shared/model-fallback.ts). 평소에는 없어야 한다 — 시험 뒤 반드시 지움
 * 모델은 비밀 값으로 바꾸지 않는다. 1순위가 막혔을 때만 2순위로 한 번 넘어간다(원장님 결정 2026-12-28 — _shared/model-fallback.ts).
 */

/** 글 모델 1순위(계획서 3-4: gemini-4-neon, 유료 등급 전용). 2순위 gemini-helium 은 _shared/model-fallback.ts */
export const MODEL = 'gemini-4-neon';

/** 생각 정도(1순위 · 2순위가 모두 받는 값 — 문서 thinking.md, minimal 은 gemini-4-neon 에서 오류) */
export const THINKING_LEVELS = ['low', 'medium', 'high', 'xhigh'] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
export const DEFAULT_THINKING_LEVEL: ThinkingLevel = 'high';

/** 프롬프트 판: 시스템 지시 · 자료 모양 · 응답 모양을 바꾸면 올린다(ai_runs.prompt_version, 40자까지). 2026-12-22-c · 사진 틀 -b · 소식지 -c: 말투 갈래(docs/19 0절 — 공지 부드러운 합니다체, 센터 이야기 해요체). 2026-12-22-d · 소식지 -d: 양해도 "~점 양해해 주세요"("~부탁드립니다" 예외 없앰 — PR 318 재채점). 2026-12-23-a: 일반 공지 · 설명회 때 규칙 — 메모에 적힌 기간 · 학사 낱말은 그대로(실제 시험 12-23 G1). 2026-12-28-a: 개강반 — 대상 · 추천 말은 입력에 있을 때만 · 요약 한 문장 60자, 입시정보 — 자료에 없는 조건 말 금지(실제 시험 12-28 C1 · A1. 설명회 · 일반 공지는 판 이름만 바뀜) */
export const PROMPT_VERSION = 'ai-write-2026-12-28-a';
/** 수업 살펴보기(class_look) 지시 판 — 지시 · 응답 모양이 따로라 판도 따로 센다(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 6-2) */
export const CLASS_LOOK_PROMPT_VERSION = 'ai-write-class-look-2026-12-22-b';
/** 학습노트 및 우수일기(study_note) 지시 판 — 관리자 점검 1220 (가) 1 */
export const STUDY_NOTE_PROMPT_VERSION = 'ai-write-study-note-2026-12-22-b';
/** 센터 이모저모(center_misc) 지시 판 — 원장님 요구 2026-12-16(사진 + 한 줄 메모 → 짧은 글) */
export const CENTER_MISC_PROMPT_VERSION = 'ai-write-center-misc-2026-12-22-b';
/** 소식지(newsletter) 지시 판 — 원장님 결정 2026-12-22(소식 문장까지 AI 가 쓴다 — 머리말 · 소식 카드 제목 · 설명) */
export const NEWSLETTER_PROMPT_VERSION = 'ai-write-newsletter-2026-12-22-d';

/** 제미나이 generateContent 주소(문서 text-generation.md) */
export const GEMINI_ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

/** 제미나이를 기다리는 전체 시간(두 번째 시도 포함). Supabase 요청 대기 한도 150초 안에서 기록 · 응답 여유(계획서 1-B) */
export const AI_DEADLINE_MS = 110_000;
/** 다시 시도는 남은 시간이 이만큼 있을 때만 */
export const RETRY_MIN_LEFT_MS = 30_000;
/** 다시 시도 전 쉬는 시간 */
export const RETRY_WAIT_MS = 1_000;

/**
 * AI 문장 만들기를 붙일 수 있는 틀(계획서 1-A). 이 밖의 틀은 요청 자체가 잘못된 것(reason input).
 * admission_info(입시정보, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C)는 통합 글 · 원장님 전용(OWNER_ONLY_TEMPLATES)이고 기본으로 닫혀 있다.
 * class_look(수업 살펴보기, 계획서 Kc7Lq2Wx9Tn4Rb8 6-2)은 센터 글만 · 사진을 읽는 틀이고 기본으로 닫혀 있다(AI_WRITE_TEMPLATES 에 넣어야 열림 — 원장님 승인 사항).
 * study_note(학습노트 및 우수일기, 관리자 점검 1220 (가) 1)도 class_look 과 같은 길(가린 노트 사진을 읽는다)이고 기본으로 닫혀 있다.
 * general_notice(일반 공지 — 메모 한 덩어리 → 제목 · 요약 · 본문)와 center_misc(센터 이모저모 — 가린 사진 + 한 줄 메모 → 짧은 글, class_look 과 같은 길)도
 * 기본으로 닫혀 있다(원장님 요구 2026-12-16). center_misc 는 글 틀(posts.template)이 아니라 AI 틀 이름이다 — 글은 틀 없이(template null) 분류 "센터 이모저모"로 저장된다.
 * newsletter(소식지 — 일정 · 소식 카드 · 자료 글 · 메모 → 머리말 + 카드마다 제목 · 설명, 원장님 결정 2026-12-22)도 센터 글만이고 기본으로 닫혀 있다(newsletter-handler.ts).
 */
export const AI_TEMPLATES = ['class_open', 'event_notice', 'admission_info', 'class_look', 'study_note', 'general_notice', 'center_misc', 'newsletter'] as const;
export type AiTemplate = (typeof AI_TEMPLATES)[number];
/** 처음에 여는 틀: 학급개설안내만. 설명회 · 간담회는 학급개설안내가 합격한 뒤 연다(계획서 1-A · 1-H A6) */
export const DEFAULT_OPEN_TEMPLATES: readonly AiTemplate[] = ['class_open'];
/** 원장님(owner)만 부를 수 있는 틀 — 통합 글(center_id null)만 받는다(입시정보 계획서 1-C) */
export const OWNER_ONLY_TEMPLATES: readonly AiTemplate[] = ['admission_info'];

export type AiMode = 'off' | 'fake' | 'live';

export interface AiEnv {
  AI_WRITE_MODE?: string;
  GEMINI_API_KEY?: string;
  AI_WRITE_TEMPLATES?: string;
  AI_WRITE_THINKING_LEVEL?: string;
  /** 시험 스위치(_shared/model-fallback.ts skipPrimary) */
  AI_TRIAL_SKIP_PRIMARY?: string;
}

export interface AiConfig {
  mode: AiMode;
  /** live 에서 키가 있나(키 값 자체는 담지 않는다) */
  hasKey: boolean;
  openTemplates: readonly AiTemplate[];
  thinkingLevel: ThinkingLevel;
}

const isTemplate = (v: string): v is AiTemplate => (AI_TEMPLATES as readonly string[]).includes(v);
const isThinking = (v: string): v is ThinkingLevel => (THINKING_LEVELS as readonly string[]).includes(v);

/** 비밀 값 → 설정. 모르는 값은 안전한 쪽(off · 기본 틀 · 기본 생각 정도)으로 읽는다. */
export function readConfig(env: AiEnv): AiConfig {
  const rawMode = (env.AI_WRITE_MODE ?? '').trim().toLowerCase();
  const mode: AiMode = rawMode === 'fake' || rawMode === 'live' ? rawMode : 'off';

  const listed = (env.AI_WRITE_TEMPLATES ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const openTemplates = listed.length > 0 ? [...new Set(listed.filter(isTemplate))] : [...DEFAULT_OPEN_TEMPLATES];

  const rawThinking = (env.AI_WRITE_THINKING_LEVEL ?? '').trim().toLowerCase();
  const thinkingLevel = isThinking(rawThinking) ? rawThinking : DEFAULT_THINKING_LEVEL;

  return { mode, hasKey: Boolean((env.GEMINI_API_KEY ?? '').trim()), openTemplates, thinkingLevel };
}
