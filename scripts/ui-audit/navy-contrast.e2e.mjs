/**
 * 남색 기울기 위 글자 실제 픽셀 대비 시험(ci:local --with-e2e 의 navy-contrast 단계, CI e2e-hub 갈래).
 *
 * 왜: 남색 기울기(--g-navy) 위에 반투명 칸(흰 10% 등)을 겹친 구역은 axe 가 바탕 색을 계산하지 못해 "판단 보류"로 넘긴다.
 * PR #263 채점(2026-12-18)에서 통합 메인 "목표별 트랙" 칸의 골드 · 옅은 글자가 실제 픽셀로 3.65~4.36 이었는데 CI 가 잡지 못했다.
 * 그래서 글자를 투명하게 만든 실제 화면을 찍어, 글자 칸 안에서 가장 불리한 바탕 픽셀과 글자 색의 대비를 잰다.
 *
 * 대상: 통합 메인 · 센터 메인(송도 · 청라) × 360 · 1280, 맨 위 넘김 화면은 장면마다. 조상 가운데 남색 기울기 바탕이 있는 글자 전부(그 안의 반투명 · 꽉 찬 칸 포함)
 *   (첫 화면 · 넘김 장면 숫자 칸 · 목표별 트랙 · 센터 과목 알약 · 로드맵). 사진 위 글자(글자 가운데 아래에 그림이 있는 것)는 뺀다.
 *   공지 카드 사진 위 글자(.pcard__over)는 글자 둘레 선까지 넣고 재야 해 바탕만 재는 이 시험에 맞지 않는다 — 선까지 넣은 대비는 src/components/posts/tests/find.e2e.mjs 가 잰다.
 * 기준: WCAG 4.5:1, 큰 글자(24px 이상 또는 18.66px 이상 굵게) 3:1.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/navy-contrast.e2e.mjs   (포트 NAVY_CONTRAST_PORT, 기본 4496)
 * 출력: 통과면 한 줄, 실패면 걸린 곳만(종료 코드 1). 잰 값 전체: reports/navy-contrast/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, launch, openPage, settle, startPreview } from './harness.mjs';

const PORT = Number(process.env.NAVY_CONTRAST_PORT ?? 4496);
const ROUTES = ['/', '/songdo/', '/cheongna/'];
const WIDTHS = [360, 1280];

const lin = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const ratio = (a, b) => {
  const A = lum(a);
  const B = lum(b);
  return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05);
};
const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

/** 브라우저 안: 남색 기울기 위 글자 칸(문서 좌표) */
function gradientTexts() {
  const out = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (seen.has(el) || el.closest('.sr-only')) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const rg = document.createRange();
    rg.selectNodeContents(t);
    const r = rg.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    let e = el;
    let grad = false;
    while (e) {
      const s = getComputedStyle(e);
      if (/gradient/.test(s.backgroundImage) && !/url\(/.test(s.backgroundImage) && /rgb/.test(s.backgroundImage)) {
        grad = true;
        break;
      }
      // 꽉 찬 칸(트랙 칸 등)도 기울기 구역 안이면 잰다 — 바탕 색이 칸마다 달라도 실제 픽셀로 본다
      e = e.parentElement;
    }
    if (!grad) continue;
    // 사진 위 글자는 뺀다(사진 카드 · 장면 사진)
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cy < 0 || cy > innerHeight) {
      // 화면 밖: 문서 좌표로만 판단 — 그림 조상 · 형제가 있는 카드면 뺀다
      if (el.closest('a.ocard, [data-hc-media], picture, .pcard__over')) continue;
    } else if (document.elementsFromPoint(cx, cy).some((x) => x.tagName === 'IMG' || x.tagName === 'PICTURE' || x.tagName === 'VIDEO')) continue;
    const m = cs.color.match(/[\d.]+/g).map(Number);
    out.push({
      txt: t.textContent.replace(/\s+/g, ' ').trim().slice(0, 30),
      tag: `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`,
      fg: m.slice(0, 3),
      alpha: m.length > 3 ? m[3] : 1,
      size: parseFloat(cs.fontSize),
      wt: parseInt(cs.fontWeight, 10),
      x: r.left + scrollX,
      y: r.top + scrollY,
      w: r.width,
      h: r.height,
    });
  }
  return out;
}

