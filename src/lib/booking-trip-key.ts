/**
 * 보내는 중인 예약의 "이 탭" 기록 열쇠(sessionStorage — 탭을 닫으면 지워짐). 값: [{ id, at, name, phone }] — 센터 이름 · 센터 전화 · 보낸 시각뿐,
 * 학생 · 보호자 정보는 적지 않는다. 답이 오면 지운다. 남은 채 쪽이 바뀌면 다음 쪽이 알린다(booking-trip.ts → booking-lost.ts).
 */
export const TRIP_KEY = 'weiz.booking.trip';
