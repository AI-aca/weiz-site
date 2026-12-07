// 4단계-다 채점 탐침 R6: 글쓰기 화면(/admin/notices/#edit-N)에서 자료가 맞지 않는 임시저장 소식지를 원장님이 [공개]할 수 있는가. 가짜 응답만 씀. 실행: npm run build 뒤 node docs/quality/2026-12-07-stage4c-probe-r6.mjs
import { chromium } from 'playwright';
import { OWNER, mock, startPreview, supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';
const ref = await supabaseRef();
const server = await startPreview(7841);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' })).newPage();
page.on('dialog', (d) => d.accept());
const row = { id: 61, type: 'notice', center_id: 'songdo', category: null, title: '2027년 5월 소식지', summary: '', body: '', images: [], attachments: [], cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z', requested_at: null, reviewed_at: null, return_reason: null, template: 'newsletter', newsletter_month: '2027-05-01',
  template_data: { month: '2027-05', weeks: [], pay: null, holidays: [{ date: '2027-05-05', name: '어린이날', open: null }], events: [{ start: '2027-06-20', end: '', kind: 'exam', title: '달 밖 일정', target: '', note: '' }], cards: [] } };
const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row] } });
await page.goto('http://127.0.0.1:7841/admin/notices/#edit-61');
await page.waitForTimeout(2000);
const btns = await page.locator('button').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => e.textContent.trim()));
const pub = page.getByRole('button', { name: /^공개$|고쳐서 공개/ }).first();
const label = await pub.innerText().catch(() => null);
for (let k = 0; k < 2; k += 1) { await pub.click().catch(() => {}); await page.waitForTimeout(800); }
const patch = log.filter((l) => l.table === 'posts' && l.method === 'PATCH').map((l) => ({ status: l.body.status, holidays: l.body.template_data?.holidays, ev: l.body.template_data?.events?.[0]?.start }));
const err = await page.locator('[role=alert]:visible').allInnerTexts().catch(() => []);
console.log(JSON.stringify({ url: page.url(), label, btns: btns.slice(-6), patch, err }, null, 1));
await browser.close(); server.kill();
