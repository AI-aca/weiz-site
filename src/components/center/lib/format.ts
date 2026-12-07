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
