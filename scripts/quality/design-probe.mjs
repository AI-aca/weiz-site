/**
 * 디자인 일치 기계 점검(docs/18 2-3) — 배포용 빌드(dist)를 미리보기 서버로 띄워 폭 360·1440 에서 계산된 스타일을 모은다.
 * 결과: reports/quality/design-probe.json, 캡처 reports/quality/screens/{경로}-{폭}.png(검수용, 전체 길이)
 *
 * 경로·폭마다
 *   colors   : 토큰(--c-*) 밖 색(글자·글자 둘레 선·바탕·테두리·외곽선·SVG 칠/선). 토큰 색의 투명도 변형은 토큰으로 본다.
 *   fonts    : 글자가 있는 요소의 첫 글꼴 이름
 *   headings : 제목 단계 순서, h1 개수, 건너뛴 단계
 *   radius   : 0 · 확정 톤 토큰 값(방문자 18·20·12px, 관리자 14·10·12px) · 999px 이상(알약)이 아닌 모서리(자리를 정해 둔 둘은 뺀다 — SPOTS)
 *   decor    : 그림자·그라데이션·이모지. 확정 톤(남색 기울기, 사진 위 남색 받침, 관리자 PC 그림자)과 자리를 정해 둔 둘(SPOTS)은 뺀다
 *   spacing  : 섹션 위아래 여백 값, 본문 글자 왼쪽 끝 최솟값(검수 J1 증거)
 *   images   : 보이는 이미지 파일·alt(검수 J2 증거)
 *
 * 동작 줄이기(reduce)로 열어 모션이 끝난 상태를 잰다. 첫 화면 뒤 칸 그리기 미룸(content-visibility)은 풀고 잰다.
 *
 *   node scripts/quality/design-probe.mjs [--routes hub,privacy] [--widths 360,1440] [--base http://127.0.0.1:4331]
 *   --base 를 주면 서버를 띄우지 않고 그 주소를 잰다(자가 시험용).
 *   --fake: 가짜 글 빌드 뒤 "build": "fake" 경로만 잰다(가짜 Supabase 를 함께 띄움) → reports/quality/design-probe-fake.json.
 *           --fake 없이(배포용 빌드)는 그 경로를 건너뛴다.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { REVIEW_WIDTHS } from './config.mjs';
import { startFakeSupabase } from '../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'reports', 'quality');
const PORT = Number(process.env.QUALITY_PORT ?? 4331);

function list(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1].split(',').map((s) => s.trim()) : null;
}

export async function startPreview(port = PORT) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(port)],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`미리보기 서버가 종료됐습니다.\n${log}`);
    try {
      if ((await fetch(`${base}/`)).ok) return { child, base };
    } catch {
      // 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error(`미리보기 서버가 30초 안에 응답하지 않았습니다(포트 ${port}).\n${log}`);
}

/** 페이지 안에서 실행 */
export function probePage() {
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].filter((c) => !c.startsWith('astro-')).slice(0, 2);
    if (cls.length) s += `.${cls.join('.')}`;
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    return text ? `${s} "${text}"` : s;
  };
  const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: false });
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');

  // 색을 r,g,b,a 로 바꾸는 도구
  const ctx = document.createElement('canvas').getContext('2d');
  const rgba = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (m) {
      const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    // color(srgb …)·oklch 등은 캔버스로 sRGB 로 바꾼다
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const key = (v) => v.slice(0, 3).map((n) => Math.round(n)).join(',');

  // 토큰(--c-*) 값 모으기: 스타일시트의 사용자 정의 속성 이름 → 계산된 색
  const names = new Set();
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    const visit = (list) => {
      for (const r of list) {
        if (r.style) for (const p of r.style) if (p.startsWith('--c-')) names.add(p);
        if (r.cssRules) visit(r.cssRules);
      }
    };
    visit(rules);
  }
  const probe = document.createElement('span');
  document.body.append(probe);
  const tokens = {};
  for (const n of names) {
    probe.style.color = `var(${n})`;
    const v = rgba(getComputedStyle(probe).color);
    tokens[n] = key(v);
  }
  // 확정 톤(docs/18 2-3): 둥글기 · 기울기 · 그림자로 봐 주는 값. 페이지의 토큰에서 읽고, 토큰이 없는 페이지는 아무것도 봐 주지 않는다.
  const admin = Boolean(document.querySelector('.adm'));
  const rootStyle = getComputedStyle(document.documentElement);
  const has = (n) => rootStyle.getPropertyValue(n).trim() !== '';
  if (admin) {
    for (const n of ['--adm-page', '--adm-nav-on', '--adm-nav-hover'].filter(has)) {
      probe.style.color = `var(${n})`;
      tokens[n] = key(rgba(getComputedStyle(probe).color));
    }
  }
  const okRadius = new Set((admin ? ['--adm-r-card', '--adm-r', '--radius-sm'] : ['--radius', '--radius-img', '--radius-sm']).map((n) => parseFloat(rootStyle.getPropertyValue(n))));
  probe.style.backgroundImage = has('--g-navy') ? 'var(--g-navy)' : 'none';
  const navyGradient = getComputedStyle(probe).backgroundImage;
  probe.style.boxShadow = admin && has('--adm-shadow-pc') ? 'var(--adm-shadow-pc)' : 'none';
  const adminShadow = getComputedStyle(probe).boxShadow;
  /** 계산된 값 속의 색이 모두 그 토큰 색이거나(투명도는 달라도 됨) 완전히 투명한가 */
  const onlyColor = (value, token) => {
    const found = value.match(/(?:rgba?|color|oklab|oklch|lab|lch|hsla?)\([^()]*\)/g) ?? [];
    return found.length > 0 && found.every((c) => {
      const srgb = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(c);
      const v = srgb ? [srgb[1] * 255, srgb[2] * 255, srgb[3] * 255, srgb[4] === undefined ? 1 : Number(srgb[4])] : rgba(c);
      return v[3] === 0 || (tokens[token] !== undefined && key(v) === tokens[token]);
    });
  };
  // SPOTS: 그 자리에서 그 값일 때만 봐 주는 넷(docs/18 2-3 "자리를 정해 둔 값", 2026-12-26). 방문자 화면만. 값이 조금이라도 다르거나 다른 자리면 걸린다.
  const spotOn = !admin && has('--radius');
  const computed = (prop, value) => {
    probe.style[prop] = '';
    probe.style[prop] = value;
    return getComputedStyle(probe)[prop];
  };
  const dim = (pct) => `color-mix(in srgb, var(--c-ink) ${pct}%, transparent)`;
  const SPOTS = [
    // 글 카드 안의 표 그림 · 빈 종이
    { at: '.pcard__tbl > .pcard__tbl-sheet, .pcard__blank > .pcard__blank-sheet', prop: 'radius', value: '10px' },
    // 실적 화면의 "우" · "조" 표시
    { at: '.res .res-mark', prop: 'radius', value: '4px' },
    // 센터 메뉴 띠 양 끝의 "메뉴가 더 있음" 번짐
    { at: '.center-header .center-header__more:not(.center-header__more--prev)', prop: 'backgroundImage', value: computed('backgroundImage', 'linear-gradient(to right, transparent 12px, var(--c-bg) 24px)') },
    { at: '.center-header .center-header__more--prev', prop: 'backgroundImage', value: computed('backgroundImage', 'linear-gradient(to left, transparent 12px, var(--c-bg) 24px)') },
    // 통합 첫 화면 수학 · 과학 사진 카드의 작은 글자(대비 4.5:1 을 채우는 몫)
    { at: '.ocard .ocard__sub', prop: 'textShadow', value: computed('textShadow', `0 0 3px var(--c-ink), 0 0 4px var(--c-ink), 0 0 4px var(--c-ink), 0 0 2px ${dim(90)}, 0 0 3px ${dim(90)}, 0 0 4px ${dim(95)}`) },
  ];
  const spot = (el, prop, value) => spotOn && SPOTS.some((s) => s.prop === prop && s.value === value && el.matches(s.at));
  probe.remove();
  const allowed = new Set(Object.values(tokens));

  const colors = new Map();
  const note = (value, el, prop) => {
    const v = rgba(value);
    if (v[3] === 0) return;
    const k = key(v);
    if (allowed.has(k)) return;
    const item = colors.get(k) ?? { color: `rgb(${k}${v[3] < 1 ? `,${v[3]}` : ''})`, count: 0, examples: [] };
    item.count += 1;
    if (item.examples.length < 3) item.examples.push(`${describe(el)} [${prop}]`);
    colors.set(k, item);
  };

  const fonts = new Map();
  const radius = [];
  const decor = [];
  const all = [...document.body.querySelectorAll('*')].filter((el) => !el.closest('.sr-only') && visible(el));
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (ownText(el)) {
      note(cs.color, el, 'color');
      if (parseFloat(cs.webkitTextStrokeWidth) > 0) note(cs.webkitTextStrokeColor, el, 'text-stroke');
      const fam = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
      const f = fonts.get(fam) ?? { family: fam, count: 0, examples: [] };
      f.count += 1;
      if (f.examples.length < 3) f.examples.push(describe(el));
      fonts.set(fam, f);
    }
    note(cs.backgroundColor, el, 'background');
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none') note(cs[`border${side}Color`], el, `border-${side.toLowerCase()}`);
    }
    if (el instanceof SVGElement) {
      if (cs.fill && cs.fill !== 'none' && !cs.fill.startsWith('url(')) note(cs.fill, el, 'fill');
      if (cs.stroke && cs.stroke !== 'none' && !cs.stroke.startsWith('url(')) note(cs.stroke, el, 'stroke');
    }
    const native = el.matches('input[type="checkbox"], input[type="radio"], input[type="range"], progress, meter') && cs.appearance !== 'none';
    if (!native) {
      for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) {
        const r = parseFloat(cs[`border${corner}Radius`]);
        const pct = cs[`border${corner}Radius`].includes('%');
        if (r > 0 && r < 999 && !(pct && r >= 50) && !(!pct && okRadius.has(r)) && !spot(el, 'radius', cs[`border${corner}Radius`])) {
          radius.push(`${describe(el)} (${cs[`border${corner}Radius`]})`);
          break;
        }
      }
    }
    if (cs.boxShadow !== 'none' && cs.boxShadow !== adminShadow) decor.push(`그림자: ${describe(el)} (${cs.boxShadow.slice(0, 40)})`);
    if (cs.textShadow !== 'none' && !spot(el, 'textShadow', cs.textShadow)) decor.push(`글자 그림자: ${describe(el)}`);
    if (/gradient\(/.test(cs.backgroundImage) && cs.backgroundImage !== navyGradient && !(!admin && onlyColor(cs.backgroundImage, '--c-navy-from')) && !spot(el, 'backgroundImage', cs.backgroundImage)) {
      // 같은 위치에서 색이 바로 바뀌는 그라데이션(예: 1px 선 격자)은 색이 번지지 않는 무늬라 장식 그라데이션으로 치지 않는다.
      const parts = cs.backgroundImage.split(/(?=(?:repeating-)?(?:linear|radial|conic)-gradient\()/).filter((p) => p.includes('gradient('));
      const hardStops = parts.every((p) => {
        const pos = [...p.matchAll(/\s(-?\d+(?:\.\d+)?(?:px|%))(?=[,)])/g)].map((m) => m[1]);
        return pos.length >= 2 && new Set(pos).size < pos.length;
      });
      decor.push(`${hardStops ? '무늬(선) ' : ''}그라데이션: ${describe(el)}`);
    }
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const m = /\p{Emoji_Presentation}/u.exec(n.textContent);
    if (m && n.parentElement && visible(n.parentElement)) decor.push(`이모지 "${m[0]}": ${describe(n.parentElement)}`);
  }

  const heads = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => visible(h) || h.closest('.sr-only'));
  const levels = heads.map((h) => Number(h.tagName[1]));
  const skips = [];
  levels.forEach((lv, i) => {
    const prev = i === 0 ? 0 : levels[i - 1];
    if (lv > prev + 1) skips.push(`${describe(heads[i])}: h${prev || '-'} 다음 h${lv}`);
  });

  const sections = [...document.querySelectorAll('main section, #main > section')].filter(visible);
  const pads = new Set(sections.map((s) => `${getComputedStyle(s).paddingTop} / ${getComputedStyle(s).paddingBottom}`));
  let minLeft = Infinity;
  const main = document.querySelector('main') ?? document.body;
  for (const el of main.querySelectorAll('*')) {
    if (!ownText(el) || !visible(el) || el.closest('.sr-only')) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.left >= 0) minLeft = Math.min(minLeft, r.left);
  }

  const images = [...document.querySelectorAll('img')]
    .filter(visible)
    .map((img) => ({ src: (img.currentSrc || img.src).split('/').pop(), alt: img.alt }));

  return {
    tokens: Object.keys(tokens).length,
    colors: [...colors.values()].sort((a, b) => b.count - a.count),
    fonts: [...fonts.values()].sort((a, b) => b.count - a.count),
    headings: { levels, h1: levels.filter((l) => l === 1).length, skips },
    radius: [...new Set(radius)].slice(0, 20),
    decor: [...new Set(decor)].slice(0, 20),
    spacing: { sectionPadding: [...pads], textMinLeft: Number.isFinite(minLeft) ? Math.round(minLeft) : null },
    images,
  };
}

