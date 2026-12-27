/**
 * 글(공지사항·센터 이야기·입시정보) 화면 가짜 응답 시험 — 실제 DB 에 닿지 않는다.
 * 빌드 때 가짜 글로 정적 글 페이지를 만들고(scripts/build-fake.mjs), 브라우저 조회는 Playwright 가 가로채
 * verify/fake-data.mjs 의 가짜 글(+ 빌드 뒤 발행된 글 1개)로 답한다.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test src/components/posts/tests/posts.e2e.mjs
 * 캡처: reports/posts-fake/*.png
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import sharp from 'sharp';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { STALL_WAIT_MS, firstScreenLaid, idle, stallSafe } from '../../../../scripts/lib/stall-safe.mjs';
import { AxeBuilder } from '@axe-core/playwright';
import { settleMotion } from '../../../../scripts/lib/settled.mjs';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';
import {
  ADMISSION_POSTS,
  BUNDLE_POSTS,
  BUNDLE_TALL,
  CLASS_POSTS,
  CONCEPT_POSTS,
  EV_CLOSED,
  EV_HUB,
  EV_BARE,
  EV_OPEN,
  EV_PAST,
  EVENT_POSTS,
  FACTS_POSTS,
  FAKE_EVENTS,
  FAKE_FILES,
  FAKE_TABLES,
  LATE_POSTS,
  LONG_CLASS_NAME,
  LONG_FACT_LESSON,
  LONG_FACT_LINE,
  LONG_FACT_SENTENCE,
  LONG_FACT_TOPIC,
  NL_LONG_TITLE,
  NL_POSTS,
  FAKE_URL,
  LONG_PATH,
  TALL_PATH,
  STORAGE_COVER_PATH,
} from '../../../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const PORT = Number(process.env.POSTS_PORT ?? 4392);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = path.join(ROOT, 'reports', 'posts-fake');
const DATA = { ...FAKE_TABLES, posts: [...FAKE_TABLES.posts, ...LATE_POSTS] };
/**
 * 빌드 HTML 은 블록 사이에 줄바꿈 하나를 넣고(postBlocksToHtml join('\n')) 브라우저 그리기는 넣지 않는다.
 * 같은 마크업 비교에서는 태그와 태그 사이 줄바꿈만 뺀다 — 글자 안의 줄바꿈 차이는 지우지 않아 비교가 잡는다(2026-12-07 채점 R9).
 */
const BETWEEN_BLOCKS = />\n</g;
/** 입시정보 글 제목(발행일 최신 순): 301 · 302 + 입시정보 틀 가짜 글 311~316(통합 메인은 앞 4개) */
const ADMISSION_TITLES = ['[가짜] 영재학교 입시정보', '[가짜] 과학고 입시정보', ...ADMISSION_POSTS.map((p) => p.title)];

let server;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다
const methods = [];
/** 브라우저가 보낸 조회 주소(events 조회가 정원 칸을 고르지 않는지 본다 — 5F-2 앞 조건) */
const urls = [];

before(async () => {
  await mkdir(SHOTS, { recursive: true });
  server = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/`)).ok) break;
    } catch {
      // 서버가 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  const html = await (await fetch(`${BASE}/songdo/stories/101/`)).text();
  assert.ok(html.includes('[가짜]'), '가짜 글 정적 페이지가 없습니다. node scripts/build-fake.mjs 로 먼저 빌드하세요.');
  browser = stallSafe(await chromium.launch()); // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
  pages = trackPages(browser);
});

afterEach(() => pages.closeAll());
after(async () => {
  await browser?.close();
  server?.kill();
});

/** networkidle 상한을 넘겼을 때 기다리는 실제 조건(평소에도 기다림 — 목록 다시 조회 끝 표시) */
const LIST_LOADED = '[data-post-list][data-loaded]';

/** data: 브라우저 조회에 돌려줄 표(기본 DATA). missing: 404(gone 으로 바꿈)로 줄 가짜 파일 경로. sealed: 저장소가 다른 출처에 답을 읽게 하지 않음. */
async function open(pathname, width = 390, { data = DATA, init = null, delay = 0, tz = undefined, missing = [], noCovers = false, slow = [], cut = [], gone = 404, sealed = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: tz });
  await context.route('**/rest/v1/**', async (route) => {
    // delay: 느린 회선처럼 응답을 늦춘다(조회 결과가 첫 그리기 뒤에 오는 상황).
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const req = route.request();
    methods.push(req.method());
    urls.push(decodeURIComponent(req.url()));
    let rows;
    try { rows = respond(req.url(), data); } catch (e) { if (e.status) return route.fulfill({ status: e.status, json: e.body }); throw e; } // 가짜 DB 거절(events 칸별 권한 401 42501)
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await context.route('**/fake/**', async (route) => {
    const at = new URL(route.request().url()).pathname;
    // slow: 느린 회선처럼 이 파일만 2초 늦게(받기 전 자리 시험)
    if (slow.includes(at)) await new Promise((r) => setTimeout(r, 2000));
    // cut: 회선이 끊긴 사진(지워진 것은 아님)
    if (cut.includes(at)) return route.abort('connectionfailed');
    // missing: 보관함에서 지워진 사진처럼 404 로 준다(못 불러온 사진 감추기 시험)
    const file = missing.includes(at) ? null : FAKE_FILES[at];
    const headers = sealed ? { 'access-control-allow-origin': 'https://other.invalid' } : {};
    return file ? route.fulfill({ status: 200, contentType: file.type, headers, body: file.body }) : route.fulfill({ status: gone, contentType: 'application/json', headers, body: '{"statusCode":"404","error":"not_found"}' });
  });
  // noCovers: 빌드 때 만든 작은 판(/_covers/)이 없는 배포처럼 404 로 준다(원본으로 되돌아가기 시험)
  if (noCovers) await context.route('**/_covers/**', (route) => route.fulfill({ status: 404, body: '' }));
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 브라우저가 낸 요청 주소(쪽을 열기 전부터 — load 바로 뒤 일도 놓치지 않게)
  const asked = [];
  /** 요청이 나간 때(주소 → 처음 나간 시각) */
  const askedAt = new Map();
  page.on('request', (r) => {
    asked.push(r.url());
    if (!askedAt.has(r.url())) askedAt.set(r.url(), Date.now());
  });
  await page.goto(BASE + pathname);
  return { page, errors, context, asked, askedAt };
}

async function axe(page, label) {
  const result = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
}

test('센터 이야기 목록: 카드 · 분류 거르기 · 임시저장/다른 센터 제외 · 빌드 뒤 글은 대체 주소', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/stories/', width);
    await page.waitForFunction(() => [...document.querySelectorAll('[data-list] [data-slot="title"]')].some((el) => el.textContent === '[가짜] 빌드 뒤 발행된 글'));
    const titles = await page.locator('[data-list] [data-slot="title"]').allTextContents();
    // 송도 센터 이야기 6(101~105 · 내신분석 표 글 109) + 빌드 뒤 글 108 + 요점 상자 틀 글(수업 살펴보기 · 우수 학습노트) + 사진 묶음 글 251 · 252 + [참고] 상자 글 241~243
    assert.equal(titles.length, 7 + FACTS_POSTS.filter((p) => p.type === 'story').length + BUNDLE_POSTS.length + CONCEPT_POSTS.length);
    assert.ok(!titles.includes('[가짜] 임시저장 글') && !titles.includes('[가짜] 청라 이모저모'));
    assert.equal(await page.locator('[data-list] a', { hasText: '빌드 뒤 발행된 글' }).getAttribute('href'), '/songdo/stories/view/?no=108');
    assert.equal(await page.locator('[data-list] img[src="x"]').count(), 0);
    assert.equal(await page.title(), '센터 이야기 | 송도센터 | WEIZMANN');
    await axe(page, `센터 이야기 목록 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `songdo-stories-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }

  const { page, context } = await open(`/songdo/stories/?category=${encodeURIComponent('내신 우수자')}`);
  await page.waitForFunction(() => document.querySelectorAll('[data-list] li').length === 1);
  assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 내신 우수자 소식']);
  assert.equal(await page.locator('[data-category="내신 우수자"]').getAttribute('aria-current'), 'true');
  await context.close();
});

test('센터 공지 목록: 통합 공지 포함, 고정 먼저', async () => {
  // 글이 한 쪽(20건) 안이면 빌드 HTML 에도 [더 보기]가 없다 — 안내 글 없는 일정 카드는 쪽 수에 세지 않음(최신 조회 뒤와 같게)
  const built = await (await fetch(`${BASE}/songdo/notices/`)).text();
  assert.match(built, /<button class="plist__more"[^>]*\shidden[\s>]/, '빌드 HTML 에 쓸데없는 [더 보기]');
  const { page, errors, context } = await open('/songdo/notices/');
  await idle(page, LIST_LOADED);
  const rows = await page.locator('[data-list] > li.pcard').allTextContents();
  // 송도 공지 2(201 · 202) + 통합 공지 1(203) + 학급개설안내 틀 시험 글 3(211~213) + 소식지 틀 시험 글 4(221~224)
  // + 설명회·간담회 안내 글 4(송도 231~233 + 통합 234) + 낱말로 사진을 고르는 일반 공지 1(209) + 일반 공지 틀 시험 글(261 …, 발행일이 가장 앞이라 맨 뒤)
  const noticeFacts = FACTS_POSTS.filter((p) => p.type === 'notice').length;
  // 안내 글 없는 일정(235)은 고정 글 바로 뒤에 카드로 — 이것을 빼고 나머지 차례를 본다(원장님 결정 2026-12-24)
  assert.ok(rows[1].includes('[가짜] 안내 글 없는 설명회') && /2099년\s8월\s20일/.test(rows[1]), rows[1]);
  rows.splice(1, 1);
  assert.equal(rows.length, 3 + CLASS_POSTS.length + NL_POSTS.length + EVENT_POSTS.length + 1 + noticeFacts);
  assert.ok(rows.slice(3, 3 + CLASS_POSTS.length).every((r) => r.includes('[가짜] 학급개설안내')), '틀 글도 목록 줄이 깨지지 않음');
  const nlEnd = 3 + CLASS_POSTS.length + NL_POSTS.length;
  assert.ok(rows.slice(3 + CLASS_POSTS.length, nlEnd).every((r) => r.includes('소식지')), '소식지 글도 목록 줄이 깨지지 않음');
  const evEnd = nlEnd + EVENT_POSTS.length;
  assert.ok(rows.slice(nlEnd, evEnd).every((r) => r.includes('안내')), '안내 글도 목록 줄이 깨지지 않음');
  assert.ok(rows[evEnd].includes('[가짜] 겨울방학 일정 알림') && rows[evEnd].includes('일반 공지'), '낱말로 사진을 고르는 일반 공지(209)');
  assert.ok(rows.slice(evEnd + 1).every((r) => r.includes('[가짜] 일반 공지')), '일반 공지 틀 글도 목록 줄이 깨지지 않음');
  assert.ok(rows.slice(nlEnd, evEnd).some((r) => /통합/.test(r) && r.includes('[가짜] 5개 센터 통합 설명회 안내')), '통합 안내 글이 센터 공지에 함께');
  assert.match(rows[0], /고정/);
  assert.ok(rows.some((r) => /통합/.test(r) && r.includes('[가짜] 통합 공지')));
  assert.deepEqual(errors, []);
  await context.close();
});

test('글 목록 · 센터 메인 공지 · 이야기 최신 조회: 빌드 때 그린 카드와 같으면 떼거나 새 카드로 바꾸지 않는다(다시 배치 · 긴 작업을 줄임 — 송도 공지 목록 · 센터 메인 TBT, 방문자 다듬기 2)', async () => {
  for (const pathname of ['/songdo/notices/', '/notices/', '/songdo/']) {
    const init = () => {
      window.__lost = 0;
      document.addEventListener('DOMContentLoaded', () => {
        for (const list of document.querySelectorAll('[data-post-list] [data-list], [data-center-notices] [data-list], [data-center-stories] [data-list]')) {
          const before = new Set(list.children);
          new MutationObserver((records) => {
            for (const r of records) for (const n of r.removedNodes) if (before.has(n)) window.__lost += 1;
          }).observe(list, { childList: true });
        }
      });
    };
    // 빌드 때와 같은 자료(DATA 의 LATE_POSTS 는 빌드 뒤 글이라 카드가 실제로 바뀐다)
    const { page, errors, context } = await open(pathname, 390, { init, data: FAKE_TABLES });
    if (pathname === '/songdo/') {
      // 센터 메인 공지 · 이야기 칸은 화면에 가까워질 때 조회한다
      for (const sel of ['[data-center-stories]', '[data-center-notices]']) {
        await page.locator(sel).scrollIntoViewIfNeeded();
        await page.locator(`${sel}[data-loaded="ok"]`).waitFor({ timeout: 15_000 });
      }
    } else await idle(page, LIST_LOADED);
    // 같은 자료라 카드는 그대로: 빌드 때 카드를 뗀 수 0 (전에는 replaceChildren 이 모든 카드를 떼었다 붙이거나 새 카드로 바꿨다)
    assert.equal(await page.evaluate(() => window.__lost), 0, `${pathname}: 같은 카드를 떼거나 새 카드로 바꿈`);
    assert.ok((await page.locator('[data-list] > li.pcard').count()) > 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('글 목록 첫 화면 뒤 카드 그리기 미룸(송도 공지 목록 성능, 방문자 다듬기 2): 4번째 카드부터 content-visibility auto · 어림 높이는 실제와 ±30px · 새로 고침해도 보던 카드 자리 그대로 (360 · 768 · 1280)', async () => {
  for (const width of [360, 768, 1280]) {
    const { page, errors, context } = await open('/songdo/notices/', width, { data: FAKE_TABLES });
    await idle(page, LIST_LOADED);
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('[data-post-list] [data-list] > li')].map((li) => {
        const s = getComputedStyle(li);
        return { cv: s.contentVisibility, est: parseFloat(s.containIntrinsicHeight.replace('auto ', '')), h: li.getBoundingClientRect().height };
      }),
    );
    assert.ok(cards.length >= 8, `${width}: 카드 ${cards.length}개`);
    assert.deepEqual(cards.slice(0, 3).map((c) => c.cv), ['visible', 'visible', 'visible'], `${width}: 첫 화면 카드는 미루지 않음`);
    for (const [i, c] of cards.slice(3).entries()) {
      assert.equal(c.cv, 'auto', `${width}: ${i + 4}번째 카드 미룸`);
      assert.ok(Math.abs(c.est - c.h) <= 30, `${width}: ${i + 4}번째 카드 어림 ${c.est}px · 실제 ${c.h}px`);
    }
    // 아래 카드까지 내려가 새로 고침: 브라우저가 되살린 자리에서 그 카드가 거의 같은 자리(어림 높이 오차가 쌓이지 않음)
    const n = Math.min(cards.length, 12);
    await page.evaluate((k) => {
      const li = document.querySelectorAll('[data-post-list] [data-list] > li')[k - 1];
      scrollTo(0, li.getBoundingClientRect().top + scrollY - 100);
    }, n);
    await page.waitForTimeout(300);
    await page.reload();
    await idle(page, LIST_LOADED);
    await page.waitForTimeout(300);
    const top = await page.evaluate((k) => document.querySelectorAll('[data-post-list] [data-list] > li')[k - 1].getBoundingClientRect().top, n);
    assert.ok(Math.abs(top - 100) <= 60, `${width}: 새로 고침 뒤 ${n}번째 카드 위 끝 ${Math.round(top)}px(100px 근처여야 함)`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('미뤄 그린 카드(4번째)의 키보드 초점 테두리 네 변이 다 보인다(PR #283 채점 B1 — content-visibility 페인트 가둠이 테두리를 자름): 크롬 · WebKit · Firefox × 이야기 · 공지 · 입시정보 목록 × 360 · 768 · 1280', async () => {
  // CI 는 Chromium 만 설치한다 — WebKit · Firefox 는 이 PC 처럼 깔려 있을 때만 잰다(hub.e2e 합격 실적 긴 구분 접기와 같은 방식)
  for (const [name, type] of [['chromium', chromium], ['webkit', webkit], ['firefox', firefox]]) {
    const engine = name === 'chromium' ? await type.launch() : await type.launch().catch(() => null);
    if (!engine) {
      console.log(`  ${name}: 설치되지 않아 건너뜀`);
      continue;
    }
    try {
      for (const pathname of ['/songdo/stories/', '/songdo/notices/', '/admission/']) {
        for (const width of [360, 768, 1280]) {
          const context = await engine.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 1, locale: 'ko-KR' });
          // 빌드 때 그린 카드 그대로(조회 없이) · 가짜 사진 서버 주소는 바로 끊는다(load 를 기다리지 않게)
          await context.route(/127\.0\.0\.1:54\d\d\d\//, (route) => route.abort());
          const page = await context.newPage();
          await page.goto(BASE + pathname, { waitUntil: 'domcontentloaded' });
          await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => undefined);
          const label = `${name} ${pathname} ${width}`;
          // 4번째(미뤄 그린 카드) 링크에 키보드 초점: 크롬 · Firefox 는 3번째에서 Tab, WebKit 은 기본 설정에서 Tab 이 링크로 가지 않아
          // 키를 누른 뒤 스크립트로 초점(키보드로 옮긴 초점과 같이 :focus-visible)
          const link = page.locator('[data-post-list] [data-list] > li:nth-child(4) a[data-slot="link"]');
          await page.locator('[data-post-list] [data-list] > li:nth-child(3) a[data-slot="link"]').focus();
          await page.keyboard.press('Tab');
          if (!(await link.evaluate((a) => a === document.activeElement))) {
            await page.keyboard.press('Shift');
            await link.focus();
          }
          assert.equal(await link.evaluate((a) => a === document.activeElement && a.matches(':focus-visible')), true, `${label}: 4번째 카드 링크에 초점(보임)`);
          await link.evaluate((a) => a.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(300);
          const box = await link.evaluate((a) => {
            const r = a.getBoundingClientRect();
            const m = getComputedStyle(a).outlineColor.match(/\d+/g).map(Number);
            return { l: r.left, t: r.top, r: r.right, b: r.bottom, color: m.slice(0, 3) };
          });
          const shot = await page.screenshot();
          const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
          const near = (x, y) => {
            const i = (Math.round(y) * info.width + Math.round(x)) * info.channels;
            return Math.hypot(data[i] - box.color[0], data[i + 1] - box.color[1], data[i + 2] - box.color[2]) < 60;
          };
          const cx = (box.l + box.r) / 2;
          const cy = (box.t + box.b) / 2;
          // 각 변 가운데에서 안 3px ~ 밖 5px 사이에 초점 색이 있으면 그 변이 보인다 — 테두리를 어디에 그리든(목록은 카드 안쪽 2px,
          // 기본은 밖 2px 띄워 2px) 잘리지 않았는지만 본다(소수 자리 반올림이 엔진마다 달라 폭을 둠). 카드 자체 테두리는 선 색이라 걸리지 않는다
          const out = (f) => [-3, -2, -1, 0, 1, 2, 3, 4, 5].some(f);
          const sides = {
            위: out((d) => near(cx, box.t - d)),
            아래: out((d) => near(cx, box.b + d - 1)),
            왼쪽: out((d) => near(box.l - d, cy)),
            오른쪽: out((d) => near(box.r + d - 1, cy)),
          };
          assert.deepEqual(sides, { 위: true, 아래: true, 왼쪽: true, 오른쪽: true }, `${label}: 초점 테두리 네 변`);
          if (width === 360) await page.screenshot({ path: path.join(SHOTS, `focus4-${name}-${pathname.replace(/\//g, '_')}360.png`) });
          await context.close();
        }
      }
    } finally {
      await engine.close();
    }
  }
});

/** 글꼴 미룸이 붙었었는지(인라인 스크립트가 붙이고 곧 풀리므로 DOM 변화를 처음부터 지켜본다) */
const HOLD_SEEN = () => {
  window.__held = [];
  new MutationObserver((list) => {
    for (const m of list) if (m.attributeName === 'data-font-hold' && m.target.hasAttribute('data-font-hold') && m.target !== document.documentElement) window.__held.push(m.target.id);
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-font-hold'] });
};

test('센터 메인 센터 이야기 · 공지사항 글꼴 미룸: 첫 그리기 전에는 글꼴 조각 c 를 받지 않고(송도센터 성능, PR 324 채점 D3), 굴리지 않으면 칸이 멀리 있는 동안 조각을 받지 않고(송도센터 휴대폰 전송량 — 마지막 점검 1223b N3) 첫 굴리기에 바로 원래 글꼴(칸에 닿기 전에 줄바꿈이 바뀌어 둠) · #주소 · 새로 고침은 미루지 않음 · 스크립트 끔도 원래 글꼴', async () => {
  const state = (page) =>
    page.evaluate(() => {
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Infinity;
      const c = performance.getEntriesByType('resource').filter((e) => /\.c\d\.woff2$/.test(e.name));
      return {
        held: window.__held,
        hold: document.querySelector('#stories').hasAttribute('data-font-hold') || document.querySelector('#notice').hasAttribute('data-font-hold'),
        font: getComputedStyle(document.querySelector('#stories .crow > li')).fontFamily,
        noticeFont: getComputedStyle(document.querySelector('#notice .crow > li')).fontFamily,
        cBeforePaint: c.filter((e) => e.startTime < fcp).map((e) => e.name.split('/').pop()),
        cAll: c.length,
        far: document.querySelector('#stories').getBoundingClientRect().top > innerHeight + 300 && document.querySelector('#notice').getBoundingClientRect().top > innerHeight + 300,
        scrollY,
      };
    });
  const web = /^"?Pretendard"?,/;
  for (const width of [360, 412, 768]) {
    const { page, errors, context } = await open('/songdo/', width, { data: FAKE_TABLES, init: HOLD_SEEN });
    await page.waitForLoadState('load');
    // 굴리지 않고 기다린다(load 뒤 쉬는 때가 지나도록) — 칸이 멀면 미룸이 남고 조각 c 를 받지 않는다
    await page.waitForTimeout(2500);
    const still = await state(page);
    assert.deepEqual([...still.held].sort(), ['notice', 'stories'], `${width}: 처음엔 두 칸 모두 글꼴 미룸 ${JSON.stringify(still)}`);
    assert.equal(still.scrollY, 0);
    if (width < 768) assert.equal(still.far, true, `${width}: 시험 전제 — 두 칸이 첫 화면 아래 300px 보다 멀다`);
    if (still.far) {
      assert.equal(still.hold, true, `${width}: 굴리지 않았는데 미룸을 풀어 칸의 글꼴 조각을 받았다(송도센터 휴대폰 전송량, 1223b N3)`);
      assert.equal(still.cAll, 0, `${width}: 굴리지 않았는데 글꼴 조각 c 를 받았다`);
    }
    // 첫 굴리기(1px)에 바로 푼다 — 칸에 닿기 전에 원래 글꼴
    await page.mouse.move(width / 2, 300);
    await page.mouse.wheel(0, 1);
    await page.waitForFunction(() => !document.querySelector('#stories[data-font-hold], #notice[data-font-hold]'), null, { timeout: 2000 }).catch(() => {});
    const s = await state(page);
    assert.equal(s.hold, false, `${width}: 첫 굴리기에 미룸이 풀리지 않았다(칸에 닿을 때 줄바꿈이 바뀜)`);
    assert.match(s.font, web, `${width}: 센터 이야기 원래 글꼴`);
    assert.match(s.noticeFont, web, `${width}: 공지사항 원래 글꼴`);
    assert.deepEqual(s.cBeforePaint, [], `${width}: 첫 그리기 전에 글꼴 조각 c 를 받음`);
    await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => /\.c\d\.woff2$/.test(e.name)));
    assert.deepEqual(errors, []);
    await context.close();
  }
  // #주소로 들어옴 · 새로 고침(칸이 첫 화면에 보일 수 있음): 처음부터 원래 글꼴(미룸 없음)
  const h = await open('/songdo/#notice', 360, { data: FAKE_TABLES, init: HOLD_SEEN });
  await h.page.waitForLoadState('load');
  assert.deepEqual(await h.page.evaluate(() => window.__held), [], '#주소로 들어왔는데 미뤘다');
  await h.page.goto(BASE + '/songdo/');
  await h.page.reload();
  await h.page.waitForLoadState('load');
  assert.deepEqual(await h.page.evaluate(() => window.__held), [], '새로 고침인데 미뤘다');
  await h.context.close();
  // 스크립트 끔: 미루지 않음(원래 글꼴 그대로)
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, javaScriptEnabled: false });
  const p = await ctx.newPage();
  await p.goto(BASE + '/songdo/');
  assert.equal(await p.locator('#stories[data-font-hold]').count(), 0, '스크립트 끔: 글꼴 미룸 없음');
  assert.equal(await p.locator('#notice[data-font-hold]').count(), 0, '스크립트 끔: 공지사항 글꼴 미룸 없음');
  assert.match(await p.locator('#stories .crow > li').first().evaluate((li) => getComputedStyle(li).fontFamily), web);
  await ctx.close();
});

