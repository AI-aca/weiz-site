/**
 * 페이지 CSS 묶기(page-css.mjs) 시험:
 * 렌더를 막는 CSS 조각을 문서 순서 그대로 한 파일로 잇고, 첫 자리에 링크 하나만 남긴다.
 * media 링크 · 글마다 만든 글꼴(data:font) <style> · 속성 붙은 <style> · /admin/ 은 그대로, 같은 묶음은 한 파일을 함께 쓴다.
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import pageCss, { cssName, findPageCss, joinCss, replaceCss, safeToMove } from './page-css.mjs';

const A = '.a{color:red}';
const B = '.b{color:blue}';
const S = '.s{margin:0}';
const FONT = "@font-face{font-family:'WEIZ Post Title';src:url('data:font/woff2;base64,AAAA') format('woff2')}";

const page = (extra = '') =>
  '<!DOCTYPE html><html><head><meta charset="utf-8">' +
  `<style>${FONT}</style>` +
  '<link rel="stylesheet" href="/_astro/a.X1.css">' +
  `<style>${S}</style>` +
  '<link rel="preload" as="font" href="/fonts/k0.woff2" crossorigin>' +
  '<link rel="stylesheet" href="/_astro/print.P1.css" media="print">' +
  '<link rel="stylesheet" href="/_astro/b.Y2.css">' +
  extra +
  '</head><body><style>.body{x:y}</style><p>본문</p></body></html>';

test('head 의 묶을 조각만 문서 순서대로 찾는다', () => {
  const parts = findPageCss(page());
  assert.deepEqual(
    parts.map((p) => p.rel ?? p.css),
    ['_astro/a.X1.css', S, '_astro/b.Y2.css'],
  );
  // 속성 붙은 <style> · _astro 밖 링크는 뺀다
  const more = findPageCss(page('<style media="print">.p{}</style><link rel="stylesheet" href="https://x.test/a.css">'));
  assert.equal(more.length, 3);
});

test('base 가 있으면 그 아래 _astro 만 묶는다', () => {
  const html = '<head><link rel="stylesheet" href="/weiz-site/_astro/a.css"><link rel="stylesheet" href="/_astro/b.css"></head>';
  assert.deepEqual(findPageCss(html, '/weiz-site/').map((p) => p.rel), ['_astro/a.css']);
});

test('첫 자리에 링크 하나, 나머지 조각 태그는 빠지고 다른 태그 · body 는 그대로', () => {
  const html = page();
  const out = replaceCss(html, findPageCss(html), '/_astro/c/page.abc.css');
  const head = out.split('</head>')[0];
  assert.equal([...head.matchAll(/<link rel="stylesheet" href="\/_astro\/c\/page\.abc\.css">/g)].length, 1);
  assert.ok(!head.includes('a.X1.css') && !head.includes('b.Y2.css') && !head.includes(S));
  assert.ok(head.includes(FONT), '글꼴 <style> 은 남는다');
  assert.ok(head.includes('media="print"'), 'print 링크는 남는다');
  assert.ok(head.includes('rel="preload"'), '다른 링크는 남는다');
  assert.ok(head.indexOf(FONT) < head.indexOf('/_astro/c/'), '묶음은 첫 묶음 조각 자리(글꼴 뒤)');
  assert.ok(out.includes('<style>.body{x:y}</style>'), 'body 는 손대지 않는다');
  // $ 가 든 조각 태그도 글자 그대로 찾아 바꾼다
  const dollar = `<head><style>.x::after{content:"$&"}</style><link rel="stylesheet" href="/_astro/a.css"></head>`;
  assert.ok(replaceCss(dollar, findPageCss(dollar), '/c.css').startsWith('<head><link rel="stylesheet" href="/c.css"></head>'));
});

test('이어 붙인 본문은 원래 순서와 같고 이름은 내용 해시', () => {
  assert.equal(joinCss([A, ` ${S}\n`, B]), `${A}\n${S}\n${B}\n`);
  assert.equal(cssName('x'), cssName('x'));
  assert.notEqual(cssName(joinCss([A, B])), cssName(joinCss([B, A])));
  assert.match(cssName('x'), /^page\.[0-9a-f]{12}\.css$/);
});

test('상대 url · @import · @charset 이 있으면 옮기지 않는다', () => {
  assert.equal(safeToMove(".f{src:url(/fonts/a.woff2)} .g{background:url('data:image/png;base64,AA')}"), true);
  assert.equal(safeToMove('.f{src:url("https://x.test/a.woff2")} .m{mask:url(#m)}'), true);
  assert.equal(safeToMove('.f{src:url(./a.woff2)}'), false);
  assert.equal(safeToMove(".f{src:url('a.woff2')}"), false);
  assert.equal(safeToMove('@import "x.css";'), false);
  assert.equal(safeToMove('@charset "utf-8";.a{}'), false);
});

test('빌드 뒤: 공개 페이지는 한 파일로, 같은 묶음은 함께 쓰고, /admin/ · 조각 1개 페이지는 그대로', async () => {
  const dist = await mkdtemp(path.join(tmpdir(), 'page-css-'));
  try {
    await mkdir(path.join(dist, '_astro'), { recursive: true });
    await mkdir(path.join(dist, 'songdo'), { recursive: true });
    await mkdir(path.join(dist, 'admin'), { recursive: true });
    await mkdir(path.join(dist, 'one'), { recursive: true });
    await writeFile(path.join(dist, '_astro/a.X1.css'), A);
    await writeFile(path.join(dist, '_astro/b.Y2.css'), B);
    await writeFile(path.join(dist, '_astro/print.P1.css'), '.p{}');
    await writeFile(path.join(dist, 'index.html'), page());
    await writeFile(path.join(dist, 'songdo/index.html'), page());
    await writeFile(path.join(dist, 'admin/index.html'), page());
    const one = '<head><link rel="stylesheet" href="/_astro/a.X1.css"></head><body></body>';
    await writeFile(path.join(dist, 'one/index.html'), one);

    const integration = pageCss();
    const logs = [];
    const logger = { info: (m) => logs.push(m), warn: (m) => logs.push(m) };
    await integration.hooks['astro:config:done']({ config: { base: '/' } });
    await integration.hooks['astro:build:done']({ dir: pathToFileURL(dist + path.sep), logger });

    const files = await readdir(path.join(dist, '_astro/c'));
    assert.equal(files.length, 1, '같은 묶음은 한 파일');
    const css = await readFile(path.join(dist, '_astro/c', files[0]), 'utf8');
    assert.equal(css, `${A}\n${S}\n${B}\n`, '원래 순서 그대로');
    assert.equal(files[0], cssName(css));
    for (const p of ['index.html', 'songdo/index.html']) {
      const html = await readFile(path.join(dist, p), 'utf8');
      assert.ok(html.includes(`<link rel="stylesheet" href="/_astro/c/${files[0]}">`), p);
      assert.ok(!html.includes('/_astro/a.X1.css'), p);
    }
    assert.equal(await readFile(path.join(dist, 'admin/index.html'), 'utf8'), page(), '/admin/ 은 그대로');
    assert.equal(await readFile(path.join(dist, 'one/index.html'), 'utf8'), one, '조각 1개는 그대로');
    assert.equal(await readFile(path.join(dist, '_astro/a.X1.css'), 'utf8'), A, '원래 파일은 지우지 않는다');
    assert.ok(logs.some((m) => m.includes('2쪽')), logs.join('\n'));
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test('옮길 수 없는 CSS(상대 url)가 섞인 페이지는 묶지 않고 알린다', async () => {
  const dist = await mkdtemp(path.join(tmpdir(), 'page-css-'));
  try {
    await mkdir(path.join(dist, '_astro'), { recursive: true });
    await writeFile(path.join(dist, '_astro/a.X1.css'), '.f{src:url(./a.woff2)}');
    await writeFile(path.join(dist, '_astro/b.Y2.css'), B);
    await writeFile(path.join(dist, 'index.html'), page());
    const logs = [];
    const integration = pageCss();
    await integration.hooks['astro:build:done']({
      dir: pathToFileURL(dist + path.sep),
      logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
    });
    assert.equal(await readFile(path.join(dist, 'index.html'), 'utf8'), page());
    assert.ok(logs.some((m) => m.includes('묶지 않음')), logs.join('\n'));
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});
