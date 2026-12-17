/**
 * verify 가려짐(covered C1~C4) · 꺾임(wrap) · 좁은 폭 머리(header) 검사 자가 시험 — 하네스 2차 1번 품질 안전장치.
 * "일부러 넣은 잘못을 잡는다"와 "바른 화면은 통과한다"를 메모리 HTML(page.setContent)로 확인한다(서버 · DB 없음).
 * 1번은 PR #104 고치기 전(a62484a: 조작 줄이 일반 흐름)을, 2번은 고친 뒤(main: 조작 줄 sticky, 하단 바 위)를 그대로 옮겼다.
 * 검사 함수는 verify 가 쓰는 것(scripts/verify.mjs measureCovered · inspectFocusCovered · inspectWrap)을 그대로 부른다.
 *   npm run verify:selftest   (= node --test --test-concurrency=1 scripts/verify-selftest.mjs)
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { inspectFocusCovered, inspectFormGaps, inspectNarrowHeader, inspectWrap, measureCovered } from './verify.mjs';

const BASE_CSS = `*{box-sizing:border-box} body{margin:0;font:16px/1.5 sans-serif;color:#0E2240;background:#fff}
a,button{display:inline-flex;align-items:center;min-height:44px;min-width:44px;color:inherit}
.hdr{position:sticky;top:0;height:60px;display:flex;align-items:center;background:#fff;z-index:20}
.bb{position:sticky;bottom:0;height:57px;display:flex;background:#0E2240;z-index:20}
.bb a{flex:1;justify-content:center;color:#fff}
.hc{display:grid;background:#0E2240;color:#fff}
.hc__track{height:680px;padding:20px}
.hc__bar{display:flex;align-items:center;gap:8px;margin-top:20px}
.hc__btn{width:44px;height:44px;padding:0;justify-content:center;background:transparent;color:#fff;border:1px solid #fff}
.hc__count{margin:0 0 0 8px}
.long{height:1200px;padding:20px}`;

const doc = (body, css = '') => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>[시험]</title><style>${BASE_CSS}${css}</style></head><body>${body}</body></html>`;

const HEADER = '<header class="hdr"><a href="/">[시험] 로고</a></header>';
const HERO = `<div class="hc" data-hc data-ready><div class="hc__track"><h1>[시험] 첫 화면</h1></div>
<div class="hc__bar" data-hc-bar><button class="hc__btn" data-hc-prev aria-label="이전 장면">‹</button><button class="hc__btn" data-hc-toggle aria-label="멈춤">Ⅱ</button><button class="hc__btn" data-hc-next aria-label="다음 장면">›</button><p class="hc__count">1 / 4</p></div></div>`;
const FOOTER = '<footer><p>[시험] 사업자 정보</p><a href="/privacy/">개인정보처리방침</a></footer>';
const BOTTOM_BAR = '<div class="bb" data-bottom-bar><a href="tel:000">전화</a><a href="#reserve">예약하기</a></div>';
const pageWithHero = (css) => doc(`${HEADER}<main>${HERO}<section class="long"><p>[시험] 본문</p></section></main>${FOOTER}${BOTTOM_BAR}`, css);

const FIXTURES = {
  // PR #104 고치기 전(a62484a): 조작 줄이 일반 흐름(position: static) — 하단 바(sticky, z 20)에 걸리거나 아래로 밀림
  a62484a: pageWithHero(''),
  // 고친 뒤(main): 조작 줄 sticky, bottom = 하단 바 높이 + 간격
  main: pageWithHero('.hc__bar{position:sticky;bottom:65px;z-index:5}'),
  // main + 하단 바 높이만큼 스크롤 여백(Tab 포커스가 바 밑으로 가지 않음 — C4 통과 기준)
  mainPadded: pageWithHero('.hc__bar{position:sticky;bottom:65px;z-index:5} html{scroll-padding-bottom:65px}'),
  c2: doc(`${HEADER}<main><a class="up" href="/x/" style="position:relative;margin-top:-50px">[시험] 헤더 밑 링크</a><section class="long"></section></main>${FOOTER}${BOTTOM_BAR}`),
  c3Fixed: doc(
    `${HEADER}<main><section class="long"><p>[시험] 본문</p></section></main>${FOOTER}<div class="bb fixed" data-bottom-bar><a href="tel:000">전화</a><a href="#reserve">예약하기</a></div>`,
    '.bb.fixed{position:fixed;left:0;right:0;bottom:0}',
  ),
  c3Sticky: doc(`${HEADER}<main><section class="long"><p>[시험] 본문</p></section></main>${FOOTER}${BOTTOM_BAR}`),
  fold: doc(
    `${HEADER}<main><ul class="cards">${Array.from({ length: 12 }, (_, i) => `<li><a href="/c/${i}/">[시험] 카드 ${i + 1}</a><p>[시험] 카드 설명</p></li>`).join('')}</ul></main>${FOOTER}${BOTTOM_BAR}`,
    '.cards{list-style:none;margin:0;padding:0}.cards li{height:130px;padding:10px;border-bottom:1px solid #ccc}',
  ),
  c4: doc(
    `<main><div style="height:590px">[시험] 위 칸</div><button type="button">[시험] 바 밑 단추</button><section class="long"></section></main><div class="bb fixed" data-bottom-bar><a href="tel:000">전화</a><a href="#reserve">예약하기</a></div>`,
    '.bb.fixed{position:fixed;left:0;right:0;bottom:0}',
  ),
  wrapBtn: doc('<main><a class="btn" href="/x/" style="display:inline-block;width:80px">가까운 센터 찾기 예약</a></main>'),
  wrapChip: doc('<nav><ul data-center-chips><li><a href="#a" style="display:inline-block;width:60px">센터 이야기 모음</a></li></ul></nav>'),
  wrapInline: doc('<main><button class="btn" type="button">가까운 센터 찾기 ABC <span style="font-size:12px">→</span> <span class="sr-only">새 창</span></button></main>', '.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}'),
  wrapAllowed: doc(
    '<main><a class="btn" data-allow-wrap href="/x/" style="display:inline-block;width:80px">여러 줄 허용 단추 글자</a><button class="ocard" type="button" style="display:block;width:80px">카드 제목이 길어 여러 줄</button></main>',
  ),
};

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

/** verify 와 같은 휴대폰 흉내 화면에 html 을 연다 */
async function open(html, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 1024, hasTouch: width < 1024, deviceScaleFactor: 1, locale: 'ko-KR' });
  const page = await context.newPage();
  await page.setContent(html);
  return { page, close: () => context.close() };
}

