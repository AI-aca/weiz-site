/**
 * 배포 응답 머리(public/_headers → dist/_headers)와 그 검사(scripts/check/headers.mjs) — 마지막 점검 1223b N1.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function load() {
  try {
    return await import('./headers.mjs');
  } catch (e) {
    assert.fail(`scripts/check/headers.mjs 를 불러오지 못했다(검사 없음): ${e.message}`);
  }
}

test('public/_headers: /_covers/* 는 1년 immutable, /fonts/* 는 immutable 없이 7일 이내(이름이 내용 해시가 아님)', async () => {
  const text = await readFile(path.join(ROOT, 'public/_headers'), 'utf8').catch(() => null);
  assert.ok(text, 'public/_headers 가 없다 — /_covers/ · /fonts/ 가 max-age=0 으로 나간다');
  const { checkHeaderRules, parseHeaders } = await load();
  assert.deepEqual(checkHeaderRules(text), []);
  const r = parseHeaders(text);
  assert.equal(r['/_covers/*']['cache-control'], 'public, max-age=31536000, immutable');
  assert.doesNotMatch(r['/fonts/*']['cache-control'], /immutable/);
});

test('/fonts/ 이름은 내용 해시가 아니다(그래서 immutable 금지) — 글꼴 조각 이름은 굵기 · 조각 이름뿐', async () => {
  const css = await readFile(path.join(ROOT, 'src/styles/fonts.css'), 'utf8');
  const names = [...css.matchAll(/\/fonts\/subset\/([^'")]+\.woff2)/g)].map((m) => m[1]);
  assert.ok(names.length > 10);
  for (const n of names) assert.match(n, /^Pretendard-(Regular|Medium|Bold)\.[a-z]+\d*\.woff2$/, n);
});

test('검사: _headers 없음 · 해시 없는 곳 immutable · /fonts/ immutable · 작은 판 이름이 해시 꼴이 아님은 실패', async () => {
  const { checkHeaders, checkHeaderRules } = await load();
  assert.equal(checkHeaderRules(null).length, 1);
  const good = '/_covers/*\n  Cache-Control: public, max-age=31536000, immutable\n/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n/fonts/*\n  Cache-Control: public, max-age=86400, must-revalidate\n';
  assert.deepEqual(checkHeaderRules(good), []);
  assert.ok(checkHeaderRules(good.replace('max-age=86400, must-revalidate', 'max-age=31536000, immutable')).some((f) => /\/fonts\/\*/.test(f.message)));
  assert.ok(checkHeaderRules(`${good}/img/*\n  Cache-Control: public, max-age=31536000, immutable\n`).some((f) => /\/img\/\*/.test(f.message)));
  assert.ok(checkHeaderRules(good.replace(', immutable', '')).some((f) => /\/_covers\/\*/.test(f.message)));
  // /_astro/ 줄이 없으면 실패(공개 주소 빌드에도 나가야 함 — 전에는 테스트 주소 빌드만 test-site.mjs 가 넣었다)
  assert.ok(checkHeaderRules(good.replace('/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n', '')).some((f) => /\/_astro\/\*/.test(f.message)));
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-headers-'));
  try {
    assert.equal((await checkHeaders(dir)).findings.length > 0, true, 'dist/_headers 가 없으면 실패');
    await writeFile(path.join(dir, '_headers'), good);
    await mkdir(path.join(dir, '_covers'));
    await writeFile(path.join(dir, '_covers', '0123456789abcdef-320.webp'), 'x');
    await writeFile(path.join(dir, '_covers', '0123456789abcdef-1280.jpg'), 'x');
    assert.deepEqual((await checkHeaders(dir)).findings, []);
    await writeFile(path.join(dir, '_covers', 'photo-320.webp'), 'x');
    assert.equal((await checkHeaders(dir)).findings.length, 1, '해시 꼴이 아닌 작은 판 이름');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('npm run check(scripts/check/run.mjs): dist 가 있으면 응답 머리 검사를 돌리고 찾은 것을 [headers-dist] 로 실패에 센다', async () => {
  const run = await readFile(path.join(ROOT, 'scripts/check/run.mjs'), 'utf8');
  assert.match(run, /^import \{ checkHeaders \} from '\.\/headers\.mjs';$/m, 'run.mjs 가 응답 머리 검사를 부르지 않는다 — 빌드 뒤 dist/_headers 가 없어도 통과');
  const m = run.match(/const hdr = await checkHeaders\(path\.join\(ROOT, 'dist'\)\);\s*for \(const f of hdr\.findings\) \{\s*count \+= 1;\s*console\.error\(`dist\$\{f\.file\}  \[headers-dist\] \$\{f\.message\}`\);/);
  assert.ok(m, 'run.mjs: 찾은 것을 count 에 더해 실패로 세지 않는다');
  const hasDist = run.indexOf('if (hasDist)');
  assert.ok(hasDist >= 0 && hasDist < m.index, 'run.mjs: 응답 머리 검사가 dist 검사 묶음 안에 없다');
});
