// 글 자동화 5단계 채점 — 설명회 안내 글과 보통 공지의 Lighthouse LCP 요소 · 관측 FCP · 요청 순서를 한 번 재서 비교(채점 담당). 실행: 가짜 빌드 뒤 MSYS_NO_PATHCONV=1 FAKE_SUPABASE_PORT=58129 node docs/quality/2026-12-07-stage5-lcp-why.mjs /songdo/notices/231/ /songdo/notices/201/
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import { chromium } from 'playwright';
import { startStatic } from '../../scripts/lighthouse.mjs';
import { startFakeSupabase } from '../../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES } from '../../verify/fake-data.mjs';
const fake = await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
const server = await startStatic('dist', 8175);
for (const p of process.argv.slice(2)) {
  const chrome = await chromeLauncher.launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new'] });
  const rr = await lighthouse('http://127.0.0.1:8175' + p, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance'] });
  chrome.kill();
  const a = rr.lhr.audits;
  const el = a['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node;
  const ph = a['largest-contentful-paint-element']?.details?.items?.[1]?.items;
  console.log(p, Math.round(rr.lhr.categories.performance.score * 100), 'FCP', Math.round(a['first-contentful-paint'].numericValue), 'LCP', Math.round(a['largest-contentful-paint'].numericValue));
  console.log('  el', el?.selector, '|', el?.snippet?.slice(0, 160));
  console.log('  phases', JSON.stringify(ph));
  const m = a.metrics?.details?.items?.[0] ?? {}; console.log('  observed FCP', Math.round(m.observedFirstContentfulPaint), 'LCP', Math.round(m.observedLargestContentfulPaint), 'TBT', Math.round(m.totalBlockingTime)); console.log('  rb', JSON.stringify((a['render-blocking-resources']?.details?.items ?? []).map((x) => [x.url.slice(-40), Math.round(x.wastedMs)]))); console.log('  boot', JSON.stringify((a['bootup-time']?.details?.items ?? []).slice(0, 4).map((x) => [x.url.slice(-40), Math.round(x.total)]))); console.log('  mt', JSON.stringify((a['mainthread-work-breakdown']?.details?.items ?? []).slice(0, 5).map((x) => [x.group, Math.round(x.duration)])));
  const reqs = (a['network-requests']?.details?.items ?? []).map((r) => `${Math.round(r.networkRequestTime)}-${Math.round(r.networkEndTime)} ${r.resourceType} ${r.url.replace(/^https?:\/\/127\.0\.0\.1:\d+/, '').slice(0, 90)}`);
  console.log('  ' + reqs.join('\n  '));
}
server.close(); fake.close();
