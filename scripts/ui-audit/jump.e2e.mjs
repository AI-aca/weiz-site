/**
 * 구역 이동 자리 시험(ci:local --with-e2e 의 ui-jump 단계, CI e2e-posts 갈래). 최종 점검 1부 "꼭 고칠 것 1"(2026-12-16):
 * 통합 메인 · 센터 메인을 중간까지 내린 뒤 #구역 링크를 누르면 그리기 미룸 칸(content-visibility: auto)의 어림 높이 때문에
 * #reserve 를 수백 px 지나치거나 칩 띠 구역 제목이 머리 밑에 깔렸다(src/lib/section-jump.ts).
 *
 * 쪽을 새로 열고(가짜 글 빌드, 실제 DB 에 닿지 않음) 시작 위치까지 내린 뒤 단추를 눌러, 움직임이 멎으면 잰다.
 *   - 폭 320 · 360 · 768 · 1440(높이 휴대폰 780 · 태블릿 1024 · PC 900)
 *   - 예약 단추(하단 바 "예약하기" · 머리 "예약하기"): 통합 메인 · 송도 × 시작 0 · 1500 · 3000 · 5000 · 맨 아래(360 · 768, 320 · 1440 은 3000 · 맨 아래)
 *   - 센터 칩 띠 6개 · 통합 메뉴 구역 링크(센터 찾기 · 입학 절차): 시작 1500(360 은 5000 도)
 *   - 다른 쪽에서 해시 주소로 들어옴: /#reserve · /songdo/#reserve
 *   - 움직임 줄이기: 360 · 시작 3000 · 하단 바(통합 · 송도) · 칩 "공지사항"
 *   - 청라 360 한 벌(센터마다 구역 구성이 달라 어긋남 값이 다름)
 *   - (나) 두 겹 따로 · 굴림 멈춤 · 새로 고침 · 센터 바꾸기 목록(아래 layers(), 채점 #158 C1 · B1 · B2 · B3)
 * 합격(총괄 결정 2026-12-16): 구역 위 끝이 고정 머리(센터는 칩 띠 포함) 아래 −4 ~ +24px(쪽 끝이라 더 못 내려가면 그 자리),
 *   라벨 · 제목(h2)이 머리 밑에 깔리지 않고 하단 바 위까지 통째로 보임, 머리 아래 끝에 걸쳐 반쯤 잘린 글 줄 없음.
 *   주소 해시는 누른 구역(기록 · 초점은 브라우저 기본 그대로 — 이 시험은 해시만 본다).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/jump.e2e.mjs            (포트 UI_JUMP_PORT, 기본 4496)
 *       node scripts/ui-audit/jump.e2e.mjs --full     (칩 · 메뉴도 시작 위치 5곳 전부 — 보고서 표용, 느림)
 *       node scripts/ui-audit/jump.e2e.mjs --layers   ((나)만 — 한 겹씩 망가뜨려 볼 때)
 * 출력: 통과면 한 줄, 실패면 걸린 곳만(종료 코드 1). 잰 값 전체: reports/ui-jump/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, launch, openPage, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_JUMP_PORT ?? 4496);
const FULL = process.argv.includes('--full');
/** (나)만(한 겹씩 망가뜨려 보는 되돌림 시험을 빨리 돌릴 때) */
const LAYERS_ONLY = process.argv.includes('--layers');
const WIDTHS = [320, 360, 768, 1440];
const heightOf = (w) => (w < 768 ? 780 : w < 1024 ? 1024 : 900);
const STARTS = [0, 1500, 3000, 5000, 'end'];
/** 시험 시간(쪽 한 번 ≈ 3초)을 줄이려고 기본은 고르게 덜어 낸다. 점검 1부에서 걸린 폭(360 · 768)의 예약 단추는 시작 위치 전부 */
const reserveStarts = (w) => (FULL || w === 360 || w === 768 ? STARTS : [3000, 'end']);
const sideStarts = (w) => (FULL ? STARTS : w === 360 ? [1500, 5000] : [1500]);
const CHIPS = ['about', 'stories', 'notice', 'program', 'roadmap', 'map'];
/** 합격 범위: 구역 위 끝 − 머리 아래 끝 */
const MIN = -4;
const MAX = 24;

