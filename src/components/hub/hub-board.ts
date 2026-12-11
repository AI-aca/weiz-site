/**
 * 통합 메인 합격 실적 숫자판 칸 그리기(HubResults.astro). 빌드(set:html)와 브라우저(다시 읽은 뒤)가 이 함수 하나로 같은 HTML 을 만든다.
 * - 칸: 공용 src/lib/results.ts 의 hubBoardCells(다섯 구분 · 통합 역대 누적, 한 줄 한 번)에서 수가 0 인 구분을 뺀 것.
 *   다섯 구분 모두 보이기는 소유자 요청 2026-12-11(그 전 2026-12-08 결정은 영재학교 · 과학고 두 칸).
 * - 이름: 긴 이름(label)과 짧은 이름(short)이 다르면 둘 다 넣고 CSS 가 폭에 맞는 쪽만 보인다(1024px 미만 짧은 이름).
 * - 숫자는 formatCount(1,000 이상 천 단위 쉼표). 숫자 글자만 있는 칸(data-num)이라 숫자 세는 움직임(data-motion="stat-count")이 그대로 센다.
 * - 보이는 숫자 · 단위는 aria-hidden(움직이는 동안 중간 값이 읽히지 않게), 화면 읽기 도구는 sr-only 끝값("1,234명")을 한 번 읽는다.
 *   --num-em(countEm)은 칸 폭에 맞춰 숫자를 줄이는 CSS(HubResults.astro)가 쓴다.
 */
import { countEm, formatCount, hubBoardCells, type BoardCell, type ResultTotal } from '../../lib/results';

// results-view.ts 의 esc 와 같다(통합 메인 스크립트가 /results/ 그리기 코드까지 받지 않게 따로 둔다).
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** 보일 칸(수가 0 인 구분 제외). 빈 배열 = "준비 중입니다" */
export function hubBoard(totals: readonly ResultTotal[]): BoardCell[] {
  return hubBoardCells(totals).filter((c) => c.n > 0);
}

/** 다시 그릴지 비교할 열쇠: 'gifted_school=6,science_hs=1,234'(화면 숫자 글자와 같은 꼴) */
export function hubBoardKey(cells: readonly BoardCell[]): string {
  return cells.map((c) => `${c.category}=${formatCount(c.n)}`).join(',');
}

/** 칸 HTML(dl 안쪽) */
export function hubBoardHtml(cells: readonly BoardCell[]): string {
  return cells
    .map((c) => {
      const name = c.short === c.label ? esc(c.label) : `<span class="board__kl">${esc(c.label)}</span><span class="board__ks">${esc(c.short)}</span>`;
      const text = formatCount(c.n);
      return `<div class="board__stat" data-cat="${c.category}"><dt class="board__cat">${name}</dt><dd class="board__val"><span class="board__fig" aria-hidden="true" style="--num-em: ${countEm(text)}"><span class="board__num" data-num>${text}</span><span class="board__unit">${c.unit}</span></span><span class="sr-only">${text}${c.unit}</span></dd></div>`;
    })
    .join('');
}
