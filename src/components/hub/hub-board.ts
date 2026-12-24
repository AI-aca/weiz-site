/**
 * 통합 메인 합격 실적 숫자판 칸 그리기(HubResults.astro). 빌드(set:html)와 브라우저(다시 읽은 뒤)가 이 함수 하나로 같은 HTML 을 만든다.
 * - 칸: 공용 src/lib/results.ts 의 hubBoardCells(다섯 구분 · 통합 역대 누적, 한 줄 한 번)에서 수가 0 인 구분을 뺀 것.
 *   다섯 구분 모두 보이기는 소유자 요청 2026-12-11(그 전 2026-12-08 결정은 영재학교 · 과학고 두 칸).
 * - 이름: 긴 이름(label)과 짧은 이름(short)이 다르면 둘 다 넣고 CSS 가 폭에 맞는 쪽만 보인다(1024px 미만 짧은 이름).
 * - 숫자는 formatCount(1,000 이상 천 단위 쉼표). 숫자 글자만 있는 칸(data-num)이라 숫자 세는 움직임(data-motion="stat-count")이 그대로 센다.
 * - 보이는 숫자 · 단위는 aria-hidden(움직이는 동안 중간 값이 읽히지 않게), 화면 읽기 도구는 sr-only 끝값("1,234명")을 한 번 읽는다.
 *   --num-em(countEm)은 칸 폭에 맞춰 숫자를 줄이는 CSS(common/results-board.css)가 쓴다. 칸 HTML 은 센터 숫자판과 같은 common/results-board.ts.
 */
import { hubBoardCells, type BoardCell, type ResultTotal } from '../../lib/results';
import { boardHtml, boardKey } from '../common/results-board';

// 브라우저가 다시 읽을 때 쓰는 것을 한 조각으로 받는다(HubResults.astro)
export { RESULTS_PREPARING, SCOPE_ALL, boardFitStyle, readResultTotals } from '../../lib/results';
export { shownBoardKey } from '../common/results-board';

/** 보일 칸(수가 0 인 구분 제외). 빈 배열 = "준비 중입니다" */
export function hubBoard(totals: readonly ResultTotal[]): BoardCell[] {
  return hubBoardCells(totals).filter((c) => c.n > 0);
}

/** 칸 HTML · 다시 그릴지 비교할 열쇠 — 센터 숫자판과 같은 공용 함수(common/results-board.ts, 채점 #138 R1) */
export const hubBoardHtml = boardHtml;
export const hubBoardKey = boardKey;
