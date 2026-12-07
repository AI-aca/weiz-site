/**
 * Lighthouse 모바일 측정(docs/09) — 누구나 같은 방식으로 다시 잴 수 있게 절차를 고정한다.
 *
 * 절차
 *  1) 빌드 결과(dist)를 gzip 압축 정적 서버로 띄운다(GitHub Pages 처럼 html·css·js·svg 를 gzip 으로 보냄).
 *  2) 시험 전용 가짜 Supabase(verify/fake-postgrest.mjs, 읽기만)를 띄운다. 가짜 글 빌드(node scripts/build-fake.mjs)의
 *     브라우저 조회가 이 서버로 간다. 실제 DB 에 닿지 않는다.
 *  3) 페이지마다 Lighthouse 12(모바일 기본값: 느린 4G·CPU 4배 흉내, 성능 항목만)를 N번(기본 5번) 돌린다.
 *     매번 새 Chrome(Playwright chromium)을 띄우고, 돌리기 전에 PC 의 CPU 가 한가해질 때까지 기다린다
 *     (다른 작업이 돌면 점수가 내려간다).
 *     이 PC 안 서버로 가는 요청이 3초 넘게 멈춘 회차(측정 환경 문제, 서버는 바로 응답함)는 버리고 다시 잰다(페이지당 3회까지).
 *  4) 성능 점수의 가운데 값(동점이면 LCP 가운데)인 회차를 대표로 삼아 지표·LCP 요소·LCP 단계별 시간·
 *     렌더를 막는 자원을 표로 쓴다. 흔들림 폭(최저~최고)도 함께 쓴다.
 *
 * 실행
 *   node scripts/build-fake.mjs      # 가짜 글 빌드(글 페이지가 생긴다)
 *   npm run lighthouse               # 결과: reports/lighthouse/summary.md · summary.json · <페이지>-<회차>.json
 *   npm run lighthouse -- --runs 3 --pages hub,songdo --dist <다른 dist> --out <폴더> --label <이름>
 *   npm run lighthouse -- --no-wait  # CPU 한가함 기다리지 않음(CI 처럼 전용 러너)
 *   npm run lighthouse -- --pages routes --out reports/quality/lighthouse  # verify/routes.json 모든 경로(품질 채점, docs/18)
 *   npm run lighthouse -- --pages newsletter,newsletter-40,notice  # 소식지 글 · 비교용 일반 공지(EXTRA_PAGES)
 *
 * 주의: 빌드·verify 와 동시에 돌리지 않는다. 결과는 이 PC 의 실험실 값이고 실제 배포 주소 값과 다를 수 있다.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';
import { startFakeSupabase } from '../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 측정 페이지(docs/09 최종 QA: 통합 메인, 송도센터, 글 페이지) */
export const PAGES = {
  hub: { name: '통합 메인', path: '/' },
  songdo: { name: '송도센터', path: '/songdo/' },
  post: { name: '글 페이지', path: '/admission/301/' },
};

/** 기본 측정 밖, --pages 로 고르는 쪽(가짜 글 빌드에만 있음): 소식지 글 · 비교용 일반 센터 공지 */
export const EXTRA_PAGES = {
  newsletter: { name: '소식지 글(가짜 221)', path: '/songdo/notices/221/' },
  'newsletter-40': { name: '소식지 글 일정 40건(가짜 223)', path: '/songdo/notices/223/' },
  notice: { name: '센터 공지 글(가짜 201)', path: '/songdo/notices/201/' },
};

function args(argv) {
  const out = { runs: 5, pages: Object.keys(PAGES), dist: path.join(ROOT, 'dist'), out: path.join(ROOT, 'reports/lighthouse'), wait: true, label: '', port: 4390, idle: 15 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--runs') out.runs = Number(next());
    else if (a === '--pages') out.pages = next().split(',');
    else if (a === '--dist') out.dist = path.resolve(next());
    else if (a === '--out') out.out = path.resolve(next());
    else if (a === '--label') out.label = next();
    else if (a === '--port') out.port = Number(next());
    else if (a === '--idle') out.idle = Number(next());
    else if (a === '--no-wait') out.wait = false;
  }
  return out;
}

// ---------- gzip 정적 서버 ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};
const COMPRESS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.xml', '.svg', '.txt', '.webmanifest']);

