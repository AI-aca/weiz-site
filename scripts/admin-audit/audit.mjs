/**
 * 관리자 화면끼리 같은 요소 점검(1단계 자료 뽑기). 관리자 흉내(가짜 세션 · 가짜 자료)로 /admin 아래 화면을 360 · 1280,
 * 센터 관리자 · 통합 관리자로 열어 제목 · 단추 · 입력 칸 · 체크 칸 · 칩 · 상태 표시 · 카드 · 알림 · 대화상자 · 포커스 테두리 · 44px · 가로 스크롤을 뽑고,
 * 같은 요소를 화면끼리 나란히 붙인 비교 그림을 만든다. 실제 DB 에 닿지 않는다.
 *
 * 준비: npm run build(또는 node scripts/build-fake.mjs). .env 또는 환경변수 PUBLIC_SUPABASE_URL 이 빌드와 같아야 한다(mock.mjs).
 * 실행: node scripts/admin-audit/audit.mjs [--out <폴더>] [--only key,key] [--widths 360,1280]
 *   결과: <폴더>/values.json · <폴더>/shots/*.png(화면 전체) · <폴더>/sheets/*.png(요소별 비교) · <폴더>/crops/**
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../../src/lib/admin/__tests__/mock.mjs';
import { adminInPage, focusRings } from './extract.mjs';
import { openScreen, start } from './harness.mjs';
import { SCREENS } from './screens.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const OUT = path.resolve(arg('--out', path.join(ROOT, 'reports', 'admin-audit')));
const ONLY = arg('--only', '') ? arg('--only', '').split(',') : null;
const WIDTHS = arg('--widths', '360,1280').split(',').map(Number);
const ROLE_NAME = { manager: '센터', owner: '통합', null: '로그인 전' };

await rm(path.join(OUT, 'crops'), { recursive: true, force: true });
for (const d of ['crops', 'shots', 'sheets']) await mkdir(path.join(OUT, d), { recursive: true });

const env = await start();
const values = { generated: new Date().toISOString(), pages: {} };
const crops = {};
const slug = (s) => s.replace(/[^\w가-힣]+/g, '_');

/** 비교 그림 재료로 요소 하나를 자른다(화면 안으로 굴려 찍음) */
async function crop(page, rect, key, label) {
  if (!rect || rect.w < 2 || rect.h < 2) return;
  const file = path.join(OUT, 'crops', `${slug(key)}__${slug(label)}.png`);
  const { width: vw, height: vh } = page.viewportSize();
  const pad = 6;
  await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, rect.y - 160));
  await page.waitForTimeout(60);
  const sy = await page.evaluate(() => window.scrollY);
  const y = Math.max(0, rect.y - sy - pad);
  const clip = { x: Math.max(0, rect.x - pad), y, width: Math.min(vw - Math.max(0, rect.x - pad), rect.w + pad * 2), height: Math.min(vh - y, rect.h + pad * 2) };
  if (clip.width < 2 || clip.height < 2) return;
  await page.screenshot({ path: file, clip });
  (crops[key] ??= []).push({ label, file });
}

try {
  for (const width of WIDTHS) {
    for (const screen of SCREENS.filter((s) => !ONLY || ONLY.includes(s.key))) {
      for (const role of screen.roles) {
        const tag = `${screen.key}@${width}:${role ?? 'anon'}`;
        const { page, context, errors, ok } = await openScreen(env, screen, role, width);
        const got = await page.evaluate(adminInPage);
        await page.keyboard.press('Tab');
        const rings = await page.evaluate(focusRings);
        values.pages[tag] = { name: screen.name, key: screen.key, path: screen.path, role, width, ok, errors, ...got, rings };
        await page.screenshot({ path: path.join(OUT, 'shots', `${screen.key}-${role ?? 'anon'}-${width}.png`), fullPage: true });
        // 비교 그림 재료: 종류 · 갈래마다 화면당 하나(처음 것)
        const label = `${screen.name} ${ROLE_NAME[role]} ${width}`;
        const seen = new Set();
        for (const it of got.items) {
          const k = `${it.kind}-${it.variant}-${width}`;
          if (seen.has(k) || !['heading', 'btn', 'field', 'check', 'badge', 'notice'].includes(it.kind)) continue;
          seen.add(k);
          await crop(page, { ...it.rect, w: Math.min(it.rect.w, width), h: Math.min(it.rect.h, 240) }, k, label);
        }
        console.log(`${ok ? '✓' : '✗'} ${tag} 요소 ${got.items.length} · 44px 미만 ${got.small.length} · 문서 폭 ${got.scrollW}${errors.length ? ` · 오류 ${errors.join(' / ')}` : ''}`);
        await context.close();
      }
    }
  }
  await writeFile(path.join(OUT, 'values.json'), JSON.stringify(values, null, 1));

  // 비교 그림: 요소 종류 · 갈래 · 폭마다 한 장, 그림 안에 화면 이름표
  for (const [key, list] of Object.entries(crops)) {
    if (list.length < 2) continue;
    const wide = key.endsWith('-1280');
    const imgs = await Promise.all(list.map(async (c) => ({ label: c.label, src: `data:image/png;base64,${(await readFile(c.file)).toString('base64')}` })));
    const html = `<!doctype html><meta charset="utf-8"><style>
      body{margin:0;padding:16px;background:#d9dde3;font:15px/1.4 sans-serif;color:#111}
      h1{font-size:20px;margin:0 0 12px}
      .g{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}
      figure{margin:0;background:#fff;border:1px solid #999;max-width:${wide ? 700 : 380}px}
      figcaption{background:#111;color:#fff;padding:4px 8px;font-weight:700}
      img{display:block;max-width:100%}
    </style><h1>${key}</h1><div class="g">${imgs.map((i) => `<figure><figcaption>${i.label}</figcaption><img src="${i.src}"></figure>`).join('')}</div>`;
    const ctx = await env.browser.newContext({ viewport: { width: 1600, height: 800 } });
    const page = await ctx.newPage();
    await page.setContent(html);
    await page.screenshot({ path: path.join(OUT, 'sheets', `${slug(key)}.png`), fullPage: true });
    await ctx.close();
  }
  console.log(`admin-audit: 화면 ${Object.keys(values.pages).length} · 비교 그림 ${Object.keys(crops).length} → ${OUT}`);
} finally {
  await env.stop();
}
