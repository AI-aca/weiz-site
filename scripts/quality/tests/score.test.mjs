/**
 * 점수표 가 채점(scripts/quality/score.mjs) 자가 시험 — docs/18 7절.
 * 일부러 기준을 어긴 시험용 화면(가로 스크롤·터치 영역 미달·대비 미달·입력 글자 작음·토큰 밖 색)을
 * verify 와 같은 검사 함수(scripts/verify.mjs)·axe·디자인 점검(design-probe)으로 재고, 채점이 감점·불합격을 내는지 본다.
 * 시험 화면은 메모리에서만 만든다(파일·DB 없음).
 *   node --test scripts/quality/tests/score.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';
import { hiddenCentersOf, inspectHiddenCenters, inspectLayout, routeForCenters } from '../../verify.mjs';
import { REQUIRED_WIDTHS, SPEED_EXCLUDED_ROUTES } from '../config.mjs';
import { probePage } from '../design-probe.mjs';
import { scoreAll, scoreRoute, siteInstant, toMarkdown } from '../score.mjs';
import { parseTests } from '../record.mjs';
import { hqResultClaims, secretFindings } from '../static-probe.mjs';

const TOKENS = `:root{--c-bg:#FFFFFF;--c-ink:#0E2240;--c-body:#2A3344;--c-line:#D3DAE5}
body{margin:0;background:var(--c-bg);color:var(--c-body);font:16px/1.6 Pretendard, sans-serif}
main{padding:0 20px} h1{font-family:'WEIZ Display';color:var(--c-ink)}
a,button{display:inline-flex;min-height:44px;min-width:44px;align-items:center;color:var(--c-ink)}
input{font-size:16px;border:1px solid var(--c-line);color:var(--c-ink);background:var(--c-bg)}`;

const page = (body, extra = '') => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>[시험]</title><style>${TOKENS}${extra}</style></head><body><main id="main"><h1>[시험] 제목</h1>${body}</main></body></html>`;

/** 확정 톤 토큰(src/styles/tokens.css 와 같은 이름 · 값). 관리자는 AdminLayout.astro 의 관리자 톤 */
const TONE = `:root{--c-line:#E3E8F0;--c-navy-from:#1E3D6E;--c-navy-to:#2E5594;--c-navy-cell:#244478;--c-gold:#F2B632;--c-on-dark:#FFFFFF;--c-bg-alt:#F3F6FA;
--g-navy:linear-gradient(165deg,var(--c-navy-from) 0%,var(--c-navy-to) 100%);--radius:18px;--radius-img:20px;--radius-sm:12px;--radius-pill:999px}
.card{border:1px solid var(--c-line);border-radius:var(--radius);background:var(--c-bg);padding:12px}
.navy{background:var(--g-navy);color:var(--c-on-dark)}.photo{border-radius:var(--radius-img);background:var(--c-navy-cell)}
.pcard__over{background:linear-gradient(180deg,color-mix(in srgb,var(--c-navy-from) 12%,transparent) 0%,color-mix(in srgb,var(--c-navy-from) 55%,transparent) 70%);color:var(--c-on-dark)}
.rim{-webkit-text-stroke:0.08em var(--c-ink);paint-order:stroke fill}
.shade{text-shadow:0 0 3px var(--c-ink),0 2px 8px color-mix(in srgb,var(--c-ink) 55%,transparent)}
.gold{background:var(--c-gold);border-radius:var(--radius-pill);padding:0 20px}`;
const ADMIN_TONE = `${TONE}:root{--radius:0px;--adm-page:color-mix(in srgb,var(--c-bg-alt) 55%,#FFFFFF);--adm-r:10px;--adm-r-card:14px;--adm-shadow-pc:0 1px 2px color-mix(in srgb,var(--c-ink) 6%,transparent),0 4px 14px color-mix(in srgb,var(--c-ink) 5%,transparent)}
.adm{background:var(--adm-page)}.adm-card{border-radius:var(--adm-r-card);background:var(--c-bg);box-shadow:var(--adm-shadow-pc)}.adm-btn{border:1px solid var(--c-ink);border-radius:var(--adm-r);background:var(--c-bg)}`;
const TONE_BODY = '<div class="navy"><p>[시험] 남색 구역</p></div><div class="card">[시험] 흰 칸</div><div class="photo"><span class="pcard__over"><b class="rim">[시험] 사진 위 제목</b></span></div><a class="gold" href="/x/">[시험] 예약</a>';

const FIXTURES = {
  good: page('<p>[시험] 바른 화면</p><a href="/x/">링크</a><label>이름 <input name="n"></label>'),
  bad: page(
    '<p class="faint">[시험] 흐린 글자</p><a class="tiny" href="/x/">작은 링크</a><label>이름 <input class="small" name="n"></label><div class="wide">[시험] 넓은 상자</div><p class="red">[시험] 토큰 밖 색</p>',
    '.faint{color:#C8C8C8}.tiny{min-height:0;min-width:0;font-size:12px}.small{font-size:12px}.wide{width:600px}.red{color:#FF0000}',
  ),
};

/** 디자인 점검만 따로: 화면 한 장을 폭 1440 으로 열어 D1 · D4 · D5 에 걸린 것을 돌려준다 */
async function tone(browser, html) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 800 } });
  try {
    await p.setContent(html);
    const { colors, radius, decor } = await p.evaluate(probePage);
    return { colors: colors.map((c) => c.color), radius, decor };
  } finally {
    await p.close();
  }
}

