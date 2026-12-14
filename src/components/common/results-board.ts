/**
 * 합격 실적 숫자판 칸 HTML(<dl class="board__stats"> 안) — 통합 메인(HubResults)과 센터 메인(CenterResults)이 같은 함수로 그린다
 * (채점 #138 R1: 통합 꼴이 기준). 빌드(set:html)와 브라우저 다시 그림이 이 함수 하나다. DOM 이 없는 순수 함수. 모양은 results-board.css.
 * - 이름: 긴 이름(label)과 짧은 이름(short)이 다르면 둘 다 넣고 CSS 가 1024px 미만은 짧은 이름만 보인다(보이는 쪽만 화면 읽기도 읽음).
 * - 숫자는 formatCount(1,000 이상 천 단위 쉼표). 숫자 글자만 있는 칸(data-num)이라 숫자 세는 움직임(data-motion="stat-count")이 그대로 센다.
 * - 보이는 숫자 · 단위는 aria-hidden(움직이는 동안 중간 값이 읽히지 않게), 화면 읽기 도구는 sr-only 끝값("1,234명")을 한 번 읽는다.
 *   --num-em(countEm)은 칸 폭에 맞춰 숫자를 줄이는 CSS 가 쓴다.
 */
import { countEm, formatCount, type BoardCell } from '../../lib/results.ts';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** 칸 HTML(dl 안쪽). data-cat(구분 코드)으로 CSS 가 영재학교 · 과학고 칸을 남색으로 강조한다 */
export function boardHtml(cells: readonly BoardCell[]): string {
  return cells
    .map((c) => {
      const name = c.short && c.short !== c.label ? `<span class="board__kl">${esc(c.label)}</span><span class="board__ks">${esc(c.short)}</span>` : esc(c.label);
      const text = formatCount(c.n);
      return `<div class="board__stat" data-cat="${c.category}"><dt class="board__cat">${name}</dt><dd class="board__val"><span class="board__fig" aria-hidden="true" style="--num-em: ${countEm(text)}"><span class="board__num" data-num>${text}</span><span class="board__unit">${esc(c.unit)}</span></span><span class="sr-only">${text}${esc(c.unit)}</span></dd></div>`;
    })
    .join('');
}

/** 다시 그릴지 비교할 열쇠: 'gifted_school=6,science_hs=1,234'(화면 숫자 글자와 같은 꼴) */
export function boardKey(cells: readonly BoardCell[]): string {
  return cells.map((c) => `${c.category}=${formatCount(c.n)}`).join(',');
}

/** 지금 그려진 판의 열쇠(boardKey 와 같은 꼴) — 같으면 다시 그리지 않아 숫자 세는 움직임이 끊기지 않게 */
export function shownBoardKey(board: ParentNode): string {
  return [...board.querySelectorAll<HTMLElement>('[data-cat]')]
    .map((el) => `${el.dataset.cat}=${el.querySelector('[data-num]')?.textContent?.trim() ?? ''}`)
    .join(',');
}
