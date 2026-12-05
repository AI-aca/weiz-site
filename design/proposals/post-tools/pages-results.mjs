/**
 * 실적 화면 다시 그리기 — 3안(R1 인쇄물형 · R2 표형 · R3 숫자 강조형), 안마다 실적 페이지 + 합격 소식 글.
 * 자료는 res-data.mjs 의 가상 값(5구분: 영재학교 · 과학고 · 자사고·외고·국제고 · 영재교육원 · 경시대회).
 *
 * 글(post) 안의 실적 묶음은 .post-body 밖(형제)으로 둔다. .post-body 의 문단 간격 규칙(p + p { margin-top:16px },
 * li + li, h2·h3 크기)이 합계 칸·줄 목록에 번지던 문제(이전 안의 과학고·자사고 칸이 아래로 밀림)를 막기 위해서다.
 * 합계는 <p> 대신 <dl>(구분 = dt, 숫자 = dd)로 쓴다.
 */
import { esc } from './data.mjs';
import { RC, PER, Y27, count, only, groupYear, yLabel, yShort, legend, row, periodScript, FOOT } from './res-data.mjs';

const CENTER = '송도센터';
const RC27 = only(Y27.test);
const sel = (c) => `[data-c=&quot;${c}&quot;]`;

/* ── 공통 조각 ───────────────────────────── */
function head(category, date, title) {
  return `<header class="post__head" {{c}}><p class="post__meta" {{c}}><span class="post__category" {{c}}>${esc(category)}</span><time {{c}}>${esc(date)}</time></p><h1 class="post__title" {{c}}>${esc(title)}</h1></header>`;
}
const back = `<p class="post__back" {{c}}><a href="/songdo/stories/" {{c}}>목록으로</a></p>`;
const intro = `<div class="post-body" {{c}}><p><span class="pt-ai">학생들이 꾸준히 쌓아 온 탐구와 풀이의 힘으로 좋은 결과를 얻었습니다. 함께 애써 준 학생과 학부모님께 축하의 마음을 전합니다.</span></p></div>`;
const toPage = (opt) => `<div class="post-body" {{c}}><p><a href="/__p/res-${opt}-page">${CENTER} 전체 합격 실적 보기</a></p></div>`;
const post = (opt, inner) =>
  `<article class="container post pt-post pt-rpost" {{c}}>${head('합격 소식', '2027년 2월 20일', '2027학년도 합격 소식')}${intro}${inner}${toPage(opt)}${back}</article>`;

const pageHead = (d) => `<p class="pt-page__kicker">${CENTER}</p><h1 class="pt-page__t">합격 실적</h1><p class="pt-page__d">${d}</p>`;

/** 기간 버튼(3개). mod: 'box'(R1 네모 칸) · 'line'(R2 밑줄) · 'dark'(R3 진한 바탕) */
const seg = (mod) =>
  `<div class="pt-rseg pt-rseg--${mod}" role="group" aria-label="기간">${PER.map((p, i) => `<button type="button" aria-pressed="${i === 0}" data-period="${p.key}">${p.label}</button>`).join('')}</div>`;

/** 합계 <dl>. live=true 면 기간 바꾸기로 다시 센다 */
function totals(cls, list, test, live) {
  return `<dl class="${cls}">${list
    .map(
      (c) => `<div><dt>${c.name}</dt><dd><span class="${cls}__v"${live ? ` data-cnt="" data-sel="${sel(c.key)}"` : ''}>${count(c, test)}</span><span class="${cls}__u">${c.unit}</span></dd></div>`,
    )
    .join('')}</dl>`;
}
const cnt = (id, n, extra = '') => `<b data-cnt="${id}"${extra}>${n}</b>`;
const tabs = (opt) =>
  `<nav class="pt-tabs pt-rtabs" aria-label="구분">${RC.map((c, i) => `<a href="#${opt}-${c.key}"${i === 0 ? ' aria-current="true"' : ''}>${c.short}</a>`).join('')}</nav>`;
const foot = `<p class="pt-res-foot">${FOOT}</p>`;

/* ── R1 인쇄물형 ─────────────────────────────
   큰 합계 줄 → 네이비 구분 띠 → 회색 학교 띠(오른쪽 ○명) → 학년도 칸 + 여러 단의 굵은 이름(작은 출신 학교) */
