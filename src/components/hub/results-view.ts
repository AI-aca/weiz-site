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
  countEm,
  formatCount,
  RESULTS_PREPARING,
  entryMarks,
  groupEntries,
  groupsHaveMarks,
  originLabel,
  periodOptions,
  type CategoryGroup,
  type ResultEntry,
  type ResultPeriod,
  type ResultSettings,
} from '../../lib/results';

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

/** 표시 두 개(우 · 조)가 붙은 줄: 휴대폰 두 단에서 출신 학교가 말줄임되므로 출신 학교를 다음 줄로 내린다 */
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

function category(c: CategoryGroup): string {
  const schools = c.schools
    .map((s) => {
      const years = s.years
        .map((y) => {
          const lists = byDetail(y.entries)
            .map(
              (d) =>
                `${d.detail ? `<p class="res-yr__d">${esc(d.detail)}</p>` : ''}<ul class="res-list" aria-label="${esc([s.institution, y.label, d.detail].filter(Boolean).join(' '))}">${d.entries.map(row).join('')}</ul>`,
            )
            .join('');
          return `<div class="res-yr"><p class="res-yr__t">${esc(y.short)}</p><div class="res-yr__rows">${lists}</div></div>`;
        })
        .join('');
      return `<div class="res-sch"><h3 class="res-sch__t"><span class="res-sch__name">${esc(s.institution)}</span><span class="res-sch__n"><b>${s.count}</b>${c.unit}</span></h3>${years}</div>`;
    })
    .join('');
  return `<section class="res-cat" id="res-${c.code}" style="contain-intrinsic-size: auto ${categoryHeight(c)}px" aria-labelledby="res-h-${c.code}"><h2 class="res-band" id="res-h-${c.code}"><span>${esc(c.label)}</span><span class="res-band__n"><b>${c.count}</b>${c.unit}</span></h2><div class="res-cat__body">${schools}</div></section>`;
}

/** 목록 칸 전체 HTML. 자료가 없거나(표 없음 · 0줄) 그 기간에 줄이 없으면 "준비 중입니다". */
export function renderResults(v: ResultsView): string {
  if (!v.entries) return preparing;
  const options = periodOptions(v.settings);
  const period = validPeriod(v.period, v.settings);
  const groups = groupEntries(v.entries, { scope: v.scope, period, settings: v.settings });
  // 기간 버튼은 설정이 켜졌을 때만(역대 누적 하나뿐이면 그리지 않는다)
  const current = options.find((o) => o.key === period) ?? options[0];
  const bar =
    options.length > 1
      ? `<div class="res-top__bar"><p class="res-top__k">${esc(v.scopeName)}</p><div class="res-seg" role="group" aria-label="기간">${options
          .map((o) => `<button type="button" aria-pressed="${o.key === period}" data-period="${o.key}">${esc(o.label)}</button>`)
          .join('')}</div></div>`
      : `<p class="res-top__k">${esc(`${v.scopeName} · ${current.long}`)}</p>`;
  if (!groups.length) return `<div class="res-top">${bar}</div>${preparing}`;

  const totals = groups
    .map((c) => {
      const name = c.short === c.label ? esc(c.label) : `<span class="res-tot__kl">${esc(c.label)}</span><span class="res-tot__ks">${esc(c.short)}</span>`;
      // 보이는 숫자 · 단위는 aria-hidden, 화면 읽기 도구는 sr-only 끝값 한 번. --num-em 은 칸 폭에 맞춰 줄이는 CSS(ResultsPage.astro)가 쓴다.
      const text = formatCount(c.count);
      return `<div data-cat="${c.code}"><dt>${name}</dt><dd><span class="res-tot__fig" aria-hidden="true" style="--num-em: ${countEm(text)}"><span class="res-tot__v">${text}</span><span class="res-tot__u">${c.unit}</span></span><span class="sr-only">${text}${c.unit}</span></dd></div>`;
    })
    .join('');
  const legend = groupsHaveMarks(groups)
    ? `<ul class="res-legend" aria-label="표시 설명"><li><span class="res-mark res-mark--priority" aria-hidden="true">우</span>우선선발 합격</li><li><span class="res-mark res-mark--early" aria-hidden="true">조</span>중1~2학년 조기합격</li></ul>`
    : '';
  const jump =
    groups.length > 1
      ? `<nav class="res-jump" aria-label="구분 바로가기"><ul>${groups.map((c) => `<li><a href="#res-${c.code}">${esc(CATEGORY_INFO[c.code].short)}</a></li>`).join('')}</ul></nav>`
      : '';
  return `<div class="res-top">${bar}<h2 class="sr-only">${esc(`${current.long} 구분별 합계`)}</h2><dl class="res-tot" data-res-totals style="${boardFitStyle(groups.map((c) => c.count))}">${totals}</dl></div>${legend}${jump}${groups.map(category).join('')}`;
}

/** 자료가 같은지 비교할 열쇠(줄 순서와 무관) */
export function entriesKey(entries: readonly ResultEntry[] | null): string {
  if (!entries) return '';
  return JSON.stringify([...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}