async function covered(html, width, height) {
  const { page, close } = await open(html, width, 800);
  try {
    return await measureCovered(page, { width, height });
  } finally {
    await close();
  }
}

const MOBILE = [
  [360, 640],
  [360, 800],
  [390, 664],
  [390, 844],
];

test('1. covered C1: PR #104 고치기 전(a62484a) 재현 — 조작 칩이 하단 바에 걸리거나 아래로 밀리면 불합격', async () => {
  for (const [w, h] of MOBILE) {
    const items = await covered(FIXTURES.a62484a, w, h);
    assert.ok(items.some((i) => i.startsWith('C1 ') && i.includes('hc__btn')), `${w}×${h} 에서 C1 이 나와야 함: ${JSON.stringify(items)}`);
  }
  // 360×800: 칩이 하단 바와 겹쳐 하단 바가 가림(elementFromPoint)
  const at800 = await covered(FIXTURES.a62484a, 360, 800);
  assert.ok(at800.some((i) => i.includes('하단 바 위') && i.includes('div.bb "전화예약하기" 에 가림')), JSON.stringify(at800));
});

test('2. covered C1: 고친 뒤(main) 재현 — 휴대폰 네 높이 모두 0건', async () => {
  for (const [w, h] of MOBILE) assert.deepEqual(await covered(FIXTURES.main, w, h), [], `${w}×${h}`);
});

test('3. covered C2: 맨 위에서 헤더 밑에 깔린 링크는 불합격', async () => {
  const items = await covered(FIXTURES.c2, 360, 640);
  assert.ok(items.some((i) => i.startsWith('C2 ') && i.includes('헤더 밑 링크')), JSON.stringify(items));
});

test('4. covered C3: 맨 끝에서 fixed 하단 바가 푸터 링크를 가리면 불합격', async () => {
  const items = await covered(FIXTURES.c3Fixed, 360, 640);
  assert.ok(items.some((i) => i.startsWith('C3 ') && i.includes('개인정보처리방침')), JSON.stringify(items));
});