function r1Years(s, idp) {
  return groupYear(s.rows)
    .map(
      ([y, rs], i) =>
        `<div class="pt-r1-yr" data-grp><p class="pt-r1-yr__t">${yShort(y)}</p><ul class="pt-rr-list" aria-label="${s.school} ${yLabel(y)}" id="${idp}-y${i}">${rs.map((r) => row(r, 'pt-rr')).join('')}</ul></div>`,
    )
    .join('');
}
function r1Cats(list, { years, live }) {
  return list
    .map(
      (c) => `<section class="pt-r1-cat" id="r1-${c.key}" aria-labelledby="r1h-${c.key}" data-grp>
      <h2 class="pt-r1-band" id="r1h-${c.key}"><span>${c.name}</span><span class="pt-r1-band__n">${live ? cnt(`r1-${c.key}`, count(c)) : `<b>${count(c)}</b>`}${c.unit}</span></h2>
      <div class="pt-r1-cat__body">${c.schools
        .map(
          (s) => `<div class="pt-r1-sch" id="r1-${s.id}" data-grp><h3 class="pt-r1-sch__t"><span>${s.school}</span><span class="pt-r1-sch__n">${live ? cnt(`r1-${s.id}`, s.rows.length) : `<b>${s.rows.length}</b>`}${c.unit}</span></h3>${
            years ? r1Years(s, `r1-${s.id}`) : `<ul class="pt-rr-list pt-rr-list--flat" aria-label="${s.school}">${s.rows.map((r) => row(r, 'pt-rr')).join('')}</ul>`
          }</div>`,
        )
        .join('')}</div></section>`,
    )
    .join('');
}

const r1Page = `<div class="container pt-page pt-r pt-r1" data-res>
  ${pageHead(`${CENTER} 재원생의 합격·수상 기록입니다. 합격 한 건을 한 줄로, 이름은 가운데 글자를 가려 적습니다.`)}
  <section class="pt-r1-top" aria-labelledby="r1sum"><h2 class="sr-only" id="r1sum">구분별 합계</h2>
    <div class="pt-r1-top__bar"><p class="pt-r1-top__k">기간</p>${seg('box')}</div>
    ${totals('pt-r1-tot', RC, () => true, true)}
    <p class="pt-r-note" data-period-note>${PER[0].note}</p>
  </section>
  ${legend()}
  ${tabs('r1')}
  ${r1Cats(RC, { years: true, live: true })}
  ${foot}
</div>
${periodScript()}`;

const r1Post = post(
  'r1',
  `<section class="pt-r pt-r--post pt-r1" aria-labelledby="r1p">
    <div class="pt-r1-top"><h2 class="pt-r1-top__k pt-r1-top__k--post" id="r1p">${Y27.long}</h2>${totals('pt-r1-tot', RC27, Y27.test, false)}</div>
    ${legend()}
    ${r1Cats(RC27, { years: false, live: false })}
    ${foot}
  </section>`,
);

/* ── R2 표형 ─────────────────────────────────
   흰 바탕, 진한 상자 없음. 학년도 → 학교 → 학생 순서의 줄 목록(가는 선). 학년도는 접기(가장 최근만 열림). */
function r2Schools(list, idp, live) {
  return list
    .flatMap((c) =>
      c.schools.map(
        (s) => `<section class="pt-r2-sch" id="${idp}-${s.id}" data-grp aria-labelledby="${idp}-${s.id}-h"><h3 class="pt-r2-sch__t" id="${idp}-${s.id}-h"><span class="pt-r2-sch__name">${s.school}</span><span class="pt-r2-sch__cat">${c.short}</span><span class="pt-r2-sch__n">${
          live ? cnt(`${idp}-${s.id}`, s.rows.length) : `<b>${s.rows.length}</b>`
        }${c.unit}</span></h3><ul class="pt-r2-list">${s.rows.map((r) => row(r, 'pt-r2-r')).join('')}</ul></section>`,
      ),
    )
    .join('');
}
const YEARS = [...new Set(RC.flatMap((c) => c.schools.flatMap((s) => s.rows.map((r) => r.y))))].sort((a, b) => {
  const o = (y) => (y === '' ? -2 : y === '2019 이전' ? -1 : Number(y));
  return o(b) - o(a);
});
function r2Year(y, i) {
  const test = (v) => v === y;
  const list = only(test);
  const id = `r2y-${i}`;
  const pass = list.filter((c) => c.key !== 'contest').reduce((n, c) => n + count(c, test), 0);
  const prize = list.filter((c) => c.key === 'contest').reduce((n, c) => n + count(c, test), 0);
  const nums = [pass ? `합격 ${cnt(id, pass, ` data-sel=":not(${sel('contest')})"`)}명` : '', prize ? `수상 ${cnt(id, prize, ` data-sel="${sel('contest')}"`)}건` : ''].filter(Boolean).join(' · ');
  return `<details class="pt-r2-yr" id="${id}" data-grp${i === 0 ? ' open' : ''}><summary><h2 class="pt-r2-yr__t">${yLabel(y)}</h2><span class="pt-r2-yr__n">${nums}</span></summary><div class="pt-r2-blocks">${r2Schools(list, id, true)}</div></details>`;
}

const r2Page = `<div class="container pt-page pt-r pt-r2" data-res>
  ${pageHead(`${CENTER} 재원생의 합격·수상 기록입니다. 학년도별로 학교와 학생을 한 줄씩 적습니다. 이름은 가운데 글자를 가립니다.`)}
  <section class="pt-r2-top" aria-labelledby="r2sum"><h2 class="sr-only" id="r2sum">구분별 합계</h2>
    ${seg('line')}
    ${totals('pt-r2-tot', RC, () => true, true)}
    <p class="pt-r-note" data-period-note>${PER[0].note}</p>
  </section>
  ${legend()}
  <div class="pt-r2-years">${YEARS.map(r2Year).join('')}</div>
  ${foot}
</div>
${periodScript()}`;