test('정적 글 페이지: 메타·구조화 데이터·본문 요소·이미지·첨부·이전/다음·예약 유도·하단 예약 바', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/stories/101/', width);
    assert.equal(await page.title(), '[가짜] 2학기 기말 수학 내신분석 | 송도센터 | WEIZMANN');
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), '[가짜] 목록·검색 설명으로 쓰이는 요약 문장입니다.');
    assert.equal(await page.locator('meta[property="og:type"]').getAttribute('content'), 'article');
    assert.match(await page.locator('meta[property="og:image"]').getAttribute('content'), /\/fake\/gray\.svg$/);
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    assert.equal(ld['@type'], 'BlogPosting');
    assert.equal(ld.headline, '[가짜] 2학기 기말 수학 내신분석');
    assert.equal(ld.author.name, 'WEIZMANN 송도센터');
    assert.ok(ld.datePublished && ld.dateModified);

    assert.equal(await page.locator('h1').textContent(), '[가짜] 2학기 기말 수학 내신분석');
    const body = page.locator('[data-f="body"]');
    assert.equal(await body.locator('h2').textContent(), '[가짜] 소제목');
    assert.equal(await body.locator('ul li').count(), 2);
    assert.equal(await body.locator('strong').textContent(), '굵은');
    assert.equal(await body.locator('a').getAttribute('href'), 'https://example.com/guide');
    assert.equal(await body.locator('figure img').getAttribute('alt'), '[가짜] 본문 이미지 설명 1');
    assert.equal(await page.locator('[data-f="gallery"] figure').count(), 1, '본문에 넣지 않은 이미지는 아래에 하나');
    assert.equal(await page.locator('[data-f="file-list"] a').textContent(), '[가짜] 분석표.pdf');
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?center=songdo&type=test');
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/songdo/stories/102/');
    assert.equal(await page.locator('.post__next').isHidden(), true, '빌드된 글 중 가장 최신이면 다음 글 없음');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/songdo/stories/');
    if (width < 1024) assert.equal(await page.locator('.bottom-bar, [data-bottom-bar], nav[aria-label*="하단"]').first().isVisible(), true, '센터 하단 예약 바');
    await axe(page, `글 페이지 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `post-songdo-101-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('본문·제목에 넣은 HTML·스크립트는 글자로 보인다(정적·대체 주소 모두)', async () => {
  const a = await open('/songdo/stories/105/');
  assert.match(await a.page.locator('h1').textContent(), /^<img src=x onerror=/);
  assert.match(await a.page.locator('[data-f="body"]').textContent(), /<script>window\.__xss=1<\/script>/);
  assert.equal(await a.page.locator('[data-f="body"] a').count(), 0, 'javascript: 링크는 만들지 않는다');
  assert.equal(await a.page.locator('article img[src="x"]').count(), 0);
  assert.equal(await a.page.evaluate(() => window.__xss), undefined);
  await a.context.close();

  const b = await open('/songdo/stories/view/?no=108');
  await b.page.locator('h1', { hasText: '[가짜] 빌드 뒤 발행된 글' }).waitFor();
  assert.match(await b.page.locator('[data-f="body"]').textContent(), /<script>window\.__xss=1<\/script>/);
  assert.equal(await b.page.evaluate(() => window.__xss), undefined);
  assert.equal(await b.page.title(), '[가짜] 빌드 뒤 발행된 글 | 송도센터 | WEIZMANN');
  assert.equal(await b.page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
  await b.page.locator('.post__prev:not([hidden])').waitFor();
  assert.equal(await b.page.locator('.post__prev').getAttribute('href'), '/songdo/stories/101/');
  assert.deepEqual(b.errors, []);
  await b.context.close();
});

test('대체 주소: 정적 글은 정적 주소로, 임시저장·없는 번호·잘못된 값은 안내', async () => {
  const a = await open('/songdo/stories/view/?no=101');
  await a.page.waitForURL(`${BASE}/songdo/stories/101/`);
  await a.context.close();

  for (const q of ['106', '999', '1%20or%201=1']) {
    const b = await open(`/songdo/stories/view/?no=${q}`);
    await b.page.locator('[data-f="title"]', { hasText: '글을 찾을 수 없습니다' }).waitFor();
    await b.context.close();
  }

  // 다른 센터 범위의 글 번호는 열리지 않는다
  const c = await open('/sanbon/stories/view/?no=101');
  await c.page.locator('[data-f="title"]', { hasText: '글을 찾을 수 없습니다' }).waitFor();
  await c.context.close();
});

test('404: 아직 빌드되지 않은 글 주소 → 대체 주소', async () => {
  const { page, context } = await open('/songdo/stories/108/');
  await page.waitForURL(`${BASE}/songdo/stories/view/?no=108`);
  await page.locator('h1', { hasText: '[가짜] 빌드 뒤 발행된 글' }).waitFor();
  await context.close();
});

test('404: 센터 안의 없는 주소에서는 그 센터 첫 화면으로 가는 단추가 맨 앞 · 다른 없는 주소에는 없음 (360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, context } = await open('/songdo/no-such/', width);
    const links = () => page.locator('main a').evaluateAll((els) => els.filter((a) => a.checkVisibility()).map((a) => `${a.textContent.replace(/\s+/g, ' ').trim()} ${a.getAttribute('href')}`));
    assert.equal((await links())[0], '송도센터 첫 화면으로 /songdo/', `${width}`);
    const box = await page.locator('main a').first().boundingBox();
    assert.ok(box.height >= 44 && box.y + box.height < 800, `${width}: 첫 화면 안 · 누르기 쉬운 크기 ${JSON.stringify(box)}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: 가로 넘침`);
    await axe(page, `404 센터 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `404-center-${width}.png`), fullPage: true });
    await page.locator('main a').first().click();
    await page.waitForURL(`${BASE}/songdo/`);
    for (const p of ['/no-such/', '/constructor/x/', '/songdox/']) {
      await page.goto(`${BASE}${p}`);
      assert.match((await links())[0], /센터 ?→ \/[a-z]+\/$/, `${width} ${p}: 센터 목록이 먼저`);
    }
    await context.close();
  }
});

test('통합 메인: 수강후기 없음, 디자인 A 순서(프로그램 → 입학 절차 → 입시정보), 통합 공지 한 줄, 상단 메뉴 입시정보', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/', width);
    const ids = await page.evaluate(() => [...document.querySelectorAll('main > section[id], main section[id]')].map((s) => s.id));
    assert.ok(!ids.includes('reviews'));
    assert.ok(ids.indexOf('notices') < ids.indexOf('brand'), ids.join(','));
    assert.ok(ids.indexOf('program') < ids.indexOf('process') && ids.indexOf('process') < ids.indexOf('admission') && ids.indexOf('admission') < ids.indexOf('reserve'), ids.join(','));
    // 대표 이미지가 없는 입시정보 글: 본문 표가 있으면 표 미리보기(가짜 302), 없으면 주제 기본 사진(a · b — Item 159 2단계)
    assert.match((await page.locator('#admission picture[data-slot="fallback"]:not([hidden]) img').first().getAttribute('src')) ?? '', /^\/img\/admission-(gifted|science|special|institute|schedule|strategy)-[ab]-/);
    const admTable = page.locator('#admission .pcard', { hasText: '[가짜] 과학고 입시정보' }).locator('[data-slot="table"]');
    assert.equal(await admTable.isVisible(), true, '본문 표가 있는 입시정보 카드는 표 미리보기');
    assert.equal(await admTable.locator('[data-slot="table-caption"]').textContent(), '[가짜] 단계 한눈에 보기');
    assert.equal(await page.locator('#admission .pcard', { hasText: '[가짜] 과학고 입시정보' }).locator('picture[data-slot="fallback"]:not([hidden])').count(), 0, '표 카드는 기본 사진을 보이지 않는다');
    assert.equal(await page.locator('#admission').isVisible(), true);
    assert.deepEqual(await page.locator('#admission [data-slot="title"]').allTextContents(), ADMISSION_TITLES.slice(0, 4));
    assert.deepEqual(await page.locator('#notices [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지']);
    assert.ok((await page.locator('a[href="/admission/"]').count()) > 0, '상단 메뉴에 입시정보');
    await page.screenshot({ path: path.join(SHOTS, `hub-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/**
 * 올린 대표 이미지 작은 판(성능 점검 2026-12-23, src/lib/cover-copies.ts): 운영 저장소 꼴 주소(가짜 301 — 900px WebP)는 빌드가 /_covers/ 에
 * 원본보다 좁은 판을 만들어 srcset 으로 붙이고 src 는 원본 그대로 둔다. 목록 첫 카드는 바로 받기 + fetchpriority high(LCP),
 * 다른 칸(통합 메인 입시정보)은 lazy 그대로. 휴대폰 · 데스크톱 모두 브라우저가 /_covers/ 판을 고르고, 목록 다시 조회 뒤에도 빌드 카드가 남는다.
 */
async function coverCopiesOf(img) {
  const set = (await img.getAttribute('srcset')) ?? '';
  return set ? set.split(', ').map((p) => { const [href, w] = p.split(' '); return { href, w: Number(w.replace('w', '')) }; }) : [];
}
test('올린 대표 이미지: 빌드 때 만든 작은 판(/_covers/) srcset · src 는 원본 · 목록 첫 카드 fetchpriority high · 글 화면', async () => {
  const original = `${FAKE_URL}${STORAGE_COVER_PATH}`;
  const checked = new Set();
  const checkFiles = async (copies) => {
    assert.deepEqual(copies.map((c) => c.w), [320, 400, 480, 640, 720, 800, 900], JSON.stringify(copies));
    assert.equal(copies.at(-1).href, original, 'srcset 끝은 원본 주소 · 원본 폭');
    for (const c of copies.slice(0, -1)) {
      assert.match(c.href, /^\/_covers\/[0-9a-f]{16}-\d+\.webp$/);
      if (checked.has(c.href)) continue;
      checked.add(c.href);
      const res = await fetch(BASE + c.href);
      assert.equal(res.status, 200, c.href);
      const m = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      assert.deepEqual([m.format, m.width], ['webp', c.w], c.href);
    }
  };
  for (const width of [360, 1280]) {
    const a = await open('/admission/', width);
    await idle(a.page, LIST_LOADED);
    const img = a.page.locator('[data-list] > .pcard').first().locator('img[data-slot="cover"]');
    assert.equal(await a.page.locator('[data-list] > .pcard [data-slot="title"]').first().textContent(), '[가짜] 영재학교 입시정보');
    assert.equal(await img.getAttribute('src'), original, `${width}: src 는 원본(목록 새로 고침 비교 · 작은 판 실패 대비)`);
    // 목록 다시 조회(data-loaded) 뒤에도 빌드 카드 그대로(srcset 이 남음 — swapCards 가 같은 카드로 본다)
    await checkFiles(await coverCopiesOf(img));
    assert.equal(await img.getAttribute('sizes'), '(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 85vw');
    assert.equal(await img.getAttribute('loading'), 'eager');
    assert.equal(await img.getAttribute('fetchpriority'), 'high', `${width}: 첫 카드(LCP) 먼저 받기`);
    await a.page.waitForFunction(() => { const i = document.querySelector('[data-list] > .pcard img[data-slot="cover"]'); return i?.complete && i.naturalWidth > 0; });
    assert.match(await img.evaluate((i) => i.currentSrc), /\/_covers\/[0-9a-f]{16}-(320|400|480)\.webp$/, `${width}: 카드 칸에 맞는 작은 판을 고른다`);
    // 둘째 카드부터는 fetchpriority 없음(lazy)
    assert.equal(await a.page.locator('[data-list] > .pcard img[data-slot="cover"][fetchpriority]').count(), 1);
    await a.context.close();

    const d = await open('/admission/301/', width);
    const cov = d.page.locator('[data-f="cover"] img');
    assert.equal(await cov.getAttribute('src'), original);
    await checkFiles(await coverCopiesOf(cov));
    assert.equal(await cov.getAttribute('sizes'), '(min-width: 1024px) 960px, (min-width: 768px) 100vw, calc(100vw - 40px)');
    await d.page.waitForFunction(() => { const i = document.querySelector('[data-f="cover"] img'); return i?.complete && i.naturalWidth > 0; });
    // 360: 칸 320px(좌우 여백 20px 둘을 뺀 폭) → 320 판. 1280: 칸 960px → 원본(900)보다 넓어 원본
    const cur = await cov.evaluate((i) => i.currentSrc);
    if (width === 360) assert.match(cur, /\/_covers\/[0-9a-f]{16}-320\.webp$/, cur);
    else assert.equal(cur, original);
    await d.context.close();
  }
  // 통합 메인 입시정보 칸: 첫 화면 밖이라 lazy · fetchpriority 없음, 작은 판은 같은 것
  const h = await open('/', 1280);
  const himg = h.page.locator(`img[data-slot="cover"][src="${original}"]`).first();
  await checkFiles(await coverCopiesOf(himg));
  assert.equal(await himg.getAttribute('loading'), 'lazy');
  assert.equal(await himg.getAttribute('fetchpriority'), null);
  await h.context.close();
});

test('작은 판(/_covers/)을 받지 못하면 원본 주소로 되돌아간다(깨진 그림 없음, PR 327 채점 D4): 목록 카드 · 글 화면 대표 이미지 · 본문 사진', async () => {
  const original = `${FAKE_URL}${STORAGE_COVER_PATH}`;
  const ready = (page, sel) =>
    page.waitForFunction(({ sel, u }) => [...document.querySelectorAll(sel)].some((i) => i.getAttribute('src') === u && i.complete && i.naturalWidth > 0), { sel, u: original }, { timeout: 5000 }).catch(() => {});
  for (const width of [360, 1280]) {
    const a = await open('/admission/', width, { noCovers: true });
    const img = a.page.locator('[data-list] > .pcard').first().locator('img[data-slot="cover"]');
    assert.equal(await img.getAttribute('src'), original);
    await ready(a.page, '[data-list] > .pcard img[data-slot="cover"]');
    const s = await img.evaluate((i) => ({ w: i.naturalWidth, cur: i.currentSrc, set: i.getAttribute('srcset'), hidden: i.hidden }));
    assert.ok(s.w > 0, `${width}: 목록 첫 카드가 깨진 그림 ${JSON.stringify(s)}`);
    assert.equal(s.cur, original, `${width}: 원본으로 되돌아가야 한다`);
    assert.equal(s.hidden, false);
    assert.deepEqual(a.errors, []);
    await a.context.close();

    const d = await open('/admission/301/', width, { noCovers: true });
    const cov = d.page.locator('[data-f="cover"] img');
    await ready(d.page, '[data-f="cover"] img');
    const c = await cov.evaluate((i) => ({ w: i.naturalWidth, cur: i.currentSrc, coverHidden: Boolean(i.closest('.post__cover')?.hidden) }));
    assert.ok(c.w > 0 && !c.coverHidden, `${width}: 글 화면 대표 이미지가 깨지거나 감춰짐 ${JSON.stringify(c)}`);
    assert.equal(c.cur, original);
    const body = d.page.locator(`[data-f="body"] img[src="${original}"], [data-f="gallery"] img[src="${original}"]`);
    assert.equal(await body.count(), 1, `${width}: 본문 사진이 빠졌다(감춤)`);
    await body.scrollIntoViewIfNeeded();
    await ready(d.page, '[data-f="body"] img, [data-f="gallery"] img');
    assert.ok((await body.evaluate((i) => i.naturalWidth)) > 0, `${width}: 본문 사진이 깨진 그림`);
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

test('대표 이미지와 같은 본문 사진(글 21 꼴, PR 324 채점 D2): 본문 그림도 작은 판 srcset — 360 에서 원본을 받지 않는다 · 1280 은 원본(720px 칸)', async () => {
  const original = `${FAKE_URL}${STORAGE_COVER_PATH}`;
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/admission/301/', width);
    const asked = [];
    // 원본이 지워졌는지 묻는 HEAD(img-hide.ts)는 그림을 받지 않는다
    page.on('request', (r) => r.method() === 'GET' && asked.push(r.url()));
    const body = page.locator(`[data-f="body"] img[src="${original}"], [data-f="gallery"] img[src="${original}"]`);
    assert.equal(await body.count(), 1, `${width}: 본문 아래 사진(대표 이미지와 같은 원본)`);
    const set = (await body.getAttribute('srcset')) ?? '';
    assert.match(set, /^\/_covers\/[0-9a-f]{16}-320\.webp 320w, \/_covers\/[0-9a-f]{16}-400\.webp 400w, \/_covers\/[0-9a-f]{16}-480\.webp 480w, \/_covers\/[0-9a-f]{16}-640\.webp 640w, /, set);
    assert.ok(set.endsWith(`${original} 900w`), set);
    assert.equal(set, await page.locator('[data-f="cover"] img').getAttribute('srcset'), '대표 이미지와 같은 판');
    assert.equal(await body.getAttribute('sizes'), '(min-width: 768px) 720px, calc(100vw - 40px)');
    await body.scrollIntoViewIfNeeded();
    await page.waitForFunction((u) => [...document.querySelectorAll('[data-f="body"] img, [data-f="gallery"] img')].some((i) => i.getAttribute('src') === u && i.complete && i.naturalWidth > 0), original);
    const cur = await body.evaluate((i) => i.currentSrc);
    if (width === 360) {
      assert.match(cur, /\/_covers\/[0-9a-f]{16}-320\.webp$/, cur);
      assert.equal(asked.filter((u) => u === original).length, 0, '360: 원본을 받았다');
    } else assert.equal(cur, original, '1280: 칸 720px > 판 640 이라 원본');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('글 목록 휴대폰: 둘째 카드부터(첫 화면 밖) 글꼴 미룸 — 첫 그리기 전 카드 글자 조각을 줄임(PR 327 채점 D2, /songdo/stories/ 휴대폰 88 → 94) · 굴리지 않아도 곧 원래 글꼴 · 768 이상은 미루지 않음(미룸 표시 없음) · 스크립트 끔 없음', async () => {
  // DOMContentLoaded(미룸이 아직 남은 때)의 첫째 · 둘째 카드 글꼴을 적어 둔다
  const atDcl = () => {
    window.__held = [];
    new MutationObserver((list) => {
      for (const m of list) if (m.attributeName === 'data-font-hold' && m.target.hasAttribute('data-font-hold')) window.__held.push(m.target.tagName);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-font-hold'] });
    addEventListener('DOMContentLoaded', () => {
      const li = document.querySelectorAll('[data-list] > li');
      window.__dcl = [li[0], li[1]].map((x) => (x ? getComputedStyle(x).fontFamily : null));
    });
  };
  const web = /^"?Pretendard"?,/;
  for (const width of [360, 412, 1280]) {
    const { page, errors, context } = await open('/songdo/stories/', width, { init: atDcl });
    await page.waitForLoadState('load');
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-font-hold'), null, { timeout: 4000 }).catch(() => {});
    const s = await page.evaluate(() => ({ held: window.__held, dcl: window.__dcl, hold: document.documentElement.hasAttribute('data-font-hold'), now: getComputedStyle(document.querySelectorAll('[data-list] > li')[1]).fontFamily, y: scrollY }));
    assert.equal(s.held.length, width < 768 ? 1 : 0, `${width}: 목록 글꼴 미룸(휴대폰만) ${JSON.stringify(s)}`);
    assert.match(s.dcl[0], web, `${width}: 첫째 카드(첫 화면)는 처음부터 원래 글꼴`);
    if (width < 768) assert.doesNotMatch(s.dcl[1], web, `${width}: 둘째 카드는 처음엔 대체 글꼴`);
    else assert.match(s.dcl[1], web, `${width}: 768 이상은 미루지 않는다(첫 줄에 카드 여럿)`);
    assert.equal(s.y, 0);
    assert.equal(s.hold, false, `${width}: 굴리지 않으면 미룸이 남는다`);
    assert.match(s.now, web, `${width}: 풀린 뒤 원래 글꼴`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, javaScriptEnabled: false });
  const p = await ctx.newPage();
  await p.goto(BASE + '/songdo/stories/');
  assert.equal(await p.locator('html[data-font-hold]').count(), 0, '스크립트 끔: 미룸 없음');
  await ctx.close();
});

// 쉬는 때 표: 제품(CenterStories — load · 첫 그리기 뒤 requestIdleCallback)과 같은 차례로 기다린 뒤 요청 하나(/fake/idle-mark)를 보낸다. 이 PC 가 멈칫하면
// 표와 카드 그림이 함께 늦으므로, 둘의 차이만 보면 멈칫함과 제품의 느려짐을 가를 수 있다(PR #336 채점 D6 — 8초까지 기다리면 3~7초 느려져도 통과했다)
const IDLE_MARK = () => {
  const painted = () => performance.getEntriesByName('first-contentful-paint').length > 0;
  const mark = () => requestIdleCallback(() => void fetch('/fake/idle-mark').catch(() => undefined), { timeout: 1000 });
  addEventListener('load', () => {
    if (painted()) return mark();
    const seen = new PerformanceObserver(() => {
      if (!painted()) return;
      seen.disconnect();
      mark();
    });
    seen.observe({ type: 'paint', buffered: true });
  });
};
test('센터 메인 센터 이야기 카드 그림은 첫 그리기 뒤에 받는다(PR 324 채점 D3 — 첫 화면 정물 · 글꼴과 겹쳐 받지 않음): 미룸 동안 자리(3:2) 그대로, 굴리지 않으면 칸이 멀리 있는 동안 받지 않고(1223b N3) 첫 그리기 · load 뒤 쉬는 때 첫 카드 두 장만 미리 받아 둠(섹션 이동 단추로 곧장 가도 바로 보임 — PR 332 채점 D3) · 누르기에 풀림(채점 D1 흔들림 없앰), 스크립트 끔은 처음부터', async () => {
  // 받을 수 있는 주소 모두(src + srcset 후보 — 브라우저는 폭에 맞는 작은 판 /_covers/ 를 고른다), 절대 주소
  const coverSrcs = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll('#stories img[data-slot="cover"]')]
        .filter((i) => !i.hidden && i.getAttribute('src'))
        .flatMap((i) => [i.getAttribute('src'), ...(i.getAttribute('srcset') ?? '').split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean)])
        .map((u) => new URL(u, location.href).href),
    );
  for (const width of [360, 412, 768]) {
    // asked: 브라우저가 낸 요청(받기 시작). 받기를 마쳤는지(자료 기록 · 그림 상태)는 이 PC 부하에서 가로챈 응답이 브라우저에 닿지 않아 끝나지
    // 않는 일이 있어 보지 않는다(채점 D1 이 흔들린 까닭 가운데 하나 — 요청은 떠났고 응답도 보냈는데 끝남이 오지 않음, 실측)
    const { page, errors, context, asked, askedAt } = await open('/songdo/', width, { data: FAKE_TABLES, init: `(${HOLD_SEEN})(); (${IDLE_MARK})();` });
    await page.waitForLoadState('load');
    const srcs = await coverSrcs(page);
    assert.ok(srcs.length > 0, `${width}: 대표 이미지가 있는 센터 이야기 카드가 없다(가짜 101)`);
    const media = await page.locator('#stories .pcard__media').first().boundingBox();
    assert.ok(media && media.height > 0 && Math.abs(media.width / media.height - 1.5) < 0.02, `${width}: 그림 칸 자리(3:2)가 없다 ${JSON.stringify(media)}`);
    // 굴리지 않으면(칸이 첫 화면 아래 300px 보다 멀 때) 받지 않는다
    await page.waitForTimeout(2500);
    const far = await page.evaluate(() => document.querySelector('#stories').getBoundingClientRect().top > innerHeight + 300);
    if (width < 768) assert.equal(far, true, `${width}: 시험 전제 — 칸이 멀다`);
    // 그림마다 받을 수 있는 주소(src + srcset 후보) — 앞에서부터 차례로
    const perImage = await page.evaluate(() =>
      [...document.querySelectorAll('#stories img[data-slot="cover"]:not([hidden])')]
        .filter((i) => i.getAttribute('src'))
        .map((i) => [i.getAttribute('src'), ...(i.getAttribute('srcset') ?? '').split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean)].map((u) => new URL(u, location.href).href)),
    );
    const askedImages = () => perImage.map((urls) => urls.some((u) => asked.includes(u)));
    if (far) {
      const markUrl = `${BASE}/fake/idle-mark`;
      // 굴리지 않아도 첫 두 장은 쉬는 때 미리 받는다(섹션 이동 단추 대비, 채점 D3). 그 밖(셋째부터 · 글꼴 조각)은 받지 않는다(1223b N3)
      // 쉬는 때(첫 그리기 · load 뒤 requestIdleCallback, 늦어도 1초)는 이 PC 가 멈칫하면 고정 2.5초 안에 오지 않았다(PR 335 채점 20번 중 1번 —
      // 재현 기록: load 23.9초인 회차에서 2.6초 뒤까지 요청 0, 다른 59회는 load · 첫 그리기 뒤 14~92ms). 그래서 두 장 요청을 8초까지 기다린다(그사이 누르기 · 굴리기 없음)
      for (let i = 0; i < 55 && (askedImages().slice(0, 2).includes(false) || !askedAt.has(markUrl)); i++) await page.waitForTimeout(100);
      const got = askedImages();
      const tm = await page.evaluate(() => ({ fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1), load: Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd ?? -1), now: Math.round(performance.now()) }));
      assert.deepEqual(got.slice(0, 2), got.slice(0, 2).map(() => true), `${width}: 첫 그리기 · load 뒤 쉬는 때 첫 카드 그림 두 장을 미리 받지 않았다(섹션 이동 단추로 곧장 가면 그림 칸이 빔, PR 332 채점 D3) ${JSON.stringify(got)} ${JSON.stringify(tm)}`);
      // 쉬는 때가 온 뒤 곧바로(1.5초 안) 받았는가 — 쉬는 때 표와 견준다
      const late = perImage.slice(0, 2).map((urls) => Math.min(...urls.map((u) => askedAt.get(u) ?? Infinity)) - (askedAt.get(markUrl) ?? NaN));
      assert.ok(late.every((ms) => ms <= 1500), `${width}: 쉬는 때가 왔는데 첫 카드 그림을 늦게 받았다(쉬는 때 표보다 ${late.join(' · ')}ms 뒤, 1500ms 까지) ${JSON.stringify(tm)}`);
      assert.deepEqual(got.slice(2), got.slice(2).map(() => false), `${width}: 굴리지 않았는데 셋째 카드부터 그림을 받았다(1223b N3)`);
    }
    // 첫 누르기(섹션 이동 단추를 누를 때처럼 pointerdown — 굴리지 않아 칸을 그리지 않음)에 풀리고, 칸을 그리기 전이라도 카드 그림을 받아 둔다.
    // 굴리기(1px)로 풀면 브라우저가 칸을 그릴 때도 있고 아닐 때도 있어 흔들렸다(채점 D1 — 14번 중 4번). 자판(Shift)은 창까지 오지 않을 때가 있었다.
    // 그래서 푸는 쪽이 듣는 창(window)에 바로 pointerdown 을 보낸다. 칸은 아직 그리지 않았으므로(굴리지 않음), 그림 요청이 나가면 미리 받기 덕이다.
    await page.evaluate(() => dispatchEvent(new PointerEvent('pointerdown')));
    // 누름의 답을 먼저 그리고 0.3초 뒤에 푼다(font-hold.ts TAP_WAIT — 휴대폰 속도 점검 2026-12-25)
    for (let i = 0; i < 20 && (await page.locator('#stories[data-font-hold]').count()) > 0; i++) await page.waitForTimeout(100);
    assert.equal(await page.locator('#stories[data-font-hold]').count(), 0, `${width}: 누르기에 미룸이 풀리지 않았다`);
    for (let i = 0; i < 30 && askedImages().includes(false); i++) await page.waitForTimeout(100);
    assert.deepEqual(askedImages(), perImage.map(() => true), `${width}: 미룸을 풀었는데 칸을 그리기 전에 카드 그림을 다 받으러 가지 않았다`);
    await page.evaluate(() => document.querySelector('#stories').scrollIntoView({ behavior: 'instant' }));
    const t = await page.evaluate((list) => {
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Infinity;
      return { fcp, early: performance.getEntriesByType('resource').filter((e) => list.includes(e.name) && e.startTime < fcp).length, held: window.__held };
    }, srcs);
    assert.ok(t.held.includes('stories'), `${width}: 처음엔 미룸`);
    assert.equal(t.early, 0, `${width}: 첫 그리기 전에 카드 그림을 받았다 ${JSON.stringify(t)}`);
    const after = await page.locator('#stories .pcard__media').first().boundingBox();
    assert.equal(Math.round(after.height), Math.round(media.height), `${width}: 그림이 풀린 뒤 칸 높이가 바뀌었다`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // 스크립트 끔: 미룸이 없어 그림이 그대로 보인다
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, javaScriptEnabled: false });
  const p = await ctx.newPage();
  await p.goto(BASE + '/songdo/');
  assert.equal(await p.locator('#stories img[data-slot="cover"]:not([hidden])').first().evaluate((i) => getComputedStyle(i).display), 'block');
  await ctx.close();
});

test('빌드 뒤 새 글이 앞에 서서 카드가 모두 새로 채워져도 빌드 때 만든 작은 판을 그대로 쓴다(원본을 다시 받지 않음 — 운영에서 글 123 발행 뒤 577KB 원본을 받은 일)', async () => {
  const original = `${FAKE_URL}${STORAGE_COVER_PATH}`;
  const late = { ...FAKE_TABLES.posts.find((p) => p.id === 302), id: 399, title: '[가짜] 빌드 뒤 입시정보', cover_url: null, body: '[가짜] 빌드 뒤 본문', published_at: new Date().toISOString() };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/admission/', width, { data });
    await idle(page, LIST_LOADED);
    const titles = await page.locator('[data-list] [data-slot="title"]').allTextContents();
    assert.equal(titles[0], '[가짜] 빌드 뒤 입시정보', '새 글이 맨 앞(자리가 밀려 카드를 새로 채움)');
    const img = page.locator('[data-list] > .pcard').nth(1).locator('img[data-slot="cover"]');
    assert.equal(await img.getAttribute('src'), original);
    assert.match((await img.getAttribute('srcset')) ?? '', /^\/_covers\/[0-9a-f]{16}-320\.webp 320w, /, `${width}: 새로 채운 카드에 작은 판이 없다`);
    assert.equal(await img.getAttribute('sizes'), '(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 85vw');
    await img.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => { const i = document.querySelectorAll('[data-list] > .pcard img[data-slot="cover"]')[1]; return i?.complete && i.naturalWidth > 0; });
    assert.match(await img.evaluate((i) => i.currentSrc), /\/_covers\/[0-9a-f]{16}-(320|400|480)\.webp$/);
    assert.equal(await page.evaluate((u) => performance.getEntriesByType('resource').filter((e) => e.name === u).length, original), 0, `${width}: 원본을 받았다`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('입시정보 목록·글, 통합 공지 글', async () => {
  const a = await open('/admission/');
  await idle(a.page, LIST_LOADED);
  assert.deepEqual(await a.page.locator('[data-list] [data-slot="title"]').allTextContents(), ADMISSION_TITLES);
  // Item 159 2단계: 대표 이미지(301) → 본문 표 미리보기(302) → 주제 기본 사진(그 밖). 이웃한 사진 카드끼리 같은 사진이 아니다.
  const faces = await a.page.locator('[data-list] > .pcard').evaluateAll((cards) =>
    cards.map((li) => {
      const shown = (el) => Boolean(el) && !el.hidden && !el.closest('[hidden]');
      const table = li.querySelector('[data-slot="table"]');
      const fb = li.querySelector('picture[data-slot="fallback"] img');
      const cover = li.querySelector('img[data-slot="cover"]');
      if (shown(cover)) return 'cover';
      if (shown(table)) return 'table';
      return shown(fb) ? (fb.getAttribute('src') ?? '') : '';
    }),
  );
  assert.equal(faces[ADMISSION_TITLES.indexOf('[가짜] 영재학교 입시정보')], 'cover');
  assert.equal(faces[ADMISSION_TITLES.indexOf('[가짜] 과학고 입시정보')], 'table');
  const photos = faces.filter((f) => f !== 'cover' && f !== 'table');
  assert.ok(photos.length > 0);
  for (const src of photos) assert.match(src, /^\/img\/admission-(gifted|science|special|institute|schedule|strategy)-[ab]-/, src);
  for (let i = 0; i + 1 < faces.length; i += 1) if (faces[i].startsWith('/img/')) assert.notEqual(faces[i], faces[i + 1], `이웃 ${i}: ${faces.join(' ')}`);
  await a.context.close();

  // 글 화면: 표가 있는 입시정보(302)는 맨 위 기본 사진을 두지 않는다(표는 본문에 있음)
  const t = await open('/admission/302/');
  assert.equal(await t.page.locator('[data-f="fallback"]').count(), 0);
  assert.ok((await t.page.locator('[data-f="body"] table').count()) > 0);
  await t.context.close();

  const b = await open('/admission/301/');
  assert.equal(await b.page.title(), '[가짜] 영재학교 입시정보 | WEIZMANN');
  assert.equal(await b.page.locator('[data-f="body"] h3').textContent(), '[가짜] 작은 소제목');
  assert.equal(await b.page.locator('[data-f="body"] ol li').count(), 2);
  assert.equal(await b.page.locator('.post__cta a').getAttribute('href'), '/reserve/?type=test');
  const ld = JSON.parse(await b.page.locator('script[type="application/ld+json"]').textContent());
  assert.equal(ld.author.name, 'WEIZMANN');
  await b.context.close();

  const c = await open('/notices/203/');
  assert.equal(await c.page.locator('h1').textContent(), '[가짜] 통합 공지');
  await c.context.close();
});

test('RSS: 통합(입시정보+통합 공지) · 센터별(센터 이야기+센터 공지)', async () => {
  const hub = await (await fetch(`${BASE}/rss.xml`)).text();
  assert.match(hub, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<rss version="2\.0">/);
  for (const p of ['/admission/301/', '/admission/302/', '/notices/203/']) assert.ok(hub.includes(`<link>${p}</link>`), p);
  assert.ok(!hub.includes('/songdo/'));

  const songdo = await (await fetch(`${BASE}/songdo/rss.xml`)).text();
  for (const p of ['/songdo/stories/101/', '/songdo/stories/105/', '/songdo/notices/201/']) assert.ok(songdo.includes(`<link>${p}</link>`), p);
  assert.ok(!songdo.includes('/stories/106/'), '임시저장 글 제외');
  assert.ok(!songdo.includes('/notices/203/'), '통합 공지는 통합 RSS 에만');
  assert.ok(songdo.includes('&lt;img src=x'), '제목은 XML 이스케이프');
  // 분류는 글 화면의 분류 칩과 같은 이름(소식지 틀 = "소식지", 틀 없는 공지 = "일반 공지" — 공지 종류, 2026-12-14 · 간담회는 2026-12-17 부터 "설명회 및 간담회")
  const item = (link) => songdo.split('<item>').find((x) => x.includes(`<link>${link}</link>`)) ?? '';
  assert.match(item('/songdo/notices/221/'), /<category>소식지<\/category>/);
  assert.match(item('/songdo/notices/201/'), /<category>일반 공지<\/category>/);
  assert.match(item('/songdo/notices/231/'), /<category>설명회 및 간담회<\/category>/);
});

/**
 * 빌드 뒤 발행된 글(정적 페이지 없음)을 더한 표: 통합 공지 204 · 송도 공지 205 · 입시정보 303.
 * 대체 주소(…/view/?no=)와 목록의 대체 주소 링크를 확인하는 시험에서만 쓴다(다른 시험의 건수에 영향 없게 따로 둔다).
 */
const lateOf = (base, fields) => ({ ...FAKE_TABLES.posts.find((p) => p.id === base), ...fields });
const LATE_MORE = [
  lateOf(203, { id: 204, title: '[가짜] 빌드 뒤 통합 공지', body: '[가짜] 빌드 뒤 통합 공지 본문', published_at: '2026-11-26T01:00:00.000Z' }),
  lateOf(202, { id: 205, title: '[가짜] 빌드 뒤 송도 공지', body: '[가짜] 빌드 뒤 송도 공지 본문', published_at: '2026-11-27T01:00:00.000Z' }),
  lateOf(302, { id: 303, title: '[가짜] 빌드 뒤 입시정보', body: '[가짜] 빌드 뒤 입시정보 본문', published_at: '2026-11-28T01:00:00.000Z' }),
];
const DATA_MORE = { ...DATA, posts: [...DATA.posts, ...LATE_MORE] };

/** 레이아웃 흔들림(layout-shift) 합을 window.__shift 에 모은다(페이지보다 먼저 실행). */
const recordShifts = () => {
  window.__shift = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value;
  }).observe({ type: 'layout-shift', buffered: true });
};

/** 대체 주소에서 안내 문구가 나올 때까지 기다리고, 그 사이 화면이 밀리지 않았는지 본다. */
async function expectNotFound(pathname) {
  const { page, errors, context } = await open(pathname, 390, { data: DATA_MORE, init: recordShifts, delay: 500 });
  await page.locator('[data-f="title"]', { hasText: '글을 찾을 수 없습니다' }).waitFor({ timeout: STALL_WAIT_MS });
  await page.waitForTimeout(300);
  // 불러오는 중 → 안내로 바뀔 때 바닥글이 밀리면 안 된다(2026-12-05 CLS 0.25~0.3 이던 결함)
  const shift = await page.evaluate(() => window.__shift);
  assert.ok(shift < 0.1, `${pathname}: 레이아웃 흔들림(CLS) ${shift.toFixed(3)}`);
  assert.equal(await page.locator('[data-f="cta"]').isHidden(), true, `${pathname}: 없는 글에 예약 유도가 보입니다`);
  assert.deepEqual(errors, [], pathname);
  await context.close();
}

/** 대체 주소가 정적 글 주소로 바뀌는지 */
async function expectRedirect(pathname, to) {
  const { page, context } = await open(pathname, 390, { data: DATA_MORE });
  await page.waitForURL(`${BASE}${to}`, { timeout: STALL_WAIT_MS });
  await context.close();
}

test('통합 공지 목록: 통합 공지만(센터 공지 제외) · 최신순 · 빌드 뒤 글은 대체 주소', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/notices/', width, { data: DATA_MORE });
    assert.equal(await page.title(), '공지사항 | WEIZMANN');
    // 빌드 때 그린 목록: 통합 공지 203 + 통합 안내 글 234(설명회·간담회 틀)
    assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 통합 공지', '[가짜] 5개 센터 통합 설명회 안내']);
    // 브라우저 조회: 빌드 뒤 통합 공지 204 가 맨 앞(최신), 센터 공지(201·202·205)는 없다
    await page.waitForFunction(() => document.querySelectorAll('[data-list] > li').length === 3, undefined, { timeout: STALL_WAIT_MS });
    assert.deepEqual(await page.locator('[data-list] [data-slot="title"]').allTextContents(), ['[가짜] 빌드 뒤 통합 공지', '[가짜] 통합 공지', '[가짜] 5개 센터 통합 설명회 안내']);
    assert.equal(await page.locator('[data-list] a[data-slot="link"]').first().getAttribute('href'), '/notices/view/?no=204');
    assert.equal(await page.locator('[data-list] a[data-slot="link"]').nth(1).getAttribute('href'), '/notices/203/');
    assert.equal(await page.locator('[data-status]').isHidden(), true);
    await axe(page, `통합 공지 목록 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `notices-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('통합 공지 대체 주소: 빌드 뒤 글 그리기 · 정적 글은 정적 주소로 · 없는 번호·센터 공지·다른 종류는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/notices/view/?no=204', width, { data: DATA_MORE });
    await page.locator('h1', { hasText: '[가짜] 빌드 뒤 통합 공지' }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.title(), '[가짜] 빌드 뒤 통합 공지 | WEIZMANN');
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
    assert.match(await page.locator('[data-f="body"]').textContent(), /빌드 뒤 통합 공지 본문/);
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?type=test');
    await page.locator('.post__prev:not([hidden])').waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/notices/203/');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/notices/');
    await axe(page, `통합 공지 대체 주소 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `notices-view-204-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  await expectRedirect('/notices/view/?no=203', '/notices/203/');
  for (const no of ['1', '201', '205', '301', 'abc']) await expectNotFound(`/notices/view/?no=${no}`);
});

test('입시정보 대체 주소: 빌드 뒤 글 그리기(분류·예약 유도·이전 글) · 정적 글은 정적 주소로 · 없는 번호·공지는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/admission/view/?no=303', width, { data: DATA_MORE });
    await page.locator('h1', { hasText: '[가짜] 빌드 뒤 입시정보' }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.title(), '[가짜] 빌드 뒤 입시정보 | WEIZMANN');
    assert.equal(await page.locator('[data-f="category"]').textContent(), '과학고');
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?type=test');
    await page.locator('.post__prev:not([hidden])').waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/admission/301/', '이전 글은 같은 종류(입시정보)의 바로 앞 글');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/admission/');
    await axe(page, `입시정보 대체 주소 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `admission-view-303-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  await expectRedirect('/admission/view/?no=301', '/admission/301/');
  for (const no of ['1', '203', '101', '-1']) await expectNotFound(`/admission/view/?no=${no}`);
});

test('센터 공지 대체 주소: 빌드 뒤 송도 공지 그리기 · 정적 글은 정적 주소로 · 통합 공지·다른 센터·없는 번호는 안내', async () => {
  for (const width of [360, 1440]) {
    const { page, errors, context } = await open('/songdo/notices/view/?no=205', width, { data: DATA_MORE });
    await page.locator('h1', { hasText: '[가짜] 빌드 뒤 송도 공지' }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.title(), '[가짜] 빌드 뒤 송도 공지 | 송도센터 | WEIZMANN');
    assert.equal(await page.locator('.post__cta a').getAttribute('href'), '/reserve/?center=songdo&type=test');
    await page.locator('.post__prev:not([hidden])').waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await page.locator('.post__prev').getAttribute('href'), '/songdo/notices/202/');
    assert.equal(await page.locator('.post__back a').getAttribute('href'), '/songdo/notices/');
    if (width < 1024) assert.equal(await page.locator('.bottom-bar').first().isVisible(), true, '센터 하단 예약 바');
    await axe(page, `센터 공지 대체 주소 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `songdo-notices-view-205-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
  await expectRedirect('/songdo/notices/view/?no=202', '/songdo/notices/202/');
  for (const pathname of ['/songdo/notices/view/?no=1', '/songdo/notices/view/?no=203', '/songdo/notices/view/?no=101', '/cheongna/notices/view/?no=205']) {
    await expectNotFound(pathname);
  }
});

/**
 * 본문 표(post-body.ts · PostArticle.astro): 360px 은 줄마다 카드("머리 글자 값", 첫 칸은 카드 제목), 1440px 은 보통 표.
 * 둘 다 가로 스크롤 · 글자 넘침 없음, 화면 읽기 도구용 표 · 머리 관계(role) 유지.
 * 가짜 글 302(verify/fake-data.mjs TABLE_BODY): 표 1(5칸 × 4줄, 굵게 · 링크 · 빈 칸 · 긴 낱말 · 칸 안의 |), 표 2(6칸 × 20줄).
 */
async function checkTables(page, width, label) {
  await page.locator('.post-table').first().waitFor({ timeout: STALL_WAIT_MS });
  const tables = page.locator('[data-f="body"] .post-table');
  assert.equal(await tables.count(), 3, `${label}: 표 3개`);
  assert.equal(await tables.nth(1).locator('tbody tr').count(), 20, `${label}: 큰 표 20줄`);
  assert.equal(await tables.nth(1).locator('thead th').count(), 6, `${label}: 큰 표 6칸`);
  // 화면 읽기 도구: 표 · 머리 칸 · 줄 머리 · 칸 역할이 카드 모양에서도 남는다
  assert.equal(await page.getByRole('table').count(), 3, `${label}: role=table`);
  // 머리 줄만 있는 표(자료 줄 없음)도 모든 폭에서 머리 글자가 화면에 보인다(채점 R1: 360px 에서 높이 2px 로 사라졌다)
  const headOnly = await tables.nth(2).evaluate((t) => ({
    table: Math.round(t.getBoundingClientRect().height),
    th: [...t.querySelectorAll('thead th')].map((th) => [th.textContent, Math.round(th.getBoundingClientRect().height), Math.round(th.getBoundingClientRect().width)]),
  }));
  assert.ok(headOnly.table > 40, `${label}: 머리 줄만 있는 표 높이 ${headOnly.table}px`);
  for (const [text, hgt, wid] of headOnly.th) assert.ok(hgt > 15 && wid > 30, `${label}: 머리 칸 "${text}" 이 보이지 않음(${wid}×${hgt})`);
  assert.equal(await page.getByRole('columnheader', { name: '준비할 것' }).count(), 1, `${label}: 머리 칸`);
  assert.equal(await page.getByRole('rowheader', { name: '[가짜] 1단계' }).count(), 1, `${label}: 줄 머리`);
  const first = tables.first();
  assert.equal(await first.locator('td strong').textContent(), '학교생활기록부');
  assert.equal(await first.locator('td a').getAttribute('href'), 'https://example.com/guide');
  assert.equal(await first.locator('td', { hasText: '준비물 A|B' }).count(), 1, `${label}: 칸 안의 | 글자`);

  const m = await page.evaluate(() => {
    const t = document.querySelector('[data-f="body"] .post-table');
    const cells = [...document.querySelectorAll('[data-f="body"] .post-table th, [data-f="body"] .post-table td')];
    const body = document.querySelector('[data-f="body"]').getBoundingClientRect();
    const td = t.querySelector('tbody td');
    const empty = t.querySelector('tbody td:empty');
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      display: getComputedStyle(t).display,
      theadHeight: t.querySelector('thead').getBoundingClientRect().height,
      before: getComputedStyle(td, '::before').content,
      label: td.dataset.label,
      emptyDisplay: empty ? getComputedStyle(empty).display : null,
      // 칸의 글자가 칸 밖으로 넘치거나 본문 폭을 넘는 칸
      overflow: cells
        .filter((c) => getComputedStyle(c).display !== 'none')
        // 카드 모양에서 화면에서만 숨긴 머리 줄(1px 상자)은 빼고 본다
        .filter((c) => !(c.closest('thead') && c.closest('thead').getBoundingClientRect().height <= 1))
        .filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > body.right + 1)
        .map((c) => c.textContent.slice(0, 20)),
      tableRight: t.getBoundingClientRect().right - body.right,
      rowTitleSize: getComputedStyle(t.querySelector('tbody th')).fontSize,
    };
  });
  assert.ok(m.scroll <= 0, `${label}: 가로 스크롤 ${m.scroll}px`);
  assert.deepEqual(m.overflow, [], `${label}: 넘친 칸`);
  assert.ok(m.tableRight <= 1, `${label}: 표가 본문 폭을 ${m.tableRight}px 넘음`);
  if (width < 768) {
    assert.equal(m.display, 'block', `${label}: 카드 모양`);
    assert.ok(m.theadHeight <= 1, `${label}: 머리 줄은 화면에서 숨김(화면 읽기 도구는 읽음)`);
    assert.equal(m.before, `"${m.label}"`, `${label}: 카드 칸 앞에 머리 글자`);
    assert.equal(m.label, '시기');
    assert.equal(m.emptyDisplay, 'none', `${label}: 빈 칸은 카드에서 줄을 만들지 않음`);
    assert.equal(m.rowTitleSize, '16px', `${label}: 첫 칸은 카드 제목`);
  } else {
    assert.equal(m.display, 'table', `${label}: 보통 표`);
    assert.ok(m.theadHeight > 20, `${label}: 머리 줄 보임`);
    assert.equal(m.before, 'none', `${label}: 표에서는 머리 글자를 칸 앞에 붙이지 않음`);
    assert.equal(m.emptyDisplay, 'table-cell');
  }
}

test('본문 표: 360px 줄마다 카드 · 1440px 보통 표 · 768 · 1024 경계 · 머리 줄만 있는 표 · 넘침 없음 · 대체 주소(브라우저 그리기)도 같은 모양', async () => {
  for (const width of [360, 767, 768, 1024, 1440]) {
    const { page, errors, context } = await open('/admission/302/', width);
    await checkTables(page, width, `정적 글 ${width}`);
    await axe(page, `본문 표 ${width}`);
    await page.locator('.post-table').first().screenshot({ path: path.join(SHOTS, `table-302-${width}.png`) });
    await page.locator('[data-f="body"] .post-table').nth(2).screenshot({ path: path.join(SHOTS, `table-302-headonly-${width}.png`) });
    await page.screenshot({ path: path.join(SHOTS, `admission-302-table-${width}-full.png`), fullPage: true });
    const staticHtml = await page.locator('[data-f="body"]').innerHTML();
    assert.deepEqual(errors, []);
    await context.close();

    // 빌드 뒤 글(대체 주소): 브라우저 renderBody 가 그린 표가 빌드 HTML 과 같은 마크업
    const late = { ...FAKE_TABLES.posts.find((p) => p.id === 302), id: 309, title: '[가짜] 빌드 뒤 표 글', published_at: '2026-11-29T01:00:00.000Z' };
    const q = await open('/admission/view/?no=309', width, { data: { ...DATA, posts: [...DATA.posts, late] } });
    await q.page.locator('h1', { hasText: '[가짜] 빌드 뒤 표 글' }).waitFor({ timeout: STALL_WAIT_MS });
    await checkTables(q.page, width, `대체 주소 ${width}`);
    assert.equal(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml.replace(BETWEEN_BLOCKS, '><'), '대체 주소 표 마크업이 정적 글과 다름');
    assert.deepEqual(q.errors, []);
    await q.context.close();
  }
});

test('글 화면 조회는 모두 GET(읽기)만', () => {
  assert.ok(methods.length > 0);
  assert.ok(methods.every((m) => m === 'GET'), `GET 외 요청: ${[...new Set(methods)]}`);
});

/**
 * 학급개설안내 틀(src/lib/post-template.ts, 시안 post-tools class-open): 가짜 글 211(반 1개) · 212(반 8개 · 긴 반 이름 · 빈 선택 칸) ·
 * 213(형식이 틀린 시간 → 본문만). 360px 반마다 카드 · 1440px 표, 넘침 없음, 예약 상자는 지금 예약 길로.
 * 세 그리기 길이 같은 마크업인지: ① 정적 글(빌드) ② 대체 주소(빌드 뒤 발행, 브라우저) ③ 관리자 미리보기(iframe ?preview=1, 부모가 넘긴 글).
 */
async function classMetrics(page) {
  return page.evaluate(() => {
    const body = document.querySelector('[data-f="body"]');
    const t = body.querySelector('.post-table');
    const cells = t ? [...t.querySelectorAll('th, td')] : [];
    const box = body.querySelector('.post-cta-box');
    const btn = box?.querySelector('a');
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      tables: body.querySelectorAll('.post-table').length,
      rows: t ? t.querySelectorAll('tbody tr').length : 0,
      display: t ? getComputedStyle(t).display : null,
      overflow: cells
        .filter((c) => getComputedStyle(c).display !== 'none')
        .filter((c) => !(c.closest('thead') && c.closest('thead').getBoundingClientRect().height <= 1))
        .filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > body.getBoundingClientRect().right + 1)
        .map((c) => c.textContent.slice(0, 20)),
      h2: [...body.querySelectorAll('h2')].map((h) => h.textContent),
      box: Boolean(box),
      boxRight: box ? box.getBoundingClientRect().right - body.getBoundingClientRect().right : 0,
      btnHref: btn?.getAttribute('href') ?? null,
      btnHeight: btn ? btn.getBoundingClientRect().height : 0,
      ctaHidden: document.querySelector('[data-f="cta"]').hidden,
      category: document.querySelector('[data-f="category"]').hidden ? null : document.querySelector('[data-f="category"]').textContent,
    };
  });
}

