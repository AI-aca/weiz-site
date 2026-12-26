/**
 * 품질 점수 기준 설정 — docs/18-quality-rubric.md 의 숫자를 한 곳에 둔다.
 *
 * 기준(배점·합격선·감점 단위)을 바꾸는 것은 원장님 승인 사항이다(docs/18 "원칙").
 * 점수를 맞추려고 이 파일의 값을 낮추지 않는다. 바꾸면 docs/18 의 같은 숫자도 함께 고친다.
 */

/** 합격 총점. 2026-12-05 원장님 확정(docs/18 5절). */
export const PASS_TOTAL = 95;

/** 모든 항목이 배점의 이 비율 이상이어야 합격. */
export const ITEM_MIN_RATIO = 0.7;

/** 재작업 루프 최대 횟수(코드·자동 생성 결과물 모두). */
export const MAX_REWORK = 3;

/** 점수표 가: 화면·기능 품질(100점) */
export const SHEET_A = {
  mobile: { label: '휴대폰 사용성', max: 20 },
  function: { label: '기능 정확성', max: 20 },
  design: { label: '디자인 일치', max: 20 },
  speed: { label: '속도', max: 15 },
  a11y: { label: '접근성', max: 10 },
  content: { label: '내용 정확성', max: 10 },
  code: { label: '코드 건전성', max: 5 },
};

/** 점수표 나: 자동 생성 결과물 품질(100점) */
export const SHEET_B = {
  facts: { label: '사실 일치', max: 30 },
  complete: { label: '빠짐 없음', max: 15 },
  readable: { label: '읽기 쉬움', max: 20 },
  fit: { label: '홈페이지와 어울림', max: 20 },
  rules: { label: '규정 준수', max: 15 },
};

/**
 * 속도 항목을 빼고 판정하는 경로(docs/18 2-4·5절, 2026-12-06 원장님 결정 — [확정 필요] 7 확정).
 * 측정 도구(Lighthouse)가 구조적으로 잴 수 없는 경로만 적는다: 404 응답 문서는 성능 0·LCP 없음으로 늘 측정되지 않는다.
 * 경로 이름과 응답 코드가 모두 맞아야 뺀다. 일시적 측정 실패(5회 미만·흔들림·한 번 못 잼)는 여기에 넣지 않고 지금처럼 미채점·재측정이다.
 * 뺀 경로의 총점 = 남은 항목 점수 합 ÷ 남은 항목 배점 합 × 100. 합격선(PASS_TOTAL·ITEM_MIN_RATIO·즉시 불합격 0)은 그대로.
 * 이 목록을 늘리는 것은 기준 변경이다(원장님 승인 사항).
 */
export const SPEED_EXCLUDED_ROUTES = {
  'not-found': { status: 404, reason: 'Lighthouse 가 404 응답 문서를 재지 못함(성능 0·LCP 없음)', decided: '2026-12-06 원장님' },
};

/** verify 가 재야 하는 폭(docs/09 기준 기기 폭). 이보다 적게 잰 결과는 미채점. */
export const REQUIRED_WIDTHS = [360, 390, 430, 768, 1024, 1440];

/** 판단 항목을 볼 화면 캡처 폭 */
export const REVIEW_WIDTHS = [360, 1440];

/** 세부 감점 단위(docs/18 2절의 계산식과 같다) */
export const RULES = {
  mobile: {
    overflowPerWidth: 4, // 가로 스크롤이 생긴 폭 하나당(최대 8)
    overflowMax: 8,
    tapPerElement: 1, // 터치 44px 미달 요소(폭 합쳐 서로 다른 요소) 하나당(최대 8)
    tapMax: 8,
    inputPerElement: 2, // 입력 글자 16px 미달 요소 하나당(최대 4)
    inputMax: 4,
  },
  function: {
    open: 4, // 응답 코드·섹션 id
    console: 4, // 콘솔 오류: (폭×모드) 한 칸당 -1
    links: 4, // 내부 링크 깨짐: 하나당 -1
    flows: 8, // 흐름 시험: 8 × 통과/전체
  },
  speed: {
    perf: { max: 10, zeroAt: 50, fullAt: 90 }, // Lighthouse 성능 점수(5회 가운데) → 선형
    lcp: { max: 5, fullAtMs: 2500, zeroAtMs: 4000 }, // LCP(가운데 회차) → 선형
    maxSpread: 10, // 5회 최저~최고 차이가 이보다 크면 결과를 쓰지 않음(미채점, 다시 잼)
  },
  a11y: {
    axePerRule: 3, // axe 위반 규칙(서로 다른 id) 하나당
    reducedPerWidth: 2, // 동작 줄이기에서 숨은 채 남는 요소가 있는 폭 하나당(최대 4)
    reducedMax: 4,
    animationPerWidth: 1, // 3초 넘게 끝나지 않는 애니메이션이 있는 폭 하나당(최대 2)
    animationMax: 2,
  },
  content: {
    banned: 2, // 금지 문구 0건이면 2, 1건 이상이면 0
    placeholders: [
      // 자리표시 개수 → 점수(위에서부터 처음 맞는 줄)
      { upTo: 0, points: 2 },
      { upTo: 5, points: 1 },
      { upTo: Infinity, points: 0 },
    ],
  },
  code: {
    checks: ['check-types', 'check-style', 'check-lint', 'check-rules', 'check-selftest'],
    perCheck: 0.6,
  },
};

/** 판단 항목 점검 목록(검수 결과 파일의 키). 배점은 항목마다 고정이다. */
export const REVIEW_ITEMS = {
  design: {
    J1: { points: 2, label: '여백 단계(섹션 위아래 휴대폰 48·PC 88px, 좌우 여백이 토큰과 같음)' },
    J2: { points: 2, label: '이미지 톤(정물만, 사람 그림·교실·스톡 없음, 남색 구역 안 사진은 첫 화면 사진 카드뿐)' },
    J3: { points: 2, label: '구성과 길(섹션 순서·칸 배치가 docs/03·04·05 와 같음, 방문자 화면은 구조 원칙 ①~⑤)' },
    J4: { points: 2, label: '컴포넌트 규격(헤더·골드 알약 단추·입력칸·하단 바 2칸·공지 카드가 docs/03 규격과 같음)' },
    J5: { points: 2, label: '캡처 상태(360·1440 에서 겹침·잘림·빈 상자·깨진 이미지 없음)' },
  },
  content: {
    J6: { points: 2, label: '오탈자·조사·띄어쓰기 오류 0건' },
    J7: { points: 2, label: '문서(docs/04·05·06·16·19 등)와 다른 문구·근거 없는 문구 0건' },
    J8: { points: 2, label: '숫자·날짜·이름·실적에 출처가 있음(실적 숫자 각주는 보지 않음, 소유자 결정 2026-12-08)' },
  },
  code: {
    J9: { points: 1, label: '중복 없음(같은 일을 하는 코드가 다른 파일에 복사돼 있지 않음)' },
    J10: { points: 1, label: '땜질 없음(검사 끄기 주석·!important 우회·임시 하드코딩 없음)' },
  },
};

/** 사이트 전체에 걸린 즉시 불합격 중 사람이 증거를 붙여 확인하는 것(검수 결과 파일 site 칸) */
export const SITE_REVIEW_ITEMS = {
  F3: '권한 없는 사람이 남의 센터 글을 고치거나 볼 수 있음',
};