const r2Post = post(
  'r2',
  `<section class="pt-r pt-r--post pt-r2" aria-labelledby="r2p">
    <div class="pt-r2-top"><h2 class="pt-r2-top__t" id="r2p">${Y27.long}</h2>${totals('pt-r2-tot', RC27, Y27.test, false)}</div>
    ${legend()}
    <div class="pt-r2-blocks pt-r2-blocks--post">${r2Schools(RC27, 'r2p', false)}</div>
    ${foot}
  </section>`,
);

/* ── R3 숫자 강조형 ──────────────────────────
   진한 칸의 큰 합계 → 구분마다 학교 숫자 카드(합격 수 크게, 우선선발·조기합격 수) → 카드를 누르면 학생 줄이 펼쳐짐 */
function r3Card(c, s, { live, open, idp }) {
  const id = `${idp}-${s.id}`;
  const u = s.rows.filter((r) => r.u).length;
  const j = s.rows.filter((r) => r.j).length;
  const n = (v, extra) => (live ? cnt(id, v, extra) : `<b>${v}</b>`);
  const sub = c.key === 'gifted' || c.key === 'science' ? `우선선발 ${n(u, ' data-sel="[data-u]"')} · 조기합격 ${n(j, ' data-sel="[data-j]"')}` : live ? `가장 최근 ${esc(yLabel(s.rows[0].y))}` : '';
  return `<details class="pt-r3-card" id="${id}" data-grp${open ? ' open' : ''}><summary><span class="pt-r3-card__name">${s.school}</span><span class="pt-r3-card__n">${n(s.rows.length)}<small>${c.unit}</small></span><span class="pt-r3-card__sub">${sub}</span><span class="pt-r3-card__more" aria-hidden="true">학생 보기</span></summary><div class="pt-r3-card__body">${groupYear(
    s.rows,
  )
    .map(([y, rs]) => `<div class="pt-r3-yr" data-grp><p class="pt-r3-yr__t">${yLabel(y)} <span>${rs.length}${c.unit}</span></p><ul class="pt-rr-list">${rs.map((r) => row(r, 'pt-rr')).join('')}</ul></div>`)
    .join('')}</div></details>`;
}
function r3Cats(list, { live, idp }) {
  return list
    .map(
      (c, ci) => `<section class="pt-r3-cat" id="${idp}-${c.key}" aria-labelledby="${idp}h-${c.key}" data-grp>
      <h2 class="pt-r3-cat__t" id="${idp}h-${c.key}"><span>${c.name}</span><span class="pt-r3-cat__n">${live ? cnt(`${idp}-${c.key}`, count(c)) : `<b>${count(c)}</b>`}${c.unit}</span></h2>
      <div class="pt-r3-cards">${c.schools.map((s, si) => r3Card(c, s, { live, open: ci === 0 && si === 0, idp })).join('')}</div></section>`,
    )
    .join('');
}

const r3Page = `<div class="container pt-page pt-r pt-r3" data-res>
  ${pageHead(`${CENTER} 재원생의 합격·수상 기록입니다. 학교 카드를 누르면 학생이 한 줄씩 펼쳐집니다.`)}
  <section class="pt-r3-hero" aria-labelledby="r3sum"><h2 class="pt-r3-hero__k" id="r3sum">구분별 합계</h2>
    ${seg('dark')}
    ${totals('pt-r3-tot', RC, () => true, true)}
    <p class="pt-r-note pt-r-note--dark" data-period-note>${PER[0].note}</p>
  </section>
  ${legend()}
  ${tabs('r3')}
  ${r3Cats(RC, { live: true, idp: 'r3' })}
  ${foot}
</div>
${periodScript()}`;

const r3Post = post(
  'r3',
  `<section class="pt-r pt-r--post pt-r3" aria-labelledby="r3p">
    <div class="pt-r3-hero pt-r3-hero--post"><h2 class="pt-r3-hero__k" id="r3p">${Y27.long}</h2>${totals('pt-r3-tot', RC27, Y27.test, false)}</div>
    ${legend()}
    ${r3Cats(RC27, { live: false, idp: 'r3p' })}
    ${foot}
  </section>`,
);

export const RESULT_PAGES = [
  { name: 'res-r1-page', group: '마', shell: 'main', title: '실적 R1 인쇄물형 — 실적 페이지', html: r1Page },
  { name: 'res-r1-post', group: '마', shell: 'story', title: '실적 R1 인쇄물형 — 합격 소식 글', html: r1Post },
  { name: 'res-r2-page', group: '마', shell: 'main', title: '실적 R2 표형 — 실적 페이지', html: r2Page },
  { name: 'res-r2-post', group: '마', shell: 'story', title: '실적 R2 표형 — 합격 소식 글', html: r2Post },
  { name: 'res-r3-page', group: '마', shell: 'main', title: '실적 R3 숫자 강조형 — 실적 페이지', html: r3Page },
  { name: 'res-r3-post', group: '마', shell: 'story', title: '실적 R3 숫자 강조형 — 합격 소식 글', html: r3Post },
];
