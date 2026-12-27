/**
 * /results/ 합격 실적 목록 그리기(res-r1 인쇄물형 — 시안 PR #30 design/proposals/post-tools/pages-results.mjs, 9단계 ②).
 * 큰 합계 → 표시 설명 → 구분 바로가기 → 구분 띠(○명/건) → 학교 띠(○명/건) → 학년도 칸 → 굵은 가린 이름 · 표시 · 작은 출신 학교.
 * 모두 펼친다. 빌드(ResultsPage.astro, set:html)와 브라우저(센터 범위 · 기간 바꾸기 · 새 자료)가 이 함수 하나로 같은 HTML 을 만든다.
 *
 * 가린 이름만 쓴다(src/lib/results.ts 공개 14칸). 글자는 모두 esc 를 거친다(DB 값이 HTML 로 해석되지 않게).
 * 숫자 아래 각주는 넣지 않는다(소유자 결정 2026-12-08, docs/11 4절). "역대 누적" 표시는 그대로.
 */
import {
  CATEGORY_INFO,
  boardFitStyle,
  RESULTS_PREPARING,
  entryMarks,
  groupEntries,
  groupsHaveMarks,
  originLabel,
  periodOptions,
  SCOPE_ALL,
  withVisibleCenters,
  type CategoryGroup,
  type ResultEntry,
  type SchoolGroup,
  type YearGroup,
  type ResultPeriod,
  type ResultSettings,
} from '../../lib/results.ts';
import { boardHtml } from '../common/results-board.ts';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);

export interface ResultsView {
  /** null = 표가 없거나 읽지 못함(준비 중) */
  entries: readonly ResultEntry[] | null;
  /** 'all' 또는 센터 id */
  scope: string;
  /** 화면 머리 범위 이름: '5개 센터' · '송도센터' */
  scopeName: string;
  settings: ResultSettings;
  period: ResultPeriod;
}

/** 지금 설정에서 고를 수 있는 기간인지(아니면 역대 누적) */
export function validPeriod(period: ResultPeriod, settings: ResultSettings): ResultPeriod {
  return periodOptions(settings).some((o) => o.key === period) ? period : 'all';
}

const preparing = `<p class="res-empty" data-res-empty>${esc(RESULTS_PREPARING)}</p>`;

function marks(e: ResultEntry): string {
  return entryMarks(e)
    .map((m) => `<span class="res-mark res-mark--${m.key}" aria-hidden="true">${m.short}</span><span class="sr-only">${esc(m.long)}</span>`)
    .join('');
}

/** 표시 두 개(우 · 조)가 붙은 줄: 휴대폰 두 단에서 긴 출신 학교는 말줄임하지 않고 다음 줄로 내린다(들어가면 한 줄, ResultsPage.astro .res-row--wrap) */
const twoMarks = (e: ResultEntry): boolean => e.is_priority && e.is_early;

function row(e: ResultEntry): string {
  const origin = originLabel(e);
  return `<li class="res-row${twoMarks(e) && origin ? ' res-row--wrap' : ''}"><span class="res-row__n">${esc(e.masked_name)}</span>${marks(e)}${origin ? `<span class="res-row__f">${esc(origin)}</span>` : ''}</li>`;
}

/**
 * 한 학년도 칸의 줄을 세부(영재교육원 과정 · 대회 상 이름)로 나눈다. 세부 없는 줄이 먼저, 그다음 처음 나온 순서.
 * 세부를 줄마다 적으면 휴대폰에서 이름 칸이 한 단이 되어 페이지가 두 배로 길어지므로 작은 머리로 한 번만 적는다.
 */
export function byDetail(entries: readonly ResultEntry[]): { detail: string | null; entries: ResultEntry[] }[] {
  const out = new Map<string | null, ResultEntry[]>();
  if (entries.some((e) => !e.detail)) out.set(null, []);
  for (const e of entries) out.set(e.detail, [...(out.get(e.detail) ?? []), e]);
  return [...out].filter(([, list]) => list.length > 0).map(([detail, list]) => ({ detail, entries: list }));
}

/**
 * 구분 칸을 그리기 전 자리 높이(content-visibility 의 contain-intrinsic-size, 360px 기준 대강).
 * 줄이 수백 개라 고정값이면 스크롤 막대가 크게 튄다. 한 번 그린 뒤에는 브라우저가 실제 높이를 기억한다(auto).
 */
export function categoryHeight(c: CategoryGroup): number {
  let h = 80;
  for (const s of c.schools) {
    h += 56;
    for (const y of s.years) {
      h += 34;
      for (const d of byDetail(y.entries)) h += (d.detail ? 22 : 0) + 29 * Math.ceil(d.entries.length / 2) + 9 * d.entries.filter(twoMarks).length;
    }
  }
  return h;
}