test('학급개설안내 틀: 반 1개 · 8개(긴 반 이름 · 빈 선택 칸) · 360 카드 · 768 · 1440 표 · 예약 상자 · 형식이 틀리면 본문만', async () => {
  for (const width of [360, 768, 1440]) {
    for (const [no, rows] of [[211, 1], [212, 8]]) {
      const { page, errors, context } = await open(`/songdo/notices/${no}/`, width);
      const m = await classMetrics(page);
      assert.ok(m.scroll <= 0, `${no} ${width}: 가로 스크롤 ${m.scroll}px`);
      assert.equal(m.tables, 1);
      assert.equal(m.rows, rows);
      assert.equal(m.display, width < 768 ? 'block' : 'table', '휴대폰은 반마다 카드, 넓은 화면은 표');
      assert.deepEqual(m.overflow, [], `${no} ${width}: 넘친 칸`);
      assert.deepEqual(m.h2, ['개설 반']);
      assert.equal(m.box, true);
      assert.ok(m.boxRight <= 1);
      assert.equal(m.btnHref, '/reserve/?center=songdo&type=test', '지금 사이트의 진단 테스트 예약 길');
      assert.ok(m.btnHeight >= 44, '터치 44px');
      assert.equal(m.ctaHidden, true, '틀의 예약 상자가 있으면 아래 기본 예약 한 줄은 숨김');
      assert.equal(m.category, '개강반');
      assert.equal(await page.getByRole('rowheader', { name: no === 212 ? LONG_CLASS_NAME : '[가짜] 반 1' }).count() >= 1, true);
      await axe(page, `학급개설안내 ${no} ${width}`);
      await page.screenshot({ path: path.join(SHOTS, `class-open-${no}-${width}.png`), fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
    // 213: 시간 형식이 틀린 틀 자료 → 반 정보 표 · 예약 상자 없이 본문만, 기본 예약 한 줄은 보인다(화면이 깨지지 않음)
    const bad = await open('/songdo/notices/213/', width);
    const b = await classMetrics(bad.page);
    assert.equal(b.tables, 0);
    assert.equal(b.box, false);
    assert.equal(b.ctaHidden, false);
    assert.ok(b.scroll <= 0);
    assert.match(await bad.page.locator('[data-f="body"]').textContent(), /본문만 보여야 합니다/);
    assert.ok(!(await bad.page.content()).includes('5시 반'), '틀린 자료 글자가 화면에 나오지 않음');
    await bad.page.screenshot({ path: path.join(SHOTS, `class-open-213-bad-${width}.png`), fullPage: true });
    assert.deepEqual(bad.errors, []);
    await bad.context.close();
  }
});

/**
 * 반 40개(한도, 계획서 Mf8Qz3Lk6Rt2Wn9 P4): 빌드 뒤 발행된 글(대체 주소, 브라우저 그리기)로 본다 — 가짜 자료(verify/fake-data.mjs)와 빌드는 그대로.
 * 360px 은 반마다 카드 40장, 768 · 1440 은 표 40줄. 어느 폭에서도 가로 스크롤 · 넘친 칸이 없다.
 */
test('학급개설안내 틀: 반 40개(한도) — 360 카드 40장 · 768 · 1440 표 40줄, 가로 넘침 없음', async () => {
  const src = CLASS_POSTS.find((p) => p.id === 212);
  const classes = Array.from({ length: 40 }, (_, i) => ({ ...src.template_data.classes[(i % 7) + 1], name: i === 0 ? LONG_CLASS_NAME : `[가짜] 반 ${i + 1}` }));
  const big = { ...src, id: 218, title: '[가짜] 학급개설안내 반 40개', template_data: { classes }, published_at: '2026-11-29T03:00:00.000Z' };
  const data = { ...DATA, posts: [...DATA.posts, big] };
  for (const width of [360, 768, 1440]) {
    const { page, errors, context } = await open('/songdo/notices/view/?no=218', width, { data });
    await page.locator('h1', { hasText: '[가짜] 학급개설안내 반 40개' }).waitFor({ timeout: STALL_WAIT_MS });
    const m = await classMetrics(page);
    assert.ok(m.scroll <= 0, `40개 ${width}: 가로 스크롤 ${m.scroll}px`);
    assert.equal(m.tables, 1);
    assert.equal(m.rows, 40);
    assert.equal(m.display, width < 768 ? 'block' : 'table');
    assert.deepEqual(m.overflow, [], `40개 ${width}: 넘친 칸`);
    assert.equal(await page.getByRole('rowheader', { name: '[가짜] 반 40' }).count(), 1);
    await axe(page, `학급개설안내 40개 ${width}`);
    await page.screenshot({ path: path.join(SHOTS, `class-open-40-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('학급개설안내 틀: 세 그리기 길이 같은 마크업 — 정적 글(빌드) = 대체 주소(브라우저) = 관리자 미리보기(iframe)', async () => {
  const src = CLASS_POSTS.find((p) => p.id === 212);
  const late = { ...src, id: 219, title: '[가짜] 빌드 뒤 학급개설안내', published_at: '2026-11-29T02:00:00.000Z' };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  for (const width of [360, 1440]) {
    const s = await open('/songdo/notices/212/', width);
    const staticHtml = (await s.page.locator('[data-f="body"]').innerHTML()).replace(BETWEEN_BLOCKS, '><');
    // 비교 자료에 특수 문자 · 문단 안 줄바꿈이 들어 있다(R9) — 글자로 이스케이프되어 있어야 한다
    for (const piece of ['[가짜] 반 4 &lt;A&amp;B&gt;', '[가짜] &lt;심화&gt; &amp; "응용" 반', '<br>[가짜] 같은 문단 둘째 줄: &lt;b&gt;태그&lt;/b&gt; &amp; "따옴표"']) {
      assert.ok(staticHtml.includes(piece), piece);
    }
    const staticGallery = await s.page.locator('[data-f="gallery"]').innerHTML();
    await s.context.close();

    // ② 대체 주소: 빌드 뒤 발행된 같은 자료의 글
    const q = await open('/songdo/notices/view/?no=219', width, { data });
    await q.page.locator('h1', { hasText: '[가짜] 빌드 뒤 학급개설안내' }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml, '대체 주소 마크업이 정적 글과 다름');
    assert.equal(await q.page.locator('[data-f="gallery"]').innerHTML(), staticGallery);
    assert.equal(await q.page.locator('[data-f="cta"]').isHidden(), true);
    assert.equal(await q.page.locator('[data-f="category"]').textContent(), '개강반');
    await q.page.screenshot({ path: path.join(SHOTS, `class-open-view-219-${width}.png`), fullPage: true });
    assert.deepEqual(q.errors, []);
    await q.context.close();

    // ③ 관리자 미리보기: src/lib/admin/editor/preview.ts 와 같은 방법(같은 사이트 부모 창의 __weizPostPreview + iframe ?preview=1)
    const p = await open('/songdo/notices/', width);
    await p.page.evaluate((post) => {
      window.__weizPostPreview = post;
      const frame = document.createElement('iframe');
      frame.src = '/songdo/notices/view/?preview=1';
      frame.id = 'pv';
      frame.style.cssText = 'width:100%;height:600px';
      document.body.append(frame);
    }, { ...src, id: 0, status: 'draft' });
    const frame = p.page.frameLocator('#pv');
    await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await frame.locator('[data-f="body"]').innerHTML(), staticHtml, '미리보기 마크업이 정적 글과 다름');
    assert.equal(await frame.locator('[data-f="cta"]').isHidden(), true);
    assert.deepEqual(p.errors, []);
    await p.context.close();
  }
});

test('본문 · 요약이 빈 학급개설안내: 임시 주소 검색 설명은 빈 값이 아니라 "센터 이름 + 공지사항 — 제목"(정적 글과 같음, 채점 R4)', async () => {
  const src = CLASS_POSTS.find((p) => p.id === 211);
  const empty = { ...src, id: 217, title: '[가짜] 본문 없는 학급개설안내', body: '', summary: null, published_at: '2026-11-29T04:00:00.000Z' };
  const q = await open('/songdo/notices/view/?no=217', 360, { data: { ...DATA, posts: [...DATA.posts, empty] } });
  await q.page.locator('h1', { hasText: '[가짜] 본문 없는 학급개설안내' }).waitFor({ timeout: STALL_WAIT_MS });
  assert.equal(await q.page.locator('meta[name="description"]').getAttribute('content'), '송도센터 공지사항 — [가짜] 본문 없는 학급개설안내');
  assert.equal(await q.page.locator('.post-table--classes').count(), 1, '반 정보 표는 그린다');
  assert.deepEqual(q.errors, []);
  await q.context.close();
});

test('학급개설안내 틀: 일부러 틀리게 하면 시험이 잡는다(가짜 자료를 바꾼 글이 같은 마크업 비교에서 실패)', async () => {
  // 대체 주소에 반 이름 한 글자만 다른 자료를 주면 정적 글 212 와 마크업이 달라야 한다(비교 시험이 헛돌지 않는지 확인).
  const src = CLASS_POSTS.find((p) => p.id === 212);
  const changed = structuredClone(src.template_data);
  changed.classes[3].name = '[가짜] 바뀐 반';
  const late = { ...src, id: 218, title: '[가짜] 바뀐 학급개설안내', template_data: changed, published_at: '2026-11-29T03:00:00.000Z' };
  const s = await open('/songdo/notices/212/', 360);
  const staticHtml = (await s.page.locator('[data-f="body"]').innerHTML()).replace(BETWEEN_BLOCKS, '><');
  await s.context.close();
  const q = await open('/songdo/notices/view/?no=218', 360, { data: { ...DATA, posts: [...DATA.posts, late] } });
  await q.page.locator('h1', { hasText: '[가짜] 바뀐 학급개설안내' }).waitFor({ timeout: STALL_WAIT_MS });
  assert.notEqual(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml);
  await q.context.close();
});

test('7칸 표에 아주 긴 낱말이 있어도 시각 · 인원 숫자가 가운데에서 끊기지 않고 표가 글 밖으로 나가지 않는다(PR 399 채점)', async () => {
  const { tableHtml } = await import('../../../lib/post-body.ts');
  const c = (v) => [{ t: 'text', v }];
  const rows = Array.from({ length: 6 }, (_, i) => [String(i + 1), '16:00~17:30', '20', '[가짜] 교재', '가나다라'.repeat(18), '[가짜] 활동지 세 장을 풀고 함께 이야기합니다', '3주']);
  const html = tableHtml({ t: 'table', head: ['차시', '시간', '인원', '준비물', '아주 긴 낱말', '내용', '기간'].map(c), rows: rows.map((r) => r.map(c)) });
  for (const width of [360, 768, 1280]) {
    const { page, context } = await open('/admission/302/', width);
    const m = await page.evaluate((markup) => {
      const body = document.querySelector('[data-f="body"]');
      body.innerHTML = markup;
      const lines = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      };
      const cells = [...body.querySelectorAll('tbody th, tbody td')].filter((e) => /^(?:\d+|16:00~17:30|3주)$/.test(e.textContent));
      return { n: cells.length, cut: cells.filter((e) => lines(e) > 1).map((e) => e.textContent), over: document.documentElement.scrollWidth - innerWidth, wide: Math.round(body.querySelector('table').getBoundingClientRect().right - body.getBoundingClientRect().right) };
    }, html);
    assert.equal(m.n, 24, '시험 고장');
    assert.deepEqual([...new Set(m.cut)], [], `${width}px: 숫자 가운데에서 줄이 끊김`);
    assert.ok(m.over <= 0 && m.wide <= 0, `${width}px: 넘침 ${m.over} · ${m.wide}`);
    await context.close();
  }
});

/**
 * 소식지 틀(src/lib/post-newsletter.ts, 시안 post-tools nl-b): 가짜 글 221(2027년 5월 · 1일 토요일 · 6주 · 같은 날 일정 5건 · 여러 날 일정 ·
 * 주차 밖 날 · 표 있는 카드 · 긴 글자) · 222(2026년 2월 · 4주 · 일정 0건 · 납부 없음 · 카드 0개) · 223(일정 40건 · 카드 표 6칸) · 224(틀린 종류 → 본문만).
 * 360 · 768 · 1440: 가로 스크롤 · 넘친 글자 없음, 360 은 달력 칸에 날짜와 표시만(글자 없음) · 내용은 아래 목록, 1024 이상은 달력(왼쪽) | 목록(오른쪽).
 */
async function nlMetrics(page) {
  return page.evaluate(() => {
    const body = document.querySelector('[data-f="body"]');
    const nl = body.querySelector('.post-nl');
    const side = body.querySelector('.post-nl-side');
    const list = body.querySelector('.post-nl-list');
    const right = body.getBoundingClientRect().right;
    const texty = nl ? [...nl.querySelectorAll('p, h2, h3, strong, span, td, th, li')] : [];
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      nl: Boolean(nl),
      calRows: body.querySelectorAll('.post-nl-cal tbody tr').length,
      sideHidden: side?.getAttribute('aria-hidden') ?? null,
      sideBeside: side && list ? Math.round(list.getBoundingClientRect().left - side.getBoundingClientRect().right) : null,
      glance: [...body.querySelectorAll('.post-nl-glance__i')].map((i) => i.innerText.replace(/\s+/g, ' ').trim()),
      groups: [...body.querySelectorAll('.post-nl-grp__t')].map((t) => t.textContent.replace(/\s+/g, ' ').trim()),
      agenda: body.querySelectorAll('.post-nl-ag').length,
      payDays: [...body.querySelectorAll('.post-nl-day--pay .post-nl-day__n')].map((n) => Number(n.textContent)).sort((x, y) => x - y),
      cards: body.querySelectorAll('.post-nl-card').length,
      cardTables: [...body.querySelectorAll('.post-nl-card .post-table')].map((t) => getComputedStyle(t).display),
      dayTextChars: Math.max(0, ...[...body.querySelectorAll('.post-nl-day')].map((d) => d.textContent.trim().length)),
      overflow: texty
        .filter((el) => getComputedStyle(el).display !== 'none' && !el.closest('.sr-only') && !el.classList.contains('sr-only'))
        .filter((el) => !(el.closest('thead') && el.closest('thead').getBoundingClientRect().height <= 1))
        .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > right + 1)
        .map((el) => `${el.className || el.tagName}:${el.textContent.slice(0, 16)}`),
      ctaHidden: document.querySelector('[data-f="cta"]').hidden,
      category: document.querySelector('[data-f="category"]').hidden ? null : document.querySelector('[data-f="category"]').textContent,
      h2: [...body.querySelectorAll('h2')].map((h) => h.textContent.replace(/\s+/g, ' ').trim()),
    };
  });
}

test('소식지 틀: 6주 · 4주 · 일정 40건 · 360/768/1440 넘침 없음 · 한눈에 건수 · 달력은 화면 읽기 도구에 숨김 · 1024 이상 달력 | 목록 · 틀리면 본문만', async () => {
  for (const width of [360, 768, 1440]) {
    for (const [no, calRows] of [[221, 6], [222, 4], [223, 5]]) {
      const { page, errors, context } = await open(`/songdo/notices/${no}/`, width);
      const m = await nlMetrics(page);
      assert.ok(m.scroll <= 0, `${no} ${width}: 가로 스크롤 ${m.scroll}px`);
      assert.equal(m.nl, true);
      assert.equal(m.calRows, calRows, `${no}: 달력 줄 수`);
      assert.equal(m.sideHidden, 'true');
      assert.deepEqual(m.overflow, [], `${no} ${width}: 넘친 글자`);
      assert.ok(m.dayTextChars <= 2, '달력 칸에는 날짜 숫자와 모양 표시만(일정 글자는 목록에)');
      assert.equal(m.category, '소식지');
      assert.equal(m.ctaHidden, false, '소식지는 예약 상자가 없어 기본 예약 한 줄이 보인다');
      if (width >= 1024) assert.ok(m.sideBeside >= 24, `${no}: 1440 은 달력 오른쪽에 목록(${m.sideBeside})`);
      else assert.equal(m.sideBeside < 0, true, `${no}: 좁은 화면은 달력 아래 목록`);
      if (no === 221) {
        assert.deepEqual(m.glance.map((t) => t.split(' ').slice(0, 2).join(' ')), ['휴원 2일', '시험·평가 2건', '행사 4건', '납부 24–29일']);
        assert.ok(m.glance[2].endsWith('외 1건'), m.glance[2]);
        assert.deepEqual(m.groups.slice(0, 2), ['1주차 5월 3일(월) – 8일(토)', '2주차 5월 10일(월) – 15일(토)']);
        assert.equal(m.groups.at(-1), '주차 밖 5월 30일(일) – 31일(월)');
        assert.equal(m.agenda, 2 + 10 + 1, '공휴일 2 + 일정 10 + 납부 1');
        assert.equal(m.cards, 3);
        assert.deepEqual(m.cardTables, [width < 768 ? 'block' : 'table'], '카드 표: 휴대폰 줄마다 카드 · 768 이상 표');
        assert.equal(await page.getByText(NL_LONG_TITLE).count(), 1);
        assert.deepEqual(m.h2, ['이번 달 한눈에', '주차별로 묶은 5월 일정', '송도센터 5월 소식']);
      }
      if (no === 222) {
        assert.equal(m.glance.length, 3, '납부 기간이 없으면 한눈에 납부 칸 없음');
        assert.equal(m.cards, 0);
        assert.deepEqual(m.groups, ['2월 1일(일) – 28일(토)'], '주차가 없으면 달 전체 한 묶음 — "주차 밖" 표시 없이');
        assert.equal(m.h2[1], '2월 일정', '주차가 없으면 "주차별로 묶은"이라 하지 않는다');
      }
      if (no === 223) {
        assert.equal(m.agenda, 41);
        // 납부 종류 일정 8건(4 · 5 · 9 · 10 · 15 · 20 · 25 · 30일) + 납부 칸(25일): 막대는 날마다 하나 → 8칸, 한눈에 납부 9건
        assert.deepEqual(m.payDays, [4, 5, 9, 10, 15, 20, 25, 30]);
        assert.equal(m.glance.at(-1).split(' ').slice(0, 2).join(' '), '납부 9건');
      }
      await axe(page, `소식지 ${no} ${width}`);
      await page.screenshot({ path: path.join(SHOTS, `newsletter-${no}-${width}.png`), fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
    const bad = await open('/songdo/notices/224/', width);
    const b = await nlMetrics(bad.page);
    assert.equal(b.nl, false);
    assert.equal(b.ctaHidden, false);
    assert.ok(b.scroll <= 0);
    assert.match(await bad.page.locator('[data-f="body"]').textContent(), /본문만 보여야 합니다/);
    assert.ok(!(await bad.page.content()).includes('틀린 종류 일정'), '틀린 자료 글자가 화면에 나오지 않음');
    assert.deepEqual(bad.errors, []);
    await bad.context.close();
  }
});

test('소식지 틀: 세 그리기 길이 같은 마크업 — 정적 글(빌드) = 대체 주소(브라우저) = 관리자 미리보기(iframe)', async () => {
  const src = NL_POSTS.find((p) => p.id === 221);
  const late = { ...src, id: 229, title: '[가짜] 빌드 뒤 소식지', published_at: '2026-11-29T02:00:00.000Z' };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  for (const width of [360, 1440]) {
    const s = await open('/songdo/notices/221/', width);
    const staticHtml = (await s.page.locator('[data-f="body"]').innerHTML()).replace(BETWEEN_BLOCKS, '><');
    assert.ok(staticHtml.includes('post-nl-cal'));
    await s.context.close();

    const q = await open('/songdo/notices/view/?no=229', width, { data });
    await q.page.locator('h1', { hasText: '[가짜] 빌드 뒤 소식지' }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml, '대체 주소 마크업이 정적 글과 다름');
    assert.equal(await q.page.locator('[data-f="category"]').textContent(), '소식지');
    assert.equal(
      await q.page.locator('meta[name="description"]').getAttribute('content'),
      '송도센터 2027년 5월 소식지 — 주요 일정 10건',
      '대체 주소의 설명도 자료에서 만든 요약',
    );
    const m = await nlMetrics(q.page);
    assert.ok(m.scroll <= 0);
    assert.deepEqual(m.overflow, []);
    await q.page.screenshot({ path: path.join(SHOTS, `newsletter-view-229-${width}.png`), fullPage: true });
    assert.deepEqual(q.errors, []);
    await q.context.close();

    const p = await open('/songdo/notices/', width);
    await p.page.evaluate((post) => {
      window.__weizPostPreview = post;
      const frame = document.createElement('iframe');
      frame.src = '/songdo/notices/view/?preview=1';
      frame.id = 'pv';
      frame.style.cssText = 'width:100%;height:600px';
      document.body.append(frame);
    }, { ...src, id: 0, status: 'draft' });
    const frame = p.page.frameLocator('#pv');
    await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await frame.locator('[data-f="body"]').innerHTML(), staticHtml, '미리보기 마크업이 정적 글과 다름');
    assert.deepEqual(p.errors, []);
    await p.context.close();
  }
});

test('소식지 틀: 일부러 틀리게 하면 시험이 잡는다(일정 하루를 바꾼 자료 · 틀린 자료는 같은 마크업 비교에서 실패)', async () => {
  const src = NL_POSTS.find((p) => p.id === 221);
  const s = await open('/songdo/notices/221/', 360);
  const staticHtml = (await s.page.locator('[data-f="body"]').innerHTML()).replace(BETWEEN_BLOCKS, '><');
  const description = await s.page.locator('meta[name="description"]').getAttribute('content');
  assert.equal(description, '송도센터 2027년 5월 소식지 — 주요 일정 10건', '정적 글의 검색 설명도 자료에서 만든 요약');
  await s.context.close();
  const changed = structuredClone(src.template_data);
  changed.events[1].start = '2027-05-11';
  const broken = structuredClone(src.template_data);
  broken.weeks[1].start = '2027-05-07'; // 1주차와 겹침 → 검증 실패 → 본문만
  for (const [id, template_data] of [[227, changed], [228, broken]]) {
    const late = { ...src, id, title: `[가짜] 바뀐 소식지 ${id}`, template_data, published_at: '2026-11-29T03:00:00.000Z' };
    const q = await open(`/songdo/notices/view/?no=${id}`, 360, { data: { ...DATA, posts: [...DATA.posts, late] } });
    await q.page.locator('h1', { hasText: `[가짜] 바뀐 소식지 ${id}` }).waitFor({ timeout: STALL_WAIT_MS });
    assert.notEqual(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml);
    if (id === 228) assert.equal(await q.page.locator('.post-nl').count(), 0, '주차가 겹치면 본문만');
    await q.context.close();
  }
});

/**
 * 요점 상자 틀(글 자동화 8단계, src/lib/post-template.ts · post-facts.ts, 입력 칸은 얼굴 가리기 계획서 1-H): 가짜 글 261~271
 * (verify/fake-data.mjs FACTS_POSTS — 최대 · 값 1개 · 60자 긴 낱말 · 특수 문자 · 틀린 자료 · 모르는 열쇠 photo_checks ·
 * 경계 화면 268~271: 할 일만 · 배지만 · 본문 없음 + 소제목 · 본문 없음 + 사진).
 * 360px 은 이름 위 · 값 아래, 768px 부터 이름 | 값. 사진은 세 틀 모두 지금처럼 본문 아래 사진 칸(본문 폭 가득).
 * 예약 상자는 한 번만: 사진이 있는 수업 살펴보기 · 학습노트는 사진 칸 뒤 글 끝 칸(data-f="tail"), 사진이 없으면 본문 끝(PR #91 채점 문제 2).
 * 넘침 · 잘린 글자 · 빈 상자 · 붙은 간격이 없는지 잰다. 캡처: reports/posts-fake/facts-{번호}-{360|768|1280|1440}.png
 * (아래 고정 줄은 찍을 때만 제자리(글 끝)로 내려 요점 상자를 가리지 않게 한다 — factsShot)
 */
const FACTS_PATH = {
  261: '/songdo/notices/261/',
  262: '/songdo/notices/262/',
  263: '/songdo/stories/263/',
  264: '/songdo/stories/264/',
  265: '/songdo/stories/265/',
  266: '/songdo/stories/266/',
  267: '/songdo/notices/267/',
  268: '/songdo/notices/268/',
  269: '/songdo/notices/269/',
  270: '/songdo/stories/270/',
  271: '/songdo/stories/271/',
};
/** where: 틀 예약 상자 자리 — none(없음, 기본 예약 한 줄) · body(본문 끝) · tail(사진 칸 뒤 글 끝) */
const FACTS_WANT = {
  261: {
    head: ['일정 변경', '알림 한눈에'],
    dt: ['날짜', '시간', '대상', '장소'],
    dd: ['2027년 6월 7일(월) ~ 2027년 6월 9일(수)', '09:00–18:00', LONG_FACT_TOPIC, '[가짜] 송도센터 <본관> & 별관'],
    h2: ['확인해 주세요'],
    ol: 0,
    gallery: 1,
    where: 'none',
    category: '일반 공지',
  },
  263: {
    head: ['수업 한눈에'],
    dt: ['과목', '대상', '수업'],
    dd: ['수학', '초5~초6', LONG_FACT_LESSON],
    h2: ['수업에서 한 일'],
    ol: 6,
    gallery: 5,
    where: 'tail',
    category: '수업 살펴보기',
  },
  264: {
    head: ['학습노트 한눈에'],
    dt: ['과목', '단원', '좋은 점'],
    dd: ['과학', '[가짜] 물질의 상태 변화', LONG_FACT_SENTENCE],
    h2: ['집에서 따라 해 보기'],
    ol: 4,
    gallery: 2,
    where: 'tail',
    category: '학습노트 및 우수일기',
  },
  265: { head: ['수업 한눈에'], dt: ['수업'], dd: ['[가짜] 분수의 덧셈을 그림으로 익힌 수업'], h2: [], ol: 0, gallery: 0, where: 'body', category: '수업 살펴보기' },
  266: { head: ['학습노트 한눈에'], dt: ['좋은 점'], dd: ['[가짜] 풀이 순서를 번호로 적었습니다'], h2: [], ol: 0, gallery: 1, where: 'tail', category: '학습노트 및 우수일기' },
  267: { head: ['알림 한눈에'], dt: ['대상'], dd: ['[가짜] 중등 전체 반'], h2: [], ol: 0, gallery: 0, where: 'none', category: '일반 공지' },
  // 경계 화면: 요점 칸이 모두 비고 할 일만 → 요점 상자 없이 본문 + 확인해 주세요
  268: { facts: 0, head: [], dt: [], dd: [], h2: ['확인해 주세요'], ol: 0, gallery: 0, where: 'none', category: '일반 공지' },
  // 알림 종류 배지만 → 요점 상자 없이 본문 위 배지 한 줄(제목 "알림 한눈에" 없음, W1 다듬기)
  269: { facts: 0, tag: '휴원', head: [], dt: [], dd: [], h2: [], ol: 0, gallery: 0, where: 'none', category: '일반 공지' },
  // 본문 없음: 요점 상자 바로 아래 소제목 + 번호 목록, 사진 1장, 예약 상자는 사진 뒤
  270: { head: ['수업 한눈에'], dt: ['수업'], dd: ['[가짜] 본문 없이 목록만 넣은 수업'], h2: ['수업에서 한 일'], ol: 2, gallery: 1, where: 'tail', category: '수업 살펴보기' },
  // 본문 · 목록 없음: 요점 상자 바로 아래 사진 2장, 예약 상자는 사진 뒤
  271: { head: ['학습노트 한눈에'], dt: ['과목', '좋은 점'], dd: ['수학', '[가짜] 본문 없이 사진만 붙은 노트'], h2: [], ol: 0, gallery: 2, where: 'tail', category: '학습노트 및 우수일기' },
};
const FACTS_NOS = [261, 263, 264, 265, 266, 267, 268, 269, 270, 271];

/** 전체 캡처: 아래 고정 줄(BottomBar, position: fixed)을 찍을 때만 글 흐름 맨 끝으로 내려 본문을 가리지 않게 한다 */
async function factsShot(page, file) {
  await page.addStyleTag({ content: '[data-bottom-bar]{position:static !important}' });
  await page.screenshot({ path: path.join(SHOTS, file), fullPage: true });
}

async function factsMetrics(page) {
  return page.evaluate(() => {
    const body = document.querySelector('[data-f="body"]');
    const tail = document.querySelector('[data-f="tail"]');
    const facts = body.querySelector('.post-facts');
    const bodyBox = body.getBoundingClientRect();
    const rows = facts ? [...facts.querySelectorAll('.post-facts__list > div')] : [];
    // 본문 아래 사진 칸: 한 장씩(figure) 또는 사진 묶음(센터 이야기 2장 이상, .post-bundle 한 덩이 — 계획서 Kc7Lq2Wx9Tn4Rb8 8절)
    const figs = [...document.querySelectorAll('[data-f="gallery"] > :is(figure, .post-bundle)')];
    const shots = document.querySelectorAll('[data-f="gallery"] :is(figure, .post-bundle__item)');
    const bodyCta = body.querySelector('.post-cta-box');
    const tailCta = tail.querySelector('.post-cta-box');
    const cta = bodyCta ?? tailCta;
    const btn = cta?.querySelector('a');
    const nav = document.querySelector('[data-f="nav"]');
    // 블록 사이 간격(붙은 간격 찾기): 본문 바로 아래 자식끼리 세로 간격
    const kids = [...body.children];
    const gaps = kids.slice(1).map((k, i) => Math.round(k.getBoundingClientRect().top - kids[i].getBoundingClientRect().bottom));
    // 요점 상자 바로 아래 칸(본문 다음 블록, 없으면 사진 칸 첫 그림, 없으면 예약 상자)까지 간격
    const afterFacts = facts ? (facts.nextElementSibling ?? figs[0] ?? tailCta ?? null) : null;
    // 소제목 바로 아래 번호 목록 간격(요점 상자 유무와 상관없이 같아야 한다)
    const olGaps = [...body.querySelectorAll('h2 + ol, h3 + ol')].map((ol) => Math.round(ol.getBoundingClientRect().top - ol.previousElementSibling.getBoundingClientRect().bottom));
    const lastFig = figs.at(-1);
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      facts: body.querySelectorAll('.post-facts').length,
      tag: body.querySelector('.post-facts-tag')?.textContent ?? null,
      tagFirst: body.firstElementChild?.classList.contains('post-facts-tag') ?? false,
      first: body.firstElementChild?.classList.contains('post-facts') ?? false,
      head: facts ? [...facts.querySelectorAll('.post-facts__head > span')].map((s) => s.textContent) : [],
      label: facts?.getAttribute('aria-label') ?? null,
      lists: facts ? facts.querySelectorAll('dl').length : 0,
      dt: rows.map((r) => r.querySelector('dt').textContent),
      dd: rows.map((r) => r.querySelector('dd').textContent),
      // 이름이 값 위에 있나(360) · 같은 줄인가(768 이상)
      stacked: rows.map((r) => r.querySelector('dd').getBoundingClientRect().top >= r.querySelector('dt').getBoundingClientRect().bottom - 1),
      overflow: [...document.querySelectorAll('[data-f="body"] :is(.post-facts, .post-facts dt, .post-facts dd, .post-facts__head span, li, h2, figure, figcaption), [data-f="gallery"] :is(figure, figcaption, .post-bundle, .post-bundle__item), [data-f="tail"] .post-cta-box')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > bodyBox.right + 1 || el.getBoundingClientRect().left < bodyBox.left - 1)
        .map((el) => `${el.tagName}:${el.textContent.slice(0, 20)}`),
      figWidth: figs.length ? Math.round(Math.min(...figs.map((f) => (f.matches('figure') ? f.querySelector('img') : f).getBoundingClientRect().width))) : 0,
      bodyWidth: Math.round(bodyBox.width),
      gallery: shots.length,
      minGap: gaps.length ? Math.min(...gaps) : null,
      afterFactsGap: afterFacts ? Math.round(afterFacts.getBoundingClientRect().top - facts.getBoundingClientRect().bottom) : null,
      olGaps,
      h2: [...body.querySelectorAll('h2')].map((h) => h.textContent),
      ol: body.querySelectorAll('ol > li').length,
      ctaCount: document.querySelectorAll('.post-cta-box').length,
      where: bodyCta ? 'body' : tailCta ? 'tail' : 'none',
      // 예약 상자는 마지막 사진 아래 · 이전/다음 글 위
      ctaBelowPhotos: cta && lastFig ? cta.getBoundingClientRect().top >= lastFig.getBoundingClientRect().bottom : null,
      ctaAboveNav: cta && nav && !nav.hidden ? cta.getBoundingClientRect().bottom <= nav.getBoundingClientRect().top : null,
      btnHref: btn?.getAttribute('href') ?? null,
      btnHeight: btn ? btn.getBoundingClientRect().height : 0,
      ctaHidden: document.querySelector('[data-f="cta"]').hidden,
      category: document.querySelector('[data-f="category"]').hidden ? null : document.querySelector('[data-f="category"]').textContent,
    };
  });
}

test('요점 상자 틀: 일반 공지 · 수업 살펴보기 · 우수 학습노트 — 최대 · 값 1개 · 경계(할 일만 · 배지만 · 본문 없음) · 360 · 768 · 1280 · 1440 · 상자 줄 · 목록 · 예약 상자 자리 · 사진 칸 · 넘침 없음 · 틀리면 본문만', async () => {
  for (const width of [360, 768, 1280, 1440]) {
    for (const no of FACTS_NOS) {
      const want = FACTS_WANT[no];
      const { page, errors, context } = await open(FACTS_PATH[no], width);
      // 사진(lazy)까지 그린 모양을 잰다
      await page.evaluate(async () => {
        for (const img of document.querySelectorAll('[data-f="body"] img, [data-f="gallery"] img')) img.loading = 'eager';
        await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => i.addEventListener('load', r, { once: true })))));
      });
      const m = await factsMetrics(page);
      const at = `${no} ${width}`;
      const hasFacts = (want.facts ?? 1) === 1;
      assert.ok(m.scroll <= 0, `${at}: 가로 스크롤 ${m.scroll}px`);
      assert.equal(m.facts, hasFacts ? 1 : 0, at);
      assert.equal(m.first, hasFacts, `${at}: 요점 상자가 본문 맨 앞`);
      assert.equal(m.tag, want.tag ?? null, `${at}: 배지 한 줄`);
      if (want.tag) assert.equal(m.tagFirst, true, `${at}: 배지 한 줄은 본문 맨 앞`);
      assert.deepEqual(m.head, want.head, at);
      if (hasFacts) assert.equal(m.label, want.head.at(-1));
      assert.equal(m.lists, want.dt.length ? 1 : 0, `${at}: 빈 줄 목록 없음`);
      assert.deepEqual(m.dt, want.dt, at);
      assert.deepEqual(m.dd, want.dd, at);
      assert.ok(m.stacked.every((s) => s === width < 768), `${at}: 360 은 이름 위 · 값 아래, 768 부터 같은 줄 (${m.stacked})`);
      assert.deepEqual(m.overflow, [], `${at}: 넘치거나 잘린 칸`);
      assert.equal(m.gallery, want.gallery, `${at}: 본문 아래 사진 칸`);
      if (m.gallery) assert.ok(m.figWidth >= m.bodyWidth - 2, `${at}: 사진은 본문 폭 가득(${m.figWidth} / ${m.bodyWidth})`);
      assert.ok(m.minGap === null || m.minGap >= 12, `${at}: 블록 사이가 붙음(${m.minGap}px)`);
      if (hasFacts) assert.ok(m.afterFactsGap === null || m.afterFactsGap >= 24, `${at}: 요점 상자 바로 아래 간격 ${m.afterFactsGap}px`);
      assert.ok(m.olGaps.every((g) => g === 12), `${at}: 소제목 아래 번호 목록 간격 12px (${m.olGaps})`);
      assert.deepEqual(m.h2, want.h2, at);
      assert.equal(m.ol, want.ol, at);
      assert.equal(m.where, want.where, `${at}: 예약 상자 자리`);
      assert.equal(m.ctaCount, want.where === 'none' ? 0 : 1, `${at}: 예약 상자는 한 번만`);
      assert.equal(m.ctaHidden, want.where !== 'none', `${at}: 틀의 예약 상자가 있으면 아래 기본 예약 한 줄은 숨김`);
      if (want.where !== 'none') {
        assert.equal(m.btnHref, '/reserve/?center=songdo&type=test', '지금 사이트의 진단 테스트 예약 길');
        assert.ok(m.btnHeight >= 44, '터치 44px');
        if (m.gallery) assert.equal(m.ctaBelowPhotos, true, `${at}: 예약 상자는 마지막 사진 아래`);
        assert.notEqual(m.ctaAboveNav, false, `${at}: 예약 상자는 이전 · 다음 글 위`);
      }
      assert.equal(m.category, want.category, at);
      if (no === 261) assert.equal(await page.locator('[data-f="body"] li', { hasText: LONG_FACT_LINE }).count(), 1);
      if (width === 360 || width === 1440) await axe(page, `요점 상자 ${at}`);
      await factsShot(page, `facts-${no}-${width}.png`);
      assert.deepEqual(errors, [], at);
      await context.close();
    }
    // 262: 시간 형식이 틀린 자료 → 요점 상자 · 목록 없이 본문만, 기본 예약 한 줄은 보인다
    const bad = await open(FACTS_PATH[262], width);
    const b = await factsMetrics(bad.page);
    assert.equal(b.facts, 0);
    assert.deepEqual(b.h2, []);
    assert.equal(b.where, 'none');
    assert.equal(b.ctaHidden, false);
    assert.ok(b.scroll <= 0);
    assert.equal(b.category, '일반 공지', '분류 자리는 공지 종류(자료가 틀려도)');
    assert.match(await bad.page.locator('[data-f="body"]').textContent(), /본문만 보여야 합니다/);
    assert.ok(!(await bad.page.content()).includes('아침 9시'), '틀린 자료 글자가 화면에 나오지 않음');
    await factsShot(bad.page, `facts-262-bad-${width}.png`);
    assert.deepEqual(bad.errors, []);
    await bad.context.close();
  }
});

/**
 * 예약 상자 모양 하나로(W1 다듬기, 총괄 캡처 판단 2026-12-10): 글 아래 기본 예약 상자(.post__cta)와 틀 예약 상자(.post-cta-box)가
 * 같은 껍데기(테두리 1px + 금색 왼쪽 줄 4px, 회색 바탕 없음)이고, 한 글에 예약 상자는 하나만 보인다.
 * 안의 글은 그대로 — 기본은 "회원가입 없이도 예약하실 수 있습니다." 한 줄(센터 이야기는 해요체 "있어요."), 틀 상자는 제목 + 두 문장. 신청 받는 설명회 안내 글은 없음 — [참석 예약]은 맨 위 일정 상자에만(2026-12-24).
 * 캡처: reports/posts-fake/cta-{종류}-{360|1280}.png(예약 상자와 그 위아래 조금)
 */
const CTA_KINDS = [
  ['plain-story', '/songdo/stories/101/', 'default'],
  ['plain-notice', '/songdo/notices/202/', 'default'],
  ['hub-notice', '/notices/203/', 'default'],
  ['admission', '/admission/302/', 'default'],
  ['newsletter', '/songdo/notices/221/', 'default'],
  ['general-notice', '/songdo/notices/261/', 'default'],
  ['class-open', '/songdo/notices/212/', 'box'],
  ['event-open', '/songdo/notices/231/', null],
  ['class-look-photos', '/songdo/stories/263/', 'box'],
  ['class-look-no-photo', '/songdo/stories/265/', 'box'],
  ['study-note', '/songdo/stories/264/', 'box'],
];

test('예약 상자 모양: 글 종류마다 같은 껍데기(테두리 + 금색 왼쪽 줄) · 한 글에 하나(설명회는 일정 상자) · 안의 글은 종류대로 · 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    for (const [kind, url, want] of CTA_KINDS) {
      const { page, errors, context } = await open(url, width);
      if (kind.startsWith('event')) await page.locator('[data-post-article][data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
      const at = `${kind} ${width}`;
      const m = await page.evaluate(() => {
        const shown = [...document.querySelectorAll('.post__cta, .post-cta-box')].filter((el) => el.checkVisibility());
        const el = shown[0];
        const cs = el ? getComputedStyle(el) : null;
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim();
        const probe = document.createElement('i');
        probe.style.color = accent;
        document.body.append(probe);
        const accentRgb = getComputedStyle(probe).color;
        probe.remove();
        return {
          count: shown.length,
          cls: el?.className ?? null,
          text: el?.textContent.replace(/\s+/g, ' ').trim() ?? null,
          left: cs ? [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor] : null,
          top: cs ? [cs.borderTopWidth, cs.borderTopStyle] : null,
          bg: cs?.backgroundColor ?? null,
          accentRgb,
          scroll: document.documentElement.scrollWidth - innerWidth,
          btn: el?.querySelector('a')?.getBoundingClientRect().height ?? 0,
        };
      });
      assert.equal(m.count, want ? 1 : 0, `${at}: 예약 상자 수`);
      if (!want) {
        assert.equal(await page.locator('main article a[href^="/reserve/"]:visible').count(), 1, `${at}: 예약 단추는 일정 상자에 하나`);
        assert.deepEqual(errors, [], at);
        await context.close();
        continue;
      }
      assert.equal(m.cls, want === 'default' ? 'post__cta' : 'post-cta-box', at);
      assert.deepEqual(m.left, ['4px', 'solid', m.accentRgb], `${at}: 금색 왼쪽 줄`);
      assert.deepEqual(m.top, ['1px', 'solid'], `${at}: 테두리`);
      assert.equal(m.bg, 'rgba(0, 0, 0, 0)', `${at}: 회색 바탕 없음`);
      // 말투: 센터 이야기는 해요체, 공지 · 입시정보는 합니다체(docs/19-tone-and-voice.md)
      const story = url.includes('/stories/');
      if (want === 'default') assert.equal(m.text, `회원가입 없이도 예약하실 수 ${story ? '있어요' : '있습니다'}.진단 테스트 예약`, at);
      else if (story) assert.ok(m.text.includes('보시면 좋아요. 회원가입 없이도 예약하실 수 있어요.') && !m.text.includes('니다'), `${at}: 말투 ${m.text}`);
      else assert.ok(!/[아어해]요\./.test(m.text), `${at}: 말투 ${m.text}`);
      if (want === 'default') assert.ok(m.text.endsWith('예약'), at);
      else assert.match(m.text, /^(진단 테스트 예약|.+ 예약)/, at);
      assert.ok(m.btn >= 44, `${at}: 단추 44px`);
      assert.ok(m.scroll <= 0, `${at}: 가로 스크롤`);
      const box = page.locator('.post__cta:visible, .post-cta-box:visible').first();
      await box.scrollIntoViewIfNeeded();
      const r = await box.boundingBox();
      const pad = 48;
      await page.addStyleTag({ content: '[data-bottom-bar]{display:none !important}' });
      await page.screenshot({
        path: path.join(SHOTS, `cta-${kind}-${width}.png`),
        clip: { x: 0, y: Math.max(0, r.y - pad), width, height: r.height + pad * 2 },
      });
      assert.deepEqual(errors, [], at);
      await context.close();
    }
  }
});

/** 세 그리기 길 비교용: 본문 · 사진 칸 · 글 끝 칸 마크업(빌드의 블록 사이 줄바꿈과 빌드만 만드는 그림의 작은 판 srcset · sizes 는 뺀다) · 기본 예약 한 줄 숨김 · 분류 */
async function factsSlots(root) {
  const html = async (f) => (await root.locator(`[data-f="${f}"]`).innerHTML()).replace(BETWEEN_BLOCKS, '><').replace(/ (?:srcset|sizes)="[^"]*"/g, '').replace(' fetchpriority="high"', ' loading="lazy"');
  return {
    body: await html('body'),
    gallery: await html('gallery'),
    tail: await html('tail'),
    ctaHidden: await root.locator('[data-f="cta"]').isHidden(),
    category: await root.locator('[data-f="category"]').textContent(),
  };
}

test('요점 상자 틀: 세 그리기 길이 같은 마크업 — 정적 글(빌드) = 대체 주소(브라우저) = 관리자 미리보기(iframe) · 본문 · 사진 칸 · 예약 상자 자리 · 분류', async () => {
  for (const no of FACTS_NOS) {
    const src = FACTS_POSTS.find((p) => p.id === no);
    const list = src.type === 'story' ? '/songdo/stories/' : '/songdo/notices/';
    const late = { ...src, id: no + 100, title: `[가짜] 빌드 뒤 ${no}`, published_at: '2026-11-29T02:00:00.000Z' };
    const data = { ...DATA, posts: [...DATA.posts, late] };
    for (const width of [360, 1440]) {
      const s = await open(FACTS_PATH[no], width);
      const want = await factsSlots(s.page);
      if ((FACTS_WANT[no].facts ?? 1) === 1) assert.ok(want.body.startsWith('<section class="post-facts" aria-label="'), want.body.slice(0, 80));
      assert.equal(want.tail.includes('post-cta-box'), FACTS_WANT[no].where === 'tail', `${no}: 정적 글 글끝 칸`);
      assert.equal(want.body.includes('post-cta-box'), FACTS_WANT[no].where === 'body', `${no}: 정적 글 본문 예약 상자`);
      assert.equal(want.ctaHidden, FACTS_WANT[no].where !== 'none');
      assert.equal(want.category, FACTS_WANT[no].category);
      await s.context.close();

      // ② 대체 주소: 빌드 뒤 발행된 같은 자료의 글
      const q = await open(`${list}view/?no=${late.id}`, width, { data });
      await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(q.page), want, `${no} ${width}: 대체 주소가 정적 글과 다름`);
      assert.deepEqual(q.errors, []);
      await q.context.close();

      // ③ 관리자 미리보기(src/lib/admin/editor/preview.ts 와 같은 방법)
      const p = await open(list, width);
      await p.page.evaluate(
        ([post, url]) => {
          window.__weizPostPreview = post;
          const frame = document.createElement('iframe');
          frame.src = url;
          frame.id = 'pv';
          frame.style.cssText = 'width:100%;height:600px';
          document.body.append(frame);
        },
        [{ ...src, id: 0, status: 'draft' }, `${list}view/?preview=1`],
      );
      const frame = p.page.frameLocator('#pv');
      await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(frame), want, `${no} ${width}: 미리보기가 정적 글과 다름`);
      assert.deepEqual(p.errors, []);
      await p.context.close();
    }
  }
});

/**
 * 정리 그림(자료로 만들기 W-I, src/lib/post-visuals.ts): 가짜 글 281(수업 살펴보기 최대 — 요점 3줄 · 일정 10건 · 60자/40자 긴 낱말) ·
 * 282(우수 학습노트 최소 — 요점 1줄 · 일정 1건). 세 그리기 길(정적 글 · 대체 주소 · 관리자 미리보기)이 같은 마크업,
 * 360 · 768 · 1280 에서 가로 스크롤 · 넘침 · 빈 목록 없음, 일정 띠는 360 날짜 위 · 일정 아래, 768 부터 같은 줄.
 * 틀린 자료(요점 4줄 · 없는 날짜)는 대체 주소에서도 본문만. 캡처: reports/posts-fake/visuals-{번호}-{폭}.png
 */
const VISUAL_WANT = {
  281: { path: '/songdo/stories/281/', list: '/songdo/stories/', pts: 3, tl: 10 },
  282: { path: '/songdo/stories/282/', list: '/songdo/stories/', pts: 1, tl: 1 },
};

test('정리 그림(W-I): 핵심 요점 · 주요 일정 띠 — 세 그리기 길 같은 마크업 · 360 · 768 · 1280 넘침 없음 · 틀리면 본문만', async () => {
  for (const [no, want] of Object.entries(VISUAL_WANT)) {
    const src = FACTS_POSTS.find((p) => p.id === Number(no));
    const late = { ...src, id: Number(no) + 100, title: `[가짜] 빌드 뒤 ${no}`, published_at: src.published_at };
    const data = { ...DATA, posts: [...DATA.posts, late] };
    for (const width of [360, 768, 1280]) {
      const at = `${no} ${width}`;
      const s = await open(want.path, width);
      const m = await s.page.evaluate(() => {
        const body = document.querySelector('[data-f="body"]');
        const box = body.getBoundingClientRect();
        const boxes = [...body.querySelectorAll('.post-facts')];
        const items = [...body.querySelectorAll('.post-tl__i')];
        return {
          scroll: document.documentElement.scrollWidth - innerWidth,
          labels: boxes.map((b) => b.getAttribute('aria-label')),
          pts: body.querySelectorAll('.post-facts__pts > li').length,
          tl: items.length,
          empty: [...body.querySelectorAll('ul, ol, dl')].filter((l) => l.children.length === 0).length,
          stacked: items.map((i) => i.querySelector('.post-tl__t').getBoundingClientRect().top >= i.querySelector('.post-tl__d').getBoundingClientRect().bottom - 1),
          overflow: [...body.querySelectorAll('.post-facts, .post-facts li, .post-tl__d, .post-tl__t')]
            .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > box.right + 1)
            .map((el) => `${el.className}:${el.textContent.slice(0, 20)}`),
          gaps: boxes.slice(1).map((b, i) => Math.round(b.getBoundingClientRect().top - boxes[i].getBoundingClientRect().bottom)),
        };
      });
      assert.ok(m.scroll <= 0, `${at}: 가로 스크롤 ${m.scroll}px`);
      assert.deepEqual(m.labels, [src.template === 'class_look' ? '수업 한눈에' : '학습노트 한눈에', '핵심 요점', '주요 일정'], at);
      assert.equal(m.pts, want.pts, at);
      assert.equal(m.tl, want.tl, at);
      assert.equal(m.empty, 0, `${at}: 빈 목록`);
      assert.ok(m.stacked.every((x) => x === width < 768), `${at}: 360 날짜 위 · 일정 아래, 768 부터 같은 줄 (${m.stacked})`);
      assert.deepEqual(m.overflow, [], `${at}: 넘치거나 잘린 칸`);
      assert.ok(m.gaps.every((g) => g >= 24), `${at}: 상자 사이 간격 (${m.gaps})`);
      if (width === 360) await axe(s.page, `정리 그림 ${at}`);
      await factsShot(s.page, `visuals-${no}-${width}.png`);
      const wantSlots = await factsSlots(s.page);
      assert.deepEqual(s.errors, [], at);
      await s.context.close();

      // ② 대체 주소(빌드 뒤 발행된 같은 자료의 글)
      const q = await open(`${want.list}view/?no=${late.id}`, width, { data });
      await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(q.page), wantSlots, `${at}: 대체 주소가 정적 글과 다름`);
      assert.deepEqual(q.errors, []);
      await q.context.close();

      // ③ 관리자 미리보기(iframe)
      const p = await open(want.list, width);
      await p.page.evaluate(
        ([post, url]) => {
          window.__weizPostPreview = post;
          const frame = document.createElement('iframe');
          frame.src = url;
          frame.id = 'pv';
          frame.style.cssText = 'width:100%;height:600px';
          document.body.append(frame);
        },
        [{ ...src, id: 0, status: 'draft' }, `${want.list}view/?preview=1`],
      );
      const frame = p.page.frameLocator('#pv');
      await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(frame), wantSlots, `${at}: 미리보기가 정적 글과 다름`);
      assert.deepEqual(p.errors, []);
      await p.context.close();
    }
  }
  // 틀린 자료: 대체 주소에서도 틀 요소 없이 본문만(빈 상자 · 빈 목록 0)
  const src = FACTS_POSTS.find((p) => p.id === 282);
  for (const [k, bad] of [
    ['pts4', { ...src.template_data, points: ['[가짜] 1', '[가짜] 2', '[가짜] 3', '[가짜] 4'] }],
    ['date', { ...src.template_data, timeline: [{ date: '2027-02-30', label: '[가짜] 없는 날' }] }],
  ]) {
    const late = { ...src, id: 990, title: `[가짜] 틀린 정리 그림 ${k}`, template_data: bad };
    const q = await open('/songdo/stories/view/?no=990', 360, { data: { ...DATA, posts: [...DATA.posts, late] } });
    await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
    const body = q.page.locator('[data-f="body"]');
    assert.equal(await body.locator('.post-facts, ul:empty, ol:empty').count(), 0, k);
    assert.match(await body.textContent(), /정리 그림 시험 글/, k);
    assert.deepEqual(q.errors, []);
    await q.context.close();
  }
});

test('요점 상자 틀: 일부러 틀리게 하면 시험이 잡는다(수업 한 글자 · 한 일 한 줄 · 사진 1장을 바꾼 자료는 같은 마크업 비교에서 실패)', async () => {
  const src = FACTS_POSTS.find((p) => p.id === 263);
  const s = await open(FACTS_PATH[263], 360);
  const want = await factsSlots(s.page);
  await s.context.close();
  const changes = [
    { template_data: { ...src.template_data, lesson: `${src.template_data.lesson.slice(0, 59)}!` } },
    { template_data: { ...src.template_data, activities: src.template_data.activities.slice(0, 5) } },
    { images: src.images.slice(0, 4) },
    // 사진이 없으면 예약 상자 자리가 본문 끝으로 바뀐다(글 끝 칸 비교가 잡는다)
    { images: [] },
  ];
  for (const [i, change] of changes.entries()) {
    const late = { ...src, ...change, id: 390 + i, title: `[가짜] 바뀐 수업 살펴보기 ${i}`, published_at: '2026-11-29T03:00:00.000Z' };
    const q = await open(`/songdo/stories/view/?no=${late.id}`, 360, { data: { ...DATA, posts: [...DATA.posts, late] } });
    await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
    assert.notDeepEqual({ ...(await factsSlots(q.page)), category: want.category }, want, `바꾼 자료 ${i}`);
    await q.context.close();
  }
});

/**
 * 설명회·간담회 안내 글(template event_notice, 글 자동화 5단계 화면 ③, src/lib/post-event.ts). 가짜 글 231(신청 중) · 232(마감) ·
 * 233(끝남) · 234(통합). 일시 · 장소 · 대상 · 종류는 짝 일정에서 읽고, 정원은 보이지 않는다. 정적 글도 브라우저에서 일정을 다시 읽어
 * 지금 시각으로 다시 판정한다(root data-ev-ready="1" 이 그 끝).
 * 캡처: reports/posts-fake/event-{open|closed|past|hub}-{360|1440}.png
 */
const EV_SHOTS = { 231: 'open', 232: 'closed', 233: 'past', 234: 'hub' };
// timeout: 읽기 실패 시험은 supabase-js 가 네트워크 오류 GET 을 몇 번 다시 보낸 뒤(대기 포함 약 20초) 끝나므로 길게 준다
const evReady = (page, timeout = STALL_WAIT_MS) => page.locator('[data-post-article][data-ev-ready="1"]').waitFor({ timeout });

async function evMetrics(page) {
  return page.evaluate(() => {
    const body = document.querySelector('[data-f="body"]');
    const box = body.querySelector('[data-ev="box"]');
    const end = body.querySelector('[data-ev="end"]');
    const btn = box?.querySelector('a');
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      state: box ? [...box.classList].find((c) => c.startsWith('post-ev--'))?.slice(9) : null,
      kind: box?.querySelector('.post-ev__kind')?.textContent ?? null,
      stateText: box?.querySelector('.post-ev__state')?.textContent ?? null,
      facts: box ? [...box.querySelectorAll('.post-ev__facts > div')].map((d) => `${d.querySelector('dt').textContent}=${d.querySelector('dd').textContent}`) : [],
      btnHref: btn?.getAttribute('href') ?? null,
      btnHeight: btn ? btn.getBoundingClientRect().height : 0,
      note: box?.querySelector('.post-ev__note')?.textContent ?? null,
      endHref: end?.querySelector('a')?.getAttribute('href') ?? null,
      endText: end?.textContent ?? null,
      first: body.firstElementChild === box,
      last: !end || body.lastElementChild === end,
      h2: [...body.querySelectorAll('h2')].map((h) => h.textContent),
      topics: [...body.querySelectorAll('ul li')].map((li) => li.textContent),
      ended: !document.querySelector('[data-f="ended"]').hidden,
      ctaHidden: document.querySelector('[data-f="cta"]').hidden,
      category: document.querySelector('[data-f="category"]').hidden ? null : document.querySelector('[data-f="category"]').textContent,
      text: document.querySelector('[data-post-article]').textContent,
    };
  });
}

test('설명회·간담회 안내 글: 신청 중 · 신청 마감 · 끝난 행사 · 통합 — 일정 상자 · 예약 버튼 · 끝남 표시 · 정원 없음 · 360 · 1440', async () => {
  for (const width of [360, 1440]) {
    for (const no of [231, 232, 233, 234]) {
      const path_ = no === 234 ? '/notices/234/' : `/songdo/notices/${no}/`;
      const { page, errors, context } = await open(path_, width);
      await evReady(page);
      const m = await evMetrics(page);
      assert.ok(m.scroll <= 0, `${no} ${width}: 가로 스크롤 ${m.scroll}px`);
      // 분류 자리는 짝 일정 종류로 정한 공지 종류(원장님 결정 2026-12-14 · 2026-12-17 합침): 231 간담회 · 232 · 234 설명회 → 설명회 및 간담회, 233 행사
      assert.equal(m.category, { 231: '설명회 및 간담회', 232: '설명회 및 간담회', 233: '행사', 234: '설명회 및 간담회' }[no]);
      assert.equal(m.first, true, '일정 상자는 본문 맨 위');
      assert.equal(m.last, true, '일정 링크는 본문 맨 아래');
      assert.equal(m.ctaHidden, true, '아래 기본 진단 테스트 예약 한 줄은 숨김');
      assert.ok(!/정원|20가정|20명|남은 자리/.test(m.text), `${no}: 정원 · 남은 자리가 화면에 없음`);
      if (no === 231) {
        assert.equal(m.state, 'open');
        assert.equal(m.kind, '간담회');
        // 마감 날짜에 해: 일정(2099년)이 올해가 아니라 해를 붙인다(화면 통일 B-4)
        assert.match(m.stateText, /^신청\s받는\s중\s·\s2099년\s5월\s13일\u2060\([월화수목금토일]\)\s마감$/);
        assert.deepEqual(m.facts.map((f) => f.split('=')[0]), ['일시', '장소', '대상']);
        assert.match(m.facts[0], /^일시=2099년\s5월\s15일\u2060\([월화수목금토일]\) 10:30\u2060–\u206012:00$/);
        assert.equal(m.btnHref, `/reserve/?type=event&event=${EV_OPEN}&center=songdo`);
        assert.ok(m.btnHeight >= 44, '터치 44px');
        assert.equal(m.endHref, null, '신청 중이면 아래 칸 없음 — [참석 예약]은 일정 상자에만');
        assert.deepEqual(m.h2, ['다루는 내용']);
        assert.deepEqual(m.topics, ['[가짜] 중등 평가 방식과 준비 순서', '[가짜] 학년별 수업 흐름', '[가짜] <가정>에서 함께 볼 학습 기록']);
        assert.equal(m.ended, false);
      } else if (no === 232) {
        assert.equal(m.state, 'closed');
        assert.equal(m.kind, '설명회');
        assert.equal(m.stateText, '신청 마감');
        assert.deepEqual(m.facts.map((f) => f.split('=')[0]), ['일시', '장소'], '대상이 비면 줄을 뺀다');
        assert.equal(m.btnHref, null, '예약 버튼 없음');
        assert.match(m.note, /신청이 마감되었습니다/);
        assert.equal(m.endHref, '/songdo/notices/', '센터 화면 → 그 센터 공지사항 목록(원장님 결정 2026-12-24)');
        assert.deepEqual(m.h2, [], '다루는 내용 0개면 제목도 없음');
        assert.equal(m.ended, false);
      } else if (no === 233) {
        assert.equal(m.state, 'past');
        assert.equal(m.kind, '행사');
        assert.equal(m.stateText, '끝난 행사입니다');
        assert.equal(m.btnHref, null);
        assert.equal(m.note, '이 행사는 끝났습니다. 다음 설명회·간담회·행사는 공지사항에서 보실 수 있습니다.');
        assert.equal(m.endHref, '/songdo/notices/');
        assert.match(m.endText, /공지사항 전체 보기/);
        assert.equal(m.ended, true, '글 머리에 끝남 표시');
      } else {
        assert.equal(m.state, 'open');
        assert.equal(m.stateText, '신청 받는 중', '신청 마감 칸이 없으면 날짜 없이');
        assert.equal(m.btnHref, `/reserve/?type=event&event=${EV_HUB}`, '통합 일정은 센터를 넘기지 않는다');
        assert.match(m.facts[0], /^일시=2099년\s7월\s10일\u2060\([월화수목금토일]\) 14:00\u2060–\u206016:00$/);
      }
      await axe(page, `안내 글 ${no} ${width}`);
      await page.screenshot({ path: path.join(SHOTS, `event-${EV_SHOTS[no]}-${width}.png`), fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('설명회·간담회 안내 글: 세 그리기 길이 같은 마크업 — 정적 글(빌드) = 대체 주소(브라우저) = 관리자 미리보기(iframe)', async () => {
  for (const no of [231, 232, 233]) {
    const src = EVENT_POSTS.find((p) => p.id === no);
    const event = FAKE_EVENTS.find((e) => e.id === src.event_id);
    const late = { ...src, id: no + 10, title: `[가짜] 빌드 뒤 안내 글 ${no}`, published_at: '2026-11-29T02:00:00.000Z' };
    const data = { ...DATA, posts: [...DATA.posts, late] };
    for (const width of [360, 1440]) {
      const s = await open(`/songdo/notices/${no}/`, width);
      await evReady(s.page);
      const staticHtml = (await s.page.locator('[data-f="body"]').innerHTML()).replace(BETWEEN_BLOCKS, '><');
      assert.ok(staticHtml.includes('&lt;b&gt;태그&lt;/b&gt; &amp; "따옴표"'), '본문 특수 문자는 글자로');
      const staticEnded = await s.page.locator('[data-f="ended"]').isHidden();
      await s.context.close();

      const q = await open(`/songdo/notices/view/?no=${no + 10}`, width, { data });
      await evReady(q.page);
      assert.equal(await q.page.locator('[data-f="body"]').innerHTML(), staticHtml, `${no}: 대체 주소 마크업이 정적 글과 다름`);
      assert.equal(await q.page.locator('[data-f="cta"]').isHidden(), true);
      assert.equal(await q.page.locator('[data-f="ended"]').isHidden(), staticEnded);
      assert.equal(await q.page.locator('[data-f="category"]').textContent(), { 231: '설명회 및 간담회', 232: '설명회 및 간담회', 233: '행사' }[no], '대체 주소도 짝 일정 종류');
      assert.deepEqual(q.errors, []);
      await q.context.close();

      // 관리자 미리보기: 부모 창이 글과 짝 일정(event)을 넘긴다(관리자 화면 작업이 같은 모양으로 넘긴다)
      const p = await open('/songdo/notices/', width);
      await p.page.evaluate((post) => {
        window.__weizPostPreview = post;
        const frame = document.createElement('iframe');
        frame.src = '/songdo/notices/view/?preview=1';
        frame.id = 'pv';
        frame.style.cssText = 'width:100%;height:600px';
        document.body.append(frame);
      }, { ...src, id: 0, status: 'draft', event });
      const frame = p.page.frameLocator('#pv');
      await frame.locator('[data-post-article][data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
      assert.equal(await frame.locator('[data-f="body"]').innerHTML(), staticHtml, `${no}: 미리보기 마크업이 정적 글과 다름`);
      assert.deepEqual(p.errors, []);
      await p.context.close();
    }
  }
});

test('설명회·간담회 안내 글: 기기 시간대를 바꿔도 같은 글자(한국 시간 표시)', async () => {
  const texts = [];
  for (const tz of ['Asia/Seoul', 'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
    for (const route of ['/songdo/notices/231/', '/songdo/notices/view/?no=241', '/notices/234/']) {
      const late = { ...EVENT_POSTS[0], id: 241, published_at: '2026-11-29T02:00:00.000Z' };
      const { page, errors, context } = await open(route, 360, { tz, data: { ...DATA, posts: [...DATA.posts, late] } });
      await evReady(page);
      texts.push([`${route}`, tz, await page.locator('[data-ev="box"]').textContent()]);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  for (const route of new Set(texts.map((t) => t[0]))) {
    const list = texts.filter((t) => t[0] === route);
    assert.ok(list.every((t) => t[2] === list[0][2]), `${route}: 시간대마다 글자가 다름 ${JSON.stringify(list)}`);
  }
  assert.match(texts[0][2], /2099년\s5월\s15일\u2060\([월화수목금토일]\) 10:30\u2060–\u206012:00/);
});

test('설명회·간담회 안내 글: 정적 글도 브라우저에서 다시 판정 — 빌드 뒤 [마감] · 행사가 지남 · 마감 풀기', async () => {
  const at = (data) => ({ ...DATA, events: DATA.events.map((e) => (e.id === data.id ? { ...e, ...data } : e)) });
  // 빌드 때 신청 중 → 브라우저: 마감
  const a = await open('/songdo/notices/231/', 360, { data: at({ id: EV_OPEN, is_closed: true }) });
  await evReady(a.page);
  let m = await evMetrics(a.page);
  assert.equal(m.state, 'closed');
  assert.equal(m.btnHref, null);
  assert.equal(m.endHref, '/songdo/notices/');
  await a.page.screenshot({ path: path.join(SHOTS, 'event-open-rejudged-closed-360.png'), fullPage: true });
  await a.context.close();
  // 빌드 때 신청 중 → 브라우저: 끝난 행사(일정이 지남 — 끝 시각이 지난 날)
  const b = await open('/songdo/notices/231/', 360, { data: at({ id: EV_OPEN, event_at: '2021-05-15T01:30:00.000Z', ends_at: '2021-05-15T03:00:00.000Z', apply_until: '2021-05-13T14:59:00.000Z' }) });
  await evReady(b.page);
  m = await evMetrics(b.page);
  assert.equal(m.state, 'past');
  assert.equal(m.ended, true);
  assert.equal(m.first && m.last, true, '바뀐 상자도 같은 자리');
  await b.context.close();
  // 빌드 때 마감 → 브라우저: 마감 풀림(신청 중)
  const c = await open('/songdo/notices/232/', 360, { data: at({ id: EV_CLOSED, is_closed: false }) });
  await evReady(c.page);
  m = await evMetrics(c.page);
  assert.equal(m.state, 'open');
  assert.equal(m.btnHref, `/reserve/?type=event&event=${EV_CLOSED}&center=songdo`);
  await c.context.close();
  // 빈 응답(일정이 내려감 · 지워짐) → 참석 예약 단추를 없애고 공개가 끝났음을 알린다(채점 stage5 재작업 5)
  const d = await open('/songdo/notices/231/', 360, { data: { ...DATA, events: [] } });
  await evReady(d.page);
  m = await evMetrics(d.page);
  assert.equal(m.state, 'closed');
  assert.equal(m.stateText, '공개 끝남');
  assert.equal(m.note, '공개가 끝난 일정입니다. 다른 설명회·간담회·행사는 공지사항에서 보실 수 있습니다.');
  assert.equal(m.btnHref, null, '공개가 끝난 일정에 참석 예약 단추가 남음');
  assert.equal(m.endHref, '/songdo/notices/', '공개 끝남도 그 센터 공지사항 목록');
  assert.equal(m.ctaHidden, true);
  assert.ok(m.facts.some((f) => f.startsWith('일시=')), '일시 줄은 그대로');
  await d.page.screenshot({ path: path.join(SHOTS, 'event-gone-360.png'), fullPage: true });
  await d.context.close();
});

/** 시계 · 조회 실패를 고른 열기(채점 stage5 재작업 5 · 9). events: 'ok' | 'abort'(네트워크 끊김) | '500' | 'empty' */
async function openEv(pathname, { time = null, events = 'ok', width = 360, init = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    methods.push(req.method());
    urls.push(decodeURIComponent(req.url()));
    const isEvents = req.url().includes('/rest/v1/events?');
    if (isEvents && events === 'abort') return route.abort('internetdisconnected');
    if (isEvents && events === '500') return route.fulfill({ status: 500, json: { code: 'XX000', message: '[가짜] 서버 오류' } });
    let rows;
    try { rows = respond(req.url(), isEvents && events === 'empty' ? { ...DATA, events: [] } : DATA); } catch (e) { if (e.status) return route.fulfill({ status: e.status, json: e.body }); throw e; } // 가짜 DB 거절(events 칸별 권한 401 42501)
    if (wantsObject(req.headers().accept)) {
      return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  if (time) await page.clock.install({ time: new Date(time) });
  if (init) await page.addInitScript(init);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, errors, context };
}

// 가짜 일정 231: 신청 마감 2099-05-13 23:59(한국) · 시작 05-15 10:30 · 끝 12:00
const BEFORE_APPLY_END = '2099-05-10T00:00:00Z';
const AFTER_APPLY_END = '2099-05-14T00:00:00Z';
const AFTER_EVENT_END = '2099-05-16T00:00:00Z';
// 안내 글 없는 가짜 일정 235: 신청 마감 2099-08-18 23:59(한국) · 시작 08-20 14:00 · 끝 시각 없음
const BARE_BEFORE = '2099-08-01T00:00:00Z';
const BARE_CLOSED = '2099-08-19T00:00:00Z';
const BARE_ENDED = '2099-08-22T00:00:00Z';

test('설명회·간담회 안내 글: 다시 읽기 실패(네트워크 · 500)면 빌드 때 일정으로 지금 시각에 다시 판정 · 시계를 바꿔 신청 받는 중 → 마감 → 끝남', async () => {
  for (const events of ['abort', '500']) {
    for (const [time, state] of [
      [BEFORE_APPLY_END, 'open'],
      [AFTER_APPLY_END, 'closed'],
      [AFTER_EVENT_END, 'past'],
    ]) {
      const { page, errors, context } = await openEv('/songdo/notices/231/', { time, events });
      await evReady(page, 45_000);
      const m = await evMetrics(page);
      const label = `${events} ${time}`;
      assert.equal(m.state, state, label);
      assert.equal(m.btnHref !== null, state === 'open', `${label}: 참석 예약 단추`);
      assert.equal(m.endHref === '/songdo/notices/', state !== 'open', `${label}: 아래 칸`);
      assert.equal(m.ended, state === 'past', `${label}: 끝남 표시`);
      assert.deepEqual(errors, [], label);
      if (events === 'abort' && state === 'closed') await page.screenshot({ path: path.join(SHOTS, 'event-fail-closed-360.png'), fullPage: true });
      await context.close();
    }
  }
  // 조회가 되는 평소: 같은 시계 세 시점에서 같은 판정
  for (const [time, state] of [
    [BEFORE_APPLY_END, 'open'],
    [AFTER_APPLY_END, 'closed'],
    [AFTER_EVENT_END, 'past'],
  ]) {
    const { page, context } = await openEv('/songdo/notices/231/', { time });
    await evReady(page);
    assert.equal((await evMetrics(page)).state, state, `ok ${time}`);
    await context.close();
  }
});

// 가짜 통합 일정 234: 신청 마감 칸 없음(시작 시각까지) · 시작 2099-07-10 14:00(한국) · 끝 16:00
test('통합 안내 글 /notices/234/: 다시 읽기 실패(네트워크 · 500)면 빌드 때 일정으로 지금 시각에 다시 판정(채점 stage5-rework F)', async () => {
  for (const events of ['abort', '500']) {
    for (const [time, state] of [
      ['2099-07-01T00:00:00Z', 'open'],
      ['2099-07-10T06:00:00Z', 'closed'],
      ['2099-07-11T00:00:00Z', 'past'],
    ]) {
      const { page, errors, context } = await openEv('/notices/234/', { time, events });
      await evReady(page, 45_000);
      const m = await evMetrics(page);
      const label = `234 ${events} ${time}`;
      assert.equal(m.state, state, label);
      assert.equal(m.btnHref !== null, state === 'open', `${label}: 참석 예약 단추`);
      assert.equal(m.endHref === '/events/', state !== 'open', `${label}: 아래 칸`);
      assert.equal(m.ended, state === 'past', `${label}: 끝남 표시`);
      assert.ok(!/공개 끝남/.test(m.stateText ?? ''), `${label}: 실패를 공개 끝남으로 보지 않는다`);
      assert.equal(m.scroll, 0, `${label}: 가로 넘침`);
      assert.deepEqual(errors, [], label);
      if (events === 'abort' && state === 'open') await page.screenshot({ path: path.join(SHOTS, 'event-234-fail-open-360.png'), fullPage: true });
      await context.close();
    }
  }
});

test('설명회·간담회 안내 글: 일정 다시 읽기는 첫 그리기 뒤(supabase 조각 · events 조회가 FCP 전에 시작하지 않음, 채점 stage5 재작업 0)', async () => {
  for (const p of ['/songdo/notices/231/', '/notices/234/', `/events/${EV_OPEN}/`, `/events/${EV_BARE}/`]) {
    const { page, context } = await openEv(p);
    await page.locator('[data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
    const t = await page.evaluate(() => {
      const fcp = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime ?? null;
      const res = performance.getEntriesByType('resource');
      const first = (re) => Math.min(...res.filter((r) => re.test(r.name)).map((r) => r.startTime));
      return { fcp, events: first(/\/rest\/v1\/events\?/), supabase: first(/\/_astro\/.*supabase.*\.js/) };
    });
    assert.ok(t.fcp !== null, `${p}: 첫 그리기 기록 없음`);
    assert.ok(Number.isFinite(t.events), `${p}: 일정 다시 읽기를 하지 않음`);
    assert.ok(t.events >= t.fcp, `${p}: 일정 조회(${t.events}ms)가 첫 그리기(${t.fcp}ms) 전에 시작함`);
    if (Number.isFinite(t.supabase)) assert.ok(t.supabase >= t.fcp, `${p}: supabase 조각(${t.supabase}ms)이 첫 그리기(${t.fcp}ms) 전에 시작함`);
    await context.close();
  }
});

test('통합 안내 글(통합 설명회): 5개 센터 공지사항 목록에 함께 보이고 글은 통합 주소', async () => {
  for (const center of ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) {
    const { page, errors, context } = await open(`/${center}/notices/`);
    await idle(page, LIST_LOADED);
    const link = page.locator('[data-list] a', { hasText: '[가짜] 5개 센터 통합 설명회 안내' });
    assert.equal(await link.count(), 1, `${center}: 통합 안내 글이 목록에 없음`);
    assert.equal(await link.getAttribute('href'), '/notices/234/');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('설명회 상세(/events/{id}/): 어느 센터 일정인지 · 일정 상자 바로 아래 안내 글 본문 · "안내 글 보기" 없음 · 정원 없음 · 브라우저 다시 판정(원장님 지시 2026-12-24)', async () => {
  // 안내 글 화면(/songdo/notices/231/)과 같은 부품 — 본문 칸이 똑같다(둘 다 송도센터 화면)
  const n = await open('/songdo/notices/231/', 360);
  await evReady(n.page);
  const noticeBody = await n.page.locator('[data-f="body"]').innerHTML();
  await n.context.close();
  const a = await open(`/events/${EV_OPEN}/`, 360);
  assert.equal(await a.page.locator('main h1').textContent(), '[가짜] 중등 학부모 간담회 안내');
  await evReady(a.page);
  assert.equal((await a.page.locator('main .post__owner').textContent()).trim(), '송도센터', '제목 위에 센터 이름');
  assert.equal(await a.page.locator('[data-f="body"]').innerHTML(), noticeBody, '일정 화면의 본문(상자 + 안내 글)이 안내 글 화면과 다름');
  const m = await evMetrics(a.page);
  assert.equal(m.first, true, '일정 상자가 본문 맨 위');
  assert.deepEqual(m.h2, ['다루는 내용'], '상자 아래에 안내 글 본문이 이어짐');
  assert.equal(await a.page.getByText('안내 글 보기').count(), 0);
  assert.match(m.stateText, /^신청\s받는\s중\s·\s2099년\s5월\s13일\u2060\([월화수목금토일]\)\s마감$/);
  assert.equal(m.btnHref, `/reserve/?type=event&event=${EV_OPEN}&center=songdo`);
  assert.equal(m.endHref, null, '[참석 예약]은 일정 상자에만 한 번(2026-12-24)');
  assert.ok(!/정원|20명/.test(m.text));
  // 안내 글이 있는 설명회는 그 글 주소가 canonical(점검 M9). canonical 은 사이트 주소(PUBLIC_SITE_URL)가 있는 빌드에만 나온다
  const canonical = a.page.locator('link[rel="canonical"]');
  if (await canonical.count()) {
    assert.match((await canonical.getAttribute('href')) ?? '', /\/songdo\/notices\/231\/$/);
    assert.equal(await a.page.locator('meta[property="og:url"]').getAttribute('content'), await canonical.getAttribute('href'));
  }
  await axe(a.page, '설명회 상세 정적');
  await a.page.screenshot({ path: path.join(SHOTS, 'event-detail-open-360.png'), fullPage: true });
  await a.context.close();

  const data = { ...DATA, events: DATA.events.map((e) => (e.id === EV_OPEN ? { ...e, is_closed: true } : e)) };
  const b = await open(`/events/${EV_OPEN}/`, 360, { data });
  await evReady(b.page);
  const closed = await evMetrics(b.page);
  assert.equal(closed.stateText, '신청 마감');
  assert.equal(closed.btnHref, null, '빌드 뒤 마감 → 예약 버튼 없음');
  assert.equal(closed.endHref, '/events/', '통합 주소로 연 일정은 통합 일정');
  await b.context.close();

  const c = await open(`/events/${EV_PAST}/`, 360);
  await evReady(c.page);
  const past = await evMetrics(c.page);
  assert.equal(past.stateText, '끝난 행사입니다');
  assert.equal(past.btnHref, null);
  await c.context.close();
});

test('안내 글 없는 일정: 센터 안 주소(/{센터}/notices/event/{id}/) · 통합 주소(/events/{id}/) 모두 상자 + 일정에 적은 설명 · 센터 주소는 센터 머리, 통합 주소는 통합 머리 · 빌드 뒤 등록된 일정(?id=) · 안내 글이 있으면 그 글로 (360 · 1280)', async () => {
  for (const p of [`/songdo/notices/event/${EV_BARE}/`, '/songdo/notices/event/', `/events/${EV_BARE}/`]) assert.equal((await fetch(BASE + p)).status, 200, `${p}: 화면이 없음`);
  for (const width of [360, 1280]) {
    for (const [p, back, center] of [[`/songdo/notices/event/${EV_BARE}/`, '/songdo/notices/', true], [`/events/${EV_BARE}/`, '/events/', false], [`/songdo/notices/event/?id=${EV_BARE}`, '/songdo/notices/', true]]) {
      const { page, errors, context } = await open(p, width);
      const at = `${p} ${width}`;
      await page.locator('#event .post-ev__btn').waitFor({ timeout: STALL_WAIT_MS });
      assert.equal(await page.locator('#event-title').textContent(), '[가짜] 안내 글 없는 설명회', at);
      assert.equal(await page.locator('main h1').count(), 1, `${at}: 큰 제목 하나`);
      assert.equal(await page.locator('[data-f="owner"]').textContent(), '송도센터', at);
      assert.equal(await page.locator('[data-f="body"]').textContent(), '[가짜] 일정에 적어 둔 설명 문장입니다.', at);
      assert.equal(await page.locator('.detail__back a').getAttribute('href'), back, at);
      assert.equal(await page.locator('[data-center-header]').count(), center ? 1 : 0, `${at}: 센터 화면이면 센터 머리`);
      if (center) assert.equal(await page.locator('a[href^="/events/"]').count(), 0, `${at}: 통합 일정표 링크`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}: 가로 넘침`);
      await axe(page, at);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  // 조회 주소로 안내 글이 있는 일정을 열면 그 센터의 글 화면 하나로 모인다
  const { page, context } = await open(`/songdo/notices/event/?id=${EV_OPEN}`, 360);
  await page.waitForURL(`${BASE}/songdo/notices/231/`);
  await context.close();
  // 다른 센터 일정은 이 센터 화면에서 없는 일정
  const other = await open(`/cheongna/notices/event/?id=${EV_BARE}`, 360);
  await other.page.locator('[data-missing]:not([hidden])').waitFor({ timeout: STALL_WAIT_MS });
  await other.context.close();
});

test('일정 상자 다시 판정: 결과가 빌드 때 상자와 같으면 상자를 바꾸지 않는다(일정 상세 · 글 — 바꾸면 일시 줄이 조회 뒤 다시 그려져 LCP 가 늦어짐, PR #277 채점 권고 1) · 다르면 바꾼다', async () => {
  // 처음 그려진 상자를 잡아 두고(문서가 다 읽힌 때), 다시 판정이 끝난 뒤 같은 칸인지 본다
  const keep = () => document.addEventListener('DOMContentLoaded', () => { window.__firstBox = document.querySelector('[data-ev="box"]'); });
  const same = (page) => page.evaluate(() => { const now = document.querySelector('[data-ev="box"]'); return Boolean(window.__firstBox) && now === window.__firstBox && now.isConnected; });
  for (const [p, ready] of [[`/events/${EV_OPEN}/`, '[data-post-article][data-ev-ready="1"]'], [`/songdo/notices/event/${EV_BARE}/`, '[data-event-detail][data-ev-ready="1"]'], ['/songdo/notices/231/', '[data-post-article][data-ev-ready="1"]']]) {
    // 시계는 그대로(빌드 때와 같은 해 — 2099 로 돌리면 마감 줄 연도 표기가 달라져 새로 그리는 것이 맞다)
    const open = await openEv(p, { init: keep });
    await open.page.locator(ready).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await same(open.page), true, `${p}: 판정이 같은데 일정 상자를 새로 그림`);
    assert.deepEqual(open.errors, []);
    await open.context.close();
    // 마감 뒤 시각이면 상태가 달라 새로 그린다([참석 예약] 빠짐)
    const closed = await openEv(p, { time: p.includes(EV_BARE) ? BARE_CLOSED : AFTER_APPLY_END, init: keep });
    await closed.page.locator(ready).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await same(closed.page), false, `${p}: 판정이 달라졌는데 상자를 그대로 둠`);
    assert.equal(await closed.page.locator('[data-ev="box"] .post-ev__btn').count(), 0);
    await closed.context.close();
  }
});

test('안내 글 없는 일정 마감 · 끝남 · 공개 끝남 안내 아래 "다른 일정" 링크(PR #277 채점 권고 3): 통합 주소는 통합 일정, 센터 주소는 그 센터 공지사항 · 44px · 글 안 상자에는 없음(글 끝에 같은 링크) (360 · 1280)', async () => {
  const list = (page) =>
    page.locator('#event [data-ev="box"] .post-ev__list a').evaluateAll((els) =>
      els.map((a) => ({ text: a.textContent.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href'), h: Math.round(a.getBoundingClientRect().height) })),
    );
  const ready = (page) => page.locator('[data-event-detail][data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
  for (const width of [360, 1280]) {
    for (const [p, want] of [
      [`/events/${EV_BARE}/`, { text: '설명회·간담회·행사 일정 보기 →', href: '/events/', h: 44 }],
      [`/songdo/notices/event/${EV_BARE}/`, { text: '공지사항 전체 보기 →', href: '/songdo/notices/', h: 44 }],
    ]) {
      for (const time of [BARE_CLOSED, BARE_ENDED]) {
        const { page, errors, context } = await openEv(p, { width, time });
        await ready(page);
        const at = `${width} ${p} ${time}`;
        assert.deepEqual(await list(page), [want], at);
        // 안내는 한 번만 말한다: 바로 아래 링크가 목록으로 가므로 "일정 목록에서 확인해 주세요"를 붙이지 않는다(PR #279 채점 권고 3)
        assert.equal(await page.locator('#event [data-ev="box"] .post-ev__note').count(), 1, at);
        const note = (await page.locator('#event [data-ev="box"] .post-ev__note').textContent()).trim();
        assert.equal(note, time === BARE_CLOSED ? '신청이 마감되었습니다.' : '이 설명회는 끝났습니다.', at);
        if (width === 360) await page.locator('#event [data-ev="box"]').screenshot({ path: path.join(SHOTS, `event-detail-list-${p.startsWith('/events/') ? 'hub' : 'center'}-${time.slice(5, 10)}-360.png`) });
        assert.deepEqual(errors, []);
        await context.close();
      }
      // 신청 받는 중이면 링크 없음([참석 예약])
      const open_ = await openEv(p, { width });
      await ready(open_.page);
      assert.deepEqual(await list(open_.page), []);
      await open_.context.close();
      // 공개 끝남(빈 응답)
      const gone = await openEv(p, { width, events: 'empty' });
      await ready(gone.page);
      assert.deepEqual(await list(gone.page), [want]);
      assert.equal((await gone.page.locator('#event [data-ev="box"] .post-ev__note').textContent()).trim(), '공개가 끝난 일정입니다.');
      await gone.context.close();
    }
    // 글 안 상자는 그대로(링크는 글 맨 아래)
    const post = await openEv('/songdo/notices/232/', { width });
    await post.page.locator('[data-post-article][data-ev-ready="1"]').waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(await post.page.locator('.post-body [data-ev="box"] .post-ev__list').count(), 0);
    await post.context.close();
  }
});

test('설명회 상세(/events/{id}/) 다시 읽기: 빈 응답은 공개 끝남 · 실패는 빌드 때 일정으로 지금 시각에 다시 판정 · 시계 바꾸기 — 안내 글이 있는 일정 · 없는 일정', async () => {
  const detail = async (page) => {
    await page.locator('main article[data-ev-ready="1"]').waitFor({ timeout: 45_000 });
    const box = page.locator('main [data-ev="box"]');
    const note = box.locator('.post-ev__note');
    return {
      state: await box.locator('.post-ev__state').textContent(),
      reserveHidden: (await box.locator('.post-ev__btn').count()) === 0,
      gone: (await note.count()) ? await note.textContent() : null,
    };
  };
  for (const [id, goneNote, times] of [
    [EV_OPEN, '공개가 끝난 일정입니다. 다른 설명회·간담회·행사 일정은 일정 목록에서 보실 수 있습니다.', [BEFORE_APPLY_END, AFTER_APPLY_END, AFTER_EVENT_END]],
    [EV_BARE, '공개가 끝난 일정입니다.', [BARE_BEFORE, BARE_CLOSED, BARE_ENDED]],
  ]) {
    const gone = await openEv(`/events/${id}/`, { events: 'empty' });
    assert.deepEqual(await detail(gone.page), { state: '공개 끝남', reserveHidden: true, gone: goneNote });
    await gone.page.screenshot({ path: path.join(SHOTS, `event-detail-gone-${id.slice(-3)}-360.png`), fullPage: true });
    await gone.context.close();
    for (const events of ['abort', '500', 'ok']) {
      for (const [i, [state, hidden]] of [
        [/^신청\s받는\s중/, false],
        [/^신청 마감$/, true],
        [/^끝난 행사입니다$/, true],
      ].entries()) {
        const { page, errors, context } = await openEv(`/events/${id}/`, { time: times[i], events });
        const m = await detail(page);
        const at = `${id.slice(-3)} ${events} ${times[i]}`;
        assert.match(m.state, state, at);
        assert.equal(m.reserveHidden, hidden, `${at}: 참석 예약`);
        // 공개 끝남 안내는 없다(신청 마감이면 글 안 일정 상자와 같은 마감 안내 한 줄은 있다 — 같은 부품, 화면 통일 가2)
        assert.doesNotMatch(m.gone ?? '', /공개가 끝난/, at);
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  }
});

/**
 * 통합 입시정보 틀(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-D · 1-J W-B): 가짜 글 311~316(verify/fake-data.mjs ADMISSION_POSTS).
 * 경계 벌(최소 · 값 1개 · 최대 · 긴 낱말 · 틀린 자료 · 사진)마다 360 · 1280 에서 순서 · 빈 요소 0 · 가로 스크롤 0 · 넘침 0 ·
 * 블록 사이 간격 · 일정 카드 열 수(360 한 열 · 1280 두 열)를 재고, 세 그리기 길(정적 · 대체 주소 · 미리보기)과 바로 보기 창이 같은 모양인지 본다.
 * 입시정보 전용 CSS 는 HubPostPage.astro(센터 글 페이지 CSS 예산 0바이트). 캡처: reports/posts-fake/adm-{번호}-{폭}.png · adm-modal-{번호}-{폭}.png
 */
const ADM_NOS = [311, 312, 313, 314, 315, 316];
/** facts: 요점 상자 수 · dates: 일정 카드 수 · points: 전형 한눈에 소제목 수 · source: 출처 줄(none · text · link) · where: 틀 예약 상자 자리 */
const ADM_WANT = {
  311: { facts: 0, dates: 0, points: 0, source: 'none', where: 'body', category: '일반' },
  312: { facts: 1, dates: 1, points: 1, source: 'none', where: 'body', category: '과학고' },
  313: { facts: 1, dates: 10, points: 1, source: 'link', where: 'body', category: '과학고' },
  314: { facts: 1, dates: 2, points: 1, source: 'text', where: 'body', category: '영재교육원' },
  315: { facts: 0, dates: 0, points: 0, source: 'none', where: 'none', category: '영재학교' },
  316: { facts: 0, dates: 1, points: 0, source: 'none', where: 'tail', category: '일반' },
};

/** 본문 칸의 모양 재기: 빈 요소 · 넘침 · 블록 사이 간격 · 일정 카드 열 · 학교 칸 줄바꿈 규칙 */
async function admMeasure(root) {
  return root.locator('[data-post-article]').evaluate((article) => {
    const body = article.querySelector('[data-f="body"]');
    const empty = [...body.querySelectorAll('*')]
      .filter((el) => !['IMG', 'BR', 'PICTURE', 'SOURCE'].includes(el.tagName) && !el.querySelector('img') && el.textContent.trim() === '')
      .map((el) => el.outerHTML.slice(0, 80));
    const over = [...body.querySelectorAll('.post-adm-date, .post-adm-date p, .post-facts dd, .post-adm-note, .post-adm-source, li, h2, p')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.outerHTML.slice(0, 80));
    const kids = [...body.children];
    const gaps = kids.slice(1).map((el, i) => Math.round(el.getBoundingClientRect().top - kids[i].getBoundingClientRect().bottom));
    const cards = [...body.querySelectorAll('.post-adm-date')].map((el) => Math.round(el.getBoundingClientRect().left));
    const dd = body.querySelector('.post-adm-facts dd');
    return {
      empty,
      over,
      gaps,
      columns: new Set(cards).size,
      ordered: [...body.querySelectorAll('.post-adm-date__t')].map((el) => el.textContent),
      keepAll: dd ? getComputedStyle(dd).wordBreak : null,
      listStyle: body.querySelector('.post-adm-dates') ? getComputedStyle(body.querySelector('.post-adm-dates')).listStyleType : null,
    };
  });
}

test('입시정보 틀: 360 · 1280 화면 — 1-D 순서 · 빈 요소 0 · 가로 스크롤 0 · 넘침 0 · 블록 간격 · 일정 카드 열(한 열 → 두 열) · 출처 링크 · 캡처', async () => {
  for (const no of ADM_NOS) {
    const src = ADMISSION_POSTS.find((p) => p.id === no);
    const want = ADM_WANT[no];
    for (const width of [360, 1280]) {
      const at = `${no} ${width}`;
      const { page, errors, context } = await open(`/admission/${no}/`, width);
      await idle(page, '[data-f="body"]');
      const body = page.locator('[data-f="body"]');
      assert.equal(await body.locator('.post-adm-facts').count(), want.facts, `${at}: 요점 상자`);
      assert.equal(await body.locator('.post-adm-date').count(), want.dates, `${at}: 일정 카드`);
      assert.equal(await body.locator('.post-adm-note').count(), want.dates ? 1 : 0, `${at}: 바뀔 수 있음 줄`);
      assert.equal(await body.locator('h2', { hasText: '주요 일정' }).count(), want.dates ? 1 : 0, `${at}: 주요 일정 소제목`);
      assert.equal(await body.locator('h2', { hasText: '전형 한눈에' }).count(), want.points, `${at}: 전형 한눈에`);
      assert.equal(await body.locator('.post-adm-source').count(), want.source === 'none' ? 0 : 1, `${at}: 출처 줄`);
      assert.equal(await body.locator('.post-adm-source a').count(), want.source === 'link' ? 1 : 0, `${at}: 출처 링크`);
      if (want.source === 'link') {
        const a = body.locator('.post-adm-source a');
        assert.equal(await a.getAttribute('href'), src.template_data.source_url);
        assert.equal(await a.getAttribute('rel'), 'noopener noreferrer nofollow');
        assert.equal(await a.getAttribute('target'), '_blank');
      }
      assert.equal(await page.locator('[data-post-article] a[href^="javascript:"]').count(), 0, `${at}: javascript 주소 없음`);
      assert.equal(await page.locator('[data-f="tail"] .post-cta-box').count(), want.where === 'tail' ? 1 : 0, `${at}: 글 끝 예약 상자`);
      assert.equal(await body.locator('.post-cta-box').count(), want.where === 'body' ? 1 : 0, `${at}: 본문 예약 상자`);
      assert.equal(await page.locator('[data-f="cta"]').isHidden(), want.where !== 'none', `${at}: 기본 예약 한 줄`);
      assert.equal(await page.locator('[data-f="category"]').textContent(), want.category);
      const m = await admMeasure(page);
      assert.deepEqual(m.empty, [], `${at}: 빈 요소`);
      assert.deepEqual(m.over, [], `${at}: 넘침`);
      assert.ok(m.gaps.every((g) => g >= 12), `${at}: 블록 사이 간격 ${JSON.stringify(m.gaps)}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${at}: 가로 스크롤`);
      if (want.dates) {
        assert.deepEqual(m.ordered, src.template_data.schedules.map((s) => s.label), `${at}: 넣은 순서`);
        assert.equal(m.columns, width >= 1024 && want.dates > 1 ? 2 : 1, `${at}: 일정 카드 열 수`);
        assert.equal(m.listStyle, 'none', `${at}: 카드 목록 점 없음`);
      }
      if (want.facts) assert.equal(m.keepAll, 'keep-all', `${at}: 학교 이름 낱말 중간 줄바꿈 없음`);
      await axe(page, `입시정보 ${at}`);
      await page.addStyleTag({ content: '[data-bottom-bar]{display:none !important}' });
      await page.screenshot({ path: path.join(SHOTS, `adm-${no}-${width}.png`), fullPage: true });
      assert.deepEqual(errors, [], at);
      await context.close();
    }
  }
});

test('입시정보 틀: 세 그리기 길이 같은 마크업 — 정적 글(빌드) = 대체 주소(브라우저) = 관리자 미리보기(iframe) · 모양도 같다', async () => {
  for (const no of ADM_NOS) {
    const src = ADMISSION_POSTS.find((p) => p.id === no);
    const late = { ...src, id: no + 100, title: `[가짜] 빌드 뒤 ${no}`, published_at: '2026-11-29T02:00:00.000Z' };
    const data = { ...DATA, posts: [...DATA.posts, late] };
    for (const width of [360, 1280]) {
      const s = await open(`/admission/${no}/`, width);
      const want = await factsSlots(s.page);
      const shape = await admMeasure(s.page);
      await s.context.close();

      const q = await open(`/admission/view/?no=${late.id}`, width, { data });
      await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(q.page), want, `${no} ${width}: 대체 주소가 정적 글과 다름`);
      const qShape = await admMeasure(q.page);
      assert.deepEqual([qShape.columns, qShape.keepAll, qShape.listStyle, qShape.empty, qShape.over], [shape.columns, shape.keepAll, shape.listStyle, [], []], `${no} ${width}: 대체 주소 모양`);
      assert.deepEqual(q.errors, []);
      await q.context.close();

      const p = await open('/admission/', width);
      await p.page.evaluate(
        ([post, url]) => {
          window.__weizPostPreview = post;
          const frame = document.createElement('iframe');
          frame.src = url;
          frame.id = 'pv';
          frame.style.cssText = 'width:100%;height:600px';
          document.body.append(frame);
        },
        [{ ...src, id: 0, status: 'draft' }, '/admission/view/?preview=1'],
      );
      const frame = p.page.frameLocator('#pv');
      await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
      const pv = await factsSlots(frame);
      // 미리보기는 공개 전이라(published_at 없음) 일정 날짜에 연도를 붙인다(classDate 규칙) — 연도만 빼고 같은지 본다
      const noYear = (x) => ({ ...x, body: x.body.replace(/\d{4}년 /g, '') });
      assert.deepEqual(noYear(pv), noYear(want), `${no} ${width}: 미리보기가 정적 글과 다름`);
      assert.deepEqual(p.errors, []);
      await p.context.close();
    }
  }
});

test('입시정보 틀: 바로 보기 창(PostModal)도 글 화면 스타일 그대로 — 카드 열 · 가로 스크롤 0 · 캡처', async () => {
  for (const no of [311, 313]) {
    for (const width of [360, 1280]) {
      const { page, errors, context } = await open('/admission/', width);
      await page.waitForFunction(() => !document.querySelector('[data-list][aria-busy]'));
      await idle(page, LIST_LOADED);
      await page.locator(`[data-list] a[href="/admission/${no}/"]`).first().click();
      await page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
      await settleMotion(page);
      const dialog = page.locator('dialog.pmodal');
      assert.equal(await dialog.locator('h1').textContent(), ADMISSION_POSTS.find((p) => p.id === no).title);
      const m = await admMeasure(dialog);
      assert.deepEqual(m.empty, [], `${no} ${width}: 창 빈 요소`);
      assert.deepEqual(m.over, [], `${no} ${width}: 창 넘침`);
      if (no === 313) {
        assert.equal(m.columns, width >= 1024 ? 2 : 1, `${no} ${width}: 창 안 일정 카드 열`);
        assert.equal(m.listStyle, 'none');
        assert.equal(m.keepAll, 'keep-all');
      }
      assert.equal(await dialog.locator('.pmodal__body').evaluate((b) => b.scrollWidth <= b.clientWidth + 1), true, `${no} ${width}: 창 가로 넘침`);
      await page.screenshot({ path: path.join(SHOTS, `adm-modal-${no}-${width}.png`) });
      if (no === 313) {
        // 창 안 일정 카드 칸까지 내려 한 장 더(창 안에서도 카드 열 · 안내 줄이 글 화면과 같은지 눈으로 본다)
        await dialog.locator('.post-adm-dates').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(SHOTS, `adm-modal-${no}-${width}-dates.png`) });
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

/**
 * 본문 사진 묶음 · 크게 보기(수업 살펴보기 P1, 계획서 Kc7Lq2Wx9Tn4Rb8 8절 — src/lib/post-body.ts bundleHtml · components/posts/lightbox.ts).
 * 가짜 글 251(6장: 2 · 4장 묶음) · 252(12장: 3 · 6장 묶음 + 본문 아래 3장 묶음, 5번은 세로 그림). 사진은 꾸밈 정물 그림(verify/fake-data.mjs).
 * 캡처: reports/posts-fake/bundle-{장수}-{폭}.png · lightbox-{폭}.png
 */
const BUNDLE_PATH = { 251: '/songdo/stories/251/', 252: '/songdo/stories/252/' };
/** 폭별 줄마다 장수(6칸 격자 — post-body.ts bundleCells). 3장은 360 위 1 + 아래 2, 768 이상 한 줄. 5장 이상은 큰 칸(2장) 줄이 위 */
const bundleRows = (n, width) => {
  if (n === 3) return width < 768 ? [1, 2] : [3];
  if (n <= 4) return n === 2 ? [2] : [2, 2];
  const halves = n % 3 === 2 ? 2 : n % 3 === 1 ? 4 : 0;
  const thirds = n - halves;
  return [...Array(halves / 2).fill(2), ...Array(thirds / 3).fill(3)];
};

/** 캡처용: 위 · 아래 고정 줄(머리 · 하단 바)이 묶음을 가리지 않게 글 흐름에 둔다(잰 뒤에만 부른다) */
const unstick = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) if (/^(fixed|sticky)$/.test(getComputedStyle(el).position)) el.style.setProperty('position', 'static', 'important');
  });

/** 묶음마다 장수 · 줄 배치 · 칸 비율 · 넘침 · 받은 그림 주소 */
async function bundleMetrics(page) {
  // 늦게 받는 그림까지 받은 뒤 잰다(자리는 받기 전과 같아야 한다 — 아래 CLS 시험)
  await page.evaluate(async () => {
    for (const img of document.querySelectorAll('.post-bundle img')) img.loading = 'eager';
    await Promise.all([...document.querySelectorAll('.post-bundle img')].map((i) => (i.complete ? null : new Promise((r) => {
      i.addEventListener('load', r, { once: true });
      i.addEventListener('error', r, { once: true });
    }))));
  });
  return page.evaluate(() => {
    const bodyBox = document.querySelector('[data-f="body"]').getBoundingClientRect();
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      bundles: [...document.querySelectorAll('.post-bundle')].map((b) => {
        const box = b.getBoundingClientRect();
        const items = [...b.querySelectorAll('.post-bundle__item')];
        const tops = [...new Set(items.map((a) => Math.round(a.getBoundingClientRect().top)))].sort((x, y) => x - y);
        return {
          slot: b.parentElement.dataset.f,
          n: items.length,
          width: Math.round(box.width),
          bodyWidth: Math.round(bodyBox.width),
          rows: tops.map((t) => items.filter((a) => Math.round(a.getBoundingClientRect().top) === t).length),
          // 줄마다 왼쪽 끝 · 오른쪽 끝이 묶음 끝에 닿는다(끝 줄이 비지 않음)
          rowEdges: tops.map((t) => {
            const row = items.filter((a) => Math.round(a.getBoundingClientRect().top) === t).map((a) => a.getBoundingClientRect());
            return Math.round(Math.max(...row.map((r) => r.right)) - Math.min(...row.map((r) => r.left)));
          }),
          ratios: items.map((a) => Math.round((a.getBoundingClientRect().width / a.getBoundingClientRect().height) * 100) / 100),
          out: items.filter((a) => {
            const r = a.getBoundingClientRect();
            return r.left < box.left - 0.5 || r.right > box.right + 0.5 || a.scrollWidth > a.clientWidth + 1;
          }).length,
          gaps: items.slice(1).map((a, i) => {
            const r = a.getBoundingClientRect();
            const p = items[i].getBoundingClientRect();
            return Math.round(r.top) === Math.round(p.top) ? Math.round(r.left - p.right) : null;
          }).filter((g) => g !== null),
          small: items.map((a) => /\/_covers\/[0-9a-f]{16}-(320|400|480)\.webp$/.test(a.querySelector('img').currentSrc)),
          fit: items.map((a) => getComputedStyle(a.querySelector('img')).objectFit),
          tall: items.map((a) => a.classList.contains('is-tall')),
          third: items.map((a) => a.classList.contains('post-bundle__item--third')),
          pos: items.map((a) => getComputedStyle(a.querySelector('img')).objectPosition),
          loaded: items.every((a) => a.querySelector('img').naturalWidth > 0),
          tap: Math.min(...items.map((a) => Math.min(a.getBoundingClientRect().width, a.getBoundingClientRect().height))),
        };
      }),
    };
  });
}

test('사진 많은 글(252)의 첫 사진 먼저: 휴대폰은 첫 사진이 온 뒤에 나머지를 받는다 · 자리와 크기는 그대로 · 굴리면 바로 · 넓은 화면은 미루지 않음(PR 392 채점)', async () => {
  const seen = () => {
    window.__cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (window.__cls += e.value))).observe({ type: 'layout-shift', buffered: true });
  };
  const photos = (page) => page.evaluate(() => [...document.querySelectorAll('.post-body img')].map((i) => ({ high: i.getAttribute('fetchpriority') === 'high', lazy: i.loading === 'lazy', w: i.offsetWidth, h: i.offsetHeight, y: i.offsetTop })));
  for (const [width, act] of [[360, 'wait'], [360, 'roll'], [1280, 'wide']]) {
    const context = await browser.newContext({ viewport: { width, height: 740 }, isMobile: width < 768, hasTouch: width < 768, deviceScaleFactor: 2, locale: 'ko-KR' });
    // 첫 사진을 붙들어 둔다. 나머지 사진은 곧바로 준다
    let release;
    const gate = new Promise((r) => (release = r));
    let first = null;
    const asked = new Set(); // 받기 시작한 사진(파일마다)
    const pic = path.join(ROOT, 'public', 'og', 'default.jpg');
    await context.route(/\/_covers\/|\/fake\//, async (route) => {
      first ??= new URL(route.request().url()).pathname;
      asked.add(new URL(route.request().url()).pathname);
      if (new URL(route.request().url()).pathname === first) await gate;
      await route.fulfill({ path: pic, contentType: 'image/jpeg' }).catch(() => {});
    });
    await context.route('**/rest/v1/**', (route) => route.abort());
    await context.addInitScript(seen);
    const page = await context.newPage();
    await page.goto(BASE + BUNDLE_PATH[252], { waitUntil: 'commit' });
    await page.waitForFunction(() => document.querySelector('.site-footer, .center-footer, footer') && performance.getEntriesByName('first-contentful-paint').length);
    await page.waitForTimeout(700);
    const before = await photos(page);
    assert.deepEqual([before[0].high, before[0].lazy, before.filter((p) => p.high).length], [true, false, 1], `${width}: 첫 사진만 바로 · 먼저`);
    if (act === 'wide') assert.ok(asked.size > 1, '넓은 화면은 미루지 않음');
    else {
      assert.equal(asked.size, 1, `첫 사진이 오기 전에 다른 사진을 받음: ${[...asked]}`);
      if (act === 'roll') await page.mouse.wheel(0, 300);
      else release();
      for (let i = 0; i < 40 && asked.size < 4; i += 1) await page.waitForTimeout(50);
      assert.ok(asked.size >= 4, `나머지를 받기 시작하지 않음: ${asked.size}`);
      const after = await photos(page);
      assert.deepEqual(after.map((p) => [p.w, p.h, p.y]), before.map((p) => [p.w, p.h, p.y]), '사진 자리 · 크기가 바뀜');
      assert.ok((await page.evaluate(() => window.__cls)) < 0.001, '밀림');
    }
    release();
    await context.close();
  }
});

test('대표 사진이 있는 사진 많은 글: 대표 사진이 스크립트보다 먼저 와 있어도 본문 사진은 첫 장만 함께 받고 나머지는 그것이 그려진 뒤에 받는다(PR 413 채점 — 끼어들어 Lighthouse 2.70초 · PR 427 채점 — 뜨자마자 내리면 빈 칸)', async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ko-KR' });
  let release;
  const gate = new Promise((r) => (release = r));
  const asked = new Set();
  const pic = path.join(ROOT, 'public', 'og', 'default.jpg');
  await context.route(/\/_covers\/|\/fake\//, async (route) => {
    const at = new URL(route.request().url()).pathname;
    if (at.endsWith('/cover-test.jpg')) await gate;
    else asked.add(at);
    await route.fulfill({ path: pic, contentType: 'image/jpeg' }).catch(() => {});
  });
  await context.route('**/rest/v1/**', (route) => route.abort());
  // 252 를 대표 사진이 있는 글 모양으로(대표 사진을 보이고, 본문 첫 사진은 firstPhotoSoon 처럼 lazy + data-soon)
  await context.route(BASE + BUNDLE_PATH[252], async (route) => {
    const res = await route.fetch();
    const html = await res.text();
    const next = html
      .replace(/(<figure class="post__cover" data-f="cover")[^>]*><img[^>]*>/, '$1><img src="/_covers/cover-test.jpg" alt="" width="1200" height="800" fetchpriority="high">')
      .replace(/(<div class="post-body[^]*?<img\b[^>]*) fetchpriority="high"/, '$1 loading="lazy" data-soon');
    assert.ok(next.includes('cover-test.jpg') && next.split('fetchpriority="high"').length === 2, '시험 전제: 대표 사진 하나만 먼저');
    await route.fulfill({ response: res, body: next });
  });
  // "이미 와 있음"을 만든다: 그리기(decode)는 진짜로 기다린다
  await context.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete').get;
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { get() { return this.src.endsWith('/cover-test.jpg') || real.call(this); } });
  });
  const page = await context.newPage();
  await page.goto(BASE + BUNDLE_PATH[252], { waitUntil: 'commit' });
  await page.waitForFunction(() => document.querySelector('.post__gallery img') && performance.getEntriesByName('first-contentful-paint').length);
  await page.waitForTimeout(700);
  assert.equal(asked.size, 1, `대표 사진이 그려지기 전에는 본문 첫 사진 한 장만 받아야 함: ${[...asked]}`);
  release();
  for (let i = 0; i < 40 && asked.size < 4; i += 1) await page.waitForTimeout(50);
  assert.ok(asked.size >= 4, `본문 사진을 받기 시작하지 않음: ${asked.size}`);
  await context.close();
});

test('사진 묶음: 가짜 글 251 · 252 — 360 · 1280 줄 배치 · 칸 비율 · 간격 4px · 넘침 0 · 가로 스크롤 0 · 격자는 작은 판 · 세로 그림은 다 보이게 · 캡처', async () => {
  const WANT = { 251: [['body', 2], ['body', 4]], 252: [['body', 3], ['body', 6], ['gallery', 3]] };
  for (const width of [360, 1280]) {
    for (const no of [251, 252]) {
      const { page, errors, context } = await open(BUNDLE_PATH[no], width);
      const m = await bundleMetrics(page);
      const at = `${no} ${width}`;
      assert.ok(m.scroll <= 0, `${at}: 가로 스크롤 ${m.scroll}px`);
      assert.deepEqual(m.bundles.map((b) => [b.slot, b.n]), WANT[no], `${at}: 묶음 자리 · 장수`);
      for (const [i, b] of m.bundles.entries()) {
        const bt = `${at} 묶음 ${i + 1}(${b.n}장)`;
        assert.ok(Math.abs(b.width - b.bodyWidth) <= 1, `${bt}: 묶음은 본문 폭(${b.width} / ${b.bodyWidth})`);
        assert.ok(b.width <= 720, `${bt}: 1280 에서도 본문 폭 안(${b.width})`);
        assert.deepEqual(b.rows, bundleRows(b.n, width), `${bt}: 줄 배치`);
        assert.ok(b.rowEdges.every((w) => Math.abs(w - b.width) <= 1), `${bt}: 줄마다 끝까지 찬다(${b.rowEdges})`);
        assert.ok(b.gaps.every((g) => g === 4), `${bt}: 사진 사이 4px (${b.gaps})`);
        // 칸은 모두 4:3(3장 첫 칸도 — 학습지 머리가 잘리지 않게, 채점 #163 권고 3)
        assert.deepEqual(b.ratios.map((r) => Math.abs(r - 4 / 3) < 0.03), b.ratios.map(() => true), `${bt}: 칸 비율 ${b.ratios}`);
        assert.equal(b.out, 0, `${bt}: 묶음 밖으로 넘친 사진`);
        assert.ok(b.loaded, `${bt}: 그림을 받았다`);
        assert.ok(b.small.every(Boolean), `${bt}: 격자는 빌드 때 만든 작은 판(/_covers/)을 받는다 ${b.small}`);
        assert.ok(b.tap >= 44, `${bt}: 누르는 칸 44px 이상(${b.tap})`);
        // 세로 그림: 큰 칸은 다 보이게(contain), 3분의 1 칸은 채우고 위쪽 기준(cover 50% 20%)
        assert.deepEqual(b.fit, b.tall.map((t, k) => (t && !b.third[k] ? 'contain' : 'cover')), `${bt}: 세로 그림 맞춤`);
        assert.deepEqual(b.pos.filter((_, k) => b.tall[k] && b.third[k]), b.tall.filter((t, k) => t && b.third[k]).map(() => '50% 20%'), `${bt}: 작은 칸 세로 그림은 위쪽 기준`);
      }
      if (no === 252) assert.deepEqual(m.bundles[1].tall, [4, 5, 6, 7, 8, 9].map((k) => k === BUNDLE_TALL), `${BUNDLE_TALL}번(세로)만 is-tall`);
      if (width === 360 || width === 1280) await axe(page, `사진 묶음 ${at}`);
      await unstick(page);
      const shots = page.locator('.post-bundle');
      for (let i = 0; i < (await shots.count()); i += 1) {
        const n = m.bundles[i].n;
        if (no === 252 && m.bundles[i].slot === 'gallery') continue; // 3장은 본문 묶음 캡처로 충분
        await shots.nth(i).screenshot({ path: path.join(SHOTS, `bundle-${n}-${width}.png`) });
      }
      await page.screenshot({ path: path.join(SHOTS, `bundle-post-${no}-${width}.png`), fullPage: true });
      assert.deepEqual(errors, [], at);
      await context.close();
    }
  }
});

test('사진 묶음 1~12장: 대체 주소(브라우저 그리기)에서도 장수별 줄 배치 · 1장은 지금처럼 한 장 · 넘침 0 · 정적 글과 같은 마크업', async () => {
  const src = BUNDLE_POSTS.find((p) => p.id === 252);
  const body = Array.from({ length: 12 }, (_, i) => `[이미지 ${Array.from({ length: i + 1 }, (__, k) => k + 1).join(' ')}]`).join('\n\n');
  const late = { ...src, id: 1252, title: '[가짜] 사진 묶음 1~12장 대체 주소', body, published_at: '2026-11-29T04:00:00.000Z' };
  const data = { ...DATA, posts: [...DATA.posts, late] };
  for (const width of [360, 1280]) {
    const q = await open(`/songdo/stories/view/?no=${late.id}`, width, { data });
    await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
    const m = await bundleMetrics(q.page);
    assert.ok(m.scroll <= 0, `${width}: 가로 스크롤 ${m.scroll}px`);
    assert.deepEqual(m.bundles.map((b) => b.n), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], `${width}: 2~12장 묶음`);
    assert.equal(await q.page.locator('[data-f="body"] > figure.post-figure').count(), 1, `${width}: 1장은 한 장(figure)`);
    for (const b of m.bundles) {
      assert.deepEqual(b.rows, bundleRows(b.n, width), `${width} ${b.n}장: 줄 배치`);
      assert.ok(b.rowEdges.every((w) => Math.abs(w - b.width) <= 1), `${width} ${b.n}장: 줄마다 끝까지(${b.rowEdges})`);
      assert.equal(b.out, 0, `${width} ${b.n}장: 넘침`);
      assert.ok(b.tap >= 44, `${width} ${b.n}장: 누르는 칸 ${b.tap}px`);
    }
    // 본문 아래 칸: 본문에 모두 넣었으므로 없음
    assert.equal(await q.page.locator('[data-f="gallery"] > *').count(), 0);
    await unstick(q.page);
    const twelve = q.page.locator('.post-bundle').last();
    await twelve.screenshot({ path: path.join(SHOTS, `bundle-12-${width}.png`) });
    await q.page.locator('.post-bundle').nth(4).screenshot({ path: path.join(SHOTS, `bundle-6-view-${width}.png`) });
    // 3 · 5 · 7장(채점 #163 권고 3 · 5): 첫 칸 4:3 · 큰 칸 줄이 위
    for (const [n, i] of [[3, 1], [5, 3], [7, 5]]) {
      const b = q.page.locator('.post-bundle').nth(i);
      console.log(`# ${width}px ${n}장 묶음 높이 ${Math.round((await b.boundingBox()).height)}px`);
      await b.screenshot({ path: path.join(SHOTS, `bundle-${n}-view-${width}.png`) });
    }
    assert.deepEqual(q.errors, []);
    await q.context.close();
  }
  // 대체 주소(브라우저 그리기) = 정적 글(빌드 그리기): 같은 자료의 252
  const late252 = { ...src, id: 1253, title: '[가짜] 빌드 뒤 252', published_at: '2026-11-29T04:00:00.000Z' };
  const s = await open(BUNDLE_PATH[252], 360);
  // 그림의 작은 판(srcset · sizes)과 첫 사진 먼저 받기(firstPhotoFirst)는 빌드만 하므로 견주지 않는다
  const part = async (root, f) => (await root.locator(`[data-f="${f}"]`).innerHTML()).replace(BETWEEN_BLOCKS, '><').replace(/ (?:srcset|sizes)="[^"]*"/g, '').replace(' fetchpriority="high"', ' loading="lazy"');
  const html = async (root) => ({ body: await part(root, 'body'), gallery: await part(root, 'gallery') });
  const want = await html(s.page);
  assert.match(want.body, /<div class="post-bundle" role="group" aria-label="사진 6장 묶음">/);
  await s.context.close();
  const q = await open(`/songdo/stories/view/?no=${late252.id}`, 360, { data: { ...DATA, posts: [...DATA.posts, late252] } });
  await q.page.locator('h1', { hasText: late252.title }).waitFor({ timeout: STALL_WAIT_MS });
  assert.deepEqual(await html(q.page), want, '대체 주소가 정적 글과 다름');
  await q.context.close();
});

/** 크게 보기가 닫혔나(3초 안) — 시간 초과 대신 단언으로 실패하게 */
const lbClosed = (page) =>
  page.waitForFunction(() => !document.querySelector('dialog.plb')?.open, null, { timeout: 3000 }).then(
    () => true,
    () => false,
  );

/** 크게 보기 원본을 받았나(10초 안 — 넘기기를 빨리 이어 누른 뒤 마지막 그림이 이 PC 부하에서 5초를 넘긴 일이 있음, 6회 중 2회) */
const lbLoaded = (page) =>
  page.waitForFunction(() => { const i = document.querySelector('dialog.plb[open] .plb__img'); return Boolean(i && i.complete && i.naturalWidth > 0); }, null, { timeout: 10000 }).then(
    () => true,
    () => false,
  );

/** 크게 보기가 열렸나(5초 안) — 시간 초과 대신 단언으로 실패하게(채점 #163 X3) */
const lbOpened = (page) =>
  page.locator('dialog.plb[open]').waitFor({ timeout: 5000 }).then(
    () => true,
    () => false,
  );

/** 크게 보기 창 상태 */
const lb = (page) =>
  page.evaluate(() => {
    const d = document.querySelector('dialog.plb');
    const img = d?.querySelector('.plb__img');
    return {
      open: Boolean(d?.open),
      count: d?.querySelector('.plb__count')?.textContent ?? null,
      src: img?.getAttribute('src') ?? null,
      alt: img?.getAttribute('alt') ?? null,
      cap: d?.querySelector('.plb__cap')?.textContent ?? null,
      prevDisabled: d?.querySelector('[data-plb="prev"]')?.disabled ?? null,
      nextDisabled: d?.querySelector('[data-plb="next"]')?.disabled ?? null,
      focusIn: Boolean(d && d.contains(document.activeElement)),
      focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? null,
      locked: document.documentElement.classList.contains('scroll-lock'),
      plb: Boolean(history.state?.plb),
      imgBox: img && d?.open ? (({ width, height, left, right }) => ({ width, height, left, right }))(img.getBoundingClientRect()) : null,
      scroll: document.documentElement.scrollWidth - innerWidth,
    };
  });

test('크게 보기: 사진을 받기 전에도 원래 비율의 자리를 잡는다(0×0 빈 창 없음) · 받는 동안 화면에 있던 작은 판을 같은 자리에 깔고 받는 중 표시(빈 남색 창 없음, 마지막 점검 1223b N2) · 움직임 없음 · 받은 뒤 크기가 같다 · 캡처', async () => {
  const src = BUNDLE_POSTS.find((p) => p.id === 252);
  const slowPath = new URL(src.images[4].url).pathname;
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open(BUNDLE_PATH[252], width, { slow: [slowPath] });
    await page.waitForLoadState('load');
    const item = page.locator('.post-bundle').nth(1).locator('.post-bundle__item').nth(1);
    await item.scrollIntoViewIfNeeded();
    // 격자 그림(작은 판)은 이미 받아 둔 상태 — 그것을 크게 보기 받는 동안 깐다
    await item.locator('img').evaluate((i) => (i.complete && i.naturalWidth > 0) || new Promise((r) => i.addEventListener('load', r, { once: true })));
    const thumb = await item.locator('img').evaluate((i) => i.currentSrc);
    await item.focus();
    await page.keyboard.press('Enter');
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    const before = await lb(page);
    const wait = await page.evaluate(() => {
      const img = document.querySelector('.plb__img');
      const stage = img.parentElement;
      const after = getComputedStyle(stage, '::after');
      return { bg: getComputedStyle(img).backgroundImage, loading: stage.hasAttribute('data-loading'), busy: stage.getAttribute('aria-busy'), label: after.content, labelPos: after.position, anims: document.getAnimations().length };
    });
    assert.ok(wait.bg.includes(thumb), `${width}: 받는 동안 작은 판을 깔지 않았다(빈 남색 창) ${JSON.stringify(wait)} ${thumb}`);
    assert.equal(wait.loading, true, `${width}: 받는 중 표시가 없다`);
    assert.equal(wait.busy, 'true');
    assert.equal(wait.label, '"사진을 불러오는 중"');
    assert.equal(wait.labelPos, 'absolute', '받는 중 표시가 자리를 밀지 않게 겹쳐 둔다');
    assert.equal(wait.anims, 0, '움직임 없음');
    await page.screenshot({ path: path.join(SHOTS, `lightbox-loading-${width}.png`) });
    assert.equal(before.src, src.images[4].url);
    assert.equal(await page.evaluate(() => document.querySelector('.plb__img').naturalWidth), 0, '시험 전제: 아직 받지 않음');
    assert.ok(before.imgBox.width > 0 && before.imgBox.height > before.imgBox.width, `${width}: 받기 전 자리가 없다(빈 창) ${JSON.stringify(before.imgBox)}`);
    assert.ok(before.imgBox.right <= width && before.imgBox.left >= 0, `${width}: 자리가 화면 안`);
    await page.waitForFunction(() => document.querySelector('.plb__img')?.naturalWidth > 0, null, { timeout: 6000 });
    await page.waitForFunction(() => !document.querySelector('.plb__stage').hasAttribute('data-loading'), null, { timeout: 2000 }).catch(() => {});
    const done = await page.evaluate(() => ({ bg: document.querySelector('.plb__img').style.backgroundImage, loading: document.querySelector('.plb__stage').hasAttribute('data-loading') }));
    assert.deepEqual(done, { bg: '', loading: false }, `${width}: 원본이 온 뒤 작은 판 · 받는 중 표시를 떼지 않았다`);
    await page.screenshot({ path: path.join(SHOTS, `lightbox-loaded-${width}.png`) });
    const after = await lb(page);
    assert.deepEqual(
      [Math.round(after.imgBox.width), Math.round(after.imgBox.height)],
      [Math.round(before.imgBox.width), Math.round(before.imgBox.height)],
      `${width}: 받은 뒤 크기가 바뀌었다`,
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('크게 보기: 원본을 받지 못하면 깔아 둔 작은 판을 그림으로 그대로 두고 알린다(깨진 그림 없음 — PR 332 채점 D2) · 자리 그대로 · 다음 사진에서는 알림을 뗀다 · 캡처', async () => {
  const src = BUNDLE_POSTS.find((p) => p.id === 252);
  const lost = new URL(src.images[4].url).pathname;
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open(BUNDLE_PATH[252], width, { cut: [lost] });
    await page.waitForLoadState('load');
    const item = page.locator('.post-bundle').nth(1).locator('.post-bundle__item').nth(1);
    await item.scrollIntoViewIfNeeded();
    await item.locator('img').evaluate((i) => (i.complete && i.naturalWidth > 0) || new Promise((r) => i.addEventListener('load', r, { once: true })));
    const thumb = await item.locator('img').evaluate((i) => i.currentSrc);
    await item.focus();
    await page.keyboard.press('Enter');
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    const box0 = (await lb(page)).imgBox;
    await page.waitForFunction(() => document.querySelector('.plb__note')?.textContent, null, { timeout: 6000 }).catch(() => {});
    const st = await page.evaluate(() => {
      const img = document.querySelector('.plb__img');
      const note = document.querySelector('.plb__note');
      const r = note?.getBoundingClientRect() ?? { width: 0, height: 0 };
      return {
        src: img.currentSrc,
        ok: img.complete && img.naturalWidth > 0,
        note: note?.textContent ?? null,
        live: note?.getAttribute('aria-live') ?? null,
        noteShown: !!note && r.width > 0 && r.height > 0 && getComputedStyle(note).position === 'absolute',
        noteLines: note ? Math.round(r.height / parseFloat(getComputedStyle(note).lineHeight)) : 0,
        loading: img.parentElement.hasAttribute('data-loading'),
        anims: document.getAnimations().length,
      };
    });
    assert.equal(st.src, thumb, `${width}: 원본을 받지 못했는데 작은 판을 그림으로 두지 않았다(깨진 그림) ${JSON.stringify(st)}`);
    assert.equal(st.ok, true, `${width}: 그림이 깨졌다`);
    assert.equal(st.note, '원본을 불러오지 못해 작은 사진으로 보여 줍니다', `${width}: 받지 못함 알림이 없다`);
    assert.equal(st.live, 'polite');
    assert.equal(st.noteShown, true);
    assert.ok(st.noteLines <= 1 || width < 400, `${width}: 알림이 여러 줄`);
    assert.equal(st.loading, false);
    assert.equal(st.anims, 0);
    const box1 = (await lb(page)).imgBox;
    assert.deepEqual([Math.round(box1.width), Math.round(box1.height)], [Math.round(box0.width), Math.round(box0.height)], `${width}: 자리가 바뀌었다`);
    await page.screenshot({ path: path.join(SHOTS, `lightbox-failed-${width}.png`) });
    // 다음 사진(받을 수 있음)에서는 알림을 뗀다
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.plb__img')?.naturalWidth > 0, null, { timeout: 6000 });
    assert.equal(await page.locator('.plb__note').textContent(), '', `${width}: 다음 사진에도 받지 못함 알림이 남았다`);
    assert.equal(await page.locator('.plb__note').isVisible(), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('크게 보기: 누를 때 조각을 받는다 · 원본 · 키보드(Enter · ← → · Esc · Tab 가둠) · 초점 되돌리기 · 뒤로 가기 = 닫힘 · 바깥 누르기 · 밀어 넘기기 · 캡처', async () => {
  const src = BUNDLE_POSTS.find((p) => p.id === 252);
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open(BUNDLE_PATH[252], width);
    const chunks = [];
    page.on('request', (r) => {
      if (/lightbox/i.test(r.url())) chunks.push(r.url());
    });
    await page.waitForLoadState('load');
    assert.deepEqual(chunks, [], `${width}: 누르기 전에는 크게 보기 조각을 받지 않는다`);
    const url = page.url();
    const histLen = await page.evaluate(() => history.length);
    // 6장 묶음의 2번째(전체 5번 — 세로 그림)를 자판으로 연다
    const item = page.locator('.post-bundle').nth(1).locator('.post-bundle__item').nth(1);
    await item.focus();
    await page.keyboard.press('Enter');
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    assert.ok(chunks.length >= 1, `${width}: 누르면 조각을 받는다`);
    let s = await lb(page);
    assert.equal(s.count, '2 / 6');
    assert.equal(s.src, src.images[4].url, '크게 보기는 원본(작은 판 아님)');
    assert.equal(s.alt, src.images[4].alt);
    assert.equal(s.cap, src.images[4].alt, '설명은 장마다 글자로');
    assert.ok(s.focusIn && s.locked && s.plb, `${width}: 창 안 초점 · 뒤 화면 잠금 · 기록 한 칸 ${JSON.stringify(s)}`);
    assert.ok(s.imgBox.right <= width && s.imgBox.left >= 0, `${width}: 사진이 화면 안`);
    assert.ok(s.imgBox.height > s.imgBox.width, `${width}: 세로 그림은 원래 비율(세로)로`);
    assert.ok(s.scroll <= 0);
    await axe(page, `크게 보기 ${width}`);
    await page.keyboard.press('ArrowRight');
    s = await lb(page);
    assert.equal(s.count, '3 / 6');
    assert.equal(s.src, src.images[5].url);
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowLeft');
    s = await lb(page);
    assert.equal(s.count, '1 / 6', '처음에서 멈춘다(돌아 넘기지 않음)');
    assert.equal(s.prevDisabled, true);
    assert.equal(await lbLoaded(page), true, `${width}: 크게 보기 원본을 받았다`);
    await page.screenshot({ path: path.join(SHOTS, `lightbox-${width}.png`) });
    // Tab 은 창 안에서 돈다
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Tab');
      assert.equal((await lb(page)).focusIn, true, `${width}: Tab ${i + 1} 번째에 창 밖으로 나감`);
    }
    // 저절로 넘기지 않는다
    await page.waitForTimeout(1500);
    assert.equal((await lb(page)).count, '1 / 6', '저절로 넘기지 않음');
    // Esc → 닫힘 · 기록 칸 되돌림 · 초점은 누른 사진으로
    await page.keyboard.press('Escape');
    assert.equal(await lbClosed(page), true, '크게 보기가 닫히지 않음');
    s = await lb(page);
    assert.equal(s.locked, false, '잠금 풀림');
    await page.waitForFunction(() => !history.state?.plb);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), await item.getAttribute('aria-label'), '초점은 누른 사진으로');
    assert.equal(page.url(), url);
    assert.equal(await page.evaluate(() => history.length), histLen + 1, '연 기록 칸은 남되(앞으로 가기 칸) 지금 칸은 원래 칸');

    // 뒤로 가기 = 닫힘(같은 글에 머문다)
    await page.locator('.post-bundle').first().locator('.post-bundle__item').first().click();
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    assert.equal((await lb(page)).count, '1 / 3', '첫 묶음(이어진 줄 3장)');
    await page.goBack();
    assert.equal(await lbClosed(page), true, '크게 보기가 닫히지 않음');
    assert.equal(page.url(), url, '뒤로 가기가 글을 떠나지 않는다');
    await page.locator('h1', { hasText: src.title }).waitFor();

    // 바깥(사진 밖 어두운 곳) 누르기 → 닫힘. [닫기] → 닫힘
    await page.locator('.post-bundle').nth(2).locator('.post-bundle__item').first().click();
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    assert.equal((await lb(page)).count, '1 / 3', '본문 아래 묶음은 그 묶음 안만 넘긴다');
    await page.mouse.click(2, Math.round((await page.viewportSize()).height / 2));
    assert.equal(await lbClosed(page), true, '크게 보기가 닫히지 않음');
    await page.locator('.post-bundle').nth(1).locator('.post-bundle__item').first().click();
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    // 손가락처럼 왼쪽으로 밀기 → 다음 사진(창은 닫히지 않음)
    const h = Math.round((await page.viewportSize()).height / 2);
    await page.mouse.move(Math.round(width * 0.8), h);
    await page.mouse.down();
    await page.mouse.move(Math.round(width * 0.2), h, { steps: 5 });
    await page.mouse.up();
    s = await lb(page);
    assert.equal(s.open, true, '밀기 끝 누르기로 닫히지 않는다');
    assert.equal(s.count, '2 / 6', '왼쪽으로 밀면 다음');
    await page.getByRole('button', { name: '닫기' }).click();
    assert.equal(await lbClosed(page), true, '크게 보기가 닫히지 않음');
    assert.deepEqual(errors, [], `${width}`);
    await context.close();
  }
});

test('크게 보기: 바로 보기 창(PostModal) 안에서도 — 창 위에 겹쳐 열고, Esc · 뒤로 가기는 크게 보기만 닫는다(글 창은 그대로)', async () => {
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open('/songdo/stories/', width);
    const card = page.locator('[data-list] a', { hasText: '[가짜] 사진 묶음 수업 살펴보기 12장' });
    await card.waitFor({ timeout: STALL_WAIT_MS });
    await card.click();
    const modal = page.locator('dialog.pmodal[open]');
    await modal.locator('h1', { hasText: '[가짜] 사진 묶음 수업 살펴보기 12장' }).waitFor({ timeout: STALL_WAIT_MS });
    assert.equal(new URL(page.url()).pathname, BUNDLE_PATH[252]);
    await modal.locator('.post-bundle').nth(1).locator('.post-bundle__item').nth(2).click();
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    assert.equal((await lb(page)).count, '3 / 6');
    assert.equal(await lbLoaded(page), true, `${width}: 글 창 안에서도 크게 보기 원본을 받았다`);
    await page.screenshot({ path: path.join(SHOTS, `lightbox-modal-${width}.png`) });
    await page.keyboard.press('Escape');
    assert.equal(await lbClosed(page), true, '크게 보기가 닫히지 않음');
    assert.equal(await modal.count(), 1, 'Esc 는 크게 보기만 닫는다');
    assert.equal(new URL(page.url()).pathname, BUNDLE_PATH[252]);
    await modal.locator('.post-bundle').first().locator('.post-bundle__item').nth(1).click();
    assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
    await page.goBack();
    assert.equal(await lbClosed(page), true, '크게 보기가 닫히지 않음');
    assert.equal(await page.locator('dialog.pmodal[open]').count(), 1, '뒤로 가기 한 번은 크게 보기만 닫는다');
    assert.equal(new URL(page.url()).pathname, BUNDLE_PATH[252]);
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('dialog.pmodal')?.open);
    assert.equal(new URL(page.url()).pathname, '/songdo/stories/', '두 번째 뒤로 가기는 글 창을 닫는다');
    assert.deepEqual(errors, [], `${width}`);
    await context.close();
  }
});

test('크게 보기 빈틈 시험: 관리자 미리보기(iframe) 안에서는 기록을 건드리지 않는다 · Ctrl · Shift 누르기는 크게 보기를 열지 않는다(새 탭 · 새 창)', async () => {
  const src = BUNDLE_POSTS.find((p) => p.id === 252);
  // ① 관리자 미리보기(src/lib/admin/editor/preview.ts 와 같은 방법)
  const p = await open('/songdo/stories/', 1280);
  await p.page.evaluate(
    ([post, url]) => {
      window.__weizPostPreview = post;
      const frame = document.createElement('iframe');
      frame.src = url;
      frame.id = 'pv';
      frame.style.cssText = 'width:100%;height:700px';
      document.body.append(frame);
    },
    [{ ...src, id: 0, status: 'draft' }, '/songdo/stories/view/?preview=1'],
  );
  const frame = p.page.frameLocator('#pv');
  await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
  const before = await p.page.evaluate(() => history.length);
  await frame.locator('.post-bundle__item').first().click();
  const opened = await frame.locator('dialog.plb[open]').waitFor({ timeout: 5000 }).then(() => true, () => false);
  assert.equal(opened, true, '미리보기 안에서도 크게 보기가 열린다');
  assert.equal(await p.page.evaluate(() => history.length), before, '미리보기 안 크게 보기는 기록 칸을 더하지 않는다(관리자 화면 뒤로 가기가 그대로)');
  await frame.getByRole('button', { name: '닫기' }).click();
  assert.equal(await frame.locator('dialog.plb[open]').count(), 0);
  assert.equal(await p.page.evaluate(() => history.length), before);
  assert.deepEqual(p.errors, []);
  await p.context.close();

  // ② Ctrl · Shift 누르기: 브라우저 기본(새 탭 · 새 창)에 맡기고 크게 보기는 열지 않는다
  for (const modifier of ['Control', 'Shift']) {
    const { page, context } = await open(BUNDLE_PATH[252], 1280);
    const popup = context.waitForEvent('page', { timeout: 5000 }).then((pg) => pg, () => null);
    await page.locator('.post-bundle__item').first().click({ modifiers: [modifier] });
    const other = await popup;
    await page.waitForTimeout(500);
    assert.equal(await page.locator('dialog.plb[open]').count(), 0, `${modifier} 누르기에 크게 보기가 열림`);
    assert.ok(other, `${modifier} 누르기는 새 탭 · 새 창으로 원본을 연다`);
    assert.match(other.url(), /\.webp$/);
    await context.close();
  }
});

test('사진 묶음 글 화면 CLS: 360 · 1280 에서 끝까지 굴려 사진을 모두 받아도 자리 이동 0.01 이하(칸 비율을 CSS 가 정한다)', async () => {
  const init = () => {
    window.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  };
  for (const width of [360, 1280]) {
    // 그림을 늦게 주어(400ms) 자리를 먼저 그린 뒤 사진이 오는 상황을 만든다
    const { page, context } = await open(BUNDLE_PATH[252], width, { init });
    await context.route('**/_covers/**', async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      return route.continue();
    });
    await context.route('**/media/fake/**', async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      const file = FAKE_FILES[new URL(route.request().url()).pathname];
      return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
    });
    await page.reload();
    await page.waitForLoadState('load');
    for (let y = 0; y < 8000; y += 300) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(80);
    }
    await page.waitForFunction(() => [...document.querySelectorAll('.post-bundle img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: STALL_WAIT_MS });
    const cls = await page.evaluate(() => window.__cls);
    console.log(`# 사진 묶음 글(252) CLS ${width}px: ${cls.toFixed(4)}`);
    assert.ok(cls <= 0.01, `${width}: CLS ${cls}`);
    await context.close();
  }
});

/**
 * 못 불러온 사진 감추기(components/posts/img-hide.ts): 운영실이 글에서 사진을 빼면 보관함 파일은 저장 직후 지워지지만(학부모의 내려 달라는 요청),
 * 정적 글 화면은 다음 빌드 전까지 옛 주소를 들고 있다. 그 주소를 404 로 주고 글 화면 · 바로 보기 창에서
 * 깨진 그림 0 · 빈 상자 0 · 가로 넘침 0, 묶음은 남은 장수로 칸을 다시 나누고 크게 보기 차례에서도 빠지는지 본다.
 *   252: 2번(3장 묶음 → 2장) · 7번(6장 묶음 → 5장) 404. 101: 대표 이미지 · 본문 사진 2장(설명 있음)이 모두 같은 회색 그림 — 404.
 */
const MISSING_252 = [2, 7].flatMap((n) => {
  const u = new URL(BUNDLE_POSTS.find((p) => p.id === 252).images[n - 1].url);
  return [u.pathname, u.pathname.replace(/\.webp$/, '.w800.webp')];
});
const MISSING_101 = ['/fake/gray.svg'];

/** scope 안(글 화면 body · 바로 보기 창): 사진을 모두 받게 한 뒤 깨진 그림 · 빈 상자 · 넘침 · 묶음 장수를 잰다 */
async function brokenMetrics(page, scope) {
  await page.evaluate(async (sel) => {
    const imgs = [...document.querySelector(sel).querySelectorAll('img')];
    for (const img of imgs) img.loading = 'eager';
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => {
      i.addEventListener('load', r, { once: true });
      i.addEventListener('error', r, { once: true });
    }))));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, scope);
  // 작은 판으로 보이는 사진은 원본이 있는지 물은 뒤 감춘다(img-hide.ts) — 그 물음이 끝날 때까지
  await page.waitForTimeout(1300);
  await page.waitForLoadState('networkidle');
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const seen = (el) => el.checkVisibility() && el.getBoundingClientRect().height > 0;
    const scroller = sel === 'body' ? document.documentElement : root.querySelector('.pmodal__body');
    return {
      broken: [...root.querySelectorAll('img')].filter((i) => seen(i) && i.getAttribute('src') && i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src')),
      empty: [
        ...[...root.querySelectorAll('.post-bundle__item, figure')].filter((el) => seen(el) && !el.querySelector('img')),
        ...[...root.querySelectorAll('.post-bundle')].filter((el) => !el.querySelector('a[data-lb]')),
        ...[...root.querySelectorAll('.post__cover')].filter((el) => seen(el) && [...el.querySelectorAll('img')].every((i) => i.naturalWidth === 0)),
      ].map((el) => el.className),
      captions: [...root.querySelectorAll('figcaption')].filter(seen).map((c) => c.textContent),
      scroll: scroller.scrollWidth - scroller.clientWidth,
      bundles: [...root.querySelectorAll('.post-bundle')].map((b) => {
        const items = [...b.querySelectorAll('.post-bundle__item')];
        const tops = [...new Set(items.map((a) => Math.round(a.getBoundingClientRect().top)))].sort((x, y) => x - y);
        const width = Math.round(b.getBoundingClientRect().width);
        return {
          n: items.length,
          label: b.getAttribute('aria-label'),
          labels: items.map((a) => a.getAttribute('aria-label').replace(/ 크게 보기.*$/, '')),
          rows: tops.map((t) => items.filter((a) => Math.round(a.getBoundingClientRect().top) === t).length),
          full: tops.every((t) => {
            const row = items.filter((a) => Math.round(a.getBoundingClientRect().top) === t).map((a) => a.getBoundingClientRect());
            return Math.abs(Math.max(...row.map((r) => r.right)) - Math.min(...row.map((r) => r.left)) - width) <= 1;
          }),
        };
      }),
    };
  }, scope);
}

