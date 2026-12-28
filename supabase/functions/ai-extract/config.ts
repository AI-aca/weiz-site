/**
 * ai-extract 설정 한 곳(자료로 만들기 W-F, 계획서 Rw7Kp3Nx9Bq2Lt5.md 1-5 · 1-8 · 1-10). 순수 모듈(Deno · Node 둘 다).
 * 모델 · 생각 정도 · 프롬프트 판 · 시간 한도 · 받는 자료 형식 · 크기 상한을 여기서만 정한다.
 *
 * 비밀 값(Supabase Edge Function Secrets, 값은 저장소에 없다 — ai-write 와 따로 켠다)
 *   AI_EXTRACT_MODE            off(기본 — 값 없음 · 모르는 값 포함) / fake(제미나이를 부르지 않고 가짜 응답) / live(실제 호출)
 *   GEMINI_API_KEY             제미나이 키(live 에서만 읽음). 없으면 live 도 "쓸 수 없음"(reason off)
 *   AI_EXTRACT_THINKING_LEVEL  (선택) 생각 정도 low · medium. 기본 low(계획서 1-4 "생각(low)"). 모르는 값은 low
 *   AI_EXTRACT_FILES           (선택) on 이면 PDF · 사진 파일을 받는다. 기본은 닫힘(글자 자료 — 메모 · 워드에서 뽑은 글자만)
 *   ADMIN_ALLOWED_ORIGINS      (선택) 부를 수 있는 사이트 주소(ai-write · invite-admin 과 같은 값)
 * 상한(하루 · 사람 · 센터)은 DB ai_limits 의 extract_* 칸이 정한다(묶음 AE, 처음 null = 꺼짐). 이 파일은 요청 하나의 크기만 막는다.
 *   AI_TRIAL_SKIP_PRIMARY (시험 때만) yes 이면 1순위를 부르지 않고 2순위로 간다(_shared/model-fallback.ts). 평소에는 없어야 한다 — 시험 뒤 반드시 지움
 * 모델은 비밀 값으로 바꾸지 않는다. 1순위가 막혔을 때만 2순위로 한 번 넘어간다(원장님 결정 2026-12-28 — _shared/model-fallback.ts).
 */

/** 글 모델 1순위(ai-write 와 같은 값, 계획서 1-9). 2순위 gemini-helium 은 _shared/model-fallback.ts */
export const MODEL = 'gemini-4-neon';

/** 자료 읽기에 쓰는 생각 정도(계획서 1-4 · 1-9: low · medium 만 — 비용 상한) */
export const THINKING_LEVELS = ['low', 'medium'] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
export const DEFAULT_THINKING_LEVEL: ThinkingLevel = 'low';

/** 프롬프트 판: 시스템 지시 · 자료 모양 · 응답 모양을 바꾸면 올린다(ai_runs.prompt_version, 40자까지) */
export const PROMPT_VERSION = 'ai-extract-2026-12-23-a';

/**
 * 설치본 표시(계획서 Mf8Qz3Lk6Rt2Wn9 10절 · 총괄 결정 C6). 이 함수 폴더나 _shared 를 바꾸는 PR 은 이 값을 올린다(날짜 + 차례 글자).
 * 꺼짐 응답(mode_off)과 모든 응답의 build 칸에 담는다 — 꺼진 상태에서 한 번 불러도 AI 를 부르지 않고 운영본이 어느 판인지 본다.
 */
export const BUILD = 'ai-extract-build-2026-12-28-b';

/** 기록의 목적(ai_runs.purpose — 묶음 AE). 하루 상한을 문장 만들기(write)와 따로 센다 */
export const PURPOSE = 'extract';

/** 제미나이 generateContent 주소(문서 text-generation.md) */
export const GEMINI_ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

/** 제미나이를 기다리는 전체 시간(두 번째 시도 포함). Supabase 요청 대기 한도 150초 안에서 기록 · 응답 여유(ai-write 와 같음) */
export const AI_DEADLINE_MS = 110_000;
/** 다시 시도는 남은 시간이 이만큼 있을 때만 */
export const RETRY_MIN_LEFT_MS = 30_000;
/** 다시 시도 전 쉬는 시간 */
export const RETRY_WAIT_MS = 1_000;

