/**
 * 겹침 · 가림 시험(ci:local --with-e2e 의 ui-overlap 단계, CI e2e-hub 갈래). 겹침 점검(2026-12-15, weiz-qa/reviews/overlap-audit)의 측정을 저장소 검사로 옮겼다.
 * 가짜 글 빌드를 미리보기로 띄워(scripts/ui-audit/harness.mjs) 실제 DB 에 닿지 않는다.
 *
 * (가) 맨 위 넘김 화면 — 통합 메인 · 송도 메인 × 320×568 · 360×640 · 360×740 × 움직임 줄이기 끔 · 켬, 맨 위(scrollY 0)에서 장면마다:
 *   - 누를 것 가림: 보이는 장면의 링크 · 단추와 통합 메인 사진 카드(a.ocard)의 가운데 점이 그 요소 자신(가운데 점이 머리 · 하단 바 밑이면 뺌).
 *   - 넘김 조절 묶음(data-hc-bar)과 누를 것이 겹치는 넓이 0, 묶음 위 단추 · 아래 카드와 간격 12px 이상(가로로 겹치는 것만).
 *   - 묶음이 화면 안 · 하단 바 위(첫 화면에서 멈춤 단추를 누를 수 있음).
 *   - 묶음 자리가 장면마다 같음(위 끝 차이 0).
 * (나) 센터 전화 시트(dialog#bottom-sheet-call, 통합 메인 360×640): 연 채 휠(시트 안 · 바깥) · 손가락 끌기 → 뒤 화면 scrollY 그대로, 닫으면 연 자리 그대로.
 *   같은 동작을 시트를 열지 않고 하면 굴러가는지도 먼저 본다(시험 자체가 굴림을 만들 수 있는지).
 * (다) 통합 메인 설명회 칸 자리 상자: 조회를 멈추면 2초에는 글 없음, 4초에 기다림 글, 시간 한계(15초) 뒤 못 읽음 글, 상자 높이 그대로,
 *   풀면 카드로 바뀜. 멈추지 않으면 기다림 글이 나오지 않음.
 *
 * (라) /results/#results 로 열면 보이는 첫 줄이 머리 아래 40~80px(다른 #구역과 같은 여백).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/overlap.e2e.mjs   (포트 UI_OVERLAP_PORT, 기본 4494)
 * 출력: 통과면 한 줄, 실패면 걸린 곳만(종료 코드 1). 잰 값 전체: reports/ui-overlap/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, launch, openPage, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_OVERLAP_PORT ?? 4494);
const ROUTES = ['/', '/songdo/'];
const SIZES = [
  [320, 568],
  [360, 640],
  [360, 740],
];
/** 묶음과 위 단추 · 아래 카드 사이 최소 간격(총괄 결정 2026-12-15) */
const MIN_GAP = 12;
const WAIT_TEXT = '설명회 일정을 불러오는 중입니다.';
const FAIL_TEXT = '일정을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.';

const fails = [];
const v = { hero: {}, sheet: {}, events: {} };
let checks = 0;
const expect = (ok, msg) => {
  checks += 1;
  if (!ok) fails.push(msg);
};

/** 맨 위 넘김 화면 한 장면을 잰다(브라우저 안) */
function heroState() {
  const rect = (el) => {
    const b = el.getBoundingClientRect();
    return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) };
  };
  const bar = document.querySelector('[data-hc-bar]');
  const slide = document.querySelector('[data-hc-slide][data-active]');
  const head = document.querySelector('.site-header, .center-header')?.getBoundingClientRect().bottom ?? 0;
  const bottomBar = document.querySelector('[data-bottom-bar]');
  const foot = bottomBar && bottomBar.getClientRects().length ? bottomBar.getBoundingClientRect().top : innerHeight;
  const B = rect(bar);
  const name = (el) => (el.className && typeof el.className === 'string' ? `${el.tagName.toLowerCase()}.${el.className.split(' ')[0]}` : el.tagName.toLowerCase()) + ` "${el.textContent.replace(/\s+/g, ' ').trim().slice(0, 16)}"`;
  const taps = [...slide.querySelectorAll('a[href], button')].filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[data-hc-bar]'));
  const items = taps.map((el) => {
    const r = rect(el);
    const cx = (r.l + r.r) / 2;
    const cy = (r.t + r.b) / 2;
    const onScreen = cy > head && cy < foot && cx > 0 && cx < innerWidth;
    const top = onScreen ? document.elementFromPoint(cx, cy) : null;
    const inter = Math.max(0, Math.min(r.r, B.r) - Math.max(r.l, B.l)) * Math.max(0, Math.min(r.b, B.b) - Math.max(r.t, B.t));
    const across = r.r > B.l && r.l < B.r;
    return {
      name: name(el),
      ...r,
      covered: onScreen && !(top === el || el.contains(top)) ? (top ? name(top) : '없음') : null,
      overlap: inter,
      gapUp: across && r.b <= (B.t + B.b) / 2 ? B.t - r.b : null,
      gapDown: across && r.t >= (B.t + B.b) / 2 ? r.t - B.b : null,
    };
  });
  return { slide: slide.dataset.hcKind, scrollY: Math.round(scrollY), head: Math.round(head), foot: Math.round(foot), vh: innerHeight, bar: B, items };
}

