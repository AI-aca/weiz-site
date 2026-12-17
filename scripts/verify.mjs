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
 *   + 가려짐(covered, C1~C3)과 단추 · 칩 꺾임(wrap) — 하네스 2차 1번. 가려짐은 폭마다 기본 높이 800 과
 *     verify/routes.json heightsByWidth 의 휴대폰 높이(360×640 · 390×664 · 390×844 · 768×1024 …)에서 scrollY = 0 과 끝을 잰다.
 *     높이는 페이지를 다시 열지 않고 setViewportSize 로만 바꾸고, axe · 전체 캡처는 폭마다 한 번(높이 800)만 한다.
 *     heightsByWidth 에만 있는 폭(1280)은 가려짐 · 꺾임만 따로 잰다(axe · 캡처 없음).
 *   + 예약 양식 칸 간격(formGap): 같은 양식 안 모든 칸의 이름표 ~ 상자 간격 · 이름표 왼쪽 시작 자리가 같은지(가려짐 · 꺾임과 같이 — 1280 포함).
 *   + Tab 포커스 가림(C4): 폭 360 · 390 의 가장 낮은 높이에서 Tab 40번. 기본 불합격(WCAG 2.4.11, kind focus).
 *     화면 쪽 보강은 src/styles/global.css 의 html:has([data-bottom-bar]) scroll-padding-bottom.
 *     --warn-focus 면 예전처럼 경고(report.json focusWarnings, 불합격 아님)로만 남긴다.
 *   + 좁은 폭 머리(header): verify/routes.json narrowHeader 의 폭(320 · 340 · 360)과 경로(통합 메인 · 센터 메인)에서
 *     머리를 잰다 — 머리 안 링크 · 단추가 화면 안 · 44px 이상, 말줄임(text-overflow: ellipsis) 글자가 잘리지 않음,
 *     그리고 쪽 전체 가로 넘침 0(통합 · 센터 모두 — 통합 메인 320 첫 화면 카드 18px 넘침, 채점 #138 남은 것 4). 전체 폭 목록(widths)에 320 · 340 을 넣지 않고 머리만 본다(PR #140 독립 확인 남은 것 1 · 2).
 *   report.json timing 에 전체 · 가려짐 · 포커스 검사 시간(초)을 남긴다.
 *   무한 반복 애니메이션은 기다리지 않는다. 3초가 지나도 움직이는 요소가 있으면 실패로 보고한다.
 *
 * 옵션: --routes hub,center-songdo   --widths 360,1440   (일부만 빠르게 볼 때)
 *       --warn-focus    Tab 포커스 가림(C4)을 불합격이 아니라 경고로만 센다(기본은 불합격)
 *       --strict-focus  기본과 같음(예전 옵션 — 하위 호환으로 받아 둔다)
 *       --config 다른-경로.json                     (routes.json 대신 쓸 목록)
 *       --fake  가짜 글 빌드(node scripts/build-fake.mjs) 뒤에 "build": "fake" 경로만 잰다(정적 설명회 안내 글 · 상세처럼
 *               가짜 글이 있어야 생기는 페이지). 가짜 Supabase(읽기 전용)를 함께 띄우고 결과는 reports/verify-fake/.
 *               --fake 없이 돌리면(배포용 빌드) "build": "fake" 경로는 건너뛴다.
 *       --all   --fake 와 함께: "build": "fake" 경로뿐 아니라 모든 경로를 가짜 글 빌드에서 잰다(결과 reports/verify-fake-all/).
 *       --shard i/n  고른 경로를 n 묶음으로 나눠(순서대로 돌려 담기: 0번째 경로는 1묶음, 1번째는 2묶음 …) i 번째만 잰다.
 *               폭 · 검사 종류는 그대로다. 결과는 reports/verify/shard-i-of-n/(--fake 면 verify-fake 아래). CI 가 묶음마다
 *               다른 러너에서 동시에 돌린다(.github/workflows/ci.yml). 옵션이 없으면 지금처럼 모든 경로를 한 번에 잰다.
 *       --merge  묶음 결과 reports/verify/shard-*-of-n/report.json 을 모아 reports/verify/report.json · report.md · screens/ 를 만든다
 *               (dist · 브라우저 없이). n 묶음이 다 있고 모두 통과해야 종료 코드 0, 빠진 묶음이 있으면 missingShards 에 적고 1.
 *
 * 감춘 센터(is_visible = false, src/lib/centers.ts): 이 빌드에서 감춘 센터를 --fake 면 가짜 DB(verify/fake-data.mjs FAKE_CENTERS,
 * FAKE_HIDDEN_CENTERS), 아니면 폴백 JSON(src/data/centers.fallback.json — CI · .env 없는 빌드가 쓰는 값)에서 읽는다.
 *   - "center": "<id>" 가 달린 경로는 그 센터를 감췄으면 404(없는 주소 안내)를 기대하고 섹션은 404 페이지의 #centers 만 본다.
 *   - 섹션 id 가운데 감춘 센터 id(개인정보 처리방침 #sanbon 등)는 기대 목록에서 뺀다.
 *   - 관리자(/admin/) 밖 모든 페이지에서 감춘 센터의 흔적(링크 · 고르기 · 섹션 id · 화면 글자 · 제목/설명 · 속성 값의 센터 이름)이 없어야 한다.
 *   .env 로 실제 DB 를 읽어 빌드했다면 DB 와 폴백의 is_visible 이 같아야 맞게 잰다.
 */
import { spawn } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { startFakeSupabase } from '../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = process.argv.includes('--fake');
const ALL = FAKE && process.argv.includes('--all');
const OUT_BASE = path.join(ROOT, 'reports', FAKE ? (ALL ? 'verify-fake-all' : 'verify-fake') : 'verify');
const MERGE = process.argv.includes('--merge');
const SHARD = parseShard(process.argv.includes('--shard') ? (process.argv[process.argv.indexOf('--shard') + 1] ?? '') : null);
const OUT = SHARD ? path.join(OUT_BASE, shardDirName(SHARD)) : OUT_BASE;
const PORT = Number(process.env.VERIFY_PORT ?? 4329);
const BASE = `http://127.0.0.1:${PORT}`;
const MIN_TAP = 44;
const MIN_INPUT_FONT = 16;
const MAX_ANIMATION_WAIT = 3000;
/** C4 기본 불합격(WCAG 2.4.11). --warn-focus 면 경고만. --strict-focus 는 하위 호환(기본과 같음). */
const STRICT_FOCUS = !process.argv.includes('--warn-focus');
const DEFAULT_HEIGHT = 800;
/** Tab 포커스 가림(C4)을 재는 폭 — 그 폭의 가장 낮은 높이에서 */
const FOCUS_WIDTHS = [360, 390];

/** 불합격 종류 → 고치는 방향(보고서 · 콘솔 줄). 새 종류를 fail() 에 쓰면 여기도 넣는다 — 빠지면 "undefined" 로 찍힌다(시험: verify-shard.test.mjs) */
export const FIX = {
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
  covered:
    '누를 수 있는 요소나 글이 고정 바(헤더 · 하단 바)에 가려지거나 화면 밖으로 나갑니다. C1 맨 위 넘김 화면 조작 칩은 position: sticky; bottom: calc(var(--bottombar-h) + 간격) 로 하단 바 위에 붙이고, C2 · C3 는 바 높이만큼 여백(padding · 하단 바를 문서 끝 sticky 로)을 두세요. 높이 640 · 664 처럼 낮은 휴대폰에서도 확인하세요.',
  wrap: '단추 · 칩 글자가 두 줄로 꺾입니다. 글자를 줄이거나 white-space: nowrap · 폭(min-width · flex: none)을 주고, 여러 줄이 의도된 요소면 data-allow-wrap 을 붙이세요.',
  header:
    '좁은 휴대폰(320 · 340px)에서 머리가 화면을 넘거나 센터 이름이 말줄임으로 잘립니다. 360px 미만 값(글자 크기 · 자간 · 간격 · 단추 여백)을 기본 규칙에 두고 ' +
    '@media (min-width: 360px) 에서 지금 값으로 넓히세요. 센터 머리는 360px 미만에서 글자 WEIZMANN 을 눈에만 숨깁니다(src/components/common/SiteHeader.astro · CenterHeader.astro).',
  focus:
    'Tab 으로 포커스한 요소가 고정 바에 가려집니다(WCAG 2.4.11). html 에 scroll-padding-bottom: calc(var(--bottombar-h) + 8px) 처럼 하단 바 높이만큼 스크롤 여백을 두세요(위쪽은 scroll-padding-top).',
  formGap:
    '예약 양식 칸의 이름표 ~ 상자 간격이나 이름표 왼쪽 시작 자리가 칸마다 다릅니다. 이름표(.bf-label — label 이든 fieldset 의 legend 든) 아래 간격은 칸 간격 값 하나(--bf-label-gap, src/components/forms/internal/form.css)를 같이 쓰고, legend · fieldset 의 기본 여백(padding · margin)을 지우세요.',
};

function parseList(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1].split(',').map((s) => s.trim()) : null;
}

/**
 * --shard 값 "i/n" → { index: i, total: n }. null(옵션 없음)이면 null. 잘못된 값이면 예외(조용히 전부 · 일부만 재지 않게).
 * @param {string | null} value
 */
export function parseShard(value) {
  if (value === null || value === undefined) return null;
  const m = /^(\d+)\/(\d+)$/.exec(String(value).trim());
  const index = m ? Number(m[1]) : NaN;
  const total = m ? Number(m[2]) : NaN;
  if (!m || total < 1 || index < 1 || index > total) {
    throw new Error(`--shard 값이 잘못됐습니다: "${value}". 1/3 처럼 "묶음 번호/묶음 수"(1 ≤ 번호 ≤ 수)로 주세요.`);
  }
  return { index, total };
}

/** 묶음 결과 폴더 이름 */
export function shardDirName({ index, total }) {
  return `shard-${index}-of-${total}`;
}

/**
 * 경로를 순서대로 돌려 담아 i 번째 묶음만 남긴다(k 번째 경로 → k % n + 1 묶음). shard 가 null 이면 그대로.
 * n 묶음을 합치면 원래 목록과 같고 겹치는 경로가 없다(scripts/verify-shard.test.mjs).
 * @template T
 * @param {T[]} routes
 * @param {{ index: number, total: number } | null} shard
 * @returns {T[]}
 */
export function shardRoutes(routes, shard) {
  if (!shard) return routes;
  return routes.filter((_, k) => k % shard.total === shard.index - 1);
}

/**
 * 묶음 report.json 들을 하나로 합친다(순수 함수). 폭은 모든 묶음이 잰 폭(교집합) — 덜 잰 폭은 채점에서 미채점으로 드러난다.
 * 묶음 수(n)가 서로 다르거나 1..n 가운데 빠진 묶음이 있으면 missingShards 에 적고 passed = false.
 * @param {{ shard?: { index: number, total: number }, passed: boolean, routes: string[], widths: number[], heightsByWidth?: object,
 *   coverOnlyWidths?: number[], strictFocus?: boolean, failures?: object[], focusWarnings?: object[], timing?: object }[]} reports
 */
export function mergeShardReports(reports) {
  const totals = [...new Set(reports.map((r) => r.shard?.total))];
  const total = totals.length === 1 && Number.isInteger(totals[0]) ? totals[0] : null;
  const have = new Set(reports.map((r) => r.shard?.index));
  const missingShards = [];
  if (reports.length === 0) missingShards.push('묶음 결과가 하나도 없음');
  else if (total === null) missingShards.push(`묶음 수가 서로 다름: ${totals.join(', ')}`);
  else for (let i = 1; i <= total; i += 1) if (!have.has(i)) missingShards.push(`${i}/${total}`);
  if (total !== null && reports.length !== have.size) missingShards.push('같은 번호의 묶음이 둘 이상');
  const sorted = [...reports].sort((a, b) => (a.shard?.index ?? 0) - (b.shard?.index ?? 0));
  const inAll = (key) => (sorted[0]?.[key] ?? []).filter((w) => sorted.every((r) => (r[key] ?? []).includes(w)));
  const failures = sorted.flatMap((r) => r.failures ?? []);
  return {
    passed: missingShards.length === 0 && sorted.every((r) => r.passed) && failures.length === 0,
    routes: sorted.flatMap((r) => r.routes ?? []),
    widths: inAll('widths'),
    heightsByWidth: sorted[0]?.heightsByWidth ?? {},
    coverOnlyWidths: inAll('coverOnlyWidths'),
    strictFocus: sorted.length > 0 && sorted.every((r) => r.strictFocus !== false),
    failures,
    focusWarnings: sorted.flatMap((r) => r.focusWarnings ?? []),
    timing: {
      totalSeconds: Number(Math.max(0, ...sorted.map((r) => r.timing?.totalSeconds ?? 0)).toFixed(1)),
      coveredSeconds: Number(sorted.reduce((n, r) => n + (r.timing?.coveredSeconds ?? 0), 0).toFixed(1)),
      focusSeconds: Number(sorted.reduce((n, r) => n + (r.timing?.focusSeconds ?? 0), 0).toFixed(1)),
    },
    shards: sorted.map((r) => ({
      shard: r.shard ? `${r.shard.index}/${r.shard.total}` : null,
      passed: r.passed,
      routes: (r.routes ?? []).length,
      failures: (r.failures ?? []).length,
      totalSeconds: r.timing?.totalSeconds ?? null,
    })),
    missingShards,
  };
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
 * 페이지 안에서 실행: 고정 · 붙박이 바(헤더 · 하단 바)에 가려진 요소 — 하네스 2차 1번(PR #104 a62484a 같은 잘못).
 * 화면에 position fixed/sticky 로 붙은 위쪽 바(top ≤ 4, 화면 40% 안)와 아래쪽 바(bottom ≥ 화면-4, 화면 60% 아래)를 모은다.
 * 맨 위 넘김 화면의 조작 칩([data-hc-bar])은 가리는 쪽이 아니라 검사 대상이다.
 *   phase 'top'   (scrollY = 0)   C1 첫 화면 조작 칩이 헤더 아래 ~ 하단 바 위 · 화면 안에 있고 가리는 바가 없어야 한다
 *                                 C2 더 올릴 수 없으므로 위쪽 바 밑에 깔린 누를 수 있는 요소는 영영 가려진다
 *   phase 'end'   (scrollY = 끝)  C3 더 내릴 수 없으므로 아래쪽 바 밑에 깔린 누를 수 있는 요소 · 글 블록은 영영 가려진다
 *   phase 'focus'                 C4 지금 포커스 받은 요소(Tab)의 가운데가 바에 가려졌는지(WCAG 2.4.11)
 * 스크롤하면 보이는 본문 중간(첫 화면 접힘선에 걸친 카드 등)은 보지 않는다(오탐 방지).
 * 가려졌는지는 표본점(가운데 · 위 안쪽 · 아래 안쪽)의 elementFromPoint 가 그 바 안을 가리키는지로 판단한다.
 */
export function inspectCovered({ viewportWidth, viewportHeight, phase }) {
  const vw = viewportWidth;
  const vh = viewportHeight;
  const round = (n) => Math.round(n);
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].filter((c) => !c.startsWith('astro-')).slice(0, 2);
    if (cls.length) s += `.${cls.join('.')}`;
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return text ? `${s} "${text}"` : s;
  };
  const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const inSrOnly = (el) => Boolean(el.closest('.sr-only'));

  const top = [];
  const bottom = [];
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    if (el.closest('[data-hc-bar]') || cs.pointerEvents === 'none' || !visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= vh) continue;
    if (r.top <= 4 && r.bottom <= vh * 0.4) top.push(el);
    else if (r.bottom >= vh - 4 && r.top >= vh * 0.6) bottom.push(el);
  }
  const all = [...top, ...bottom];
  const headerBottom = Math.max(0, ...top.map((el) => el.getBoundingClientRect().bottom));
  const barTop = Math.min(vh, ...bottom.map((el) => el.getBoundingClientRect().top));
  const inChrome = (el, list) => list.some((c) => c.contains(el));

  /** 표본점이 list 의 바 안을 가리키면 그 바, 아니면 null */
  const occluder = (el, list, centerOnly = false) => {
    if (!list.length) return null;
    const r = el.getBoundingClientRect();
    const cx = (Math.max(r.left, 0) + Math.min(r.right, vw)) / 2;
    const pad = Math.min(8, r.height * 0.25);
    const ys = centerOnly ? [(r.top + r.bottom) / 2] : [(r.top + r.bottom) / 2, r.top + pad, r.bottom - pad];
    for (const y of ys) {
      if (cx < 1 || cx > vw - 1 || y < 1 || y > vh - 1) continue;
      const hit = document.elementFromPoint(cx, y);
      if (!hit || el.contains(hit) || hit.contains(el)) continue;
      const c = list.find((x) => x.contains(hit));
      if (c) return c;
    }
    return null;
  };
  const pos = (r) => `위 ${round(r.top)} · 아래 ${round(r.bottom)}`;
  const out = [];

  if (phase === 'focus') {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return out;
    if (el.matches('.skip-link') || inChrome(el, all) || !visible(el)) return out;
    const c = occluder(el, all, true);
    if (c) out.push(`C4 Tab 포커스 ${describe(el)} 가 ${describe(c)} 에 가림 (${pos(el.getBoundingClientRect())}, 하단 바 위 ${round(barTop)} · 헤더 아래 ${round(headerBottom)})`);
    return out;
  }

  const INTERACTIVE = 'a[href], button, summary, input, select, textarea, [role="button"]';
  if (phase === 'top') {
    // C1: 맨 위 넘김 화면 조작 칩(단추 · 장면 번호)
    for (const el of new Set(document.querySelectorAll('[data-hc-bar] .hc__btn, [data-hc-bar] .hc__count, [data-hc-bar] button'))) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const why = [];
      if (r.top < headerBottom - 0.5) why.push(`헤더 아래 ${round(headerBottom)} 보다 위`);
      if (r.bottom > barTop + 0.5) why.push(`하단 바 위 ${round(barTop)} 보다 아래`);
      if (r.left < -0.5 || r.right > vw + 0.5) why.push(`화면 옆 밖(left ${round(r.left)}, right ${round(r.right)})`);
      const c = occluder(el, all);
      if (c) why.push(`${describe(c)} 에 가림`);
      if (why.length) out.push(`C1 첫 화면 조작 칩 ${describe(el)} (${pos(r)}) — ${why.join(', ')}`);
    }
    // C2: 위쪽 바 밑에 깔린 누를 수 있는 요소
    for (const el of document.querySelectorAll(INTERACTIVE)) {
      if (!visible(el) || inSrOnly(el) || inChrome(el, all) || el.closest('[data-hc-bar]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.bottom > 0 && r.top < headerBottom - 1) {
        const c = occluder(el, top);
        if (c) out.push(`C2 맨 위에서 ${describe(el)} (${pos(r)}) 가 ${describe(c)} 에 가림`);
      }
    }
  } else if (phase === 'end') {
    // C3: 아래쪽 바 밑에 깔린 누를 수 있는 요소 · 글 블록
    for (const el of document.querySelectorAll(`${INTERACTIVE}, p, li, dd, h1, h2, h3, h4`)) {
      if (!visible(el) || inSrOnly(el) || inChrome(el, all) || el.closest('[data-hc-bar]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.top < vh && r.bottom > barTop + 1) {
        const c = occluder(el, bottom);
        if (c) out.push(`C3 맨 끝에서 ${describe(el)} (${pos(r)}) 가 ${describe(c)} 에 가림`);
      }
    }
  }
  return out.slice(0, 10);
}

/**
 * 페이지 안에서 실행: 단추 · 칩 글자가 두 줄 이상으로 꺾였는지(rules-map ②-1).
 * 줄 수는 보이는 글자 노드(.sr-only · aria-hidden 제외)의 Range 사각형을 세로로 겹치는 것끼리 묶어 센다 —
 * 같은 줄의 인라인 <span>(화살표 등) · 한글 영문 섞임은 한 줄로 본다. 카드 링크 · [data-allow-wrap] 은 뺀다.
 */
export function inspectWrap({ viewportWidth }) {
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].filter((c) => !c.startsWith('astro-')).slice(0, 2);
    if (cls.length) s += `.${cls.join('.')}`;
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return text ? `${s} "${text}"` : s;
  };
  const SEL = 'button, a.btn, .more-link, .site-header__cta, .center-header__cta, .bottom-bar__item, [data-center-chips] a, [role="tab"]';
  const SKIP = '.ocard, .post-card, .pcard, [data-allow-wrap], .sr-only';
  const out = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (el.closest(SKIP) || !el.checkVisibility({ visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    const rects = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.nodeValue ?? '').trim()) continue;
      if (n.parentElement?.closest('.sr-only, [aria-hidden="true"]')) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 0.5 && r.height > 0.5) rects.push({ top: r.top, bottom: r.bottom });
    }
    rects.sort((a, b) => a.top - b.top);
    const lines = [];
    for (const r of rects) {
      const line = lines.find((l) => Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) > 0.5 * Math.min(l.bottom - l.top, r.bottom - r.top));
      if (line) {
        line.top = Math.min(line.top, r.top);
        line.bottom = Math.max(line.bottom, r.bottom);
      } else lines.push({ ...r });
    }
    if (lines.length > 1) out.push(`${describe(el)} 글자 ${lines.length}줄 (폭 ${Math.round(box.width)}px, 화면 ${viewportWidth})`);
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * 페이지 안에서 실행: 예약 양식 칸(.bf-field)마다 이름표(.bf-label — label 이든 fieldset 의 legend 든) 글자 아래 끝 ~ 그 아래 첫 상자 위 끝 간격과
 * 이름표 글자 왼쪽 시작 자리(칸 왼쪽에서 떨어진 값)가 한 양식 안 모든 칸에서 같은지(방문자 점검 2026-12-18 — "관심 분야 (선택)" legend 만
 * 간격 2.6px · 글자 2px 오른쪽, 다른 칸 8.6px). 보이는 칸만, 0.5px 넘게 다르면 불합격. 가장 많은 값을 기준으로 다른 칸을 적는다.
 */
