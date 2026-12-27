/**
 * 화면끼리 같은 요소 검사(ci:local --with-e2e 의 ui-same 단계). 가짜 글 빌드를 미리보기로 띄워 방문자 화면을 360 · 1440 으로 열고,
 * 구역 머리 · 더 보기 단추 · 글 카드 · 칩 · 움직임 유무 · 카드 1장 · 빈 상태 글자가 화면마다 같은지 단언한다(same-rules.mjs).
 * 카드 줄 구역은 768 · 1024 · 1280 · 1440 에서 왼쪽부터 채우는지도 잰다(원장님 지시 2026-12-16, same-rules.mjs leftFill).
 * 의도된 차이는 same-rules.mjs INTENDED 에 이유와 함께. 실제 DB 에 닿지 않는다(브라우저 조회는 가짜 자료로 답함).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/same.e2e.mjs        (포트 UI_SAME_PORT, 기본 4492)
 * 출력: 통과면 한 줄, 실패면 다른 곳만 자세히(종료 코드 1). 뽑은 값 전체: reports/ui-same/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EV_BARE, EV_OPEN, FAKE_TABLES } from '../../verify/fake-data.mjs';
import { ROOT, launch, openPage, settle, startPreview, withPosts } from './harness.mjs';
import { idle } from '../lib/stall-safe.mjs';
import { chipRowsInPage, sectionsInPage } from './extract.mjs';
import { ACTION_LOOK, CARD_ROWS, ROW_COLUMNS_1440, checkSame, twins } from './same-rules.mjs';

const PORT = Number(process.env.UI_SAME_PORT ?? 4492);
const WIDTHS = [360, 1440];
/** 같은 요소가 나오는 방문자 화면 */
const PAGES = ['/', '/songdo/', '/notices/', '/songdo/notices/', '/songdo/stories/', '/admission/', '/events/', '/results/', '/reserve/', '/privacy/'];
const CHIP_PAGES = ['/notices/', '/songdo/notices/', '/songdo/stories/', '/admission/', '/results/'];
/** 같은 글자 행동 단추가 나오는 쪽: 통합 · 센터 첫 화면, 일정 목록 · 상세, 일정 안내 글(상자 · 아래 상자), 공지 목록 카드, 틀 예약 상자 · 글 화면 아래 한 줄 */
const ACTION_PAGES = ['/', '/songdo/', '/events/', `/events/${EV_OPEN}/`, '/songdo/notices/231/', '/songdo/notices/', '/songdo/notices/211/', '/songdo/stories/101/', '/admission/302/'];
const ACTION_LABELS = Object.keys(ACTION_LOOK);
/** 통합 머리 메뉴 지금 쪽 표시를 보는 쪽(하위 쪽 포함) */
const NAV_PAGES = ['/', '/results/', '/events/', `/events/${EV_OPEN}/`, '/admission/', '/admission/302/', '/reserve/'];

