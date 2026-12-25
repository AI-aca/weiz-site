/**
 * 관리자 화면 점검의 브라우저 준비: dist 를 미리보기로 띄우고(빈 포트), 관리자 흉내(mock.mjs)로 화면을 연다.
 * 실제 DB · AI · 관리자 계정에 닿지 않는다(Supabase 주소로 가는 요청은 모두 가로채 [가짜] 자료로 답함).
 */
import { chromium } from 'playwright';
import { mock, startPreview, supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';
import { ACCOUNTS, ROLES, tables } from './screens.mjs';

export async function start(port = 0) {
  const ref = await supabaseRef();
  const server = await startPreview(port);
  // 직원 PC 꼴(한국어 날짜 · 시간 칸)
  const browser = await chromium.launch({ args: ['--lang=ko-KR'] });
  return { ref, base: server.base, browser, stop: async () => { await browser.close(); server.kill(); } };
}

/** 화면 하나를 연다: 역할(role 없으면 로그인 전) · 폭. 다 그려질 때까지 기다리고 open() 을 부른다. */
export async function openScreen({ browser, ref, base }, screen, role, width) {
  // 오류 장면(screen.error)은 휴대폰 폭에서 360×640(verify heightsByWidth 의 가장 낮은 휴대폰) — 첫 오류 칸 · 오류 글이 고정 줄에 가리지 않고 보이는지 본다
  const height = screen.error && width < 1024 ? 640 : 800;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.dismiss());
  const t = tables();
  if (screen.centers) t.centers = structuredClone(screen.centers); // 저장하는 장면이 고친 값이 다음 장면 · 폭에 남지 않게
  // 상태 화면(빈 목록 등): 표를 바꾼다. functions: 함수 답 바꾸기(관리자 계정 빈 목록). before: 가로채기를 더한다(불러오기 실패 — 뒤에 건 것이 먼저)
  if (screen.tables) screen.tables(t);
  await mock(page, ref, { admin: role ? ROLES[role] : undefined, tables: t, functions: screen.functions ?? ACCOUNTS });
  // 총괄이 머리글에서 센터를 골라 둔 화면(교습비처럼 센터 하나를 보는 화면)
  if (screen.scope) await page.addInitScript((c) => localStorage.setItem('weiz.admin.scope', c), screen.scope);
  if (screen.before) await screen.before(page);
  let ok = true;
  try {
    // 'load' 를 기다리지 않는다(관리자 화면은 스크립트가 그린 요소 ready 로 본다 — PC 부하에서 load 30초 넘김이 있었다)
    await page.goto(base + screen.path, { waitUntil: 'domcontentloaded' });
    if (screen.path.includes('#')) await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator(screen.ready).first().waitFor({ timeout: 15_000 });
    if (screen.open) await screen.open(page);
    // 누른 단추 위에 남은 포인터(hover 바탕)를 치운다
    await page.mouse.move(0, 0);
  } catch (e) {
    ok = false;
    errors.push(`준비 실패: ${e.message.split('\n')[0]}`);
  }
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(300);
  return { page, context, errors, ok };
}
