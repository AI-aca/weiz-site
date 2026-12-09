/**
 * npm run verify — 빌드 결과(dist)를 미리보기 서버로 띄워 Playwright 로 화면 규칙을 검사한다.
 *
 * 대상: verify/routes.json (경로 · 주요 섹션 id · 기대 응답 코드). T1~T7 이 같은 파일을 늘려 쓴다.
 * 결과: reports/verify/ (report.md, report.json, screens/{경로}-{폭}.png)
 *
 * 검사(폭 360·390·430·768·1024·1440 마다 — verify/routes.json 의 widths):
 *   응답 코드 · 섹션 id · 가로 스크롤 · 터치 영역 44px · 입력 글자 16px · axe 위반 · 콘솔 오류
 *   + prefers-reduced-motion 에서 opacity 0 / clip 으로 숨은 채 남는 요소
 *   일반 모드는 진행 중인 유한한 Web Animations(첫 화면 모션·CSS 전환)가 끝난 최종 상태를 잰다(최대 3초).
 *   무한 반복 애니메이션은 기다리지 않는다. 3초가 지나도 움직이는 요소가 있으면 실패로 보고한다.
 *
 * 옵션: --routes hub,center-songdo   --widths 360,1440   (일부만 빠르게 볼 때)
 *       --config 다른-경로.json                     (routes.json 대신 쓸 목록)
 *       --fake  가짜 글 빌드(node scripts/build-fake.mjs) 뒤에 "build": "fake" 경로만 잰다(정적 설명회 안내 글 · 상세처럼
 *               가짜 글이 있어야 생기는 페이지). 가짜 Supabase(읽기 전용)를 함께 띄우고 결과는 reports/verify-fake/.
 *               --fake 없이 돌리면(배포용 빌드) "build": "fake" 경로는 건너뛴다.
 *       --all   --fake 와 함께: "build": "fake" 경로뿐 아니라 모든 경로를 가짜 글 빌드에서 잰다(결과 reports/verify-fake-all/).
 *
 * 감춘 센터(is_visible = false, src/lib/centers.ts): 이 빌드에서 감춘 센터를 --fake 면 가짜 DB(verify/fake-data.mjs FAKE_CENTERS,
 * FAKE_HIDDEN_CENTERS), 아니면 폴백 JSON(src/data/centers.fallback.json — CI · .env 없는 빌드가 쓰는 값)에서 읽는다.
 *   - "center": "<id>" 가 달린 경로는 그 센터를 감췄으면 404(없는 주소 안내)를 기대하고 섹션은 404 페이지의 #centers 만 본다.
 *   - 섹션 id 가운데 감춘 센터 id(개인정보 처리방침 #sanbon 등)는 기대 목록에서 뺀다.
 *   - 관리자(/admin/) 밖 모든 페이지에서 감춘 센터의 흔적(링크 · 고르기 · 섹션 id · 화면 글자 · 제목/설명 · 속성 값의 센터 이름)이 없어야 한다.
 *   .env 로 실제 DB 를 읽어 빌드했다면 DB 와 폴백의 is_visible 이 같아야 맞게 잰다.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { startFakeSupabase } from '../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = process.argv.includes('--fake');
const ALL = FAKE && process.argv.includes('--all');
const OUT = path.join(ROOT, 'reports', FAKE ? (ALL ? 'verify-fake-all' : 'verify-fake') : 'verify');
const PORT = Number(process.env.VERIFY_PORT ?? 4329);
const BASE = `http://127.0.0.1:${PORT}`;
const MIN_TAP = 44;
const MIN_INPUT_FONT = 16;
const MAX_ANIMATION_WAIT = 3000;

const FIX = {
  status: '페이지가 기대한 응답 코드로 열리지 않습니다. 라우트 파일 위치·getStaticPaths·끝 슬래시 정책(docs/02)을 확인하세요.',
  section: 'verify/routes.json 에 적힌 섹션 id 가 페이지에 없습니다. id 를 바꿨다면 routes.json 도 함께 고치세요(칩 띠·앵커 링크가 이 id 를 씁니다).',
  overflow:
    '화면 폭을 넘는 요소가 있어 가로 스크롤이 생깁니다. 고정 px 폭 대신 max-width: 100% · minmax(0, 1fr) 을 쓰고, 긴 글은 overflow-wrap 으로 줄바꿈하고, 넓은 표·칩은 overflow-x: auto 상자 안에 넣으세요.',
  tap: '터치 영역이 44×44px 보다 작습니다. min-height/min-width: var(--tap) 을 주거나 padding 으로 누르는 영역을 넓히세요. 글 속 링크는 display: inline-flex; min-height: var(--tap).',
  input: '입력칸 글자가 16px 보다 작으면 아이폰이 입력할 때 화면을 확대합니다. font-size: var(--fs-input) 을 쓰세요.',
  axe: '접근성 규칙 위반입니다. 아래 도움말 링크의 고치는 방법을 따르세요(진짜 <button>/<a href>/<label>, 대비 4.5:1, 아이콘 버튼 aria-label).',
  console: '브라우저 콘솔 오류가 있습니다. 스크립트 예외나 404 자원(경로·끝 슬래시)을 고치세요.',
  animation:
    '페이지를 연 뒤 3초가 지나도 끝나지 않는 애니메이션이 있습니다. 첫 화면 모션은 3초 안에 끝나게 하고(docs/10), 계속 도는 효과는 무한 반복(iterations: Infinity)으로 두세요.',
  hiddenCenter:
    '감춘 센터(is_visible = false)가 방문자 화면에 남아 있습니다. 센터 목록은 src/lib/centers.ts 의 getCenters()(보이는 센터만)에서 받고, 센터 이름 · 수를 글자로 박지 마세요(centerCountWord).',
  reduced:
    '동작 줄이기(prefers-reduced-motion) 설정에서 숨은 채 남는 요소가 있습니다. 초기 숨김은 JS 가 붙인 클래스로만 하고, 동작 줄이기에서는 최종 상태(opacity: 1, clip-path: none)로 두세요(docs/10).',
};

function parseList(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1].split(',').map((s) => s.trim()) : null;
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function startPreview() {
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`미리보기 서버가 종료됐습니다.\n${log}`);
    try {
      const res = await fetch(`${BASE}/`);
      if (res.ok) return child;
    } catch {
      // 서버가 아직 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error(`미리보기 서버가 30초 안에 응답하지 않았습니다(포트 ${PORT}). 다른 프로그램이 포트를 쓰면 VERIFY_PORT 로 바꾸세요.\n${log}`);
}

/** 페이지 안에서 실행: 가로 스크롤 · 터치 영역 · 입력 글자 · 섹션 id */
export function inspectLayout({ minTap, minFont, sections, viewportWidth }) {
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].filter((c) => !c.startsWith('astro-')).slice(0, 2);
    if (cls.length) s += `.${cls.join('.')}`;
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return text ? `${s} "${text}"` : s;
  };
  const inSrOnly = (el) => Boolean(el.closest('.sr-only'));
  const rendered = (el) => el.checkVisibility({ visibilityProperty: true });
  // 모바일 에뮬레이션은 넓은 내용에 맞춰 화면을 축소(innerWidth 증가)하므로 설정한 폭과 비교한다.
  const vw = viewportWidth;

  const scrollers = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true;
    }
    return false;
  };

  const overflow = [];
  if (document.documentElement.scrollWidth > vw) {
    const offenders = [...document.body.querySelectorAll('*')].filter((el) => {
      if (!rendered(el) || inSrOnly(el) || scrollers(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > vw + 1 || r.left < -1);
    });
    for (const el of offenders) {
      if (offenders.includes(el.parentElement)) continue;
      const r = el.getBoundingClientRect();
      overflow.push(`${describe(el)} (left ${Math.round(r.left)}, right ${Math.round(r.right)}, 화면 ${vw})`);
      if (overflow.length >= 8) break;
    }
    if (overflow.length === 0) overflow.push(`문서 폭 ${document.documentElement.scrollWidth}px > 화면 ${vw}px`);
  }

  const tap = [];
  for (const el of document.querySelectorAll('a[href], button, summary, [role="button"]')) {
    if (!rendered(el) || inSrOnly(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.bottom <= 0 || r.right <= 0) continue; // 화면 밖(예: 포커스 전 본문 바로가기)
    if (r.width < minTap - 0.5 || r.height < minTap - 0.5) {
      tap.push(`${describe(el)} (${Math.round(r.width)}×${Math.round(r.height)})`);
    }
  }

  const input = [];
  for (const el of document.querySelectorAll('input, select, textarea')) {
    if (!rendered(el)) continue;
    if (['checkbox', 'radio', 'range', 'color', 'hidden', 'submit', 'button', 'reset', 'image'].includes(el.type)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < minFont) input.push(`${describe(el)} (${size}px)`);
  }

  const missing = sections.filter((id) => !document.getElementById(id));

  return { overflow, tap, input, missing };
}

/**
 * 경로 하나를 이 빌드의 감춘 센터에 맞춘다: 감춘 센터의 고유 주소는 404(없는 주소 안내), 감춘 센터 id 섹션은 기대에서 뺀다.
 * @param {{ center?: string, status?: number, sections?: string[] }} route
 * @param {string[]} hiddenIds
 */
export function routeForCenters(route, hiddenIds) {
  if (route.center && hiddenIds.includes(route.center)) return { ...route, status: 404, sections: ['centers'] };
  return { ...route, sections: (route.sections ?? []).filter((id) => !hiddenIds.includes(id)) };
}

/**
 * 이 빌드에서 감춘 센터 목록. --fake 면 가짜 DB, 아니면 폴백 JSON(CI 빌드가 쓰는 값).
 * @param {{ id: string, name: string, is_visible?: boolean }[]} rows
 */
export function hiddenCentersOf(rows) {
  return rows.filter((c) => c.is_visible === false).map((c) => ({ id: c.id, name: c.name, short: c.name.replace(/센터$/, '') }));
}

/** 페이지 안에서 실행: 감춘 센터의 흔적(링크 · 고르기 · 섹션 id · 화면 글자 · 제목/설명 · 속성 값) */
export function inspectHiddenCenters(hidden) {
  const found = [];
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n.nodeValue ?? '');
  const bodyText = texts.join(' ');
  const head = `${document.title} ${document.querySelector('meta[name="description"]')?.getAttribute('content') ?? ''} ${document.querySelector('meta[property="og:description"]')?.getAttribute('content') ?? ''}`;
  // 템플릿(<template>) 안은 TreeWalker 가 보지 않으므로 따로 본다
  const tplText = [...document.querySelectorAll('template')].map((t) => t.content.textContent ?? '').join(' ');
  for (const { id, short } of hidden) {
    for (const sel of [`a[href^="/${id}/"]`, `a[href*="center=${id}"]`, `a[href*="#${id}"]`, `option[value="${id}"]`, `[id="${id}"]`]) {
      const n = document.querySelectorAll(sel).length;
      if (n) found.push(`${sel} ${n}개`);
    }
    if (bodyText.includes(short) || tplText.includes(short)) found.push(`문서 글자에 "${short}"`);
    if (head.includes(short)) found.push(`제목 · 설명에 "${short}"`);
    for (const el of document.querySelectorAll('*')) {
      for (const a of el.attributes) {
        if (a.value.includes(short) || a.value.includes(`"${id}"`)) found.push(`${el.tagName.toLowerCase()}[${a.name}] 값에 "${a.value.includes(short) ? short : id}"`);
      }
    }
  }
  return [...new Set(found)].slice(0, 10);
}

