/** 시험이 연 창 닫기(scripts/lib/close-pages.mjs) — 브라우저 없이 가짜 창으로. node --test scripts/lib/close-pages.test.mjs */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { trackPages } from './close-pages.mjs';

function fakeBrowser() {
  const all = [];
  return {
    all,
    async newContext() {
      const c = new EventEmitter();
      c.closed = false;
      c.close = async () => {
        if (c.closed) throw new Error('이미 닫힘');
        c.closed = true;
        c.emit('close');
      };
      all.push(c);
      return c;
    },
  };
}

test('장면이 떨어져도 연 창을 모두 닫고, 다음 장면으로 쌓이지 않는다', async () => {
  const browser = fakeBrowser();
  const pages = trackPages(browser);
  for (let i = 0; i < 50; i++) {
    try {
      await browser.newContext();
      const second = await browser.newContext();
      if (i % 2) await second.close(); // 시험이 스스로 닫은 창
      if (i % 3 === 0) throw new Error('장면 실패');
    } catch {
      // 장면 실패는 여기서 볼 일이 아니다
    } finally {
      await pages.closeAll();
    }
  }
  assert.equal(browser.all.length, 100);
  assert.equal(browser.all.filter((c) => !c.closed).length, 0);
  assert.equal(pages.most, 2);
});

/**
 * 시험 글에서 연 창을 남길 수 있는 곳(없으면 빈 배열). 글자가 아니라 코드 구조로 보므로 주석 · 문자열 속의 말은 세지 않는다.
 * 브라우저를 띄우는 곳(….launch( — 엔진 이름과 무관)마다 둘 중 하나여야 한다
 *   - 장면 하나 안에서 띄운 것: 그 장면의 finally 또는 t.after 에서 .close()
 *   - 여러 장면이 함께 쓰는 것: trackPages(브라우저) 로 적고, 장면 끝(finally · afterEach)에서 closeAll(). 브라우저를 끄는 finally 는 장면 끝이 아니다
 */
function leaks(text, name = 'x.mjs') {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const nodes = [];
  const walk = (n) => (nodes.push(n), ts.forEachChild(n, walk));
  walk(file);
  const calls = nodes.filter(ts.isCallExpression);
  const method = (c) => (ts.isPropertyAccessExpression(c.expression) ? c.expression.name.text : null);
  const called = (c) => (ts.isIdentifier(c.expression) ? c.expression.text : method(c));
  const inside = (n, outer) => n.pos >= outer.pos && n.end <= outer.end;
  const uses = (outer, id) => nodes.some((n) => ts.isIdentifier(n) && n.text === id && inside(n, outer));
  const does = (outer, m) => calls.filter((c) => method(c) === m && inside(c, outer));
  /** 값이 담기는 이름: const x = … · x = … · x.push(…) */
  const holder = (n) => {
    for (let p = n.parent; p && !ts.isStatement(p); p = p.parent) {
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
      if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(p.left)) return p.left.text;
      if (ts.isCallExpression(p) && method(p) === 'push' && ts.isIdentifier(p.expression.expression)) return p.expression.expression.text;
    }
    return null;
  };
  const finals = nodes.filter(ts.isTryStatement).flatMap((t) => t.finallyBlock ?? []);
  const ends = [...finals, ...calls.filter((c) => called(c) === 'afterEach')];
  return calls
    .filter((c) => /^launch(PersistentContext)?$/.test(method(c) ?? ''))
    .filter((launch) => {
      let scene = launch.parent;
      while (scene && !(ts.isCallExpression(scene) && ['test', 'it', 'scenario'].includes(called(scene)))) scene = scene.parent;
      if (scene) return ![...finals, ...calls.filter((c) => method(c) === 'after')].some((e) => inside(e, scene) && does(e, 'close').length);
      const browser = holder(launch);
      const trackers = calls.filter((c) => called(c) === 'trackPages' && browser && c.arguments[0]?.getText() === browser).map(holder);
      const closesBrowser = (e) => does(e, 'close').some((c) => c.expression.expression.getText() === browser);
      return !trackers.some((t) => t && ends.some((e) => uses(e, t) && does(e, 'closeAll').length && !closesBrowser(e)));
    })
    .map((c) => `${name}:${file.getLineAndCharacterOfPosition(c.getStart()).line + 1}`);
}

