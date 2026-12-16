/**
 * 드문 기호 조각 unicode-range 틈 잇기(font-ranges.mjs looseRanges) 시험.
 * 틈을 이어도 화면에 나오는 글자로는 받는 글꼴 파일이 늘지 않아야 한다(사이트 글자 가운데 글꼴에 없는 것이 든 틈은 잇지 않음).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import fontverter from 'fontverter';
import { Blob, Face } from 'harfbuzzjs';
import { ksx1001Symbols, likelySymbols, looseRanges, X_GAP_MAX } from './font-ranges.mjs';

const all = () => true;
const none = new Set();

test('짧은 틈은 잇고, X_GAP_MAX 보다 긴 틈은 그대로', () => {
  assert.deepEqual(looseRanges([0x41, 0x42, 0x50, 0x60], all, none), [[0x41, 0x60]]);
  assert.deepEqual(looseRanges([10, 10 + X_GAP_MAX + 1], all, none), [[10, 10 + X_GAP_MAX + 1]]);
  assert.deepEqual(looseRanges([10, 10 + X_GAP_MAX + 2], all, none), [[10, 10], [10 + X_GAP_MAX + 2, 10 + X_GAP_MAX + 2]]);
  assert.deepEqual(looseRanges([5, 3, 4], all, none), [[3, 5]]);
});

test('사이트 글자 가운데 글꼴에 없는 것이 든 틈은 잇지 않고, 글꼴에 있는 것(자기 조각에서 먼저 찾음)이 든 틈은 잇는다', () => {
  const site = new Set([0x45]);
  // 0x45 가 글꼴에 없음 → 0x44~0x46 틈을 잇지 않음
  assert.deepEqual(looseRanges([0x41, 0x43, 0x47], (c) => c !== 0x45, site), [[0x41, 0x43], [0x47, 0x47]]);
  // 0x45 가 글꼴에 있음 → 이음
  assert.deepEqual(looseRanges([0x41, 0x43, 0x47], all, site), [[0x41, 0x47]]);
  // 사이트에 안 나온 글꼴 밖 글자는 이어도 됨
  assert.deepEqual(looseRanges([0x41, 0x47], (c) => c !== 0x45, none), [[0x41, 0x47]]);
});

test('저장소 fonts.css 는 생성 스크립트(npm run fonts)의 이어 적은 꼴이다 — x 조각 구간 수가 예전(x3 115개 남짓)보다 적다(쓰일 만한 기호에서 끊어 x3 38개 안팎)', () => {
  const css = readFileSync(new URL('../../src/styles/fonts.css', import.meta.url), 'utf8');
  const xs = [...css.matchAll(/\.(x\d)\.woff2'\)[^}]*unicode-range: ([^;]*);/g)].map((m) => ({ id: m[1], n: m[2].split(',').length }));
  assert.ok(xs.length >= 12, String(xs.length));
  assert.ok(Math.max(...xs.map((x) => x.n)) < 60, JSON.stringify(xs));
});

test('쓰일 만한 기호 목록: KS X 1001 특수문자 영역(1~12행) + 흔한 이모지 꼴 — 공지에 흔한 기호가 든다', () => {
  const s = likelySymbols();
  for (const ch of '☎♥♡☞♪㉠㈜℡※★☆→①ㄱⅠ㎡✓✔✅❤⭐☑✉☀☁☂') assert.ok(s.has(ch.codePointAt(0)), ch);
  // 한글 음절 · 한자는 넣지 않는다
  for (const ch of '가힣一') assert.ok(!s.has(ch.codePointAt(0)), ch);
  assert.ok(ksx1001Symbols().size > 900, String(ksx1001Symbols().size));
});

test('저장소 fonts.css: 쓰일 만한 기호 가운데 글꼴에 없는 것은 어떤 조각 범위에도 안 든다(글에 나와도 x 조각을 헛받지 않음, PR #188 채점)', async () => {
  const css = readFileSync(new URL('../../src/styles/fonts.css', import.meta.url), 'utf8');
  const likely = likelySymbols();
  let checked = 0;
  for (const name of ['Bold', 'Regular', 'Medium']) {
    let buf = readFileSync(new URL(`../../fonts/source/Pretendard-${name}.woff2`, import.meta.url));
    if (fontverter.detectFormat(buf) !== 'sfnt') buf = await fontverter.convert(buf, 'sfnt');
    const cmap = new Set(new Face(new Blob(buf), 0).collectUnicodes());
    const missing = [...likely].filter((c) => !cmap.has(c));
    assert.ok(missing.length > 0, `${name}: 글꼴에 없는 목록 글자가 없음(시험이 헛돎)`);
    const faces = [...css.matchAll(new RegExp(`subset/Pretendard-${name}\\.(\\w+)\\.woff2'\\)[^}]*unicode-range: ([^;]*);`, 'g'))];
    assert.ok(faces.length >= 15, `${name}: 조각 ${faces.length}`);
    for (const [, id, r] of faces) {
      for (const p of r.split(',')) {
        const [a, b = a] = p.trim().replace(/^U\+/, '').split('-').map((h) => parseInt(h, 16));
        const inside = missing.filter((c) => c >= a && c <= b);
        assert.deepEqual(inside.map((c) => String.fromCodePoint(c)), [], `${name} ${id} U+${a.toString(16)}-${b.toString(16)}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 50, String(checked));
});