const fails = [];
const values = [];
let checks = 0;
const expect = (ok, msg) => {
  checks += 1;
  if (!ok) fails.push(msg);
};

/** 누를 것(폭에 따라 없으면 null — 1024 이상은 하단 바가 없다) */
function buttons(route, width) {
  const desk = width >= 1024;
  const list = [];
  if (!desk) list.push({ name: '하단 바', id: 'reserve', sel: '[data-bottom-bar] a[href$="#reserve"]', starts: reserveStarts(width) });
  if (route === '/') {
    list.push({ name: '머리', id: 'reserve', sel: '.site-header__cta', starts: reserveStarts(width) });
    for (const id of ['centers', 'process']) {
      list.push({ name: `메뉴 #${id}`, id, sel: desk ? `.site-header__desk a[href="/#${id}"]` : `[data-menu] a[href="/#${id}"]`, menu: !desk, starts: sideStarts(width) });
    }
  } else {
    list.push({ name: '머리', id: 'reserve', sel: '.center-header__cta', starts: reserveStarts(width) });
    for (const id of CHIPS) list.push({ name: `칩 #${id}`, id, sel: `[data-chip="${id}"]`, starts: sideStarts(width) });
  }
  return list;
}

/** 도착 자리 재기(브라우저 안) */
function measure(id) {
  const heads = [...document.querySelectorAll('.site-header, .center-header')].filter((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position));
  const hb = Math.max(0, ...heads.map((e) => e.getBoundingClientRect().bottom));
  const bar = document.querySelector('[data-bottom-bar]');
  const floor = bar && bar.getClientRects().length && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : innerHeight;
  const s = document.getElementById(id);
  const r = s.getBoundingClientRect();
  const h2 = [...s.querySelectorAll('h2, h1')].find((e) => e.getClientRects().length && e.checkVisibility({ visibilityProperty: true }));
  const label = h2?.parentElement?.querySelector('.eyebrow, .kicker');
  const top = Math.min(h2?.getBoundingClientRect().top ?? Infinity, label?.getClientRects().length ? label.getBoundingClientRect().top : Infinity);
  // 머리 아래 끝에 걸친 글 줄(#main 안 — 머리 · 하단 바 글은 빼고): 글 조각마다 줄 상자를 잰다
  const cut = [];
  for (const sec of document.querySelectorAll('#main > *')) {
    const sr = sec.getBoundingClientRect();
    if (sr.bottom < hb - 2 || sr.top > hb + 2) continue;
    const walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim() || !n.parentElement?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const lr of range.getClientRects()) {
        if (lr.width < 1 || lr.right < 0 || lr.left > innerWidth) continue;
        if (lr.top < hb - 1 && lr.bottom > hb + 1) cut.push(`"${n.textContent.trim().slice(0, 16)}" ${Math.round(lr.top - hb)}~${Math.round(lr.bottom - hb)}`);
      }
    }
  }
  return {
    y: Math.round(scrollY),
    hash: location.hash,
    headBottom: Math.round(hb),
    sec: Math.round(r.top - hb),
    title: h2 ? Math.round(top - hb) : null,
    titleRoom: h2 ? Math.round(floor - h2.getBoundingClientRect().bottom) : null,
    atEnd: scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
    cut: [...new Set(cut)].slice(0, 4),
  };
}