function assertHidden(m, at) {
  assert.deepEqual(m.broken, [], `${at}: 깨진 그림`);
  assert.deepEqual(m.empty, [], `${at}: 빈 상자`);
  assert.ok(m.scroll <= 0, `${at}: 가로 넘침 ${m.scroll}px`);
}

function assert252(m, width, at) {
  assertHidden(m, at);
  assert.deepEqual(m.bundles.map((b) => b.n), [2, 5, 3], `${at}: 묶음 장수(3 → 2, 6 → 5, 본문 아래 3)`);
  for (const b of m.bundles) {
    assert.deepEqual(b.rows, bundleRows(b.n, width), `${at} ${b.n}장: 남은 장수로 줄 배치`);
    assert.ok(b.full, `${at} ${b.n}장: 줄마다 끝까지 찬다(빈칸 없음)`);
    assert.equal(b.label, `사진 ${b.n}장 묶음`);
    assert.deepEqual(b.labels, Array.from({ length: b.n }, (_, i) => `사진 ${i + 1}`), `${at}: 칸 이름 차례`);
  }
}

test('못 불러온 사진 감추기: 정적 글 252(묶음 사진 2장 404) · 101(대표 이미지 · 본문 사진 404) — 360 · 1280 깨진 그림 0 · 빈 상자 0 · 넘침 0, 묶음 칸 다시 나눔 · 크게 보기 차례에서 빠짐', async () => {
  for (const width of [360, 1280]) {
    const s = await open(BUNDLE_PATH[252], width, { missing: MISSING_252 });
    const m = await brokenMetrics(s.page, 'body');
    assert252(m, width, `252 ${width}`);
    await unstick(s.page);
    await s.page.locator('.post-bundle').nth(1).screenshot({ path: path.join(SHOTS, `broken-bundle-5-${width}.png`) });
    // 크게 보기: 5장 묶음 마지막 칸 → "5 / 5", 다음으로 넘기면 처음(뺀 사진 없음)
    await s.page.locator('.post-bundle').nth(1).locator('.post-bundle__item').last().click();
    assert.equal(await lbOpened(s.page), true, '크게 보기가 열리지 않음');
    assert.equal((await lb(s.page)).count, '5 / 5', `${width}: 뺀 사진은 크게 보기 차례에서도 빠진다`);
    await s.page.keyboard.press('Escape');
    assert.deepEqual(s.errors, [], `252 ${width}`);
    await s.context.close();

    const c = await open('/songdo/stories/101/', width, { missing: MISSING_101 });
    const m2 = await brokenMetrics(c.page, 'body');
    assertHidden(m2, `101 ${width}`);
    assert.equal(await c.page.locator('[data-f="cover"]').isVisible(), false, `101 ${width}: 대표 이미지 감춤`);
    assert.equal(await c.page.locator('[data-f="body"] figure, [data-f="gallery"] figure').count(), 0, `101 ${width}: 본문 사진 칸 뺌`);
    assert.deepEqual(m2.captions.filter((t) => t.includes('본문 이미지 설명')), [], `101 ${width}: 사진 설명도 감춤`);
    await c.page.screenshot({ path: path.join(SHOTS, `broken-post-101-${width}.png`) });
    assert.deepEqual(c.errors, [], `101 ${width}`);
    await c.context.close();
  }
});

