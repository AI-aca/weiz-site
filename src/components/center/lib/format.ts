/**
 * 센터 페이지 표시용 순수 함수(브라우저·빌드 공통, DOM 없음).
 * tests/format.test.ts 가 가짜 데이터로 시험한다. 글(공지사항·센터 이야기) 표시는 src/lib/posts.ts.
 */

export type Subject = 'math' | 'science';

export const SUBJECT_LABEL: Record<Subject, string> = { math: '수학', science: '과학' };

/** 실적 카테고리(임시, docs/14 A-4). DB 에 다른 카테고리가 있으면 뒤에 붙인다. */
export const RESULT_CATEGORIES: readonly string[] = ['영재학교', '과학고', '영재교육원', '올림피아드'];

export interface ResultRow {
  year: number;
  category: string;
  count: number;
}

export interface ResultSummary {
  /** 가장 최근 연도. 실적이 없으면 null */
  year: number | null;
  /** total 이 null 이면 화면에 '—' (0 은 오해 방지를 위해 숫자로 쓰지 않는다, docs/11 4절) */
  items: { category: string; total: number | null }[];
}

export function summarizeResults(rows: readonly ResultRow[]): ResultSummary {
  const valid = rows.filter((r) => Number.isInteger(r.year) && typeof r.category === 'string');
  const year = valid.length ? Math.max(...valid.map((r) => r.year)) : null;
  const totals = new Map<string, number>();
  for (const r of valid) {
    if (r.year !== year) continue;
    const n = Number.isFinite(r.count) ? r.count : 0;
    totals.set(r.category, (totals.get(r.category) ?? 0) + n);
  }
  const extras = [...totals.keys()].filter((c) => !RESULT_CATEGORIES.includes(c)).sort();
  const items = [...RESULT_CATEGORIES, ...extras].map((category) => {
    const total = totals.get(category) ?? 0;
    return { category, total: total > 0 ? total : null };
  });
  return { year, items };
}

export function displayCount(total: number | null): string {
  return total === null ? '—' : String(total);
}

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
