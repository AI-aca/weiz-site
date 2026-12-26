/**
 * 공개 준비 검사: "도메인 하나만 넣으면 공개할 수 있는 상태"인지 가짜 자료로 실제 빌드해 본다(운영 DB · 배포 없음).
 *   ① 정식 주소로 빌드 — 검색이 열리고 모든 주소가 그 도메인   ② 테스트 주소(*.pages.dev)로 빌드 — 검색에서 모두 빠짐
 * 두 빌드 모두 산본센터를 감추고(FAKE_HIDDEN_CENTERS) 그 센터의 글 · 일정 · 실적은 DB 에 둔 채(FAKE_CENTER_CONTENT) 본다.
 * 보는 것: site-url.mjs checkDist · seo-pages.mjs checkSeoPages · hidden-centers.mjs + 아래 checkFakeContent(임시저장 글 · 감춘 일정 · 글마다 공유 그림 · 센터 구조 정보 = DB 값).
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
Object.assign(process.env, { FAKE_HIDDEN_CENTERS: HIDDEN, FAKE_CENTER_CONTENT: HIDDEN, FAKE_CENTER_FACTS: '1', FAKE_EVENT_PLACES: '1' });

/**
 * 가짜 자료와 견줌: 공개하지 않은 글 · 일정이 없고, 일정 설명은 그 종류(설명회 · 간담회 · 행사)를 말한다.
 * 공개한 글은 쪽이 있고, 공유 그림이 대표 사진(저장소의 WebP · PNG 는 그 JPG 판, 없으면 센터 판 · 통합 판)이며, 설명에 본문 기호(:::)가 없다.
 * 구조 정보의 센터 이름 · 주소 · 전화(첫 번호)는 DB 값과 같고(통합 · 센터 첫 화면), 감춘 센터는 없다. 센터 일정에는 일정 구조 정보가 있다 —
 * 센터 안이면 센터 주소, 바깥 장소(회관) · 온라인이면 주소 · 좌표 없이 적은 장소 글자만(PR 404 채점).
 */
export async function checkFakeContent(distDir, { posts, events, centers = [] }) {
  const errors = [];
  /** 그 쪽의 일정 구조 정보가 자료의 장소와 맞는가. 가짜 자료의 바깥 장소는 "회관", 온라인은 "온라인"이 들어 있다 */
  const placeError = (html, e) => {
    const host = centers.find((c) => c.id === e.center_id && c.is_visible && c.address);
    if (!host) return null;
    const ld = readHead(html).ld.flatMap((t) => [JSON.parse(t)].flat()).find((n) => n['@type'] === 'Event');
    if (!ld) return '일정 구조 정보가 없습니다';
    const online = /온라인/.test(e.location ?? '');
    if (!online && !/회관/.test(e.location ?? '')) return ld.location?.address?.streetAddress === host.address ? null : '구조 정보의 주소가 센터 주소와 다릅니다';
    if (ld.location?.address || ld.location?.geo) return `센터가 아닌 곳(${e.location})에서 여는데 구조 정보에 주소 · 좌표가 있습니다`;
    if (ld.location?.name !== e.location) return `구조 정보의 장소가 자료(${e.location})와 다릅니다`;
    return /Online/.test(ld.eventAttendanceMode ?? '') === online ? null : `구조 정보의 여는 방법이 장소(${e.location})와 다릅니다`;
  };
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
    const wrong = html && placeError(html, e);
    if (wrong) errors.push(`/events/${e.id}/: ${wrong}.`);
    if (html && !desc.includes(` ${kinds[e.kind]} · `)) errors.push(`/events/${e.id}/: 설명이 일정 종류(${kinds[e.kind]})와 다릅니다(${desc}).`);
  }
  const shown = centers.filter((c) => c.is_visible);
  const kindPath = { story: 'stories', notice: 'notices', admission: 'admission' };
  for (const p of centers.length ? posts.filter((x) => x.status === 'published' && (x.center_id === null || shown.some((c) => c.id === x.center_id))) : []) {
    const page = `${p.center_id ? `${p.center_id}/` : ''}${kindPath[p.type]}/${p.id}/`;
    const html = await readFile(path.join(distDir, page, 'index.html'), 'utf8').catch(() => null);
    if (!html) {
      errors.push(`/${page}: 공개한 글의 쪽이 없습니다.`);
      continue;
    }
    const { meta } = readHead(html);
    const image = meta['og:image'] ?? '';
    const stored = /\/storage\/v1\/object\/public\/media\//.test(p.cover_url ?? '');
    if (stored && !/\.jpe?g$/i.test(p.cover_url) ? !/\/_covers\/[0-9a-f]{16}-\d+\.jpg$/.test(image) : p.cover_url ? image !== p.cover_url : !image.endsWith(`/og/${p.center_id ?? 'default'}.jpg`)) errors.push(`/${page}: 공유 그림이 그 글의 대표 사진(없으면 센터 · 통합 판)이 아닙니다(${image}).`);
    if (stored && !meta['og:image:width']) errors.push(`/${page}: 대표 사진의 크기(og:image:width)가 없습니다.`);
    if (meta['og:type'] !== 'article') errors.push(`/${page}: og:type 이 article 이 아닙니다.`);
    // 안내 글이 있는 일정의 대표 주소는 글 쪽이다 — 일정 구조 정보도 글 쪽에 있어야 검색이 읽는다
    const pair = p.center_id && events.find((e) => e.id === p.event_id);
    const wrong = pair && placeError(html, pair);
    if (wrong) errors.push(`/${page}: ${wrong}.`);
    if (/:::/.test(meta.description ?? '')) errors.push(`/${page}: 설명에 본문 기호가 있습니다(${meta.description}).`);
  }
  for (const [page, want] of centers.length ? [['', shown], ...shown.map((c) => [`${c.id}/`, [c]])] : []) {
    const html = await readFile(path.join(distDir, page, 'index.html'), 'utf8').catch(() => '');
    const orgs = readHead(html).ld.flatMap((t) => [JSON.parse(t)].flat()).flatMap((n) => (n['@type'] === 'EducationalOrganization' ? [n] : (n.subOrganization ?? [])));
    if (orgs.length !== want.length) errors.push(`/${page}: 구조 정보의 센터가 ${orgs.length}곳입니다(${want.length}곳이어야 함).`);
    for (const c of want) {
      const o = orgs.find((x) => x.name?.endsWith(` ${c.name}`));
      const got = [o?.address?.streetAddress ?? null, o?.telephone ?? null, o?.openingHours?.join() ?? null];
      const db = [c.address, c.phone?.split(/[/,]/)[0].trim() ?? null, c.hours];
      if (!o || got.join('|') !== db.join('|')) errors.push(`/${page}: 구조 정보의 ${c.name} 주소 · 전화 · 운영시간이 DB 와 다릅니다(${got.join(' | ')} ≠ ${db.join(' | ')}).`);
    }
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