test('확정 톤(남색 기울기 · 18/20/12px · 사진 위 제목 · 관리자 톤)은 걸리지 않고, 그 밖의 둥글기 · 그라데이션 · 그림자는 걸린다', { timeout: 60_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const clean = { colors: [], radius: [], decor: [] };
    assert.deepEqual(await tone(browser, page(TONE_BODY, TONE)), clean, '방문자 확정 톤');
    const adm = '<div class="adm"><div class="adm-card">[시험] 카드</div><button class="adm-btn">[시험] 저장</button></div>';
    assert.deepEqual(await tone(browser, page(adm, ADMIN_TONE)), clean, '관리자 톤');

    const off = await tone(
      browser,
      page(
        `<div class="r10">[시험] 10px</div><div class="r14">[시험] 14px</div><div class="g1">[시험] 다른 기울기</div><div class="g2">[시험] 남색에서 흰색</div><p class="shade">[시험] 사진 밖 그림자</p><div class="pcard__over"><b class="shade">[시험] 사진 위 그림자</b><b class="redrim">[시험] 빨간 선</b></div><div class="box">[시험] 상자 그림자</div>`,
        `${TONE}.r10{border-radius:10px}.r14{border-radius:14px}.g1{background:linear-gradient(90deg,var(--c-gold),var(--c-bg))}.g2{background:linear-gradient(90deg,var(--c-navy-from),var(--c-bg))}.redrim{-webkit-text-stroke:1px #F00}.box{box-shadow:0 1px 2px color-mix(in srgb,var(--c-ink) 6%,transparent)}`,
      ),
    );
    assert.deepEqual(off.radius.map((s) => /\((.*)\)$/.exec(s)[1]), ['10px', '14px'], '관리자 둥글기는 방문자 화면에서 걸린다');
    assert.deepEqual(off.decor.map((s) => s.replace(/ \(.*$/, '').replace(/ ".*$/, '')), ['그라데이션: div.g1', '그라데이션: div.g2', '글자 그림자: p.shade', '글자 그림자: b.shade', '그림자: div.box']);

    assert.deepEqual(off.colors, ['rgb(255,0,0)'], '토큰 밖 색의 글자 둘레 선');

    const admOff = await tone(browser, page('<div class="adm"><div class="r18">[시험] 18px</div><div class="g">[시험] 남색 받침</div></div>', `${ADMIN_TONE}.r18{border-radius:18px}.g{background:linear-gradient(var(--c-navy-from),transparent)}`));
    assert.equal(admOff.radius.length, 1, '방문자 둥글기는 관리자 화면에서 걸린다');
    assert.equal(admOff.decor.length, 1);
    // 토큰이 없는 화면은 아무것도 봐 주지 않는다
    assert.equal((await tone(browser, page('<div class="r18">[시험]</div>', '.r18{border-radius:18px}'))).radius.length, 1);
  } finally {
    await browser.close();
  }
});

test('자리를 정해 둔 값 넷은 그 자리 · 그 값에서만 봐 준다(docs/18 2-3)', { timeout: 60_000 }, async () => {
  const mix = (n) => `color-mix(in srgb,var(--c-ink) ${n}%,transparent)`;
  const glow = (last) => `0 0 3px var(--c-ink),0 0 4px var(--c-ink),0 0 4px var(--c-ink),0 0 2px ${mix(90)},0 0 3px ${mix(90)},0 0 4px ${mix(last)}`;
  const fade = (dir, end = 'var(--c-bg) 24px') => `linear-gradient(to ${dir},transparent 12px,${end})`;
  /** 네 자리의 화면. 값은 src 의 지금 값이 기본 */
  const four = ({ sheet = '10px', mark = '4px', next = fade('right'), prev = fade('left'), sub = glow(95) } = {}) =>
    page(
      `<div class="center-header"><button class="center-header__more center-header__more--prev">[시험] 앞</button><button class="center-header__more">[시험] 뒤</button></div>
<div class="ocard"><span class="ocard__sub">[시험] 과정</span></div><span class="pcard__tbl"><span class="pcard__tbl-sheet">[시험] 표</span></span><span class="pcard__blank"><span class="pcard__blank-sheet">[시험] 종이</span></span>
<div class="res"><span class="res-mark">우</span></div>`,
      `${TONE}button{border:0;background:var(--c-bg)}.pcard__tbl-sheet,.pcard__blank-sheet{border-radius:${sheet}}.res-mark{border-radius:${mark}}.center-header__more{background:${next}}.center-header__more--prev{background:${prev}}.ocard__sub{text-shadow:${sub}}`,
    );
  const browser = await chromium.launch();
  const hits = async (html) => {
    const r = await tone(browser, html);
    return [...r.radius, ...r.decor].map((s) => /(?:span|button|div|p)\.[\w-]+(?:\.[\w-]+)?/.exec(s)[0]);
  };
  try {
    assert.deepEqual(await tone(browser, four()), { colors: [], radius: [], decor: [] }, '네 자리의 지금 값');

    // 같은 자리라도 값이 다르면 걸린다
    assert.deepEqual(await hits(four({ sheet: '11px' })), ['span.pcard__tbl-sheet', 'span.pcard__blank-sheet']);
    assert.deepEqual(await hits(four({ sheet: '4px' })), ['span.pcard__tbl-sheet', 'span.pcard__blank-sheet'], '다른 자리의 4px');
    assert.deepEqual(await hits(four({ sheet: '10px 10px 10px 6px' })), ['span.pcard__tbl-sheet', 'span.pcard__blank-sheet'], '한 모서리만 달라도');
    assert.deepEqual(await hits(four({ mark: '10px' })), ['span.res-mark'], '다른 자리의 10px');
    assert.deepEqual(await hits(four({ next: fade('right', 'var(--c-gold) 24px') })), ['button.center-header__more']);
    assert.deepEqual(await hits(four({ next: fade('right', 'var(--c-bg) 40px') })), ['button.center-header__more']);
    assert.deepEqual(await hits(four({ prev: fade('right') })), ['button.center-header__more.center-header__more--prev'], '번지는 쪽이 거꾸로');
    assert.deepEqual(await hits(four({ sub: glow(60) })), ['span.ocard__sub']);
    assert.deepEqual(await hits(four({ sub: '0 2px 8px var(--c-ink)' })), ['span.ocard__sub']);

    // 같은 값이라도 다른 자리면 걸린다
    const away = page(
      '<div class="a10">[시험] 10px</div><div class="a4">[시험] 4px</div><div class="afade">[시험] 흰 번짐</div><p class="aglow">[시험] 그림자</p><span class="res-mark">우</span><span class="pcard__tbl-sheet">[시험] 카드 밖 표</span>',
      `${TONE}.a10,.pcard__tbl-sheet{border-radius:10px}.a4,.res-mark{border-radius:4px}.afade{background:${fade('right')}}.aglow{text-shadow:${glow(95)}}`,
    );
    assert.deepEqual(await hits(away), ['div.a10', 'div.a4', 'span.res-mark', 'span.pcard__tbl-sheet', 'div.afade', 'p.aglow']);
    // 관리자 화면에는 해당 없음
    const adm = await hits(four({}).replace('<main id="main">', '<main id="main" class="adm">'));
    assert.ok(['span.res-mark', 'span.ocard__sub', 'button.center-header__more'].every((s) => adm.includes(s)), adm.join());
  } finally {
    await browser.close();
  }
});

/** 시험 화면을 verify 와 같은 방식으로 재서 verify 보고서·디자인 점검 결과 모양으로 돌려준다. */
async function measure(browser, name, html) {
  const failures = [];
  const design = { path: `/${name}/`, widths: {} };
  for (const width of REQUIRED_WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await p.setContent(html);
    const layout = await p.evaluate(inspectLayout, { minTap: 44, minFont: 16, sections: ['main'], viewportWidth: width });
    const push = (kind, items) => items.length && failures.push({ route: name, path: `/${name}/`, width, kind, items });
    push('overflow', layout.overflow);
    push('tap', layout.tap);
    push('input', layout.input);
    push('section', layout.missing.map((id) => `#${id}`));
    const axe = await new AxeBuilder({ page: p }).analyze();
    push('axe', axe.violations.map((v) => `${v.id}: ${v.help}`));
    if (width === 360 || width === 1440) design.widths[width] = await p.evaluate(probePage);
    await ctx.close();
  }
  return { failures, design };
}

test('어긴 화면은 감점·즉시 불합격, 바른 화면은 기계 항목 만점', { timeout: 120_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const routes = Object.keys(FIXTURES).map((name) => ({ name, path: `/${name}/` }));
    const verify = { routes: routes.map((r) => r.path), widths: REQUIRED_WIDTHS, failures: [] };
    const design = { routes: {} };
    for (const r of routes) {
      const m = await measure(browser, r.name, FIXTURES[r.name]);
      verify.failures.push(...m.failures);
      design.routes[r.name] = m.design;
    }
    const inp = { routes, verify, design, static: null, placeholders: null, lighthouse: null, lighthouseFile: '-', review: null, runs: {}, map: { routes: {} } };
    const site = { fails: [], unchecked: [] };
    const good = scoreRoute(inp, routes[0], site);
    const bad = scoreRoute(inp, routes[1], site);

    // 바른 화면: 기계로 잰 칸은 만점
    assert.equal(good.items.mobile.score, 20, JSON.stringify(good.items.mobile.details));
    assert.equal(good.items.a11y.score, 10, JSON.stringify(good.items.a11y.details));
    for (const id of ['D1', 'D2', 'D3', 'D4', 'D5']) assert.equal(good.items.design.details.find((x) => x.id === id).points, 2, id);
    assert.equal(good.instant.length, 0);

    // 어긴 화면: 360px 가로 스크롤 → 즉시 불합격, 휴대폰 사용성 70% 미달, 대비 위반 감점, 토큰 밖 색 0점
    assert.ok(bad.instant.some((f) => f.id === 'F6'), JSON.stringify(bad.instant));
    assert.equal(bad.verdict, '불합격(즉시)');
    const mob = Object.fromEntries(bad.items.mobile.details.map((x) => [x.id, x.points]));
    assert.equal(mob.overflow, 0, '6개 폭 모두 넘침 → 8점 모두 감점');
    assert.ok(mob.tap <= 7, `터치 미달 감점 ${mob.tap}`);
    assert.equal(mob.input, 2, '입력 글자 미달 1개 → -2');
    assert.ok(bad.items.mobile.score < 20 * 0.7);
    assert.ok(bad.items.a11y.details.find((x) => x.id === 'axe').note.includes('color-contrast'));
    assert.ok(bad.items.a11y.score <= 7);
    assert.equal(bad.items.design.details.find((x) => x.id === 'D1').points, 0);
    assert.match(bad.items.design.details.find((x) => x.id === 'D1').note, /255,0,0/);
    assert.equal(bad.pass, false);

    // 판단 항목·나머지 측정이 없으면 미채점이고 합격이 아니다
    assert.equal(good.pass, false);
    assert.equal(good.total, null);
    assert.ok(good.unscored.includes('design') && good.unscored.includes('speed'));
  } finally {
    await browser.close();
  }
});

const baseInputs = () => ({
  routes: [{ name: 'p', path: '/p/' }],
  verify: { routes: ['/p/'], widths: REQUIRED_WIDTHS, failures: [] },
  static: { routes: { p: { path: '/p/', links: 3, brokenLinks: [], banned: [], hqClaims: [] } }, site: { secrets: [], consentConstraint: true } },
  design: {
    routes: {
      p: {
        widths: Object.fromEntries(
          [360, 1440].map((w) => [w, { colors: [], fonts: [{ family: 'Pretendard', examples: [] }], headings: { h1: 1, skips: [] }, radius: [], decor: [] }]),
        ),
      },
    },
  },
  placeholders: [],
  lighthouse: { pages: [{ key: 'p', path: '/p/', medianScore: 95, min: 94, max: 96, scores: [94, 95, 95, 96, 95], median: { lcp: 2000 } }] },
  lighthouseFile: '-',
  review: {
    routes: {
      p: {
        design: Object.fromEntries(['J1', 'J2', 'J3', 'J4', 'J5'].map((k) => [k, { ok: true, evidence: '[시험] 캡처' }])),
        content: Object.fromEntries(['J6', 'J7', 'J8'].map((k) => [k, { ok: true, evidence: '[시험] 파일:줄' }])),
        code: { J9: { ok: true, evidence: '[시험]' }, J10: { ok: true, evidence: '[시험]' } },
      },
    },
    site: { F3: { violation: false, evidence: '[시험] 권한 규칙 검토' } },
  },
  runs: Object.fromEntries(['check-types', 'check-style', 'check-lint', 'check-rules', 'check-selftest', 'flow'].map((id) => [id, { id, ok: true, exitCode: 0, tests: [{ name: '흐름 시험', ok: true }], tail: [] }])),
  map: { routes: { p: { flows: [{ run: 'flow', test: '흐름' }] } }, site: { permissionTests: [], consentTests: [] } },
});

test('모든 측정이 만점이면 100점 합격', () => {
  const out = scoreAll(baseInputs());
  assert.equal(out.results[0].total, 100, JSON.stringify(out.results[0].reasons));
  assert.equal(out.results[0].pass, true);
});

test('총점이 합격선(95) 이상이어도 한 항목이 70% 미달이면 불합격', () => {
  const inp = baseInputs();
  // 판단 항목 J6·J7 아니오 → 내용 정확성 10 - 4 = 6 (70% 미달), 총점 96
  inp.review.routes.p.content.J6 = { ok: false, evidence: '[시험] 오탈자' };
  inp.review.routes.p.content.J7 = { ok: false, evidence: '[시험] 문서와 다름' };
  const r = scoreAll(inp).results[0];
  assert.equal(r.total, 96);
  assert.equal(r.pass, false);
  assert.deepEqual(r.lowItems, ['content']);
});

test('속도 계산식: 성능 70점·LCP 3.25초 → 5 + 2.5', () => {
  const inp = baseInputs();
  inp.lighthouse.pages[0] = { ...inp.lighthouse.pages[0], medianScore: 70, median: { lcp: 3250 } };
  const r = scoreAll(inp).results[0];
  assert.equal(r.items.speed.score, 7.5);
});

test('Lighthouse 5회 미만은 미채점', () => {
  const inp = baseInputs();
  inp.lighthouse.pages[0].scores = [95, 95, 95];
  const r = scoreAll(inp).results[0];
  assert.equal(r.items.speed.score, null);
  assert.equal(r.verdict, '판정 보류(미채점)');
});

test('Lighthouse 흔들림 10점 초과·LCP 없음(측정 못 함)은 0점이 아니라 미채점', () => {
  const shaky = baseInputs();
  shaky.lighthouse.pages[0] = { ...shaky.lighthouse.pages[0], min: 80, max: 95, scores: [80, 80, 80, 95, 95] };
  assert.equal(scoreAll(shaky).results[0].items.speed.score, null);
  const none = baseInputs();
  none.lighthouse.pages[0] = { ...none.lighthouse.pages[0], medianScore: 0, min: 0, max: 0, scores: [0, 0, 0, 0, 0], median: { lcp: null } };
  const r = scoreAll(none).results[0];
  assert.equal(r.items.speed.score, null);
  assert.equal(r.verdict, '판정 보류(미채점)');
});

/** baseInputs 의 경로 'p' 를 다른 이름·응답 코드로 바꾼다(Lighthouse 측정 못 함 = LCP 없음). */
function unmeasuredRoute(name, status) {
  const inp = baseInputs();
  const rename = (obj) => ({ [name]: obj.p });
  inp.routes = [{ name, path: '/x/', ...(status ? { status } : {}) }];
  inp.verify.routes = ['/x/'];
  inp.static.routes = rename(inp.static.routes);
  inp.design.routes = rename(inp.design.routes);
  inp.review.routes = rename(inp.review.routes);
  inp.map.routes = rename(inp.map.routes);
  inp.lighthouse.pages = [{ key: name, path: '/x/', medianScore: 0, min: 0, max: 0, scores: [0, 0, 0, 0, 0], median: { lcp: null } }];
  return inp;
}

test('속도 항목 제외는 not-found(404) 하나뿐(2026-12-06 원장님 결정, 넓히려면 기준 변경)', () => {
  assert.deepEqual(Object.keys(SPEED_EXCLUDED_ROUTES), ['not-found']);
  assert.equal(SPEED_EXCLUDED_ROUTES['not-found'].status, 404);
});

test('not-found(404): 속도를 빼고 남은 85점 만점 비율로 100점 환산해 판정이 나온다', () => {
  const r = scoreAll(unmeasuredRoute('not-found', 404)).results[0];
  assert.equal(r.items.speed.excluded, true);
  assert.deepEqual(r.excluded, ['speed']);
  assert.deepEqual(r.unscored, []);
  assert.equal(r.countedMax, 85);
  assert.equal(r.total, 100);
  assert.equal(r.verdict, '합격');
  assert.ok(r.reasons.some((s) => s.includes('속도 항목 제외')), JSON.stringify(r.reasons));
  // 기록에 "속도 항목 제외"가 드러난다
  const md = toMarkdown({ site: { fails: [], unchecked: [] }, results: [r] }, { date: '-', commit: '-', reviewFile: '-', lighthouseFile: '-' });
  assert.match(md, /\| 제외 \|/);
  assert.match(md, /100\(속도 항목 제외: 85\/85 환산\)/);
  assert.match(md, /속도 항목 제외/);
});

test('not-found 환산 점수에도 합격선(95·항목 70%)은 그대로', () => {
  // 내용 정확성 J8 아니오 → 83/85 → 97.6 합격
  const a = unmeasuredRoute('not-found', 404);
  a.review.routes['not-found'].content.J8 = { ok: false, evidence: '[시험] 출처 없음' };
  const ra = scoreAll(a).results[0];
  assert.equal(ra.knownSum, 83);
  assert.equal(ra.total, 97.6);
  assert.equal(ra.pass, true);
  // 디자인 J1·J3·J4 아니오 → 79/85 → 92.9 총점 미달
  const b = unmeasuredRoute('not-found', 404);
  for (const k of ['J1', 'J3', 'J4']) b.review.routes['not-found'].design[k] = { ok: false, evidence: '[시험] 규격 다름' };
  const rb = scoreAll(b).results[0];
  assert.equal(rb.total, 92.9);
  assert.equal(rb.verdict, '불합격');
  assert.ok(rb.reasons.includes('총점 92.9 < 95'), JSON.stringify(rb.reasons));
  // 내용 정확성 J6·J7 아니오 → 6/10(70% 미달) → 총점 환산 95.3 이어도 불합격
  const c = unmeasuredRoute('not-found', 404);
  for (const k of ['J6', 'J7']) c.review.routes['not-found'].content[k] = { ok: false, evidence: '[시험] 오탈자' };
  const rc = scoreAll(c).results[0];
  assert.equal(rc.total, 95.3);
  assert.equal(rc.pass, false);
  assert.deepEqual(rc.lowItems, ['content']);
  // 다른 항목이 미채점이면 여전히 판정 보류
  const e = unmeasuredRoute('not-found', 404);
  e.review = null;
  const re = scoreAll(e).results[0];
  assert.equal(re.total, null);
  assert.equal(re.verdict, '판정 보류(미채점)');
});

test('제외 경로가 아니면 측정 실패는 여전히 미채점·판정 보류', () => {
  // 다른 경로의 LCP 없음
  const other = scoreAll(unmeasuredRoute('hub', 200)).results[0];
  assert.equal(other.items.speed.excluded, undefined);
  assert.equal(other.items.speed.score, null);
  assert.deepEqual(other.excluded, []);
  assert.equal(other.verdict, '판정 보류(미채점)');
  // 같은 이름이어도 응답 코드가 404 가 아니면 빼지 않는다
  const notFound200 = scoreAll(unmeasuredRoute('not-found', 200)).results[0];
  assert.equal(notFound200.items.speed.score, null);
  assert.equal(notFound200.verdict, '판정 보류(미채점)');
});

test('흐름 시험이 없거나 기록이 없으면 기능 정확성 미채점, 실패하면 비율만큼', () => {
  const inp = baseInputs();
  inp.map.routes.p.flows = [];
  assert.equal(scoreAll(inp).results[0].items.function.score, null);
  const inp2 = baseInputs();
  inp2.runs.flow.tests = [{ name: '흐름 시험 1', ok: true }, { name: '흐름 시험 2', ok: false }];
  assert.equal(scoreAll(inp2).results[0].items.function.score, 16);
});

test('읽기 전용 페이지(interactive=false)는 흐름 배점을 나눠 20점 만점', () => {
  const inp = baseInputs();
  inp.map.routes.p = { interactive: false, flows: [] };
  assert.equal(scoreAll(inp).results[0].items.function.score, 20);
});

test('증거 없는 판단 칸은 미채점', () => {
  const inp = baseInputs();
  inp.review.routes.p.design.J2 = { ok: true, evidence: '' };
  assert.equal(scoreAll(inp).results[0].items.design.score, null);
});

test('사이트 즉시 불합격: 비밀 키·동의 제약 없음·권한 검토 없음', () => {
  const inp = baseInputs();
  inp.static.site.secrets = [{ file: 'x.js', line: 1, kind: 'JWT(role=service_role)' }];
  inp.static.site.consentConstraint = false;
  delete inp.review.site;
  const s = siteInstant(inp, inp.review);
  assert.deepEqual(s.fails.map((f) => f.id).sort(), ['F2', 'F4']);
  assert.equal(s.unchecked.length, 1);
  const r = scoreAll(inp).results[0];
  assert.equal(r.verdict, '불합격(즉시)');
});

test('본사 실적·비밀 키 패턴', () => {
  assert.equal(hqResultClaims('[시험] 와이즈만 전국 합격생 1,234명').length, 1);
  assert.equal(hqResultClaims('[시험] 송도센터 합격 3명').length, 0);
  const payload = (role) => Buffer.from(JSON.stringify({ role })).toString('base64url');
  const jwt = (role) => `eyJhbGciOiJIUzI1NiJ9.${payload(role)}.c2lnbmF0dXJlc2lnbmF0dXJl`;
  assert.equal(secretFindings('a.js', `const k = '${jwt('anon')}'`).length, 0, 'anon 키는 공개 키');
  assert.equal(secretFindings('a.js', `const k = '${jwt('service_role')}'`).length, 1);
  assert.equal(secretFindings('src/a.ts', "const password = 'hunter22'").length, 1);
  assert.equal(secretFindings('src/__tests__/a.ts', "const password = 'hunter22'").length, 0, '시험 파일의 가짜 비밀번호는 제외');
});

test('시험 출력 줄 읽기(record)', () => {
  const out = ['✔ 가 (1ms)', '✖ 나 (2ms)', '✓ 다', '✗ 라', '✖ failing tests:', '✖ 나 (2ms)'].join('\n');
  assert.deepEqual(parseTests(out), [
    { name: '가', ok: true },
    { name: '나', ok: false },
    { name: '다', ok: true },
    { name: '라', ok: false },
  ]);
});

test('가짜 글 빌드 경로("build": "fake")의 측정 결과를 배포용 빌드 결과와 합친다 — verify · 정적 점검 · 디자인 점검 · 자리표시', async () => {
  const { mergeVerify, mergeRoutes, mergePages } = await import('../score.mjs');
  const a = { passed: true, routes: ['/'], widths: [360, 390, 430, 768, 1024, 1440], failures: [] };
  const b = { passed: false, routes: ['/songdo/notices/231/'], widths: [360, 390, 430, 768, 1024, 1440], failures: [{ route: 'center-songdo-event-notice', kind: 'tap' }] };
  const v = mergeVerify(a, b);
  assert.deepEqual(v.routes, ['/', '/songdo/notices/231/']);
  assert.equal(v.passed, false);
  assert.equal(v.failures.length, 1);
  assert.deepEqual(mergeVerify(a, { ...b, widths: [360] }).widths, [360], '한쪽이 덜 잰 폭은 빠진다(미채점으로 드러남)');
  assert.equal(mergeVerify(a, null), a);
  assert.equal(mergeVerify(null, b), b);
  const s = mergeRoutes({ routes: { hub: { links: 1 } }, site: { secrets: [] } }, { routes: { 'notices-event': { links: 2 } }, site: { secrets: ['x'] } });
  assert.deepEqual(Object.keys(s.routes), ['hub', 'notices-event']);
  assert.deepEqual(s.site.secrets, [], '사이트 점검은 배포용 빌드 것');
  assert.deepEqual(mergePages([{ path: '/', items: [] }], [{ path: '/', items: [1] }, { path: '/notices/234/', items: [] }]).map((p) => p.path), ['/', '/notices/234/']);
});

test('조각 시험 기록(editor-e2e-shard-1 · -2)을 editor-e2e 하나로 합친다 — 전체 기록이 있으면 그대로', async () => {
  const score = await import('../score.mjs');
  const mergeShardRuns = (runs) => score.mergeShardRuns(runs, { 'editor-e2e': 2 });
  const one = { id: 'editor-e2e-shard-1', command: 'a', exitCode: 0, ok: true, durationMs: 5, tests: [{ name: '가', ok: true }], tail: ['1'] };
  const two = { id: 'editor-e2e-shard-2', command: 'b', exitCode: 1, ok: false, durationMs: 9, tests: [{ name: '나', ok: false }], tail: ['2'] };
  const merged = mergeShardRuns({ 'editor-e2e-shard-2': two, 'editor-e2e-shard-1': one, 'posts-e2e': { ok: true } })['editor-e2e'];
  assert.deepEqual(merged.tests.map((t) => t.name), ['가', '나'], '조각 순서대로 이어 붙임');
  assert.deepEqual([merged.ok, merged.exitCode, merged.durationMs], [false, 1, 9]);
  assert.deepEqual(merged.shards, ['editor-e2e-shard-1', 'editor-e2e-shard-2']);
  assert.equal(mergeShardRuns({ 'editor-e2e-shard-1': one, 'editor-e2e-shard-2': { ...two, exitCode: 0, ok: true } })['editor-e2e'].ok, true);
  const full = { id: 'editor-e2e', ok: true, tests: [] };
  assert.equal(mergeShardRuns({ 'editor-e2e': full, 'editor-e2e-shard-1': one })['editor-e2e'], full, 'PC 전체 기록은 그대로');
  assert.equal(mergeShardRuns({ 'posts-e2e': { ok: true } })['editor-e2e'], undefined);
});

test('시험 조각 기록이 빠지면 남은 조각이 통과했어도 실패 · 몇 개를 받았는지 적음(PR 354 채점 −1.0)', async () => {
  const { mergeShardRuns, missingShards } = await import('../score.mjs');
  const part = (n) => ({ id: `reserve-e2e-shard-${n}`, command: 'a', exitCode: 0, ok: true, tests: [{ name: `시험 ${n}`, ok: true }], tail: [] });
  const totals = { 'reserve-e2e': 2 };
  const one = { 'reserve-e2e-shard-1': part(1) };
  const both = { ...one, 'reserve-e2e-shard-2': part(2) };
  const note = 'reserve-e2e: 조각 2개 중 1개만 받음(2번 기록 없음)';
  const merged = mergeShardRuns(one, totals)['reserve-e2e'];
  assert.deepEqual([merged.ok, merged.exitCode, merged.tail.at(-1)], [false, 1, note]);
  assert.equal(mergeShardRuns(both, totals)['reserve-e2e'].ok, true);
  assert.deepEqual(missingShards(one, totals), [{ base: 'reserve-e2e', note }]);
  assert.deepEqual(missingShards(both, totals), []);
  assert.equal(missingShards({}, totals)[0].note, 'reserve-e2e: 조각 2개 중 0개만 받음(1 · 2번 기록 없음)', '하나도 없어도 알림');
  assert.deepEqual(missingShards({ 'reserve-e2e': part(1) }, totals), [], 'PC 에서 전체로 돈 기록');
  const empty = { ...both, 'reserve-e2e-shard-2': { ...part(2), tests: [] } };
  const zero = 'reserve-e2e: 조각 2개 중 1개만 받음(2번 시험 0개)';
  assert.deepEqual(missingShards(empty, totals), [{ base: 'reserve-e2e', note: zero }], '시험 0개가 적힌 조각(PR 357 채점 감점 2)');
  assert.equal(mergeShardRuns(empty, totals)['reserve-e2e'].ok, false);
  assert.deepEqual(missingShards({ 'verify-shard-1': { ok: true, tests: [] } }, { verify: 1 }), [], 'verify 는 시험 줄을 적지 않는다');
});

test('조각이 아닌 시험 기록이 빠지거나 시험이 0개여도 --ci 는 실패(PR 357 채점 감점 1)', async () => {
  const { SINGLE_RUNS, UNCOUNTED_RUNS, PRINTED_COUNTS, SHARD_TOTALS, missingSingles, missingShards, loadInputs } = await import('../score.mjs');
  const rec = { ok: true, exitCode: 0, tests: [{ name: '시험', ok: true }] };
  const printed = (n, count) => (n === 'navy-contrast' ? `남색 기울기 위 글자 대비 통과: 글자 칸 ${count}개, 가장 낮은 곳` : `${n}: ${count}/${count} 통과 (화면)`);
  const all = Object.fromEntries(SINGLE_RUNS.map((n) => [n, UNCOUNTED_RUNS.has(n) ? { ...rec, tests: [] } : PRINTED_COUNTS[n] ? { ...rec, tests: [], tail: [printed(n, 344)] } : rec]));
  assert.deepEqual(missingSingles(all), []);
  for (const n of Object.keys(PRINTED_COUNTS)) {
    const zero = [{ base: n, note: `${n}: 시험 0개` }];
    assert.deepEqual(missingSingles({ ...all, [n]: { ...all[n], tail: [printed(n, 0)] } }), zero, `${n}: 0/0 통과`);
    assert.deepEqual(missingSingles({ ...all, [n]: { ...all[n], tail: ['끝'] } }), zero, `${n}: 센 수를 적지 않음`);
  }
  for (const n of SINGLE_RUNS) {
    assert.deepEqual(missingSingles({ ...all, [n]: undefined }), [{ base: n, note: `${n}: 기록 없음` }], n);
    assert.equal(missingSingles({ ...all, [n]: { ...rec, tests: [], tail: [] } }).length, UNCOUNTED_RUNS.has(n) ? 0 : 1, `${n}: 시험 0개`);
  }
  // 파일로 읽는 길까지: 기록 하나를 빼고 읽으면 빠진 이름이 나온다
  const [{ default: os }, { default: path }] = await Promise.all([import('node:os'), import('node:path')]);
  const { mkdtemp, mkdir, rm, writeFile } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(os.tmpdir(), 'score-test-'));
  try {
    const dir = `${root}/reports/quality/runs`;
    await mkdir(dir, { recursive: true });
    await mkdir(`${root}/verify`);
    await writeFile(`${root}/verify/routes.json`, '{"routes":[]}');
    for (const n of SINGLE_RUNS) if (n !== 'posts-e2e') await writeFile(`${dir}/${n}.json`, JSON.stringify(all[n]));
    for (const [n, total] of Object.entries(SHARD_TOTALS)) for (let i = 1; i <= total; i += 1) await writeFile(`${dir}/${n}-shard-${i}.json`, JSON.stringify(rec));
    assert.deepEqual((await loadInputs({ root })).missingRuns, [{ base: 'posts-e2e', note: 'posts-e2e: 기록 없음' }]);
    // 마지막 자리: 실제 명령이 빠진 기록이 있으면 1, 다 있으면 0 으로 끝난다(PR 363 채점 감점 2)
    const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../score.mjs', import.meta.url)), '--ci', '--root', root], { encoding: 'utf8' });
    const gone = run();
    assert.equal(gone.status, 1, gone.stdout + gone.stderr);
    assert.match(gone.stderr, /시험 기록이 빠졌습니다 — posts-e2e: 기록 없음/);
    await writeFile(`${dir}/posts-e2e.json`, JSON.stringify(all['posts-e2e']));
    const full = run();
    assert.equal(full.status, 0, full.stdout + full.stderr);
  } finally {
    await rm(root, { recursive: true });
  }
  assert.equal(missingShards({}).length, 3);
});

test('앞 갈래가 실패 · 취소 · 돌지 않음이면 품질 채점도 실패로 끝난다(PR 354 채점 4절)', async () => {
  const { notPassed } = await import('../needs.mjs');
  const ok = { result: 'success', outputs: {} };
  assert.deepEqual(notPassed({ static: ok, 'e2e-editor': ok }), []);
  assert.deepEqual(notPassed({ static: ok, 'e2e-editor': { result: 'failure' }, 'e2e-forms': { result: 'cancelled' }, 'e2e-ui': { result: 'skipped' } }), [
    'e2e-editor: 실패',
    'e2e-forms: 취소됨(시간 제한 포함)',
    'e2e-ui: 돌지 않음',
  ]);
  const run = (needs) => spawnSync(process.execPath, [fileURLToPath(new URL('../needs.mjs', import.meta.url))], { env: { ...process.env, NEEDS: needs }, encoding: 'utf8' });
  assert.equal(run(JSON.stringify({ static: ok })).status, 0);
  const bad = run(JSON.stringify({ static: ok, 'e2e-forms': { result: 'cancelled' } }));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /2개 가운데 1개가 통과하지 못했습니다[\s\S]*e2e-forms: 취소됨/);
  assert.equal(run('').status, 1, '결과를 못 받으면 통과로 치지 않는다');
});