const fails = [];
const values = [];
const { base, stop } = await startPreview(PORT);
const browser = await launch();
let code = 0;
try {
  for (const route of ROUTES) {
    for (const width of WIDTHS) {
      const { page, context, errors } = await openPage(browser, base + route, { width, height: 800, reduce: true });
      await settle(page);
      await page.addStyleTag({ content: '*{content-visibility:visible!important}' });
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForSelector('.hc[data-ready]');
      const n = Number(await page.locator('[data-hc-total]').first().textContent());
      for (let i = 0; i < n; i += 1) {
        if (i > 0) {
          await page.evaluate(() => document.querySelector('[data-hc-next]').click());
          await page.waitForTimeout(200);
        }
        await page.evaluate(() => {
          document.activeElement?.blur();
          scrollTo(0, 0);
        });
        const boxes = await page.evaluate(gradientTexts);
        const hide = await page.addStyleTag({ content: '*{color:transparent!important;text-shadow:none!important;-webkit-text-stroke:0!important;caret-color:transparent!important}' });
        await page.waitForTimeout(100);
        const buf = await page.screenshot({ fullPage: true, animations: 'disabled' });
        await hide.evaluate((el) => el.remove());
        const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        for (const b of boxes) {
          if (b.alpha < 1) continue;
          let worst = null;
          for (let y = Math.max(0, Math.floor(b.y)); y < Math.min(info.height, Math.ceil(b.y + b.h)); y += 1) {
            for (let x = Math.max(0, Math.floor(b.x)); x < Math.min(info.width, Math.ceil(b.x + b.w)); x += 1) {
              const k = (y * info.width + x) * 3;
              const c = [data[k], data[k + 1], data[k + 2]];
              const r = ratio(b.fg, c);
              if (!worst || r < worst.r) worst = { r, c };
            }
          }
          if (!worst) continue;
          const large = b.size >= 24 || (b.size >= 18.66 && b.wt >= 700);
          const need = large ? 3 : 4.5;
          const key = `${route} ${width} "${b.txt}"`;
          if (values.some((v) => v.key === key)) continue;
          values.push({ key, tag: b.tag, fg: hex(b.fg), bg: hex(worst.c), r: Number(worst.r.toFixed(2)), need, slide: i + 1 });
          if (worst.r < need) fails.push(`${key} ${b.tag}: 글자 ${hex(b.fg)} / 바탕 ${hex(worst.c)} = ${worst.r.toFixed(2)} < ${need}`);
        }
      }
      if (errors.length) fails.push(`${route} ${width}: 페이지 오류 ${errors.join(' | ')}`);
      await context.close();
    }
  }
  if (values.length < 40) fails.push(`잰 글자 칸이 ${values.length}개뿐 — 기울기 구역을 찾지 못함(시험 고장)`);
  if (!values.some((v) => v.tag.startsWith('p.tracks__programs'))) fails.push('목표별 트랙 과정 글자를 재지 못함(시험 고장)');
  // 센터 로드맵 머리 설명글(15px 보통 굵기, 기울기 밝은 쪽): 센터 화면 · 폭마다 꼭 잰다(방문자 점검 2026-12-19 다5 — 점검 도구가 1280 에서 4.39 로 읽은 글).
  // 그 4.39 는 720px 요소 상자 안에서 글자 속 픽셀이 0.4% 문턱 아래라 가장자리 색 번짐 픽셀(#BCACAC 근처)을 글자 색으로 잡은 값이었다 — 글자 색 #C8D2E2 / 가장 밝은 바탕 #264980 = 5.87
  for (const route of ROUTES.filter((r) => r !== '/')) {
    for (const width of WIDTHS) {
      if (!values.some((v) => v.tag === 'p.roadmap__lead' && v.key.startsWith(`${route} ${width} `))) fails.push(`${route} ${width}: 센터 로드맵 머리 설명글(p.roadmap__lead)을 재지 못함(시험 고장)`);
    }
  }
} catch (e) {
  fails.push(`시험 오류: ${e.stack ?? e}`);
} finally {
  await browser.close();
  stop();
}
const OUT = path.join(ROOT, 'reports', 'navy-contrast');
await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'values.json'), `${JSON.stringify(values, null, 1)}\n`);
if (fails.length) {
  console.error(`남색 기울기 위 글자 대비 실패 ${fails.length}건:\n${fails.join('\n')}`);
  code = 1;
} else {
  const min = values.reduce((a, v) => (v.r / v.need < a.r / a.need ? v : a), values[0]);
  console.log(`남색 기울기 위 글자 대비 통과: 글자 칸 ${values.length}개, 가장 낮은 곳 ${min.key} ${min.fg}/${min.bg} ${min.r}`);
}
process.exit(code);
