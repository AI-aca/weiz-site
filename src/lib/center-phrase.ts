/**
 * 통합 검색 설명 글(meta description)의 센터 이름 묶음("송도 · 청라 · 시흥배곧 · 김포한강센터" 꼴) — 보이는 센터(getCenters 차례)로 만든다.
 * 감춘 센터는 들어가지 않고, 다시 보이게 켜면 그대로 들어간다(PR #264 채점 권고 1, 다듬기 8차). 통합 메인 첫 화면 지역 줄(hub Hero)과 같은 이름 줄이기.
 * 다른 모듈을 불러오지 않는다(단위 시험이 바로 읽음).
 */
export function hubCentersPhrase(names: readonly string[]): string {
  const short = names.map((n) => n.replace(/센터$/, ''));
  return short.length ? `${short.join(' · ')}센터` : '';
}
