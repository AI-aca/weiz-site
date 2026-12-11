/**
 * 맨 위 넘김 화면(HeroCarousel) 브라우저 시험 공용 도구 — 통합 메인(src/components/hub/tests/hub.e2e.mjs)과
 * 센터(src/components/center/tests/fake-data.test.mjs)가 같은 검사를 쓴다. 이 파일만으로는 시험이 돌지 않는다(test() 없음).
 *
 * 검사: 이전 · 다음 · 끝에서 처음으로 · "1 / N" 표시 · 멈춤/재생 단추 이름 · 6초 자동 넘김(page.clock) · 마우스 올림 · 포커스 · 화면 밖에서 멈춤 ·
 *   ← → 키 · 손가락 밀기 · 장면을 넘겨도 높이 같음(CLS 0) · 단추 44px · 가로 넘침 0px.
 */
import assert from 'node:assert/strict';

/** 넘김 화면 상태: 장면 종류 · 보이는 장면 번호 · "1 / 4" · 멈춤 단추 이름 · 높이 */
export function heroState(page, section) {
  return page.locator(`${section} [data-hc]`).evaluate((root) => {
    const slides = [...root.querySelectorAll('[data-hc-slide]')];
    const now = root.querySelector('[data-hc-now]')?.textContent?.trim();
    const total = root.querySelector('[data-hc-total]')?.textContent?.trim();
    const shown = slides.filter((s) => !s.inert && getComputedStyle(s).visibility === 'visible');
    return {
      kinds: slides.map((s) => s.dataset.hcKind),
      active: slides.findIndex((s) => !s.inert),
      shown: shown.length,
      counter: `${now} / ${total}`,
      // 화면에 보이는 글자(화면 읽기 전용 글자 빼고)
      visibleCounter: [...root.querySelectorAll('.hc__count > :not(.sr-only)')].map((e) => e.textContent.trim()).join(' '),
      toggle: root.querySelector('[data-hc-toggle]')?.getAttribute('aria-label'),
      ready: root.hasAttribute('data-ready'),
      barVisible: getComputedStyle(root.querySelector('[data-hc-bar]')).visibility === 'visible',
      height: Math.round(root.getBoundingClientRect().height),
      live: root.querySelector('[data-hc-track]')?.getAttribute('aria-live'),
      labels: slides.map((s) => s.getAttribute('aria-label')),
    };
  });
}

/** 가로 넘침(px). 0 이어야 한다 */
export const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** 단추 크기(가장 작은 너비 · 높이) */
export const minButton = (page, section) =>
  page.locator(`${section} .hc__btn`).evaluateAll((els) => Math.min(...els.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))));

/** 손가락 밀기(dx < 0 = 왼쪽으로 밀기 = 다음) */
export async function swipe(page, section, dx, dy = 0) {
  await page.locator(`${section} [data-hc-track]`).evaluate(
    (el, [dx, dy]) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + 80;
      const touch = (cx, cy) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(x, y)], changedTouches: [touch(x, y)] }));
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch(x + dx, y + dy)] }));
    },
    [dx, dy],
  );
}

/**
 * 공통 검사(시계를 흉내 낸 창 — open(..., { clock: true })). 마우스 · 포커스가 넘김 화면 밖에 있는 상태에서 시작한다.
 * kinds: 기대하는 장면 종류 순서(예: ['intro', 'results', 'reserve', 'event'])
 */
