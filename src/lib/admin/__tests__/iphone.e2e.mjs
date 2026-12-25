/**
 * 센터 직원의 휴대폰(웹킷 걷기 2026-12-26) — 화면 키보드 · 홈 막대에 가리는 단추, 자판으로 옮길 때 아래 고정 줄 밑에 숨는 초점, 고르는 칸 모양.
 * 가짜 응답, 실제 DB · AI 없음. admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=아이폰.
 * 아이폰은 키보드가 올라와도 innerHeight 가 그대로이고 보이는 영역(visualViewport)만 줄어든다 — 그 값을 흉내 낸다. 홈 막대는 크롬의 안전 영역 흉내로 잰다.
 */
import assert from 'node:assert/strict';
import { MANAGER, mock } from './mock.mjs';
import { ACCOUNTS, ROLES, SCREENS, tables } from '../../../../scripts/admin-audit/screens.mjs';

const KEYS = 336;
const HOME = 34;
const fakeKeyboard = () => {
  const target = new EventTarget();
  const vv = { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 };
  for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) vv[k] = target[k].bind(target);
  Object.defineProperty(window, 'visualViewport', { get: () => vv, configurable: true });
  window.__kb = (px) => {
    vv.height = innerHeight - px;
    target.dispatchEvent(new Event('resize'));
  };
};