/** dist 를 GitHub Pages 처럼 보낸다: 폴더는 index.html, 끝 슬래시 없는 폴더는 301, 없으면 404.html(404). */
export function startStatic(distDir, port) {
  const cache = new Map();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let rel = decodeURIComponent(url.pathname);
      let file = path.join(distDir, ...rel.split('/').filter(Boolean));
      let s = await stat(file).catch(() => null);
      if (s?.isDirectory()) {
        if (!rel.endsWith('/')) {
          res.writeHead(301, { location: rel + '/' + url.search });
          res.end();
          return;
        }
        file = path.join(file, 'index.html');
        s = await stat(file).catch(() => null);
      }
      let status = 200;
      if (!s) {
        status = 404;
        file = path.join(distDir, '404.html');
        s = await stat(file).catch(() => null);
        if (!s) {
          res.writeHead(404);
          res.end();
          return;
        }
      }
      const ext = path.extname(file).toLowerCase();
      const headers = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'max-age=600' };
      if (COMPRESS.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
        let body = cache.get(file);
        if (!body) {
          body = gzipSync(await readFile(file), { level: 9 });
          cache.set(file, body);
        }
        res.writeHead(status, { ...headers, 'content-encoding': 'gzip', 'content-length': body.length, vary: 'Accept-Encoding' });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }
      res.writeHead(status, { ...headers, 'content-length': s.size });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).pipe(res);
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

// ---------- CPU 한가함 ----------

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    for (const [k, v] of Object.entries(c.times)) {
      total += v;
      if (k === 'idle') idle += v;
    }
  }
  return { idle, total };
}

/** ms 동안 PC 전체 CPU 사용률(%) */
export async function cpuBusy(ms = 2000) {
  const a = cpuTimes();
  await new Promise((r) => setTimeout(r, ms));
  const b = cpuTimes();
  const total = b.total - a.total;
  return total > 0 ? Math.round((1 - (b.idle - a.idle) / total) * 1000) / 10 : 0;
}

/** CPU 사용률이 limit% 아래로 내려갈 때까지(최대 maxMs) 기다리고 마지막 값을 돌려준다. */
async function waitIdle(limit, maxMs = 180000) {
  const start = Date.now();
  let busy = await cpuBusy();
  while (busy >= limit && Date.now() - start < maxMs) {
    process.stdout.write(`  CPU ${busy}% — 한가해질 때까지 기다림\n`);
    busy = await cpuBusy(3000);
  }
  return busy;
}

// ---------- 결과 정리 ----------

const ms = (v) => (v == null ? null : Math.round(v));

function lcpPhases(lhr) {
  // Lighthouse 12: largest-contentful-paint-element 의 두 번째 표가 단계별 시간(TTFB·Load Delay·Load Time·Render Delay)
  const items = lhr.audits['largest-contentful-paint-element']?.details?.items ?? [];
  const table = items.find((t) => t?.items?.some?.((r) => r.phase));
  const out = {};
  for (const r of table?.items ?? []) out[r.phase] = ms(r.timing);
  return out;
}

function lcpElement(lhr) {
  const items = lhr.audits['largest-contentful-paint-element']?.details?.items ?? [];
  const node = items.flatMap((t) => t?.items ?? []).find((r) => r.node)?.node;
  return node ? { selector: node.selector ?? '', snippet: (node.snippet ?? '').slice(0, 160), label: node.nodeLabel ?? '' } : null;
}

function renderBlocking(lhr) {
  const items = lhr.audits['render-blocking-resources']?.details?.items ?? [];
  return items.map((r) => ({ url: r.url.replace(/^https?:\/\/[^/]+/, ''), bytes: r.totalBytes, wastedMs: ms(r.wastedMs) }));
}

function pick(lhr, busy) {
  const a = lhr.audits;
  const requests = a['network-requests']?.details?.items ?? [];
  const byType = {};
  for (const r of requests) byType[r.resourceType ?? 'Other'] = (byType[r.resourceType ?? 'Other'] ?? 0) + (r.transferSize ?? 0);
  return {
    score: Math.round((lhr.categories.performance.score ?? 0) * 100),
    fcp: ms(a['first-contentful-paint'].numericValue),
    lcp: ms(a['largest-contentful-paint'].numericValue),
    tbt: ms(a['total-blocking-time'].numericValue),
    cls: Math.round(a['cumulative-layout-shift'].numericValue * 1000) / 1000,
    si: ms(a['speed-index'].numericValue),
    bytes: a['total-byte-weight']?.numericValue ?? null,
    requests: requests.length,
    byType,
    lcpElement: lcpElement(lhr),
    phases: lcpPhases(lhr),
    renderBlocking: renderBlocking(lhr),
    cpuBusyBefore: busy,
    warnings: lhr.runWarnings ?? [],
  };
}