test('감춘 센터(verify): 고유 주소는 404 기대 · 센터 id 섹션은 뺌 · 흔적이 있으면 잡고 없으면 통과', { timeout: 60_000 }, async () => {
  const hidden = hiddenCentersOf([
    { id: 'songdo', name: '송도센터' },
    { id: 'sanbon', name: '산본센터', is_visible: false },
  ]);
  assert.deepEqual(hidden, [{ id: 'sanbon', name: '산본센터', short: '산본' }]);
  const ids = hidden.map((c) => c.id);
  assert.deepEqual(routeForCenters({ name: 'center-sanbon', center: 'sanbon', path: '/sanbon/', sections: ['about'] }, ids), { name: 'center-sanbon', center: 'sanbon', path: '/sanbon/', status: 404, sections: ['centers'] });
  assert.deepEqual(routeForCenters({ name: 'center-songdo', center: 'songdo', path: '/songdo/', sections: ['about'] }, ids).sections, ['about']);
  assert.deepEqual(routeForCenters({ name: 'privacy', path: '/privacy/', sections: ['common', 'songdo', 'sanbon'] }, ids).sections, ['common', 'songdo']);
  assert.deepEqual(routeForCenters({ name: 'privacy', path: '/privacy/', sections: ['sanbon'] }, []).sections, ['sanbon'], '감춘 센터가 없으면 그대로');

  const browser = await chromium.launch();
  try {
    const p = await browser.newPage();
    await p.setContent(page('<p>[시험] 송도 · 청라 · 시흥배곧 · 김포한강</p><a href="/songdo/">송도센터</a><select><option value="songdo">송도센터</option></select>'));
    assert.deepEqual(await p.evaluate(inspectHiddenCenters, hidden), []);
    await p.setContent(
      page(
        '<a href="/sanbon/">링크</a><a href="/results/?center=sanbon">실적</a><select><option value="sanbon">고르기</option></select><section id="sanbon"></section><p>송도 · 산본</p><div data-names="{&quot;sanbon&quot;:&quot;x&quot;}"></div><template><p>산본</p></template>',
      ),
    );
    const found = await p.evaluate(inspectHiddenCenters, hidden);
    for (const want of ['a[href^="/sanbon/"]', 'center=sanbon', 'option[value="sanbon"]', '[id="sanbon"]', '문서 글자에 "산본"', 'div[data-names]']) {
      assert.ok(found.some((x) => x.includes(want)), `${want} — ${JSON.stringify(found)}`);
    }
  } finally {
    await browser.close();
  }
});