export async function iphoneScenarios({ scenario, newPage, ref, base }) {
  /** 화면 점검 목록(scripts/admin-audit/screens.mjs)의 장면을 휴대폰 폭으로 연다 */
  const scene = async (key, width, init) => {
    const s = SCREENS.find((x) => x.key === key);
    assert.ok(s, `${key}: 장면 목록에 없음(시험 고장)`);
    const page = await newPage(width);
    const t = tables();
    if (s.centers) t.centers = structuredClone(s.centers);
    if (s.tables) s.tables(t);
    await mock(page, ref, { admin: ROLES[s.roles.at(-1)], tables: t, functions: s.functions ?? ACCOUNTS });
    if (init) await page.addInitScript(init);
    await page.goto(base + s.path);
    await page.locator(s.ready).first().waitFor();
    if (s.open) await s.open(page);
    return page;
  };
  const twoFrames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  /** 맨 위 창을 끝까지 굴린 뒤 마지막 단추의 아래 끝 */
  const dialogEnd = (page) =>
    page.evaluate(() => {
      const d = [...document.querySelectorAll('dialog[open]')].at(-1);
      d.scrollTop = d.scrollHeight;
      const last = [...d.querySelectorAll('button')].filter((b) => b.checkVisibility()).at(-1);
      return { name: last.textContent.trim(), bottom: Math.round(last.getBoundingClientRect().bottom) };
    });

  for (const [key, name] of [['make-from', '자료로 만들기'], ['review-post', '확인 대기 글']]) {
    await scenario(`아이폰 ① 390px ${name}: 키보드가 올라와도 아래 단추 줄이 보인다`, async () => {
      const page = await scene(key, 390, fakeKeyboard);
      await page.evaluate((px) => window.__kb(px), KEYS);
      await twoFrames(page);
      const box = await page.locator('[data-post-actions]').boundingBox();
      const limit = page.viewportSize().height - KEYS;
      assert.ok(box.y + box.height <= limit + 1, `단추 줄 아래 끝 ${Math.round(box.y + box.height)} 이 키보드(${limit} 부터)에 가림`);
    });
  }

  await scenario('아이폰 ① 390px 자료로 만들기: 키보드가 올라온 채 메모 칸의 첫 줄이 단추 줄 위에 보인다', async () => {
    const page = await scene('make-from', 390, fakeKeyboard);
    const memo = page.locator('[data-mf-memo]');
    await memo.focus();
    await page.evaluate((px) => window.__kb(px), KEYS);
    await twoFrames(page);
    const [field, bar] = [await memo.boundingBox(), await page.locator('[data-post-actions]').boundingBox()];
    assert.ok(field.y >= 0 && field.y + 48 <= bar.y, `메모 칸 위 끝 ${Math.round(field.y)} · 단추 줄 위 끝 ${Math.round(bar.y)}`);
  });

  for (const [key, name] of [['inquiry-create', '새 예약 직접 넣기'], ['result-new', '합격 실적 한 건 넣기']]) {
    await scenario(`아이폰 ② 390px ${name} 창: 끝까지 굴리면 마지막 단추가 키보드 위에 있다`, async () => {
      const page = await scene(key, 390, fakeKeyboard);
      await page.evaluate((px) => window.__kb(px), KEYS);
      const end = await dialogEnd(page);
      const limit = page.viewportSize().height - KEYS;
      assert.ok(end.bottom <= limit, `[${end.name}] 아래 끝 ${end.bottom} > ${limit}`);
    });
  }

  await scenario('아이폰 ② 390px 창: 끝까지 굴리면 마지막 단추가 홈 막대 위에 여백을 두고 있다', async () => {
    const page = await scene('result-new', 390);
    const before = await dialogEnd(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: HOME } });
    await twoFrames(page);
    const end = await dialogEnd(page);
    assert.ok(before.bottom - end.bottom >= HOME - 1, `홈 막대가 있어도 [${end.name}] 자리가 그대로(${before.bottom} → ${end.bottom})`);
  });

  await scenario('아이폰 ③ 390px 저장 알림: 키보드가 올라와 있어도 보인다', async () => {
    const page = await scene('center-saved', 390, fakeKeyboard);
    await page.evaluate((px) => window.__kb(px), KEYS);
    const box = await page.locator('.adm-toast').boundingBox();
    const limit = page.viewportSize().height - KEYS;
    assert.ok(box && box.y + box.height <= limit, `알림 아래 끝 ${Math.round(box.y + box.height)} > ${limit}`);
  });

  for (const key of ['write', 'write-notice']) {
    await scenario(`아이폰 ④ 390px ${key}: Tab 으로 간 단추 · 칸이 아래 고정 줄 밑에 숨지 않는다`, async () => {
      const page = await scene(key, 390);
      const hidden = [];
      let stops = 0;
      for (let i = 0; i < 60; i += 1) {
        await page.keyboard.press('Tab');
        await twoFrames(page);
        const at = await page.evaluate(() => {
          const e = document.activeElement;
          const bar = document.querySelector('.adm-post-actions').getBoundingClientRect();
          if (!e || e === document.body) return null;
          if (e.closest('.adm-post-actions')) return 'bar';
          const r = e.getBoundingClientRect();
          return { name: (e.getAttribute('aria-label') ?? e.innerText ?? e.id).trim().slice(0, 20), under: r.height < 200 && r.height > 1 && r.bottom > bar.top + 1 && r.top < bar.bottom };
        });
        if (at === 'bar') break;
        if (!at) continue;
        stops += 1;
        if (at.under) hidden.push(at.name);
      }
      assert.ok(stops > 8, `멈춘 곳 ${stops}(시험 고장)`);
      assert.deepEqual(hidden, [], '고정 줄 밑에 숨은 초점');
    });
  }

  await scenario('아이폰 ⑤ 390px 고르는 칸: 브라우저 모양을 끄고 적는 칸과 같은 바탕에 화살표를 그린다(사파리는 회색으로 덮음)', async () => {
    const page = await scene('notices', 390);
    const look = await page.locator('main select.adm-input:visible').first().evaluate((e) => {
      const s = getComputedStyle(e);
      return { appearance: s.appearance, arrow: s.backgroundImage.startsWith('url('), color: s.backgroundColor, input: getComputedStyle(document.querySelector('main input.adm-input')).backgroundColor };
    });
    assert.equal(look.appearance, 'none');
    assert.ok(look.arrow, '화살표 없음');
    assert.equal(look.color, look.input);
  });

  await scenario('아이폰 ⑥ 1280px 마우스로 단추를 누를 때는 화면이 움직이지 않는다', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: MANAGER, tables: tables() });
    await page.goto(`${base}/admin/write/`);
    await page.locator('[data-template="general_notice"]').click();
    const chip = page.locator('[data-write-step="info"] button[aria-pressed]:visible').first();
    await chip.waitFor();
    // 단추 아래쪽이 고정 줄에 반쯤 걸리게 굴린다
    await chip.evaluate((e) => window.scrollBy({ top: e.getBoundingClientRect().top + e.offsetHeight / 2 - document.querySelector('.adm-post-actions').getBoundingClientRect().top, behavior: 'instant' }));
    const y = await page.evaluate(() => scrollY);
    const b = await chip.boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + 8);
    await twoFrames(page);
    assert.equal(await page.evaluate(() => scrollY), y);
  });
}
