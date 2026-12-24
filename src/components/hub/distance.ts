/** 센터까지의 거리 계산 · 표시(CenterPicker [가까운 센터 찾기]). 조회 코드(hub-data.ts)와 떼어 첫 화면 JS 에 이것만 든다(docs/09). */

/** 두 좌표 사이 거리(km), 하버사인 공식. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** 예: "약 2.3km", 1km 미만은 "약 800m". */
export function distanceText(km: number): string {
  if (km < 1) return `약 ${Math.max(100, Math.round((km * 1000) / 100) * 100)}m`;
  return `약 ${km < 10 ? km.toFixed(1) : Math.round(km)}km`;
}