/**
 * 긴 구분 접기(Item 131 — 360 에서 영재교육원 목록만 약 13,000px). 줄이 FOLD_MIN 개보다 많은 구분은 앞 FOLD_PEEK 줄만 보이고
 * 나머지는 [○명 모두 보기]로 편다. 나머지 줄도 HTML 에 모두 있다(스크립트 꺼짐 · 검색 로봇 · 인쇄는 모두 펼친 꼴).
 * 접는 것은 페이지 스크립트가 켜질 때만(ResultsPage.astro 의 html[data-res-fold] · results-fold.ts).
 * 나머지 칸(.res-more)은 자른 자리에 따라 네 겹 — 자른 목록의 뒷줄(ul) · 그 학년도의 다른 세부 · 그 학교의 다른 학년도 · 다른 학교.
 */
export const FOLD_MIN = 30;
export const FOLD_PEEK = 10;

const rowCount = (c: CategoryGroup): number => c.schools.reduce((n, s) => n + s.years.reduce((m, y) => m + y.entries.length, 0), 0);

/** 이 구분을 접는가(줄 수가 FOLD_MIN 보다 많을 때) */
export const folds = (c: CategoryGroup): boolean => rowCount(c) > FOLD_MIN;

/** 접었을 때 그리기 전 자리 높이(categoryHeight 와 같은 셈, 보이는 FOLD_PEEK 줄 + 펴기 단추 60px) */
export function foldedHeight(c: CategoryGroup): number {
  let h = 80 + 60;
  let left = FOLD_PEEK;
  for (const s of c.schools) {
    if (left <= 0) break;
    h += 56;
    for (const y of s.years) {
      if (left <= 0) break;
      h += 34;
      for (const d of byDetail(y.entries)) {
        if (left <= 0) break;
        const shown = d.entries.slice(0, left);
        left -= shown.length;
        h += (d.detail ? 22 : 0) + 29 * Math.ceil(shown.length / 2) + 9 * shown.filter(twoMarks).length;
      }
    }
  }
  return h;
}

function category(c: CategoryGroup): string {
  const fold = folds(c);
  // 남은 보일 줄 수(접지 않으면 끝없음). 0 이 되면 그 뒤는 모두 나머지 칸으로.
  // 나머지 칸은 자르는 자리를 품은 칸(들어올 때 left > 0)에만 만든다 — 이미 나머지 칸 안이면 그대로 그린다(겹겹이 싸지 않게).
  let left = fold ? FOLD_PEEK : Infinity;
  const moreIds: string[] = [];
  const more = (tag: 'div' | 'ul', inner: string, attrs = ''): string => {
    const id = `res-more-${c.code}-${moreIds.length + 1}`;
    moreIds.push(id);
    return tag === 'ul' ? `<ul class="res-list res-more" id="${id}"${attrs}>${inner}</ul>` : `<div class="res-more" id="${id}">${inner}</div>`;
  };
  const list = (label: string, entries: readonly ResultEntry[]): string => {
    const aria = ` aria-label="${esc(label)}"`;
    if (left <= 0 || entries.length <= left) {
      left = Math.max(0, left - entries.length);
      return `<ul class="res-list"${aria}>${entries.map(row).join('')}</ul>`;
    }
    // 휴대폰 두 단이 비지 않게 보일 줄은 짝수로
    const take = Math.min(entries.length, left + (left % 2));
    left = 0;
    const head = `<ul class="res-list"${aria}>${entries.slice(0, take).map(row).join('')}</ul>`;
    // 펼치면 두 목록이 한 표처럼 이어지게 묶는다(ResultsPage.astro .res-split) — 앞 목록의 마지막 한 명만 줄에 따로 남았다
    return take < entries.length ? `<div class="res-split">${head}${more('ul', entries.slice(take).map(row).join(''), aria)}</div>` : head;
  };
  const year = (s: SchoolGroup, y: YearGroup): string => {
    const cutting = left > 0;
    let lists = '';
    let rest = '';
    for (const d of byDetail(y.entries)) {
      const html = () => `${d.detail ? `<p class="res-yr__d">${esc(d.detail)}</p>` : ''}${list([s.institution, y.label, d.detail].filter(Boolean).join(' '), d.entries)}`;
      if (cutting && left <= 0) rest += html();
      else lists += html();
    }
    return `<div class="res-yr"><p class="res-yr__t">${esc(y.short)}</p><div class="res-yr__rows">${lists}${rest ? more('div', rest) : ''}</div></div>`;
  };
  const school = (s: SchoolGroup): string => {
    const cutting = left > 0;
    let years = '';
    let rest = '';
    for (const y of s.years) {
      if (cutting && left <= 0) rest += year(s, y);
      else years += year(s, y);
    }
    return `<div class="res-sch"><h3 class="res-sch__t"><span class="res-sch__name">${esc(s.institution)}</span><span class="res-sch__n"><b>${s.count}</b>${c.unit}</span></h3>${years}${rest ? more('div', rest) : ''}</div>`;
  };
  let schools = '';
  let rest = '';
  for (const s of c.schools) {
    if (left <= 0) rest += school(s);
    else schools += school(s);
  }
  const body = `<div class="res-cat__body">${schools}${rest ? more('div', rest) : ''}</div>`;
  // 펴기 단추: 스크립트가 켜졌을 때만 보인다(ResultsPage.astro). 글자는 results-fold.ts 가 펼침 · 접힘에 맞게 바꾼다.
  const button = moreIds.length
    ? `<div class="res-fold"><span class="res-fold__cut" role="img" aria-label="이름이 더 있음"></span><button type="button" class="res-fold__btn" aria-expanded="false" aria-controls="${moreIds.join(' ')}" data-res-fold data-label="${esc(c.label)}" data-total="${c.count}${c.unit}">${esc(foldLabel(c.label, `${c.count}${c.unit}`, false))}</button></div>`
    : '';
  // 그리기 전 자리 높이: 펼친 꼴(스크립트 꺼짐 · 펼침)과 접힌 꼴을 둘 다 적고 CSS 가 고른다(ResultsPage.astro .res-cat — 채점 #270 권고 2)
  const sizes = moreIds.length ? `--res-h: ${categoryHeight(c)}px; --res-h-fold: ${foldedHeight(c)}px` : `--res-h: ${categoryHeight(c)}px`;
  return `<section class="res-cat" id="res-${c.code}" style="${sizes}" aria-labelledby="res-h-${c.code}"${moreIds.length ? ' data-res-folds' : ''}><h2 class="res-band" id="res-h-${c.code}"><span>${esc(c.label)}</span><span class="res-band__n"><b>${c.count}</b>${c.unit}</span></h2>${body}${button}</section>`;
}