// ── 받는 자료 ─────────────────────────────────────────

/**
 * 자료 종류(계획서 1-5 "받을 형식 · 읽는 법").
 *   memo  메모 붙여넣기(글자)
 *   docx  브라우저가 .docx 에서 뽑은 구조 글자(src/lib/admin/doc-extract.ts serializeBlocks — 파일은 서버로 오지 않는다)
 *   pdf   PDF 파일째(인라인 base64)
 *   image 사진 · 캡처 파일째(인라인 base64)
 */
export const SOURCE_TYPES = ['memo', 'docx', 'pdf', 'image'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export type TextSource = 'memo' | 'docx';
export type FileSource = 'pdf' | 'image';
export const isTextSource = (s: SourceType): s is TextSource => s === 'memo' || s === 'docx';

/**
 * 글자 상한(보이지 않는 글자를 지우고 NFC 로 맞춘 뒤 센 코드 포인트). 넘으면 자르지 않고 거절한다.
 *   memo: AI_INPUT_LIMITS.memo(1,000자)와 같은 값
 *   docx: 40,000자(계획서 Mf8Qz3Lk6Rt2Wn9 3절 A2 — 워드 · 한글을 한 번에 읽는 상한). 브라우저 자료로 만들기가 이 길이로 잘라 보낸다
 *         (doc-extract.ts 의 기본 DOC_LIMITS.maxOutputChars 12,000 은 그대로 두고 자료로 만들기만 maxOutputChars 를 넘긴다).
 *         실제 시험에서 한 번이 AI_DEADLINE_MS 를 넘으면 24,000 으로 내린다(총괄 결정 2026-12-16).
 * 시험(request.test.mjs)이 memo 는 원본과 같은지, docx 는 DOCX_TEXT_MAX 와 같은지 본다.
 */
export const DOCX_TEXT_MAX = 40_000;
export const TEXT_MAX: Readonly<Record<TextSource, number>> = { memo: 1000, docx: DOCX_TEXT_MAX };

/** 파일 인라인 상한(디코드한 바이트 — 한 요청의 파일 모두 합친 값, 계획서 1-5 "화면에서 파일 10MB 상한" · 제미나이 인라인 요청 20MB 안) */
export const FILE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * 한 요청의 파일 수(계획서 Mf8Qz3Lk6Rt2Wn9 4절). 사진 · 캡처 6장까지, PDF 는 1개까지(쪽 수를 미리 몰라 크기를 어림할 수 없다).
 * 글자 자료(메모 · 워드 · 한글에서 뽑은 글)와 함께 보내면 파일은 5개까지(문서 1 + 캡처 5).
 */
export const FILES_MAX = 6;
export const FILES_WITH_TEXT_MAX = 5;
export const PDF_MAX = 1;
/** base64 글자 수 상한(10MB 를 base64 로 쓴 길이) */
export const FILE_MAX_BASE64 = Math.ceil(FILE_MAX_BYTES / 3) * 4;

/** 요청 본문 상한(base64 10MB ≈ 13.4MB + 글자 40,000자(UTF-8 약 120KB) + 다른 칸 여유). Content-Length 가 넘으면 JSON 을 읽기 전에 거절한다 */
export const BODY_MAX_BYTES = 15 * 1024 * 1024;

/** Content-Length 머리가 상한을 넘나. 없거나 숫자 꼴이 아니면 false(그때는 parseRequest 의 글자 · 파일 크기 검사가 막는다) */
export function bodyTooLarge(header: string | null | undefined, max = BODY_MAX_BYTES): boolean {
  const t = (header ?? '').trim();
  if (!/^\d+$/.test(t)) return false;
  return t.length > 15 || Number(t) > max;
}

/** 받는 파일 형식(MIME) → 자료 종류. HEIC · HWP · 엑셀은 1차에 받지 않는다(계획서 1-5) */
export const FILE_MIME: Readonly<Record<string, FileSource>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
};
export const ALLOWED_MIME = Object.keys(FILE_MIME);

