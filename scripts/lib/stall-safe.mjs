/**
 * 브라우저 시험의 "잠깐 멈춤" 대비 — 쪽 열기 한 번 다시 · networkidle 상한(시험 도구만, 사이트 코드와 무관).
 *
 * 까닭: 작업 PC 의 보안 프로그램이 3분에 한 번꼴로 요청을 약 10초(가끔 28~30초) 붙잡는다. 127.0.0.1 미리보기 서버도
 * 걸린다(2026-12-15 잰 값: 같은 쪽 열기가 평소 20~40ms, 멈춘 회차 8.4초 · 10.1초). 그 회차에 page.goto 30초 ·
 * networkidle 30초를 넘겨 시험이 헛떨어졌다. GitHub 검사에는 없는 일이다.
 *
 * 쓰는 법
 *   import { stallSafe, idle } from '<상대 경로>/scripts/lib/stall-safe.mjs';
 *   browser = stallSafe(await chromium.launch());   // 이 브라우저의 모든 창: goto · reload 가 시간 초과면 한 번만 다시
 *   await idle(page, () => document.querySelector('#notice')?.dataset.loaded);  // networkidle 은 상한까지만, 그 뒤엔 실제 조건
 *
 * 조용히 넘어가지 않는다: 다시 연 쪽 · 상한을 넘긴 횟수를 그때마다 한 줄, 끝날 때 요약 한 줄로 찍는다(0이면 안 찍음).
 * ci:local 은 이 요약 줄을 읽어 단계 결과 줄 · summary.json 에 옮긴다(stallNote).
 * 진짜 고장은 그대로 잡힌다: 다시 열어도 안 열리면 원래처럼 TimeoutError 로 실패한다(자가 시험 stall-safe.e2e.mjs).
 */
import { writeSync } from 'node:fs';

/** 첫 시도 상한(ms). 평소 쪽 열기는 1초 안 — 이보다 길면 멈춤으로 보고 한 번만 다시 연다(다시 열 때는 원래 상한 × 2). */
export const FIRST_TRY_MS = 10_000;
/** networkidle 상한(ms). 넘기면 세고, 그 시험이 실제로 기다리는 조건(ready)으로 넘어간다. */
export const IDLE_CAP_MS = 10_000;
/** Playwright 기본 쪽 열기 상한(page.setDefaultNavigationTimeout 을 쓰지 않는 시험 기준) */
const NAV_DEFAULT_MS = 30_000;
/**
 * 다시 열 때의 상한 = 원래 상한 × 2. 멈춤이 40초를 넘긴 회차가 있었다(2026-12-15 ci:local center-fake: 첫 10초 + 다시 30초 모두 넘김,
 * 같은 날 잰 값 49.6초). 끝내 안 열리면 그만큼 늦게 실패할 뿐 실패는 그대로다.
 */
const RETRY_FACTOR = 2;
/** 조회 끝 같은 조건을 기다리는 상한(ms) — 10초 멈춤보다 넉넉히. 시험이 10초 상한을 따로 줄 까닭이 없는 곳에서 쓴다. */
export const STALL_WAIT_MS = 30_000;

export const stallCounts = { reopened: 0, idleCapped: 0 };

/**
 * 글 목록 화면의 실제 조건: 쪽의 글 목록(PostList)이 모두 최신 조회를 끝냈고(data-loaded) 더 불러오는 중인 목록이 없다.
 * 글 목록이 없는 쪽에서는 바로 참. idle(page, LISTS_SETTLED) 로 쓴다.
 */
export const LISTS_SETTLED = () =>
  [...document.querySelectorAll('[data-post-list]')].every((r) => r.dataset.loaded) && !document.querySelector('[data-list][aria-busy]');

const SUMMARY = /멈춤 대비: 멈춤으로 다시 연 쪽 (\d+) · networkidle 상한 넘김 (\d+)/g;

/** 요약 줄(0이면 빈 글) */
export function stallSummary(c = stallCounts) {
  return c.reopened || c.idleCapped ? `멈춤 대비: 멈춤으로 다시 연 쪽 ${c.reopened} · networkidle 상한 넘김 ${c.idleCapped}` : '';
}

/** 로그 글에서 요약 줄을 모두 더한다(한 단계에 시험 파일이 여럿이거나 두 번 돈 경우). ci:local 이 부른다. */
export function stallNote(text) {
  let reopened = 0;
  let idleCapped = 0;
  for (const m of text.matchAll(SUMMARY)) {
    reopened += Number(m[1]);
    idleCapped += Number(m[2]);
  }
  if (!reopened && !idleCapped) return '';
  return [reopened ? `멈춤으로 다시 연 쪽 ${reopened}` : '', idleCapped ? `networkidle 상한 넘김 ${idleCapped}` : ''].filter(Boolean).join(' · ');
}

// node --test 의 자식 과정에서도 남도록 끝날 때 동기로 쓴다(콘솔은 끝나는 순간 비동기 쓰기가 잘릴 수 있음)
let hooked = false;
function hookExit() {
  if (hooked) return;
  hooked = true;
  process.on('exit', () => {
    const line = stallSummary();
    if (line) writeSync(1, `${line}\n`);
  });
}

