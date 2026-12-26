/**
 * 글자는 그대로 두고 어색한 줄바꿈만 막는다(사이트 전체 채점 2026-12-27 — "올림피아드 / UP" · "와이즈만 / 송도센터입니다" · 줄 끝이나 첫머리의 "·").
 * 한 줄에 함께 있어야 할 말을 .nb(global.css, inline-block)로 감싼다. 칸보다 길면 그 안에서 보통처럼 꺾인다. 글자 · 빈칸은 하나도 바뀌지 않는다.
 */
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nb = (s: string): string => `<span class="nb">${esc(s)}</span>`;

/** "가 · 나 다 · 라" 목록: 이름 가운데에서 꺾이지 않고 "·" 는 앞 이름에 붙는다 */
export const dotList = (text: string): string =>
  text
    .split(' · ')
    .map((p, i, all) => nb(i < all.length - 1 ? `${p} ·` : p))
    .join(' ');

/** 이 말들(text 안에 있는 것만)이 줄 가운데서 갈라지지 않게 */
export function keepTogether(text: string, ...words: readonly (string | RegExp)[]): string {
  let out = esc(text);
  for (const w of words) out = typeof w === 'string' ? out.replaceAll(esc(w), (m) => `<span class="nb">${m}</span>`) : out.replace(w, (m) => `<span class="nb">${m}</span>`);
  return out;
}

/**
 * 띄어 쓴 말("열람 · 정정 · 삭제")은 "·" 를 앞말에 붙이고(줄 첫머리에 "·" 가 오지 않게), 붙여 쓴 짧은 말("수집·이용합니다")은 통째로 둔다.
 * html: 다 그린 HTML(태그 밖 글자만 본다)
 */
export const keepDots = (html: string): string =>
  html.replace(/>[^<]+/g, (text) => text.replace(/[^\s>]+ ·(?= )|[^\s·>]+(?:·[^\s·>]+)+/g, (m) => (m.length <= 16 ? '<span class="nb">' + m + '</span>' : m)));

/** PC 글 제목 한 줄(720px, 38px)에 들어가는 만큼 — 한글 1, 그 밖(숫자 · 영문 · 빈칸 · 문장 부호) 0.55 로 어림 */
const ONE_LINE = 21;
const widthOf = (s: string): number => [...s].reduce((n, c) => n + (/[ㄱ-ㆎ가-힣]/.test(c) ? 1 : 0.55), 0);

/**
 * 글 제목을 쉼표에서 두 도막으로 나눈다 — 넓은 화면에서 두 줄이 되면 쉼표 뒤에서 꺾인다("… 수학 / 대화, 중등 …" 이 아니라 "… 수학 대화, / 중등 …").
 * 쉼표가 하나이고 두 도막이 각각 한 줄에 들어갈 때만. 아니면 null(보통 줄바꿈).
 */
export function titleParts(title: string): [string, string] | null {
  const m = /^([^,]+,) ([^,]+)$/.exec(title);
  return m && widthOf(m[1]) <= ONE_LINE && widthOf(m[2]) <= ONE_LINE ? [m[1], m[2]] : null;
}
