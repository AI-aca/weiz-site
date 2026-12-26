/**
 * 아이폰 브라우저 엔진(WebKit)과 아이폰 화면 가장자리 시험(웹킷 걷기 2026-12-26, ci:local --with-e2e 의 ui-webkit 단계, CI e2e-ui 갈래).
 *
 * - 예약 양식(웹킷): 빈 채로 보내면 첫 오류 칸이, 접수되면 완료 안내의 위 끝이 화면 안(머리 아래)에 온다. 크롬은 제자리로 가고 웹킷만 화면 밖에 남았다.
 * - 고르는 칸(웹킷)의 바탕이 옆의 적는 칸과 같은 색으로 그려진다(실제 픽셀 — 계산된 값은 흰색인데 회색으로 그렸다).
 * - 빈 칸 안내 글자(웹킷)가 흰 바탕과 4.5 대 1 이상이다. 웹킷 기본색은 2.3 대 1.
 * - 센터 전화 시트(웹킷)를 닫으면 초점이 연 단추로 돌아온다. 사파리는 눌러도 단추에 초점을 주지 않아 저절로는 돌아오지 않는다.
 * - 관리자 화면(웹킷)은 표본만: 키보드 · 두 손가락 확대 · 고르는 칸 · 자판 초점 · 얼굴 가리기 뒤 초점. 장면은 크롬 시험(src/lib/admin/__tests__)의 것을 그대로 부른다(전체는 크롬에서).
 * - 아이폰 가장자리(노치 · 홈 막대)는 크롬의 안전 영역 흉내로 잰다: 윈도 · 리눅스 웹킷은 env(safe-area-inset-*) 가 늘 0 이다.
 *
 * 준비: node scripts/build-fake.mjs · npx playwright install webkit
 * 실행: node --test --test-concurrency=1 scripts/ui-audit/webkit.e2e.mjs   (포트 UI_WEBKIT_PORT, 기본 4500)
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { webkit } from 'playwright';
import sharp from 'sharp';
import { stallSafe } from '../lib/stall-safe.mjs';
import { docPhotoScenarios } from '../../src/lib/admin/__tests__/doc-photos.e2e.mjs';
import { iphoneScenarios } from '../../src/lib/admin/__tests__/iphone.e2e.mjs';
import { supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';
import { launch, openPage, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_WEBKIT_PORT ?? 4500);
const PHONE = { width: 375, height: 667 };
/** 아이폰 세로: 아래 홈 막대 34. 가로: 양옆 노치 59 · 아래 21 */
const EDGE = { tall: { bottom: 34 }, wide: { left: 59, right: 59, bottom: 21 } };

let base;
let stop;
let safari;
let chrome;
before(async () => {
  ({ base, stop } = await startPreview(PORT));
  safari = stallSafe(await webkit.launch());
  chrome = await launch();
});
after(async () => {
  await safari?.close();
  await chrome?.close();
  stop?.();
});

/** 굴리기가 멎을 때까지(같은 자리 10번) 기다린 뒤 초점 받은 것의 자리와 고정 머리의 아래 끝 */
async function focusSpot(page) {
  await page.evaluate(async () => {
    for (let same = 0, y = -1; same < 10; ) {
      await new Promise((r) => setTimeout(r, 50));
      same = scrollY === y ? same + 1 : 0;
      y = scrollY;
    }
  });
  return page.evaluate(() => {
    const e = document.activeElement;
    const r = e.getBoundingClientRect();
    // 고정된 머리 · 칩 줄의 아래 끝: 화면 위쪽 가운데에서 아래로 내려가며 header 안인 동안
    let head = 0;
    while (head < 200 && document.elementFromPoint(innerWidth / 2, head)?.closest('header')) head += 1;
    return { what: e.getAttribute('name') ?? e.className, top: Math.round(r.top), bottom: Math.round(r.bottom), head, view: innerHeight };
  });
}

async function openForm(path) {
  const got = await openPage(safari, base + path, PHONE);
  const form = got.page.locator('.bf-form').first();
  // 양식 스크립트가 붙은 뒤(보내기를 가로챌 준비)
  await form.scrollIntoViewIfNeeded();
  await got.page.waitForLoadState('networkidle');
  return { ...got, form };
}

