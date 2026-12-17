/**
 * 금지 문구 목록 — 한 곳에 둔다(설계안 기술 부록 T9).
 * 쓰는 곳: 배포 검사(scripts/check/rules.mjs 의 banned-phrases, npm run check · 빌드 결과 검사),
 *          품질 채점(scripts/quality/post-score.mjs · static-probe.mjs, rules.mjs 를 거쳐),
 *          관리자 화면의 공개 버튼 자동 검사(src/lib/admin/publish-check.ts).
 * 목록을 바꾸면 위 세 곳이 함께 바뀐다. 바꿀 때는 scripts/check/selftest.mjs 에 통과·실패 예시를 넣는다.
 *
 * 문구는 글자 코드로 적어 실행할 때 만든다. 정규식·문자열로 적으면(유니코드 이스케이프 포함) 빌드 때 글자로 풀려
 * 관리자 번들(dist/_astro/*.js)에 금지 문구가 그대로 나오고, 빌드 결과 검사(banned-phrases)가 그 번들을 막는다.
 * 같은 이유로 이 파일은 banned-phrases 검사에서 뺀다(rules.mjs).
 */

export interface BannedPhrase {
  /** g 깃발 정규식. 쓰기 전에 lastIndex 를 0 으로 되돌린다. */
  re: RegExp;
  /**
   * 왜 금지인지 + 무엇으로 고칠지. 관리자 화면(공개 버튼 자동 검사 · AI 글 검사 · 자료로 만들기)에 그대로 보이므로
   * 선생님이 읽을 말만 쓴다 — 개발용 파일 경로 · 문서 번호 · 옛 역할 이름(원장님 · 운영실 · 실장)은 넣지 않는다(검사 admin-role-names).
   */
  why: string;
  /**
   * 규칙 이름. 검사 프로그램(scripts/check/rules.mjs BANNED_DEV_NOTE)이 이 이름으로 개발자용 글(근거 문서 · 규칙 파일 경로)을 덧붙인다 —
   * 그 글은 브라우저 번들에 실리지 않게 이 파일에 두지 않는다.
   */
  id: 'removed' | 'exaggeration' | 'superlative';
}

/** 띄어쓰기를 몇 칸이든(0칸 포함) 허용하는 정규식 */
export const flexible = (s: string): RegExp => new RegExp(s.split('').map((ch) => (ch === ' ' ? '\\s*' : ch)).join(''), 'g');

/** 글자 코드 → 낱말 */
const w = (...codes: number[]): string => String.fromCharCode(...codes);

// 이전 시안에서 삭제된 문구 두 개(docs/11 6절): "상담은 원장이 직…" · "원장이 매 학기 직접 반을 편…"
const REMOVED_1 = [w(0xc0c1, 0xb2f4, 0xc740), w(0xc6d0, 0xc7a5, 0xc774), w(0xc9c1, 0xc811), w(0xd569, 0xb2c8, 0xb2e4)].join(' ');
const REMOVED_2 = [
  w(0xc6d0, 0xc7a5, 0xc774),
  w(0xb9e4),
  w(0xd559, 0xae30),
  w(0xc9c1, 0xc811),
  w(0xbc18, 0xc744),
  w(0xd3b8, 0xc131, 0xd569, 0xb2c8, 0xb2e4),
].join(' ');
// 과장 형용사 세 개(최강 · 압도적 · 독보적 — 낱말은 코드로)
const EXAGGERATION = [w(0xcd5c, 0xac15), w(0xc555, 0xb3c4, 0xc801), w(0xb3c5, 0xbcf4, 0xc801)];
// 비교·최상급: 숫자 뒤가 아닌 "1(위)", 최(다) · 최(고)
const RANK = `(?<![0-9])1${w(0xc704)}`;
const SUPERLATIVE = [w(0xcd5c, 0xb2e4), w(0xcd5c, 0xace0)];

export const BANNED_PHRASES: readonly BannedPhrase[] = [
  {
    re: flexible(REMOVED_1),
    why: '이전 시안에서 삭제된 문구입니다(사실 확인 안 됨). [자리표시]로 두고 총괄 관리자에게 확정 문구를 받으세요.',
    id: 'removed',
  },
  {
    re: flexible(REMOVED_2),
    why: '이전 시안에서 삭제된 문구입니다(사실 확인 안 됨). [자리표시]로 두고 총괄 관리자에게 확정 문구를 받으세요.',
    id: 'removed',
  },
  {
    re: new RegExp(EXAGGERATION.join('|'), 'g'),
    why: '과장 형용사는 쓰지 않습니다(학원법 과대광고 위험). 사실을 담은 짧은 문장으로 바꾸세요.',
    id: 'exaggeration',
  },
  {
    re: new RegExp([RANK, ...SUPERLATIVE].join('|'), 'g'),
    why: '비교·최상급 표현은 객관적 근거 없이 쓸 수 없습니다(학원법 제17조 과대광고). 표현을 빼거나, 근거 자료가 있으면 총괄 관리자에게 확인을 받으세요.',
    id: 'superlative',
  },
];

export interface BannedHit {
  /** 걸린 글자 */
  match: string;
  /** 글 안의 위치 */
  index: number;
  why: string;
}

/** 글에서 금지 문구를 모두 찾는다(위치 순서가 아니라 목록 순서). */
export function findBanned(text: string): BannedHit[] {
  const out: BannedHit[] = [];
  for (const phrase of BANNED_PHRASES) {
    phrase.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = phrase.re.exec(text))) out.push({ match: m[0], index: m.index, why: phrase.why });
  }
  return out;
}
