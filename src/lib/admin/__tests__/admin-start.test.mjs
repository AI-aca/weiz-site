/**
 * 관리자 첫 스크립트(2026-12-27 — 느린 휴대폰 첫 글자 3.6~4.9초). 코드가 정적으로 끌어오는 파일을 따라가 본다:
 *   처음에 받는 것은 start.ts 하나, 로그인이 있어야 받는 것은 boot.ts 와 그 화면, 쓸 때 받는 것은 자료 읽기 · 그림 읽기 · 글 만들기(자료로 만들기에서).
 * 실제로 받은 스크립트 · 늦게 온 조각은 admin-late.e2e.mjs 가 브라우저로 본다.
 *
 * 실행: node --test src/lib/admin/__tests__/admin-start.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const code = (f) => readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

function resolve(from, spec) {
  if (!spec.startsWith('.')) return `npm:${spec}`;
  const at = path.resolve(ROOT, path.dirname(from), spec);
  const hit = [at, `${at}.ts`, `${at}.mjs`, path.join(at, 'index.ts')].find((f) => existsSync(f) && statSync(f).isFile());
  assert.ok(hit, `${from} 의 ${spec} 을 찾지 못함`);
  return rel(hit);
}
/** 그 파일이 정적으로 끌어오는 것(형만 가져오는 import type 은 스크립트에 남지 않는다) */
const direct = (f) =>
  f.startsWith('npm:') || !/\.(ts|mjs)$/.test(f)
    ? []
    : [...code(f).matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[\w*{][^;'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => resolve(f, m[1]));
function graph(entry) {
  const seen = new Set([entry]);
  for (const f of seen) for (const d of direct(f)) seen.add(d);
  return seen;
}
const A = 'src/lib/admin';
const pages = readdirSync(path.join(ROOT, 'src/pages/admin')).filter((f) => f.endsWith('.astro') && f !== 'login.astro');

test('관리자 화면 14개: 처음에 받는 것은 첫 스크립트(start.ts) 하나, 화면 코드는 쓸 때 받는다', () => {
  assert.equal(pages.length, 14, pages.join(' '));
  for (const p of pages) {
    const src = readFileSync(path.join(ROOT, 'src/pages/admin', p), 'utf8');
    const script = /<script>([\s\S]*?)<\/script>/.exec(src)?.[1] ?? '';
    assert.deepEqual([...script.matchAll(/^\s*import\s[^;]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]), ['../../lib/admin/start'], p);
    assert.match(script, /start\(\s*\(\)\s*=>\s*import\('\.\.\/\.\.\/lib\/admin\/screens\/[\w-]+'\)/, p);
  }
});

test('첫 스크립트는 작은 파일 셋뿐(로그인 열쇠 · 상태 상자) — 수파베이스 · 화면 도구를 끌어오지 않는다', () => {
  assert.deepEqual([...graph(`${A}/start.ts`)].sort(), [`${A}/start.ts`, `${A}/state-box.ts`, 'src/lib/login-key.ts']);
});

test('시작 절차(boot.ts)는 글 점검 · 글 틀 · 자료 읽기 · AI 규칙 · 편집기를 끌어오지 않는다', () => {
  const got = graph(`${A}/boot.ts`);
  assert.ok(got.has(`${A}/editor/draft-store.ts`), '따라가기가 헛돌지 않는지: 기기 보관은 시작 절차가 쓴다');
  for (const f of ['src/lib/post-template.ts', 'src/lib/ai-guard.ts', `${A}/publish-check.ts`, `${A}/make-from-read.ts`, `${A}/memo-parse.ts`, `${A}/review-queue.ts`, `${A}/editor/draft.ts`, `${A}/editor/orphans.ts`, `${A}/editor/post-form.ts`])
    assert.equal(existsSync(path.join(ROOT, f)) && got.has(f), false, `시작 절차가 ${f} 를 끌어온다`);
});

test('쓸 때 받는 조각: 자료로 만들기는 글 만들기 화면을, 글 만들기는 그림 · PDF 읽기를 처음에 끌어오지 않는다', () => {
  const mf = graph(`${A}/screens/make-from.ts`);
  assert.equal(mf.has(`${A}/screens/write.ts`), false, '자료로 만들기가 글 만들기 화면 전체를 끌어온다');
  const write = graph(`${A}/screens/write.ts`);
  for (const f of [`${A}/screens/text-pic-call.ts`, `${A}/pdf-pick.ts`]) assert.equal(write.has(f), false, `글 만들기가 ${f} 를 끌어온다`);
});

test('쓸 때 받는 조각(latePart): 받는 동안 다시 불러도 한 번 · 못 받으면 null 을 주고 다음에 다시 받는다 · 받은 뒤에는 다시 받지 않는다', async () => {
  const { latePart } = await import('../late-part.ts');
  let n = 0;
  let ok = false;
  const part = latePart(async () => {
    n++;
    if (!ok) throw new Error('끊김');
    return { n };
  });
  part.warm();
  assert.deepEqual(await Promise.all([part.get(), part.get()]), [null, null]);
  assert.equal(n, 1, '받는 동안 두 번 받음');
  assert.equal(part.now(), null);
  ok = true;
  assert.deepEqual(await part.get(), { n: 2 });
  assert.equal(part.now(), await part.get());
  assert.equal(n, 2, '받은 뒤에 또 받음');
});

test('로그인 열쇠: 이 브라우저에 로그인이 있는지만 본다(저장소를 못 쓰는 브라우저는 로그인을 둘 수 없으므로 없음)', async () => {
  const { hasStoredLogin } = await import('../../login-key.ts');
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const put = (value) => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true });
  try {
    const kept = new Map([['sb-fakeref-auth-token', '{}']]);
    put({ getItem: (k) => kept.get(k) ?? null });
    assert.equal(hasStoredLogin('https://fakeref.supabase.co'), true);
    assert.equal(hasStoredLogin('https://other.supabase.co'), false);
    put({
      getItem: () => {
        throw new Error('막힘');
      },
    });
    assert.equal(hasStoredLogin('https://fakeref.supabase.co'), false);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});
