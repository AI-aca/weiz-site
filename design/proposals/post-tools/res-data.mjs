/**
 * 실적 시안 R1·R2·R3 공통 가상 자료와 조각.
 * 합격 한 건 = 한 줄: 학년도(없을 수 있음) · 가린 이름 · 표시(우선선발 / 조기합격) · 출신 학교와 학년.
 * 학교·기관·대회·이름·출신 학교는 모두 지어낸 값이다(실제 자료·인쇄물 내용을 옮기지 않음).
 * 같은 씨앗이면 늘 같은 결과.
 */
import { esc } from './data.mjs';

let seed = 52027;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const SUR = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '송', '류'];
const LAST = ['준', '민', '서', '윤', '우', '현', '진', '아', '은', '원', '호', '빈', '율', '연', '찬', '솔'];
const MID = ['가람중', '누리중', '별빛중', '솔빛중', '바름중', '다솜중', '나래중', '새봄중', '한길중', '들꽃중', '여울중', '마루중'];
const ELEM = ['가람초', '누리초', '별빛초', '솔빛초', '바름초', '다솜초', '나래초', '새봄초'];

/* 구분 5개. unit: 영재학교~영재교육원은 '명', 경시대회는 '건'.
   years: 고를 수 있는 학년도와 무게, none: 학년도가 적히지 않은 줄의 비율,
   elem: 출신이 초등학교일 비율, marks: 우선선발·조기합격 표시를 쓰는 구분 */
const CATS = [
  {
    key: 'gifted', name: '영재학교', short: '영재학교', unit: '명', marks: true, none: 0, elem: 0,
    years: [['2027', 9], ['2026', 8], ['2025', 7], ['2024', 6], ['2023', 5], ['2022', 4], ['2021', 3], ['2020', 3], ['2019 이전', 5]],
    schools: [['새솔영재학교', 22], ['다올과학영재학교', 14], ['한빛과학예술영재학교', 9]],
  },
  {
    key: 'science', name: '과학고', short: '과학고', unit: '명', marks: true, none: 0, elem: 0,
    years: [['2027', 9], ['2026', 8], ['2025', 7], ['2024', 6], ['2023', 5], ['2022', 4], ['2021', 3], ['2020', 3], ['2019 이전', 5]],
    schools: [['가람과학고', 30], ['온새과학고', 20], ['해솔과학고', 12], ['누리과학고', 6]],
  },
  {
    key: 'intl', name: '자사고·외고·국제고', short: '자사·외·국제고', unit: '명', marks: false, none: 0, elem: 0,
    years: [['2027', 6], ['2026', 5], ['2025', 4], ['2024', 3], ['2023', 2]],
    schools: [['다온국제고', 9], ['미르외고', 7], ['한올고', 5]],
  },
  {
    key: 'center', name: '영재교육원', short: '영재교육원', unit: '명', marks: false, none: 0.25, elem: 0.45,
    years: [['2027', 6], ['2026', 5], ['2025', 4]],
    schools: [['가온대 과학영재교육원 중등 수학', 24], ['새빛교육청 영재교육원', 20], ['가온대 과학영재교육원 중등 물리', 18], ['바다고 영재교육원', 8]],
  },
  {
    key: 'contest', name: '경시대회', short: '경시대회', unit: '건', marks: false, none: 0.2, elem: 0.3,
    years: [['2027', 5], ['2026', 4], ['2025', 4], ['2024', 3]],
    schools: [['누리수학경시대회', 14], ['한빛과학탐구대회', 10], ['새봄정보올림피아드', 6]],
  },
];

const YORDER = (y) => (y === '' ? -2 : y === '2019 이전' ? -1 : Number(y));

function pickW(list) {
  const sum = list.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * sum;
  for (const [v, w] of list) {
    r -= w;
    if (r <= 0) return v;
  }
  return list[0][0];
}

function makeRow(c) {
  const y = rnd() < c.none ? '' : pickW(c.years);
  const name = rnd() < 0.06 ? `${pick(SUR)} O` : `${pick(SUR)}O${pick(LAST)}`;
  const elem = rnd() < c.elem;
  let grade;
  if (elem) grade = rnd() < 0.6 ? 6 : 5;
  else {
    const g = rnd();
    grade = g < 0.12 ? 1 : g < 0.38 ? 2 : 3;
  }
  const from = `${pick(elem ? ELEM : MID)}${grade}`;
  return { y, name, from, c: c.key, u: c.marks && rnd() < 0.3, j: c.marks && !elem && grade < 3 };
}

export const RC = CATS.map((c) => ({
  key: c.key,
  name: c.name,
  short: c.short,
  unit: c.unit,
  schools: c.schools.map(([school, n], i) => {
    const rows = Array.from({ length: n }, () => makeRow(c)).sort((a, b) => YORDER(b.y) - YORDER(a.y));
    return { school, id: `${c.key}-${i}`, rows };
  }),
}));

