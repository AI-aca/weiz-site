/**
 * 화면끼리 같은 요소 검사(ci:local --with-e2e 의 ui-same 단계). 가짜 글 빌드를 미리보기로 띄워 방문자 화면을 360 · 1440 으로 열고,
 * 구역 머리 · 더 보기 단추 · 글 카드 · 칩 · 움직임 유무 · 카드 1장 · 빈 상태 글자가 화면마다 같은지 단언한다(same-rules.mjs).
 * 의도된 차이는 same-rules.mjs INTENDED 에 이유와 함께. 실제 DB 에 닿지 않는다(브라우저 조회는 가짜 자료로 답함).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/same.e2e.mjs        (포트 UI_SAME_PORT, 기본 4492)
 * 출력: 통과면 한 줄, 실패면 다른 곳만 자세히(종료 코드 1). 뽑은 값 전체: reports/ui-same/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FAKE_TABLES } from '../../verify/fake-data.mjs';
import { ROOT, launch, openPage, settle, startPreview, withPosts } from './harness.mjs';
import { chipRowsInPage, sectionsInPage } from './extract.mjs';
import { checkSame } from './same-rules.mjs';

const PORT = Number(process.env.UI_SAME_PORT ?? 4492);
const WIDTHS = [360, 1440];
/** 같은 요소가 나오는 방문자 화면 */
const PAGES = ['/', '/songdo/', '/notices/', '/songdo/notices/', '/songdo/stories/', '/admission/', '/events/', '/results/', '/reserve/', '/privacy/'];
const CHIP_PAGES = ['/notices/', '/songdo/notices/', '/songdo/stories/', '/admission/', '/results/'];

