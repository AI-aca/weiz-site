/**
 * 센터 페이지 합격 실적 칸(#results)의 숫자판 — 빌드(CenterResults.astro, set:html)와 브라우저 다시 조회가 이 파일의 함수 하나로
 * 같은 HTML 을 만든다(그리는 코드 한 곳). DOM 이 없는 순수 함수(tests/results-view.test.ts 가 시험).
 *
 * 총괄 결정(2026-12-08, 계획서 Rs9Kd4Wm7Qx2Lp6 1-H 원안): 센터 페이지에는 그 센터 숫자판 + "실적 전체 보기"(/{센터}/results/)만.
 * 학생별 줄 · 기간 버튼은 그 화면이 맡는다.
 * - 숫자: 합계 보기에서 그 센터가 center_ids 에 든 공개 줄(centerBoardCells), 역대 누적. 줄이 없는 구분은 칸을 그리지 않는다.
 * - 표가 없거나(운영 DB 적용 전) 읽지 못했거나 공개 줄이 0이면 준비 중(링크도 그리지 않음).
 */
import { centerBoardCells, type BoardCell, type ResultTotal, type ResultsLoad } from '../../../lib/results.ts';

/** 숫자판에 그릴 칸(0 인 구분은 뺌). 빈 배열이면 준비 중 */
export function centerBoard(load: ResultsLoad<ResultTotal[]>, centerId: string): BoardCell[] {
  if (!load.ok) return [];
  return centerBoardCells(load.data, centerId).filter((c) => c.n > 0);
}

/** 숫자판 칸 HTML — 통합 메인 숫자판과 같은 공용 함수(common/results-board.ts, 채점 #138 R1: 통합 꼴이 기준) */
export { boardHtml, boardKey, shownBoardKey } from '../../common/results-board.ts';

// 브라우저가 다시 조회할 때 쓰는 것을 한 조각으로 받는다(CenterResults.astro — 첫 화면 JS 예산)
export { RESULTS_PREPARING, boardFitStyle, readResultTotals } from '../../../lib/results.ts';

/** 그 센터 실적 전체 보기 주소 — 센터 머리 · 메뉴 안에서 그 센터 줄만 보인다(pages/[center]/results) */
export function resultsHref(centerId: string): string {
  return `/${encodeURIComponent(centerId)}/results/`;
}
