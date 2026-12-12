/**
 * npm run capture — 캡처 자동 찍기 + 이전 합격본(기준선)과 달라진 장만 목록으로(하네스 2차 2번).
 *
 * 정해진 주소 × 화면 크기(폭 × 높이) × 장면을 빠짐없이 찍는다. 총괄 · 채점자는 캡처 전부가 아니라 changed.md 의 "달라진 장"만 본다.
 *   - 통합 메인 · 센터 메인(감춘 센터 제외): 360×640 · 360×800 · 390×664 · 390×844 · 768×1024 · 1280×720
 *   - 주요 하위 페이지(results · events · reserve · notices · admission · center-songdo-stories): 360×800 · 768×1024 · 1280×720
 *   - 장면: 맨 위 넘김 화면([data-hc])이 있으면 fold-slide-1 .. N(다음 단추로 모두 넘김) + bottom(맨 끝),
 *           없으면 fold(맨 위) + bottom. 장면 수는 페이지에서 센다(PR #104 "센터 장면 2~4 캡처 빠짐" 방지).
 *   - 같은 화면은 같은 그림이 나오게: 움직임 줄이기 · 애니메이션 끔 · 글꼴 다 받은 뒤 · 배율 1 · ko-KR.
 *
 * 비교(외부 패키지 없음): SHA-256 이 같으면 그대로. 다르면 이미 있는 sharp 로 RGBA 를 풀어 화소마다 채널 차이 > 4 인 화소를 센다.
 *   0.1% 이하면 그대로(미세 흔들림), 넘으면 changed + 바뀐 영역(바운딩 박스). 크기가 다르면 size-changed,
 *   기준선에 없으면 added, 이번에 없으면 removed.
 *
 * 옵션:
 *   --routes hub,center-songdo   일부 경로만(verify/routes.json 의 name)
 *   --fake                       가짜 글 빌드(node scripts/build-fake.mjs) 뒤: "build": "fake" 경로도 찍고 가짜 Supabase(읽기 전용)를 띄운다.
 *                                기준선은 <기준선>-fake, 결과는 reports/capture-fake
 *   --baseline <폴더>            기준선 폴더(기본: 환경 변수 WEIZ_BASELINE_DIR, 없으면 ~/weiz-qa/baselines/main — 저장소 밖)
 *   --update-baseline            이번 캡처를 기준선으로 덮어쓴다(main 에 병합한 뒤 main 빌드에서만)
 *   --out <폴더>                 결과 폴더(기본 reports/capture — git 이 무시)
 * 포트: CAPTURE_PORT(기본 4339). 4321 은 쓰지 않는다.
 * 결과: <out>/screens/<경로>-<폭>x<높이>-<장면>.png, changed.json(기계용), changed.md(달라진 장만 표)
 * 종료 코드: 찍기 · 비교가 끝나면 0(달라진 장이 있어도 — 목록을 만드는 도구), 서버 · 브라우저 오류면 1.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN_PORT = 4321;

/** 비교 기준: 채널 차이가 이 값보다 크면 바뀐 화소, 바뀐 화소 비율이 이 값보다 크면 changed */
export const CHANNEL_TOLERANCE = 4;
export const RATIO_TOLERANCE = 0.001;

/** 화면 크기 묶음 */
export const FULL_VIEWPORTS = [
  [360, 640],
  [360, 800],
  [390, 664],
  [390, 844],
  [768, 1024],
  [1280, 720],
];
export const SUB_VIEWPORTS = [
  [360, 800],
  [768, 1024],
  [1280, 720],
];
/** 기본으로 찍는 하위 페이지(통합 메인 · 센터 메인은 routes.json 에서 고른다) */
export const SUB_ROUTES = ['results', 'events', 'reserve', 'notices', 'admission', 'center-songdo-stories'];

/** 통합 메인 또는 센터 메인(/{센터}/)인가 */
export function isMainRoute(route) {
  return route.path === '/' || (Boolean(route.center) && route.path === `/${route.center}/`);
}

