/**
 * 센터 페이지 표시용 순수 함수(브라우저·빌드 공통, DOM 없음).
 * tests/format.test.ts 가 가짜 데이터로 시험한다. 글(공지사항·센터 이야기) 표시는 src/lib/posts.ts, 합격 실적은 lib/results-view.ts.
 */

export type Subject = 'math' | 'science';

export const SUBJECT_LABEL: Record<Subject, string> = { math: '수학', science: '과학' };

/** http(s) 주소만 통과시킨다(javascript: 등 차단). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * 오시는 길(#map) 지도 칸에 넣을 Google 지도 무료 임베드 주소(API 키 없음, 원장님 승인 2026-12-17 "지도는 안 1로").
 * 주소가 비었으면 null — 화면은 기존 [지도 열기] · [네이버 지도 · 카카오맵 연결] 폴백을 쓴다.
 * 검색어는 도로명 + 건물 번호까지만(roadAddress). 건물 이름 · 층까지 넣으면 Google 이 다른 건물(청라: 우성메디피아)로 찾거나
 * 핀 없이 엉뚱한 곳을 보여 준다(2026-12-17 4개 센터 캡처로 확인).
 */
export function mapEmbedUrl(address: string | null | undefined): string | null {
  const q = roadAddress(address);
  if (!q) return null;
  return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&hl=ko&z=16&output=embed`;
}

/** "인천 연수구 신송로 153 마란츠 7층" → "인천 연수구 신송로 153". 도로명(…로 · …길) + 번호 꼴이 없으면 다듬은 주소 그대로. */
export function roadAddress(address: string | null | undefined): string | null {
  const text = address?.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  return /^(.+?(?:로|길) ?\d+(?:-\d+)?)(?= |$)/.exec(text)?.[1] ?? text;
}