export async function probeRoutes({ base, routes, widths, screensDir }) {
  const browser = await chromium.launch();
  const result = {};
  try {
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: 800 },
        isMobile: width < 1024,
        hasTouch: width < 1024,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'ko-KR',
      });
      for (const route of routes) {
        const page = await context.newPage();
        await page.goto(new URL(route.path, base).href, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.addStyleTag({ content: '*{content-visibility:visible !important}' });
        // 전체 길이 캡처는 스크롤하지 않으므로 지연 로드(loading="lazy") 이미지가 빈 칸으로 찍힌다. 끝까지 내려 불러 둔다.
        await page.evaluate(async () => {
          for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 60));
          }
          await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => img.addEventListener('load', r, { once: true }) || setTimeout(r, 3000)))));
          window.scrollTo(0, 0);
        });
        await page.waitForTimeout(1200);
        const data = await page.evaluate(probePage);
        if (screensDir) {
          await page.screenshot({ path: path.join(screensDir, `${route.name}-${width}.png`), fullPage: true });
          data.screen = path.relative(ROOT, path.join(screensDir, `${route.name}-${width}.png`)).split(path.sep).join('/');
        }
        (result[route.name] ??= { path: route.path, widths: {} }).widths[width] = data;
        await page.close();
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return result;
}

async function main() {
  const config = JSON.parse(await readFile(path.join(ROOT, 'verify', 'routes.json'), 'utf8'));
  const only = list('--routes');
  const widths = (list('--widths') ?? REVIEW_WIDTHS).map(Number);
  const fake = process.argv.includes('--fake');
  const routes = config.routes.filter((r) => (r.build === 'fake') === fake && (!only || only.includes(r.name)));
  const outName = fake ? 'design-probe-fake.json' : 'design-probe.json';
  const screensDir = path.join(OUT, 'screens');
  await mkdir(screensDir, { recursive: true });
  const given = list('--base')?.[0];
  const server = given ? null : await startPreview();
  const base = given ?? server.base;
  const fakeDb = fake ? await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES }) : null;
  try {
    const routesOut = await probeRoutes({ base, routes, widths, screensDir });
    await writeFile(path.join(OUT, outName), JSON.stringify({ date: new Date().toISOString(), widths, routes: routesOut }, null, 2));
    console.log(`디자인 점검: 경로 ${routes.length}개 × 폭 ${widths.join('·')} → reports/quality/${outName}, 캡처 reports/quality/screens/`);
  } finally {
    server?.child.kill();
    fakeDb?.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