/**
 * 찍을 경로와 화면 크기를 고른다.
 * @param {{ name: string, path: string, center?: string, build?: string }[]} routes  verify/routes.json routes
 * @param {{ hiddenIds?: string[], only?: string[] | null, fake?: boolean }} opts
 */
export function captureMatrix(routes, { hiddenIds = [], only = null, fake = false } = {}) {
  return routes
    .filter((r) => !(r.center && hiddenIds.includes(r.center)))
    .filter((r) => (r.build === 'fake' ? fake : true))
    .filter((r) => (only ? only.includes(r.name) : isMainRoute(r) || SUB_ROUTES.includes(r.name) || r.build === 'fake'))
    .map((r) => ({ name: r.name, path: r.path, viewports: isMainRoute(r) ? FULL_VIEWPORTS : SUB_VIEWPORTS }));
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * 같은 크기의 RGBA 두 장을 화소마다 비교한다(순수 함수).
 * @param {{ data: Uint8Array, width: number, height: number }} a
 * @param {{ data: Uint8Array, width: number, height: number }} b
 */
export function diffRaw(a, b, { tolerance = CHANNEL_TOLERANCE } = {}) {
  const { width, height } = a;
  let diffPixels = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const d = Math.max(
        Math.abs(a.data[i] - b.data[i]),
        Math.abs(a.data[i + 1] - b.data[i + 1]),
        Math.abs(a.data[i + 2] - b.data[i + 2]),
        Math.abs(a.data[i + 3] - b.data[i + 3]),
      );
      if (d > tolerance) {
        diffPixels += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { diffPixels, diffRatio: diffPixels / (width * height), bbox: diffPixels ? { minX, minY, maxX, maxY } : null };
}

async function decode(buf) {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * PNG 두 장을 비교한다. current · baseline 이 null 이면 그쪽에 없는 것.
 * @param {Buffer | null} current
 * @param {Buffer | null} baseline
 * @returns {Promise<{ status: 'unchanged' | 'changed' | 'size-changed' | 'added' | 'removed', sha256?: string, diffPixels?: number, diffRatio?: number, bbox?: object | null, size?: string, note?: string }>}
 */
export async function compareImages(current, baseline, { tolerance = CHANNEL_TOLERANCE, ratio = RATIO_TOLERANCE } = {}) {
  if (!current && !baseline) throw new Error('비교할 그림이 둘 다 없습니다.');
  if (!baseline) return { status: 'added', sha256: sha256(current) };
  if (!current) return { status: 'removed' };
  const hash = sha256(current);
  if (hash === sha256(baseline)) return { status: 'unchanged', sha256: hash, diffPixels: 0, diffRatio: 0 };
  const [a, b] = await Promise.all([decode(current), decode(baseline)]);
  if (a.width !== b.width || a.height !== b.height) {
    return { status: 'size-changed', sha256: hash, size: `${b.width}×${b.height} → ${a.width}×${a.height}` };
  }
  const d = diffRaw(a, b, { tolerance });
  if (d.diffRatio <= ratio) {
    return { status: 'unchanged', sha256: hash, diffPixels: d.diffPixels, diffRatio: d.diffRatio, ...(d.diffPixels ? { note: '미세 노이즈' } : {}) };
  }
  return { status: 'changed', sha256: hash, ...d };
}

const pct = (r) => `${(r * 100).toFixed(2)}%`;

/** 사람용 요약: 달라진 장만 표로 */
export function toMarkdown({ baseline, current, items, baselineDir, outDir }) {
  const count = (s) => items.filter((i) => i.status === s).length;
  const changed = items.filter((i) => i.status !== 'unchanged');
  const lines = [
    '# 캡처 비교 결과',
    '',
    `- 기준선: ${baseline ? `${baseline.commit?.slice(0, 7) ?? '?'} (${baseline.updatedAt ?? '?'})` : '없음 — main 빌드에서 npm run capture -- --update-baseline 으로 만드세요'} · 현재: ${current.commit?.slice(0, 7) ?? '?'}`,
    `- 전체 ${items.filter((i) => i.status !== 'removed').length}장 중 달라진 장 ${changed.length}장 (유지 ${count('unchanged')} · 변경 ${count('changed')} · 크기 변경 ${count('size-changed')} · 추가 ${count('added')} · 삭제 ${count('removed')})`,
    '',
  ];
  if (!changed.length) {
    lines.push('달라진 장이 없습니다.');
    return `${lines.join('\n')}\n`;
  }
  lines.push('| 장면 | 상태 | 변경 비율 | 변경 영역(px) | 현재 캡처 | 기준선 |', '|---|---|---:|---|---|---|');
  for (const i of changed) {
    const area = i.bbox ? `(${i.bbox.minX},${i.bbox.minY})-(${i.bbox.maxX},${i.bbox.maxY})` : (i.size ?? '');
    const cur = i.status === 'removed' ? '' : path.join(outDir, 'screens', `${i.id}.png`).split(path.sep).join('/');
    const base = i.status === 'added' ? '' : path.join(baselineDir, 'screens', `${i.id}.png`).split(path.sep).join('/');
    lines.push(`| ${i.id} | ${i.status} | ${typeof i.diffRatio === 'number' ? pct(i.diffRatio) : ''} | ${area} | ${cur} | ${base} |`);
  }
  return `${lines.join('\n')}\n`;
}

// ── 실행 ──

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i < 0) return null;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) {
    console.error(`${flag} 뒤에 값이 필요합니다.`);
    process.exit(2);
  }
  return v;
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readOrNull(p) {
  try {
    return await readFile(p);
  } catch {
    return null;
  }
}

function git(...args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

async function startPreview(port) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`미리보기 서버가 종료됐습니다.\n${log}`);
    try {
      if ((await fetch(`${base}/`)).ok) return child;
    } catch {
      // 아직 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error(`미리보기 서버가 30초 안에 응답하지 않았습니다(포트 ${port}). CAPTURE_PORT 로 바꾸세요.\n${log}`);
}

/** 맨 끝까지 내린다(그리기 미룸 칸이 그려져 길어지면 다시) */
async function scrollToEnd(page) {
  for (let i = 0; i < 4; i += 1) {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(100);
    const done = await page.evaluate(() => Math.abs(window.scrollY - (document.documentElement.scrollHeight - window.innerHeight)) < 1);
    if (done) return;
  }
}

/** 한 화면 크기에서 장면을 모두 찍는다. @returns {Promise<string[]>} 장면 이름 */
async function captureScenes(page, url, shotDir, prefix) {
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const shot = (scene) => page.screenshot({ path: path.join(shotDir, `${prefix}-${scene}.png`), animations: 'disabled', caret: 'hide' });
  const scenes = [];
  // 맨 위 넘김 화면: 보이는 장면 수(끝난 설명회 장면은 스크립트가 뺀다)
  const total = await page.evaluate(() => {
    const root = document.querySelector('[data-hc]');
    const next = root?.querySelector('[data-hc-next]');
    if (!root || !next || !next.checkVisibility()) return 0;
    const n = Number(root.querySelector('[data-hc-total]')?.textContent?.trim());
    return Number.isFinite(n) && n > 0 ? n : root.querySelectorAll('[data-hc-slide]').length;
  });
  if (total > 0) {
    for (let k = 1; k <= total; k += 1) {
      if (k > 1) {
        // 바에 가려져도 넘길 수 있게 스크립트로 누른다(가려짐은 verify 가 잡는다)
        await page.evaluate(() => document.querySelector('[data-hc] [data-hc-next]')?.click());
        await page.waitForTimeout(100);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await shot(`fold-slide-${k}`);
      scenes.push(`fold-slide-${k}`);
    }
  } else {
    await shot('fold');
    scenes.push('fold');
  }
  await scrollToEnd(page);
  await shot('bottom');
  scenes.push('bottom');
  return scenes;
}

async function main() {
  const FAKE = process.argv.includes('--fake');
  const UPDATE = process.argv.includes('--update-baseline');
  const port = Number(process.env.CAPTURE_PORT ?? 4339);
  if (port === FORBIDDEN_PORT) {
    console.error(`포트 ${FORBIDDEN_PORT} 은 쓰지 않습니다. CAPTURE_PORT 를 바꾸세요.`);
    process.exit(2);
  }
  const only = argValue('--routes')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null;
  const baseDir0 = argValue('--baseline') ?? process.env.WEIZ_BASELINE_DIR ?? path.join(os.homedir(), 'weiz-qa', 'baselines', 'main');
  const baselineDir = path.resolve(FAKE ? `${baseDir0}-fake` : baseDir0);
  const outDir = path.resolve(ROOT, argValue('--out') ?? path.join('reports', FAKE ? 'capture-fake' : 'capture'));
  if (!(await exists(path.join(ROOT, 'dist', 'index.html')))) {
    console.error(`dist 가 없습니다. ${FAKE ? 'node scripts/build-fake.mjs' : 'npm run build'} 를 먼저 실행하세요.`);
    process.exit(1);
  }

  const config = JSON.parse(await readFile(path.join(ROOT, 'verify', 'routes.json'), 'utf8'));
  const { FAKE_TABLES, FAKE_FILES, FAKE_PORT } = await import('../verify/fake-data.mjs');
  const centers = FAKE ? FAKE_TABLES.centers : JSON.parse(await readFile(path.join(ROOT, 'src', 'data', 'centers.fallback.json'), 'utf8'));
  const hiddenIds = centers.filter((c) => c.is_visible === false).map((c) => c.id);
  const matrix = captureMatrix(config.routes, { hiddenIds, only, fake: FAKE });
  if (only) {
    const unknown = only.filter((n) => !matrix.some((m) => m.name === n));
    if (unknown.length) console.warn(`찍지 않는 경로: ${unknown.join(', ')} (routes.json 에 없거나 감춘 센터 · --fake 전용)`);
  }
  if (!matrix.length) {
    console.error('찍을 경로가 없습니다.');
    process.exit(2);
  }

  const shotDir = path.join(outDir, 'screens');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(shotDir, { recursive: true });

  const t0 = performance.now();
  // 미리보기 서버 · 가짜 Supabase · playwright 불러오기도 try 안에서: 가짜 DB 포트 충돌 등으로 중간에 던져도 finally 가 서버를 끈다(PR #117 권고 1)
  let server = null;
  let fake = null;
  let browser;
  /** @type {string[]} */
  const ids = [];
  try {
    server = await startPreview(port);
    if (FAKE) {
      const { startFakeSupabase } = await import('../verify/fake-postgrest.mjs');
      fake = await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
    }
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
    for (const route of matrix) {
      for (const [width, height] of route.viewports) {
        const context = await browser.newContext({
          viewport: { width, height },
          isMobile: width < 1024,
          hasTouch: width < 1024,
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
          locale: 'ko-KR',
        });
        const page = await context.newPage();
        const prefix = `${route.name}-${width}x${height}`;
        const scenes = await captureScenes(page, new URL(route.path, `http://127.0.0.1:${port}`).href, shotDir, prefix);
        ids.push(...scenes.map((s) => `${prefix}-${s}`));
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    server?.kill();
    fake?.close();
  }

  // 비교
  const manifestPath = path.join(baselineDir, 'manifest.json');
  const baseline = JSON.parse((await readOrNull(manifestPath))?.toString('utf8') ?? 'null');
  const scopeIds = new Set(ids);
  // --routes 로 일부만 찍었으면 그 경로의 기준선만 removed 후보로 본다
  const baseIds = Object.keys(baseline?.items ?? {}).filter((id) => !only || matrix.some((m) => id.startsWith(`${m.name}-`) && /^\d+x\d+-/.test(id.slice(m.name.length + 1))));
  const items = [];
  for (const id of [...new Set([...ids, ...baseIds])].sort()) {
    const cur = scopeIds.has(id) ? await readOrNull(path.join(shotDir, `${id}.png`)) : null;
    const base = baseline?.items?.[id] ? await readOrNull(path.join(baselineDir, 'screens', `${id}.png`)) : null;
    items.push({ id, ...(await compareImages(cur, base)) });
  }
  const commit = git('rev-parse', 'HEAD');
  const current = { commit, branch: git('rev-parse', '--abbrev-ref', 'HEAD'), clean: git('status', '--porcelain') === '' };
  const count = (s) => items.filter((i) => i.status === s).length;
  const result = {
    tool: 'capture',
    fake: FAKE,
    baselineDir,
    baseline: baseline ? { commit: baseline.commit, updatedAt: baseline.updatedAt, count: baseline.count } : null,
    current,
    total: ids.length,
    unchanged: count('unchanged'),
    changed: count('changed'),
    sizeChanged: count('size-changed'),
    added: count('added'),
    removed: count('removed'),
    seconds: Number(((performance.now() - t0) / 1000).toFixed(1)),
    tolerance: { channel: CHANNEL_TOLERANCE, ratio: RATIO_TOLERANCE },
    items: items.filter((i) => i.status !== 'unchanged'),
    unchangedIds: items.filter((i) => i.status === 'unchanged').map((i) => i.id),
  };
  await writeFile(path.join(outDir, 'changed.json'), `${JSON.stringify(result, null, 2)}\n`);
  await writeFile(path.join(outDir, 'changed.md'), toMarkdown({ baseline, current, items, baselineDir, outDir }));

  const diffCount = items.length - result.unchanged;
  console.log(`캡처 ${ids.length}장 · 달라진 장 ${diffCount}장 (변경 ${result.changed} · 크기 ${result.sizeChanged} · 추가 ${result.added} · 삭제 ${result.removed}) · ${result.seconds}초`);
  if (!baseline) console.log(`기준선 없음(${baselineDir}) — main 빌드에서 npm run capture -- --update-baseline`);
  for (const i of result.items.slice(0, 20)) console.log(`  ${i.status}  ${i.id}${typeof i.diffRatio === 'number' ? `  ${pct(i.diffRatio)}` : ''}`);
  if (result.items.length > 20) console.log(`  … ${result.items.length - 20}장 더`);
  console.log(`목록: ${path.relative(ROOT, path.join(outDir, 'changed.md')).split(path.sep).join('/')}`);

  if (UPDATE) {
    const branch = current.branch;
    if (branch !== 'main' || !current.clean) console.warn(`주의: 기준선은 main 병합본으로 만듭니다(지금 ${branch}${current.clean ? '' : ', 수정 있음'}).`);
    if (only) console.warn('주의: --routes 로 일부만 찍었습니다. 기준선의 다른 경로는 그대로 둡니다.');
    const keep = only ? Object.fromEntries(Object.entries(baseline?.items ?? {}).filter(([id]) => !baseIds.includes(id))) : {};
    if (!only) await rm(path.join(baselineDir, 'screens'), { recursive: true, force: true });
    await mkdir(path.join(baselineDir, 'screens'), { recursive: true });
    const next = { ...keep };
    for (const id of ids) {
      const buf = await readFile(path.join(shotDir, `${id}.png`));
      await copyFile(path.join(shotDir, `${id}.png`), path.join(baselineDir, 'screens', `${id}.png`));
      const { width, height } = await decode(buf);
      next[id] = { sha256: sha256(buf), width, height, file: `screens/${id}.png` };
    }
    const manifest = { commit, branch, updatedAt: new Date().toISOString(), count: Object.keys(next).length, items: next };
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`기준선 갱신: ${baselineDir} (${manifest.count}장, ${commit.slice(0, 7)})`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (e) {
    console.error(`✗ capture 실패: ${e.stack ?? e}`);
    process.exit(1);
  }
}