const { base, stop } = await startPreview(PORT);
const browser = await launch();
const v = { pages: {}, chipSelect: {}, single: {}, empty: {}, filterEmpty: {}, emptyLook: {}, boards: {}, evRow: {} };
/** 합격 실적 숫자판 세 곳(통합 메인 · 센터 메인 · /results/ 큰 합계): 칸마다 숫자 · 이름 차례(위 → 아래) */
const BOARD_PAGES = { '/': '#results dl', '/songdo/': '#results dl', '/results/': '[data-res-totals]' };
const boardOrder = (sel) => {
  const dl = document.querySelector(sel);
  if (!dl) return null;
  const cells = [...dl.children].filter((c) => c.getClientRects().length);
  const order = cells.map((c) => {
    const name = c.querySelector('dt')?.getBoundingClientRect();
    const num = c.querySelector('dd')?.getBoundingClientRect();
    return name && num ? (num.top < name.top ? '숫자 위' : '이름 위') : '?';
  });
  return [...new Set(order)].join(',');
};
let code = 0;
try {
  for (const width of WIDTHS) {
    for (const p of PAGES) {
      const { page, context, errors } = await openPage(browser, base + p, { width });
      await settle(page);
      v.pages[`${p}@${width}`] = { path: p, width, sections: await page.evaluate(sectionsInPage), chips: await page.evaluate(chipRowsInPage), errors };
      if (BOARD_PAGES[p]) v.boards[`${p}@${width}`] = await page.evaluate(boardOrder, BOARD_PAGES[p]);
      await context.close();
    }
  }
  // 360 에서 마지막 칩을 고르면 고른 칩이 화면 안
  for (const p of CHIP_PAGES) {
    const { page, context } = await openPage(browser, base + p, { width: 360 });
    await settle(page);
    const ROW = '.plist__filter ul, .scope__list';
    const out = [];
    for (let i = 0; i < (await page.locator(ROW).count()); i += 1) {
      if (!(await page.locator(ROW).nth(i).isVisible())) continue;
      await page.locator(ROW).nth(i).locator('a, button').last().click();
      await page.waitForTimeout(900);
      await page.waitForLoadState('networkidle').catch(() => undefined);
      out.push(
        await page.locator(ROW).nth(i).evaluate((r) => {
          const on = r.querySelector('[aria-current="true"], [aria-current="page"], [aria-pressed="true"]');
          if (!on) return { selected: null, inView: false };
          const a = r.getBoundingClientRect();
          const b = on.getBoundingClientRect();
          return { selected: on.textContent.trim(), inView: b.left >= a.left - 1 && b.right <= Math.min(a.right, window.innerWidth) + 1 };
        }),
      );
      await page.goto(base + p);
      await settle(page);
    }
    v.chipSelect[p] = out;
    await context.close();
  }
  // 카드 줄에 1장(360): 폭을 채움
  const posts = FAKE_TABLES.posts.filter((x) => x.status === 'published');
  const one = (type, match) => {
    const id = posts.find((x) => x.type === type && match(x))?.id;
    return withPosts((x) => x.type !== type || x.id === id);
  };
  for (const [key, url, sel, data] of [
    ['/songdo/#stories', '/songdo/', '#stories', one('story', (x) => x.center_id === 'songdo')],
    ['/songdo/#notice', '/songdo/', '#notice', one('notice', (x) => x.center_id === 'songdo')],
    ['/#admission', '/', '#admission', one('admission', () => true)],
  ]) {
    const { page, context } = await openPage(browser, base + url, { width: 360, data });
    await settle(page);
    // 구역 다시 조회(whenNear)가 끝났는지는 구역의 data-loaded 로 본다 — settle 의 networkidle 창보다 늦게 끝난 회차가 있었음(10회 중 8회째, 빌드 때 4장이 남음)
    const loaded = await page.waitForFunction((s) => document.querySelector(s)?.dataset.loaded, sel, { timeout: 15000 }).then((h) => h.jsonValue(), () => '시간 넘김');
    v.single[key] = await page.evaluate((s) => {
      const list = document.querySelector(`${s} [data-list]`);
      const cards = [...(list?.children ?? [])].filter((c) => c.getClientRects().length);
      return { count: cards.length, card: cards.length === 1 ? Math.round(cards[0].getBoundingClientRect().width) : -1, list: Math.round(list?.clientWidth - parseFloat(getComputedStyle(list).paddingLeft) - parseFloat(getComputedStyle(list).paddingRight)) };
    }, sel);
    v.single[key].loaded = loaded;
    await context.close();
  }
  // 글 0건: 목록 글자("준비 중입니다") · 빈 상자 모양(목록 · 센터 구역 · 설명회 — 어디서나 같은 꼴, 가운데)
  const EMPTY_BOX = 'main [data-status], main .crow-empty, main .board__empty, main .res-empty, main .events__empty';
  for (const [p, list] of [['/notices/', true], ['/songdo/stories/', true], ['/admission/', true], ['/songdo/', false], ['/events/', false]]) {
    for (const width of WIDTHS) {
      const { page, context } = await openPage(browser, base + p, { width, data: { ...withPosts(() => false), events: [] } });
      await settle(page);
      const boxes = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && e.textContent.trim()).map((e) => {
        const cs = getComputedStyle(e);
        return { name: `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`, text: e.textContent.replace(/\s+/g, ' ').trim(), align: cs.textAlign, fs: cs.fontSize, color: cs.color, pad: `${cs.paddingTop} ${cs.paddingLeft}` };
      }), EMPTY_BOX);
      if (list && width === 360) v.empty[p] = boxes[0]?.text ?? null;
      for (const b of boxes) v.emptyLook[`${p} ${b.name}@${width}`] = b;
      await context.close();
    }
  }
  // 칩으로 걸러 0건: 글이 아예 없을 때("준비 중입니다")와 일부러 다른 문구("'○○' 분류의 글이 없습니다." — 총괄 17, docs/03)
  {
    const only = withPosts((x) => x.type !== 'admission' || x.category === '영재학교');
    const { page, context } = await openPage(browser, `${base}/admission/?category=${encodeURIComponent('과학고')}`, { width: 360, data: only });
    await settle(page);
    v.filterEmpty['/admission/?category=과학고'] = await page.evaluate(() => document.querySelector('main [data-status]:not([hidden])')?.textContent.replace(/\s+/g, ' ').trim() ?? null);
    await context.close();
  }
  // 설명회 카드 신청 상태 줄: 긴 마감 문구 카드와 짧은 카드가 한 목록에 — [참석 예약] 단추는 카드마다 오른쪽 끝 같은 자리 · 문구와 같은 줄 묶음(총괄 결정, event-row)
  {
    const [ev231, , , ev234] = FAKE_TABLES.events;
    const evData = {
      // 공지는 두 안내 글만(센터 메인 공지 칸은 최근 3건이라 다른 공지에 밀리지 않게)
      ...withPosts((x) => x.type !== 'notice' || x.event_id === ev231.id || x.event_id === ev234.id),
      events: FAKE_TABLES.events.map((e) =>
        e.id === ev231.id
          ? { ...e, event_at: '2099-12-31T14:00:00.000Z', ends_at: '2100-01-01T01:00:00.000Z', apply_until: '2099-12-30T01:30:00.000Z' } // "12월 30일(수) 10:30 마감"(일정은 해를 넘김)
          : e.id === ev234.id
            ? { ...e, apply_until: '2099-07-09T14:59:00.000Z' } // "7월 9일(목) 마감"
            : e,
      ),
    };
    const EV_LISTS = [
      ['/events/', 'main .events__list'],
      ['/', '#events .events__list'],
      ['/songdo/notices/', 'main ul.plist__list'],
      ['/songdo/', '#notice [data-list]'],
    ];
    for (const width of [320, 360, 1440]) {
      for (const [p, sel] of EV_LISTS) {
        const { page, context } = await openPage(browser, base + p, { width, data: evData });
        await settle(page);
        v.evRow[`${p}@${width}`] = await page.evaluate((s) => {
          const list = document.querySelector(s);
          if (!list) return null;
          return [...list.querySelectorAll('.events__reserve, .pcard__ev-btn')]
            .filter((b) => b.getClientRects().length)
            .map((b) => {
              const row = b.parentElement.getBoundingClientRect();
              const state = b.parentElement.querySelector('.events__state, .pcard__ev-state').getBoundingClientRect();
              const r = b.getBoundingClientRect();
              return {
                text: b.parentElement.querySelector('.events__state, .pcard__ev-state').textContent.replace(/\s+/g, ' ').trim(),
                right: Math.round(row.right - r.right),
                sameLine: r.top < state.bottom && r.bottom > state.top,
                h: Math.round(r.height),
              };
            });
        }, sel);
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  stop();
}

const out = path.join(ROOT, 'reports', 'ui-same');
await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'values.json'), JSON.stringify(v, null, 1));
const pageErrors = Object.entries(v.pages).flatMap(([k, p]) => p.errors.map((e) => `페이지 오류: ${k} ${e}`));
const { fails, checks } = checkSame(v);
const all = [...pageErrors, ...fails];
if (all.length) {
  console.error(`ui-same: 화면끼리 다른 곳 ${all.length}건 (단언 ${checks}개, 값 reports/ui-same/values.json)`);
  for (const f of all) console.error(`- ${f}`);
  code = 1;
} else {
  console.log(`ui-same: ${checks}/${checks} 통과 (화면 ${PAGES.length}개 × 폭 ${WIDTHS.join('·')}, 숫자판 3곳, 칩 ${CHIP_PAGES.length} · 카드 1장 3 · 빈 상태 3 · 빈 상자 ${Object.keys(v.emptyLook).length} · 설명회 신청 줄 ${Object.keys(v.evRow).length})`);
}
process.exit(code);
