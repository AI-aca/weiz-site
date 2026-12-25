/**
 * 공개 준비 검사: "도메인 하나만 넣으면 공개할 수 있는 상태"인지 가짜 자료로 실제 빌드해 본다(운영 DB · 배포 없음).
 *   ① 정식 주소로 빌드 — 검색이 열리고 모든 주소가 그 도메인   ② 테스트 주소(*.pages.dev)로 빌드 — 검색에서 모두 빠짐
 * 두 빌드 모두 산본센터를 감추고(FAKE_HIDDEN_CENTERS) 그 센터의 글 · 일정 · 실적은 DB 에 둔 채(FAKE_CENTER_CONTENT) 본다.
 * 보는 것: site-url.mjs checkDist · seo-pages.mjs checkSeoPages · hidden-centers.mjs + 아래 checkFakeContent(임시저장 글 · 감춘 일정).
 *
 *   node scripts/check/launch-build.mjs      (약 2분. dist 를 가짜 빌드로 덮는다 — 끝나면 npm run build 로 되돌린다)
 */
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDist } from './site-url.mjs';
import { checkSeoPages, readHead } from './seo-pages.mjs';
import { checkHiddenCenters } from './hidden-centers.mjs';
import { checkLeftovers } from './leftovers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
/** 지어낸 주소(예약된 .example · 테스트 꼬리). 공개 도메인은 원장님이 정한다 */
const BUILDS = [
  ['정식 주소', 'https://open-check.example'],
  ['테스트 주소', 'https://open-check.pages.dev'],
];
const HIDDEN = 'sanbon';
Object.assign(process.env, { FAKE_HIDDEN_CENTERS: HIDDEN, FAKE_CENTER_CONTENT: HIDDEN });

/** 가짜 자료와 견줌: 공개하지 않은 글 · 일정이 없고, 일정 설명은 그 종류(설명회 · 간담회 · 행사)를 말한다 */
export async function checkFakeContent(distDir, { posts, events }) {
  const errors = [];
  const files = (await readdir(distDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && /\.(html|xml|json|txt)$/.test(e.name)).map((e) => path.join(e.parentPath, e.name));
  const secret = [...posts.filter((p) => p.status !== 'published'), ...events.filter((e) => e.is_visible === false)].map((x) => x.title);
  for (const f of files) {
    const text = await readFile(f, 'utf8');
    for (const t of secret) if (text.includes(t)) errors.push(`${path.relative(distDir, f)}: 공개하지 않은 글이 있습니다(${t}).`);
  }
  const kinds = { briefing: '설명회', meeting: '간담회', other: '행사' };
  for (const e of events) {
    const html = await readFile(path.join(distDir, 'events', e.id, 'index.html'), 'utf8').catch(() => null);
    const desc = html && readHead(html).meta.description;
    if (html && !desc.includes(` ${kinds[e.kind]} · `)) errors.push(`/events/${e.id}/: 설명이 일정 종류(${kinds[e.kind]})와 다릅니다(${desc}).`);
  }
  return errors;
}

async function main() {
  const { FAKE_TABLES, FAKE_URL } = await import('../../verify/fake-data.mjs');
  let failed = 0;
  for (const [label, origin] of BUILDS) {
    const code = await new Promise((resolve) => {
      spawn(process.execPath, [path.join(ROOT, 'scripts/build-fake.mjs')], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PUBLIC_SITE_URL: origin } }).on('exit', resolve);
    });
    if (code !== 0) throw new Error(`${label} 빌드 실패(${code})`);
    const errors = [
      // 가짜 자료의 사진 주소(이 PC 의 가짜 서버)는 운영에서 Storage 주소가 되는 자리라 뺀다
      ...(await checkDist(DIST, origin)).filter((e) => !e.includes(`${new URL(FAKE_URL).origin.replace(/\d+$/, '')} 가 남아`)),
      ...(await checkSeoPages(DIST, origin)),
      ...(await checkHiddenCenters(DIST)).findings.map((f) => `${f.file}: ${f.message}`),
      ...(await checkFakeContent(DIST, FAKE_TABLES)),
    ];
    // 가짜 자료는 법인 정보가 비었고 글마다 [가짜]가 붙어 있다 — 배포 직전 문지기가 둘 다 잡아야 한다(실제 배포는 여기서 멈춘다)
    const left = (await checkLeftovers(DIST)).join('\n');
    for (const mark of ['센터 법인명]', '[가짜]']) if (!left.includes(mark)) errors.push(`자리표시 문지기(leftovers.mjs)가 ${mark} 를 놓쳤습니다.`);
    failed += errors.length;
    for (const e of errors) console.error(`✗ [${label}] ${e}`);
    console.log(`${label}(${origin}): ${errors.length ? `실패 ${errors.length}건` : '통과'}`);
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
