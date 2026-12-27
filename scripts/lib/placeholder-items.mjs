/**
 * 한 쪽(HTML)에 남은 [자리표시]만 고른다 — npm run placeholders 와 품질 채점(M2)이 같이 쓴다.
 * 자리표시가 아닌 대괄호: 글 안 개념 상자의 표시 [참고](src/lib/post-concept.ts), 가짜 글 빌드에서는 시험 자료 표시도(docs/18 1절 5).
 */
import { extractBrackets } from '../check/leftovers.mjs';

const CONTENT_MARKS = new Set(['[참고]']);
const TEST_MARKS = new Set(['[가짜]', '[시험]', '[샘플]']);

/** @param {string} html @param {{ fake?: boolean }} [opt] fake: 가짜 글 빌드에서 뽑은 쪽 */
export const placeholderItems = (html, { fake = false } = {}) => extractBrackets(html).filter((s) => !CONTENT_MARKS.has(s) && !(fake && TEST_MARKS.has(s)));
