/**
 * 통합 메인 합격 실적 숫자판 칸 그리기(HubResults.astro). 빌드(set:html)와 브라우저(다시 읽은 뒤)가 이 함수 하나로 같은 HTML 을 만든다.
 * - 칸: 공용 src/lib/results.ts 의 hubBoardCells(다섯 구분 · 통합 역대 누적, 한 줄 한 번)에서 수가 0 인 구분을 뺀 것.
 *   다섯 구분 모두 보이기는 소유자 요청 2026-12-11(그 전 2026-12-08 결정은 영재학교 · 과학고 두 칸).
 * - 이름: 긴 이름(label)과 짧은 이름(short)이 다르면 둘 다 넣고 CSS 가 폭에 맞는 쪽만 보인다(1024px 미만 짧은 이름).
 * - 숫자 글자만 있는 칸(data-num)이라 숫자 세는 움직임(data-motion="stat-count")이 그대로 센다.
 */
import { hubBoardCells, type BoardCell, type ResultTotal } from '../../lib/results';

// results-view.ts 의 esc 와 같다(통합 메인 스크립트가 /results/ 그리기 코드까지 받지 않게 따로 둔다).
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** 보일 칸(수가 0 인 구분 제외). 빈 배열 = "준비 중입니다" */
export function hubBoard(totals: readonly ResultTotal[]): BoardCell[] {
  return hubBoardCells(totals).filter((c) => c.n > 0);
}

/** 다시 그릴지 비교할 열쇠: 'gifted_school=6,science_hs=4' */
export function hubBoardKey(cells: readonly BoardCell[]): string {
  return cells.map((c) => `${c.category}=${c.n}`).join(',');
}

/** 칸 HTML(dl 안쪽) */
export function hubBoardHtml(cells: readonly BoardCell[]): string {
  return cells
    .map((c) => {
      const name = c.short === c.label ? esc(c.label) : `<span class="board__kl">${esc(c.label)}</span><span class="board__ks">${esc(c.short)}</span>`;
      return `<div class="board__stat" data-cat="${c.category}"><dt class="board__cat">${name}</dt><dd class="board__val"><span class="board__num" data-num>${c.n}</span><span class="board__unit">${c.unit}</span></dd></div>`;
    })
    .join('');
}
