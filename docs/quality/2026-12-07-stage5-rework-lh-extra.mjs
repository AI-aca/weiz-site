/**
 * 글 자동화 5단계 재작업(PR #69 · #70 · #71) 독립 채점 — 경로 지도 밖 설명회 화면(232 마감 · 233 끝남)과 #70 공용 글꼴 변경의 영향을 볼 보통 글(공지 201 · 학급개설 211 · 소식지 221 · 이야기 103 · 입시 302)의 Lighthouse 보조 측정.
 * 채점 담당이 만든 것. docs/quality/2026-12-07-stage5-lh-extra.mjs 와 같은 절차(scripts/lighthouse.mjs 의 cpuBusy · startStatic, 가짜 Supabase, 매번 새 Chrome, CPU 15% 미만 기다림, 5회 가운데 값). 측정할 주소만 다르다.
 * 실행: node scripts/build-fake.mjs 뒤 `node docs/quality/2026-12-07-stage5-rework-lh-extra.mjs [--port 8260] [--pages a,b]`
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import { chromium } from 'playwright';
import { cpuBusy, startStatic } from '../../scripts/lighthouse.mjs';
import { startFakeSupabase } from '../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ALL = {
  'ev-closed-232': '/songdo/notices/232/',
  'ev-past-233': '/songdo/notices/233/',
  'notice-201': '/songdo/notices/201/',
  'class-211': '/songdo/notices/211/',
  'newsletter-221': '/songdo/notices/221/',
  'story-103': '/songdo/stories/103/',
  'admission-302': '/admission/302/',
};
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const dist = path.resolve(arg('--dist', path.join(ROOT, 'dist')));
const out = path.resolve(arg('--out', path.join(ROOT, 'reports/quality/stage5-rework/lh-extra')));
const port = Number(arg('--port', 8260));
const keys = arg('--pages', Object.keys(ALL).join(',')).split(',');
const RUNS = 5;

async function waitIdle(limit = 15, maxMs = 180000) {
  const start = Date.now();
  let busy = await cpuBusy();
  while (busy >= limit && Date.now() - start < maxMs) busy = await cpuBusy(3000);
  return busy;
}

await mkdir(out, { recursive: true });
const fake = await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
const server = await startStatic(dist, port);
const base = `http://127.0.0.1:${port}`;
const result = { date: new Date().toISOString(), dist: path.relative(ROOT, dist), pages: [] };
try {
  for (const key of keys) {
    const p = ALL[key];
    const probe = await fetch(base + p);
    if (probe.status !== 200) {
      result.pages.push({ key, path: p, skipped: probe.status });
      continue;
    }
    const runs = [];
    let discarded = 0;
    for (let i = 0; i < RUNS; i += 1) {
      const busy = await waitIdle();
      const chrome = await chromeLauncher.launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new', '--no-first-run', '--disable-extensions'] });
      try {
        const rr = await lighthouse(base + p, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance'] });
        const a = rr.lhr.audits;
        const reqs = a['network-requests']?.details?.items ?? [];
        const stall = reqs.find((r) => /^https?:\/\/127\.0\.0\.1[:/]/.test(r.url) && r.networkEndTime - r.networkRequestTime > 3000);
        if (stall && discarded < 3) {
          discarded += 1;
          i -= 1;
          continue;
        }
        const fonts = reqs.filter((r) => r.resourceType === 'Font').map((r) => `${r.url.split('/').pop()} ${(r.transferSize / 1024).toFixed(1)}KB`);
        runs.push({
          score: Math.round((rr.lhr.categories.performance.score ?? 0) * 100),
          lcp: Math.round(a['largest-contentful-paint'].numericValue),
          cls: Math.round(a['cumulative-layout-shift'].numericValue * 1000) / 1000,
          tbt: Math.round(a['total-blocking-time'].numericValue),
          bytes: a['total-byte-weight']?.numericValue ?? null,
          fonts,
          busy,
        });
        console.log(`${key} ${i + 1}/${RUNS}: ${runs.at(-1).score} LCP ${runs.at(-1).lcp} CLS ${runs.at(-1).cls}`);
      } finally {
        chrome.kill();
      }
    }
    const sorted = [...runs].sort((x, y) => x.score - y.score || y.lcp - x.lcp);
    const scores = runs.map((r) => r.score);
    result.pages.push({ key, path: p, scores, min: Math.min(...scores), max: Math.max(...scores), median: sorted[Math.floor(sorted.length / 2)], discarded });
  }
} finally {
  server.close();
  fake.close();
}
await writeFile(path.join(out, 'summary.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.pages.map((p) => [p.key, p.scores, p.median?.lcp, p.median?.cls]), null, 0));