test('5. covered C3: 하단 바가 푸터 뒤 sticky(main 구조)면 0건', async () => {
  for (const [w, h] of MOBILE) assert.deepEqual(await covered(FIXTURES.c3Sticky, w, h), [], `${w}×${h}`);
});

test('6. covered 오탐 방지: 맨 위에서 접힘선에 걸친 카드(스크롤하면 보임)는 0건', async () => {
  for (const [w, h] of MOBILE) assert.deepEqual(await covered(FIXTURES.fold, w, h), [], `${w}×${h}`);
});

test('7. covered C4: 360×640 에서 Tab 포커스가 하단 바 밑 단추에 가면 불합격 · 스크롤 여백을 둔 화면은 0건', async () => {
  let { page, close } = await open(FIXTURES.c4, 360, 800);
  try {
    const items = await inspectFocusCovered(page, { width: 360, height: 640, maxTabs: 6 });
    assert.ok(items.some((i) => i.startsWith('C4 ') && i.includes('바 밑 단추')), JSON.stringify(items));
  } finally {
    await close();
  }
  ({ page, close } = await open(FIXTURES.mainPadded, 360, 800));
  try {
    assert.deepEqual(await inspectFocusCovered(page, { width: 360, height: 640, maxTabs: 12 }), []);
  } finally {
    await close();
  }
});

async function wrap(html, width = 360) {
  const { page, close } = await open(html, width, 800);
  try {
    return await page.evaluate(inspectWrap, { viewportWidth: width });
  } finally {
    await close();
  }
}

test('8. wrap: 좁은 .btn 단추 글자가 두 줄로 꺾이면 불합격', async () => {
  const items = await wrap(FIXTURES.wrapBtn);
  assert.equal(items.length, 1, JSON.stringify(items));
  assert.match(items[0], /a\.btn "가까운 센터 찾기 예약" 글자 [2-9]줄/);
});

test('9. wrap: 센터 칩([data-center-chips] a) 글자가 꺾이면 불합격', async () => {
  const items = await wrap(FIXTURES.wrapChip);
  assert.equal(items.length, 1, JSON.stringify(items));
  assert.match(items[0], /센터 이야기 모음/);
});

test('10. wrap 오탐 방지: 한 줄 단추 안 한글 · 영문 · 작은 <span> 화살표 · sr-only 는 한 줄', async () => {
  assert.deepEqual(await wrap(FIXTURES.wrapInline), []);
});

test('11. wrap 오탐 방지: [data-allow-wrap] · 카드(.ocard)는 여러 줄이어도 0건', async () => {
  assert.deepEqual(await wrap(FIXTURES.wrapAllowed), []);
});

// 좁은 폭 머리(header) — PR #140 독립 확인 남은 것 1 · 2: 320px 에서 메뉴 단추가 화면 밖 · 센터 이름 말줄임
const NARROW_CSS = '.bar{display:flex;align-items:center;gap:12px;height:60px;padding:0 20px}.bar>*{flex-shrink:0}.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.chips{display:flex;overflow-x:auto}.chips a{flex-shrink:0;padding:0 40px}';
const NARROW = {
  // 로고 글자가 넓어 메뉴 단추가 화면 밖으로(가로 넘침)
  hubOver: doc('<header data-site-header><div class="bar"><a href="/" style="width:200px">[시험] WEIZMANN</a><a href="/reserve/">상담 예약</a><button type="button" aria-label="메뉴 열기">≡</button></div><nav hidden><a href="/x/">[시험] 숨은 메뉴</a></nav></header>', NARROW_CSS),
  hubOk: doc('<header data-site-header><div class="bar"><a href="/" style="width:140px">[시험] WEIZMANN</a><a href="/reserve/">상담 예약</a><button type="button" aria-label="메뉴 열기">≡</button></div></header>', NARROW_CSS),
  // 센터 이름 칸이 좁아 "시흥…" 말줄임
  centerCut: doc('<header data-center-header><div class="bar"><a href="/" aria-label="통합 메인으로">‹</a><button type="button" style="display:flex;min-width:0;flex-shrink:1"><span style="flex-shrink:0">WEIZMANN 로고 글자</span><span class="name">시흥배곧센터</span></button><a href="#reserve">상담 예약</a></div></header>', NARROW_CSS),
  // 이름이 다 보이고, 칩 띠(가로 스크롤 상자) 안 화면 밖 칩은 문제 아님
  centerOk: doc('<header data-center-header><div class="bar"><a href="/" aria-label="통합 메인으로">‹</a><button type="button" style="display:flex;min-width:0;flex-shrink:1"><span class="name">시흥배곧센터</span></button><a href="#reserve">상담 예약</a></div><nav><ul class="chips"><li><a href="#a">센터 소개</a></li><li><a href="#b">과정</a></li><li><a href="#c">로드맵</a></li><li><a href="#d">센터 이야기</a></li></ul></nav></header>', NARROW_CSS),
};