test('src 의 브라우저 시험은 모두 장면마다 창을 닫는다', () => {
  const src = new URL('../../src/', import.meta.url);
  const files = readdirSync(src, { recursive: true })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.(mjs|js|ts)$/.test(f))
    .map((f) => [f, readFileSync(new URL(f, src), 'utf8')])
    .filter(([, text]) => /\.launch/.test(text));
  // 훑는 길이 어긋나 아무것도 보지 않게 되는 것을 막는다
  for (const f of ['components/forms/tests/forms.e2e.ts', 'components/center/tests/fake-data.test.mjs', 'lib/admin/__tests__/admin-badnet.e2e.mjs', 'components/posts/tests/reserve.e2e.mjs'])
    assert.ok(files.some(([name]) => name === f), f + ' 를 보지 않음');
  assert.deepEqual(files.flatMap(([name, text]) => leaks(text, name)), [], '브라우저를 띄우면서 장면마다 창을 닫지 않는 곳');
});

test('창 닫기 검사: 닫지 않는 시험은 엔진 이름 · 띄우는 꼴 · 주석과 무관하게 걸린다', () => {
  const setup = (launch, track = 'pages = trackPages(browser);') => `let browser; let pages;\nbefore(async () => { browser = ${launch}; ${track} });\nafter(() => browser.close());\n`;
  const scene = "test('장면', async () => { const c = await browser.newContext(); await c.close(); });\n";
  const each = 'afterEach(() => pages.closeAll());\n';
  const bad = {
    '크롬': setup('await chromium.launch()', '') + scene,
    'engine.launch': setup('stallSafe(await engine.launch())', '') + scene,
    '파이어폭스': setup("await firefox.launch({ args: ['x'] })", '') + scene,
    '이름 없이 바로 담음': 'const all = new Map();\nbefore(async () => { all.set(1, await engine.launch()); });\n' + each,
    '적기만 하고 닫지 않음': setup('await engine.launch()') + scene,
    '닫는 말이 줄 주석에만': setup('await engine.launch()') + '// afterEach(() => pages.closeAll());\n' + scene,
    '닫는 말이 묶음 주석에만': setup('await engine.launch()') + 'afterEach(() => { /* pages.closeAll() */ });\n' + scene,
    '닫는 말이 문자열에만': setup('await engine.launch()') + "afterEach(() => console.log('pages.closeAll()'));\n" + scene,
    '잘 끝날 때만 닫음': setup('await engine.launch()') + "test('장면', async () => { await browser.newContext(); await pages.closeAll(); });\n",
    '모두 끝난 뒤에만 닫음': 'async function main() { const browser = await engine.launch(); const pages = trackPages(browser); try { await run(); } finally { await pages.closeAll(); await browser.close(); } }\n',
    '다른 브라우저만 적음': setup('await engine.launch()', 'pages = trackPages(other);') + each,
    '장면 안에서 띄우고 잘 끝날 때만 끔': "test('장면', async () => { const b = await webkit.launch(); await b.close(); });\n",
  };
  for (const [name, text] of Object.entries(bad)) assert.equal(leaks(text).length, 1, name);

  const good = {
    'afterEach': setup('stallSafe(await engine.launch())') + each + scene,
    '장면 틀의 finally': 'let pages;\nasync function scenario(fn) { try { await fn(); } finally { await pages.closeAll(); } }\nasync function main() { const browser = await chromium.launch(); pages = trackPages(browser); }\n',
    '브라우저 여럿': 'const pages = [];\nbefore(async () => { const b = await engine.launch(); pages.push(trackPages(b)); });\nafterEach(() => Promise.all(pages.map((p) => p.closeAll())));\n',
    '장면 안 finally': "test('장면', async () => { const b = await webkit.launch().catch(() => null); try { await run(b); } finally { await b?.close(); } });\n",
    '장면 안 t.after': "test('장면', async (t) => { const b = await engine.launch(); t.after(() => b.close()); });\n",
    '주석 속 launch': '// const b = await chromium.launch();\n',
  };
  for (const [name, text] of Object.entries(good)) assert.deepEqual(leaks(text), [], name);
});
