/**
 * 센터 정보 위도 · 경도 범위 검사(최종 점검 2부 C 감점 1 — 위도 999 가 그대로 저장됨). 화면(screens/center.ts)이 저장 전에 부른다. 가져오는 것이 없는 순수 모듈.
 *   막음: 위도 -90~90 · 경도 -180~180 밖(지구 위 좌표가 아님) — 칸 아래 안내, 저장하지 않음.
 *   경고: 우리나라 범위(위도 33~39 · 경도 124~132) 밖 — 칸 아래 한 줄, 저장은 한다(위도 · 경도를 바꿔 넣은 경우가 흔함).
 * DB 에는 범위 제약이 없다(운영 DB 변경은 원장님 승인 사항이라 이 고침은 화면만).
 */
export type CoordName = 'lat' | 'lng';

export const COORD_LIMIT: Readonly<Record<CoordName, readonly [number, number]>> = { lat: [-90, 90], lng: [-180, 180] };
export const KOREA_RANGE: Readonly<Record<CoordName, readonly [number, number]>> = { lat: [33, 39], lng: [124, 132] };

export const COORD_TEXT = {
  lat: '위도는 -90에서 90 사이의 숫자입니다. 예: 37.3xxxxx',
  lng: '경도는 -180에서 180 사이의 숫자입니다. 예: 126.6xxxxx',
  korea: '우리나라 밖의 위치입니다(위도 33~39 · 경도 124~132). 위도와 경도를 바꿔 넣지 않았는지 확인해 주세요. 저장은 했습니다.',
} as const;

/** 숫자 하나 → 막음(error) · 경고(warn) · 통과(null) */
export function coordCheck(name: CoordName, n: number): { kind: 'error' | 'warn'; text: string } | null {
  const [min, max] = COORD_LIMIT[name];
  if (!Number.isFinite(n) || n < min || n > max) return { kind: 'error', text: COORD_TEXT[name] };
  const [kmin, kmax] = KOREA_RANGE[name];
  if (n < kmin || n > kmax) return { kind: 'warn', text: COORD_TEXT.korea };
  return null;
}
