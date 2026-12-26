/**
 * 공개 준비 검사(seo-pages.mjs · launch-build.mjs checkFakeContent) 단위 시험: 작은 dist 를 만들어 하나씩 고장 내면 그 고장만 잡는지.
 * 실제 빌드로 보는 것은 launch-build.mjs(CI "공개 준비 검사").
 * 실행: node --test scripts/check/seo-pages.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkSeoPages, readHead } from './seo-pages.mjs';
import { checkFakeContent } from './launch-build.mjs';

const ORIGIN = 'https://open-check.example';
const EV = 'aaaaaaaa-0000-4000-8000-000000000001';

const NOINDEX = '<meta name="robots" content="noindex,nofollow">';
const page = ({ title, desc, url, canonical = url, image = '/og/default.jpg', ld = '', body = '', ogTitle = title }) =>
  `<html><head><title>${title}</title><meta name="description" content="${desc}">` +
  (canonical ? `<link rel="canonical" href="${ORIGIN}${canonical}"><meta property="og:url" content="${ORIGIN}${canonical}">` : NOINDEX) +
  `<meta property="og:title" content="${ogTitle}"><meta property="og:description" content="${desc}">${image ? `<meta property="og:image" content="${/^http/.test(image) ? image : ORIGIN + image}">` : ''}` +
  `${ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : ''}</head><body>${body}<a class="site-footer__admin" href="/admin/">관리자</a></body></html>`;

const HOME = { title: 'WEIZMANN 수학·과학', desc: '통합 홈페이지입니다.', url: '/', ld: { '@id': `${ORIGIN}/#organization`, url: `${ORIGIN}/` } };
const CENTER = { title: '송도센터 수학·과학 학원 | WEIZMANN', desc: '송도센터입니다.', url: '/songdo/', image: '/og/songdo.jpg' };
const VIEW = { title: '공지사항 | 송도센터 | WEIZMANN', desc: '송도센터 공지사항', canonical: null, image: '/og/songdo.jpg' };
const POST = { title: '[확정] 글 | 송도센터 | WEIZMANN', desc: '글 요약 <b>', url: '/songdo/notices/1/', image: '/og/songdo.jpg' };
const EVENT = { title: '일정 | 송도센터 일정 | WEIZMANN', desc: '송도센터 간담회 · 2099년', url: `/events/${EV}/`, image: '/og/songdo.jpg' };

/** 기본 dist 에 files 를 덮어 검사한다 */
async function check(files = {}, run = (dir, warn) => checkSeoPages(dir, ORIGIN, warn)) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'seo-pages-'));
  const all = {
    'index.html': page(HOME),
    'songdo/index.html': page(CENTER),
    'songdo/notices/view/index.html': page(VIEW),
    'songdo/notices/1/index.html': page(POST),
    [`events/${EV}/index.html`]: page(EVENT),
    '404.html': page({ title: '없는 쪽', desc: '없는 쪽입니다.', canonical: null }),
    'admin/index.html': '<title></title>',
    'og/default.jpg': 'x',
    'og/songdo.jpg': 'x',
    'rss.xml': `<rss><link>${ORIGIN}/</link></rss>`,
    'sitemap.xml': `<urlset>${['/', '/songdo/', '/songdo/notices/1/', `/events/${EV}/`].map((u) => `<loc>${ORIGIN}${u}</loc>`).join('')}</urlset>`,
    ...files,
  };
  const warnings = [];
  try {
    for (const [f, text] of Object.entries(all)) {
      if (text === null) continue;
      await mkdir(path.dirname(path.join(dir, f)), { recursive: true });
      await writeFile(path.join(dir, f), text, 'utf8');
    }
    return { errors: await run(dir, (m) => warnings.push(m)), warnings };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('머리 읽기: 설명 안의 > 와 &quot; 도 그대로 읽는다', () => {
  assert.equal(readHead('<head><meta name="description" content="a <b>b</b> &amp; &quot;c&quot;"></head>').meta.description, 'a <b>b</b> & "c"');
});

test('다 갖추면 통과 — 원장님이 쓴 글 제목의 대괄호 글자([확정])는 자리표시로 보지 않는다', async () => {
  assert.deepEqual(await check(), { errors: [], warnings: [] });
});

/** [이름, 덮을 파일, 오류에 있어야 할 글자] — 고장마다 오류가 꼭 하나 */
const BROKEN = [
  ['대체 주소에 공유 그림 없음', { 'songdo/notices/view/index.html': page({ ...VIEW, image: null }) }, '절대 주소가 아닙니다'],
  ['공유 제목이 쪽과 다름', { 'index.html': page({ ...HOME, ogTitle: '다른 제목' }) }, 'og:title'],
  ['센터 쪽에 통합 그림', { 'songdo/index.html': page({ ...CENTER, image: '/og/default.jpg' }) }, '그 센터 판이 아닙니다'],
  ['공유 그림 파일 없음', { 'og/songdo.jpg': null, 'songdo/index.html': page(CENTER) }, '그림 파일이 없습니다', 4],
  ['기본 그림이 /og/ 밖', { 'img/people.jpg': 'x', 'index.html': page({ ...HOME, image: '/img/people.jpg' }) }, '/og/ 의 판이어야'],
  ['고정 쪽 그림이 다른 주소', { 'songdo/index.html': page({ ...CENTER, image: 'https://old.example/og/songdo.jpg' }) }, `${ORIGIN} 주소가 아닙니다`],
  ['글 쪽 그림이 테스트 주소', { 'songdo/notices/1/index.html': page({ ...POST, image: 'https://weiz.pages.dev/og/songdo.jpg' }) }, '그림이 임시 주소'],
  ['글 대체 주소가 검색에 열림', { 'songdo/notices/view/index.html': page(VIEW).replace(NOINDEX, '') }, '검색 제외(robots noindex)가 없습니다'],
  ['일정 대체 주소가 검색에 열림', { 'songdo/notices/event/index.html': page({ ...VIEW, title: '일정 | 송도센터', desc: '송도센터 일정' }).replace(NOINDEX, '') }, '검색 제외(robots noindex)가 없습니다'],
  ['센터 이름 없는 제목', { 'songdo/notices/1/index.html': page({ ...POST, title: '글 | WEIZMANN' }) }, '센터 이름(송도센터)이 없습니다'],
  ['일정 제목에 센터 이름 없음', { [`events/${EV}/index.html`]: page({ ...EVENT, title: '일정 | WEIZMANN' }) }, '일정 쪽의 제목에 센터 이름이 없습니다'],
  ['글 설명이 쪽 이름뿐', { 'songdo/notices/1/index.html': page({ ...POST, desc: VIEW.desc }) }, '다른 글과 겹칩니다'],
  ['고정 쪽 설명이 자리표시', { 'songdo/index.html': page({ ...CENTER, desc: '[송도센터 설명 문구 확정 필요]' }) }, '자리표시입니다'],
  ['고정 쪽끼리 설명이 같음', { 'songdo/index.html': page({ ...CENTER, desc: HOME.desc }) }, '설명이 / 과 같습니다'],
  ['구조 정보에 다른 주소', { 'index.html': page({ ...HOME, ld: { url: 'https://other.example/' } }) }, '구조 정보 url'],
  ['대표 주소의 쪽이 없음', { [`events/${EV}/index.html`]: page({ ...EVENT, canonical: '/songdo/notices/9/' }), 'sitemap.xml': `<loc>${ORIGIN}/</loc><loc>${ORIGIN}/songdo/</loc><loc>${ORIGIN}/songdo/notices/1/</loc>` }, '대표 주소의 쪽이 없습니다'],
  ['sitemap 에서 빠짐', { 'sitemap.xml': `<loc>${ORIGIN}/</loc><loc>${ORIGIN}/songdo/</loc><loc>${ORIGIN}/songdo/notices/1/</loc>` }, '빠진 쪽이 있습니다'],
  ['sitemap 에 대체 주소', { 'sitemap.xml': ['/', '/songdo/', '/songdo/notices/1/', `/events/${EV}/`, '/songdo/notices/view/'].map((u) => `<loc>${ORIGIN}${u}</loc>`).join('') }, '검색에 넣을 쪽이 아닌'],
  ['센터 RSS 링크가 경로뿐', { 'songdo/rss.xml': '<link>/songdo/</link>' }, 'songdo/rss.xml'],
  ['스크립트에 테스트 주소가 적힘', { '_astro/a.js': 'fetch("https://weiz.pages.dev/x")' }, '다른 임시 주소'],
  ['고정 쪽에 관리자 링크', { 'index.html': page({ ...HOME, body: '<a href="/admin/write/">x</a>' }) }, '관리자 주소로 가는 링크'],
];
for (const [name, files, want, count = 1] of BROKEN) {
  test(`잡는다: ${name}`, async () => {
    const { errors } = await check(files);
    assert.equal(errors.length, count, errors.join('\n') || '오류가 없음');
    assert.ok(errors.every((e) => e.includes(want)), errors.join('\n'));
  });
}

test('글이 0건인 목록은 sitemap 에 없어야 통과하고, 글이 생기면 있어야 통과한다', async () => {
  const LIST = { title: '센터 이야기 | 송도센터 | WEIZMANN', desc: '송도센터의 소식입니다.', url: '/songdo/stories/', image: '/og/songdo.jpg' };
  const zero = page({ ...LIST, body: '<div class="container plist" data-list-empty data-post-list>준비 중입니다</div>' });
  const one = page({ ...LIST, body: '<div class="container plist" data-post-list>data-list-empty</div>' });
  const locs = ['/', '/songdo/', '/songdo/notices/1/', `/events/${EV}/`].map((u) => `<loc>${ORIGIN}${u}</loc>`).join('');
  const withList = `${locs}<loc>${ORIGIN}/songdo/stories/</loc>`;
  const run = async (html, map) => (await check({ 'songdo/stories/index.html': html, 'sitemap.xml': map })).errors;
  assert.deepEqual(await run(zero, locs), [], '0건인 목록이 sitemap 에 없다고 배포를 막음');
  assert.match((await run(zero, withList)).join(), /검색에 넣을 쪽이 아닌/);
  assert.deepEqual(await run(one, withList), []);
  assert.match((await run(one, locs)).join(), /빠진 쪽이 있습니다/);
});

test('글 쪽의 대표 이미지는 다른 주소(Storage)여도 된다', async () => {
  assert.deepEqual(await check({ 'songdo/notices/1/index.html': page({ ...POST, image: 'https://files.example/media/a.webp' }) }), { errors: [], warnings: [] });
});

test('글 본문의 임시 주소 · 관리자 링크는 알림만(배포를 막지 않음)', async () => {
  const { errors, warnings } = await check({ 'songdo/notices/1/index.html': page({ ...POST, body: '<a href="https://weiz.pages.dev/admin/">x</a>' }) });
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 2, warnings.join('\n'));
});

test('가짜 자료와 견줌: 임시저장 글이 새거나 간담회를 설명회라고 하면 잡는다', async () => {
  const data = { posts: [{ title: '임시저장 글', status: 'draft' }, { title: '글', status: 'published' }], events: [{ id: EV, kind: 'meeting', title: '일정' }] };
  const run = (dir) => checkFakeContent(dir, data);
  assert.deepEqual((await check({}, run)).errors, []);
  const leak = (await check({ 'post-find/songdo.json': '["임시저장 글"]' }, run)).errors;
  assert.equal(leak.length, 1, leak.join('\n'));
  const kind = (await check({ [`events/${EV}/index.html`]: page({ ...EVENT, desc: '송도센터 설명회 · 2099년' }) }, run)).errors;
  assert.equal(kind.length, 1, kind.join('\n'));
});