const isTimeout = (e) => e?.name === 'TimeoutError';
const say = (msg) => writeSync(1, `${msg}\n`);

function guardPage(page) {
  if (page.__stallSafe) return page;
  page.__stallSafe = true;
  for (const name of ['goto', 'reload']) {
    const orig = page[name].bind(page);
    const call = name === 'goto' ? (args, timeout) => orig(args[0], { ...args[1], timeout }) : (args, timeout) => orig({ ...args[0], timeout });
    page[name] = async (...args) => {
      const opts = (name === 'goto' ? args[1] : args[0]) ?? {};
      const full = opts.timeout ?? NAV_DEFAULT_MS;
      // 상한 없음(0) · 이미 짧은 상한은 그대로 한 번만
      if (full === 0 || full <= FIRST_TRY_MS) return call(args, full);
      try {
        return await call(args, FIRST_TRY_MS);
      } catch (e) {
        if (!isTimeout(e) || page.isClosed()) throw e;
        stallCounts.reopened += 1;
        say(`멈춤 대비: ${name} ${FIRST_TRY_MS / 1000}초 넘김 → 한 번 다시 엶(${name === 'goto' ? args[0] : page.url()})`);
        const target = name === 'goto' ? args[0] : page.url();
        try {
          return await call(args, full * RETRY_FACTOR);
        } catch (e2) {
          // 첫 시도의 늦은 응답이 같은 주소로 이어져 다시 열기를 끊은 경우(2026-12-15 center-fake "is interrupted by another
          // navigation to" 같은 주소). 다른 주소로 끊겼거나 그 쪽도 상한 안에 다 열리지 않으면 원래 오류 그대로 실패.
          if (!/is interrupted by another navigation to/.test(e2?.message ?? '') || page.isClosed()) throw e2;
          await page.waitForURL(target, { timeout: full, waitUntil: opts.waitUntil ?? 'load' }).catch(() => {
            throw e2;
          });
          say(`멈춤 대비: 다시 열기가 첫 시도의 늦은 응답(같은 주소)으로 이어짐 — 그 쪽이 다 열림(${target})`);
          return null;
        }
      }
    };
  }
  return page;
}

function guardContext(context) {
  if (context.__stallSafe) return context;
  context.__stallSafe = true;
  context.on('page', guardPage); // 창 안에서 열린 새 창(target=_blank 등)도
  const newPage = context.newPage.bind(context);
  context.newPage = async (...a) => {
    // 카드 창은 조각이 4초 안에 안 오면 글 화면으로 간다(PostModal.astro). 10초 멈춤에 걸리면 창을 기다리는 시험이 헛떨어지므로 늘린다.
    // 4초 규칙 자체를 보는 시험은 이 값을 4초로 되돌려 본다(posts/tests/modal.e2e.mjs "창 조각이 늦게 올 때")
    if (!context.__cardWait) {
      context.__cardWait = true;
      await context.addInitScript((ms) => void (window.weizCardWait ??= ms), STALL_WAIT_MS);
    }
    return guardPage(await newPage(...a));
  };
  return context;
}

/** 브라우저의 모든 맥락 · 창에 멈춤 대비를 붙인다. 같은 브라우저를 돌려준다. */
export function stallSafe(browser) {
  if (browser.__stallSafe) return browser;
  browser.__stallSafe = true;
  hookExit();
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => guardContext(await newContext(...a));
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => {
    const page = await newPage(...a);
    guardContext(page.context());
    return guardPage(page);
  };
  return browser;
}

/**
 * networkidle 을 상한(IDLE_CAP_MS)까지만 기다린 뒤 ready 를 기다린다.
 * ready: 브라우저에서 참이 되기를 기다릴 함수(page.waitForFunction) 또는 붙어 있기를 기다릴 선택자(글).
 * 평소에도 ready 를 기다린다(networkidle 뒤에 이미 참인 조건이라 시험이 느슨해지지 않는다).
 * ready 가 없으면 상한에서 넘어간다 — 다음 줄이 이미 실제 조건을 기다리는 곳(ui-audit settle 등)에서만 쓴다.
 */
export async function idle(page, ready) {
  hookExit();
  const capped = await page.waitForLoadState('networkidle', { timeout: IDLE_CAP_MS }).then(
    () => false,
    (e) => {
      if (!isTimeout(e)) throw e;
      return true;
    },
  );
  if (capped) {
    stallCounts.idleCapped += 1;
    say(`멈춤 대비: networkidle ${IDLE_CAP_MS / 1000}초 넘김 → ${ready ? '실제 조건을 기다림' : '다음 줄의 조건으로 넘어감'}(${page.url()})`);
  }
  if (typeof ready === 'function') await page.waitForFunction(ready);
  else if (typeof ready === 'string') await page.locator(ready).first().waitFor({ state: 'attached' });
}

/** 메인 두 가지가 첫 화면 뒤로 미룬 칸(components/common/FirstPaint.astro)이 모두 배치될 때까지. 미루지 않는 쪽 · 폭은 바로 지나간다. */
export const firstScreenLaid = (page) => page.waitForFunction(() => !document.documentElement.hasAttribute('data-first-paint'), null, { timeout: STALL_WAIT_MS });