/** 펴기 단추 글자: 접힘 "영재교육원 610명 모두 보기" · 펼침 "영재교육원 접기" */
export const foldLabel = (label: string, total: string, open: boolean): string => (open ? `${label} 접기` : `${label} ${total} 모두 보기`);

/** 목록 칸 전체 HTML. 자료가 없거나(표 없음 · 0줄) 그 기간에 줄이 없으면 "준비 중입니다". */
export function renderResults(v: ResultsView): string {
  if (!v.entries) return preparing;
  const options = periodOptions(v.settings);
  const period = validPeriod(v.period, v.settings);
  const groups = groupEntries(v.entries, { scope: v.scope, period, settings: v.settings });
  // 기간 버튼은 설정이 켜졌을 때만(역대 누적 하나뿐이면 그리지 않는다)
  const current = options.find((o) => o.key === period) ?? options[0];
  // 기간 버튼이 없으면 범위 줄을 따로 두지 않는다 — 쪽 머리 작은 윗글("다섯 개 센터 · 역대 누적")과 같은 글자가 두 번 나왔다(총괄 12)
  const bar =
    options.length > 1
      ? `<div class="res-top__bar"><p class="res-top__k">${esc(v.scopeName)}</p><div class="res-seg" role="group" aria-label="기간">${options
          .map((o) => `<button type="button" aria-pressed="${o.key === period}" data-period="${o.key}">${esc(o.label)}</button>`)
          .join('')}</div></div>`
      : '';
  if (!groups.length) return `<div class="res-top">${bar}</div>${preparing}`;

  // 큰 합계는 통합 메인 · 센터 숫자판과 같은 부품(common/results-board: 숫자 위 · 이름 아래, 같은 글자 크기 · 칸 수 규칙 — 채점 #138 남은 것 3)
  const totals = boardHtml(groups.map((c) => ({ category: c.code, label: c.label, short: c.short, unit: c.unit, n: c.count })));
  const legend = groupsHaveMarks(groups)
    ? `<ul class="res-legend" aria-label="표시 설명"><li><span class="res-mark res-mark--priority" aria-hidden="true">우</span>우선선발 합격</li><li><span class="res-mark res-mark--early" aria-hidden="true">조</span>중1~2학년 조기합격</li></ul>`
    : '';
  const jump =
    groups.length > 1
      ? `<nav class="res-jump" aria-label="구분 바로가기"><ul>${groups.map((c) => `<li><a href="#res-${c.code}">${esc(CATEGORY_INFO[c.code].short)}</a></li>`).join('')}</ul></nav>`
      : '';
  return `<div class="res-top">${bar}<h2 class="sr-only">${esc(`${current.long} 구분별 합계`)}</h2><dl class="board__stats res-tot" data-res-totals style="${boardFitStyle(groups.map((c) => c.count))}">${totals}</dl></div>${legend}${jump}${groups.map(category).join('')}`;
}

/**
 * 브라우저가 다시 읽은 공개 줄을 빌드 때 페이지 자료와 같은 꼴로 — 감춘 센터 id 를 뺀다(ResultsPage.astro 가 빌드 때 한 것과 같게).
 * 빼지 않으면 감춘 센터가 든 줄이 하나라도 있을 때 늘 "바뀜"으로 보여 목록 전체(줄 약 1,000개)를 다시 그렸다(Item 131 — 첫 화면 긴 작업).
 * names = 페이지 자료의 범위 이름('all' + 보이는 센터 id).
 */
export function asPageEntries(read: readonly ResultEntry[], names: Record<string, string>): ResultEntry[] {
  return withVisibleCenters(read, Object.keys(names).filter((id) => id !== SCOPE_ALL));
}

/** 자료가 같은지 비교할 열쇠(줄 순서와 무관) */
export function entriesKey(entries: readonly ResultEntry[] | null): string {
  if (!entries) return '';
  return JSON.stringify([...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}
