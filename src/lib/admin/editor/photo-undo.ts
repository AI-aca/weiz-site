/**
 * 뺀 사진 되돌리기의 규칙(DOM 없음) — 뺀 사진마다 되돌릴 수 있고, 글을 저장하거나 화면을 떠나기 전까지 남는다.
 * 글 만들기 화면은 걸음을 옮길 때마다 사진 칸(./photos.ts)을 새로 그리므로, 이 묶음은 화면이 들고 사진 칸에 넘긴다.
 *   - 자리: 뺀 사진까지 모두 넣은 차례(order)를 기억해, 어느 것부터 되돌려도 처음 차례로 돌아온다.
 *   - 본문: 뺀 뒤로 본문 · 사진 차례를 손대지 않았으면 [이미지 N] 자리까지 되살린다. 손댔으면 null(번호만 맞춘다).
 */
import { remapImageRefs } from './format.ts';

export interface GonePhoto<T> {
  key: string;
  item: T;
  url: string;
  cover: boolean;
  /** 빼기 바로 앞 · 바로 뒤의 본문과 사진 주소 차례 */
  before: string;
  after: string;
  urlsBefore: string[];
  urlsAfter: string[];
}

export interface PhotoUndo<T> {
  gone: GonePhoto<T>[];
  /** 지금 있는 사진 + 뺀 사진의 차례(열쇠) */
  order: string[];
  /** 올라간 주소 → 열쇠(사진 칸을 새로 그려도 같은 사진은 같은 열쇠) */
  keys: Map<string, string>;
}

export const createPhotoUndo = <T>(): PhotoUndo<T> => ({ gone: [], order: [], keys: new Map() });

/** 지금 차례(present)를 order 에 맞춰 넣는다: 뺀 사진은 있던 칸에 두고, 있는 사진은 지금 차례대로, 새 사진은 맨 뒤로 */
export function syncOrder(order: readonly string[], present: readonly string[], gone: readonly string[]): string[] {
  const here = new Set(present);
  const away = new Set(gone);
  const queue = present.slice();
  const out: string[] = [];
  for (const key of order) {
    if (away.has(key)) out.push(key);
    else if (here.has(key)) out.push(queue.shift()!);
  }
  return [...out, ...queue];
}

/**
 * 뺀 사진 줄의 이름(뺀 차례대로). 뺀 순간의 번호를 적으면 1 · 2 · 2번처럼 서로 다른 사진이 같은 글이 되므로, 뺀 사진까지 모두 넣은 처음 차례의 번호로 적는다.
 * 여러 장이면 "처음 N번 사진"(지금 화면의 번호와 다를 수 있다). alt 는 줄 끝에 붙일 사진 설명(20자까지, 없으면 ''). present = 지금 있는, 다 올라간 사진의 열쇠.
 */
export function goneNames<T extends { alt: string }>(undo: PhotoUndo<T>, present: readonly string[]): { name: string; alt: string }[] {
  const shown = new Set([...present, ...undo.gone.map((g) => g.key)]);
  const all = undo.order.filter((k) => shown.has(k));
  return undo.gone.map((g) => {
    const alt = g.item.alt.trim().replace(/\s+/g, ' ');
    const clip = [...alt].length > 20 ? `${[...alt].slice(0, 20).join('')}…` : alt;
    return { name: `${undo.gone.length > 1 ? '처음 ' : ''}${all.indexOf(g.key) + 1}번 사진`, alt: clip };
  });
}

/** 되돌릴 사진이 들어갈 자리(present 안의 번호, 0부터) */
export function placeOf(order: readonly string[], present: readonly string[], key: string): number {
  const at = order.indexOf(key);
  if (at < 0) return present.length;
  const ahead = new Set(order.slice(0, at));
  return present.filter((k) => ahead.has(k)).length;
}

/**
 * k 번째 뺀 사진을 되돌린 본문. 그 뒤에 뺀 사진은 뺀 채로 다시 셈하고, 남은 기록의 앞뒤 본문도 그에 맞춘다(gone 에서 k 는 빠진다).
 * 빼고 나서 본문 · 사진 차례를 고쳤으면 null.
 */
export function restoreBody<T>(gone: GonePhoto<T>[], k: number, body: string, urls: readonly string[]): string | null {
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const [target] = gone.splice(k, 1);
  const later = gone.slice(k);
  let prev = target;
  for (const g of later) {
    if (g.before !== prev.after || !same(g.urlsBefore, prev.urlsAfter)) return null;
    prev = g;
  }
  if (prev.after !== body || !same(prev.urlsAfter, urls)) return null;
  let text = target.before;
  let list = target.urlsBefore;
  for (const g of later) {
    g.before = text;
    g.urlsBefore = list;
    list = list.filter((u) => u !== g.url);
    text = remapImageRefs(text, g.urlsBefore, list);
    g.after = text;
    g.urlsAfter = list;
  }
  return text;
}
