/**
 * 내신분석 글의 말끝 검사(원장님 결정 2026-12-29 "해요 말고 ~니다. ~입니다 체") — 사람이 쓴 칸의 문장이 합니다체로 끝나는지만 본다. 순수 모듈(import 없음).
 * 쓰는 곳: W-HUB 수신 함수(supabase/functions/whub-ingest/polish.ts — _shared 복사본)와 원장님 확인 화면(admin/review-warnings.ts)이 같은 판정을 쓴다.
 *
 * 문장 나누기: 줄바꿈, 마침표 · 물음표 · 느낌표 뒤. 줄 머리의 목록 기호 · 번호는 뗀다. 한글이 없는 조각("25." · "x+1")과 쌍점으로 끝나는 줄("유의할 점:")은 보지 않는다.
 * 합니다체로 보는 끝: ㅂ 받침 + 니다 · 니까(~습니다 · ~입니다 · ~됩니다 · ~합니까), 부탁 "~주세요" · "~십시오". 끝의 문장 부호 · 따옴표 · 괄호 덧말은 떼고 본다.
 * 그 밖의 끝(~음 · ~임 · ~함 · 명사 · 해요체 · 반말)은 모두 "합니다체 아님"이다.
 */

const LIST_MARK = /^(?:[-*•·]\s+|\d{1,3}[.)]\s+|[가-하][.)]\s+|[①-⑳]\s*)/u;
const SENTENCE_BREAK = /(?<=[.!?。…])\s+|(?<=[가-힣)\]"'”’][.!?。])(?=[가-힣])/u;
const HANGUL = /[가-힣]/u;

/** 한 줄을 문장으로 나눈다(보지 않는 조각도 그대로 둔다 — 받은 글과 다듬은 글을 짝지어 견줄 때) */
export const sentencePieces = (line: string): string[] =>
  line
    .trim()
    .split(SENTENCE_BREAK)
    .map((s) => s.trim())
    .filter(Boolean);

/** 글을 문장으로(보지 않는 조각은 뺀다) */
export function proseSentences(text: string): string[] {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .flatMap((line) => line.trim().replace(LIST_MARK, '').split(SENTENCE_BREAK))
    .map((s) => s.trim())
    .filter((s) => HANGUL.test(s) && !/[:：]$/u.test(s));
}

/** 끝의 문장 부호 · 따옴표 · 괄호 덧말("(13번)")을 뗀 글자 */
function bareEnd(sentence: string): string {
  let t = sentence;
  for (;;) {
    t = t.replace(/[^\p{L}\p{N})）]+$/u, '');
    const m = /^(.*[가-힣].*?)\s*[(（][^()（）]*[)）]$/u.exec(t);
    if (!m) return t.replace(/[^\p{L}\p{N}]+$/u, '');
    t = m[1];
  }
}

/** 받침이 ㅂ 인 글자(습 · 입 · 합 · 됩)인가 — "아니다" · "다니다" · "하니까"를 합니다체로 보지 않게 */
const bieupFinal = (c: string | undefined): boolean => {
  const code = (c ?? '').charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 && code % 28 === 17;
};

/** 합니다체로 끝나는 문장인가 */
export function isFormalSentence(sentence: string): boolean {
  const t = bareEnd(sentence.normalize('NFC').trim());
  if (/(?:주세요|십시오)$/u.test(t)) return true;
  return /니[다까]$/u.test(t) && bieupFinal(t[t.length - 3]);
}

/** 합니다체가 아닌 문장들 */
export const informalSentences = (text: string): string[] => proseSentences(text).filter((s) => !isFormalSentence(s));

/** 난이도 칸이 문장인가: "중상" · "보통" · "상위 난이도 40%" 는 아니고 "중상 정도임" · "평이했습니다." 는 문장 */
export const isSentenceLike = (text: string): boolean => /[가-힣][.!?]$/u.test(text.trim()) || /\s.*(?:임|음|함|됨|움|다|요|죠)$/u.test(text.trim());

/**
 * 내신분석 글 본문(whub-ingest render.ts 꼴 · 손으로 쓴 글)에서 합니다체가 아닌 문장. 문단은 모두, 목록은 "학습 전략" 아래만 본다
 * (다른 목록은 "총 문항 수: 25문항"처럼 값이다). "- 난이도: …" 는 문장일 때만. 표 · 소제목 · 접는 표 · 사진 줄은 보지 않는다.
 */
export function examInformal(body: string): string[] {
  const out: string[] = [];
  let heading = '';
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const h = /^#{1,3}\s+(.+)$/.exec(line);
    if (h) heading = h[1].trim();
    if (!line || h || /^(?:\||:::|!\[|\[이미지)/.test(line)) continue;
    const item = /^(?:[-*]|\d+[.)])\s+(.+)$/.exec(line);
    if (item) {
      const level = /^난이도:\s*(.+)$/.exec(item[1]);
      if (heading === '학습 전략') out.push(...informalSentences(item[1]));
      else if (level && isSentenceLike(level[1])) out.push(...informalSentences(level[1]));
      continue;
    }
    out.push(...informalSentences(line));
  }
  return out;
}