/**
 * 페이지 안에서 실행: 진행 중(지연 포함)인 유한한 Web Animations 가 끝나길 기다린다.
 * 시간 안에 끝나면 빈 배열, 넘기면 아직 움직이는 요소 목록.
 */
export async function waitAnimations(timeout) {
  const describe = (el) => {
    if (!(el instanceof Element)) return '(대상 없음)';
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].filter((c) => !c.startsWith('astro-')).slice(0, 2);
    if (cls.length) s += `.${cls.join('.')}`;
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return text ? `${s} "${text}"` : s;
  };
  const running = () =>
    document.getAnimations().filter((a) => {
      if (a.playState !== 'running' && !a.pending) return false;
      const end = a.effect?.getComputedTiming().endTime;
      return typeof end === 'number' && Number.isFinite(end);
    });
  const deadline = performance.now() + timeout;
  for (let list = running(); list.length; list = running()) {
    const left = deadline - performance.now();
    if (left <= 0) {
      return list.slice(0, 10).map((a) => {
        const name = a.animationName || a.transitionProperty || a.constructor.name;
        return `${describe(a.effect?.target)} (${name}, 끝 ${Math.round(a.effect.getComputedTiming().endTime)}ms)`;
      });
    }
    await Promise.race([Promise.allSettled(list.map((a) => a.finished)), new Promise((r) => setTimeout(r, left))]);
  }
  return [];
}