export function inspectFormGaps() {
  const out = [];
  const round = (n) => Math.round(n * 10) / 10;
  for (const form of document.querySelectorAll('form')) {
    const rows = [];
    for (const field of form.querySelectorAll('.bf-field')) {
      if (!field.checkVisibility({ visibilityProperty: true })) continue;
      const label = [...field.children].find((c) => c.classList.contains('bf-label'));
      if (!label || !label.checkVisibility({ visibilityProperty: true })) continue;
      let box = null;
      for (let n = label.nextElementSibling; n; n = n.nextElementSibling) {
        if (n.checkVisibility({ visibilityProperty: true }) && n.getBoundingClientRect().height > 0) {
          box = n;
          break;
        }
      }
      if (!box) continue;
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (!text.length) continue;
      const bottom = Math.max(...text.map((r) => r.bottom));
      const left = Math.min(...text.map((r) => r.left));
      const f = field.getBoundingClientRect();
      const name = (label.textContent ?? '').trim().replace(/\s+/g, ' ');
      rows.push({ name, gap: round(box.getBoundingClientRect().top - bottom), indent: round(left - f.left - (parseFloat(getComputedStyle(field).borderLeftWidth) || 0) - (parseFloat(getComputedStyle(field).paddingLeft) || 0)) });
    }
    if (rows.length < 2) continue;
    for (const key of ['gap', 'indent']) {
      const counts = new Map();
      for (const r of rows) counts.set(r[key], (counts.get(r[key]) ?? 0) + 1);
      const base = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      for (const r of rows) {
        if (Math.abs(r[key] - base) > 0.5) out.push(`"${r.name}" ${key === 'gap' ? '이름표 ~ 상자 간격' : '이름표 왼쪽 시작'} ${r[key]}px (다른 칸 ${base}px)`);
      }
    }
  }
  return out.slice(0, 10);
}