/** 움직임이 멎기를 기다린다: 가까운(위아래 400px) 늦게 읽는 구역이 다 읽히고 목표 위 끝이 400ms 동안 그대로(최대 6초) */
async function waitStill(page, id) {
  await page
    .waitForFunction(() => ![...document.querySelectorAll('[data-lazy]:not([data-loaded])')].some((el) => {
      const r = el.getBoundingClientRect();
      // 늦게 읽는 구역이 조회를 시작하는 거리(lib/lazy-data whenNear 위아래 400px) 안만 — 그 밖 구역은 다가오기 전에는 읽지 않는다
      return el.getClientRects().length && r.bottom > -400 && r.top < innerHeight + 400;
    }), null, { timeout: 6000 })
    .catch(() => undefined);
  let last = null;
  let same = 0;
  for (let i = 0; i < 30 && same < 3; i += 1) {
    await page.waitForTimeout(100);
    const t = await page.evaluate((i2) => Math.round(document.getElementById(i2).getBoundingClientRect().top), id);
    same = t === last ? same + 1 : 0;
    last = t;
  }
}

function judge(at, m, id) {
  values.push({ at, ...m });
  const inRange = m.sec >= MIN && m.sec <= MAX;
  const endOk = m.atEnd && m.sec > MAX && m.sec < 400;
  expect(inRange || endOk, `${at}: 구역 위 끝이 머리 아래 ${m.sec}px(${MIN}~${MAX} 이어야, scrollY ${m.y})`);
  expect(m.title !== null && m.title >= 0, `${at}: 라벨 · 제목이 머리 밑에 깔림(머리 아래 ${m.title}px)`);
  expect(m.title === null || m.titleRoom >= 0, `${at}: 제목이 하단 바 · 화면 아래로 잘림(${m.titleRoom}px)`);
  expect(m.cut.length === 0, `${at}: 머리 아래 끝에 걸쳐 잘린 글 줄 ${m.cut.join(' · ')}`);
  expect(m.hash === `#${id}`, `${at}: 주소 해시 ${m.hash || '(없음)'}(#${id} 이어야)`);
}

