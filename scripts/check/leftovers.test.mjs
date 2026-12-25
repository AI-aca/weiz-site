/**
 * 배포 직전 자리표시 문지기(scripts/check/leftovers.mjs) 시험.
 *   1) site-url.mjs --dist 를 실제로 돌려: 정식 주소 빌드에 자리표시 · [샘플] 이 남으면 배포를 막고, 테스트 주소면 알림만 하는지
 *   2) 원장님이 쓴 글의 대괄호로는 막지 않는지   3) src 의 코드가 적는 자리표시를 문지기가 모두 아는지
 * 실행: node --test scripts/check/leftovers.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const gate = await import('./leftovers.mjs').catch(() => ({ checkLeftovers: async () => [], isCodeMark: () => false }));

/** 검사 스크립트만 옮긴 임시 저장소에서 site-url.mjs --dist 를 돌린다(이 저장소의 dist 를 건드리지 않게) */
async function runGate(origin, pages) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'leftovers-'));
  try {
    for (const d of ['scripts/check', 'src/components/seo', 'src/data']) await cp(path.join(ROOT, d), path.join(dir, d), { recursive: true });
    await cp(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
    for (const [page, body] of Object.entries(pages)) {
      await mkdir(path.join(dir, 'dist', page), { recursive: true });
      await writeFile(path.join(dir, 'dist', page, 'index.html'), `<html><head><title>쪽</title></head><body>${body}</body></html>`);
    }
    const r = spawnSync(process.execPath, ['scripts/check/site-url.mjs', '--dist'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PUBLIC_SITE_URL: origin } });
    return { code: r.status, err: r.stderr };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const PAGES = { '': '<p>[샘플] 겨울 특강</p>', privacy: '<p>[시행일 — 확정 필요]</p><dd>[송도센터 학원 등록번호 · 관할 교육지원청]</dd>', admin: '<p>[송도센터 법인명]</p>' };

test('정식 주소 빌드: 시행일 · 학원 등록번호 자리표시와 [샘플] 이 남으면 배포를 막는 오류로 나온다', async () => {
  const r = await runGate('https://open-check.kr', PAGES);
  assert.equal(r.code, 1);
  for (const s of ['[시행일 — 확정 필요] — /privacy/', '[송도센터 학원 등록번호 · 관할 교육지원청] — /privacy/', '[샘플] — /']) assert.match(r.err, new RegExp(`^✗ .*${s.replace(/[[\]/]/g, '\\$&')}`, 'm'));
  assert.doesNotMatch(r.err, /법인명/, '관리자 쪽은 보지 않는다');
});

test('테스트 주소 빌드: 같은 글자를 알림으로만 적는다', async () => {
  const r = await runGate('https://open-check.pages.dev', PAGES);
  assert.match(r.err, /^알림\(배포는 막지 않음\): .*\[시행일 — 확정 필요\]/m);
  assert.doesNotMatch(r.err, /^✗ .*시행일/m);
});

test('사람이 쓴 글의 대괄호로는 막지 않는다', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'leftovers-'));
  try {
    const put = async (page, body) => {
      await mkdir(path.join(dir, page), { recursive: true });
      await writeFile(path.join(dir, page, 'index.html'), body);
    };
    await put('songdo/notices', '<a>[필독] 휴원 안내</a><a>[송도센터] 겨울 특강</a><a>[예약 필요] 설명회</a><a>[송도센터 설명회] 안내</a><a>[2학기] 시간표</a>');
    await put('songdo/notices/12', '<p>[운영 시간] 평일 14시부터</p><p>[송도센터 주소] 안내</p>');
    assert.deepEqual(await gate.checkLeftovers(dir), []);
    await put('songdo/notices/13', '<h1>[샘플] 공지</h1>');
    await put('songdo', '<dd>[운영 시간]</dd>');
    assert.equal((await gate.checkLeftovers(dir)).length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('src 의 방문자 코드가 적는 [자리표시]를 문지기가 모두 안다(새로 더하면 leftovers.mjs 도 고친다)', async () => {
  const unknown = [];
  let known = 0;
  for (const e of await readdir(path.join(ROOT, 'src'), { recursive: true, withFileTypes: true })) {
    const rel = path.relative(ROOT, path.join(e.parentPath, e.name)).split(path.sep).join('/');
    if (!e.isFile() || !/\.(astro|ts)$/.test(rel) || /__tests__|\/tests\/|^src\/lib\/admin\/|^src\/pages\/admin\/|ai-guard|\/tone/.test(rel)) continue;
    const code = (await readFile(path.join(ROOT, rel), 'utf8')).replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/.*$/gm, '$1').replace(/^.*console\.\w+\(.*$/gm, '');
    // 따옴표 · 백틱 · 태그 바로 뒤에서 여는 대괄호가 닫힐 때까지. ${센터.name} 은 센터 이름, 다른 끼움은 빼고 본다
    for (const m of code.matchAll(/['"`>]\s*(\[[^[\]\n]*[가-힣][^[\]\n]*\])/g)) {
      const mark = m[1].replace(/\$?\{(?:c|center|call)\.name\}/g, '송도센터');
      if (/\$\{(?!what)/.test(mark) || /[|\\^]|^\[data-/.test(mark)) continue;
      if (mark.includes('${what}') || gate.isCodeMark(mark)) known += 1;
      else unknown.push(`${rel}: ${mark}`);
    }
    // 바닥글: `[${c.name} ${what}]` 의 what
    if (rel.endsWith('/Footer.astro')) for (const m of code.matchAll(/row\('[^']+', [\w.]+, '([^']+)'\)/g)) if (!gate.isCodeMark(`[송도센터 ${m[1]}]`)) unknown.push(`${rel}: ${m[1]}`);
  }
  assert.deepEqual(unknown, []);
  assert.ok(known >= 12, `자리표시를 ${known}개만 찾음 — 찾는 꼴이 코드와 어긋났습니다`);
});
