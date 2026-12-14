/**
 * ai-image 요청 검사 · 분위기 고르기(W-J, wij-prep.md 2-1). 순수 모듈.
 *
 * 요청 { center_id, post_id?, template?, category?, theme_hint? }
 *   center_id   센터 코드 | null(통합). 원장님만 부르므로 어느 센터든 되지만, 있는 센터인지 · 글의 센터와 같은지는 본다(handler)
 *   post_id     저장된 글 번호 | null(저장 전). 있으면 그 글의 image 기록 수로 글 1건당 3번을 지킨다(handler)
 *   template    글 틀 코드(선택, 영문 소문자 · 밑줄 40자) — 분위기 고르기에만
 *   category    글 분류(선택, 40자) — 분위기 고르기에만
 *   theme_hint  글 제목 같은 짧은 힌트(선택, 200자) — 분위기 고르기 · 가짜 표시([가짜:…]) 읽기에만
 *
 * 글자(분류 · 힌트)는 **그림 지시에 넣지 않는다**: 낱말로 다섯 분위기(config.ts THEMES) 가운데 하나만 고른다.
 * 기록(ai_runs)에는 고른 분위기와 힌트 글자 수만 남긴다(힌트 글자 자체는 남기지 않음).
 */
import { stripHidden } from '../_shared/text-guard.ts';
import { THEMES, type Theme } from './config.ts';

export interface ImageRequest {
  center_id: string | null;
  post_id: number | null;
  template: string | null;
  category: string;
  /** 보이지 않는 글자를 지운 힌트(분위기 · 가짜 표시 읽기에만. 기록 · 지시에 넣지 않는다) */
  hint: string;
  theme: Theme;
}

export const HINT_MAX = 200;
export const CATEGORY_MAX = 40;
const CENTER_RE = /^[a-z0-9_-]{1,40}$/;
const TEMPLATE_RE = /^[a-z_]{1,40}$/;

/** 요청 검사 실패 코드 → 원장님에게 보이는 문구 */
export const INPUT_MESSAGE: Readonly<Record<string, string>> = {
  bad_body: '보낸 내용을 읽지 못했습니다.',
  body_too_large: '보낸 내용이 너무 큽니다.',
  bad_center: '센터 값이 올바르지 않습니다.',
  bad_post: '글 번호가 올바르지 않습니다.',
  bad_template: '글 틀 값이 올바르지 않습니다.',
  bad_category: '분류 값이 올바르지 않습니다.',
  bad_hint: `제목 힌트는 ${HINT_MAX}자까지입니다.`,
  unknown_center: '없는 센터입니다.',
  unknown_post: '글을 찾지 못했습니다. 저장한 뒤 다시 해 주세요.',
  post_mismatch: '글의 센터가 요청과 다릅니다.',
  db_23514: '보낸 내용이 너무 깁니다.',
  db_23502: '보낸 내용에 빠진 값이 있습니다.',
};

export type Parsed = { ok: true; value: ImageRequest } | { ok: false; code: string };

/**
 * 분위기 고르기 낱말(틀 → 분류 → 힌트 차례로 처음 맞는 것). 맞는 것이 없으면 notice.
 * 분류 이름(src/lib/posts.ts STORY_CATEGORIES, 2026-12-14): 내신분석 · 내신 우수자 · 학습노트 및 우수일기 · 수업 살펴보기 → study,
 * 센터 이모저모 → notice(맞는 낱말 없음). 행사는 공지사항 종류로 옮겼다(event_notice 틀 → event).
 * 특강은 방학 수업 안내라 행사로 보지 않는다(개강반 class_open 과 같이 notice — 기본 사진 고르기 src/lib/notice-photo.ts 와 같은 판단).
 */
const THEME_WORDS: readonly [Theme, RegExp][] = [
  ['event', /설명회|간담회|행사|발표회|캠프|축제|대회/],
  ['science', /과학|실험|탐구|물리|화학|생명|지구과학|천문/],
  ['math', /수학|연산|도형|사고력|경시|올림피아드/],
  ['study', /학습노트|우수일기|노트|공부|내신|수업 살펴보기|입시|영재|과학고/],
];
const TEMPLATE_THEME: Readonly<Record<string, Theme>> = {
  event_notice: 'event',
  study_note: 'study',
  class_look: 'study',
  admission_story: 'study',
  newsletter: 'notice',
  general_notice: 'notice',
};

/** 틀 · 분류 · 힌트 → 분위기 하나(순수 함수). 원문 글자는 돌려주지 않는다 */
export function themeOf(template: string | null, category: string, hint: string): Theme {
  if (template && TEMPLATE_THEME[template]) return TEMPLATE_THEME[template];
  for (const text of [category, hint]) {
    for (const [theme, re] of THEME_WORDS) if (re.test(text)) return theme;
  }
  return 'notice';
}

export const isTheme = (v: unknown): v is Theme => typeof v === 'string' && (THEMES as readonly string[]).includes(v);

const clean = (s: string) => stripHidden(s.normalize('NFC')).trim();

export function parseRequest(body: unknown): Parsed {
  const fail = (code: string): Parsed => ({ ok: false, code });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('bad_body');
  const b = body as Record<string, unknown>;

  let center_id: string | null = null;
  if (b.center_id !== null && b.center_id !== undefined) {
    if (typeof b.center_id !== 'string' || !CENTER_RE.test(b.center_id)) return fail('bad_center');
    center_id = b.center_id;
  }
  let post_id: number | null = null;
  if (b.post_id !== null && b.post_id !== undefined) {
    if (typeof b.post_id !== 'number' || !Number.isSafeInteger(b.post_id) || b.post_id <= 0) return fail('bad_post');
    post_id = b.post_id;
  }
  let template: string | null = null;
  if (b.template !== null && b.template !== undefined && b.template !== '') {
    if (typeof b.template !== 'string' || !TEMPLATE_RE.test(b.template)) return fail('bad_template');
    template = b.template;
  }
  let category = '';
  if (b.category !== null && b.category !== undefined) {
    if (typeof b.category !== 'string') return fail('bad_category');
    category = clean(b.category);
    if ([...category].length > CATEGORY_MAX) return fail('bad_category');
  }
  let hint = '';
  if (b.theme_hint !== null && b.theme_hint !== undefined) {
    if (typeof b.theme_hint !== 'string') return fail('bad_hint');
    hint = clean(b.theme_hint);
    if ([...hint].length > HINT_MAX) return fail('bad_hint');
  }
  return { ok: true, value: { center_id, post_id, template, category, hint, theme: themeOf(template, category, hint) } };
}
