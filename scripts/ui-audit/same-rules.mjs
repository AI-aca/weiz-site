/**
 * 화면끼리 같은 요소 검사의 단언(순수 함수 — 브라우저 없이 자가 시험: scripts/ui-audit/same-rules.test.mjs).
 * 값은 same.e2e.mjs 가 가짜 글 빌드에서 360 · 1440 으로 뽑는다(extract.mjs, 1단계 점검 ui-audit 과 같은 뽑기).
 *
 * 같아야 하는 것(다르면 실패 — 1단계 대조표 a · b · d · e · f · g · h):
 *   heads   구역 제목(h2)의 크기 · 굵기 · 자간 · 행간, 하위 페이지 제목(h1), 작은 윗글(.kicker)의 크기 · 굵기 · 색 · 윗글 아래 끝 → 제목 위 끝 간격
 *   kicker  작은 윗글은 어느 센터 · 범위인지 알리는 자리마다 있음(없는 곳은 INTENDED.noKicker), 짝이 되는 화면끼리 같은 글자(KICKER_PAIRS)
 *   more    더 보기 단추: 글자는 허용 목록만, 카드 줄 구역은 머리 아래 가운데 "전체 보기 →" 하나 · 모양 같음
 *   cards   글 카드(PostCard): 둥글기 · 테두리 · 그림자 · 그림 비율 · 안쪽 여백 · 제목 크기, 같은 줄 카드 높이
 *   chips   글 목록 · 실적 범위 칩: 높이 · 둥글기 · 글자 · 고른 표시, 360 에서 마지막 칩을 고르면 화면 안
 *   motion  카드가 여럿인 목록은 차례로 올라옴(stagger-list)
 *   rows    카드 줄 구역: 360 카드 폭 비율(78%), 1440 한 줄 칸 수, 넓은 화면 카드는 왼쪽부터 채움(leftFill 아래),
 *           같은 목록 안 줄끼리 카드 높이 같음(채점 #138 막는 것 1 · 2 를 놓친 것 — 막는 것 3)
 *   plist   글 목록 페이지(ul.plist__list): 한 목록 안 카드 높이 같음 — 신청 상태 칸이 든 카드도(제목이 두 줄을 넘는 카드는 빼고 —
 *           제목은 자르지 않음, PostCard)
 *   boards  합격 실적 숫자판 세 곳(통합 메인 · 센터 메인 · /results/ 큰 합계)이 같은 차례 — 숫자 위 · 이름 아래(채점 #138 남은 것 3)
 *   single  360 에서 카드 줄에 1장이면 폭을 채움
 *   leftFill 카드 줄 구역(CARD_ROWS)은 768 · 1024 · 1280 · 1440 에서 왼쪽부터 채움(원장님 지시 2026-12-16 — 예전 "줄 끝 카드 가운데"를 바꿈):
 *           첫 줄 첫 카드의 왼쪽 끝 = 줄 안쪽 왼쪽 끝(1 · 2장도), 여러 줄이면 마지막 줄 첫 카드의 왼쪽 끝 = 첫 줄 첫 카드의 왼쪽 끝,
 *           마지막 줄 카드 폭 = 첫 줄 카드 폭(남은 카드를 줄 너비만큼 늘리지 않음). 넘기는 줄(가로 스크롤이 실제로 넘침)은 첫 줄 왼쪽만 본다
 *   twins   짝이 되는 요소(과목 탭 · 고르기 칩 · 구역 머리 아래 간격 · 하위 화면 끝 여백 · 글과 일정 화면의 왼쪽 끝 · 알약 굵기 등) — 아래 twins
 *   empty   글 목록 0건 글자, 빈 상자(목록 · 센터 구역 · 실적 · 설명회) 모양 같음 · 가운데(채점 #138 뒤 총괄 6)
 * 의도된 차이는 INTENDED 에 이유와 함께 적는다(여기 없는 차이는 실패).
 */

