/** 새 번호(UUID v4). crypto.randomUUID 는 iOS 15.4 앞 사파리에 없다. 예약 쪽(booking-more.ts newId)과 같은 식이지만 나눠 쓰지 않는다 — 함께 쓰면 방문자 쪽에 조각이 하나 더 생겨 두 번 받는다(perf-budget) */
export function newUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return [...b].map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0')).join('');
}