const { base, stop } = await startPreview(PORT);
const browser = await launch();
const v = { pages: {}, chipSelect: {}, single: {}, leftFill: {}, empty: {}, filterEmpty: {}, emptyLook: {}, boards: {}, evRow: {}, lazy: {}, formOrder: {} };
/** 예약 양식 세 입구(같은 BookingForm — 글 속 예약 창은 /reserve/ 양식을 복사해 종류 · 센터 · 설명회 칸만 숨긴다, posts/reserve.ts) */
const FORM_PAGES = { '/': '#reserve [data-booking-form]', '/songdo/': '#reserve [data-booking-form]', '/reserve/': '[data-booking-form]' };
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
  // 예약 양식 칸 차례: 세 입구 × 종류 3 × 360 · 1440 — 보이는 칸 이름 차례(최종 점검 2부 A 감점 1: 설명회 칸이 센터 칸 위에 있었다)
  for (const width of WIDTHS) {
    for (const [p, sel] of Object.entries(FORM_PAGES)) {
      const { page, context } = await openPage(browser, base + p, { width });
      await page.waitForLoadState('load');
      for (const kind of ['test', 'consult', 'event']) {
        await page.locator(`${sel} [name="kind"]`).selectOption(kind);
        v.formOrder[`${p} ${kind}@${width}`] = await page.evaluate(
          (s) => [...new Set([...document.querySelector(s).querySelectorAll('[name]')].filter((e) => e.getClientRects().length && e.name !== 'website').map((e) => e.name))].join(','),
          sel,
        );
      }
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
      await idle(page).catch(() => undefined);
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
    ['/songdo/#notice', '/songdo/', '#notice', { ...one('notice', (x) => x.center_id === 'songdo'), events: [] }],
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
  // 카드 왼쪽부터(원장님 지시 2026-12-16): 카드 줄 구역을 768 · 1024 · 1280 · 1440 에서, 줄 끝에 남는 장 수(3 + 1 · 3 + 2 · 2 + 1)와
  // 1 · 2장뿐인 장면까지 — 첫 줄 · 마지막 줄 첫 카드의 왼쪽 끝이 줄 왼쪽(same-rules.mjs leftFill)
  {
    /** type 글 중 match 에 맞는 것을 n 건만 남긴 자료(다른 종류 글은 그대로) */
    const keep = (data, type, match, n) => {
      const ids = new Set(posts.filter((x) => x.type === type && match(x)).slice(0, n).map((x) => x.id));
      return { ...data, posts: data.posts.filter((x) => x.type !== type || ids.has(x.id)) };
    };
    const mine = (x) => x.center_id === 'songdo';
    const notice = (x) => x.center_id === 'songdo' || x.center_id === null;
    /** 안내 글 없는 일정(카드 한 장이 더 생김)을 뺀 자료 — 장 수를 맞춰 세려고 */
    const noBare = { ...FAKE_TABLES, events: FAKE_TABLES.events.filter((e) => e.id !== EV_BARE) };
    const LEFT_FILL = [
      ['/', '기본(설명회 3 · 입시정보 4)', FAKE_TABLES],
      ['/', '설명회 1 · 입시정보 2', { ...keep(FAKE_TABLES, 'admission', () => true, 2), events: FAKE_TABLES.events.slice(0, 1) }],
      ['/songdo/', '이야기 5 · 공지 1', keep(keep(noBare, 'story', mine, 5), 'notice', notice, 1)],
      ['/songdo/', '이야기 1 · 공지 2', keep(keep(noBare, 'story', mine, 1), 'notice', notice, 2)],
    ];
    for (const [url, scene, data] of LEFT_FILL) {
      for (const width of [768, 1024, 1280, 1440]) {
        const { page, context } = await openPage(browser, base + url, { width, data });
        await settle(page);
        const ids = CARD_ROWS.filter((k) => k.startsWith(`${url}#`)).map((k) => k.split('#')[1]);
        for (const id of ids) await page.waitForFunction((s) => document.getElementById(s)?.dataset.loaded, id, { timeout: 15000 }).catch(() => undefined);
        const sections = await page.evaluate(sectionsInPage);
        v.leftFill[`${url} ${scene}@${width}`] = sections
          .filter((x) => x.shown && ids.includes(x.id))
          .flatMap((x) => (x.cards ?? []).filter((g) => ROW_COLUMNS_1440[g.name]).map((g) => ({ section: `#${x.id}`, name: g.name, layout: g.layout, lineCounts: g.lineCounts, firstLineInset: g.firstLineInset, lastLineShift: g.lastLineShift, lastLineWidthDelta: g.lastLineWidthDelta })));
        await context.close();
      }
    }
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
            : e.id === EV_BARE
              ? { ...e, apply_until: '2099-07-09T14:59:00.000Z' } // 안내 글 없는 일정 카드도 같은 짧은 문구로
              : e,
      ),
    };
    // 해가 다른 마감 두 건(시각 없음 · 있음) — 연도가 붙어 길다(채점 #147 재작업 1: 320 · 340 · 360 가로 넘김 줄에서 날짜 덩어리 안이 끊겼다)
    const evYear = {
      ...evData,
      events: FAKE_TABLES.events.map((e) =>
        e.id === ev231.id
          ? { ...e, event_at: '2100-01-05T05:00:00.000Z', ends_at: '2100-01-05T07:00:00.000Z', apply_until: '2099-12-30T14:59:00.000Z' } // "2099년 12월 30일(수) 마감"
          : e.id === ev234.id
            ? { ...e, event_at: '2100-01-08T05:00:00.000Z', apply_until: '2099-12-29T01:30:00.000Z' } // "2099년 12월 29일(화) 10:30 마감"
            : e,
      ),
    };
    const EV_LISTS = [
      ['/events/', 'main .events__list'],
      ['/', '#events .events__list'],
      ['/songdo/notices/', 'main ul.plist__list'],
      ['/songdo/', '#notice [data-list]'],
    ];
    for (const [set, data] of [['', evData], [' 해 넘김', evYear]]) for (const width of [320, 340, 360, 393, 414, 1440]) {
      for (const [p, sel] of EV_LISTS) {
        const { page, context } = await openPage(browser, base + p, { width, data });
        await settle(page);
        v.evRow[`${p}@${width}${set}`] = await page.evaluate((s) => {
          /** 화면에 보이는 줄마다의 글자(Range 로 글자마다 줄 위치를 잼). U+2060 은 빼고 빈칸은 보통 빈칸으로 */
          const linesOf = (el) => {
            const lines = [];
            let cur = null;
            let top = null;
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              for (let i = 0; i < n.data.length; i += 1) {
                const range = document.createRange();
                range.setStart(n, i);
                range.setEnd(n, i + 1);
                const box = [...range.getClientRects()].find((x) => x.width > 0);
                if (!box) {
                  if (cur !== null) cur += n.data[i];
                  continue;
                }
                if (top === null || Math.abs(box.top - top) > 4) {
                  if (cur !== null) lines.push(cur);
                  cur = n.data[i];
                  top = box.top;
                } else cur += n.data[i];
              }
            }
            if (cur !== null) lines.push(cur);
            return lines.map((l) => l.replace(/\u2060/g, '').replace(/\s+/g, ' ').trim());
          };
          const list = document.querySelector(s);
          if (!list) return null;
          return [...list.querySelectorAll('.events__reserve, .pcard__ev-btn')]
            .filter((b) => b.getClientRects().length)
            .map((b) => {
              const row = b.parentElement.getBoundingClientRect();
              const stateEl = b.parentElement.querySelector('.events__state, .pcard__ev-state');
              const state = stateEl.getBoundingClientRect();
              // 공지 카드: 상태 글은 요약 자리에 겹쳐 놓이므로 제목 아래 끝과의 사이(음수면 겹침)
              const title = b.closest('li')?.querySelector('.pcard__title');
              const r = b.getBoundingClientRect();
              return {
                text: b.parentElement.querySelector('.events__state, .pcard__ev-state').textContent.replace(/\s+/g, ' ').trim(),
                right: Math.round(row.right - r.right),
                sameLine: r.top < state.bottom && r.bottom > state.top,
                h: Math.round(r.height),
                w: Math.round(r.width),
                // 카드 아랫선 · 카드 아랫선에서 단추 아랫선까지(단추를 글 아래로 내린 카드가 옆 카드와 어긋나지 않는지)
                cardEnd: Math.round((b.closest('li') ?? b.parentElement).getBoundingClientRect().bottom),
                foot: Math.round((b.closest('li') ?? b.parentElement).getBoundingClientRect().bottom - r.bottom),
                // 말줄임 · 잘림 없음(총괄 결정 #147: 상태 글은 어느 폭에서도 다 보인다)
                clipped: stateEl.scrollHeight > stateEl.clientHeight + 1 || stateEl.scrollWidth > stateEl.clientWidth + 1,
                titleGap: title ? Math.round(state.top - title.getBoundingClientRect().bottom) : null,
                // 끊긴 자리(줄마다 글자) — 날짜 덩어리 · "마감" 이 줄 경계에서 갈리지 않는지(same-rules.mjs)
                lines: linesOf(stateEl),
              };
            });
        }, sel);
        await context.close();
      }
    }
  }
  // 늦게 읽는 구역(src/lib/lazy-data.ts whenNear, 채점 #145 B-1 · B-2 · D-1): 조회 끝 표시 data-loaded 를 본다
  {
    const DEADLINE = 15_000; // lazy-data.ts LAZY_DEADLINE_MS
    /** 화면 안 · 위아래 400px 안에 보이는 조회 구역 중 data-loaded 없는 것 */
    const nearPending = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('[data-lazy]')]
          .filter((e) => e.getClientRects().length)
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.bottom > -400 && b.top < innerHeight + 400 && !e.dataset.loaded;
          })
          .map((e) => e.id || e.className.split(' ')[0]),
      );
    const waitLoaded = (page, ms) =>
      page.waitForFunction(() => ![...document.querySelectorAll('[data-lazy]')].some((e) => {
        if (!e.getClientRects().length || e.dataset.loaded) return false;
        const b = e.getBoundingClientRect();
        return b.bottom > -400 && b.top < innerHeight + 400;
      }), null, { timeout: ms }).catch(() => undefined);
    const loadedOf = (page, ids) => page.evaluate((xs) => Object.fromEntries(xs.map((id) => [id, document.getElementById(id)?.dataset.loaded ?? null])), ids);
    // (가) #구역 주소로 열기: 그 자리에서 보이는 조회 구역은 굴리지 않아도 읽힌다
    for (const [url, width] of [['/#events', 360], ['/#events', 1440], ['/songdo/#stories', 360], ['/songdo/#map', 1440]]) {
      const { page, context } = await openPage(browser, base + url, { width });
      await waitLoaded(page, DEADLINE + 3000);
      v.lazy[`#구역 열기 ${url}@${width}`] = { pending: await nearPending(page) };
      await context.close();
    }
    // (나) 첫 화면이 끝나기 전에 천천히 굴려 지나친 구역도 첫 화면 뒤에 읽는다(예전 whenNear 는 첫 화면 뒤에야 지켜봐서 못 읽음)
    {
      const { page, context } = await openPage(browser, `${base}/songdo/`, { width: 360 });
      await page.evaluate(async () => {
        const end = document.documentElement.scrollHeight;
        for (let y = 0; y <= end; y += 300) {
          scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 30));
        }
        scrollTo(0, end);
      });
      await page.waitForTimeout(DEADLINE / 2);
      v.lazy['천천히 지나간 구역 /songdo/@360'] = { passed: await loadedOf(page, ['stories', 'notice']) };
      await context.close();
    }
    // (다) 한 번에 맨 아래로 뛰기: 그 자리 구역은 읽고, 위로 올라가면 화면에 들어오기 전에 읽고, 늦게 바뀌어도 보던 화면이 튀지 않는다
    for (const width of [360, 1440]) {
      const { page, context } = await openPage(browser, `${base}/`, { width });
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await waitLoaded(page, DEADLINE + 3000);
      const atBottom = await nearPending(page);
      const up = await page.evaluate(async () => {
        let shift = 0;
        let other = 0;
        const seen = [];
        for (let y = scrollY; y > 0; y -= 250) {
          scrollTo(0, y);
          // 화면 가운데 요소의 위치를 잠깐 뒤 다시 잰다. 기준(#145 B-1 다): 화면 밖 위쪽 조회 구역이 늦게 읽혀도 보던 화면이 튀지 않는다 —
          // 그 걸음 사이에 화면 밖 위쪽 구역의 data-loaded 가 바뀐 경우만 잰다(보고 있는 구역이 커지는 것, content-visibility 자리 높이 720px 가
          // 실제 높이로 바뀌는 것은 조회와 상관없어 여기서 재지 않고 other 에 기록만)
          const above = () => [...document.querySelectorAll('[data-lazy]')].filter((e) => e.getBoundingClientRect().bottom <= 0).map((e) => `${e.id}:${e.dataset.loaded ?? ''}`).join(' ');
          const inView = () => [...document.querySelectorAll('[data-lazy]')].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.bottom > 0 && r.top < innerHeight;
          }).map((e) => `${e.id}:${e.dataset.loaded ?? ''}`).join(' ');
          const wasAbove = above();
          const was = inView();
          const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
          const before = el?.getBoundingClientRect().top ?? 0;
          await new Promise((r) => setTimeout(r, 120));
          const after = el?.isConnected ? el.getBoundingClientRect().top : before;
          const d = Math.abs(after - before);
          if (inView() === was && above() !== wasAbove) shift = Math.max(shift, d);
          else other = Math.max(other, d);
          // 기록만: 화면 안에 자리 상자(빌드 때 목록 없음 — 통합 설명회)가 잠깐 보였나(끝까지 남는지는 left 가 본다)
          for (const s of document.querySelectorAll('.events__skel')) {
            const b = s.getBoundingClientRect();
            if (s.getClientRects().length && b.bottom > 0 && b.top < innerHeight) seen.push(Math.round(y));
          }
        }
        return { shift: Math.round(shift), other: Math.round(other), skelInView: seen };
      });
      await waitLoaded(page, DEADLINE);
      const left = await page.evaluate(() => [...document.querySelectorAll('[data-lazy]')].filter((e) => e.getClientRects().length && !e.dataset.loaded).map((e) => e.id));
      v.lazy[`한 번에 뛰기 /@${width}`] = { atBottom, ...up, left };
      await context.close();
    }
    // (라) 조회 요청이 막힘: 빌드 때 카드가 남고, 정해진 시간(LAZY_DEADLINE_MS) 안에 data-loaded 에 이유가 붙는다
    {
      const { page, context } = await openPage(browser, `${base}/songdo/`, { width: 360, block: true });
      const cards = () => page.evaluate(() => Object.fromEntries(['stories', 'notice'].map((id) => [id, document.querySelectorAll(`#${id} [data-list] > *`).length])));
      const before = await cards();
      const t = Date.now();
      await page.evaluate(async () => {
        for (const id of ['results', 'stories', 'notice']) {
          document.getElementById(id)?.scrollIntoView();
          await new Promise((r) => setTimeout(r, 100));
        }
      });
      await page.waitForFunction(() => ['results', 'stories', 'notice'].every((id) => document.getElementById(id)?.dataset.loaded), null, { timeout: DEADLINE + 5000 }).catch(() => undefined);
      v.lazy['요청 막힘 /songdo/@360'] = { loaded: await loadedOf(page, ['results', 'stories', 'notice']), ms: Date.now() - t, before, after: await cards(), deadline: DEADLINE + 5000 };
      await context.close();
    }
  }
  // 같은 글자 행동 단추(화면 통일 가1 · A-2, same-rules.mjs ACTION_LOOK): [참석 예약] · [진단 테스트 예약] 이 나오는 쪽마다 바탕 · 높이 · 글자 · 끝 →
  v.actions = [];
  for (const width of WIDTHS) {
    for (const p of ACTION_PAGES) {
      const { page, context } = await openPage(browser, base + p, { width });
      await settle(page);
      await page.waitForFunction(() => !document.querySelector('[data-event-detail][data-mode="static"]') || document.querySelector('[data-event-detail]').dataset.evReady, null, { timeout: 10_000 }).catch(() => undefined);
      const found = await page.evaluate((labels) => {
        const norm = (t) => t.replace(/\s+/g, ' ').trim();
        return [...document.querySelectorAll('main a, main button')]
          .filter((e) => e.getClientRects().length && !e.closest('[hidden]'))
          .map((e) => {
            const full = norm(e.textContent ?? '');
            const text = norm(full.replace(/→\s*$/, ''));
            if (!labels.includes(text)) return null;
            const cs = getComputedStyle(e);
            const where = e.closest('.hero') ? 'hero' : e.closest('.events__card, .pcard') ? 'card' : 'body';
            return { text, arrow: /→\s*$/.test(full), bg: cs.backgroundColor, h: Math.round(e.getBoundingClientRect().height), fs: parseFloat(cs.fontSize), fw: Number(cs.fontWeight), where };
          })
          .filter(Boolean);
      }, ACTION_LABELS);
      for (const a of found) v.actions.push({ page: p, width, ...a });
      await context.close();
    }
  }
  // 통합 머리 메뉴 지금 쪽 표시(화면 통일 D, same-rules.mjs checkNavNow): PC 메뉴 링크마다 aria-current · 색 · 굵기, 센터 머리 금색(--c-accent)
  v.navNow = {};
  for (const p of NAV_PAGES) {
    const { page, context } = await openPage(browser, base + p, { width: 1440 });
    v.navNow[`${p}@1440`] = await page.evaluate((path) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--c-accent)';
      document.body.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      const links = [...document.querySelectorAll('.site-header__desk a')].map((a) => {
        const cs = getComputedStyle(a);
        return { href: a.getAttribute('href') ?? '', current: a.getAttribute('aria-current'), color: cs.color, fw: Number(cs.fontWeight) };
      });
      return { path, links, accent };
    }, p);
    await context.close();
  }
  // 짝이 되는 요소(화면 맞대 보기 2026-12-25, same-rules.mjs twins)
  {
    const list = twins(EV_BARE);
    const got = {};
    // 세 쪽씩 함께 연다(값만 읽으므로 서로 영향 없음)
    const jobs = WIDTHS.flatMap((width) => [...new Set(list.flatMap((t) => t.at.map(([x]) => x)))].map((p) => ({ width, p })));
    const measure = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { width, p } = job;
        const { page, context } = await openPage(browser, base + p, { width });
        await settle(page);
        // 화면 밖 구역도 실제 크기로 재게 한다(content-visibility: auto 자리 높이를 재지 않게)
        await page.addStyleTag({ content: '* { content-visibility: visible !important; }' });
        const want = list.flatMap((t) => t.at.filter(([x]) => x === p).map(([, sel]) => ({ sel, hidden: Boolean(t.hidden) })));
        const values = await page.evaluate((items) => items.map(({ sel, hidden }) => {
          const px = (x) => Math.round(parseFloat(x) * 10) / 10 || 0;
          const shown = (e) => e.getClientRects().length > 0;
          const all = [...document.querySelectorAll(sel)].filter((e) => hidden || shown(e));
          const el = all[0];
          if (!el) return null;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          let next = el.nextElementSibling;
          while (next && !shown(next)) next = next.nextElementSibling;
          const tops = all.map((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            return range.getBoundingClientRect().top;
          });
          return {
            h: Math.round(r.height), w: Math.round(r.width), x: Math.round(r.left),
            radius: px(cs.borderTopLeftRadius), fs: px(cs.fontSize), fw: cs.fontWeight, lh: cs.lineHeight,
            pad: `${px(cs.paddingTop)} ${px(cs.paddingLeft)}`, pt: px(cs.paddingTop), pb: px(cs.paddingBottom), gap: px(cs.columnGap),
            below: next ? Math.round(next.getBoundingClientRect().top - r.bottom) : null,
            topSpread: Math.round(Math.max(...tops) - Math.min(...tops)),
          };
        }), want);
        want.forEach(({ sel }, i) => {
          got[`${p} ${sel}@${width}`] = values[i];
        });
        await context.close();
      }
    };
    await Promise.all([measure(), measure(), measure()]);
    v.twins = { list, got, widths: WIDTHS };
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
  console.log(`ui-same: ${checks}/${checks} 통과 (화면 ${PAGES.length}개 × 폭 ${WIDTHS.join('·')}, 숫자판 3곳, 칩 ${CHIP_PAGES.length} · 카드 1장 3 · 왼쪽부터 ${Object.keys(v.leftFill).length} · 빈 상태 3 · 빈 상자 ${Object.keys(v.emptyLook).length} · 설명회 신청 줄 ${Object.keys(v.evRow).length} · 짝 요소 ${v.twins.list.length})`);
}
process.exit(code);
