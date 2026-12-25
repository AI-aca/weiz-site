import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { showFocusedInStrip } from '../strip-focus.ts';

/** 폭 360 줄(왼쪽 끝 0)과 그 안의 칸 하나. pad = scroll-padding-left */
function scene({ left, right, width = 900, pad = '20px', keyboard = true }: { left: number; right: number; width?: number; pad?: string; keyboard?: boolean }) {
  class El {}
  const strip = Object.assign(new El(), { scrollWidth: width, clientWidth: 360, scrollLeft: 0, getBoundingClientRect: () => ({ left: 0, right: 360 }) });
  const item = Object.assign(new El(), { parentElement: strip, getBoundingClientRect: () => ({ left, right }) });
  const link = Object.assign(new El(), { matches: () => keyboard, closest: () => item });
  Object.assign(globalThis, { Element: El, getComputedStyle: () => ({ scrollPaddingLeft: pad }) });
  return { strip, link: link as unknown as EventTarget };
}
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'Element');
  Reflect.deleteProperty(globalThis, 'getComputedStyle');
});
const moved = (o: Parameters<typeof scene>[0]) => {
  const { strip, link } = scene(o);
  showFocusedInStrip(link);
  return strip.scrollLeft;
};

test('Tab 으로 간 칸이 일부만 보이면 줄을 그 칸 앞으로 넘긴다', () => {
  assert.equal(moved({ left: 282, right: 531 }), 262);
  assert.equal(moved({ left: -40, right: 100, pad: 'auto' }), -44, '왼쪽으로 잘려도 · 정한 여백이 없으면 테두리 자리 4px');
});

test('모든 화면의 틀(Base)이 이 처리를 초점 이동에 붙인다', () => {
  const html = readFileSync(new URL('../../layouts/Base.astro', import.meta.url), 'utf8');
  const code = /<script>([^]*?)<\/script>/.exec(html)?.[1].replace(/^\s*import .*$/m, '') ?? '';
  const heard: Record<string, (e: { target: string }) => void> = {};
  const got: string[] = [];
  new Function('document', 'showFocusedInStrip', code)({ addEventListener: (type: string, run: (e: { target: string }) => void) => (heard[type] = run) }, (t: string) => got.push(t));
  heard.focusin?.({ target: '칸' });
  assert.deepEqual(got, ['칸']);
});

test('다 보이는 칸 · 누르기로 간 초점 · 넘길 것이 없는 줄은 그대로', () => {
  assert.equal(moved({ left: 20, right: 270 }), 0);
  assert.equal(moved({ left: 282, right: 531, keyboard: false }), 0);
  assert.equal(moved({ left: 282, right: 531, width: 360 }), 0);
});
