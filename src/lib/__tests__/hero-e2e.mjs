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
    // 휴대폰(360 띠)에서는 조작 칩이 첫 장면 안에 있어, 감출 때 장면 대신 칩 아닌 칸들이 inert 다 — 보이는 장면은 칩을 뺀 칸으로 본다
    const live = (s) => !s.inert && [...s.children].some((c) => !c.matches('[data-hc-bar]') && !c.inert && getComputedStyle(c).visibility === 'visible');
    const shown = slides.filter(live);
    return {
      kinds: slides.map((s) => s.dataset.hcKind),
      active: slides.findIndex((s) => s.hasAttribute('data-active')),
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
  const focusable = await page.locator(`${section} [data-hc-slide]:not([data-active]) :is(a, button):not([data-hc-bar] *)`).evaluateAll((els) =>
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

/** 조작 칩을 재는 화면 크기(1280 은 하단 바 없음) */
export const CHIP_VIEWPORTS = [
  [360, 640],
  [360, 800],
  [390, 664],
  [390, 844],
  [768, 1024],
  [1280, 720],
];

/** 조작 칩(이전 · 멈춤 · 다음 단추와 "1 / N")의 위치 · 하단 고정 바 위 · 넘김 화면 · 구역 아래 끝 */
function chipRects(page, section) {
  return page.evaluate((section) => {
    const sec = document.querySelector(section);
    const root = sec.querySelector('[data-hc]');
    const parts = [...root.querySelectorAll('.hc__btn'), root.querySelector('.hc__count')].map((el) => el.getBoundingClientRect().toJSON());
    const bar = document.querySelector('[data-bottom-bar]');
    const barShown = bar && getComputedStyle(bar).display !== 'none' && bar.getBoundingClientRect().height > 0;
    return {
      parts,
      chip: root.querySelector('[data-hc-bar]').getBoundingClientRect().toJSON(),
      barTop: barShown ? bar.getBoundingClientRect().top : null,
      hcBottom: root.getBoundingClientRect().bottom,
      sectionBottom: sec.getBoundingClientRect().bottom,
      vw: document.documentElement.clientWidth,
      vh: window.innerHeight,
    };
  }, section);
}

/**
 * 조작 칩 합격 조건(CHIP_VIEWPORTS 모두): 맨 위(스크롤 0)에서 단추 3개와 "1 / N"이 화면 안에 있고, 하단 고정 바가 보이면
 * 그 위쪽 끝과 1px 도 겹치지 않는다. 넘김 화면 끝까지 내렸을 때 칩이 다음 구역으로 넘어가지 않는다.
 * 돌려주는 값: 크기마다 칩 아래 끝 · 하단 바 위쪽 끝(보고용).
 */
export async function checkChip(page, section, viewports = CHIP_VIEWPORTS) {
  const out = [];
  for (const [width, height] of viewports) {
    const tag = `${section} ${width}×${height}`;
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    let r = await chipRects(page, section);
    if (width < 1024) assert.notEqual(r.barTop, null, `${tag}: 하단 고정 바가 보여야 함`);
    else assert.equal(r.barTop, null, `${tag}: 1024 이상은 하단 바 없음`);
    for (const [i, p] of r.parts.entries()) {
      const name = i < 3 ? `단추 ${i + 1}` : '"1 / N"';
      assert.ok(p.top >= 0 && p.left >= 0 && p.right <= r.vw && p.bottom <= r.vh, `${tag}: ${name} 화면 밖 ${JSON.stringify(p)}`);
      if (r.barTop !== null) assert.ok(p.bottom <= r.barTop, `${tag}: ${name} 아래 끝 ${p.bottom} > 하단 바 위 ${r.barTop}`);
    }
    if (r.barTop !== null) assert.ok(r.chip.bottom <= r.barTop, `${tag}: 칩 ${r.chip.bottom} 이 하단 바 ${r.barTop} 와 겹침`);
    const atTop = { size: `${width}x${height}`, chipBottom: Math.round(r.chip.bottom), barTop: r.barTop === null ? null : Math.round(r.barTop) };
    // 넘김 화면 아래 끝을 화면 가운데까지 올린다 → 칩은 넘김 화면 안(구역 아래 끝 위)에 머문다
    await page.evaluate((section) => {
      const root = document.querySelector(`${section} [data-hc]`);
      window.scrollBy(0, root.getBoundingClientRect().bottom - window.innerHeight / 2);
    }, section);
    await page.waitForTimeout(100);
    r = await chipRects(page, section);
    assert.ok(r.chip.bottom <= r.hcBottom + 0.5, `${tag}: 끝까지 내렸을 때 칩 ${r.chip.bottom} 이 넘김 화면 끝 ${r.hcBottom} 아래로 나감`);
    assert.ok(r.chip.bottom <= r.sectionBottom + 0.5, `${tag}: 끝까지 내렸을 때 칩이 다음 구역으로 넘어감`);
    out.push(atTop);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return out;
}

/**
 * 장면마다 빈 띠(px): 넘김 화면(겹쳐 쌓은 칸) 높이에서 그 장면 내용(글 · 단추 · 사진)의 아래 끝까지를 뺀 값.
 * 숨긴 장면도 자리를 차지하므로(visibility) 넘기지 않고 잰다.
 */
export function slideBands(page, section) {
  return page.locator(`${section} [data-hc]`).evaluate((root) => {
    const track = root.querySelector('[data-hc-track]').getBoundingClientRect();
    return {
      track: Math.round(track.height),
      bands: [...root.querySelectorAll('[data-hc-slide]')].map((s) => {
        const kids = [...s.children].filter((c) => c.getBoundingClientRect().height > 0);
        const bottom = Math.max(...kids.map((c) => c.getBoundingClientRect().bottom));
        return Math.round(track.bottom - bottom);
      }),
    };
  });
}

/**
 * 장면 2~N 사진이 덜 잘리고 덜 확대됐는지: 장면을 하나씩 보이게 넘겨(늦게 받는 사진을 받게) 사진마다
 *   scale = 그려진 크기(기기 픽셀) / 받은 파일 픽셀(object-fit: cover — 가로 · 세로 중 큰 배율), visible = 칸에 보이는 넓이 / 파일 전체 넓이.
 * 기준: scale ≤ 1(원본 픽셀보다 크게 확대하지 않음), visible ≥ 0.6(원본 비율에서 60% 이상 보임).
 * 768 이상 통합은 위아래 빈 곳(top · bottom: 장면 칸 위 끝 ~ 내용 위 끝, 내용 아래 끝 ~ 장면 칸 아래 끝)도 돌려준다.
 */
export async function photoFit(page, section) {
  const n = await page.locator(`${section} [data-hc-slide]`).count();
  const out = [];
  for (let i = 1; i < n; i += 1) {
    await page.locator(`${section} [data-hc-next]`).click();
    const img = page.locator(`${section} [data-hc-slide]:nth-child(${i + 1}) .hs__media img`);
    await img.evaluate((el) => (el.complete && el.naturalWidth ? null : new Promise((r) => el.addEventListener('load', r, { once: true }))));
    out.push(
      await img.evaluate(async (el) => {
        // srcset 의 w 값으로 고른 사진은 naturalWidth 가 칸 폭으로 바뀌어 나온다 → 받은 파일을 따로 읽어 진짜 픽셀 크기를 잰다
        const file = new Image();
        file.src = el.currentSrc;
        await file.decode();
        const nw = file.naturalWidth;
        const nh = file.naturalHeight;
        const b = el.getBoundingClientRect();
        const dpr = devicePixelRatio;
        const scale = Math.max((b.width * dpr) / nw, (b.height * dpr) / nh);
        const slide = el.closest('[data-hc-slide]').getBoundingClientRect();
        const kids = [...el.closest('[data-hc-slide]').children].map((c) => c.getBoundingClientRect());
        return {
          box: `${Math.round(b.width)}x${Math.round(b.height)}`,
          file: `${nw}x${nh}`,
          scale: Math.round(scale * 1000) / 1000,
          visible: Math.round(((b.width * dpr * b.height * dpr) / (nw * nh * scale * scale)) * 1000) / 1000,
          top: Math.round(Math.min(...kids.map((k) => k.top)) - slide.top),
          bottom: Math.round(slide.bottom - Math.max(...kids.map((k) => k.bottom))),
        };
      }),
    );
  }
  // 처음 장면으로 되돌린다
  await page.locator(`${section} [data-hc-next]`).click();
  return out;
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

/**
 * 첫 화면이 뜨는 동안 단추가 흐리게 보이지 않는다(다듬기 9차 5 — 총괄 캡처에서 [진단 테스트 예약]이 흐리게 찍힘).
 * 360 · 첫 3초 동안 매 프레임 단추 줄(hero-actions)의 링크 · 단추와 머리 [예약하기]의 실제 투명도(조상까지 곱)를 잰다.
 * 고치기 전: 단추 줄은 페이드 업(0.2~1.4초 투명도 0~1), 머리 단추는 머리 전체 페이드(0.05~1.05초)라 떨어진다.
 */
export async function checkButtonsSolid(browser, url) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const page = await context.newPage();
  await page.route('**/rest/v1/**', (r) => r.abort());
  await page.addInitScript(() => {
    const samples = [];
    window.__buttonOpacity = samples;
    const t0 = performance.now();
    const eff = (el) => {
      let o = 1;
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return o;
    };
    const tick = () => {
      const els = [...document.querySelectorAll('[data-motion="hero-actions"] a, [data-motion="hero-actions"] button, .site-header__cta, .center-header__cta')];
      if (els.length) samples.push({ t: Math.round(performance.now() - t0), n: els.length, min: Math.min(...els.map(eff)) });
      if (performance.now() - t0 < 3000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto(url);
  await page.waitForTimeout(3300);
  const samples = await page.evaluate(() => window.__buttonOpacity);
  await context.close();
  assert.ok(samples.length > 20, `${url}: 잰 프레임이 너무 적음(${samples.length})`);
  assert.ok(samples.every((s) => s.n >= 2), `${url}: 단추 줄 · 머리 단추를 못 찾음`);
  const faded = samples.filter((s) => s.min < 0.99);
  assert.deepEqual(faded.slice(0, 3), [], `${url}: 첫 화면이 뜨는 동안 흐린 단추(투명도 < 0.99) ${faded.length}프레임`);
  return { frames: samples.length, faded: faded.length };
}
