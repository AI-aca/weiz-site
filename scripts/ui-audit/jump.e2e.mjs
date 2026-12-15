/**
 * 구역 이동 자리 시험(ci:local --with-e2e 의 ui-jump 단계, CI e2e-posts 갈래). 최종 점검 1부 "꼭 고칠 것 1"(2026-12-16):
 * 통합 메인 · 센터 메인을 중간까지 내린 뒤 #구역 링크를 누르면 그리기 미룸 칸(content-visibility: auto)의 어림 높이 때문에
 * #reserve 를 수백 px 지나치거나 칩 띠 구역 제목이 머리 밑에 깔렸다(src/lib/section-jump.ts).
 *
 * 쪽을 새로 열고(가짜 글 빌드, 실제 DB 에 닿지 않음) 시작 위치까지 내린 뒤 단추를 눌러, 움직임이 멎으면 잰다.
 *   - 폭 320 · 360 · 768 · 1440(높이 휴대폰 780 · 태블릿 1024 · PC 900)
 *   - 예약 단추(하단 바 "예약하기" · 머리 "상담 예약"): 통합 메인 · 송도 × 시작 0 · 1500 · 3000 · 5000 · 맨 아래(360 · 768, 320 · 1440 은 3000 · 맨 아래)
 *   - 센터 칩 띠 6개 · 통합 메뉴 구역 링크(센터 찾기 · 입학 절차): 시작 1500(360 은 5000 도)
 *   - 다른 쪽에서 해시 주소로 들어옴: /#reserve · /songdo/#reserve
 *   - 움직임 줄이기: 360 · 시작 3000 · 하단 바(통합 · 송도) · 칩 "공지사항"
 * 합격(총괄 결정 2026-12-16): 구역 위 끝이 고정 머리(센터는 칩 띠 포함) 아래 −4 ~ +24px(쪽 끝이라 더 못 내려가면 그 자리),
 *   라벨 · 제목(h2)이 머리 밑에 깔리지 않고 하단 바 위까지 통째로 보임, 머리 아래 끝에 걸쳐 반쯤 잘린 글 줄 없음.
 *   주소 해시는 누른 구역(기록 · 초점은 브라우저 기본 그대로 — 이 시험은 해시만 본다).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/jump.e2e.mjs            (포트 UI_JUMP_PORT, 기본 4496)
 *       node scripts/ui-audit/jump.e2e.mjs --full     (칩 · 메뉴도 시작 위치 5곳 전부 — 보고서 표용, 느림)
 * 출력: 통과면 한 줄, 실패면 걸린 곳만(종료 코드 1). 잰 값 전체: reports/ui-jump/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, launch, openPage, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_JUMP_PORT ?? 4496);
const FULL = process.argv.includes('--full');
const WIDTHS = [320, 360, 768, 1440];
const heightOf = (w) => (w < 768 ? 780 : w < 1024 ? 1024 : 900);
const STARTS = [0, 1500, 3000, 5000, 'end'];
/** 시험 시간(쪽 한 번 ≈ 3초)을 줄이려고 기본은 고르게 덜어 낸다. 점검 1부에서 걸린 폭(360 · 768)의 예약 단추는 시작 위치 전부 */
const reserveStarts = (w) => (FULL || w === 360 || w === 768 ? STARTS : [3000, 'end']);
const sideStarts = (w) => (FULL ? STARTS : w === 360 ? [1500, 5000] : [1500]);
const CHIPS = ['about', 'program', 'roadmap', 'stories', 'notice', 'map'];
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

const { base, stop } = await startPreview(PORT);
const browser = await launch();
let code = 0;
try {
  for (const reduce of [false, true]) {
    for (const width of reduce ? [360] : WIDTHS) {
      const { page, context } = await openPage(browser, 'about:blank', { width, height: heightOf(width), reduce });
      for (const route of ['/', '/songdo/']) {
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
