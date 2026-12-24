/** 아래 막대 [센터 전화] → 한 센터로 바로 거는 [전화](bottom-call.ts). 실행: node --test src/lib/__tests__/bottom-call.test.ts */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callCenterFromBar } from '../bottom-call.ts';

test('바꾼 [전화] 링크에는 목록 창을 여는 onclick 이 따라오지 않는다(누르면 창이 아니라 전화)', () => {
  const made: Record<string, string>[] = [];
  const attributes = Object.entries({ class: 'bottom-bar__item', type: 'button', 'data-sheet-open': 'bottom-sheet-call', onclick: 'open()' }).map(([name, value]) => ({ name, value }));
  const saved = globalThis.document;
  globalThis.document = {
    querySelectorAll: () => [{ attributes, replaceWith: () => undefined }],
    createElement: () => {
      const attrs: Record<string, string> = {};
      made.push(attrs);
      return { setAttribute: (n: string, v: string) => (attrs[n] = v), textContent: '' };
    },
  } as unknown as Document;
  try {
    callCenterFromBar('tel:0320000000');
  } finally {
    globalThis.document = saved;
  }
  assert.deepEqual(made, [{ class: 'bottom-bar__item', href: 'tel:0320000000', 'data-from-center-call': '' }]);
});