async function narrow(html, width = 320) {
  const { page, close } = await open(html, width, 800);
  try {
    return await page.evaluate(inspectNarrowHeader, { viewportWidth: width, minTap: 44 });
  } finally {
    await close();
  }
}

test('12. header: 320px 에서 메뉴 단추가 화면 밖이면 불합격 · 숨은 메뉴는 보지 않음', async () => {
  const items = await narrow(NARROW.hubOver);
  assert.ok(items.some((i) => i.startsWith('"메뉴 열기" 화면 밖')), JSON.stringify(items));
  assert.ok(!items.some((i) => i.includes('숨은 메뉴')), JSON.stringify(items));
});

test('13. header: 센터 이름이 말줄임으로 잘리면 불합격(센터 머리는 가로 넘침도 봄)', async () => {
  const items = await narrow(NARROW.centerCut);
  assert.ok(items.some((i) => i.startsWith('"시흥배곧센터" 말줄임으로 잘림')), JSON.stringify(items));
});

test('15. 좁은 폭: 머리 밖(첫 화면 카드 등) 가로 넘침도 불합격 — 통합 메인도(채점 #138 남은 것 4)', async () => {
  const items = await narrow(NARROW.hubOk.replace('</header>', '</header><main><div style="width:338px;height:40px">[시험] 넓은 카드 줄</div></main>'));
  assert.ok(items.some((i) => i.startsWith('쪽 가로 넘침 ')), JSON.stringify(items));
});

test('14. header 오탐 방지: 다 들어간 머리 · 칩 띠(가로 스크롤 상자) 안 화면 밖 칩은 0건', async () => {
  assert.deepEqual(await narrow(NARROW.hubOk), []);
  assert.deepEqual(await narrow(NARROW.centerOk), []);
});

// 예약 양식 칸 간격(formGap) — 방문자 점검 2026-12-18: fieldset 의 legend 이름표는 칸의 flex gap 을 받지 않고 기본 안쪽 여백 2px 이 붙었다
const FORM_CSS = '.bf-field{display:flex;flex-direction:column;gap:6px;min-width:0}.bf-label{font-size:14px;font-weight:700;line-height:1.4}.bf-input{height:48px;border:1px solid #999}.bf-chips{display:flex;gap:8px}';
const formDoc = (legendCss) =>
  doc(
    `<main><form><div class="bf-field"><label class="bf-label" for="a">학생 이름</label><input class="bf-input" id="a"></div><div class="bf-field"><label class="bf-label" for="b">학교</label><input class="bf-input" id="b"></div><fieldset class="bf-field" style="margin:0;padding:0;border:0"><legend class="bf-label">관심 분야 <span>(선택)</span></legend><div class="bf-chips"><label><input type="checkbox">수학</label></div></fieldset></form></main>`,
    FORM_CSS + legendCss,
  );

test('16. formGap: fieldset legend 이름표만 상자와 붙고(기본 여백) 글자가 오른쪽이면 불합격', async () => {
  const { page, close } = await open(formDoc(''), 360, 800);
  try {
    const items = await page.evaluate(inspectFormGaps);
    assert.ok(items.some((i) => i.startsWith('"관심 분야 (선택)" 이름표 ~ 상자 간격')), JSON.stringify(items));
    assert.ok(items.some((i) => i.startsWith('"관심 분야 (선택)" 이름표 왼쪽 시작')), JSON.stringify(items));
  } finally {
    await close();
  }
});

test('17. formGap 오탐 방지: legend 여백 0 · 아래 간격을 칸 간격과 같게 하면 0건(360 · 1280)', async () => {
  for (const width of [360, 1280]) {
    const { page, close } = await open(formDoc('.bf-field>legend.bf-label{padding:0;margin-bottom:6px}'), width, 800);
    try {
      assert.deepEqual(await page.evaluate(inspectFormGaps), [], String(width));
    } finally {
      await close();
    }
  }
});