/** 이 PC 안 서버(127.0.0.1)로 가는 요청 중 STALL_MS 넘게 걸린 것이 있으면 그 설명. 느린 4G 흉내는 계산(simulate)이라 실제 요청은 수 ms 면 끝난다. */
const STALL_MS = 3000;
const MAX_DISCARD = 3;
function localStall(lhr) {
  const items = lhr.audits['network-requests']?.details?.items ?? [];
  const slow = items.find((r) => /^https?:\/\/127\.0\.0\.1[:/]/.test(r.url) && r.networkEndTime - r.networkRequestTime > STALL_MS);
  return slow ? `${slow.url.replace(/^https?:\/\/[^/]+/, '')} ${Math.round(slow.networkEndTime - slow.networkRequestTime)}ms` : '';
}

const median = (xs) => {
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/** 가운데 회차: 점수 순(동점이면 LCP 순)으로 줄 세워 가운데 */
function medianRun(runs) {
  const s = [...runs].sort((x, y) => x.score - y.score || y.lcp - x.lcp);
  return s[Math.floor(s.length / 2)];
}

const kb = (n) => (n == null ? '—' : `${(n / 1024).toFixed(1)}KB`);
const sec = (n) => (n == null ? '—' : `${(n / 1000).toFixed(2)}s`);

function summaryMd(result) {
  const L = [];
  L.push(`# Lighthouse 모바일 측정${result.label ? ` — ${result.label}` : ''}`);
  L.push('');
  L.push(`- 일시: ${result.date} · Lighthouse ${result.lighthouse} · Chromium ${result.chrome} · ${result.runs}회, 가운데 값`);
  L.push(`- 서버: dist(${result.dist}) gzip 정적 서버 + 가짜 Supabase. 측정 전 CPU 한가함 기다림: ${result.wait ? `예(${result.idle}% 미만)` : '아니오'}`);
  L.push('');
  L.push('| 페이지 | 성능(가운데) | 흔들림(최저~최고) | FCP | LCP | TBT | CLS | SI | 전송 용량 | 요청 수 |');
  L.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const p of result.pages) {
    const m = p.median;
    L.push(`| ${p.name} \`${p.path}\` | **${m.score}** | ${p.min}~${p.max} (${p.scores.join('/')})${p.discarded ? ` · 멈춤 ${p.discarded}회 버림` : ''} | ${sec(m.fcp)} | ${sec(m.lcp)} | ${m.tbt}ms | ${m.cls} | ${sec(m.si)} | ${kb(m.bytes)} | ${m.requests} |`);
  }
  L.push('');
  L.push('## LCP 요소와 단계별 시간(가운데 회차)');
  L.push('');
  L.push('| 페이지 | LCP 요소 | 응답 대기(TTFB) | 자원 로드 지연 | 로드 시간 | 렌더 지연 |');
  L.push('|---|---|---|---|---|---|');
  for (const p of result.pages) {
    const m = p.median;
    const ph = m.phases;
    const el = m.lcpElement ? `\`${m.lcpElement.selector}\` ${m.lcpElement.label.slice(0, 40)}` : '—';
    L.push(`| ${p.name} | ${el} | ${ph.TTFB ?? '—'}ms | ${ph['Load Delay'] ?? '—'}ms | ${ph['Load Time'] ?? '—'}ms | ${ph['Render Delay'] ?? '—'}ms |`);
  }
  L.push('');
  L.push('## 렌더를 막는 자원 · 종류별 전송 용량(가운데 회차)');
  L.push('');
  for (const p of result.pages) {
    const m = p.median;
    const rb = m.renderBlocking.map((r) => `${r.url} ${kb(r.bytes)}`).join(', ') || '없음';
    const types = Object.entries(m.byType)
      .sort((x, y) => y[1] - x[1])
      .map(([k, v]) => `${k} ${kb(v)}`)
      .join(', ');
    L.push(`- ${p.name}: 렌더 막음 — ${rb} / 전송 — ${types}`);
  }
  L.push('');
  L.push('## 회차별');
  L.push('');
  L.push('| 페이지 | 회차 | 성능 | FCP | LCP | TBT | 측정 전 CPU |');
  L.push('|---|---|---|---|---|---|---|');
  for (const p of result.pages) {
    p.runs.forEach((r, i) => L.push(`| ${p.name} | ${i + 1} | ${r.score} | ${sec(r.fcp)} | ${sec(r.lcp)} | ${r.tbt}ms | ${r.cpuBusyBefore ?? '—'}% |`));
  }
  L.push('');
  return L.join('\n');
}