/** 의도된 차이 — 키: 화면 경로 + 구역 id(같은 규칙에서 빼는 것), 값: 이유 */
export const INTENDED = {
  heads: {
    '/#brand': '첫 화면 큰 제목(h1, display 크기 — docs/03 글자 크기 display)',
    '/songdo/#about': '센터 첫 화면 큰 제목(h1, display 크기)',
    '/events/#events': '설명회 목록 안 작은 제목 "일정 목록"(h3 크기 — 페이지 제목 h1 아래 목록 머리)',
    '/results/#results': '실적 줄 머리(res-band, 칸 안 이름 — 구역 제목 아님)',
  },
  more: {
    '실적 전체 보기 →': '숫자판을 다 본 뒤 누르게 구역 끝(docs/04 2절 · docs/05 2절, 통합 · 센터 서로 같음). 모양은 다른 [전체 보기 →]와 같은 흰 테두리 알약(.more-link — 노랑은 예약 행동에만, 화면 통일 2026-12-19)',
    '학년별 과정표 보기 →': '다른 페이지(통합 메인 과정표)로 가는 링크, 센터 과정 칸 머리 아래(분할 배치)',
    '신청 받는 설명회·간담회·행사 보기→':
      '센터 메인 실적 머리 위 일정 한 줄(통합 점검 2 6-1) — 그 센터에 신청 받는 일정이 있을 때 그 센터 공지사항의 설명회·간담회·행사로 가는 글자 링크(새 구역 · 카드 아님, 없으면 줄도 없음, 건수는 적지 않음 — PR #279 채점 권고 2)',
    '전체 공지사항 보기 →': '통합 공지 띠 오른쪽 "전체 →"(보이는 글자, 뒤는 화면 읽기용) — 맨 위 한 줄 띠 꼴(docs/04), 다른 쪽으로 가는 더 보기라 →(화면 통일 2026-12-19)',
  },
  chips: {
    'center-header': '센터 머리글의 구역 이동 줄(고정 머리글 안 글자 링크 — 칩이 아닌 탐색, docs/05)',
    'subject-tabs': '센터 학습 로드맵 과목 탭 — 남색 구역 위 세그먼트 탭(글 목록 칩과 다른 요소, docs/03 세그먼트 탭: 어두운 칸 위 고른 것 = 흰 바탕)',
  },
  /** 작은 윗글을 두지 않는 구역(알릴 센터 · 범위가 없음). 끝이 '/' 이면 그 화면의 모든 구역 */
  noKicker: {
    '/#program': '통합 과정 소개 — 모든 센터 공통 과정이라 범위 글자가 없음(총괄 결정 2026-12-15)',
    '/#tracks': '통합 진로 트랙 — 범위 글자 없음(총괄 결정 2026-12-15)',
    '/#process': '통합 입학 절차 — 범위 글자 없음(총괄 결정 2026-12-15)',
    '/privacy/': '개인정보처리방침 — 문서 화면, 조항 머리에 범위 글자 없음(총괄 결정 2026-12-15)',
  },
  /** 남색 구역 안 작은 윗글: 색만 옅은 골드(--c-accent-soft, --c-accent 는 남색 바탕에서 대비 부족) — 크기 · 굵기는 같아야 함 */
  darkKicker: {
    '/songdo/#roadmap': '센터 학년별 로드맵(남색 구역)',
  },
  noStagger: {
    'ul.hero__cards': '첫 화면 사진 카드 — 첫 화면 순서 움직임(hero-media)이 맡음(docs/10)',
    '/events/ ul.events__list': '설명회 목록 페이지 — 하위 페이지는 움직임 없음(상자째 fade-up, 통합 메인 설명회 일정은 차례로 — 채점 #138 f2)',
    'ul.cprog__extras': '센터 과정 칸 안 덧붙인 과정 두 줄 — 칸(cprog__grid)이 이미 차례로 올라옴',
    '/songdo/#program ol.': '눌러서 펼치는 학년별 과정표(details) — 펼친 내용이 바로 다 보여야 함(구조 점검 2026-12-24 2번)',
    'ol.reserve__steps': '예약 구역 안 순서 단계(1 · 2 · 3 — 따라 내려오는 단계 표시, 카드 목록 아님, 공용 ReserveSection)',
    'ul.plist__list': '하위 페이지 목록 — 하위 페이지는 움직임 없음(같은 하위 페이지끼리 같음)',
  },
  /**
   * [참석 예약]을 글 아래로 내리는 카드(총괄 결정 2026-12-27, PR 430 채점): 휴대폰 센터 첫 화면 가로 넘김 줄에서 "날짜 + 마감"이
   * 단추 옆 칸에 들지 않는 카드 — 해가 다른 마감, 그리고 320 의 두 자리 날짜(총괄 결정 2026-12-28). 그 밖은 언제나 문구와 같은 줄
   */
  buttonBelow: (where, text) => /^\/songdo\/@[34]\d\d( |$)/.test(where) && (/\d{4}년/.test(text) || (/@320( |$)/.test(where) && /\d\d월 \d\d일/.test(text))),
};

/**
 * 짝이 되는 화면끼리 작은 윗글이 같은 글자(같은 함수 src/lib/scope-label.ts · center.name 을 부름) — 무리 안 모든 자리에 윗글이 있어야 함
 */
export const KICKER_PAIRS = [
  ['/#events', '/#admission', '/events/#page-head', '/notices/#page-head', '/admission/#page-head'],
  ['/#reserve', '/#centers', '/reserve/#reserve'],
  ['/#results', '/results/#page-head'],
  ['/songdo/#roadmap', '/songdo/#map', '/songdo/#reserve'],
];
// /songdo/#results 는 "송도센터 · 역대 누적"(통합 "다섯 개 센터 · 역대 누적" 과 같은 꼴, 총괄 5 — scope-label.ts centerResultsLabel)

const noKicker = (key) => Object.keys(INTENDED.noKicker).some((k) => (k.endsWith('/') ? key.startsWith(`${k}#`) : key === k));

/** 카드 줄 구역(머리 아래 가운데 "전체 보기 →" 하나, 카드 차례로 올라옴) */
export const CARD_ROWS = ['/#admission', '/#events', '/songdo/#stories', '/songdo/#notice'];
const MORE_TEXT = '전체 보기 →';
/** 카드 줄 배치(posts/card-row.css · 통합 설명회 일정 events__list) — 360 넘기는 카드 폭 비율, 1440 한 줄 칸 수 */
export const CROW_360_RATIO = 0.78;
export const ROW_COLUMNS_1440 = { 'ul.crow': 3, 'ul.events__list': 2 };

const sig = (o, keys) => JSON.stringify(keys.map((k) => o?.[k] ?? null));

/**
 * 왼쪽부터 채우기(원장님 지시 2026-12-16 "왼쪽부터 채우는 걸로" — 글 목록 페이지 3칸 표와 같은 꼴). 잰 단언 수를 돌려준다.
 * 가운데로 되돌리면(justify-content: center · justify-self: center) 첫 줄 또는 마지막 줄 첫 카드가 오른쪽으로 비켜나 실패한다.
 */
