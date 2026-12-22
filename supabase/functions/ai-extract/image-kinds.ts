/**
 * 그림 갈래(원장님 요구 2026-12-22 "문장 중심 사진(이미지)이면 문장으로 올려야"). 순수 모듈.
 *
 * 붙인 사진 · 캡처(image/*) 한 장마다 AI 가 같은 응답 안에서 갈래를 적는다(부르기를 더하지 않는다 — prompt.ts RESPONSE_SCHEMA images):
 *   text   포스터 · 안내문 캡처 · 표 사진처럼 글자가 중심인 그림 — 글자는 칸 · 요점 · 표로 옮기고 사진으로 넣지 않는다(화면이 사진 후보에서 기본으로 뺀다)
 *   photo  수업 · 교구 · 실험 · 교실 · 사람 사진처럼 글자가 중심이 아닌 그림 — 사진 후보(사람은 화면이 얼굴 가리기를 거친다)
 * 응답 image_kinds 는 요청 files 차례 그대로 한 칸씩: 사진은 'text' | 'photo' | null(AI 가 적지 않음 · 틀린 값), PDF 는 null.
 * 화면은 null 이면 "이 그림을 글로 옮기겠습니까, 사진으로 넣겠습니까?"로 묻는다.
 */

export const IMAGE_KINDS = ['text', 'photo'] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

const isImage = (mime: string) => mime.startsWith('image/');

/**
 * AI 응답의 images([{ n, kind }] — n 은 요청 files 차례 1부터)를 files 차례 목록으로. 같은 n 이 여럿이면 처음 것,
 * 범위 밖 · 정수 아님 · PDF 자리 · 모르는 갈래는 버린다.
 */
export function readImageKinds(raw: unknown, mimes: readonly string[]): (ImageKind | null)[] {
  const out: (ImageKind | null)[] = mimes.map(() => null);
  if (!Array.isArray(raw)) return out;
  const seen = new Set<number>();
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const { n, kind } = x as { n?: unknown; kind?: unknown };
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > mimes.length || seen.has(n)) continue;
    if (!isImage(mimes[n - 1]) || !(IMAGE_KINDS as readonly unknown[]).includes(kind)) continue;
    seen.add(n);
    out[n - 1] = kind as ImageKind;
  }
  return out;
}