test('지운 사진의 작은 판: 저장소가 400 · 404 로 답하든 답을 읽지 못하게 하든 감춘다 · 남아 있는 사진과 서버 오류(500) · 회선 끊김은 그대로 — 360 · 1280', async () => {
  const bundles = async (width, opts) => {
    const s = await open(BUNDLE_PATH[252], width, opts);
    const m = await brokenMetrics(s.page, 'body');
    const covers = await s.page.locator('.post-bundle img').evaluateAll((els) => els.filter((i) => i.currentSrc.includes('/_covers/')).length);
    assert.deepEqual(s.errors, []);
    await s.context.close();
    return { m, covers };
  };
  for (const width of [360, 1280]) {
    for (const [name, opts] of [['400', { gone: 400 }], ['404', { gone: 404 }], ['읽지 못함(400)', { gone: 400, sealed: true }], ['읽지 못함(404)', { gone: 404, sealed: true }]]) {
      const { m, covers } = await bundles(width, { missing: MISSING_252, ...opts });
      assert.ok(covers > 0, `${width} ${name}: 시험 전제 — 작은 판으로 보이는 사진`);
      assert252(m, width, `${width} ${name}`);
    }
    // 지워지지 않은 것까지 감추지 않는다. 서버 오류 · 회선 끊김은 360 에서 작은 판으로 보이는 7번 사진으로 본다(원본을 바로 쓰는 사진은 그림 자체를 못 받아 감추는 것이 맞다)
    const seventh = MISSING_252.slice(2);
    const kept = [['모두 있음 · 읽지 못함', { sealed: true }]];
    if (width === 360) kept.push(['서버 오류 500', { missing: seventh, gone: 500 }], ['회선 끊김', { cut: seventh }]);
    for (const [name, opts] of kept) {
      const { m } = await bundles(width, opts);
      assertHidden(m, `${width} ${name}`);
      assert.deepEqual(m.bundles.map((b) => b.n), [3, 6, 3], `${width} ${name}: 사진을 감추지 않는다`);
    }
  }
});