export function leftFill(g, at, fails) {
  let n = 0;
  if (g.layout !== 'scroll') {
    n += 1;
    if (Math.abs(g.firstLineInset ?? 99) > 2) fails.push(`카드 왼쪽부터: ${at} ${g.name} 첫 줄 ${g.lineCounts?.[0]}장의 첫 카드가 줄 왼쪽에서 ${g.firstLineInset}px 들어감(가운데 놓기 — 왼쪽부터 채움, posts/card-row.css · hub/events-card.css)`);
  }
  if ((g.lineCounts?.length ?? 0) >= 2) {
    n += 1;
    if (Math.abs(g.lastLineShift ?? 99) > 2) fails.push(`카드 줄 끝 카드: ${at} ${g.name} 마지막 줄 ${g.lineCounts.at(-1)}장의 첫 카드 왼쪽 끝이 첫 줄 첫 카드보다 ${g.lastLineShift}px 비켜남(줄 끝에 남은 카드도 왼쪽부터)`);
    if (Math.abs(g.lastLineWidthDelta ?? 99) > 2) fails.push(`카드 줄 끝 카드 폭: ${at} ${g.name} 마지막 줄 카드 폭이 첫 줄과 ${g.lastLineWidthDelta}px 다름(남은 카드를 늘리지 않음 — 같은 크기로 왼쪽부터)`);
  }
  return n;
}

/** 값 → 무리(서명이 같은 것끼리). 무리가 둘 이상이면 무리마다 예시 자리 셋을 적어 실패 글로 */
function oneLook(items, keys, label, fails) {
  const groups = new Map();
  for (const { where, value } of items) {
    const k = sig(value, keys);
    groups.set(k, [...(groups.get(k) ?? []), where]);
  }
  if (groups.size > 1) {
    const lines = [...groups].sort((a, b) => b[1].length - a[1].length).map(([k, ws]) => `    ${keys.map((x, i) => `${x}=${JSON.parse(k)[i]}`).join(' ')} ← ${ws.slice(0, 4).join(', ')}${ws.length > 4 ? ` 외 ${ws.length - 4}` : ''}`);
    fails.push(`${label}: 화면마다 다름(${groups.size}가지)\n${lines.join('\n')}`);
  }
}

/**
 * 짝이 되는 요소(화면 맞대 보기 2026-12-25): 같은 일을 하는 요소가 화면마다 따로 적은 CSS 로 그려져 값이 갈라지던 곳. 무리(label) 안 자리끼리 keys 값이 모두 같아야 한다.
 * at: [화면, 선택자] — 그 화면에서 보이는 첫 요소(숨긴 상자의 여백 · 글자를 견주는 무리는 hidden: true). 한 자리도 빠지면 실패(이름이 바뀌었으면 여기를 고친다).
 * want: 서로 같을 뿐 아니라 이 값이어야 함. 잰 값(same.e2e.mjs twinInPage):
 *   h 높이 · radius 둥글기 · fs 글자 · fw 굵기 · lh 줄 높이 · pad 안쪽 여백(위 왼쪽) · pt · pb 위 · 아래 여백 · x 왼쪽 끝 · gap 칸 사이 · below 다음 형제까지의 간격 ·
 *   topSpread 선택자에 걸린 요소들의 위 끝 차이
 * 의도된 차이는 무리에 넣지 않고 까닭을 적는다: 센터 과목 탭 색(남색 구역), 실적판 머리 간격 22 · 34(PR #96 규칙), 좌우로 나뉘는 머리(통합 학습 방식 · 예약 · 오시는 길 1024 이상),
 * 교습비 화면 아래 "← 송도센터로"(다른 화면의 줄은 "… 돌아가기" — '돌' 한 글자 때문에 첫 그리기 전에 글꼴 조각 33KB 를 더 받아 db-glyphs 가 막는다).
 */
export const twins = (eventId) => [
  { label: '과목 탭 단추', keys: ['h', 'fs', 'radius'], want: { h: 48 }, at: [['/', '#curriculum [role="tab"]'], ['/songdo/', '#roadmap [role="tab"]']] },
  { label: '과목 탭 폭', keys: ['w'], at: [['/', '#curriculum [role="tablist"]'], ['/songdo/', '#roadmap [role="tablist"]']] },
  { label: '과목 탭 머리 아래 간격', keys: ['below'], at: [['/', '.curri__head'], ['/songdo/', '.roadmap__head']] },
  { label: '과목 탭 안내 글 아래 간격', keys: ['below'], at: [['/', '.curri__lead'], ['/songdo/', '.roadmap__lead']] },
  { label: '고르기 칩', keys: ['h', 'fs', 'radius'], at: [['/notices/', '.plist__filter li:last-child > *'], ['/results/', '.scope__list li:last-child > *'], ['/privacy/', '.toc li:last-child > *']] },
  { label: '고르기 칩 사이', keys: ['gap'], at: [['/notices/', '.plist__filter ul'], ['/results/', '.scope__list'], ['/privacy/', '.toc ul']] },
  {
    label: '구역 머리 아래 간격',
    keys: ['below'],
    at: [['/', '.picker__head'], ['/', '.program__head'], ['/', '.care__head'], ['/', '.tracks__head'], ['/', '.process__title'], ['/songdo/', '.ccare__head']],
  },
  { label: '하위 화면 끝 여백', keys: ['pb'], at: [['/notices/', '.plist'], ['/events/', '.events--page'], ['/results/', '#results'], ['/songdo/tuition/', '#tuition'], ['/songdo/notices/231/', '.post'], [`/events/${eventId}/`, '.detail']] },
  { label: '글 · 일정 화면 위 여백', keys: ['pt'], at: [['/songdo/notices/231/', '.post'], [`/events/${eventId}/`, '.detail']] },
  {
    label: '글 · 일정 화면 왼쪽 끝',
    keys: ['x'],
    at: [
      ['/songdo/notices/231/', '.post__title'],
      ['/songdo/notices/231/', '.endrow'],
      ...['.detail__title', '.post-ev', '.endrow'].map((s) => [`/events/${eventId}/`, s]),
    ],
  },
  { label: '종류 · 분류 알약 굵기', keys: ['fw'], at: [['/songdo/notices/', '.pcard__category'], ['/songdo/notices/231/', '.post__category'], ['/songdo/notices/231/', '.post-ev__kind'], [`/events/${eventId}/`, '.post-ev__kind']] },
  { label: '카드 안 작은 머리말', keys: ['fs', 'fw'], at: [['/', '.care__label'], ['/', '.card__level'], ['/', '.extras__kind'], ['/songdo/', '.ccare__label']] },
  { label: '학습 관리 카드 제목', keys: ['fs', 'fw', 'lh'], at: [['/', '.care__title'], ['/songdo/', '.ccare__title']] },
  { label: '입학 절차 단계 제목 위 끝(한 줄로 놓일 때)', keys: ['topSpread'], want: { topSpread: 0 }, wide: true, at: [['/', '.process__list h3']] },
  { label: '입력 칸 둥글기', keys: ['radius'], hidden: true, at: [['/reserve/', '[name="student_name"]'], ['/songdo/notices/231/', '.copylink__input']] },
  { label: '불러오는 중 · 못 찾음 상자', keys: ['pad', 'fs', 'radius'], hidden: true, at: [['/songdo/notices/231/', '.post__state'], [`/events/${eventId}/`, '.detail__missing'], [`/events/${eventId}/`, '.detail__loading']] },
];

