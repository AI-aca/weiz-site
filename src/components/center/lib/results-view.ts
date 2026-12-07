/**
 * 센터 페이지 합격 실적 칸(#results)의 화면 값 — 빌드(CenterResults.astro)와 브라우저 다시 그리기가 같은 값을 쓰도록 한 곳에 둔다.
 * DOM 이 없는 순수 함수(tests/results-view.test.ts 가 시험). 구분 이름 · 묶기 · 세기는 모두 공용 src/lib/results.ts 것만 쓴다.
 *
 * - 숫자판: 역대 누적은 합계 보기(centerBoardCells — 그 센터가 center_ids 에 든 공개 줄), 다른 기간은 줄에서 센다(countEntries,
 *   두 길이 같은 값을 낸다는 것은 공용 시험이 확인). 0 인 구분은 칸을 그리지 않는다.
 * - 표가 없거나(운영 DB 적용 전) 읽지 못했거나 공개 줄이 0이면 '준비 중입니다'(RESULTS_PREPARING).
 * - 기간 버튼은 그 센터 설정이 켜졌을 때만(periodOptions 가 둘 이상일 때).
 */
import {
  CATEGORY_INFO,
  RESULT_CATEGORIES,
  centerBoardCells,
  countEntries,
  defaultSettings,
  groupEntries,
  originLabel,
  periodOptions,
  type BoardCell,
  type CategoryGroup,
  type PeriodOption,
  type ResultEntry,
  type ResultPeriod,
  type ResultSettings,
  type ResultTotal,
  type ResultsLoad,
} from '../../../lib/results.ts';

export interface CenterResultsData {
  totals: ResultTotal[];
  entries: ResultEntry[];
  settings: ResultSettings;
}

/** 세 읽기 결과를 하나로. 합계 · 줄 중 하나라도 실패면 그 실패 이유, 설정만 실패면 기본값(끔 = 역대 누적만) */
export function combineLoads(
  centerId: string,
  totals: ResultsLoad<ResultTotal[]>,
  entries: ResultsLoad<ResultEntry[]>,
  settings: ResultsLoad<ResultSettings>,
): ResultsLoad<CenterResultsData> {
  if (!totals.ok) return totals;
  if (!entries.ok) return entries;
  return { ok: true, data: { totals: totals.data, entries: entries.data, settings: settings.ok ? settings.data : defaultSettings(centerId) } };
}

export interface CenterResultsView {
  /** true = '준비 중입니다'만 보인다 */
  preparing: boolean;
  period: ResultPeriod;
  /** 기간 버튼(둘 이상일 때만 그린다) */
  periods: PeriodOption[];
  /** 지금 기간 글자(버튼이 없을 때 숫자판 위에 보인다) */
  periodLabel: string;
  /** 0 이 아닌 구분만 */
  cells: BoardCell[];
  groups: CategoryGroup[];
  /** 우선선발 · 조기합격 표시가 있는 줄이 있으면 표시 설명을 보인다 */
  hasMarks: boolean;
}

const PREPARING_VIEW: CenterResultsView = { preparing: true, period: 'all', periods: [], periodLabel: '', cells: [], groups: [], hasMarks: false };

/** 한 기간의 화면 값. load 가 실패(표 없음 · 설정 없음 · 오류)거나 그 센터 공개 줄이 없으면 준비 중 */
export function centerResultsView(load: ResultsLoad<CenterResultsData>, centerId: string, period: ResultPeriod = 'all'): CenterResultsView {
  if (!load.ok) return PREPARING_VIEW;
  const { totals, entries, settings } = load.data;
  const options = periodOptions(settings);
  const chosen = options.some((o) => o.key === period) ? period : 'all';
  const allCells = centerBoardCells(totals, centerId);
  // 역대 누적 줄이 하나도 없으면(표는 있고 0줄) 준비 중
  if (allCells.every((c) => c.n === 0)) return PREPARING_VIEW;
  const counts = chosen === 'all' ? null : countEntries(entries, centerId, chosen, settings);
  const cells =
    counts === null
      ? allCells
      : RESULT_CATEGORIES.map((c) => ({ category: c, label: CATEGORY_INFO[c].label, short: CATEGORY_INFO[c].short, unit: CATEGORY_INFO[c].unit, n: counts[c] }));
  const groups = groupEntries(entries, { scope: centerId, period: chosen, settings });
  return {
    preparing: false,
    period: chosen,
    periods: options.length > 1 ? options : [],
    periodLabel: options.find((o) => o.key === chosen)?.long ?? '',
    cells: cells.filter((c) => c.n > 0),
    groups,
    hasMarks: groups.some((g) => g.schools.some((s) => s.years.some((y) => y.entries.some((e) => e.is_priority || e.is_early)))),
  };
}

/** 줄 옆 작은 글자: 세부(과정 · 상) · 출신 학교와 학년. 없으면 null */
export function rowNote(e: Pick<ResultEntry, 'detail' | 'origin_school' | 'origin_grade'>): string | null {
  const parts = [e.detail, originLabel(e)].filter((v): v is string => !!v);
  return parts.length ? parts.join(' · ') : null;
}

/** 버튼 data-period 글자 → 기간(모르는 값은 역대 누적) */
export function toPeriod(v: string | undefined): ResultPeriod {
  return v === 'this_year' || v === 'last_year' || v === 'range' ? v : 'all';
}