test('지운 대표 이미지의 목록 카드: 작은 판도 원본도 없으면(400 · 404 · 읽지 못함) 깨진 그림 대신 기본 사진이나 글자 면(분류 · 제목) — 360 · 1280', async () => {
  const cardOf = (page, title) => page.locator('.pcard', { hasText: title }).first();
  for (const width of [360, 1280]) {
    for (const [name, opts] of [['400', { gone: 400 }], ['404', { gone: 404 }], ['읽지 못함', { gone: 400, sealed: true }]]) {
      await Promise.all([['/songdo/stories/', '[가짜] 2학기 기말 수학 내신분석', 'blank'], ['/songdo/', '[가짜] 2학기 기말 수학 내신분석', 'blank'], ['/admission/', '[가짜] 영재학교 입시정보', 'fallback']].map(async ([pathname, title, want]) => {
        const label = `${width} ${name} ${pathname}`;
        const { page, errors, context } = await open(pathname, width, { missing: [...MISSING_101, STORAGE_COVER_PATH], noCovers: true, delay: 1200, ...opts });
        await firstScreenLaid(page);
        const card = cardOf(page, title);
        await card.evaluate((li) => { li.dataset.first = ''; });
        await card.evaluate((li) => li.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await card.locator(`[data-slot="${want}"]`).waitFor({ timeout: 8000 }).catch(() => {});
        // 늦게 온 목록 조회(위 1.2초)까지 본다 — 내용이 같은 카드를 갈아 끼우지 않는다
        await page.waitForTimeout(pathname === '/songdo/stories/' ? 2000 : 300);
        const s = await cardOf(page, title).evaluate((li, slot) => {
          const face = li.querySelector(`[data-slot="${slot}"]`);
          return {
            same: 'first' in li.dataset,
            broken: [...li.querySelectorAll('img')].filter((i) => i.checkVisibility() && i.complete && !i.naturalWidth).length,
            shown: Boolean(face?.checkVisibility()),
            text: face?.textContent.replace(/\s+/g, ' ').trim(),
            h: li.querySelector('.pcard__media').getBoundingClientRect().toJSON(),
          };
        }, want);
        assert.equal(s.broken, 0, `${label}: 깨진 그림이 보인다`);
        assert.equal(s.shown, true, `${label}: 대신 보일 면이 없다`);
        if (want === 'blank') assert.equal(s.text, `내신분석${title}`, label);
        if (pathname === '/songdo/stories/') assert.equal(s.same, true, `${label}: 내용이 같은 카드를 갈아 끼웠다(깜박임 · 없는 사진을 다시 받음)`);
        assert.ok(Math.abs(s.h.width / s.h.height - 1.5) < 0.02, `${label}: 그림 칸 비율이 바뀌었다`);
        if (name === '404') await page.screenshot({ path: path.join(SHOTS, `card-gone-${want}${pathname === '/songdo/' ? '-home' : ''}-${width}.png`) });
        assert.deepEqual(errors, [], label);
        await context.close();
      }));
    }
  }
});

test('못 불러온 사진 감추기: 바로 보기 창(PostModal) 안 252 · 101 — 360 · 1280 깨진 그림 0 · 빈 상자 0 · 넘침 0 · 크게 보기 차례', async () => {
  for (const width of [360, 1280]) {
    for (const [no, title, missing] of [[252, '[가짜] 사진 묶음 수업 살펴보기 12장', MISSING_252], [101, '[가짜] 2학기 기말 수학 내신분석', MISSING_101]]) {
      const { page, errors, context } = await open('/songdo/stories/', width, { missing });
      const card = page.locator('[data-list] a', { hasText: title }).first();
      await card.waitFor({ timeout: STALL_WAIT_MS });
      await card.click();
      const modal = page.locator('dialog.pmodal[open]');
      await modal.locator('h1', { hasText: title }).waitFor({ timeout: STALL_WAIT_MS });
      const m = await brokenMetrics(page, 'dialog.pmodal[open]');
      if (no === 252) {
        assert252(m, width, `창 252 ${width}`);
        await modal.locator('.post-bundle').nth(1).locator('.post-bundle__item').last().click();
        assert.equal(await lbOpened(page), true, '크게 보기가 열리지 않음');
        assert.equal((await lb(page)).count, '5 / 5', `창 ${width}: 뺀 사진은 크게 보기 차례에서도 빠진다`);
        await page.keyboard.press('Escape');
        await lbClosed(page);
        await modal.locator('.post-bundle').nth(1).scrollIntoViewIfNeeded();
      } else {
        assertHidden(m, `창 101 ${width}`);
        assert.equal(await modal.locator('[data-f="cover"]').isVisible(), false, `창 101 ${width}: 대표 이미지 감춤`);
        assert.equal(await modal.locator('[data-f="body"] figure, [data-f="gallery"] figure').count(), 0);
      }
      await page.screenshot({ path: path.join(SHOTS, `broken-modal-${no}-${width}.png`) });
      assert.deepEqual(errors, [], `창 ${no} ${width}`);
      await context.close();
    }
  }
});

test('방문자 events 조회는 정원(capacity) · 전체(*) 칸을 고르지 않는다', () => {
  const events = urls.filter((u) => /\/rest\/v1\/events\?/.test(u));
  assert.ok(events.length > 0);
  assert.deepEqual(events.filter((u) => /capacity|select=\*/.test(u)), []);
});

/**
 * [참고] 개념 상자(수업 살펴보기 P2, src/lib/post-concept.ts): 가짜 글 241(손으로 쓴 본문 [참고]) · 242(AI 글 비교 카드) · 243(AI 글 흐름 카드 4칸).
 * 360 · 1280: 상자 보임 · 칸 글은 접힘 → 제목 줄 누르면 펼침 · 카드 칸 배치(360 위/아래 · 세로, 768 이상 좌/우 · 가로) · 넘침 0 · 가로 스크롤 0 · axe,
 * 세 그리기 길(정적 글 = 대체 주소 = 관리자 미리보기) 같은 마크업. 캡처: reports/posts-fake/concept-{번호}-{폭}(-box|-open).png
 */
const CONCEPT_PATH = { 241: '/songdo/stories/241/', 242: '/songdo/stories/242/', 243: '/songdo/stories/243/' };

async function conceptMetrics(page) {
  return page.evaluate(() => {
    const box = document.querySelector('.post-concept');
    if (!box) return null;
    const r = box.getBoundingClientRect();
    const body = document.querySelector('[data-f="body"]').getBoundingClientRect();
    const tops = (sel) => [...box.querySelectorAll(sel)].map((e) => Math.round(e.getBoundingClientRect().top));
    const lefts = (sel) => [...box.querySelectorAll(sel)].map((e) => Math.round(e.getBoundingClientRect().left));
    const more = box.querySelector('details');
    return {
      count: document.querySelectorAll('.post-concept').length,
      width: Math.round(r.width),
      bodyWidth: Math.round(body.width),
      scroll: document.documentElement.scrollWidth - innerWidth,
      out: [...box.querySelectorAll('*')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && (b.left < r.left - 0.5 || b.right > r.right + 0.5);
      }).length,
      title: box.querySelector('.post-concept__title')?.textContent ?? null,
      open: more ? more.open : null,
      toggle: box.querySelector('summary')?.textContent ?? null,
      toggleH: Math.round(box.querySelector('summary')?.getBoundingClientRect().height ?? 0),
      hiddenBody: more ? !box.querySelector('.post-concept__body').checkVisibility() : null,
      pairTops: tops('.post-concept__pair > .post-concept__cell'),
      pairLefts: lefts('.post-concept__pair > .post-concept__cell'),
      stepTops: tops('.post-concept__steps > li'),
      stepLefts: lefts('.post-concept__steps > li'),
      bg: getComputedStyle(box).backgroundColor,
      factsBg: document.querySelector('.post-facts') ? getComputedStyle(document.querySelector('.post-facts')).backgroundColor : null,
      bodyH2: [...document.querySelectorAll('[data-f="body"] > h2')].map((h) => h.textContent),
    };
  });
}