/** 페이지 안에서 실행: 동작 줄이기에서 opacity 0 · clip 으로 숨은 요소 */
export function inspectHidden() {
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].slice(0, 2);
    if (cls.length) s += `.${cls.join('.')}`;
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return text ? `${s} "${text}"` : s;
  };
  const hasContent = (el) =>
    (el.textContent || '').trim() !== '' || el.querySelector('img, video, picture, svg, canvas') || /^(IMG|VIDEO|PICTURE|SVG|CANVAS)$/i.test(el.tagName);
  const isClipped = (cs) => {
    if (cs.clip && cs.clip !== 'auto') return true;
    const cp = cs.clipPath;
    if (!cp || cp === 'none') return false;
    const m = /inset\(([^)]*)\)/.exec(cp);
    if (!m) return false;
    return m[1].split(/\s+/).some((v) => v.endsWith('%') && parseFloat(v) >= 50);
  };

  const hidden = [];
  const walk = (el) => {
    if (el.classList.contains('sr-only')) return;
    if (!el.checkVisibility({ visibilityProperty: true })) return;
    const cs = getComputedStyle(el);
    if ((parseFloat(cs.opacity) === 0 || isClipped(cs)) && hasContent(el)) {
      hidden.push(`${describe(el)} (opacity ${cs.opacity}, clip-path ${cs.clipPath})`);
      return;
    }
    for (const child of el.children) walk(child);
  };
  walk(document.body);
  return hidden.slice(0, 10);
}

