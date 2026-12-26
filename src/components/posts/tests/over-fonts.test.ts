/** 사진 위 제목의 드문 글자 글꼴(over-fonts.ts, PR 386 채점) — 넣을 글자 고르기와 10KB 한도. 실행: node --test src/components/posts/tests/over-fonts.test.ts */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../over-fonts.ts';
import { HOME_PACKS, OVER_FONT_MAX, overFont, rareGlyphs } from '../over-fonts.ts';

const chars = (groups: number[][]) => groups.map((g) => String.fromCodePoint(...g));

test('어느 화면이나 받는 조각(k0)의 글자는 넣지 않고, 드문 글자는 조각별로 적게 걸린 것부터', () => {
  assert.deepEqual(rareGlyphs(['입시정보 영재학교', '[가 나]']), []);
  assert.deepEqual(chars(rareGlyphs(['입시정보 값', '값 하나씩 최소 입력'])).map((s) => s.length), [1, 1, 4]);
  assert.ok(chars(rareGlyphs(['값 하나씩'])).includes('값'));
});

test('첫 화면(통합 메인 · 센터)은 사이트 글 조각(s)을 어차피 받으므로 그 글자를 또 넣지 않는다. 드문 한글은 그대로 넣는다(PR 389 채점)', async () => {
  const title = '안내 글 값';
  assert.deepEqual(chars(rareGlyphs([title])).sort(), ['값', '글'], '목록 화면은 s 를 받지 않아 넣는다');
  assert.deepEqual(chars(rareGlyphs([title], HOME_PACKS)), ['값']);
  assert.equal(await overFont(['안내 글'], async () => 'x', HOME_PACKS), '');
});

test('목록 카드 아래 제목(500) · 요약(400)의 드문 글자도 — 본문 글꼴의 s 에 든 글자는 빼고, 사진 위 제목 글꼴과 합쳐 한도 안에서(PR 392 채점 3)', async () => {
  assert.equal(typeof mod.cardFonts, 'function', '카드 아래 글자의 글꼴이 없다 — 네 글자로 조각 다섯 개를 받는다');
  const fake = async (_face: string, cps: number[]) => 'x'.repeat(cps.length * 1000);
  const texts = [
    { face: 'Medium' as const, text: ['입시정보 값 하나씩'] },
    { face: 'Regular' as const, text: ['입시정보 값 하나씩 요약', '띄어 폭'] },
  ];
  const got = await mod.cardFonts(texts, fake);
  assert.deepEqual(got.map((g) => [g.face, String.fromCodePoint(...[...g.cps].sort((a, b) => a - b))]), [['Medium', '값씩'], ['Regular', '띄씩폭']]);
  const tight = await mod.cardFonts(texts, fake, OVER_FONT_MAX - 3000);
  assert.ok(tight.reduce((s, g) => s + g.src.length, 0) <= 3000, '세 글꼴을 합쳐 한도를 넘었다');
});

test('한도를 넘으면 글자가 가장 많이 걸린 조각부터 뺀다. 넣을 것이 없으면 빈 글', async () => {
  const asked: number[] = [];
  const fake = (size: number) => async (cps: number[]) => { asked.push(cps.length); return 'x'.repeat(cps.length * size); };
  assert.equal((await overFont(['값 하나씩 최소 입력'], fake(100))).length, 600);
  assert.equal((await overFont(['값 하나씩 최소 입력'], fake(OVER_FONT_MAX / 2))).length, OVER_FONT_MAX);
  assert.deepEqual(asked, [6, 6, 2]);
  assert.equal(await overFont(['값 하나씩 최소 입력'], fake(OVER_FONT_MAX + 1)), '');
  assert.equal(await overFont(['입시정보'], fake(1)), '');
});
