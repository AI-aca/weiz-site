/**
 * 시안용 가상 자료와 그리기 함수(보기용, 배포 안 함).
 * 소식지 세 안(A·B·C)은 모두 아래 같은 자료 NL 하나로 그린다 — 안마다 다른 것은 배치뿐이다.
 * 날짜·반·일정·학교·이름·인원은 모두 지어낸 시험용 값이다.
 */

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const DOW_FULL = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

/* ── 소식지 자료(2027년 5월, 가상) ─────────────────────── */
export const NL = {
  year: 2027,
  month: 5,
  firstDow: 6, // 5월 1일 토요일
  days: 31,
  center: '송도센터',
  weeks: [
    { n: 1, s: 3, e: 8 },
    { n: 2, s: 10, e: 15 },
    { n: 3, s: 17, e: 22 },
    { n: 4, s: 24, e: 29 },
  ],
  holidays: [
    { d: 5, name: '어린이날', open: false },
    { d: 13, name: '부처님오신날', open: true },
  ],
  events: [
    { s: 6, e: 8, type: 'exam', t: '중등 단원 평가', note: '중1~중3 · 수업 시간 안에서 봅니다' },
    { s: 10, e: 10, type: 'term', t: '초등 심화반 개강', note: '초5~초6 · 새 반 첫 수업' },
    { s: 15, e: 15, type: 'event', t: '학부모 간담회', note: '중등 학부모 · 오전 10:30, 3층 세미나실' },
    { s: 22, e: 22, type: 'event', t: '과학 탐구 발표회', note: '초등 탐구반 · 오후 2:00' },
    { s: 22, e: 22, type: 'exam', t: '중3 모의 평가', note: '중3 · 오전 10:00' },
    { s: 26, e: 28, type: 'event', t: '초등 사고력 특강', note: '초4~초6 · 신청한 학생' },
    { s: 31, e: 31, type: 'term', t: '5월 정규반 종강', note: '6월 반은 6월 1일(화) 시작' },
  ],
  pay: { s: 24, e: 29, t: '6월 수강료 납부 기간', note: '센터 안내 데스크 또는 안내 문자의 납부 주소' },
  cards: [
    {
      t: '학부모 간담회 안내',
      when: '5월 15일(토) 오전 10:30 · 중등 학부모',
      d: '평가 방식과 가정에서 도울 점을 안내합니다. 자리가 정해져 있어 미리 신청해 주세요.',
    },
    {
      t: '6월 반 시간표',
      when: '6월 1일(화)부터 · 초등 심화반 · 중등반',
      d: '6월부터 바뀌는 반 시간입니다. 바뀐 반은 담당 선생님이 따로 알려 드립니다.',
      table: [
        ['반', '요일', '시간'],
        ['초등 심화 A', '월 · 수', '16:00–17:30'],
        ['초등 심화 B', '화 · 목', '16:00–17:30'],
        ['중등 수학 1', '월 · 수 · 금', '18:00–19:30'],
      ],
    },
    {
      t: '결석 보충 수업',
      when: '매월 · 전 학년',
      d: '결석한 수업은 같은 주 토요일 보충 시간에 다시 들을 수 있습니다. 담당 선생님께 미리 말씀해 주세요.',
    },
  ],
};

export const TYPES = {
  closed: '휴원',
  open: '공휴일 정상수업',
  exam: '시험·평가',
  event: '행사',
  term: '개강·종강',
  pay: '납부',
};

export const dow = (d) => (NL.firstDow + d - 1) % 7;
const dLabel = (d) => `${NL.month}월 ${d}일(${DOW[dow(d)]})`;
const rangeLabel = (s, e) => (s === e ? dLabel(s) : `${dLabel(s)} – ${e}일(${DOW[dow(e)]})`);
const mark = (type) => `<i class="m m--${type}" aria-hidden="true"></i>`;
export const tag = (type, label = TYPES[type]) => `<span class="pt-tag pt-tag--${type}">${mark(type)}${esc(label)}</span>`;

