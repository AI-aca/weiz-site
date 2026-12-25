/**
 * 화면 종류마다 첫 화면 JS 상한(PR 370 채점 −0.5): 예산(25KB gzip, budget.mjs BUDGET)은 가장 큰 화면만 막는다. 한 화면을 줄이다가 다른 화면이 조용히 느는 일을 여기서 잡는다.
 * PR 370 에서 통합 메인은 줄었지만 posts · posts-data 를 직접 동적 import 한 탓에 다른 화면이 1.5 ~ 3.1KB 늘었다(까닭은 src/lib/posts-late.ts 머리말).
 * 상한 = 2026-12-25 에 잰 값 + 약 1KB. 넘으면 먼저 원인을 찾아 줄인다. 새 화면 종류를 만들면 KINDS 에 넣는다(빠지면 떨어진다).
 * 통합 메인 · 센터 메인은 center-js.test.mjs 가 예산에서 남길 양으로 본다. dist 가 없으면 건너뛴다(CI 는 빌드 뒤에 돌린다).
 * 실행: node --test scripts/check/page-js.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstScreenJs } from './budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');

/** [화면 종류, 주소 꼴({c} = 센터), 상한 KB] — 상한 null 은 center-js.test.mjs 가 본다 */
const KINDS = [
  ['통합 메인', '/', null],
  ['센터 메인', '/{c}/', null],
  ['통합 일정', '/events/', 16.2],
  ['일정 상세', '/events/[^/]+/', 20.2],
  ['센터 안 일정', '/{c}/notices/event/(?:[^/]+/)?', 15],
  ['글 화면', '(?:/{c})?/(?:notices|stories|admission)/[^/]+/', 21.4],
  ['센터 글 목록', '/{c}/(?:notices|stories)/', 20.1],
  ['통합 글 목록', '/(?:notices|admission)/', 19.7],
  ['예약', '/reserve/', 14.4],
  ['합격 실적', '(?:/{c})?/results/', 15.9],
  ['교습비', '/{c}/tuition/', 6.5],
  ['개인정보처리방침', '/privacy/', 6],
];
const match = (url) => KINDS.find(([, re]) => new RegExp(`^${re.replaceAll('{c}', '(?:songdo|cheongna|baegot|gimpo|sanbon)')}$`).test(url));

async function pages(dir = DIST, url = '/') {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory() && e.name !== '_astro' && !(url === '/' && e.name === 'admin')) out.push(...(await pages(path.join(dir, e.name), `${url}${e.name}/`)));
    else if (e.name === 'index.html') out.push(url);
  }
  return out;
}

const NO_DIST = existsSync(path.join(DIST, 'index.html')) ? false : 'dist 없음(npm run build 뒤에 돈다)';

test('화면 종류마다 첫 화면 JS 가 상한 안이다', { skip: NO_DIST }, async () => {
  const cache = new Map();
  const read = (u) => {
    if (!cache.has(u)) cache.set(u, readFile(path.join(DIST, u)).catch(() => null));
    return cache.get(u);
  };
  const over = [];
  for (const url of await pages()) {
    const kind = match(url);
    assert.ok(kind, `${url} 이 어느 화면 종류인지 KINDS 에 없습니다. 상한과 함께 넣으세요.`);
    if (kind[2] === null) continue;
    const kb = (await firstScreenJs(await readFile(path.join(DIST, url, 'index.html'), 'utf8'), url, read)).total / 1024;
    if (kb > kind[2]) over.push(`${kind[0]} ${url} ${kb.toFixed(2)}KB(상한 ${kind[2]}KB)`);
  }
  assert.deepEqual(over, [], '첫 화면 JS 가 늘었습니다. 상한을 올리기 전에 무엇이 더 들어갔는지 찾으세요');
});

/**
 * 파일(src 아래 경로) 글에서 lib/posts · posts-data · event-cards 를 부르는 동적 import 자리("파일:줄"). 파일 전체를 보고 주소를 파일 자리에서 풀어 견준다 —
 * 줄을 나눈 import( · 백틱 주소 · lib 안의 './posts-data' · 주석이 든 괄호 · 괄호 앞을 띄운 것 · 줄 주석도 잡는다(PR 375 · 377 채점 3). 자료형 자리(typeof import('…') · import('…').이름)는 뺀다.
 */
function directImports(file, text) {
  const call = /(?<!typeof\s+)\bimport(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*\((?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*(['"`])([^'"`]+)\1(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*[,)](?!\s*\.\s*[A-Z])/g;
  return [...text.matchAll(call)]
    .filter((m) => /^lib\/(?:posts|posts-data|event-cards)(?:\.ts)?$/.test(m[2].startsWith('.') ? path.posix.join(path.posix.dirname(file), m[2]) : m[2].replace(/^(?:\/src\/|@\/|~\/)/, '')))
    .map((m) => `${file}:${text.slice(0, m.index).split('\n').length}`);
}

test('직접 동적 import 찾기: 줄 나눔 · 백틱 · lib 안 상대 주소 · 주석도 잡고, 자료형 · posts-late · 다른 파일은 두고 본다', () => {
  const page = 'components/hub/X.astro';
  for (const [file, text] of [
    [page, "await import('../../lib/posts-data')"],
    [page, 'await import("../../lib/event-cards.ts")'],
    [page, "await import(\n  '../../lib/posts-data'\n)"],
    [page, 'await import(`../../lib/posts`)'],
    [page, "await import(/* 늦게 */ '../../lib/posts')"],
    [page, "await import ('../../lib/posts')"],
    [page, "await import(// 늦게\n  '../../lib/posts-data'\n)"],
    [page, "await import('../../lib/posts' /* 끝 */)"],
    ['lib/x.ts', "await import('./posts-data')"],
    ['lib/deep/x.ts', "await import('../posts')"],
  ]) assert.deepEqual(directImports(file, text), [`${file}:1`], text);
  for (const [file, text] of [
    [page, "await import('../../lib/posts-late')"],
    [page, "let m: typeof import('../../lib/posts-data');"],
    [page, "let m: typeof import ('../../lib/posts-data');"],
    [page, "let p: import('../../lib/posts').Post;"],
    [page, "await import('./posts')"],
    ['lib/x.ts', "await import('./post-event')"],
  ]) assert.deepEqual(directImports(file, text), [], text);
  assert.deepEqual(directImports(page, "a\nb\nimport('../../lib/posts')"), [`${page}:3`]);
});

/** dist 가 없어도 돈다: 위 시험은 빌드가 있어야 하므로, 되돌아가면 가장 크게 느는 원인 하나를 소스에서 바로 막는다. */
test('방문자 화면은 posts · posts-data · event-cards 를 직접 동적 import 하지 않는다(lib/posts-late 로 받는다)', async () => {
  const src = path.join(ROOT, 'src');
  const found = [];
  for (const e of await readdir(src, { recursive: true, withFileTypes: true })) {
    const file = path.relative(src, path.join(e.parentPath, e.name)).replaceAll('\\', '/');
    if (!e.isFile() || !/\.(?:astro|ts|mjs)$/.test(file) || /(?:^|\/)(?:admin|tests|__tests__)\//.test(file)) continue;
    found.push(...directImports(file, await readFile(path.join(src, file), 'utf8')));
  }
  assert.deepEqual(found, [], '여러 화면이 함께 쓰는 묶음이 쪼개져 다른 화면의 첫 화면 JS 가 늡니다(까닭은 src/lib/posts-late.ts 머리말)');
});