/** 두 프레임 기다린다(스크롤 · 크기 바꾼 뒤 붙박이 위치 반영) */
async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function scrollToTop(page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settle(page);
}

/** 맨 끝까지 내린다. 그리기 미룸(content-visibility) 칸이 그려지며 문서가 길어지면 다시 내린다(최대 4번). */
async function scrollToEnd(page) {
  for (let i = 0; i < 4; i += 1) {
    const done = await page.evaluate(() => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo({ top: max, behavior: 'instant' });
      return Math.abs(window.scrollY - max) < 1;
    });
    await settle(page);
    const still = await page.evaluate(() => Math.abs(window.scrollY - (document.documentElement.scrollHeight - window.innerHeight)) < 1);
    if (done && still) return;
  }
}

/**
 * 한 화면 크기(폭 × 높이)에서 C1 · C2(scrollY = 0) 와 C3(scrollY = 끝)을 잰다. 페이지를 다시 열지 않고 setViewportSize 로 높이만 바꾼다.
 * 끝나면 맨 위로 되돌린다(화면 크기는 부르는 쪽이 되돌림).
 * @returns {Promise<string[]>}
 */
export async function measureCovered(page, { width, height }) {
  const cur = page.viewportSize();
  if (!cur || cur.width !== width || cur.height !== height) {
    await page.setViewportSize({ width, height });
  }
  await scrollToTop(page);
  const top = await page.evaluate(inspectCovered, { viewportWidth: width, viewportHeight: height, phase: 'top' });
  await scrollToEnd(page);
  const end = await page.evaluate(inspectCovered, { viewportWidth: width, viewportHeight: height, phase: 'end' });
  await scrollToTop(page);
  return [...top, ...end];
}

