/**
 * 금지 문구 목록 — 한 곳에 둔다(설계안 기술 부록 T9).
 * 쓰는 곳: 배포 검사(scripts/check/rules.mjs 의 banned-phrases, npm run check · 빌드 결과 검사),
 *          품질 채점(scripts/quality/post-score.mjs · static-probe.mjs, rules.mjs 를 거쳐),
 *          관리자 화면의 공개 버튼 자동 검사(src/lib/admin/publish-check.ts).
 * 목록을 바꾸면 위 세 곳이 함께 바뀐다. 바꿀 때는 scripts/check/selftest.mjs 에 통과·실패 예시를 넣는다.
 *
 * 이 파일은 금지 문구 그 자체를 담고 있어서 banned-phrases 검사에서 뺀다(rules.mjs). 문구는 \u 이스케이프로 적어
 * 빌드 결과(dist)의 관리자 번들에 금지 문구 글자가 그대로 나오지 않게 한다(빌드 결과 검사가 걸리지 않게).
 */

export interface BannedPhrase {
  /** g 깃발 정규식. 쓰기 전에 lastIndex 를 0 으로 되돌린다. */
  re: RegExp;
  /** 왜 금지인지 + 무엇으로 고칠지 */
  why: string;
}

/** 띄어쓰기를 몇 칸이든(0칸 포함) 허용하는 정규식 */
export const flexible = (s: string): RegExp => new RegExp(s.split('').map((ch) => (ch === ' ' ? '\\s*' : ch)).join(''), 'g');

// 이전 시안에서 삭제된 문구 두 개(docs/11 6절). "상담은 원장이 직접 합니다" · "원장이 매 학기 직접 반을 편성합니다"
const REMOVED_1 = '상담은 원장이 직접 합니다';
const REMOVED_2 = '원장이 매 학기 직접 반을 편성합니다';

export const BANNED_PHRASES: readonly BannedPhrase[] = [
  {
    re: flexible(REMOVED_1),
    why: '이전 시안에서 삭제된 문구입니다(docs/11 6절, 사실 확인 안 됨). [자리표시]로 두고 원장님 확정 문구를 받으세요.',
  },
  {
    re: flexible(REMOVED_2),
    why: '이전 시안에서 삭제된 문구입니다(docs/11 6절, 사실 확인 안 됨). [자리표시]로 두고 원장님 확정 문구를 받으세요.',
  },
  {
    // 과장 형용사 세 개
    re: /최강|압도적|독보적/g,
    why: '과장 형용사는 쓰지 않습니다(docs/11 6절, 학원법 과대광고 위험). 사실을 담은 짧은 문장으로 바꾸세요.',
  },
  {
    // 비교·최상급: 숫자 뒤가 아닌 "1위", "최다", "최고"
    re: /(?<![0-9])1위|최다|최고/g,
    why: '비교·최상급 표현은 객관적 근거 없이 쓸 수 없습니다(docs/11 4절, 학원법 제17조 과대광고). 표현을 빼거나, 근거 자료가 있으면 원장님 확인을 받은 뒤 이 규칙(src/lib/content-rules.ts)을 고치는 PR 로 예외를 등록하세요.',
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