/**
 * @param {ReturnType<typeof twins>} list
 * @param {Record<string, Record<string, unknown> | null>} got 키 = `${화면} ${선택자}@${폭}`, 못 찾으면 null
 * @param {readonly number[]} widths
 */
export function checkTwins(list, got, widths) {
  const fails = [];
  let checks = 0;
  for (const width of widths) {
    for (const t of list) {
      if (t.wide && width < 1024) continue;
      checks += 1;
      const items = t.at.map(([p, sel]) => ({ where: `${p} ${sel}@${width}`, value: got[`${p} ${sel}@${width}`] }));
      const lost = items.filter((i) => !i.value);
      if (lost.length) {
        fails.push(`짝 요소를 못 찾음: ${t.label} ← ${lost.map((i) => i.where).join(', ')}(same-rules.mjs twins 를 고치세요)`);
        continue;
      }
      oneLook(items, t.keys, `${t.label} ${width}`, fails);
      for (const [k, want] of Object.entries(t.want ?? {})) for (const i of items) if (i.value[k] !== want) fails.push(`${t.label}: ${i.where} ${k}=${i.value[k]}(${want} 이어야 함)`);
    }
  }
  return { fails, checks };
}

/**
 * @param {{ pages: Record<string, { path: string, width: number, sections: any[], chips: any[] }>, chipSelect: Record<string, { selected: string|null, inView: boolean }[]>, single: Record<string, { card: number, list: number }>, empty: Record<string, string|null> }} v
 * @returns {{ fails: string[], checks: number }}
 */
/**
 * 같은 글자 행동 단추(화면 통일 점검 2026-12-19 가1 · A-2, 총괄 결정): 노란 주 단추는 두 벌 — 첫 화면(.hero 안) 56px · 16px, 본문 안 52px · 16px.
 * 목록 카드 안 [참석 예약](남색 44px · 14px)은 "카드 안 작은 단추"로 따로 두되 카드끼리는 같은 모양. 예약 행동 단추는 끝에 → 를 붙이지 않는다
 * (→ 는 다른 쪽으로 넘어가는 더 보기 단추에만). 굵기는 모두 700. 키: 단추 글자(→ 뺀 것)
 */
export const ACTION_LOOK = {
  '참석 예약': { hero: { h: 56, fs: 16 }, body: { h: 52, fs: 16 } },
  '진단 테스트 예약': { hero: { h: 56, fs: 16 }, body: { h: 52, fs: 16 } },
};

/**
 * @param {{ page: string, width: number, text: string, arrow: boolean, bg: string, h: number, fs: number, fw: number, where: 'hero' | 'body' | 'card' }[]} items
 * @returns {{ fails: string[], checks: number }}
 */
export function checkActions(items) {
  const fails = [];
  let checks = 0;
  const at = (a) => `${a.page}@${a.width} [${a.text}${a.arrow ? ' →' : ''}](${a.where} ${a.h}px · ${a.fs}px · ${a.fw} · ${a.bg})`;
  for (const [label, look] of Object.entries(ACTION_LOOK)) {
    const mine = items.filter((a) => a.text === label);
    checks += 1;
    if (!mine.length) {
      fails.push(`같은 글자 단추: [${label}] 를 한 곳도 못 찾음(same.e2e.mjs ACTION_PAGES 를 고치세요)`);
      continue;
    }
    for (const a of mine) {
      checks += 1;
      if (a.arrow) fails.push(`같은 글자 단추 화살표: ${at(a)} — 예약 행동 단추는 → 없음(→ 는 다른 쪽으로 가는 더 보기 단추만)`);
      if (a.fw !== 700) fails.push(`같은 글자 단추 굵기: ${at(a)} — 700 이어야 함`);
      const want = look[a.where];
      if (want && (Math.abs(a.h - want.h) > 1 || a.fs !== want.fs)) fails.push(`같은 글자 단추 크기: ${at(a)} — ${a.where === 'hero' ? '첫 화면 큰 단추' : '본문 안 단추'}는 ${want.h}px · ${want.fs}px(common/Button.astro)`);
    }
    const main = mine.filter((a) => a.where !== 'card');
    checks += 1;
    if (new Set(main.map((a) => a.bg)).size > 1) fails.push(`같은 글자 단추 바탕: [${label}] 첫 화면 · 본문 단추 바탕이 쪽마다 다름\n${main.map(at).join('\n')}`);
    const cards = mine.filter((a) => a.where === 'card');
    checks += 1;
    if (new Set(cards.map((a) => JSON.stringify([a.bg, a.h, a.fs]))).size > 1) fails.push(`카드 안 작은 단추: [${label}] 카드마다 모양이 다름\n${cards.map(at).join('\n')}`);
  }
  return { fails, checks };
}