test('[참고] 개념 상자: 가짜 글 241 · 242 · 243 — 360 · 1280 상자 · 접기/펼치기 · 카드 칸 배치 · 넘침 0 · axe · 세 그리기 길 같은 마크업 · 캡처', async () => {
  const WANT = { 241: { title: '참고[가짜] 용해란?', card: null }, 242: { title: '참고[가짜] 직렬연결과 병렬연결이란?', card: 'compare' }, 243: { title: '참고[가짜] 층별로세기란?', card: 'flow' } };
  for (const no of [241, 242, 243]) {
    const src = CONCEPT_POSTS.find((p) => p.id === no);
    for (const width of [360, 1280]) {
      const at = `${no} ${width}`;
      const { page, errors, context } = await open(CONCEPT_PATH[no], width);
      const m = await conceptMetrics(page);
      assert.ok(m, `${at}: 상자 없음`);
      assert.equal(m.count, 1, `${at}: 상자 수`);
      assert.equal(m.title, WANT[no].title);
      assert.ok(Math.abs(m.width - m.bodyWidth) <= 1, `${at}: 상자 폭 = 본문 폭(${m.width} / ${m.bodyWidth})`);
      assert.ok(m.scroll <= 0, `${at}: 가로 스크롤 ${m.scroll}`);
      assert.equal(m.out, 0, `${at}: 상자 밖으로 넘친 요소`);
      assert.equal(m.open, false, `${at}: 칸 글은 처음에 접힘`);
      assert.equal(m.hiddenBody, true);
      assert.equal(m.toggle, no === 243 ? '용어 뜻 · 생활 속 예' : '용어 뜻 · 원리 · 생활 속 예');
      assert.ok(m.toggleH >= 44, `${at}: 펼치기 줄 높이 ${m.toggleH}`);
      assert.notEqual(m.bg, m.factsBg, `${at}: 요점 상자와 다른 바탕`);
      assert.ok(!m.bodyH2.some((t) => t.includes('[참고]')), `${at}: 본문에 [참고] 소제목이 남음`);
      if (WANT[no].card === 'compare') {
        const [a, b] = m.pairTops;
        assert.ok(width < 768 ? b > a : a === b, `${at}: 비교 칸 ${width < 768 ? '위/아래' : '좌/우'} (${m.pairTops} / ${m.pairLefts})`);
      }
      if (WANT[no].card === 'flow') {
        assert.equal(m.stepTops.length, 4);
        const sorted = (xs) => xs.every((x, i) => i === 0 || x > xs[i - 1]);
        assert.ok(width < 768 ? sorted(m.stepTops) : new Set(m.stepTops).size === 1 && sorted(m.stepLefts), `${at}: 흐름 칸 배치 ${m.stepTops} / ${m.stepLefts}`);
      }
      await axe(page, `참고 상자 ${at}`);
      await unstick(page);
      await page.screenshot({ path: path.join(SHOTS, `concept-${no}-${width}.png`), fullPage: true });
      await page.locator('.post-concept').screenshot({ path: path.join(SHOTS, `concept-${no}-${width}-box.png`) });
      // 제목 줄(펼치기)을 자판으로 펼친다
      await page.locator('.post-concept summary').focus();
      await page.keyboard.press('Enter');
      const opened = await conceptMetrics(page);
      assert.equal(opened.open, true, `${at}: Enter 로 펼침`);
      assert.equal(opened.hiddenBody, false);
      assert.equal(opened.out, 0, `${at}: 펼친 뒤 넘침`);
      assert.ok(opened.scroll <= 0);
      await axe(page, `참고 상자 펼침 ${at}`);
      await page.locator('.post-concept').screenshot({ path: path.join(SHOTS, `concept-${no}-${width}-open.png`) });
      assert.deepEqual(errors, [], at);
      await context.close();

      // 세 그리기 길 같은 마크업(정적 글 = 대체 주소 = 관리자 미리보기)
      if (width !== 360) continue;
      const s = await open(CONCEPT_PATH[no], width);
      const want = await factsSlots(s.page);
      assert.match(want.body, /<section class="post-concept">/);
      await s.context.close();
      const late = { ...src, id: no + 1000, title: `[가짜] 빌드 뒤 ${no}`, published_at: '2026-11-29T02:00:00.000Z' };
      const q = await open(`/songdo/stories/view/?no=${late.id}`, width, { data: { ...DATA, posts: [...DATA.posts, late] } });
      await q.page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(q.page), want, `${no}: 대체 주소가 정적 글과 다름`);
      await q.context.close();
      const p = await open('/songdo/stories/', width);
      await p.page.evaluate(
        ([post, url]) => {
          window.__weizPostPreview = post;
          const frame = document.createElement('iframe');
          frame.src = url;
          frame.id = 'pv';
          frame.style.cssText = 'width:100%;height:600px';
          document.body.append(frame);
        },
        [{ ...src, id: 0, status: 'draft' }, '/songdo/stories/view/?preview=1'],
      );
      const frame = p.page.frameLocator('#pv');
      await frame.locator('h1', { hasText: src.title }).waitFor({ timeout: STALL_WAIT_MS });
      assert.deepEqual(await factsSlots(frame), want, `${no}: 미리보기가 정적 글과 다름`);
      assert.deepEqual(p.errors, []);
      await p.context.close();
    }
  }
});