async function main() {
  if (!(await exists(path.join(ROOT, 'dist', 'index.html')))) {
    console.error('dist 가 없습니다. npm run build 를 먼저 실행하세요.');
    process.exit(1);
  }
  const configPath = parseList('--config')?.[0] ?? path.join(ROOT, 'verify', 'routes.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const onlyRoutes = parseList('--routes');
  const onlyWidths = parseList('--widths');
  // "build": "fake" 경로는 가짜 글 빌드에서만 생긴다 — --fake 일 때만 잰다(--fake --all 은 모든 경로)
  const hidden = hiddenCentersOf(
    FAKE ? FAKE_TABLES.centers : JSON.parse(await readFile(path.join(ROOT, 'src', 'data', 'centers.fallback.json'), 'utf8')),
  );
  const hiddenIds = hidden.map((c) => c.id);
  if (hidden.length) console.log(`감춘 센터: ${hidden.map((c) => `${c.name}(${c.id})`).join(', ')} — 고유 주소는 404, 다른 페이지에 흔적이 없어야 한다`);
  const routes = config.routes
    .filter((r) => (ALL || (r.build === 'fake') === FAKE) && (!onlyRoutes || onlyRoutes.includes(r.name)))
    .map((r) => routeForCenters(r, hiddenIds));
  const widths = config.widths.filter((w) => !onlyWidths || onlyWidths.includes(String(w)));

  await rm(OUT, { recursive: true, force: true });
  await mkdir(path.join(OUT, 'screens'), { recursive: true });

  const server = await startPreview();
  const fake = FAKE ? await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES }) : null;
  let browser;
  /** @type {{ route: string, path: string, width: number, kind: string, items: string[] }[]} */
  const failures = [];
  const fail = (route, width, kind, items) => {
    if (items.length) failures.push({ route: route.name, path: route.path, width, kind, items });
  };

  try {
    browser = await chromium.launch();
    for (const width of widths) {
      for (const reduced of [false, true]) {
        const context = await browser.newContext({
          viewport: { width, height: 800 },
          isMobile: width < 1024,
          hasTouch: width < 1024,
          deviceScaleFactor: 1,
          reducedMotion: reduced ? 'reduce' : 'no-preference',
          locale: 'ko-KR',
        });
        for (const route of routes) {
          const page = await context.newPage();
          const url = new URL(route.path, BASE).href;
          const consoleErrors = [];
          page.on('console', (msg) => {
            if (msg.type() !== 'error') return;
            // 404 페이지 경로를 일부러 연 경우, 그 문서 자체의 404 응답 기록은 오류가 아니다.
            if (route.status && route.status !== 200 && msg.location().url === url) return;
            consoleErrors.push(msg.text());
          });
          page.on('pageerror', (err) => consoleErrors.push(`스크립트 예외: ${err.message}`));

          const response = await page.goto(url, { waitUntil: 'load' });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(reduced ? 1200 : 300);

          if (reduced) {
            fail(route, width, 'reduced', await page.evaluate(inspectHidden));
          } else {
            // 모션이 끝난 최종 상태를 잰다(동작 줄이기 검사는 위에서 그대로).
            fail(route, width, 'animation', await page.evaluate(waitAnimations, MAX_ANIMATION_WAIT));
            const expected = route.status ?? 200;
            if (response?.status() !== expected) {
              fail(route, width, 'status', [`응답 ${response?.status()} (기대 ${expected})`]);
            }
            const layout = await page.evaluate(inspectLayout, {
              minTap: MIN_TAP,
              minFont: MIN_INPUT_FONT,
              sections: route.sections ?? [],
              viewportWidth: width,
            });
            fail(route, width, 'section', layout.missing.map((id) => `#${id}`));
            fail(route, width, 'overflow', layout.overflow);
            fail(route, width, 'tap', layout.tap);
            fail(route, width, 'input', layout.input);
            if (hidden.length && !route.path.startsWith('/admin/')) {
              fail(route, width, 'hiddenCenter', await page.evaluate(inspectHiddenCenters, hidden));
            }

            // 첫 화면 뒤 칸 그리기 미룸(content-visibility: auto, docs/09)으로 아직 안 그린 칸은 axe 가 배경색을 찾지 못해
            // 흰 바탕으로 보고 대비 위반을 낸다. 방문자는 스크롤해 그 칸이 그려진 뒤에 보므로, 모두 그린 상태로 검사한다.
            await page.addStyleTag({ content: '*{content-visibility:visible !important}' });
            const axe = await new AxeBuilder({ page }).analyze();
            fail(
              route,
              width,
              'axe',
              axe.violations.map(
                (v) => `${v.id}: ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')} (${v.helpUrl})`,
              ),
            );
            await page.screenshot({ path: path.join(OUT, 'screens', `${route.name}-${width}.png`), fullPage: true });
            fail(route, width, 'console', consoleErrors);
          }
          if (reduced) fail(route, width, 'console', consoleErrors);
          await page.close();
        }
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    server.kill();
    fake?.close();
  }

  const summary = {
    passed: failures.length === 0,
    routes: routes.map((r) => r.path),
    widths,
    failures,
  };
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify(summary, null, 2));

  const lines = [
    '# verify 결과',
    '',
    `- 결과: ${summary.passed ? '통과' : `실패 ${failures.length}건`}`,
    `- 경로 ${routes.length}개 × 폭 ${widths.join('·')}`,
    `- 캡처: screens/{경로 이름}-{폭}.png`,
    '',
  ];
  for (const f of failures) {
    lines.push(`## ${f.path} @ ${f.width}px — ${f.kind}`, '', `고치는 방향: ${FIX[f.kind]}`, '');
    for (const item of f.items) lines.push(`- ${item}`);
    lines.push('');
  }
  await writeFile(path.join(OUT, 'report.md'), lines.join('\n'));

  if (!summary.passed) {
    for (const f of failures) {
      console.error(`✗ ${f.path} @ ${f.width}px [${f.kind}] ${FIX[f.kind]}`);
      for (const item of f.items) console.error(`    - ${item}`);
    }
    console.error(`\nverify 실패 ${failures.length}건. 자세한 내용: ${path.relative(ROOT, OUT)}/report.md`);
    process.exit(1);
  }
  console.log(`verify 통과: 경로 ${routes.length}개 × 폭 ${widths.length}개. 캡처와 보고서: ${path.relative(ROOT, OUT)}/`);
}

// 다른 스크립트(품질 채점 자가 시험 scripts/quality/tests)가 검사 함수만 가져다 쓸 때는 실행하지 않는다.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