/**
 * C4 Tab 포커스 가림: 폭 × 높이로 맞추고 맨 위에서 Tab 을 최대 maxTabs 번 눌러, 포커스 받은 요소의 가운데가
 * 위쪽 · 아래쪽 바에 가려지는지 본다(브라우저가 포커스 요소를 화면 안으로 끌어온 뒤의 위치). 같은 줄은 한 번만.
 * @returns {Promise<string[]>}
 */
export async function inspectFocusCovered(page, { width, height, maxTabs = 40 }) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await settle(page);
  const found = new Set();
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press('Tab');
    await settle(page);
    for (const item of await page.evaluate(inspectCovered, { viewportWidth: width, viewportHeight: height, phase: 'focus' })) found.add(item);
  }
  return [...found].slice(0, 10);
}

/**
 * 좁은 폭 머리 검사(page.evaluate 로 브라우저 안에서 돈다). 머리([data-site-header] · [data-center-header]) 안의
 * 보이는 링크 · 단추가 화면 안에 있고 44px 이상인지, 말줄임 글자가 잘리지 않았는지, 쪽 전체에 가로 넘침이 없는지.
 * 가로 스크롤 상자(칩 띠 등) 안 요소와 숨은 메뉴는 뺀다.
 * @param {{ viewportWidth: number, minTap: number }} opts
 */
