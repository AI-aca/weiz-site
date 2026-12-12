/**
 * 없앤 기능 낱말 검사(removed-features) — 원장님 결정으로 없앤 기능이 문서 · 코드 · 화면에 "있는 기능"처럼 남지 않게 한다.
 * PR #105 채점에서 HANDOFF.md · docs/13 에 남은 낱말을 사람이 찾아냈던 것을 기계로 옮겼다.
 *
 * 낱말(TERMS)과 보는 곳:
 *   카카오톡 상담 · 채널(2026-12-12 "카카오톡은 안써요") · 수강신청 · 수강후기(2026-11-30) → 문서 · 코드 문자열 · 빌드된 화면
 *   시간표 · 내신분석 칸/메뉴/목록(2026-11-30)                                          → 문서만
 *     (코드의 "시간표"는 소식지 표 · AI 문장 검사 낱말 등 정상 내용이고, "내신분석"은 지금 센터 이야기 분류 이름이다)
 * 오탐을 막는 것:
 *   - 같은 줄에 없앴다는 기록(쓰지 않음 · 없앰 · 삭제 · 금지 · 사용하지 않음 · 남아 있음 · 대신 · ~~취소선~~ 등)이 있으면 통과
 *   - "카카오맵" · "카카오톡 공유 미리보기" · "카카오톡 인앱 브라우저"는 낱말에 들지 않는다(지금 쓰는 것)
 *   - 코드는 주석을 지우고 문자열 · 마크업만 본다(지운 까닭을 적은 주석은 남겨도 됨)
 *   - 시험 파일(__tests__ · tests · .test. · .e2e.)은 "없음"을 확인하는 곳이라 보지 않는다
 *   - 남의 사이트를 적은 참고 문서(docs/15 · docs/16), DB 문서(docs/07 은 표가 남아 있어 문서에 남긴다 — 줄마다 표시),
 *     옛 채점 기록(docs/quality), 이 검사 자신(scripts/check)은 보지 않는다
 * 순수 함수다(자가 시험: scripts/check/selftest.mjs). 규칙 묶음(rules.mjs)과 커밋 전 검사(pre-commit-check.mjs)가 같이 쓴다.
 */

/** @typedef {{ line: number, message: string }} Finding */

/** @type {{ id: string, re: RegExp, decided: string, where: ('docs' | 'code' | 'dist')[] }[]} */
export const TERMS = [
  { id: '카카오톡 상담 · 채널', re: /카카오\s?톡\s?(?:상담|채널|문의)|카톡\s?(?:상담|채널|문의)|카카오\s?채널/g, decided: '원장님 결정 2026-12-12 "카카오톡은 안써요"', where: ['docs', 'code', 'dist'] },
  { id: '수강신청', re: /수강\s?신청/g, decided: '원장님 결정 2026-11-30: 진단 후 운영실이 반 배정', where: ['docs', 'code', 'dist'] },
  { id: '수강후기', re: /수강\s?후기/g, decided: '원장님 결정 2026-11-30', where: ['docs', 'code', 'dist'] },
  { id: '시간표', re: /시간표/g, decided: '원장님 결정 2026-11-30', where: ['docs'] },
  { id: '내신분석 칸', re: /내신\s?분석\s?(?:칸|메뉴|목록|페이지|화면|탭|게시판)/g, decided: '원장님 결정 2026-11-30: 센터 이야기 분류 하나로 씀', where: ['docs'] },
];

/** 같은 줄에 이 말이 있으면 "없앴다는 기록"으로 보고 통과시킨다 */
export const REMOVED_CONTEXT = /쓰지\s?않|안\s?써|않는다|없앴|없앰|없애|없앤|없다|없음|없고|없는|지웠|지움|지운|삭제|제거|뺐|빼고|빼서|금지|사용하지\s?않|사용\s?안|받지\s?않|남아\s?있|남김|남겨|대신|옛\s|이전|~~/;

/** 남의 사이트 참고 · 옛 기록이라 보지 않는 문서 */
const SKIP_DOCS = new Set(['docs/15-references-and-competitors.md', 'docs/16-hq-reference.md']);
const TEST_PATH = /(^|\/)(__tests__|tests)\/|\.test\.|\.e2e\./;
const CODE_EXT = /\.(astro|ts|tsx|js|mjs|cjs|json)$/;

/** @returns {'docs' | 'code' | 'dist' | null} */
export function removedFeaturesKind(rel) {
  if (rel === 'HANDOFF.md' || rel === 'AGENTS.md') return 'docs';
  if (/^docs\/[^/]+\.md$/.test(rel)) return SKIP_DOCS.has(rel) ? null : 'docs';
  if (rel.startsWith('dist/')) return /\.html$/.test(rel) ? 'dist' : null;
  if (TEST_PATH.test(rel) || !CODE_EXT.test(rel)) return null;
  if (rel.startsWith('src/')) return 'code';
  if (rel.startsWith('scripts/') && !rel.startsWith('scripts/check/')) return 'code';
  return null;
}

export const isRemovedFeaturesTarget = (rel) => removedFeaturesKind(rel) !== null;

/** 줄 번호가 유지되도록 맞은 구간을 공백으로 바꾼다 */
const blankOut = (s) => s.replace(/[^\n]/g, ' ');

/** 코드에서 주석을 지운다(문자열 · 마크업은 남김). https:// 같은 주소의 // 는 주석으로 보지 않는다. */
export function stripComments(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, blankOut)
    .replace(/\/\*[\s\S]*?\*\//g, blankOut)
    .replace(/(^|[^:\\'"`\w/])(\/\/[^\n]*)/g, (_m, pre, c) => pre + blankOut(c));
}

/** 빌드된 HTML 에서 방문자가 읽는 글자만 남긴다(script · style · 태그 지움, 줄은 유지) */
function visibleHtml(text) {
  return text
    .replace(/<script\b[\s\S]*?<\/script>/gi, blankOut)
    .replace(/<style\b[\s\S]*?<\/style>/gi, blankOut)
    .replace(/<!--[\s\S]*?-->/g, blankOut)
    .replace(/<[^>]*>/g, blankOut);
}

/**
 * @param {string} rel 저장소 기준 경로
 * @param {string} text 파일 내용
 * @returns {Finding[]}
 */
export function checkRemovedFeatures(rel, text) {
  const kind = removedFeaturesKind(rel);
  if (!kind) return [];
  const body = kind === 'code' ? stripComments(text) : kind === 'dist' ? visibleHtml(text) : text;
  /** @type {Finding[]} */
  const out = [];
  body.split('\n').forEach((line, i) => {
    for (const t of TERMS) {
      if (!t.where.includes(kind)) continue;
      t.re.lastIndex = 0;
      const m = t.re.exec(line);
      if (!m) continue;
      // 기록 표시는 주석을 지운 줄에서 본다: 코드 문자열 옆 주석에 "쓰지 않음"을 적어도 문자열(화면 글자)은 그대로 남기 때문
      if (REMOVED_CONTEXT.test(line)) continue;
      out.push({
        line: i + 1,
        message: `없앤 기능 낱말 "${m[0]}"(${t.id} — ${t.decided})이 있는 기능처럼 남아 있습니다. 지우거나 지금 기능으로 고치세요. 결정 기록으로 남길 줄이면 같은 줄에 "쓰지 않음" · "없앰" · "삭제" 처럼 없앴다는 말을 함께 적으세요.`,
      });
    }
  });
  return out;
}