// ---------- 실행 ----------

async function main() {
  const opt = args(process.argv.slice(2));
  await stat(path.join(opt.dist, 'index.html')).catch(() => {
    console.error(`${opt.dist} 에 빌드 결과가 없습니다. 먼저 node scripts/build-fake.mjs 로 가짜 글 빌드를 하세요.`);
    process.exit(1);
  });
  await mkdir(opt.out, { recursive: true });
  const fake = await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
  const server = await startStatic(opt.dist, opt.port);
  const base = `http://127.0.0.1:${opt.port}`;
  const chromePath = chromium.executablePath();
  const lhPkg = JSON.parse(await readFile(path.join(ROOT, 'node_modules/lighthouse/package.json'), 'utf8'));
  const result = { label: opt.label, date: new Date().toISOString(), lighthouse: lhPkg.version, chrome: '', runs: opt.runs, dist: path.relative(ROOT, opt.dist) || '.', wait: opt.wait, idle: opt.idle, pages: [] };

  try {
    // --pages routes : verify/routes.json 의 모든 경로(품질 채점 docs/18 "속도"). 경로 이름(name)을 하나씩 줄 수도 있다.
    const routeList = JSON.parse(await readFile(path.join(ROOT, 'verify', 'routes.json'), 'utf8')).routes;
    const ROUTES = Object.fromEntries(routeList.map((r) => [r.name, { name: r.name, path: r.path, status: r.status ?? 200 }]));
    const keys = opt.pages.flatMap((k) => (k === 'routes' ? routeList.map((r) => r.name) : [k]));
    for (const key of keys) {
      const page = PAGES[key] ?? EXTRA_PAGES[key] ?? ROUTES[key];
      if (!page) throw new Error(`모르는 페이지 ${key}. 가능한 값: ${[...Object.keys(PAGES), ...Object.keys(EXTRA_PAGES)].join(', ')}, routes, verify/routes.json 의 name`);
      const probe = await fetch(base + page.path);
      if (probe.status !== (page.status ?? 200)) {
        console.log(`${page.name} ${page.path}: ${probe.status} — 이 빌드에 없어 건너뜀`);
        continue;
      }
      const runs = [];
      let discarded = 0;
      for (let i = 0; i < opt.runs; i += 1) {
        const busy = opt.wait ? await waitIdle(opt.idle) : null;
        // CI(리눅스 러너)는 샌드박스를 쓸 수 없는 경우가 있어 끈다(Playwright 도 같은 기본값).
        const flags = ['--headless=new', '--no-first-run', '--disable-extensions', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
        const chrome = await chromeLauncher.launch({ chromePath, chromeFlags: flags });
        try {
          const rr = await lighthouse(base + page.path, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance'] });
          result.chrome = rr.lhr.environment?.hostUserAgent?.match(/Chrome\/([\d.]+)/)?.[1] ?? '';
          const stalled = localStall(rr.lhr);
          if (stalled && discarded < MAX_DISCARD) {
            // 이 PC 안 서버로 가는 요청이 몇 초씩 멈춘 회차는 사이트가 아니라 측정 환경 문제라 버리고 다시 잰다.
            // (2026-12-03: 서버는 바로 응답했는데 Chrome 쪽에서 모든 요청이 약 10초 멈춘 회차가 가끔 나옴 — 성능 62)
            discarded += 1;
            i -= 1;
            console.log(`${page.name}: 측정 환경 멈춤(${stalled}) — 버리고 다시 잼`);
            continue;
          }
          const r = pick(rr.lhr, busy);
          runs.push(r);
          await writeFile(path.join(opt.out, `${key}-${i + 1}.json`), rr.report);
          console.log(`${page.name} ${i + 1}/${opt.runs}: 성능 ${r.score} FCP ${sec(r.fcp)} LCP ${sec(r.lcp)} TBT ${r.tbt}ms (CPU ${busy ?? '—'}%)`);
        } finally {
          chrome.kill();
        }
      }
      const scores = runs.map((r) => r.score);
      result.pages.push({ key, ...page, discarded, scores, min: Math.min(...scores), max: Math.max(...scores), medianScore: median(scores), median: medianRun(runs), runs });
    }
  } finally {
    server.close();
    fake.close();
  }
  await writeFile(path.join(opt.out, 'summary.json'), JSON.stringify(result, null, 2));
  const md = summaryMd(result);
  await writeFile(path.join(opt.out, 'summary.md'), md);
  console.log('\n' + md);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
