/**
 * 글 속 예약 창(posts/reserve.ts)에서 적다가 화면을 떠남(전화를 받으러 앱을 나감 → 탭이 다시 불림): 고른 값만 이 탭에 적는다.
 * 화면에 있는 예약 양식은 BookingForm.astro 의 앞 스크립트가 같은 일을 한다 — 예약 화면이 처음 받는 양(41KB, scripts/ui-audit/speed.e2e.mjs)에
 * 같은 코드가 두 번 들지 않게 창만 쓰는 이 파일로 나눴다. 되살리기는 둘 다 booking-more.ts restorePicks.
 */
import { here, type Picks } from './booking-more.ts';
import { PICKS, PICKS_KEY } from './booking-trip-key.ts';

let keeping = false;
let touched = false;

/** 화면이 가려질 때만 고른 값을 적고, 돌아오면(다시 불리지 않음) 지운다. 쪽마다 한 번만 건다 */
export function keepPicks(): void {
  if (keeping || !globalThis.document?.addEventListener) return;
  keeping = true;
  document.addEventListener('change', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-booking-form]')) touched = true;
  });
  const save = () => {
    // 열린 창의 양식만. 창이 닫혀 있으면 화면의 양식을 앞 스크립트가 적는다
    const form = document.querySelector<HTMLFormElement>('dialog[open] [data-booking-form]');
    if (!form || form.hidden || !(touched || document.querySelector('[data-booking-form][data-touched]'))) return;
    const v: Picks['v'] = {};
    for (const name of PICKS) {
      const c = form.querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (c?.value) v[name] = c.value;
    }
    const interests = [...form.querySelectorAll<HTMLInputElement>('[name="interest"]:checked')].map((c) => c.value);
    try {
      sessionStorage.setItem(PICKS_KEY, JSON.stringify({ path: here(), v, interests } satisfies Picks));
    } catch {
      // 저장소가 막힌 브라우저: 되살리지 못한다
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return save();
    try {
      sessionStorage.removeItem(PICKS_KEY);
    } catch {
      // 저장소가 막힌 브라우저
    }
  });
  addEventListener('pagehide', save);
}
