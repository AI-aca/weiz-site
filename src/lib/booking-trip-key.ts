/**
 * 답이 오기 전에 쪽을 떠난 예약의 "이 탭" 기록 열쇠(sessionStorage — 탭을 닫으면 지워짐). 값: [{ id, at, name, phone }] — 센터 이름 · 센터 전화 · 보낸 시각뿐,
 * 학생 · 보호자 정보는 적지 않는다. 떠날 때(pagehide)만 적고(booking-more startSend), 다음 쪽이 알린 뒤 지운다(booking-trip.ts → booking-lost.ts).
 */
export const TRIP_KEY = 'weiz.booking.trip';
/** 예약을 보낸 기록(localStorage, lib/booking-more) */
export const RECENT_SUBMIT_KEY = 'weiz.booking.recent';
/** 적다가 화면을 떠난 양식의 고른 값(BookingForm.astro 의 앞 스크립트 · 창은 booking-keep.ts) — 이름 · 학교 · 연락처 · 직접 적은 글은 넣지 않는다(개인정보처리방침 8절) */
export const PICKS_KEY = 'weiz.booking.picks';
/** 되살리는 칸: 고른 값만. 학생 이름 · 학교 · 연락처 · 기타에 적은 글은 저장소에 두지 않는다(개인정보처리방침 8절) */
export const PICKS = ['kind', 'center_id', 'event_id', 'subject', 'method', 'preferred_date', 'preferred_time', 'grade'] as const;