/** 그 날의 항목(달력 칸용) */
function dayItems(d) {
  const out = [];
  for (const h of NL.holidays) if (h.d === d) out.push({ type: h.open ? 'open' : 'closed', text: `${h.name} ${h.open ? '정상수업' : '휴원'}` });
  for (const ev of NL.events) {
    if (d < ev.s || d > ev.e) continue;
    if (d === ev.s) out.push({ type: ev.type, text: ev.s === ev.e ? ev.t : `${ev.t} ~${ev.e}일` });
    else out.push({ type: ev.type, text: `${ev.t} (${d - ev.s + 1}일째)`, cont: true });
  }
  const p = NL.pay;
  if (d === p.s) out.push({ type: 'pay', text: `수강료 납부 시작 ~${p.e}일` });
  else if (d === p.e) out.push({ type: 'pay', text: '수강료 납부 마감' });
  else if (d > p.s && d < p.e) out.push({ type: 'pay', text: '수강료 납부 기간', srOnly: true });
  return out;
}

/** 달력 행(주) 목록: [{days: [null|d ×7], wk}] */
export function rows() {
  const cells = [...Array(NL.firstDow).fill(null), ...Array.from({ length: NL.days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const out = [];
  for (let i = 0; i < cells.length; i += 7) {
    const days = cells.slice(i, i + 7);
    const wk = NL.weeks.find((w) => days.includes(w.s)) ?? null;
    out.push({ days, wk });
  }
  return out;
}

/**
 * 달력 표. text: 넓은 화면에서 칸에 글자, big: PC 큰 칸.
 * 360px 에서는 칸에 날짜와 표시만(글자는 화면 읽기 프로그램용으로만 남는다).
 */
export function calendar({ text = true, big = false, id = 'cal' } = {}) {
  const cls = ['pt-cal', text ? 'pt-cal--text' : '', big ? 'pt-cal--big' : ''].filter(Boolean).join(' ');
  const head = `<thead><tr><th scope="col" class="pt-cal__wkcol"><span class="sr-only">학사 주차</span></th>${DOW.map(
    (d, i) => `<th scope="col"><abbr title="${DOW_FULL[i]}">${d}</abbr></th>`,
  ).join('')}</tr></thead>`;
  const body = rows()
    .map(({ days, wk }) => {
      const wkCell = wk
        ? `<th scope="row" class="pt-cal__wk"><span class="pt-wk${wk.n % 2 === 0 ? ' pt-wk--even' : ''}">${wk.n}<small>주차</small></span></th>`
        : `<th scope="row" class="pt-cal__wk"><span class="sr-only">주차 없음</span></th>`;
      const tds = days
        .map((d, i) => {
          if (d === null) return `<td class="pt-day pt-day--out"><span class="sr-only">이번 달 아님</span></td>`;
          const items = dayItems(d);
          const c = ['pt-day'];
          if (i === 0) c.push('pt-day--sun');
          if (items.some((x) => x.type === 'closed')) c.push('pt-day--closed');
          if (d >= NL.pay.s && d <= NL.pay.e) c.push('pt-day--pay');
          const types = [...new Set(items.filter((x) => x.type !== 'pay').map((x) => x.type))];
          const marks = types.length ? `<span class="pt-day__marks" aria-hidden="true">${types.map(mark).join('')}</span>` : '';
          const list = items.length
            ? `<ul class="pt-day__ev">${items
                .map((x) =>
                  x.srOnly
                    ? `<li class="sr-only">${esc(x.text)}</li>`
                    : `<li class="pt-ev${x.cont ? ' pt-ev--cont' : ''}">${mark(x.type)}<span><span class="sr-only">${TYPES[x.type]}: </span>${esc(x.text)}</span></li>`,
                )
                .join('')}</ul>`
            : '';
          return `<td class="${c.join(' ')}"><span class="pt-day__n">${d}<span class="sr-only">일 ${DOW_FULL[dow(d)]}</span></span>${marks}${list}</td>`;
        })
        .join('');
      return `<tr>${wkCell}${tds}</tr>`;
    })
    .join('');
  return `<table class="${cls}" id="${id}"><caption class="sr-only">${NL.year}년 ${NL.month}월 일정 달력. 첫 칸은 학사 주차, 칸마다 날짜와 일정</caption>${head}<tbody>${body}</tbody></table>`;
}

export function legend() {
  return `<ul class="pt-legend" aria-label="표시 설명">${['closed', 'open', 'exam', 'event', 'term', 'pay']
    .map((t) => `<li>${tag(t)}</li>`)
    .join('')}</ul>`;
}

/** 모든 항목(날짜순) */
export function allItems() {
  const items = [];
  for (const h of NL.holidays)
    items.push({ s: h.d, e: h.d, type: h.open ? 'open' : 'closed', t: h.name, note: h.open ? '공휴일이지만 수업합니다' : '센터가 쉽니다' });
  for (const ev of NL.events) items.push({ ...ev });
  items.push({ ...NL.pay, type: 'pay' });
  return items.sort((a, b) => a.s - b.s || a.e - b.e);
}

function agItem(x) {
  const dd = x.s === x.e ? `${x.s}` : `${x.s}–${x.e}`;
  const dw = x.s === x.e ? DOW[dow(x.s)] : `${DOW[dow(x.s)]}–${DOW[dow(x.e)]}`;
  return `<li class="pt-ag"><p class="pt-ag__date"><span class="sr-only">${esc(rangeLabel(x.s, x.e))}</span><span aria-hidden="true">${dd}</span><small aria-hidden="true">${dw}</small></p><div class="pt-ag__body">${tag(
    x.type,
  )}<p class="pt-ag__t">${esc(x.t)}</p><p class="pt-ag__d">${esc(x.note)}</p></div></li>`;
}

/** 날짜순 목록(달력 아래) */
export function agenda(cls = '') {
  return `<ol class="pt-agenda ${cls}" aria-label="${NL.month}월 일정 날짜순">${allItems().map(agItem).join('')}</ol>`;
}

/** 주차별로 묶은 목록 */
export function groupedAgenda() {
  const items = allItems();
  return rows()
    .map(({ days, wk }) => {
      const ds = days.filter((d) => d !== null);
      const lo = ds[0];
      const hi = ds[ds.length - 1];
      const inRow = items.filter((x) => x.s >= lo && x.s <= hi);
      const title = wk ? `${wk.n}주차` : '주차 밖';
      const range = wk ? rangeLabel(wk.s, wk.e) : rangeLabel(lo, hi);
      const body = inRow.length
        ? `<ol class="pt-agenda">${inRow.map(agItem).join('')}</ol>`
        : `<p class="pt-grp__none">따로 있는 일정이 없습니다. 정상 수업합니다.</p>`;
      return `<section class="pt-grp" aria-label="${esc(`${title} ${range}`)}"><h3 class="pt-grp__t"><span class="pt-grp__wk${wk ? '' : ' pt-grp__wk--none'}">${title}</span><span class="pt-grp__range">${esc(range)}</span></h3>${body}</section>`;
    })
    .join('');
}

export function summaryTags() {
  const exams = NL.events.filter((e) => e.type === 'exam').length;
  const events = NL.events.filter((e) => e.type === 'event').length;
  const closed = NL.holidays.filter((h) => !h.open).length;
  return { exams, events, closed, total: NL.events.length };
}

export function cardTable(table, caption) {
  const [h, ...r] = table;
  return `<div class="pt-scroll" role="region" aria-label="${esc(caption)}" tabindex="0"><table class="pt-table"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${h
    .map((x) => `<th scope="col">${esc(x)}</th>`)
    .join('')}</tr></thead><tbody>${r
    .map((row) => `<tr><th scope="row">${esc(row[0])}</th>${row.slice(1).map((x) => `<td class="pt-num">${esc(x)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

export function newsCards(cls = 'pt-ncards pt-ncards--3') {
  return `<ol class="${cls}">${NL.cards
    .map(
      (c, i) =>
        `<li class="pt-ncard${c.table ? ' pt-ncard--table' : ''}"><p class="pt-ncard__no">소식 ${String(i + 1).padStart(2, '0')}</p><h3 class="pt-ncard__t">${esc(c.t)}</h3><p class="pt-ncard__when">${esc(
          c.when,
        )}</p><p class="pt-ncard__d">${esc(c.d)}</p>${c.table ? cardTable(c.table, c.t) : ''}</li>`,
    )
    .join('')}</ol>`;
}

/* ── 실적(가상) ─────────────────────────────────────────
   합격 한 건 = 한 줄: 합격 학년도 · 가린 이름 · 표시(우선선발 / 조기합격) · 출신 학교와 학년.
   학교·이름은 모두 지어낸 값(실제 자료를 옮기지 않음). 같은 씨앗이면 늘 같은 결과. */
let seed = 20271;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const SUR = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '송', '류'];
const LAST = ['준', '민', '서', '윤', '우', '현', '진', '아', '은', '원', '호', '빈', '율', '연', '찬', '솔'];
const FROM = ['가람중', '누리중', '별빛중', '솔빛중', '바름중', '다솜중', '나래중', '새봄중', '한길중', '들꽃중', '여울중', '마루중'];

export const RES_CATS = [
  { key: 'gifted', name: '영재학교', schools: [['새솔영재학교', 34], ['다올과학영재학교', 19]] },
  { key: 'science', name: '과학고', schools: [['가람과학고', 38], ['온새과학고', 24], ['해솔과학고', 13]] },
  { key: 'intl', name: '자사고·외고·국제고', schools: [['다온국제고', 9], ['미르외고', 7], ['한올고', 5]] },
];
const YEARS = ['2027', '2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2019 이전'];
const YEAR_W = [14, 13, 12, 11, 10, 9, 8, 7, 6, 10];

function pickYear() {
  const sum = YEAR_W.reduce((a, b) => a + b, 0);
  let r = rnd() * sum;
  for (let i = 0; i < YEARS.length; i += 1) {
    r -= YEAR_W[i];
    if (r <= 0) return YEARS[i];
  }
  return YEARS[0];
}

function makeRow(year) {
  const two = rnd() < 0.08;
  const name = two ? `${pick(SUR)} O` : `${pick(SUR)}O${pick(LAST)}`;
  const g = rnd();
  const grade = g < 0.12 ? 1 : g < 0.38 ? 2 : 3;
  const early = grade < 3;
  const first = rnd() < 0.3;
  return { year, name, from: `${pick(FROM)}${grade}`, u: first, j: early };
}

export const RES = RES_CATS.map((c) => ({
  ...c,
  schools: c.schools.map(([school, n]) => {
    const list = [];
    for (let i = 0; i < n; i += 1) list.push(makeRow(c.key === 'intl' && rnd() < 0.5 ? YEARS[Math.floor(rnd() * 5)] : pickYear()));
    list.sort((a, b) => (a.year === '2019 이전' ? 1 : b.year === '2019 이전' ? -1 : Number(b.year) - Number(a.year)));
    return { school, rows: list };
  }),
}));

export const PERIODS = [
  { key: 'all', label: '역대 누적', test: () => true },
  { key: 'range', label: '2020~2027학년도', test: (y) => y !== '2019 이전' && Number(y) >= 2020 },
  { key: 'y2027', label: '2027학년도 최종 합격', test: (y) => y === '2027' },
];

export const countCat = (cat, test) => cat.schools.reduce((n, s) => n + s.rows.filter((r) => test(r.year)).length, 0);

export function resMarks(r) {
  return `${r.u ? '<span class="pt-mark pt-mark--u" title="우선선발 합격"><span aria-hidden="true">우</span><span class="sr-only">우선선발 합격</span></span>' : ''}${
    r.j ? '<span class="pt-mark pt-mark--j" title="중1~2학년 조기합격"><span aria-hidden="true">조</span><span class="sr-only">조기합격</span></span>' : ''
  }`;
}

export function resLegend() {
  return `<ul class="pt-res-legend" aria-label="표시 설명"><li><span class="pt-mark pt-mark--u" aria-hidden="true">우</span>우선선발 합격</li><li><span class="pt-mark pt-mark--j" aria-hidden="true">조</span>중1~2학년 조기합격</li><li>이름은 가운데 글자를 O 로 가립니다</li></ul>`;
}

export function resRows(rows) {
  return `<ul class="pt-rows">${rows
    .map((r) => `<li class="pt-row"><span class="pt-row__name">${esc(r.name)}</span>${resMarks(r)}<span class="pt-row__from">${esc(r.from)}</span></li>`)
    .join('')}</ul>`;
}

export function byYear(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.year)) m.set(r.year, []);
    m.get(r.year).push(r);
  }
  return [...m.entries()];
}