/**
 * 통합 머리 메뉴 지금 쪽 표시(화면 통일 점검 D): 지금 주소와 같은 메뉴 링크(주소 앞부분이 같은 하위 쪽 포함)만 aria-current,
 * 센터 머리 구역 표시와 같은 금색(--c-accent) · 700. '#' 로 가는 메뉴(브랜드 소개 등)는 표시하지 않는다.
 * @param {Record<string, { path: string, links: { href: string, current: string | null, color: string, fw: number }[], accent: string }>} nav
 */
export function checkNavNow(nav) {
  const fails = [];
  let checks = 0;
  for (const [where, n] of Object.entries(nav)) {
    for (const l of n.links) {
      const own = !l.href.includes('#') && n.path.startsWith(l.href);
      checks += 1;
      if (own && !l.current) fails.push(`머리 메뉴 지금 쪽: ${where} "${l.href}" 에 aria-current 없음(common/SiteHeader.astro)`);
      if (!own && l.current) fails.push(`머리 메뉴 지금 쪽: ${where} 지금 쪽이 아닌 "${l.href}" 에 aria-current=${l.current}`);
      if (own && l.current && (l.color !== n.accent || l.fw !== 700)) fails.push(`머리 메뉴 지금 쪽 표시: ${where} "${l.href}" 색 ${l.color} · ${l.fw}(센터 머리와 같은 ${n.accent} · 700 — CenterHeader .center-header__chips)`);
    }
  }
  return { fails, checks };
}


/**
 * 휴대폰 글 목록(한 줄에 한 장): 요약이 없는 카드는 그 자리를 비워 두지 않아 짧다(사이트 채점 2026-12-27, PostCard).
 * 그래서 아래쪽 모양이 같은 카드끼리(요약이 없으면 제목 줄 수도 같은 것끼리) 높이가 같고, 제목으로 끝나는 카드는 제목 아래가 카드 안쪽 여백(22px + 테두리)뿐이어야 한다.
 */
export function phoneCards(g, where, fails) {
  const groups = new Map();
  let checks = 0;
  g.cardHeights.forEach((h, i) => {
    const kind = g.cardKinds[i];
    const n = g.titleLines[i];
    if (kind === 'title') {
      checks += 1;
      if (g.titleGaps[i] > 26) fails.push(`휴대폰 목록 카드 빈 자리: ${where} ${i + 1}번째 카드 제목 아래 ${g.titleGaps[i]}px(요약이 없으면 자리를 비워 두지 않음 — PostCard)`);
    }
    if (n > 2) return;
    const group = kind === 'summary' ? kind : `${kind} ${n}줄`;
    groups.set(group, [...(groups.get(group) ?? []), h]);
  });
  for (const [group, hs] of groups) {
    if (hs.length < 2) continue;
    checks += 1;
    if (Math.max(...hs) - Math.min(...hs) > 2) fails.push(`휴대폰 목록 카드 높이: ${where} 같은 모양(${group}) 카드 높이가 다름 ${[...new Set(hs)].join(' · ')}(PostCard · card-event.css)`);
  }
  return checks;
}