test('[링크 복사](운영 점검 Item 166): 글 · 설명회 상세 아래 — 복사되면 알림(화면 읽기 status) · 막히면 주소 칸을 골라 둠 · 바로 보기 창 안에는 없음 · 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    for (const [name, p] of [['post', '/songdo/notices/202/'], ['event', `/events/${EV_OPEN}/`], ['event-only', `/songdo/notices/event/${EV_BARE}/`]]) {
      const { page, errors, context } = await open(p, width);
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
      const btn = page.locator('[data-copy-btn]');
      assert.equal(await btn.count(), 1, `${name} ${width}: 단추 하나`);
      assert.equal((await btn.textContent()).trim(), '링크 복사');
      assert.ok((await btn.boundingBox()).height >= 44, '터치 44px');
      const note = page.locator('[data-copy-note]');
      assert.equal(await note.getAttribute('role'), 'status');
      await btn.click();
      await page.waitForFunction(() => document.querySelector('[data-copy-note]')?.textContent === '링크를 복사했습니다.');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), BASE + p, `${name}: 지금 화면 주소`);
      assert.equal(await page.locator('[data-copy-fallback]').isHidden(), true);
      await btn.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `copy-link-${name}-${width}.png`) });
      await axe(page, `링크 복사 ${name} ${width}`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  // 복사가 막힌 브라우저: 알림 + 주소 칸(골라 둠)
  const blocked = () => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('막힘')) } });
  const { page, errors, context } = await open('/songdo/notices/202/', 360, { init: blocked });
  await page.locator('[data-copy-btn]').click();
  await page.locator('[data-copy-fallback]').waitFor({ state: 'visible' });
  assert.match(await page.locator('[data-copy-note]').textContent(), /자동으로 복사하지 못했습니다/);
  const sel = await page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLInputElement ? { v: el.value, s: el.selectionStart, e: el.selectionEnd } : null;
  });
  assert.deepEqual(sel, { v: `${BASE}/songdo/notices/202/`, s: 0, e: `${BASE}/songdo/notices/202/`.length }, '주소 칸에 초점 · 전체 고름');
  assert.equal(await page.locator('[data-copy-input]').getAttribute('readonly'), '');
  await axe(page, '링크 복사 막힘 360');
  await page.locator('[data-copy-fallback]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'copy-link-blocked-360.png') });
  assert.deepEqual(errors, []);
  await context.close();

  // 바로 보기 창: 창 위 막대의 [공유(주소 복사)]가 있으므로 글 아래 [링크 복사]는 뗀다
  const m = await open('/songdo/notices/', 390);
  await m.page.locator('[data-list] a[href="/songdo/notices/202/"]').click();
  await m.page.waitForFunction(() => document.querySelector('dialog.pmodal [data-post-article]'));
  assert.equal(await m.page.locator('dialog.pmodal [data-copy-link]').count(), 0);
  await m.context.close();
});

// ── 극단 자료(2026-12-26) ─────────────────────────────────────
test('극단 자료 소식지: 본문과 한눈에 상자 사이 · 납부가 없으면 빈 칸 없음 · 주차가 없으면 빈 주차 칸 없음 · 주차 글자 12px · [링크 복사] 왼쪽 줄 — 360 · 1280', async () => {
  for (const width of [360, 1280]) {
    for (const no of [221, 222]) {
      const { page, errors, context } = await open(`/songdo/notices/${no}/`, width);
      const m = await page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const r = (s) => q(s).getBoundingClientRect();
        const nl = q('.post-nl');
        const prev = nl.previousElementSibling;
        const cells = [...document.querySelectorAll('.post-nl-glance__i')].map((e) => e.getBoundingClientRect());
        const small = q('.post-nl-wk small');
        return {
          gap: prev ? nl.getBoundingClientRect().top - prev.getBoundingClientRect().bottom : null,
          lastRight: r('.post-nl-glance').right - cells.at(-1).right,
          wkcol: q('.post-nl-cal__wkcol').checkVisibility(),
          small: small ? parseFloat(getComputedStyle(small).fontSize) : null,
          smallOver: small ? small.getBoundingClientRect().width - small.parentElement.clientWidth : null,
          copy: r('.copylink__btn').left - r('.post__nav, .post__title').left,
          back: r('.post__back a').left - r('.copylink__btn').right,
          scroll: document.documentElement.scrollWidth - innerWidth,
        };
      });
      const at = `${no} ${width}`;
      if (no === 222) assert.ok(m.gap >= 24, `${at}: 본문과 한눈에 상자 사이 ${m.gap}px`);
      assert.ok(m.lastRight <= 2, `${at}: 한눈에 끝 칸 오른쪽 빈 자리 ${m.lastRight}px`);
      assert.equal(m.wkcol, no === 221, `${at}: 주차 칸`);
      if (no === 221) assert.ok(m.small >= 12 && m.smallOver <= 0, `${at}: 주차 글자 ${m.small}px · 알약 밖 ${m.smallOver}px`);
      assert.ok(Math.abs(m.copy) <= 1, `${at}: [링크 복사]와 글 왼쪽 끝 차이 ${m.copy}px`);
      assert.ok(Math.abs(m.back - 12) <= 1, `${at}: [링크 복사] 옆 [목록으로] 사이 ${m.back}px`);
      assert.ok(m.scroll <= 0, `${at}: 가로 넘침`);
      assert.deepEqual(errors, [], at);
      await context.close();
    }
  }
});

test('극단 자료 본문: 아주 긴 세로 사진은 넓은 화면에서 1280px 까지 · 3:4 는 그대로 · 첫 칸이 숫자뿐인 표는 카드에 머리 글자(차시 1) — 360 · 1280', async () => {
  const src = DATA.posts.find((p) => p.id === 202);
  const img = (at, width, height) => ({ url: `${FAKE_URL}${at}`, alt: '', width, height });
  const late = {
    ...src,
    id: 1260,
    title: '[가짜] 극단 자료 본문',
    body: ['| 차시 | 내용 |', '| --- | --- |', '| 1 | [가짜] 첫 내용 |', '| 가반 | [가짜] 둘째 내용 |', '', '[이미지 1]', '', '[이미지 2]'].join('\n'),
    images: [img(LONG_PATH, 600, 2400), img(TALL_PATH, 900, 1200)],
    published_at: '2026-11-29T04:00:00.000Z',
  };
  for (const width of [360, 1280]) {
    const { page, errors, context } = await open(`/songdo/notices/view/?no=${late.id}`, width, { data: { ...DATA, posts: [...DATA.posts, late] } });
    await page.locator('h1', { hasText: late.title }).waitFor({ timeout: STALL_WAIT_MS });
    const m = await page.evaluate(() => ({
      heads: [...document.querySelectorAll('.post-table tbody th')].map((e) => getComputedStyle(e, '::before').content.replaceAll('"', '').replace('none', '').trim() + '|' + e.textContent),
      imgs: [...document.querySelectorAll('.post-figure img')].map((e) => ({ h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width), fit: getComputedStyle(e).objectFit })),
      scroll: document.documentElement.scrollWidth - innerWidth,
    }));
    assert.deepEqual(m.heads, width === 360 ? ['차시|1', '|가반'] : ['|1', '|가반'], `${width}: 표 첫 칸`);
    if (width === 1280) {
      assert.equal(m.imgs[0].h, 1280, '긴 세로 사진 높이');
      assert.equal(m.imgs[0].fit, 'contain', '자르지 않는다');
      assert.ok(Math.abs(m.imgs[1].h - (m.imgs[1].w * 4) / 3) < 4, `3:4 사진은 줄지 않는다(${m.imgs[1].w}×${m.imgs[1].h})`);
    }
    assert.ok(m.scroll <= 0, `${width}: 가로 넘침`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});