const { base, stop } = await startPreview(PORT);
const browser = await launch();
let code = 0;
try {
  // ── (가) 맨 위 넘김 화면 ──
  for (const route of ROUTES) {
    for (const [width, height] of SIZES) {
      for (const reduce of [false, true]) {
        const key = `${route} ${width}x${height}${reduce ? ' 움직임 줄이기' : ''}`;
        const { page, context, errors } = await openPage(browser, base + route, { width, height, reduce });
        await page.waitForLoadState('load');
        await page.waitForSelector('.hc[data-ready]');
        // 첫 화면 움직임(글 · 단추가 올라오는 것)이 끝난 뒤 잰다
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1200);
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
        await page.waitForTimeout(300);
        // 저절로 넘기지 않게 멈춤(움직임 줄이기는 처음부터 멈춤)
        await page.evaluate(() => {
          if (document.querySelector('.hc')?.hasAttribute('data-playing')) document.querySelector('[data-hc-toggle]').click();
          document.activeElement?.blur();
          scrollTo(0, 0);
        });
        const n = Number(await page.locator('[data-hc-total]').first().textContent());
        const states = [];
        for (let i = 0; i < n; i += 1) {
          if (i > 0) {
            await page.evaluate(() => {
              document.querySelector('[data-hc-next]').click();
              document.activeElement?.blur();
            });
            await page.waitForTimeout(reduce ? 150 : 800);
          }
          states.push(await page.evaluate(heroState));
        }
        v.hero[key] = { states, errors };
        expect(errors.length === 0, `${key}: 페이지 오류 ${errors.join(' | ')}`);
        expect(states[0]?.slide === 'intro', `${key}: 첫 장면이 intro 가 아님(${states[0]?.slide})`);
        for (const s of states) {
          const at = `${key} 장면 ${s.slide}`;
          expect(s.bar.t >= s.head && s.bar.b <= s.foot, `${at}: 넘김 조절 묶음이 첫 화면(머리 ${s.head} ~ 하단 바 ${s.foot}) 밖 — 묶음 ${s.bar.t}~${s.bar.b}`);
          expect(s.bar.t === states[0].bar.t, `${at}: 묶음 자리가 장면마다 다름(첫 장면 위 ${states[0].bar.t}, 이 장면 ${s.bar.t})`);
          for (const it of s.items) {
            expect(!it.covered, `${at}: ${it.name} 가운데를 누르면 ${it.covered} 가 눌림(가려짐)`);
            expect(it.overlap === 0, `${at}: 넘김 조절 묶음이 ${it.name} 와 ${it.overlap}px² 겹침`);
            if (it.gapUp !== null) expect(it.gapUp >= MIN_GAP, `${at}: 묶음과 위 ${it.name} 사이 ${it.gapUp}px < ${MIN_GAP}px`);
            if (it.gapDown !== null) expect(it.gapDown >= MIN_GAP, `${at}: 묶음과 아래 ${it.name} 사이 ${it.gapDown}px < ${MIN_GAP}px`);
          }
        }
        // 통합 메인 첫 장면: 사진 카드 두 장이 첫 화면에 윗부분이라도 보인다(낮은 화면 320×568 은 카드가 첫 화면 밖이어도 됨 — 총괄 결정 2026-12-15)
        if (route === '/' && height >= 640) {
          const cards = states[0].items.filter((it) => it.name.startsWith('a.ocard'));
          expect(cards.length === 2, `${key}: 첫 장면 사진 카드 ${cards.length}장(2장이어야)`);
          for (const c of cards) expect(c.t < states[0].foot, `${key}: ${c.name} 가 첫 화면 밖(위 끝 ${c.t} ≥ 하단 바 ${states[0].foot})`);
        }
        await context.close();
      }
    }
  }

  // ── (나) 센터 전화 시트가 열린 동안 뒤 화면 ──
  {
    const { page, context } = await openPage(browser, `${base}/`, { width: 360, height: 640 });
    await page.waitForLoadState('load');
    await page.waitForTimeout(800);
    const cdp = await context.newCDPSession(page);
    const y = () => page.evaluate(() => Math.round(scrollY));
    // 손가락 끌기: 터치 점을 위로 300px 옮긴다(touchStart → touchMove 여러 번 → touchEnd)
    const drag = async (x, yy) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: yy }] });
      for (let k = 1; k <= 10; k += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: yy - 30 * k }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(600);
    };
    const jump = async (to) => {
      await page.evaluate((to) => scrollTo({ top: to, behavior: 'instant' }), to);
      await page.waitForTimeout(300);
    };
    const wheel = async (x, yy) => {
      await page.mouse.move(x, yy);
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(400);
    };
    await jump(400);
    // 시험이 굴림을 만들 수 있는지(시트 없이): 휠 · 끌기 모두 scrollY 가 바뀌어야 아래 "그대로" 가 뜻이 있다
    const y0 = await y();
    await wheel(180, 300);
    const yWheel = await y();
    await drag(180, 300);
    const yDrag = await y();
    v.sheet.free = { y0, yWheel, yDrag };
    expect(yWheel > y0, `시트 없이 휠: 뒤 화면이 굴러가지 않음(${y0} → ${yWheel}) — 시험이 굴림을 만들지 못함`);
    expect(yDrag > yWheel, `시트 없이 손가락 끌기: 뒤 화면이 굴러가지 않음(${yWheel} → ${yDrag}) — 시험이 굴림을 만들지 못함`);
    await jump(400);
    const before = await y();
    // 하단 바 단추를 손가락으로 누른다(Playwright click 은 누르기 전에 요소를 화면 가운데로 굴릴 수 있어 탭 좌표로)
    const opener = await page.locator('[data-sheet-open="bottom-sheet-call"]').boundingBox();
    await page.touchscreen.tap(opener.x + opener.width / 2, opener.y + opener.height / 2);
    await page.waitForSelector('#bottom-sheet-call[open]');
    await page.waitForTimeout(300);
    const opened = await y();
    const box = await page.locator('#bottom-sheet-call').boundingBox();
    const inside = [box.x + box.width / 2, box.y + 90];
    const outside = [180, Math.max(40, box.y - 60)];
    const rec = { before, opened, lockClass: await page.evaluate(() => document.documentElement.classList.contains('scroll-lock')) };
    await wheel(...inside);
    rec.wheelInside = await y();
    await wheel(...outside);
    rec.wheelOutside = await y();
    await drag(...inside);
    rec.dragInside = await y();
    await drag(...outside);
    rec.dragOutside = await y();
    // 바깥 끌기가 시트를 닫았으면(바깥 누름) 다시 연다 — 닫기 뒤 자리는 아래에서 따로 본다
    if (!(await page.evaluate(() => document.getElementById('bottom-sheet-call').open))) rec.closedByDrag = true;
    await page.evaluate(() => document.querySelector('#bottom-sheet-call [data-sheet-close]')?.click());
    await page.waitForTimeout(300);
    rec.afterClose = await y();
    rec.unlocked = !(await page.evaluate(() => document.documentElement.classList.contains('scroll-lock')));
    v.sheet.open = rec;
    expect(rec.opened === before, `센터 전화 시트를 열자 뒤 화면 자리가 바뀜(${before} → ${rec.opened})`);
    expect(rec.lockClass, '센터 전화 시트를 열어도 공용 잠금(html.scroll-lock)이 붙지 않음');
    for (const k of ['wheelInside', 'wheelOutside', 'dragInside', 'dragOutside']) {
      expect(rec[k] === before, `센터 전화 시트를 연 채 ${k}: 뒤 화면이 굴러감(scrollY ${before} → ${rec[k]})`);
    }
    expect(rec.afterClose === before, `센터 전화 시트를 닫은 뒤 자리가 다름(${before} → ${rec.afterClose})`);
    expect(rec.unlocked, '센터 전화 시트를 닫아도 잠금이 남음');
    await context.close();
  }

  // ── (다) 설명회 칸 자리 상자 기다림 글 ──
  {
    const box = () =>
      document.querySelector('#events [data-skeleton]')
        ? (() => {
            const el = document.querySelector('#events [data-skeleton]');
            // 보이는 글만(화면 읽기용 .sr-only "설명회 일정을 불러오는 중" 은 처음부터 있음)
            const c = el.cloneNode(true);
            c.querySelectorAll('.sr-only').forEach((x) => x.remove());
            return { text: el.checkVisibility() ? c.textContent.trim() : '', h: Math.round(el.getBoundingClientRect().height) };
          })()
        : { text: null, cards: document.querySelectorAll('#events .events__card').length };
    // 멈춤: 설명회 조회(rest/v1/events)를 풀 때까지 잡아 둔다
    {
      const { page, context } = await openPage(browser, `${base}/`, { width: 360, height: 640 });
      let release;
      const gate = new Promise((r) => (release = r));
      await context.route('**/rest/v1/events?**', async (route) => {
        await gate;
        await route.fallback().catch(() => undefined);
      });
      await page.waitForLoadState('load');
      await page.waitForTimeout(3000);
      await page.evaluate(() => document.getElementById('events').scrollIntoView());
      const t0 = Date.now();
      const at = async (ms) => {
        await page.waitForTimeout(Math.max(0, t0 + ms - Date.now()));
        return page.evaluate(box);
      };
      const r = { s2: await at(2000), s4: await at(4500), s17: await at(17000) };
      release();
      await page.waitForFunction(() => document.querySelectorAll('#events .events__card').length > 0, null, { timeout: 30000 }).catch(() => undefined);
      r.after = await page.evaluate(box);
      v.events.stall = r;
      expect(r.s2.text === '', `설명회 조회 멈춤 2초: 자리 상자에 글이 벌써 보임("${r.s2.text}")`);
      expect(r.s4.text === WAIT_TEXT, `설명회 조회 멈춤 4.5초: 기다림 글이 아님("${r.s4.text}")`);
      expect(r.s17.text === FAIL_TEXT, `설명회 조회 멈춤 17초: 못 읽음 글이 아님("${r.s17.text}")`);
      expect(r.s2.h === 252 && r.s4.h === 252 && r.s17.h === 252, `설명회 자리 상자 높이가 바뀜(${r.s2.h} · ${r.s4.h} · ${r.s17.h}, 252 이어야)`);
      expect(r.after.cards > 0, '설명회 조회를 풀어도 카드로 바뀌지 않음');
      await context.close();
    }
    // 보통 때: 기다림 글이 나오지 않는다(나왔으면 그때까지 걸린 시간을 남긴다)
    {
      const { page, context } = await openPage(browser, `${base}/`, { width: 360, height: 640 });
      await page.waitForLoadState('load');
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        window.__evText = [];
        const root = document.getElementById('events');
        new MutationObserver(() => {
          const el = root.querySelector('[data-skeleton]');
          if (!el) return;
          const c = el.cloneNode(true);
          c.querySelectorAll('.sr-only').forEach((x) => x.remove());
          if (c.textContent.trim()) window.__evText.push(c.textContent.trim());
        }).observe(root, { subtree: true, childList: true, characterData: true });
        root.scrollIntoView();
      });
      await page.waitForFunction(() => document.getElementById('events').dataset.loaded, null, { timeout: 20000 }).catch(() => undefined);
      const r = await page.evaluate(() => ({ loaded: document.getElementById('events').dataset.loaded ?? null, texts: window.__evText, cards: document.querySelectorAll('#events .events__card').length }));
      v.events.normal = r;
      expect(r.loaded === '1' || r.loaded === 'ok', `설명회 보통 조회가 끝나지 않음(data-loaded ${r.loaded})`);
      expect(r.texts.length === 0, `설명회 보통 조회에서 자리 상자 글이 보임(${r.texts.join(' / ')})`);
      await context.close();
    }
  }

  // ── (라) /results/#results 로 열기: 보이는 첫 줄이 머리 아래 다른 #구역과 같은 여백(휴대폰 47~74px, 겹침 점검 6번) ──
  {
    const { page, context } = await openPage(browser, `${base}/results/#results`, { width: 360, height: 640 });
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => {
      const head = document.querySelector('.site-header').getBoundingClientRect().bottom;
      // 구역 안 보이는 글자 중 화면에서 가장 위에 있는 것(읽기 전용 .sr-only 제외)
      const walker = document.createTreeWalker(document.getElementById('results'), NodeFilter.SHOW_TEXT);
      let best = null;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!n.textContent.trim() || el.closest('.sr-only') || !el.checkVisibility()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const b = range.getBoundingClientRect();
        if (b.height && (!best || b.top - head < best.gap)) best = { text: n.textContent.trim().slice(0, 20), gap: Math.round(b.top - head) };
      }
      return best;
    });
    v.anchor = r;
    expect(r && r.gap >= 40 && r.gap <= 80, `/results/#results 360×640: 보이는 첫 줄이 머리 아래 ${r?.gap}px(40~80 이어야, "${r?.text}")`);
    await context.close();
  }
} catch (e) {
  fails.push(`시험 실행 오류: ${e.stack ?? e}`);
} finally {
  await browser.close();
  stop();
}

const out = path.join(ROOT, 'reports', 'ui-overlap');
await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'values.json'), JSON.stringify(v, null, 1));
if (fails.length) {
  console.error(`ui-overlap: 걸린 곳 ${fails.length}건 (단언 ${checks}개, 값 reports/ui-overlap/values.json)`);
  for (const f of fails) console.error(`- ${f}`);
  code = 1;
} else {
  console.log(`ui-overlap: ${checks}/${checks} 통과 (넘김 화면 ${ROUTES.length}곳 × ${SIZES.length}크기 × 움직임 2, 전화 시트 굴림, 설명회 자리 상자)`);
}
process.exit(code);
