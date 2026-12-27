/**
 * 관리자 화면의 첫 스크립트(2026-12-27 — 느린 휴대폰에서 첫 글자가 3.6~4.9초에 뜨던 것). 이 파일이 처음에 받는 것의 전부다.
 *   1) 화면 틀과 "불러오는 중…"은 HTML 에 있다 — 아무것도 기다리지 않고 먼저 그린다.
 *   2) 이 브라우저에 로그인이 없으면 바로 "로그인이 필요합니다"를 보인다(시작 절차 · 화면 코드를 받지 않는다).
 *   3) 로그인이 있으면 첫 그리기 바로 뒤에 시작 절차(./boot.ts)와 이 화면의 코드를 나란히 받는다(하나를 다 받고 다음 것을 찾지 않게).
 * 로그인이 진짜인지 · 권한은 ./boot.ts 와 서버(RLS)가 본다. 여기서는 로그인 칸이 있는지만 본다.
 */
import { hasStoredLogin } from '../login-key';
import type { BootOptions, Mount } from './boot';
import { LOGIN_NEEDED, PART_FAILED, loginLink, reloadButton, showState } from './state-box';

/** 첫 그리기 한 번을 기다린다. 뒤에 가려진 탭은 그리지 않으므로 기다리지 않는다 */
function firstPaint(): Promise<void> {
  if (document.visibilityState === 'hidden') return Promise.resolve();
  return new Promise((resolve) => {
    // 그리기가 멈춘 브라우저에서도 이보다 늦어지지 않는다
    const cap = setTimeout(resolve, 300);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(cap);
        resolve();
      }),
    );
  });
}

export async function start(load: () => Promise<Mount>, options: BootOptions = {}): Promise<void> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL;
  if (url && import.meta.env.PUBLIC_SUPABASE_ANON_KEY && !hasStoredLogin(url)) {
    showState(...LOGIN_NEEDED, [loginLink()]);
    await firstPaint();
    // 기한이 지난 기기 보관본 지우기는 로그인과 상관없이 한다(공용 PC — ./boot.ts 와 같음). 못 받으면 로그인 화면이 지운다
    await import('./editor/draft-store').then((m) => m.notePurged(m.purgeExpired())).catch(() => {});
    return;
  }
  await firstPaint();
  const screen = load();
  // 받지 못한 것은 boot 가 화면을 그릴 때 알린다
  screen.catch(() => {});
  const main = await import('./boot').catch(() => null);
  if (!main) return showState(...PART_FAILED, [reloadButton()]);
  await main.boot(() => screen, options);
}
