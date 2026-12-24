/**
 * 센터별 교습비 등 안내(/{center}/tuition/, 원장님 결정 2026-12-17 · 12-24). 값은 src/data/tuition.json 한 곳에만 있다 — 바뀌면 그 파일만 고친다.
 * - rows: [교습과정, 교습비, 징수단위] — 원장님이 주신 자료의 차례 · 글자 그대로(이름이 같고 금액이 다른 줄도 그대로). 교습비는 "160,000" 또는 범위 "200,000~220,000".
 * - asOf: 자료에 적힌 기준일(YYYY-MM-DD). 자료에 없으면 null — 화면에 적지 않는다.
 * - count · sum · check: 줄 수 · 금액 합(원, 범위는 두 끝을 더함) · 기준일과 줄 전체의 확인값(시험이 새 값을 알려 준다). 줄이나 기준일을 고치면 같이 고친다 — 실수로 줄이 빠지거나 금액이 바뀌면 시험(scripts/check/tuition.test.mjs)이 떨어진다.
 * 자료가 없는 센터는 null — 화면도 바닥글 링크도 만들지 않는다.
 */
import data from '../data/tuition.json' with { type: 'json' };

export interface Tuition {
  asOf: string | null;
  count: number;
  sum: number;
  check: string;
  rows: string[][];
}

export function centerTuition(centerId: string): Tuition | null {
  const all: Readonly<Record<string, Tuition>> = data;
  const t = Object.hasOwn(all, centerId) ? all[centerId] : null;
  return t && t.rows.length > 0 ? t : null;
}

export const tuitionPath = (centerId: string): string => `/${centerId}/tuition/`;

/** '2024-07-01' → "2024년 7월 1일 기준" */
export function asOfText(asOf: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOf ?? '');
  return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일 기준` : null;
}
