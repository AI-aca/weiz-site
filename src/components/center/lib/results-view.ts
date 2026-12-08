/**
 * 센터 페이지 합격 실적 칸(#results)의 숫자판 — 빌드(CenterResults.astro, set:html)와 브라우저 다시 조회가 이 파일의 함수 하나로
 * 같은 HTML 을 만든다(그리는 코드 한 곳). DOM 이 없는 순수 함수(tests/results-view.test.ts 가 시험).
 *
 * 총괄 결정(2026-12-08, 계획서 Rs9Kd4Wm7Qx2Lp6 1-H 원안): 센터 페이지에는 그 센터 숫자판 + "실적 전체 보기"(/results/?center=…)만.
 * 학생별 줄 · 기간 버튼은 /results/ 가 맡는다.
 * - 숫자: 합계 보기에서 그 센터가 center_ids 에 든 공개 줄(centerBoardCells), 역대 누적. 줄이 없는 구분은 칸을 그리지 않는다.
 * - 표가 없거나(운영 DB 적용 전) 읽지 못했거나 공개 줄이 0이면 준비 중(링크도 그리지 않음).
 */
import { centerBoardCells, type BoardCell, type ResultTotal, type ResultsLoad } from '../../../lib/results.ts';

/** 숫자판에 그릴 칸(0 인 구분은 뺌). 빈 배열이면 준비 중 */
export function centerBoard(load: ResultsLoad<ResultTotal[]>, centerId: string): BoardCell[] {
  if (!load.ok) return [];
  return centerBoardCells(load.data, centerId).filter((c) => c.n > 0);
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** 숫자판 칸 HTML(<dl> 안). 구분 이름 · 단위는 공용 CATEGORY_INFO 글자 */
export function boardHtml(cells: readonly BoardCell[]): string {
  return cells
    .map(
      (c) =>
        `<div class="cres__cell"><dt class="cres__label">${esc(c.label)}</dt><dd class="cres__num"><span class="cres__v">${c.n}</span><span class="cres__u">${esc(c.unit)}</span></dd></div>`,
    )
    .join('');
}

/** 그 센터 실적 전체 보기 주소(/results/ 가 그 센터 줄만 보여 준다) */
export function resultsHref(centerId: string): string {
  return `/results/?center=${encodeURIComponent(centerId)}`;
}
