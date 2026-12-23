/**
 * 방문자 쪽마다 한 번: 앞 쪽에서 예약을 보내는 중에 쪽을 옮겼으면(답을 받을 화면이 사라짐) 알림 조각을 받는다(PR 336 재채점 E3).
 * 기록이 없으면 아무것도 받지 않는다(첫 화면 JS 예산). 뒤로 가기 캐시(bfcache)에서 되살아난 쪽은 스크립트가 다시 돌지 않으므로 pageshow 에서 한 번 더 본다.
 * 크롬은 이때 떠난 쪽의 pagehide(기록 적기)가 되살아난 쪽의 pageshow 보다 몇 ms 늦다(잰 값 약 8ms) — 같은 탭의 storage 이벤트로 그 기록을 받는다.
 */
import { TRIP_KEY } from './booking-trip-key';

const look = () => {
  try {
    if (sessionStorage.getItem(TRIP_KEY)) void import('./booking-lost').then((m) => m.tellLost());
  } catch {
    // 저장소가 막힌 브라우저: 알리지 못한다
  }
};
look();
addEventListener('pageshow', (e) => e.persisted && look());
addEventListener('storage', (e) => e.key === TRIP_KEY && look());
