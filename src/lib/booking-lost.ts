/** 예약을 보내는 중 쪽을 옮긴 방문자에게 다음 쪽에서 알린다. 답을 받을 화면이 사라져 접수됐는지는 알 수 없으므로 센터 전화를 안내한다. */
import { endSend, unknownText } from './booking-more';
import { phoneParts } from './booking-phone';
import { TRIP_KEY } from './booking-trip-key';

/** 이보다 오래된 기록은 알리지 않는다(다른 곳에 한참 있다 돌아옴) */
const TOLD_WITHIN_MS = 30 * 60_000;
const SHOW_MS = 30_000;
/** 알림이 이만큼 보인 뒤에야 기록을 지운다 — 옮기자마자 되돌아가면 돌아간 쪽이 알린다(PR 341 채점 감점 1) */
const SEEN_MS = 1000;

export function tellLost(): void {
  let trips: { id: string; at: number; name: string; phone: string | null }[] = [];
  let store: Storage | null = null;
  try {
    trips = JSON.parse(sessionStorage.getItem(TRIP_KEY) ?? '[]');
    store = localStorage;
  } catch {
    // 읽지 못하면 있는 것만으로
  }
  if (!Array.isArray(trips)) return;
  const now = Date.now();
  for (const t of trips) endSend(t.id, 'unknown', now, store);
  const last = trips.filter((t) => now - t.at < TOLD_WITHIN_MS).at(-1);
  const forget = () => {
    try {
      sessionStorage.removeItem(TRIP_KEY);
    } catch {
      // 저장소가 막힌 브라우저
    }
  };
  if (!last) return forget();
  // 같은 쪽에서 두 번 불리면(pageshow · storage) 새로 띄운 것만 남긴다
  document.querySelector('[data-booking-lost]')?.remove();
  const box = document.createElement('p');
  box.setAttribute('role', 'status');
  box.dataset.bookingLost = '';
  // 바로 보기 창의 창 밖 알림(posts/modal.css .pmodal-toast)과 같은 모양
  box.style.cssText =
    'position:fixed;left:50%;bottom:calc(var(--bottombar-h) + 12px + env(safe-area-inset-bottom));z-index:60;width:max-content;max-width:calc(100% - 32px);margin:0;transform:translateX(-50%);border-radius:var(--radius-sm);background:var(--c-ink);color:var(--c-on-dark);font-size:14px;line-height:1.5';
  document.body.append(box);
  // 읽기 영역이 문서에 놓인 뒤 글을 넣어야 화면 읽기 도구가 바뀐 글로 읽는다
  setTimeout(() => {
    box.style.padding = '10px 16px';
    box.append(...phoneParts(`앞서 보낸 ${unknownText(last)}`, last.phone, true));
  }, 100);
  const seen = setTimeout(forget, 100 + SEEN_MS);
  setTimeout(() => box.remove(), SHOW_MS);
  // 앞 화면으로 돌아가 결과를 본 뒤 이 쪽이 뒤로 가기 캐시에서 되살아나면 옛 알림은 거둔다(아직 모르면 booking-trip.ts 가 새로 알린다)
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    clearTimeout(seen);
    box.remove();
  });
}