export const PER = [
  { key: 'all', label: '역대 누적', long: '역대 누적', test: () => true, note: '역대 누적: 2019 이전 기록과 학년도가 적히지 않은 기록까지 모두 셉니다.' },
  { key: 'range', label: '2020~2027', long: '2020~2027학년도', test: (y) => /^\d{4}$/.test(y) && Number(y) >= 2020, note: '2020~2027학년도: 학년도가 적힌 기록만 셉니다.' },
  { key: 'y2027', label: '2027학년도', long: '2027학년도 최종 합격', test: (y) => y === '2027', note: '2027학년도 최종 합격·수상만 셉니다.' },
];
export const Y27 = PER[2];

export const catRows = (c, test = () => true) => c.schools.flatMap((s) => s.rows.filter((r) => test(r.y)));
export const count = (c, test) => catRows(c, test).length;

/** 기간에 맞는 줄만 남긴 사본(빈 학교는 뺀다) */
export function only(test) {
  return RC.map((c) => ({ ...c, schools: c.schools.map((s) => ({ ...s, rows: s.rows.filter((r) => test(r.y)) })).filter((s) => s.rows.length) }));
}

export function groupYear(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.y)) m.set(r.y, []);
    m.get(r.y).push(r);
  }
  return [...m.entries()];
}

export const yLabel = (y) => (y === '' ? '학년도 미기재' : y === '2019 이전' ? '2019 이전' : `${y}학년도`);
export const yShort = (y) => (y === '' ? '미기재' : y === '2019 이전' ? '2019 이전' : y);

/** 표시: 둘 다 같은 크기 네모, 우=네이비 채움, 조=금색 채움. 글자는 화면 읽기용 설명을 따로 둔다 */
export function marks(r) {
  return `${r.u ? '<span class="pt-rm pt-rm--u" title="우선선발 합격"><span aria-hidden="true">우</span><span class="sr-only">우선선발</span></span>' : ''}${
    r.j ? '<span class="pt-rm pt-rm--j" title="중1~2학년 조기합격"><span aria-hidden="true">조</span><span class="sr-only">조기합격</span></span>' : ''
  }`;
}

export function legend(extra = '') {
  return `<ul class="pt-rl ${extra}" aria-label="표시 설명"><li><span class="pt-rm pt-rm--u" aria-hidden="true">우</span>우선선발 합격</li><li><span class="pt-rm pt-rm--j" aria-hidden="true">조</span>중1~2학년 조기합격</li><li class="pt-rl__note">이름 가운데 글자는 O 로 가립니다</li></ul>`;
}

/** 한 줄: 이름 · 표시 · 출신 학교와 학년 (data-y/data-c 는 기간 바꾸기용) */
export function row(r, cls) {
  return `<li class="${cls}" data-y="${esc(r.y)}" data-c="${r.c}"${r.u ? ' data-u=""' : ''}${r.j ? ' data-j=""' : ''}><span class="${cls}__n">${esc(r.name)}</span>${marks(r)}<span class="${cls}__f">${esc(r.from)}</span></li>`;
}

/** 기간 바꾸기: 줄을 숨기고, 묶음 수·합계를 보이는 줄 수로 다시 센다(숫자 = 줄 수) */
export function periodScript() {
  const T = PER.map((p) => `${p.key}: ${p.test.toString()}`).join(', ');
  const N = JSON.stringify(Object.fromEntries(PER.map((p) => [p.key, p.note])));
  return `<script>
(() => {
  const T = { ${T} };
  const N = ${N};
  const root = document.querySelector('[data-res]');
  if (!root) return;
  const btns = root.querySelectorAll('[data-period]');
  const vis = (el, sel) => el.querySelectorAll('[data-y]' + (sel || '') + ':not([hidden])').length;
  function apply(k) {
    for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.period === k));
    for (const r of root.querySelectorAll('[data-y]')) r.hidden = !T[k](r.dataset.y);
    for (const g of root.querySelectorAll('[data-grp]')) g.hidden = vis(g) === 0;
    for (const n of root.querySelectorAll('[data-cnt]')) {
      const scope = n.dataset.cnt ? document.getElementById(n.dataset.cnt) : root;
      n.textContent = scope ? vis(scope, n.dataset.sel) : 0;
    }
    for (const n of root.querySelectorAll('[data-period-note]')) n.textContent = N[k];
  }
  for (const b of btns) b.addEventListener('click', () => apply(b.dataset.period));
})();
</script>`;
}

export const FOOT = '집계 기준: 송도센터에 다닌 학생의 최종 합격·수상. 한 학생이 여러 곳에 합격하면 곳마다 한 줄씩 적습니다. 숫자는 아래 줄 수를 그대로 센 값입니다. 학교·기관·대회 이름, 이름, 출신 학교는 모두 시안용으로 지어낸 값입니다.';