export function inspectNarrowHeader({ viewportWidth, minTap }) {
  const items = [];
  const header = document.querySelector('[data-site-header], [data-center-header]');
  if (!header) return ['머리([data-site-header] · [data-center-header])가 없음'];
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) || el.tagName.toLowerCase();
  const inScroller = (el) => {
    for (let a = el.parentElement; a && a !== header; a = a.parentElement) {
      const s = getComputedStyle(a).overflowX;
      if (s === 'auto' || s === 'scroll') return true;
    }
    return false;
  };
  for (const el of header.querySelectorAll('a[href], button')) {
    if (el.closest('[hidden]')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || inScroller(el)) continue;
    if (r.left < -0.5 || r.right > viewportWidth + 0.5) {
      items.push(`"${name(el)}" 화면 밖: 왼쪽 ${r.left.toFixed(1)} · 오른쪽 ${r.right.toFixed(1)} (폭 ${viewportWidth})`);
    }
    if (r.width < minTap - 0.5 || r.height < minTap - 0.5) {
      items.push(`"${name(el)}" 누르는 자리 ${r.width.toFixed(1)}×${r.height.toFixed(1)}px (${minTap}px 이상)`);
    }
  }
  for (const el of header.querySelectorAll('*')) {
    if (inScroller(el) || getComputedStyle(el).textOverflow !== 'ellipsis') continue;
    if (el.getClientRects().length && el.scrollWidth > el.clientWidth + 0.5) {
      items.push(`"${name(el)}" 말줄임으로 잘림: 글자 폭 ${el.scrollWidth} > 칸 폭 ${el.clientWidth}`);
    }
  }
  // 쪽 전체 가로 넘침(통합 · 센터 모두 — 머리 밖 첫 화면 카드 등도)
  const sw = document.documentElement.scrollWidth;
  if (sw > viewportWidth) items.push(`쪽 가로 넘침 ${sw - viewportWidth}px (scrollWidth ${sw})`);
  return items;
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
  const routes = shardRoutes(
    config.routes
      .filter((r) => (ALL || (r.build === 'fake') === FAKE) && (!onlyRoutes || onlyRoutes.includes(r.name)))
      .map((r) => routeForCenters(r, hiddenIds)),
    SHARD,
  );
  if (SHARD) console.log(`묶음 ${SHARD.index}/${SHARD.total}: 경로 ${routes.length}개 → ${path.relative(ROOT, OUT)}/`);
  const widths = config.widths.filter((w) => !onlyWidths || onlyWidths.includes(String(w)));
  /** @type {Record<number, number[]>} 폭별 휴대폰 높이(가려짐 검사) */
  const heightsByWidth = Object.fromEntries(Object.entries(config.heightsByWidth ?? {}).map(([w, hs]) => [Number(w), hs.map(Number)]));
  const coverHeights = (w) => [...new Set([DEFAULT_HEIGHT, ...(heightsByWidth[w] ?? [])])];
  const coverOnlyWidths = Object.keys(heightsByWidth)
    .map(Number)
    .filter((w) => !config.widths.includes(w) && (!onlyWidths || onlyWidths.includes(String(w))));
  const narrowWidths = (config.narrowHeader?.widths ?? []).map(Number).filter((w) => !onlyWidths || onlyWidths.includes(String(w)));
  const narrowRoutes = routes.filter((r) => config.narrowHeader?.routes?.includes(r.name) && (r.status ?? 200) === 200);
  const timing = { coveredSeconds: 0, focusSeconds: 0 };
  const t0 = performance.now();
  const since = (t) => (performance.now() - t) / 1000;

  await rm(OUT, { recursive: true, force: true });
  await mkdir(path.join(OUT, 'screens'), { recursive: true });

  const server = await startPreview();
  const fake = FAKE ? await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES }) : null;
  let browser;
  /** @type {{ route: string, path: string, width: number, height?: number, kind: string, items: string[] }[]} */
  const failures = [];
  const fail = (route, width, kind, items, height) => {
    if (items.length) failures.push({ route: route.name, path: route.path, width, ...(height ? { height } : {}), kind, items });
  };
  /** Tab 포커스 가림(C4) — 기본 불합격. --warn-focus 면 경고로만 남긴다 */
  const focusWarnings = [];
  /** 가려짐(C1~C3) · 꺾임: 기본 높이에서 꺾임, 높이마다 가려짐. 끝나면 기본 높이 · 맨 위로 되돌린다. */
  const coverChecks = async (page, route, width) => {
    const t = performance.now();
    fail(route, width, 'wrap', await page.evaluate(inspectWrap, { viewportWidth: width }));
    fail(route, width, 'formGap', await page.evaluate(inspectFormGaps));
    for (const height of coverHeights(width)) {
      fail(route, width, 'covered', await measureCovered(page, { width, height }), height);
    }
    await page.setViewportSize({ width, height: DEFAULT_HEIGHT });
    await scrollToTop(page);
    timing.coveredSeconds += since(t);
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
            await coverChecks(page, route, width);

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
            if (FOCUS_WIDTHS.includes(width)) {
              const t = performance.now();
              const height = Math.min(...(heightsByWidth[width] ?? [DEFAULT_HEIGHT]));
              const items = await inspectFocusCovered(page, { width, height });
              if (STRICT_FOCUS) fail(route, width, 'focus', items, height);
              else if (items.length) focusWarnings.push({ route: route.name, path: route.path, width, height, items });
              timing.focusSeconds += since(t);
            }
            fail(route, width, 'console', consoleErrors);
          }
          if (reduced) fail(route, width, 'console', consoleErrors);
          await page.close();
        }
        await context.close();
      }
    }
    // heightsByWidth 에만 있는 폭(1280 등): 가려짐 · 꺾임만(다른 검사는 가까운 폭에서 이미 봄)
    for (const width of coverOnlyWidths) {
      const context = await browser.newContext({
        viewport: { width, height: DEFAULT_HEIGHT },
        isMobile: width < 1024,
        hasTouch: width < 1024,
        deviceScaleFactor: 1,
        reducedMotion: 'no-preference',
        locale: 'ko-KR',
      });
      for (const route of routes) {
        const page = await context.newPage();
        await page.goto(new URL(route.path, BASE).href, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);
        await page.evaluate(waitAnimations, MAX_ANIMATION_WAIT);
        await coverChecks(page, route, width);
        await page.close();
      }
      await context.close();
    }
    // 좁은 폭 머리(routes.json narrowHeader): 머리만 잰다. 감춘 센터(404)는 건너뛴다.
    for (const width of narrowWidths) {
      const context = await browser.newContext({
        viewport: { width, height: DEFAULT_HEIGHT },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        reducedMotion: 'no-preference',
        locale: 'ko-KR',
      });
      for (const route of narrowRoutes) {
        const page = await context.newPage();
        await page.goto(new URL(route.path, BASE).href, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);
        await page.evaluate(waitAnimations, MAX_ANIMATION_WAIT);
        fail(route, width, 'header', await page.evaluate(inspectNarrowHeader, { viewportWidth: width, minTap: MIN_TAP }));
        await page.close();
      }
      await context.close();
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
    heightsByWidth,
    coverOnlyWidths,
    narrowHeader: { widths: narrowWidths, routes: narrowRoutes.map((r) => r.path) },
    strictFocus: STRICT_FOCUS,
    failures,
    focusWarnings,
    timing: {
      totalSeconds: Number(since(t0).toFixed(1)),
      coveredSeconds: Number(timing.coveredSeconds.toFixed(1)),
      focusSeconds: Number(timing.focusSeconds.toFixed(1)),
    },
    ...(SHARD ? { shard: SHARD } : {}),
  };
  await writeReport(summary, OUT);
}