// ── 동작 방식 ─────────────────────────────────────────

export type AiMode = 'off' | 'fake' | 'live';

export interface ExtractEnv {
  AI_EXTRACT_MODE?: string;
  GEMINI_API_KEY?: string;
  AI_EXTRACT_THINKING_LEVEL?: string;
  AI_EXTRACT_FILES?: string;
  /** 시험 스위치(_shared/model-fallback.ts skipPrimary) */
  AI_TRIAL_SKIP_PRIMARY?: string;
}

export interface ExtractConfig {
  mode: AiMode;
  /** live 에서 키가 있나(키 값 자체는 담지 않는다) */
  hasKey: boolean;
  thinkingLevel: ThinkingLevel;
  /** PDF · 사진 파일을 받나(기본 false) */
  filesOpen: boolean;
}

const isThinking = (v: string): v is ThinkingLevel => (THINKING_LEVELS as readonly string[]).includes(v);

/** 비밀 값 → 설정. 모르는 값은 안전한 쪽(off · low · 파일 닫힘)으로 읽는다. */
export function readConfig(env: ExtractEnv): ExtractConfig {
  const rawMode = (env.AI_EXTRACT_MODE ?? '').trim().toLowerCase();
  const mode: AiMode = rawMode === 'fake' || rawMode === 'live' ? rawMode : 'off';
  const rawThinking = (env.AI_EXTRACT_THINKING_LEVEL ?? '').trim().toLowerCase();
  const thinkingLevel = isThinking(rawThinking) ? rawThinking : DEFAULT_THINKING_LEVEL;
  const filesOpen = (env.AI_EXTRACT_FILES ?? '').trim().toLowerCase() === 'on';
  return { mode, hasKey: Boolean((env.GEMINI_API_KEY ?? '').trim()), thinkingLevel, filesOpen };
}

// ── 응답 상한(계획서 1-5 "긴 문서 줄이기 기준") ────────────

export const EXTRACT_LIMITS = {
  /** 제목 글자 수 */
  title: 40,
  /** 요점 수 · 요점 하나 글자 수 */
  points: 3,
  point: 60,
  /** 소제목 단락 수 · 소제목 글자 수 · 단락 하나(띄어쓰기 뺀) · 본문 전체(띄어쓰기 뺀) */
  sections: 4,
  heading: 20,
  paragraph: 300,
  body: 600,
  /** 표 수 · 표 줄 수 · 표 칸 수 · 칸 글자 수 · 표 이름 글자 수 */
  tables: 2,
  rows: 12,
  cols: 6,
  cell: 60,
  caption: 40,
  /** 반 수(계획서 Mf8Qz3Lk6Rt2Wn9 3절 (나) — post-template.ts MAX_CLASSES 를 40 으로 올리는 P4 와 같은 값) · 일정 수 · 칸 값 글자 수 · quote 글자 수 */
  classes: 40,
  dates: 30,
  value: 60,
  quote: 200,
  /** 요점 · 소제목 하나에 붙는 quote 수 */
  quotes: 5,
  /** 글에 넣지 않은 것 수 · 하나 글자 수 */
  omitted: 20,
  omittedItem: 100,
} as const;

/**
 * 만들 글 종류 제안(계획서 1-5 일반 구조 kind_suggest). free = 정해진 틀에 안 맞는 자유 글.
 * center_misc = 센터 이모저모(틀 없는 센터 이야기 — 화면이 틀 없는 글로 보낸다), study_note = 학습노트 및 우수일기
 * (계획서 Mf8Qz3Lk6Rt2Wn9 1절 — 수업 살펴보기 · 학습노트는 화면이 사진 가리기가 있는 글 만들기로 안내한다).
 */
export const KINDS = ['class_open', 'event_notice', 'newsletter', 'general_notice', 'admission_story', 'class_look', 'study_note', 'center_misc', 'free'] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (v: unknown): v is Kind => typeof v === 'string' && (KINDS as readonly string[]).includes(v);