for (const path of ['/reserve/?center=songdo', '/songdo/']) {
  test(`웹킷 375 ${path}: 빈 채로 보내면 첫 오류 칸이, 접수되면 완료 안내가 화면 안에 온다`, async () => {
    const { page, context, form } = await openForm(path);
    await form.locator('[data-submit]').click();
    await form.locator('[aria-invalid="true"]').first().waitFor();
    const wrong = await focusSpot(page);
    assert.equal(wrong.what, 'subject', '첫 오류 칸(과목)에 초점이 없음');
    assert.ok(wrong.top >= wrong.head && wrong.bottom <= wrong.view, `첫 오류 칸이 화면 밖: ${JSON.stringify(wrong)}`);

    await form.locator('[name="subject"]').selectOption('math');
    await form.locator('[name="student_name"]').fill('가짜학생');
    await form.locator('[name="school"]').fill('[가짜]가람중');
    await form.locator('[name="grade"]').selectOption('중1');
    await form.locator('[name="parent_phone"]').fill('010-0000-0000');
    const day = await page.evaluate(() => {
      const d = new Date(Date.now() + 7 * 864e5);
      while (d.getDay() !== 3) d.setDate(d.getDate() + 1);
      return d.toLocaleDateString('sv');
    });
    await form.locator('[name="preferred_date"]').fill(day);
    await form.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
    await form.locator('[name="privacy_agreed"]').check();
    await form.locator('[data-submit]').click();
    await page.locator('.bf-result:visible').first().waitFor();
    const done = await focusSpot(page);
    assert.match(done.what, /bf-result/, '접수 완료 안내에 초점이 없음');
    assert.ok(done.top >= done.head - 2 && done.top < done.view / 2, `완료 안내의 위 끝이 화면 밖: ${JSON.stringify(done)}`);
    await context.close();
  });
}

test('웹킷 375 예약 양식: 고르는 칸의 바탕이 적는 칸과 같은 색으로 그려진다', async () => {
  const { context, form } = await openForm('/reserve/?center=songdo');
  const paint = async (name) => {
    const field = form.locator(`[name="${name}"]`);
    await field.scrollIntoViewIfNeeded();
    // 글자 · 화살표를 비켜 왼쪽 안여백(테두리 바로 안)
    const png = await sharp(await field.screenshot()).extract({ left: 5, top: 20, width: 4, height: 10 }).removeAlpha().raw().toBuffer();
    return [...png.subarray(0, 3)].join(',');
  };
  assert.equal(await paint('grade'), await paint('student_name'), '고르는 칸 바탕이 다름');
  await context.close();
});

test('웹킷 375 빈 칸 안내 글자(예약 연락처 · 목록 찾기)가 흰 바탕과 4.5 대 1 이상', async () => {
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  for (const [path, box] of [['/reserve/', '[name="parent_phone"]'], ['/songdo/notices/', '[type="search"]']]) {
    const { page, context } = await openPage(safari, base + path, PHONE);
    const color = await page.locator(box).first().evaluate((e) => getComputedStyle(e, '::placeholder').color);
    const [r, g, b] = color.match(/\d+/g).map(Number);
    const ratio = 1.05 / (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) + 0.05);
    assert.ok(ratio >= 4.5, `${path} 안내 글자 ${color} 대비 ${ratio.toFixed(2)}`);
    await context.close();
  }
});

test('웹킷 375 센터 전화 시트: 닫으면 초점이 연 단추로 돌아온다', async () => {
  const { page, context } = await openPage(safari, `${base}/`, PHONE);
  await page.waitForLoadState('networkidle');
  for (const how of ['닫기', 'Esc']) {
    await page.locator('[data-sheet-open]').click();
    await page.locator('dialog.sheet[open]').waitFor();
    if (how === 'Esc') await page.keyboard.press('Escape');
    else await page.locator('dialog.sheet [data-sheet-close]').click();
    // 닫힘 신호(close)는 닫은 다음 차례에 온다 — 초점이 옮겨질 때까지 기다리고, 안 옮겨지면 아래 단언으로 떨어진다
    await page.waitForFunction(() => document.activeElement?.matches('[data-sheet-open]'), null, { timeout: 3000 }).catch(() => undefined);
    assert.equal(await page.evaluate(() => document.querySelector('dialog.sheet').open), false, `${how}: 시트가 안 닫힘`);
    assert.ok(await page.evaluate(() => document.activeElement?.matches('[data-sheet-open]')), `${how}: 연 단추로 돌아오지 않음`);
  }
  await context.close();
});

