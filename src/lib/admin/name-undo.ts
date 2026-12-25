/**
 * 답하지 않아 가린 낱말을 한 번 눌러 되돌리기(PR 380 재채점: "교사 연수"의 "연수"처럼 이름이 아닌 말도 가려진다).
 *
 *   가린 꼴("연O")만으로는 어느 낱말이었는지 모른다("중순" · "중간" 모두 "중O"). 그래서 가릴 때 자리를 적어 두고(보이지 않는 표식 → takeMarks 가 걷음),
 *   그 뒤 사람이 글을 고쳤어도 앞뒤가 같은 곳은 자리로, 고친 곳은 앞뒤 글자로 찾아 되돌린다. 찾지 못한 곳은 그대로 두고 몇 곳인지 알린다.
 *   낱말 글자는 이 화면 메모리에만 있다(기기 보관본 · DB 에 넣지 않음 — 새로 고치면 되돌리기 줄은 사라진다).
 *
 * 화면 · DOM 에 기대지 않는 순수 함수. 시험: __tests__/name-undo.test.ts
 */
export interface HiddenAt { pos: number; len: number; word: string }
export interface HiddenText { base: string; at: HiddenAt[] }

const MARK = '\uFDD0';
const MARKS = /\uFDD0[\uE000-\uF8FF]/gu;
/** 가린 꼴 뒤에 붙이는 보이지 않는 표식(words 의 차례) */
export const markOf = (i: number): string => MARK + String.fromCharCode(0xe000 + (i % 0x1900));
export const cleanMarks = (t: string): string => t.replaceAll(MARK, '');
export const dropMarks = (t: string): string => t.replace(MARKS, '');

/** 표식을 걷고 가린 자리를 적는다. tokens = words 와 같은 차례의 가린 꼴 */
export function takeMarks(raw: string, words: readonly string[], tokens: readonly string[]): HiddenText {
  const at: HiddenAt[] = [];
  let base = '';
  let from = 0;
  for (const m of raw.matchAll(MARKS)) {
    base += raw.slice(from, m.index);
    from = m.index + m[0].length;
    const i = m[0].charCodeAt(1) - 0xe000;
    if (words[i] !== undefined && base.endsWith(tokens[i])) at.push({ pos: base.length - tokens[i].length, len: tokens[i].length, word: words[i] });
  }
  return { base: base + raw.slice(from), at };
}

const NEAR = 4;
/** 적어 둔 자리를 지금 글에서 다시 찾는다(못 찾은 것은 null) */
function placeNow(now: string, h: HiddenText): (number | null)[] {
  let head = 0;
  while (head < now.length && head < h.base.length && now[head] === h.base[head]) head += 1;
  let tail = 0;
  while (tail < now.length - head && tail < h.base.length - head && now[now.length - 1 - tail] === h.base[h.base.length - 1 - tail]) tail += 1;
  const used = new Set<number>();
  const shift = now.length - h.base.length;
  const sure = h.at.map((a) => {
    const p = a.pos + a.len <= head ? a.pos : a.pos >= h.base.length - tail ? a.pos + shift : null;
    if (p !== null) used.add(p);
    return p;
  });
  return sure.map((p, i) => {
    if (p !== null) return p;
    const a = h.at[i];
    const token = h.base.slice(a.pos, a.pos + a.len);
    const before = h.base.slice(Math.max(0, a.pos - NEAR), a.pos);
    const after = h.base.slice(a.pos + a.len, a.pos + a.len + NEAR);
    let best: number | null = null;
    let score = 0;
    for (let q = now.indexOf(token); q >= 0; q = now.indexOf(token, q + 1)) {
      if (used.has(q)) continue;
      const b = before !== '' && now.slice(Math.max(0, q - before.length), q) === before;
      const f = after !== '' && now.slice(q + token.length, q + token.length + after.length) === after;
      const s = (b ? 1 : 0) + (f ? 1 : 0);
      if (s > score) [best, score] = [q, s];
    }
    if (best !== null) used.add(best);
    return best;
  });
}

/** 낱말 하나를 되돌린다. left = 글을 고쳐 찾지 못한 곳 수 */
export function restoreWord(now: string, h: HiddenText, word: string): { text: string; hidden: HiddenText; left: number } {
  const place = placeNow(now, h);
  const all = h.at.map((a, i) => ({ ...a, now: place[i] }));
  const left = all.filter((a) => a.word === word && a.now === null).length;
  const live = all.filter((a) => a.now !== null).sort((x, y) => (x.now as number) - (y.now as number));
  let text = '';
  let from = 0;
  const at: HiddenAt[] = [];
  for (const a of live) {
    const p = a.now as number;
    if (p < from) continue;
    text += now.slice(from, p);
    if (a.word === word) text += word;
    else {
      at.push({ pos: text.length, len: a.len, word: a.word });
      text += now.slice(p, p + a.len);
    }
    from = p + a.len;
  }
  text += now.slice(from);
  return { text, hidden: { base: text, at }, left };
}

/** 틀 칸 · 제목처럼 자리를 적어 두지 않은 값: 그 가린 꼴이 한 낱말에서만 나왔을 때 모두 되돌린다 */
export function restoreDeep<T>(v: T, token: string, word: string): T {
  if (typeof v === 'string') return v.split(token).join(word) as T;
  if (Array.isArray(v)) return v.map((x) => restoreDeep(x, token, word)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, restoreDeep(x, token, word)])) as T;
  return v;
}