export async function checkCarousel(page, section, kinds, { touch = true } = {}) {
  const n = kinds.length;
  const st = () => heroState(page, section);
  // 마우스는 머리글 위(넘김 화면 밖)에 두고, 포커스는 뺀다
  const away = async () => {
    await page.mouse.move(2, 4);
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  };
  await away();
  let s = await st();
  assert.deepEqual(s.kinds, kinds, '장면 구성');
  assert.equal(s.ready, true, '넘김 스크립트 준비');
  assert.equal(s.barVisible, true, '조작 줄 보임');
  assert.equal(s.counter, `1 / ${n}`);
  assert.equal(s.visibleCounter, `1 / ${n}`, '화면 표시 "1 / N"');
  assert.equal(s.active, 0);
  assert.equal(s.shown, 1, '보이는 장면은 하나');
  assert.equal(s.toggle, '자동 넘김 멈춤');
  assert.equal(s.live, 'off', '저절로 넘기는 동안 aria-live off');
  assert.deepEqual(s.labels, kinds.map((_, i) => `${i + 1} / ${n}`));
  assert.ok((await minButton(page, section)) >= 44, '단추 44px 이상');
  const h0 = s.height;

  // 6초마다 다음 장면, 끝에서 처음으로. 넘겨도 높이 같음
  for (let i = 1; i <= n; i += 1) {
    await page.clock.runFor(6100);
    s = await st();
    assert.equal(s.active, i % n, `자동 넘김 ${i}`);
    assert.equal(s.counter, `${(i % n) + 1} / ${n}`);
    assert.equal(s.height, h0, '장면을 넘겨도 높이 같음(CLS 0)');
  }

  // 마우스를 올리면 멈춤, 내리면 다시 6초
  await page.locator(`${section} [data-hc-track]`).hover({ position: { x: 10, y: 10 } });
  await page.clock.runFor(13_000);
  assert.equal((await st()).active, 0, '마우스를 올리면 멈춤');
  await away();
  await page.clock.runFor(6100);
  assert.equal((await st()).active, 1, '마우스를 내리면 다시 넘김');

  // 포커스가 안에 있으면 멈춤(aria-live polite), ← → 로 넘김
  await page.locator(`${section} [data-hc-next]`).focus();
  await page.clock.runFor(13_000);
  s = await st();
  assert.equal(s.active, 1, '포커스가 안에 있으면 멈춤');
  assert.equal(s.live, 'polite', '멈춘 동안 aria-live polite');
  await page.keyboard.press('ArrowRight');
  assert.equal((await st()).active, 2 % n, '→ 다음');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal((await st()).active, 0, '← 이전');
  await page.keyboard.press('Enter');
  assert.equal((await st()).active, 1, 'Enter 로 다음 단추');

  // 단추 누르기: 다음 · 이전 · 처음에서 끝으로
  await page.locator(`${section} [data-hc-prev]`).click();
  assert.equal((await st()).active, 0, '이전');
  await page.locator(`${section} [data-hc-prev]`).click();
  assert.equal((await st()).active, n - 1, '처음에서 이전 = 끝');
  await page.locator(`${section} [data-hc-next]`).click();
  s = await st();
  assert.equal(s.active, 0, '끝에서 다음 = 처음');
  assert.equal(s.visibleCounter, `1 / ${n}`);

  // 보이지 않는 장면의 링크 · 단추로는 포커스가 가지 않는다(inert)
  const focusable = await page.locator(`${section} [data-hc-slide][inert] :is(a, button)`).evaluateAll((els) =>
    els.filter((e) => {
      e.focus();
      return document.activeElement === e;
    }).length,
  );
  assert.equal(focusable, 0, '보이지 않는 장면에는 포커스가 가지 않음');

  // 멈춤/재생 단추
  await page.locator(`${section} [data-hc-toggle]`).click();
  assert.equal((await st()).toggle, '자동 넘김 재생');
  await away();
  await page.clock.runFor(13_000);
  s = await st();
  assert.equal(s.active, 0, '멈춤 단추로 멈추면 그대로');
  assert.equal(s.live, 'polite');
  await page.locator(`${section} [data-hc-toggle]`).click();
  assert.equal((await st()).toggle, '자동 넘김 멈춤');
  await away();
  await page.clock.runFor(6100);
  assert.equal((await st()).active, 1, '재생 단추로 다시 넘김');

  // 손가락 밀기(휴대폰): 왼쪽 = 다음, 오른쪽 = 이전, 세로로 밀면 넘기지 않음
  if (touch) {
    await swipe(page, section, -80);
    assert.equal((await st()).active, 2 % n, '왼쪽으로 밀기 = 다음');
    await swipe(page, section, 80);
    assert.equal((await st()).active, 1, '오른쪽으로 밀기 = 이전');
    await swipe(page, section, -30, 120);
    assert.equal((await st()).active, 1, '세로로 밀면 넘기지 않음');
  }

  // 화면 밖으로 내리면 멈춤
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(150);
  const e = (await st()).active;
  await page.clock.runFor(13_000);
  assert.equal((await st()).active, e, '화면 밖이면 멈춤');
  await page.evaluate(() => window.scrollTo(0, 0));

  assert.equal(await overflowX(page), 0, '가로 넘침 0px');
}

/** 움직임 줄이기: 저절로 넘기지 않음(처음부터 재생 단추), 단추로는 넘김, 전환 없음 */
export async function checkReduced(page, section, n) {
  const st = () => heroState(page, section);
  await page.mouse.move(2, 4);
  let s = await st();
  assert.equal(s.toggle, '자동 넘김 재생', '움직임 줄이기: 처음부터 멈춤');
  assert.equal(s.live, 'polite');
  await page.clock.runFor(30_000);
  assert.equal((await st()).active, 0, '움직임 줄이기: 저절로 넘기지 않음');
  await page.locator(`${section} [data-hc-next]`).click();
  s = await st();
  assert.equal(s.active, 1, '단추로는 넘김');
  assert.equal(s.counter, `2 / ${n}`);
  const dur = await page.locator(`${section} [data-hc-slide]`).first().evaluate((el) => getComputedStyle(el).transitionDuration);
  assert.match(dur, /^0s(, 0s)*$/, '움직임 줄이기: 전환 없음');
}

/** 스크립트 꺼짐: 첫 장면만 보이고(나머지는 자리만), 조작 줄은 자리만 차지 */
export async function checkNoScript(page, section) {
  const s = await page.locator(`${section} [data-hc]`).evaluate((root) => ({
    visible: [...root.querySelectorAll('[data-hc-slide]')].map((el) => getComputedStyle(el).visibility),
    bar: getComputedStyle(root.querySelector('[data-hc-bar]')).visibility,
  }));
  assert.equal(s.visible[0], 'visible', '스크립트 꺼짐: 첫 장면 보임');
  assert.ok(s.visible.slice(1).every((v) => v === 'hidden'), '스크립트 꺼짐: 나머지 장면 숨김');
  assert.equal(s.bar, 'hidden', '스크립트 꺼짐: 조작 줄 숨김(자리만)');
  assert.equal(await overflowX(page), 0, '가로 넘침 0px');
}