/** 관리자 시험 가운데 웹킷으로도 돌 표본(이름의 일부) — 이름이 바뀌어 하나라도 빠지면 떨어진다 */
const ADMIN_SAMPLE = [
  '아이폰 ① 390px 자료로 만들기: 키보드가 올라와도',
  '아이폰 ⑤ 390px 고르는 칸',
  '아이폰 ⑦ 자판으로 예약함을 거르면',
  '아이폰 ⑦ 자판으로 글을 확인 요청하면',
  '아이폰 ⑧ 390px 두 손가락',
  '아이폰 ⑨ 390px 자판으로 얼굴 가리기를',
];
test('웹킷 390 관리자 화면 표본', async (t) => {
  const opened = [];
  const ran = [];
  const newPage = async (width = 390) => {
    const context = await safari.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    opened.push(context);
    return context.newPage();
  };
  const scenario = async (name, fn) => {
    const at = ADMIN_SAMPLE.find((s) => name.includes(s));
    if (!at) return;
    ran.push(at);
    await t.test(name, fn);
    await Promise.all(opened.splice(0).map((c) => c.close()));
  };
  const on = { scenario, newPage, ref: await supabaseRef(), base };
  await iphoneScenarios(on);
  await docPhotoScenarios(on);
  assert.deepEqual([...new Set(ran)].sort(), [...ADMIN_SAMPLE].sort(), '표본에 든 장면을 찾지 못함');
});

/** 크롬에서 아이폰 가장자리를 흉내 낸 화면 */
async function openEdge(path, size, insets) {
  const got = await openPage(chrome, base + path, { ...size, reduce: true });
  const cdp = await got.context.newCDPSession(got.page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await got.page.waitForLoadState('networkidle');
  return got;
}

test('아이폰 홈 막대: 바로 보기 창의 마지막 단추와 사진 크게 보기의 아래 단추가 막대에 덮이지 않는다', async () => {
  const { page, context } = await openEdge('/songdo/notices/', { width: 390, height: 844 }, EDGE.tall);
  const limit = 844 - EDGE.tall.bottom;
  await page.locator('main [data-list] .pcard__link').first().click();
  await page.locator('dialog.pmodal[open] h1').waitFor();
  const gap = await page.evaluate(() => {
    const body = document.querySelector('.pmodal__body');
    return parseFloat(getComputedStyle(body).paddingBottom);
  });
  assert.ok(gap >= EDGE.tall.bottom, `창 안 글 아래 여백 ${gap} < 홈 막대 ${EDGE.tall.bottom}`);
  await context.close();

  const post = await openEdge('/songdo/stories/251/', { width: 390, height: 844 }, EDGE.tall);
  await post.page.locator('a[data-lb]').first().click();
  await post.page.locator('.plb[open] [data-plb="next"]').waitFor();
  const next = await post.page.locator('.plb [data-plb="next"]').boundingBox();
  assert.ok(next.y + next.height <= limit, `[다음] 아래 끝 ${next.y + next.height} > ${limit}`);
  await post.context.close();
});

test('아이폰 가로(노치 59): 글 · 단추 · 사진 크게 보기 단추가 노치 밑으로 들어가지 않는다', async () => {
  const size = { width: 852, height: 393 };
  for (const path of ['/', '/songdo/', '/reserve/', '/songdo/notices/', '/songdo/stories/251/']) {
    const { page, context } = await openEdge(path, size, EDGE.wide);
    // 옆으로 넘기는 줄 안의 것은 넘기면 나오므로 뺀다. 하단 바는 칸 전체가 단추라 글자 자리로 본다
    const under = await page.evaluate(({ left, right }) => {
      const out = [];
      const slides = (e) => {
        for (let p = e; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
        return false;
      };
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walk.nextNode()) {
        const n = walk.currentNode;
        const e = n.parentElement;
        if (!n.textContent.trim() || !e.checkVisibility({ visibilityProperty: true }) || e.closest('.sr-only, script, style, [aria-hidden="true"]') || slides(e)) continue;
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width > 1 && r.right > 0 && r.bottom + scrollY > 0 && (r.left < left - 1 || r.right > innerWidth - right + 1)) out.push(`${n.textContent.trim().slice(0, 20)} ${Math.round(r.left)}~${Math.round(r.right)}`);
      }
      return out;
    }, EDGE.wide);
    assert.deepEqual(under.slice(0, 6), [], `${path}: 노치 밑 글자 ${under.length}곳`);
    // 자판으로만 보이는 "본문 바로가기"도 노치 안쪽에(PR 402 채점)
    await page.keyboard.press('Tab');
    const skip = await page.evaluate(() => (document.activeElement?.classList.contains('skip-link') ? document.activeElement.getBoundingClientRect().left : null));
    assert.ok(skip !== null && skip >= EDGE.wide.left, `${path}: 본문 바로가기 왼쪽 ${skip} < 노치 ${EDGE.wide.left}`);
    if (path.includes('251')) {
      await page.locator('a[data-lb]').first().click();
      const close = page.locator('.plb[open] [data-plb="close"]');
      await close.waitFor();
      const b = await close.boundingBox();
      assert.ok(b.x + b.width <= size.width - EDGE.wide.right, `[닫기] 오른쪽 끝 ${b.x + b.width}`);
    }
    await context.close();
  }
});