/**
 * report.json · report.md 를 쓰고 결과를 찍는다. 실패(또는 빠진 묶음)면 종료 코드 1.
 * 묶음 실행(--shard)과 합치기(--merge)도 같은 모양으로 쓴다 — 품질 채점(scripts/quality/score.mjs)이 report.json 을 읽는다.
 */
async function writeReport(summary, out) {
  const { failures, focusWarnings, widths, coverOnlyWidths } = summary;
  const coverHeights = (w) => [...new Set([DEFAULT_HEIGHT, ...(summary.heightsByWidth?.[w] ?? [])])];
  await writeFile(path.join(out, 'report.json'), JSON.stringify(summary, null, 2));

  const lines = [
    '# verify 결과',
    '',
    `- 결과: ${summary.passed ? '통과' : `실패 ${failures.length}건`}`,
    `- 경로 ${summary.routes.length}개 × 폭 ${widths.join('·')}`,
    `- 가려짐 높이: ${[...widths, ...coverOnlyWidths].map((w) => `${w}×${coverHeights(w).join('/')}`).join(' · ')}${coverOnlyWidths.length ? ` (가려짐 · 꺾임만: ${coverOnlyWidths.join('·')})` : ''}`,
    ...(summary.narrowHeader?.routes.length ? [`- 좁은 폭 머리: ${summary.narrowHeader.widths.join('·')}px × ${summary.narrowHeader.routes.join(' ')}`] : []),
    `- Tab 포커스 가림(C4): ${summary.strictFocus ? '기본 불합격(WCAG 2.4.11)' : `경고 ${focusWarnings.length}건(--warn-focus — 불합격 아님, 기본은 불합격)`}`,
    `- 시간: 전체 ${summary.timing.totalSeconds}초 · 가려짐 · 꺾임 ${summary.timing.coveredSeconds}초 · 포커스 ${summary.timing.focusSeconds}초`,
    `- 캡처: screens/{경로 이름}-{폭}.png`,
    ...(summary.shard ? [`- 묶음: ${summary.shard.index}/${summary.shard.total}(--shard — 나머지 묶음은 다른 실행이 잰다)`] : []),
    ...(summary.shards
      ? [
          `- 묶음 합치기(--merge): ${summary.shards.map((s) => `${s.shard} 경로 ${s.routes}개 ${s.passed ? '통과' : `실패 ${s.failures}건`} ${s.totalSeconds}초`).join(' · ')}`,
          ...(summary.missingShards.length ? [`- 빠진 묶음: ${summary.missingShards.join(' · ')} — 그 묶음의 경로는 재지 않았다`] : []),
        ]
      : []),
    '',
  ];
  const at = (f) => (f.height ? `${f.width}×${f.height}px` : `${f.width}px`);
  for (const f of failures) {
    lines.push(`## ${f.path} @ ${at(f)} — ${f.kind}`, '', `고치는 방향: ${FIX[f.kind]}`, '');
    for (const item of f.items) lines.push(`- ${item}`);
    lines.push('');
  }
  if (focusWarnings.length) {
    lines.push('## Tab 포커스 가림 경고(C4 — --warn-focus, 불합격 아님)', '', `고치는 방향: ${FIX.focus}`, '');
    for (const f of focusWarnings) {
      lines.push(`### ${f.path} @ ${at(f)}`, '');
      for (const item of f.items) lines.push(`- ${item}`);
      lines.push('');
    }
  }
  await writeFile(path.join(out, 'report.md'), lines.join('\n'));

  if (!summary.passed) {
    for (const f of failures) {
      console.error(`✗ ${f.path} @ ${at(f)} [${f.kind}] ${FIX[f.kind]}`);
      for (const item of f.items) console.error(`    - ${item}`);
    }
    if (summary.missingShards?.length) console.error(`✗ 빠진 묶음: ${summary.missingShards.join(' · ')}`);
    console.error(`\nverify 실패 ${failures.length}건${summary.missingShards?.length ? ` · 빠진 묶음 ${summary.missingShards.length}` : ''}. 자세한 내용: ${path.relative(ROOT, out)}/report.md`);
    process.exit(1);
  }
  console.log(`verify 통과: 경로 ${summary.routes.length}개 × 폭 ${widths.length}개. 캡처와 보고서: ${path.relative(ROOT, out)}/`);
  console.log(
    `가려짐 · 꺾임 ${summary.timing.coveredSeconds}초 · Tab 포커스 가림(C4) ${summary.strictFocus ? '기본 불합격 0건' : `경고 ${focusWarnings.length}건${focusWarnings.length ? '(report.md 끝)' : ''}`} · 전체 ${summary.timing.totalSeconds}초`,
  );
}

