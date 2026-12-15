/**
 * 관리자 입력 화면 오류 점검(2026-12-15 총괄 결정 — 오류 글이 휴대폰에서 바로 보이게, 모든 입력 화면에서 같은 방식으로).
 * 오류 장면(screens.mjs 의 error: 'field' · 'server')을 360×640 · 1280×800 으로 열어, 처음 보이는 화면(스크롤 없음) 그림과
 * 오류 칸 · 칸 아래 오류 글 · 초점 · 묶음 상자 · 알림 띠 값을 남긴다. 관리자 흉내(가짜 세션 · 가짜 자료)만 쓴다 — 실제 DB 에 닿지 않는다.
 *
 * 준비: npm run build(또는 node scripts/build-fake.mjs). 실행: node scripts/admin-audit/errors.mjs [--out <폴더>] [--only key,key] [--widths 360,1280]
 *   결과: <폴더>/values.json · <폴더>/shots/<key>-<역할>-<폭>.png(보이는 화면만)
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../../src/lib/admin/__tests__/mock.mjs';
import { errorsInPage } from './extract.mjs';
import { openScreen, start } from './harness.mjs';
import { SCREENS } from './screens.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const OUT = path.resolve(arg('--out', path.join(ROOT, 'reports', 'admin-errors')));
const ONLY = arg('--only', '') ? arg('--only', '').split(',') : null;
const WIDTHS = arg('--widths', '360,1280').split(',').map(Number);
await mkdir(path.join(OUT, 'shots'), { recursive: true });

const env = await start();
const values = { generated: new Date().toISOString(), pages: {} };
try {
  for (const width of WIDTHS) {
    for (const screen of SCREENS.filter((s) => s.error && (!ONLY || ONLY.includes(s.key)))) {
      for (const role of screen.roles) {
        const tag = `${screen.key}@${width}:${role ?? 'anon'}`;
        const { page, context, errors, ok } = await openScreen(env, screen, role, width);
        const got = await page.evaluate(errorsInPage);
        values.pages[tag] = { name: screen.name, key: screen.key, error: screen.error, gone: screen.gone ?? null, oneMessage: screen.oneMessage ?? false, expect: screen.expect ?? null, role, width, ok, errors, ...got };
        await page.screenshot({ path: path.join(OUT, 'shots', `${screen.key}-${role ?? 'anon'}-${width}.png`) });
        const bad = got.invalid.filter((x) => !x.err || !x.errInView).length;
        console.log(`${ok ? '✓' : '✗'} ${tag} 오류 칸 ${got.invalid.length}(글 없음 · 안 보임 ${bad}) · 초점 ${got.focus.what} · 상자 ${got.boxes.map((b) => `${b.inView ? '보임' : '안 보임'}`).join(',') || '-'}${errors.length ? ` · ${errors.join(' / ')}` : ''}`);
        await context.close();
      }
    }
  }
  await writeFile(path.join(OUT, 'values.json'), JSON.stringify(values, null, 1));
  console.log(`admin-errors: 장면 ${Object.keys(values.pages).length} → ${OUT}`);
} finally {
  await env.stop();
}