/** 시작 위치까지 내린 쪽을 연다(about:blank 를 거쳐 늘 새로 연다) */
async function fresh(page, route, start) {
  await page.goto('about:blank');
  await page.goto(base + route, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  if (start !== undefined) {
    await page.evaluate((s) => scrollTo(0, s), start);
    await page.waitForTimeout(300);
  }
}

/**
 * (나) 두 겹을 따로(채점 #158 C1 — 둘이 서로를 가려 한 겹만 망가뜨리면 위 시험이 못 잡았다) · 굴림 멈춤 · 새로 고침 · 센터 바꾸기 목록. 360.
 *  1) 그리기만: 따라가기 조각(section-jump-follow)을 막고 누름 — 누를 때 미룬 칸 그리기(section-jump.ts)만으로 자리가 맞아야
 *     브라우저가 주소만 바꾸고 자리를 옮기지 않아도 맞아야(PR 400 의 GitHub 검사에서 가끔 틀어진 까닭)
 *     도착한 바로 뒤 위 칸이 저절로 커져도(브라우저가 떠나온 자리의 칸을 스스로 그림 — PR 411 의 GitHub 검사에서 1,648px) 맞아야, 그 사이 굴렸으면 끌려가지 않아야
 *  2) 따라가기만: 스크롤 고정(overflow-anchor)을 끄고 도착 뒤 위쪽 구역에 400px 칸을 넣음 — 목표 구역이 제자리로 돌아와야
 *  3) 굴림 멈춤: 도착 뒤 프로그램으로 굴리고(입력 이벤트 없음 — 스크롤바 끌기와 같음) 400px 칸을 넣음 — 끌려가지 않아야(scrollY 그대로)
 *  4) 새로 고침: #구역으로 간 뒤 · 해시 없이 중간까지 내린 뒤 새로 고침 — 보던 구역이 같은 자리(±2px)
 *  5) 센터 바꾸기 목록을 연 채 칩 · 머리 [예약하기] — 목록이 닫히고 구역 자리가 맞아야
 *  6) 따라가기 조각이 늦게 옴(받기를 3초 늦춤 — 채점 #158 D1 의 원인): 그 전에 누른 이동도 조각이 온 뒤 따라가야
 */
async function layers() {
  const W = 360;
  const { page, context } = await openPage(browser, 'about:blank', { width: W, height: heightOf(W) });
  const grow = (sel) => page.evaluate((s) => {
    const d = document.createElement('div');
    d.style.height = '400px';
    d.dataset.jumpTestGrow = '';
    document.querySelector(s).append(d);
  }, sel);
  const noAnchor = () => page.addStyleTag({ content: 'html, body { overflow-anchor: none !important; }' });
  // 1) 그리기만
  await context.route('**/section-jump-follow*', (r) => r.abort());
  for (const [route, start, sel, id] of [
    ['/', 3000, '[data-bottom-bar] a[href$="#reserve"]', 'reserve'],
    ['/songdo/', 1500, '[data-chip="notice"]', 'notice'],
    ['/songdo/', 5000, '.center-header__cta', 'reserve'],
    ['/cheongna/', 3000, '[data-bottom-bar] a[href$="#reserve"]', 'reserve'],
  ]) {
    await fresh(page, route, start);
    await page.click(sel);
    await waitStill(page, id);
    judge(`${route} ${W} 시작 ${start} 그리기만(따라가기 조각 막음) ${sel}`, await page.evaluate(measure, id), id);
  }
  // 굴린 직후에는 브라우저가 주소만 바꾸고 자리를 옮기지 않는 때가 있다 — 그 일을 흉내 낸다(임시 링크를 누른 뒤 자리를 되돌림)
  await fresh(page, '/songdo/', 2000);
  await page.evaluate(() => {
    const click = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function () {
      const y = scrollY;
      click.call(this);
      if (this.hidden) scrollTo(0, y);
    };
  });
  await page.locator('.center-header__cta').click();
  await page.waitForFunction(() => location.hash === '#reserve', null, { timeout: 15000 });
  await waitStill(page, 'reserve');
  judge(`/songdo/ ${W} 그리기만 · 자리를 옮기지 않는 브라우저`, await page.evaluate(measure, 'reserve'), 'reserve');
  // 도착한 다음 그림에서 위 칸이 400px 커진다(스크롤 고정이 메워 주지 않을 때). 두 번째는 그 사이 방문자가 300px 올려 본 때
  for (const rolled of [0, 300]) {
    await fresh(page, '/songdo/', 2000);
    await noAnchor();
    await page.evaluate((up) => {
      const into = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (...a) {
        into.apply(this, a);
        Element.prototype.scrollIntoView = into;
        requestAnimationFrame(() => {
          const d = document.createElement('div');
          d.style.height = '400px';
          // 칸 안에 넣으면 아직 그리지 않은 칸이라 커지지 않는다
          document.querySelector('#roadmap').before(d);
          scrollBy({ top: -up, behavior: 'instant' });
          window.jumpTestTop = Math.round(this.getBoundingClientRect().top);
        });
      };
    }, rolled);
    await page.locator('.center-header__cta').click();
    await page.waitForFunction(() => window.jumpTestTop !== undefined, null, { timeout: 15000 });
    await waitStill(page, 'reserve');
    const at = `/songdo/ ${W} 그리기만 · 도착한 바로 뒤 위 칸이 400px 커짐`;
    if (!rolled) judge(at, await page.evaluate(measure, 'reserve'), 'reserve');
    else {
      const m = await page.evaluate(() => ({ was: window.jumpTestTop, now: Math.round(document.getElementById('reserve').getBoundingClientRect().top) }));
      values.push({ at: `${at} · 그 사이 굴림`, ...m });
      expect(Math.abs(m.now - m.was) <= 2, `${at} · 그 사이 300px 올려 봤는데 끌려감(구역 위 끝 ${m.was} → ${m.now})`);
    }
  }
  await context.unroute('**/section-jump-follow*');
  // 2) 따라가기만 · 3) 굴림 멈춤
  for (const [route, start, sel, id, above] of [
    ['/songdo/', 2000, '[data-chip="stories"]', 'stories', '#roadmap'],
    ['/', 3000, '[data-bottom-bar] a[href$="#reserve"]', 'reserve', '#events'],
  ]) {
    await fresh(page, route, start);
    await noAnchor();
    await page.click(sel);
    await waitStill(page, id);
    await grow(above);
    await page.waitForTimeout(600);
    judge(`${route} ${W} 따라가기(도착 뒤 ${above} 에 400px) ${sel}`, await page.evaluate(measure, id), id);

    await fresh(page, route, start);
    await noAnchor();
    await page.click(sel);
    await waitStill(page, id);
    await page.evaluate(() => scrollBy(0, -900));
    await page.waitForTimeout(300);
    const y0 = await page.evaluate(() => Math.round(scrollY));
    await grow(above);
    await page.waitForTimeout(600);
    const y1 = await page.evaluate(() => Math.round(scrollY));
    values.push({ at: `${route} ${W} 굴림 뒤 ${above} 에 400px`, y0, y1 });
    expect(Math.abs(y1 - y0) <= 1, `${route} ${W}: 도착 뒤 프로그램으로 굴렸는데(입력 이벤트 없음) 위 칸이 커지자 다시 끌려감(scrollY ${y0} → ${y1})`);
  }
  // 4) 새로 고침 — #구역
  for (const [route, start, sel, id] of [
    ['/songdo/', 3000, '[data-chip="notice"]', 'notice'],
    ['/', 3000, '[data-bottom-bar] a[href$="#reserve"]', 'reserve'],
  ]) {
    await fresh(page, route, start);
    await page.click(sel);
    await waitStill(page, id);
    await page.reload({ waitUntil: 'load' });
    await waitStill(page, id);
    judge(`${route}#${id} ${W} 새로 고침`, await page.evaluate(measure, id), id);
  }
  // 4) 새로 고침 — 해시 없이 중간에서: 머리 아래 줄에 걸친 구역의 위 끝이 같은 자리
  for (const route of ['/songdo/', '/']) {
    await fresh(page, route, 4000);
    await page.waitForTimeout(1200);
    const where = () => page.evaluate(() => {
      const line = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const el = [...document.querySelectorAll('#main > *')].find((e) => e.getBoundingClientRect().bottom > line);
      return { id: el?.id ?? '', top: Math.round(el?.getBoundingClientRect().top ?? 0), y: Math.round(scrollY) };
    });
    const before = await where();
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(400);
    let after = await where();
    for (let i = 0; i < 20 && !(after.id === before.id && Math.abs(after.top - before.top) <= 2); i += 1) {
      await page.waitForTimeout(100);
      after = await where();
    }
    values.push({ at: `${route} ${W} 해시 없이 4000 새로 고침`, before, after });
    expect(after.id === before.id && Math.abs(after.top - before.top) <= 2, `${route} ${W} 해시 없이 새로 고침: 보던 구역이 어긋남(${before.id} ${before.top} → ${after.id} ${after.top}, scrollY ${before.y} → ${after.y})`);
  }
  // 6) 따라가기 조각이 늦게 옴
  await context.route('**/section-jump-follow*', async (r) => {
    await new Promise((res) => setTimeout(res, 3000));
    await r.continue().catch(() => undefined);
  });
  {
    await fresh(page, '/songdo/', 2000);
    await noAnchor();
    await page.click('[data-chip="stories"]');
    await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => e.name.includes('section-jump-follow') && e.responseEnd > 0), null, { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    await grow('#roadmap');
    await page.waitForTimeout(600);
    judge(`/songdo/ ${W} 조각 3초 늦음 · 그 전에 칩 #stories → #roadmap 에 400px`, await page.evaluate(measure, 'stories'), 'stories');
  }
  await context.unroute('**/section-jump-follow*');
  // 5) 센터 바꾸기 목록을 연 채
  for (const [sel, id] of [
    ['[data-chip="notice"]', 'notice'],
    ['.center-header__cta', 'reserve'],
    ['[data-bottom-bar] a[href$="#reserve"]', 'reserve'],
  ]) {
    await fresh(page, '/songdo/', 2000);
    await page.click('[data-switch-toggle]');
    await page.locator('[data-switch-list]').waitFor({ state: 'visible' });
    await page.click(sel);
    await waitStill(page, id);
    const open = await page.evaluate(() => !document.querySelector('[data-switch-list]').hidden);
    expect(!open, `/songdo/ ${W} 센터 바꾸기 목록을 연 채 ${sel}: 목록이 닫히지 않음`);
    judge(`/songdo/ ${W} 센터 바꾸기 목록 연 채 ${sel}`, await page.evaluate(measure, id), id);
  }
  await context.close();
}

const { base, stop } = await startPreview(PORT);
const browser = await launch();
let code = 0;
try {
  for (const reduce of LAYERS_ONLY ? [] : [false, true]) {
    for (const width of reduce ? [360] : WIDTHS) {
      const { page, context } = await openPage(browser, 'about:blank', { width, height: heightOf(width), reduce });
      // 청라 360 한 벌: 센터마다 구역 구성이 달라 어긋남 값이 달랐다(채점 #158 — 청라 −347 / −397)
      for (const route of width === 360 && !reduce ? ['/', '/songdo/', '/cheongna/'] : ['/', '/songdo/']) {
        for (const b of buttons(route, width)) {
          if (reduce && !(b.name === '하단 바' || b.id === 'notice')) continue;
          for (const start of reduce ? [3000] : b.starts) {
            const at = `${route} ${width}${reduce ? ' 움직임 줄이기' : ''} 시작 ${start} ${b.name}`;
            await page.goto('about:blank');
            await page.goto(base + route, { waitUntil: 'load' });
            await page.waitForTimeout(300);
            await page.evaluate((s) => scrollTo(0, s === 'end' ? document.documentElement.scrollHeight : s), start);
            await page.waitForTimeout(300);
            if (b.menu) {
              await page.click('[data-menu-toggle]');
              await page.locator(b.sel).waitFor({ state: 'visible' });
            }
            await page.click(b.sel);
            await waitStill(page, b.id);
            judge(at, await page.evaluate(measure, b.id), b.id);
          }
        }
      }
      if (!reduce) {
        for (const route of ['/', '/songdo/']) {
          const at = `${route}#reserve ${width} 해시 주소로 들어옴`;
          await page.goto('about:blank');
          await page.goto(`${base}${route}#reserve`, { waitUntil: 'load' });
          await waitStill(page, 'reserve');
          judge(at, await page.evaluate(measure, 'reserve'), 'reserve');
        }
      }
      await context.close();
    }
  }
  await layers();
} catch (e) {
  fails.push(`시험 실행 오류: ${e.stack ?? e}`);
} finally {
  await browser.close();
  stop();
}

const out = path.join(ROOT, 'reports', 'ui-jump');
await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'values.json'), JSON.stringify(values, null, 1));
if (fails.length) {
  console.error(`ui-jump: 걸린 곳 ${fails.length}건 (단언 ${checks}개, 값 reports/ui-jump/values.json)`);
  for (const f of fails) console.error(`- ${f}`);
  code = 1;
} else {
  console.log(`ui-jump: ${checks}/${checks} 통과 (${values.length}경우 — 폭 ${WIDTHS.length} × 시작 위치 × 예약 단추 · 칩 · 메뉴 · 해시 주소, 움직임 줄이기)`);
}
process.exit(code);
