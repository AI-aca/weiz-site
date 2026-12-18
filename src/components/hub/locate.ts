/**
 * 통합 메인 센터 선택(#centers)의 [내 위치에서 가까운 센터] 단추를 그릴지(방문자 점검 2026-12-19 가1, Item 131).
 * 좌표(centers.lat · lng)가 있는 센터가 하나도 없으면 단추는 늘 "위치 정보가 아직 등록되지 않아…"로 끝나므로 아예 그리지 않는다.
 * 관리자가 센터 좌표를 넣고 다시 빌드되면 단추가 지금 동작 그대로 돌아온다. 좌표 값을 지어내 넣지 않는다.
 */
export interface Coordish {
  lat?: number | null;
  lng?: number | null;
}

/** 위도 · 경도가 둘 다 숫자인 센터인지 */
export function hasCoord(c: Coordish): boolean {
  return typeof c.lat === 'number' && typeof c.lng === 'number' && Number.isFinite(c.lat) && Number.isFinite(c.lng);
}

/** 거리순 정렬을 할 수 있는지 = 좌표가 있는 센터가 하나라도 있는지 */
export function canLocate(centers: readonly Coordish[]): boolean {
  return centers.some(hasCoord);
}
