/**
 * 관리자 화면끼리 같은 요소 검사(CI e2e-admin 의 admin-same 단계, ci:local --with-e2e · --admin-e2e).
 * 관리자 흉내(가짜 세션 · 가짜 자료, src/lib/admin/__tests__/mock.mjs)로 /admin 화면을 360 · 1280, 센터 · 통합 관리자로 열고
 * 제목 · 단추 · 입력 칸 · 체크 칸 · 칩 · 상태 꼬리표 · 목록 카드 · 머리말 · 포커스 테두리 · 44px · 가로 스크롤이 화면마다 같은지 단언한다(same-rules.mjs).
 * 오류 장면(screens.mjs error)은 칸 아래 오류 글 · 첫 오류 칸 초점 · 360×640 화면 안 · 서버 거절 글 자리도 단언한다(same-rules.mjs checkErrors).
 * 의도된 차이는 same-rules.mjs INTENDED 에 이유와 함께. 실제 DB · AI · 관리자 계정에 닿지 않는다.
 *
 * 준비: node scripts/build-fake.mjs(또는 npm run build) — PUBLIC_SUPABASE_URL(환경변수 또는 .env)이 빌드와 같아야 한다
 * 실행: node scripts/admin-audit/same.e2e.mjs        (포트 ADMIN_SAME_PORT, 없으면 빈 포트)
 * 출력: 통과면 한 줄, 실패면 다른 곳만 자세히(종료 코드 1). 뽑은 값 전체: reports/admin-same/values.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../../src/lib/admin/__tests__/mock.mjs';
import { adminInPage, errorsInPage, focusRings } from './extract.mjs';
import { openScreen, start } from './harness.mjs';
import { checkSame } from './same-rules.mjs';
import { SCREENS } from './screens.mjs';

const WIDTHS = [360, 1280];
const env = await start(Number(process.env.ADMIN_SAME_PORT ?? 0));
const v = { pages: {} };
try {
  for (const width of WIDTHS) {
    for (const screen of SCREENS) {
      for (const role of screen.roles) {
        const { page, context, errors, ok } = await openScreen(env, screen, role, width);
        const got = await page.evaluate(adminInPage);
        // 오류 장면: 저장을 누른 직후 값(Tab 을 누르기 전 — 초점 · 굴림 그대로)
        const errs = screen.error ? await page.evaluate(errorsInPage) : null;
        await page.keyboard.press('Tab');
        const rings = await page.evaluate(focusRings);
        v.pages[`${screen.key}@${width}:${role ?? 'anon'}`] = { key: screen.key, role, width, ok, errors, ...got, rings, error: screen.error ?? null, gone: screen.gone ?? null, oneMessage: screen.oneMessage ?? false, expect: screen.expect ?? null, errs };
        await context.close();
      }
    }
  }
} finally {
  await env.stop();
}

const out = path.join(ROOT, 'reports', 'admin-same');
await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'values.json'), JSON.stringify(v, null, 1));
const pageErrors = Object.entries(v.pages).flatMap(([k, p]) => p.errors.filter((e) => !e.startsWith('준비 실패')).map((e) => `페이지 오류: ${k} ${e}`));
const { fails, checks } = checkSame(v);
const all = [...pageErrors, ...fails];
if (all.length) {
  console.error(`admin-same: 관리자 화면끼리 다른 곳 ${all.length}건 (단언 ${checks}개, 값 reports/admin-same/values.json)`);
  for (const f of all) console.error(`- ${f}`);
  process.exit(1);
}
console.log(`admin-same: ${checks}/${checks} 통과 (관리자 화면 ${Object.keys(v.pages).length}장 = 화면 ${SCREENS.length}개 × 역할 × 폭 ${WIDTHS.join('·')})`);
process.exit(0);
