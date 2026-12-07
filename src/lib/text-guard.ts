/**
 * 보이지 않는 글자 검사 — 한 곳에만 둔다(2026-12-07 채점 R3).
 *
 * 걸러내는 것
 *   1) 글자 방향 제어 문자(U+202A~202E · U+2066~2069 · U+200E · U+200F · U+061C): 화면에 안 보이면서 뒤 글자를 거꾸로 보이게 한다
 *      ("반 이름 뒤집기" → "기집뒤 름이 반"). 글에 쓸 일이 없으므로 어디에 있든 막는다.
 *   2) 보이지 않는 글자만으로 된 값(폭 0 공백 U+200B · 결합자 · BOM · 한글 채움 문자 U+3164 등): 비어 있는 값과 같다(빈 반 카드).
 *
 * 쓰는 곳(같은 검증 길)
 *   - 공개 버튼 자동 검사(src/lib/admin/publish-check.ts): 제목 · 요약 · 본문(표 칸 포함) · 사진 설명 · 첨부 이름 · 틀 자료 글자
 *     (학급개설안내 · 소식지)를 hiddenTextHits 로 본다 — 걸리면 공개를 막는다.
 *   - 틀 자료 검증(src/lib/post-template.ts 학급개설안내, src/lib/post-newsletter.ts 소식지): 필수 칸은 isBlankText 로 비었는지 보고,
 *     textProblem 으로 방향 제어 문자를 문제로 알린다 — 틀 요소를 그리지 않는다(DB 에 직접 쓴 자료도 방문자 화면에 안 나감).
 * 입력을 멋대로 지우거나 고치지 않는다(알리기만 한다).
 */

/**
 * 글 안에 섞인 보이지 않는 글자: 제어 문자(줄바꿈 · 탭 · CR 빼고) · 폭 없는 글자(U+200B~200D · U+2060~2064) · BOM.
 * 소식지 자료 검증(post-newsletter.ts)은 이 글자가 하나라도 있으면 막고, 공개 버튼 자동 검사(admin/publish-check.ts)는
 * 이 글자와 서식 문자(Cf)를 지운 글자로 금지 문구 · 개인정보 모양을 찾는다(010(U+200B)-1234-5678 · a(U+200B)@b.com 이 빠져나가지 않게, 2026-12-07 재채점 N6).
 */
export const HIDDEN_CHAR_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200d\u2060-\u2064\ufeff]/;
const STRIP_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cf}]/gu;

/**
 * 검사용 글자: 보이지 않는 글자(제어 문자 · 서식 문자 Cf — 폭 없는 글자 · BOM · soft hyphen · 방향 제어)를 지운 글자.
 * 저장하는 글은 바꾸지 않는다(검사에만 쓴다). 줄바꿈 · 탭은 그대로 둔다.
 */
export function stripHidden(text: string): string {
  return text.replace(STRIP_RE, '');
}

/** 글자 방향 제어 문자 */
const BIDI_SRC = '[\\u061C\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]';
/** 보이지 않는 글자: 공백류 + 서식 문자(Cf: 폭 0 공백 · 결합자 · BOM · soft hyphen · 방향 제어 등) + 채움 문자(한글 · 점자 빈칸) */
const INVISIBLE_SRC = '[\\s\\p{Cf}\\u115F\\u1160\\u3164\\uFFA0\\u2800]';

const bidiRe = (): RegExp => new RegExp(BIDI_SRC, 'gu');
const INVISIBLE_ALL = new RegExp(`^${INVISIBLE_SRC}*$`, 'u');
const HAS_NON_SPACE_INVISIBLE = new RegExp(`(?![\\s])${INVISIBLE_SRC}`, 'u');

/** 보이는 글자가 하나도 없으면 true(빈 글자 · 띄어쓰기만 · 폭 0 공백만 모두 포함). 글자가 아니면 true. */
export function isBlankText(value: unknown): boolean {
  return typeof value !== 'string' || INVISIBLE_ALL.test(value);
}

/** 글자 방향 제어 문자가 들어 있으면 true */
export function hasBidiControl(value: string): boolean {
  return bidiRe().test(value);
}

export const BIDI_MESSAGE = '글자 방향을 바꾸는 보이지 않는 문자가 들어 있습니다. 지우고 다시 쓰세요.';
export const INVISIBLE_ONLY_MESSAGE = '보이지 않는 글자만 있습니다.';

/**
 * 한 칸의 문제(틀 자료 검증용). 없으면 null.
 * required: 필수 칸이면 보이지 않는 글자만 있을 때 "비어 있습니다." / "보이지 않는 글자만 있습니다."
 */
export function textProblem(value: string, opts: { required?: boolean } = {}): string | null {
  if (opts.required && isBlankText(value)) return value.trim() === '' ? '비어 있습니다.' : INVISIBLE_ONLY_MESSAGE;
  if (hasBidiControl(value)) return BIDI_MESSAGE;
  return null;
}

export interface HiddenHit {
  index: number;
  /** 걸린 글자를 눈에 보이게 쓴 것(U+202E) */
  match: string;
  why: string;
}

const codeOf = (s: string) => [...s].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

/**
 * 공개 버튼 검사용: 방향 제어 문자마다 하나, 보이지 않는 글자만 든 줄마다 하나.
 * 빈 줄 · 띄어쓰기만 든 줄은 걸지 않는다(본문 문단 사이). 폭 0 공백 같은 서식 문자가 하나라도 있고 보이는 글자가 없는 줄만 건다.
 */
export function hiddenTextHits(text: string): HiddenHit[] {
  const hits: HiddenHit[] = [];
  for (const m of text.matchAll(bidiRe())) hits.push({ index: m.index, match: codeOf(m[0]), why: BIDI_MESSAGE });
  let at = 0;
  for (const line of text.split('\n')) {
    if (line && INVISIBLE_ALL.test(line) && HAS_NON_SPACE_INVISIBLE.test(line) && !hasBidiControl(line)) {
      hits.push({ index: at, match: codeOf(line.replace(/\s/g, '')), why: `${INVISIBLE_ONLY_MESSAGE} 비어 있는 칸처럼 보입니다. 지우거나 내용을 쓰세요.` });
    }
    at += line.length + 1;
  }
  return hits.sort((a, b) => a.index - b.index);
}