/** --merge: 묶음 결과(reports/verify/shard-*-of-n)를 합쳐 reports/verify/report.json · report.md · screens/ 를 만든다. */
async function mergeMain() {
  const dirs = (await exists(OUT_BASE) ? await readdir(OUT_BASE, { withFileTypes: true }) : [])
    .filter((e) => e.isDirectory() && /^shard-\d+-of-\d+$/.test(e.name))
    .map((e) => path.join(OUT_BASE, e.name));
  const reports = [];
  for (const dir of dirs) {
    const file = path.join(dir, 'report.json');
    if (!(await exists(file))) {
      console.error(`${path.relative(ROOT, dir)} 에 report.json 이 없습니다(그 묶음 verify 가 끝까지 돌지 못함).`);
      continue;
    }
    reports.push(JSON.parse(await readFile(file, 'utf8')));
  }
  const summary = mergeShardReports(reports);
  await rm(path.join(OUT_BASE, 'screens'), { recursive: true, force: true });
  await mkdir(path.join(OUT_BASE, 'screens'), { recursive: true });
  for (const dir of dirs) {
    if (await exists(path.join(dir, 'screens'))) await cp(path.join(dir, 'screens'), path.join(OUT_BASE, 'screens'), { recursive: true });
  }
  console.log(`묶음 ${reports.length}개 합침(${dirs.map((d) => path.basename(d)).join(', ') || '없음'}) → ${path.relative(ROOT, OUT_BASE)}/report.json`);
  await writeReport(summary, OUT_BASE);
}

// 다른 스크립트(품질 채점 자가 시험 scripts/quality/tests)가 검사 함수만 가져다 쓸 때는 실행하지 않는다.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await (MERGE ? mergeMain() : main());
}
