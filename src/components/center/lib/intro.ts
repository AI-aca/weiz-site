/**
 * 센터 첫 화면 소개 한두 줄과 센터 메인 검색 설명 글(meta description).
 * DB centers 에 소개 · 설명 칸이 없어(supabase/schema.sql) 센터 id 로 코드에서 고른다.
 * 문구는 총괄 확정본(원장님 위임 2026-12-17). 목록에 없는 센터(예: 감춘 산본)는 null → 화면은 [자리표시].
 * 문구를 바꾸면 시험 src/components/center/tests/intro.test.ts 와 scripts/check/page-copy.test.mjs 도 같이 고친다.
 */

const INTRO: Record<string, string> = {
  songdo: '인천 연수구 송도 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 송도센터입니다.',
  cheongna: '인천 서구 청라 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 청라센터입니다.',
  baegot: '경기 시흥 배곧 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 시흥배곧센터입니다.',
  gimpo: '경기 김포 한강신도시 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 김포한강센터입니다.',
};

const TAIL = '초등 · 중등 수학 · 과학 과정과 센터 소식, 합격 실적을 안내하고 진단 테스트를 예약할 수 있습니다.';

const DESCRIPTION: Record<string, string> = {
  songdo: `와이즈만 송도센터(인천 연수구 신송로)입니다. ${TAIL}`,
  cheongna: `와이즈만 청라센터(인천 서구 청라루비로)입니다. ${TAIL}`,
  baegot: `와이즈만 시흥배곧센터(경기 시흥시 배곧4로)입니다. ${TAIL}`,
  gimpo: `와이즈만 김포한강센터(경기 김포시 김포한강11로)입니다. ${TAIL}`,
};

/** 센터 첫 화면 소개 한두 줄. 확정 문구가 없는 센터는 null. */
export function centerIntro(id: string): string | null {
  return INTRO[id] ?? null;
}

/** 센터 메인 검색 설명 글. 확정 문구가 없는 센터는 null. */
export function centerDescription(id: string): string | null {
  return DESCRIPTION[id] ?? null;
}