export function checkSame(v) {
  const fails = [];
  let checks = 0;
  const pages = Object.values(v.pages);
  for (const width of [...new Set(pages.map((p) => p.width))]) {
    const at = pages.filter((p) => p.width === width);
    const heads = [];
    const pageHeads = [];
    const kickers = [];
    const cards = [];
    const rows = [];
    for (const p of at) {
      for (const s of p.sections.filter((x) => x.shown)) {
        const key = `${p.path}#${s.id}`;
        if (s.head && !INTENDED.heads[key]) {
          const item = { where: `${key}@${width}`, value: s.head };
          if (s.head.tag === 'h2') heads.push(item);
          else pageHeads.push(item);
          if (s.head.kicker) kickers.push({ where: item.where, value: s.head.kicker, dark: Boolean(INTENDED.darkKicker[key]) });
          else if (!noKicker(key)) {
            checks += 1;
            fails.push(`작은 윗글 없음: ${key}@${width} — 범위 글자(src/lib/scope-label.ts · center.name)를 넣거나 INTENDED.noKicker 에 이유를 적으세요`);
          }
        }
        // 더 보기
        for (const m of s.more ?? []) {
          checks += 1;
          if (m.text !== MORE_TEXT && !INTENDED.more[m.text]) fails.push(`더 보기 글자: ${key}@${width} "${m.text}" — "${MORE_TEXT}" 로 쓰거나 INTENDED.more 에 이유를 적으세요`);
        }
        if (CARD_ROWS.includes(key)) {
          checks += 1;
          const mine = (s.more ?? []).filter((m) => m.text === MORE_TEXT);
          if (mine.length !== 1) fails.push(`카드 줄 더 보기: ${key}@${width} "${MORE_TEXT}" ${mine.length}개(1개여야 함)`);
          else {
            if (mine[0].where !== 'head-below' || mine[0].align !== 'center') fails.push(`카드 줄 더 보기 자리: ${key}@${width} ${mine[0].where}/${mine[0].align}(머리 아래 가운데여야 함)`);
            rows.push({ where: `${key}@${width}`, value: mine[0] });
          }
        }
        for (const g of CARD_ROWS.includes(key) ? (s.cards ?? []).filter((x) => ROW_COLUMNS_1440[x.name]) : []) {
          const at2 = `${key}@${width}`;
          if (width === 360 && g.name === 'ul.crow' && g.count >= 2) {
            checks += 1;
            if (Math.abs(g.cardRatio - CROW_360_RATIO) > 0.01) fails.push(`카드 줄 폭: ${at2} 카드 폭 ${g.cardRatio} × 줄 폭(${CROW_360_RATIO} 이어야 함 — posts/card-row.css)`);
          }
          if (width === 1440 && g.count >= ROW_COLUMNS_1440[g.name]) {
            checks += 1;
            if (g.lineCounts?.[0] !== ROW_COLUMNS_1440[g.name]) fails.push(`카드 줄 칸 수: ${at2} ${g.name} 첫 줄 ${g.lineCounts?.[0]}장(${ROW_COLUMNS_1440[g.name]}칸이어야 함)`);
          }
          if (width >= 1024) checks += leftFill(g, at2, fails);
          // 설명회 일정: 줄 안 카드끼리만 같으면 된다 — 긴 카드가 든 줄만 늘어나고, 한 칸(767 까지)이면 카드마다 제 내용만큼(빈자리를 없앰, 총괄 대조 2026-12-17 · 테스트 사이트 점검 2026-12-25, hub/events-card.css)
          const perLine = g.name === 'ul.events__list';
          for (const hs of perLine ? (g.lineHeights ?? []) : [(g.lineHeights ?? []).flat()]) {
            if (hs.length < 2) continue;
            if (width < 768 && g.name === 'ul.plist__list') continue; // 휴대폰 글 목록은 아래 phoneCards 가 본다
            checks += 1;
            if (Math.max(...hs) - Math.min(...hs) > 2) fails.push(`카드 줄 높이: ${at2} 같은 ${perLine ? '줄' : '목록'} 안 카드 높이가 다름 ${JSON.stringify(g.lineHeights)}(${perLine ? '같은 줄은 격자가 늘임 — hub/events-card.css' : '요약 · 제목 자리를 늘 잡음 — PostCard'})`);
          }
        }
        for (const g of (s.cards ?? []).filter((x) => x.name === 'ul.plist__list' && x.cardHeights)) {
          if (width < 768) {
            checks += phoneCards(g, `${key}@${width}`, fails);
            continue;
          }
          const hs = g.cardHeights.filter((_, i) => (g.titleLines?.[i] ?? 0) <= 2);
          if (hs.length >= 2) {
            checks += 1;
            if (Math.max(...hs) - Math.min(...hs) > 2) fails.push(`목록 카드 높이: ${key}@${width} 한 목록 안 카드 높이가 다름 ${[...new Set(hs)].join(' · ')}(신청 상태 칸은 카드 안 요약 자리 — posts/card-event.css)`);
          }
        }
        for (const g of s.cards ?? []) {
          if (g.cardCls === 'pcard__link') {
            cards.push({ where: `${key}@${width}`, value: { ...g, media: Math.round(g.media * 10) / 10 } });
            checks += 1;
            if (g.rowUneven) fails.push(`카드 높이: ${key}@${width} 같은 줄 카드 높이가 다름 ${JSON.stringify(g.rowHeights)}`);
          }
          if (g.count >= 2 && !g.stagger && !INTENDED.noStagger[g.name] && !INTENDED.noStagger[`${p.path} ${g.name}`] && !INTENDED.noStagger[`${key} ${g.name}`]) {
            checks += 1;
            fails.push(`움직임: ${key}@${width} ${g.name} 카드 ${g.count}장에 차례로 올라오는 움직임이 없음 — data-motion="stagger-list" 를 붙이거나 INTENDED.noStagger 에 이유를 적으세요`);
          }
        }
      }
    }
    checks += 6;
    oneLook(heads, ['fs', 'fw', 'ls', 'lh'], `구역 제목(h2) ${width}`, fails);
    oneLook(pageHeads, ['fs', 'fw', 'ls', 'lh'], `하위 페이지 제목(h1) ${width}`, fails);
    oneLook(kickers, ['fs', 'fw'], `작은 윗글(kicker) ${width}`, fails);
    oneLook(kickers, ['gap'], `작은 윗글 아래 끝 → 제목 위 끝 간격 ${width}`, fails);
    oneLook(kickers.filter((k) => !k.dark), ['color'], `작은 윗글(kicker) 색 ${width}`, fails);
    for (const group of KICKER_PAIRS) {
      checks += 1;
      const texts = group.map((key) => {
        const [path, id] = key.split('#');
        const page = at.find((p) => p.path === path);
        if (!page) return null; // 이 폭에서 열지 않은 화면
        const sec = page.sections.find((x) => x.id === id && x.shown);
        return { key, text: sec ? (sec.head?.kicker?.text ?? '(윗글 없음)') : '(구역 없음)' };
      }).filter(Boolean);
      if (new Set(texts.map((t) => t.text)).size > 1) fails.push(`짝 화면 윗글 다름 ${width}: ${texts.map((t) => `${t.key} "${t.text}"`).join(' · ')}`);
    }
    oneLook(rows, ['h', 'radius', 'fs', 'fw', 'border', 'bg', 'arrow'], `카드 줄 "전체 보기 →" 모양 ${width}`, fails);
    oneLook(cards, ['radius', 'border', 'shadow', 'media', 'pad', 'titleFs'], `글 카드 ${width}`, fails);
    const chips = at.flatMap((p) => p.chips.filter((c) => !Object.keys(INTENDED.chips).some((k) => c.name.includes(k))).map((c) => ({ where: `${p.path} ${c.name}@${width}`, value: c })));
    checks += 2;
    oneLook(chips.map((c) => ({ where: c.where, value: c.value.on })), ['h', 'radius', 'fs', 'fw', 'bg', 'color'], `고른 칩 ${width}`, fails);
    oneLook(chips.map((c) => ({ where: c.where, value: c.value.off })), ['h', 'radius', 'fs', 'fw', 'bg', 'color'], `칩 ${width}`, fails);
  }
  for (const [where, list] of Object.entries(v.chipSelect ?? {})) {
    for (const r of list) {
      checks += 1;
      if (!r.selected || !r.inView) fails.push(`칩 고른 표시: ${where} 360 에서 마지막 칩 "${r.selected}" 를 고른 뒤 화면 밖(줄을 옮겨 보이게 — src/lib/chip-row.ts)`);
    }
  }
  for (const [where, order] of Object.entries(v.boards ?? {})) {
    checks += 1;
    if (order !== '숫자 위') fails.push(`숫자판 차례: ${where} "${order ?? '숫자판 없음'}"(세 곳 모두 숫자 위 · 이름 아래 — common/results-board)`);
  }
  for (const [where, cards] of Object.entries(v.evRow ?? {})) {
    checks += 1;
    if (!cards || cards.length < 2) {
      fails.push(`설명회 신청 줄: ${where} [참석 예약] 단추 ${cards?.length ?? 0}개(긴 · 짧은 마감 카드 둘 이상을 봐야 함)`);
      continue;
    }
    const off = cards.filter((c) => !c.sameLine && !INTENDED.buttonBelow(where, c.text)).map((c) => `"${c.text}"`);
    const rights = [...new Set(cards.map((c) => c.right))];
    const low = cards.filter((c) => c.h < 44).map((c) => `"${c.text}" ${c.h}px`);
    if (off.length) fails.push(`설명회 신청 줄: ${where} [참석 예약] 단추가 문구 아랫줄로 내려감 ${off.join(' · ')}(단추는 언제나 오른쪽 같은 자리, 문구가 두 줄 — events-card.css · card-event.css)`);
    if (Math.max(...rights) - Math.min(...rights) > 1) fails.push(`설명회 신청 줄: ${where} 단추 오른쪽 끝 자리가 카드마다 다름 ${rights.join(' · ')}px`);
    // 글 아래로 내린 단추: 크기 · 아랫선 · 카드 아랫선이 옆 카드와 같다
    if (cards.some((c) => !c.sameLine))
      for (const [k, name] of [['w', '단추 폭'], ['foot', '단추 아랫선'], ['cardEnd', '카드 아랫선']]) {
        const got = cards.map((c) => c[k]);
        if (!(Math.max(...got) - Math.min(...got) <= 1)) fails.push(`설명회 신청 줄: ${where} ${name}이 카드마다 다름 ${got.join(' · ')}px`);
      }
    if (low.length) fails.push(`설명회 신청 줄: ${where} 단추 높이 44px 미만 ${low.join(' · ')}`);
    const cut = cards.filter((c) => c.clipped).map((c) => `"${c.text}"`);
    const over = cards.filter((c) => c.titleGap != null && c.titleGap < 8).map((c) => `"${c.text}" ${c.titleGap}px`);
    if (cut.length) fails.push(`설명회 신청 줄: ${where} 상태 글이 잘림(말줄임 없이 다 보여야 함 — card-event.css · events-card.css) ${cut.join(' · ')}`);
    // 끊긴 자리: 날짜 덩어리("12월 30일(수)") · "마감" 은 줄 경계에서 갈리지 않고, 시각 없는 마감의 "마감" 은 혼자 한 줄이 되지 않는다(#147 재작업 1)
    for (const c of cards.filter((x) => x.lines?.length)) {
      const shown = `"${c.lines.join(' / ')}"`;
      // 줄을 빈칸 없이 이어 찾는다 — 덩어리 안에서 끊겼으면 이어 붙인 글자("12월30일(수)" 등)가 어느 한 줄에도 없다
      const dates = c.lines.join('').match(/\d{1,2}월 ?\d{1,2}일\([월화수목금토일]\)/g) ?? [];
      if (dates.some((d) => !c.lines.some((l) => l.includes(d)))) fails.push(`설명회 신청 줄: ${where} 날짜 덩어리 안에서 끊김 ${shown}(src/lib/post-event.ts dayText — 월 · 일 · 요일은 묶고 "년" 뒤만 끊김)`);
      if (c.lines.some((l, i) => l.endsWith('마') && c.lines[i + 1]?.startsWith('감'))) fails.push(`설명회 신청 줄: ${where} "마감" 안에서 끊김 ${shown}`);
      if (c.lines.length > 1 && c.lines.at(-1) === '마감' && !/\d:\d\d/.test(c.text)) fails.push(`설명회 신청 줄: ${where} "마감" 두 글자만 한 줄에 남음 ${shown}(card-event.css 좁은 카드 단추 여백)`);
    }
    if (over.length) fails.push(`설명회 신청 줄: ${where} 공지 카드 상태 글이 제목과 8px 안으로 붙거나 겹침(좁은 카드는 요약 자리를 3줄 칸으로 — card-event.css) ${over.join(' · ')}`);
  }
  for (const [where, x] of Object.entries(v.lazy ?? {})) {
    checks += 1;
    const why = [];
    if (x.pending?.length) why.push(`보이는 조회 구역 안 읽힘 ${x.pending.join(' · ')}`);
    if (x.passed) for (const [id, l] of Object.entries(x.passed)) if (!l) why.push(`지나친 #${id} 안 읽힘(첫 화면 전에 가까이 왔던 것을 기억해야 함)`);
    if (x.atBottom?.length) why.push(`맨 아래 그 자리 구역 안 읽힘 ${x.atBottom.join(' · ')}`);
    if (x.left?.length) why.push(`위로 올라온 뒤에도 안 읽힘 ${x.left.join(' · ')}`);
    if (x.shift > 2) why.push(`늦게 바뀐 위 구역 때문에 보던 화면이 ${x.shift}px 튐`);
    if (x.loaded) {
      for (const [id, l] of Object.entries(x.loaded)) {
        if (!l) why.push(`#${id} ${x.deadline}ms 안에 조회 끝 표시 없음`);
        else if (l === 'ok') why.push(`#${id} 요청을 막았는데 ok`);
      }
      for (const id of Object.keys(x.before ?? {})) if (x.before[id] !== x.after?.[id]) why.push(`#${id} 빌드 때 카드 ${x.before[id]} → ${x.after?.[id]}(그대로 남아야 함)`);
    }
    if (why.length) fails.push(`늦게 읽는 구역: ${where} — ${why.join(', ')}(src/lib/lazy-data.ts whenNear)`);
  }
  // 카드 줄 구역을 768 · 1024 · 1280 · 1440 과 카드 1 · 2장 장면에서 연 값(same.e2e.mjs) — 왼쪽부터 채움
  for (const [where, groups] of Object.entries(v.leftFill ?? {})) {
    if (!groups.length) {
      checks += 1;
      fails.push(`카드 왼쪽부터: ${where} 카드 줄을 못 찾음(구역 · 목록 이름이 바뀌었으면 same.e2e.mjs LEFT_FILL 을 고치세요)`);
    }
    for (const g of groups) checks += leftFill(g, `${where} ${g.section}`, fails);
  }
  for (const [where, s] of Object.entries(v.single ?? {})) {
    checks += 1;
    if (Math.abs(s.card - s.list) > 2) fails.push(`카드 1장: ${where} 360 카드 폭 ${s.card} ≠ 줄 폭 ${s.list}(1장이면 폭을 채움 — posts/card-row.css)${s.loaded && s.loaded !== 'ok' ? `, 다시 조회 ${s.loaded}` : ''}`);
  }
  const looks = Object.entries(v.emptyLook ?? {});
  if (looks.length) {
    checks += 1;
    const width = (w) => w.split('@')[1];
    for (const w of [...new Set(looks.map(([k]) => width(k)))]) {
      oneLook(looks.filter(([k]) => width(k) === w).map(([where, value]) => ({ where, value })), ['align', 'fs', 'color', 'pad'], `빈 상자 ${w}`, fails);
    }
    for (const [where, b] of looks) if (b.align !== 'center') fails.push(`빈 상자 정렬: ${where} ${b.align}(가운데여야 함)`);
  }
  for (const [where, text] of Object.entries(v.filterEmpty ?? {})) {
    checks += 1;
    const want = `'${decodeURIComponent(where.split('category=')[1] ?? '')}' 분류의 글이 없습니다.`;
    if (text !== want) fails.push(`칩으로 걸러 0건: ${where} "${text}"("${want}" — 글이 아예 없을 때의 "준비 중입니다"와 일부러 다름, docs/03)`);
  }
  for (const [where, text] of Object.entries(v.empty ?? {})) {
    checks += 1;
    if (text !== '준비 중입니다') fails.push(`빈 상태: ${where} 글 0건 글자 "${text}"(목록은 "준비 중입니다" — docs/05)`);
  }
  // 예약 양식 칸 차례(세 입구 · 종류마다 같음, 설명회 참석은 센터가 설명회보다 앞 — 안내 "센터를 고르면 … 불러옵니다", docs/06 A)
  const orders = Object.entries(v.formOrder ?? {});
  for (const key of new Set(orders.map(([k]) => k.split(' ').slice(1).join(' ')))) {
    const same = orders.filter(([k]) => k.split(' ').slice(1).join(' ') === key);
    checks += 1;
    if (new Set(same.map(([, o]) => o)).size > 1) fails.push(`예약 양식 칸 차례가 입구마다 다름(${key}): ${same.map(([k, o]) => `${k.split(' ')[0]} ${o}`).join(' / ')}`);
  }
  for (const [k, o] of orders.filter(([k]) => k.includes(' event@'))) {
    const names = o.split(',');
    checks += 1;
    if (!(names.indexOf('center_id') >= 0 && names.indexOf('center_id') < names.indexOf('event_id'))) fails.push(`예약 양식 칸 차례: ${k} 설명회 칸이 센터 칸보다 앞(${o}) — 센터를 먼저 고르게(docs/06 A)`);
  }
  // 뽑은 값이 있을 때만(자가 시험의 작은 v 에는 없다)
  const acts = v.actions ? checkActions(v.actions) : { fails: [], checks: 0 };
  const navs = checkNavNow(v.navNow ?? {});
  const pairs = v.twins ? checkTwins(v.twins.list, v.twins.got, v.twins.widths) : { fails: [], checks: 0 };
  fails.push(...acts.fails, ...navs.fails, ...pairs.fails);
  checks += acts.checks + navs.checks + pairs.checks;
  return { fails, checks };
}
