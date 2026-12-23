/**
 * 답이 오기 전에 쪽을 떠난 예약의 "이 탭" 기록 열쇠(sessionStorage — 탭을 닫으면 지워짐). 값: [{ id, at, name, phone }] — 센터 이름 · 센터 전화 · 보낸 시각뿐,
 * 학생 · 보호자 정보는 적지 않는다. 떠날 때(pagehide)만 적고(booking-more startSend), 다음 쪽이 알리면서 지운다(booking-trip.ts → booking-lost.ts).
 */
export const TRIP_KEY = 'weiz.booking.trip';
