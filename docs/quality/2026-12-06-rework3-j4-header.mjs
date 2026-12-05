// 재작업 3차 J4 재판정: 관리자 9경로 × 계정 4종 × 6개 폭에서 로그인 후 헤더 높이·로그아웃·겹침·가로 넘침, 버튼·입력칸 높이를 잰다.
// 실행: node j4-header.mjs <저장소 루트> <출력 폴더>   (dist 는 배포용 빌드, 실제 DB 요청 없음 — 가짜 응답)
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, out] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules/playwright/index.mjs')).href);
const { MANAGER, OWNER, mock, startPreview, supabaseRef } = await import(pathToFileURL(path.join(root, 'src/lib/admin/__tests__/mock.mjs')).href);

const PORT = 4419;
const BASE = `http://127.0.0.1:${PORT}`;
const ROUTES = [
  ['admin-dashboard', '/admin/'], ['admin-inquiries', '/admin/inquiries/'], ['admin-notices', '/admin/notices/'],
  ['admin-stories', '/admin/stories/'], ['admin-admission', '/admin/admission/'], ['admin-events', '/admin/events/'],
  ['admin-results', '/admin/results/'], ['admin-center', '/admin/center/'], ['admin-accounts', '/admin/accounts/'],
];
const ACCOUNTS = [
  ['owner', OWNER],
  ['manager-songdo', MANAGER], // '테스트 실장 · 송도센터 관리자' — 2차에서 113px 이던 조합
  ['manager-baegot', { ...MANAGER, name: '홍길동', center_id: 'baegot' }], // 2차에서 113px 이던 조합
  ['manager-long', { ...MANAGER, name: '시흥배곧센터 운영실 담당자', center_id: 'baegot' }],
];
const WIDTHS = [360, 390, 430, 768, 1024, 1440];

await mkdir(out, { recursive: true });
const ref = await supabaseRef();
const server = await startPreview(PORT);
const browser = await chromium.launch();
const rows = [];
try {
  for (const [name, p] of ROUTES) {
    for (const [acc, admin] of ACCOUNTS) {
      for (const width of WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await mock(page, ref, { admin });
        await page.goto(`${BASE}${p}`);
        const user = page.locator('[data-admin-user]:not([hidden])');
        let userShown = true;
        try { await user.waitFor({ timeout: 8000 }); } catch { userShown = false; }
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
          const top = document.querySelector('.adm-top');
          const brand = document.querySelector('.adm-brand');
          const userEl = document.querySelector('[data-admin-user]');
          const logout = document.querySelector('[data-admin-logout]');
          const overlap = (a, b) => a && b && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
          const vis = (el) => el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
          const btns = [...document.querySelectorAll('.adm-btn:not(.adm-btn--small), .adm-file-btn')].filter(vis).map((el) => Math.round(el.getBoundingClientRect().height));
          const inputs = [...document.querySelectorAll('.adm-input')].filter(vis).map((el) => [Math.round(el.getBoundingClientRect().height), parseFloat(getComputedStyle(el).fontSize)]);
          const rb = brand && r(brand), ru = userEl && r(userEl), rl = logout && r(logout);
          return {
            header: top ? Math.round((top.getBoundingClientRect().height - parseFloat(getComputedStyle(top).borderBottomWidth)) * 10) / 10 : null,
            logout: rl ? [Math.round(rl.w), Math.round(rl.h)] : null,
            overlap: !!(overlap(rb, ru) || overlap(ru, rl) || overlap(rb, rl)),
            userInView: ru ? ru.x >= 0 && ru.r <= innerWidth + 0.5 : null,
            userText: userEl?.textContent.replace(/\s+/g, ' ').trim() ?? null,
            userTitle: userEl?.title ?? null,
            truncated: userEl ? [...userEl.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 1) || userEl.scrollWidth > userEl.clientWidth + 1 : null,
            docWidth: document.documentElement.scrollWidth,
            btnMin: btns.length ? Math.min(...btns) : null,
            inputMin: inputs.length ? Math.min(...inputs.map((x) => x[0])) : null,
            inputFontMin: inputs.length ? Math.min(...inputs.map((x) => x[1])) : null,
            h1: document.querySelector('h1')?.textContent.trim() ?? null,
          };
        });
        rows.push({ route: name, path: p, account: acc, width, userShown, errors, ...m });
        if (width === 360 || width === 1440) await page.screenshot({ path: path.join(out, `${name}-${acc}-${width}.png`), clip: { x: 0, y: 0, width, height: 200 } });
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  server.kill?.();
  server.close?.();
}
await writeFile(path.join(out, 'j4-header.json'), JSON.stringify(rows, null, 2));
const bad = rows.filter((x) => x.userShown && (x.header > 60 || x.overlap || !x.userInView || x.docWidth > x.width || (x.logout && (x.logout[0] < 44 || x.logout[1] < 44)) || (x.btnMin !== null && x.btnMin < 52) || (x.inputMin !== null && x.inputMin < 52) || (x.inputFontMin !== null && x.inputFontMin < 16)));
const maxH = Math.max(...rows.filter((x) => x.userShown).map((x) => x.header));
console.log(JSON.stringify({ total: rows.length, shown: rows.filter((x) => x.userShown).length, notShown: rows.filter((x) => !x.userShown).map((x) => `${x.route}/${x.account}/${x.width}`), maxHeader: maxH, bad: bad.length, errors: rows.filter((x) => x.errors.length).length }, null, 2));
for (const b of bad.slice(0, 20)) console.log(JSON.stringify(b));
process.exit(0);
