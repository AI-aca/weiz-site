/**
 * 드문 글자 빌드 시험(검사 10 의 DB 글자 자리 빠짐 잡기): 가짜 Supabase 의 관리자 글자 칸을 모두 드문 음절로 바꿔
 * (verify/fake-data.mjs rareGlyphTables — 글 · 일정 · 실적 줄 · 센터 정보) 빌드한 dist 에서
 *   1) 관리자 밖 모든 쪽(index.html)의 첫 페인트 전 글자 검사(budget.mjs firstPaintGlyphs)가 0건이어야 한다
 *      — 드문 음절은 s 조각 밖이라, DB 글자인데 [data-db-text] 표시가 없는 자리가 있으면 여기서 걸린다.
 *   2) DB 글자 자리(DB_TEXT_SELECTOR) 안의 한글은 드문 음절이거나 DB 값에서 나온 날짜 · 센터 이름뿐이어야 한다
 *      — 표시가 고정 문구(빈 상태 · 칩 · 단추)까지 싸면 걸린다.
 *   3) 헛시험 막기: 드문 음절이 HTML 과 DB 글자 자리에 실제로 나와야 한다.
 * 새 DB 글자 자리를 만들면 이 시험이 표시 빠짐을 잡는다. 결과 dist 는 시험용이다 — 끝나면 npm run build 로 다시 빌드한다
 * (ci:local 은 restore-build 가 한다).
 *
 * 실행: node scripts/check/db-glyphs.mjs   (가짜 서버 포트: FAKE_SUPABASE_PORT, 기본 54329)
 *       node scripts/check/db-glyphs.mjs --no-build   (이미 만든 드문 글자 dist 로 검사만 — 표시를 고치며 다시 볼 때)
 */
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase } from '../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES, FAKE_URL, RARE_GLYPHS, rareGlyphTables } from '../../verify/fake-data.mjs';
import { firstPaintGlyphs } from './budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const tables = rareGlyphTables(FAKE_TABLES);

/** DB 값에서 나온 글자로 DB 글자 자리 안에 있어도 되는 것: 날짜(해 · 월 · 일 · 요일) · 센터 이름 · '통합'(center_id 없음). */
const ALLOWED = new Set([...'년월일화수목금토', ...'통합', ...FAKE_TABLES.centers.map((c) => c.name).join('')]);

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const build = !process.argv.includes('--no-build');
const server = build ? await startFakeSupabase({ port: FAKE_PORT, data: tables, files: FAKE_FILES }) : null;
if (build) console.log(`가짜 Supabase(드문 글자): ${FAKE_URL}`);
const code = !build ? 0 : await new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', PUBLIC_SUPABASE_URL: FAKE_URL, PUBLIC_SUPABASE_ANON_KEY: 'fake-anon-key-for-tests' },
  });
  child.on('exit', (c) => resolve(c ?? 1));
});
server?.close();
if (code !== 0) {
  console.error('✗ 드문 글자 빌드 실패');
  process.exit(code);
}

const files = await walk(DIST);
const html = files.filter((f) => f.endsWith('.html'));
const rareRe = new RegExp(`[${RARE_GLYPHS}]`);
let rarePages = 0;
for (const f of html) if (!path.relative(DIST, f).startsWith('admin') && rareRe.test(await readFile(f, 'utf8'))) rarePages++;

const { findings, skipped, markers } = await firstPaintGlyphs(DIST, html, { allPages: true, markers: true });
const fails = [];
if (skipped) fails.push(skipped);
if (rarePages < 5) fails.push(`드문 음절이 든 쪽이 ${rarePages}개뿐입니다(가짜 자료가 화면에 안 나옴 — 헛시험).`);
if (!markers.some((m) => rareRe.test(m.text))) fails.push('DB 글자 자리 안에 드문 음절이 하나도 없습니다(헛시험).');
for (const f of findings) fails.push(`${f.file}: ${f.message}`);
const wrapped = new Map();
for (const m of markers) {
  const extra = [...new Set([...m.text].filter((ch) => /[가-힣]/.test(ch) && !RARE_GLYPHS.includes(ch) && !ALLOWED.has(ch)))].join('');
  if (extra && !wrapped.has(m.text)) wrapped.set(m.text, `${m.url}: DB 글자 자리 안에 고정 문구 글자 "${extra}" — "${m.text.slice(0, 40)}". 표시([data-db-text])를 DB 글자만 싸는 가장 안쪽 요소로 옮기세요.`);
}
fails.push(...wrapped.values());

console.log(`드문 음절이 든 쪽 ${rarePages}개 · DB 글자 자리 ${markers.length}곳 · 첫 페인트 전 글자 위반 ${findings.length}건`);
if (fails.length) {
  for (const f of fails) console.error(`✗ ${f}`);
  process.exit(1);
}
console.log('✓ 드문 글자 빌드: DB 글자 자리 표시 빠짐 · 고정 문구 감쌈 없음');
