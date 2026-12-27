// 화면끼리 같은 요소 검사(same-rules.mjs) 자가 시험: 같은 값이면 통과, 한 곳만 다르게 고치면 실패하는지
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkActions, checkNavNow, checkSame, checkTwins, twins } from './same-rules.mjs';

const head = (tag = 'h2', kicker = null) => ({ tag, fs: 30, fw: '700', ls: '-0.9px', lh: '39px', kicker });
const kicker = { text: '다섯 개 센터 통합', fs: 13, fw: '700', color: 'rgb(1, 2, 3)', gap: 4 };
const k = (text) => ({ ...kicker, text });
const more = { text: '전체 보기 →', where: 'head-below', align: 'center', h: 44, radius: 999, fs: 15, fw: '700', border: '1px x', bg: 'x', arrow: true };
/** 카드 줄 배치: 360 넘기는 줄(78%), 1440 3칸 + 줄 끝에 남은 카드도 왼쪽부터(원장님 지시 2026-12-16) */
const left = { firstLineInset: 0, lastLineShift: 0, lastLineWidthDelta: 0 };
const lines = (w, n = 4) => (w === 360 ? { layout: 'scroll', cardRatio: 0.78, lineCounts: [n], lineHeights: [Array(n).fill(400)], lastLineOffset: 300, ...left } : { layout: 'wrap', cardRatio: 0.32, lineCounts: [3, 1], lineHeights: [[400, 400, 400], [400]], lastLineOffset: -440, ...left });
const card = (name = 'ul.crow', w = 360) => ({ name, cardCls: 'pcard__link', count: 4, radius: 16, border: '1px x', shadow: 'none', media: 1.5, pad: '16px', titleFs: 17, rowUneven: false, rowHeights: [400, 400, 400], stagger: true, ...lines(w) });
const events = (w) => ({ name: 'ul.events__list', count: 3, stagger: true, layout: 'wrap', ...(w === 360 ? { cardRatio: 1, lineCounts: [1, 1, 1], lineHeights: [[115], [115], [115]], lastLineOffset: 0, ...left } : { cardRatio: 0.5, lineCounts: [2, 1], lineHeights: [[115, 115], [115]], lastLineOffset: -313, ...left }) });
/** 글 목록: 휴대폰은 요약 없는 카드가 짧고, 그 위 폭은 모두 같은 높이 */
const plist = (w) => ({ cardKinds: ['summary', 'summary', 'title', 'title', 'event'], titleLines: [2, 2, 1, 1, 1], ...(w === 360 ? { cardHeights: [391, 391, 314, 314, 367], titleGaps: [76, 76, 23, 23, 76] } : { cardHeights: Array(5).fill(446), titleGaps: Array(5).fill(76) }) });
const chip = { h: 40, radius: 999, fs: 15, fw: '700', bg: 'x', color: 'y' };
const chips = [{ name: 'plist > ul', on: chip, off: { ...chip, bg: 'z' } }];

function sample() {
  const page = (p, width, sections) => ({ path: p, width, sections, chips: JSON.parse(JSON.stringify(chips)) });
  const pages = {};
  for (const w of [360, 1440]) {
    pages[`/@${w}`] = page('/', w, [
      { id: 'admission', shown: true, head: head('h2', kicker), more: [more], cards: [card('ul.crow', w)] },
      { id: 'events', shown: true, head: head('h2', kicker), more: [more], cards: [events(w)] },
      { id: 'reserve', shown: true, head: head('h2', k('다섯 개 센터')), more: [], cards: [] },
      { id: 'centers', shown: true, head: head('h2', k('다섯 개 센터')), more: [], cards: [] },
      { id: 'results', shown: true, head: head('h2', k('다섯 개 센터 · 역대 누적')), more: [], cards: [] },
      { id: 'program', shown: true, head: head(), more: [], cards: [] },
    ]);
    pages[`/songdo/@${w}`] = page('/songdo/', w, [
      { id: 'stories', shown: true, head: head('h2', k('송도센터 소식')), more: [more], cards: [card('ul.crow', w)] },
      { id: 'notice', shown: true, head: head('h2', k('송도센터 · 통합')), more: [more], cards: [card('ul.crow', w)] },
      { id: 'results', shown: true, head: head('h2', k('송도센터 · 역대 누적')), more: [], cards: [] },
      ...['roadmap', 'map', 'reserve'].map((id) => ({ id, shown: true, head: head('h2', id === 'roadmap' ? { ...k('송도센터'), color: 'rgb(9, 9, 9)' } : k('송도센터')), more: [], cards: [] })),
    ]);
    pages[`/notices/@${w}`] = page('/notices/', w, [{ id: 'page-head', shown: true, head: { ...head('h1', kicker), fs: 36 }, more: [], cards: [{ ...card('ul.plist__list'), stagger: false, ...plist(w) }] }]);
  }
  return {
    pages: JSON.parse(JSON.stringify(pages)), // 같은 객체를 나눠 쓰지 않게(한 곳만 고치는 시험)
    chipSelect: { '/notices/': [{ selected: '입시', inView: true }] },
    single: { '/songdo/#stories': { card: 320, list: 320 } },
    // 카드 줄 왼쪽부터(768 넘기지 않는 줄 · 1024 3 + 2 · 1280 2 + 1 · 3 + 1)
    leftFill: {
      '/ 기본(설명회 3 · 입시정보 4)@1280': [
        { section: '#events', name: 'ul.events__list', layout: 'wrap', lineCounts: [2, 1], ...left },
        { section: '#admission', name: 'ul.crow', layout: 'wrap', lineCounts: [3, 1], ...left },
      ],
      '/ 설명회 1 · 입시정보 2@768': [
        { section: '#events', name: 'ul.events__list', layout: 'wrap', lineCounts: [1], ...left },
        { section: '#admission', name: 'ul.crow', layout: 'scroll-fits', lineCounts: [2], ...left },
      ],
      '/songdo/ 이야기 5 · 공지 1@1024': [
        { section: '#stories', name: 'ul.crow', layout: 'wrap', lineCounts: [3, 2], ...left },
        { section: '#notice', name: 'ul.crow', layout: 'wrap', lineCounts: [1], ...left },
      ],
      '/songdo/ 이야기 1 · 공지 2@768': [
        { section: '#stories', name: 'ul.crow', layout: 'scroll-fits', lineCounts: [1], ...left },
        { section: '#notice', name: 'ul.crow', layout: 'scroll-fits', lineCounts: [2], ...left },
      ],
      // 넘치는 줄(가로 스크롤)은 첫 줄 왼쪽을 보지 않는다(넘기면 움직이므로)
      '/songdo/ 기본@768': [{ section: '#stories', name: 'ul.crow', layout: 'scroll', lineCounts: [6], ...left, firstLineInset: -300 }],
    },
    empty: { '/notices/': '준비 중입니다' },
    emptyLook: {
      '/notices/ p.plist__status@360': { align: 'center', fs: '15px', color: 'x', pad: '24px 16px' },
      '/songdo/ p.crow-empty@360': { align: 'center', fs: '15px', color: 'x', pad: '24px 16px' },
    },
    filterEmpty: { '/admission/?category=과학고': "'과학고' 분류의 글이 없습니다." },
    boards: { '/@360': '숫자 위', '/songdo/@360': '숫자 위', '/results/@360': '숫자 위' },
    evRow: {
      '/events/@320': [
        { text: '신청 받는 중 · 12월 30일(수) 10:30 마감', right: 18, sameLine: true, h: 44, lines: ['신청 받는 중 ·', '12월 30일(수)', '10:30 마감'] },
        { text: '신청 받는 중 · 7월 9일(목) 마감', right: 18, sameLine: true, h: 44, lines: ['신청 받는 중 ·', '7월 9일(목) 마감'] },
      ],
      // 320 은 해 없는 두 자리 날짜도 단추 옆에 들지 않는다(총괄 결정 2026-12-28)
      '/songdo/@320': [
        { text: '신청 받는 중 · 12월 29일(화) 마감', right: 18, sameLine: false, h: 44, w: 77, cardEnd: 500, foot: 21, lines: ['신청 받는 중 ·', '12월 29일(화) 마감'] },
        { text: '신청 받는 중 · 7월 9일(목) 마감', right: 18, sameLine: true, h: 44, w: 77, cardEnd: 500, foot: 21, lines: ['신청 받는 중 ·', '7월 9일(목) 마감'] },
      ],
      '/songdo/@320 해 넘김': [
        { text: '신청 받는 중 · 2099년 12월 30일(수) 마감', right: 18, sameLine: false, h: 44, w: 77, cardEnd: 500, foot: 21, lines: ['신청 받는 중 ·', '2099년 12월 30일(수) 마감'] },
        { text: '신청 받는 중 · 2099년 12월 29일(화) 10:30 마감', right: 18, sameLine: false, h: 44, w: 77, cardEnd: 500, foot: 21, lines: ['신청 받는 중 ·', '2099년 12월 29일(화)', '10:30 마감'] },
      ],
    },
    lazy: {
      '#구역 열기 /#events@360': { pending: [] },
      '천천히 지나간 구역 /songdo/@360': { passed: { stories: 'ok', notice: 'ok' } },
      '한 번에 뛰기 /@360': { atBottom: [], shift: 0, skelInView: [], left: [] },
      '요청 막힘 /songdo/@360': { loaded: { results: 'error', stories: 'error', notice: 'error' }, before: { stories: 6, notice: 3 }, after: { stories: 6, notice: 3 }, deadline: 20000 },
    },
    formOrder: Object.fromEntries(
      ['/', '/songdo/', '/reserve/'].flatMap((p) => [
        [`${p} test@360`, 'kind,center_id,subject,student_name,school,grade,parent_phone,preferred_date,preferred_time,interest,privacy_agreed'],
        [`${p} event@360`, 'kind,center_id,subject,event_id,student_name,school,grade,parent_phone,privacy_agreed'],
      ]),
    ),
  };
}

test('같은 값이면 통과', () => {
  const { fails, checks } = checkSame(sample());
  assert.deepEqual(fails, []);
  assert.ok(checks > 20);
});

test('설명회 일정 1440: 줄끼리 높이가 달라도(긴 제목 줄만 늘어남) 통과', () => {
  const v = sample();
  v.pages['/@1440'].sections[1].cards[0].lineHeights = [[250, 250], [206]];
  assert.deepEqual(checkSame(v).fails, []);
});

test('설명회 일정 360(한 칸): 카드마다 높이가 달라도(제 내용만큼) 통과, 1440 은 같은 줄이 다르면 실패', () => {
  const v = sample();
  v.pages['/@360'].sections[1].cards[0].lineHeights = [[250], [167], [206]];
  assert.deepEqual(checkSame(v).fails, []);
  v.pages['/@1440'].sections[1].cards[0].lineHeights = [[250, 206], [206]];
  assert.equal(checkSame(v).fails.length, 1);
});

test('센터 메인 일정 한 줄(6-1): 건수 없는 글자는 INTENDED.more 로 통과, 건수가 붙은 옛 글자 · 다른 글자는 실패', () => {
  const line = (text) => ({ ...more, text, where: 'middle', align: 'center' });
  const v = sample();
  v.pages['/songdo/@360'].sections[2].more = [line('신청 받는 설명회·간담회·행사 보기→')];
  v.pages['/songdo/@1440'].sections[2].more = [line('신청 받는 설명회·간담회·행사 보기→')];
  assert.deepEqual(checkSame(v).fails, []);
  v.pages['/songdo/@1440'].sections[2].more = [line('신청 받는 설명회·간담회·행사 12건 보기→')];
  assert.equal(checkSame(v).fails.length, 1);
});

const cases = {
  '구역 제목 크기 한 곳만 다름': (v) => (v.pages['/songdo/@360'].sections[1].head.fs = 28),
  '작은 윗글 색 한 곳만 다름': (v) => (v.pages['/songdo/@1440'].sections[0].head.kicker.color = 'red'),
  '작은 윗글 크기 한 곳만 다름(남색 구역 포함)': (v) => (v.pages['/songdo/@360'].sections[2].head.kicker.fs = 14),
  '작은 윗글 빠짐': (v) => (v.pages['/@360'].sections[1].head.kicker = null),
  '짝 화면 윗글 글자 다름': (v) => (v.pages['/@1440'].sections[2].head.kicker.text = '네 개 센터'),
  '짝 화면 구역 없음': (v) => (v.pages['/songdo/@360'].sections = v.pages['/songdo/@360'].sections.filter((s) => s.id !== 'map')),
  '카드 줄 더 보기가 구역 끝': (v) => (v.pages['/@360'].sections[0].more[0].where = 'section-end'),
  '카드 줄 더 보기 글자 다름': (v) => (v.pages['/@360'].sections[1].more[0].text = '설명회 더 보기 →'),
  '카드 줄 더 보기 높이 다름': (v) => (v.pages['/songdo/@1440'].sections[1].more[0].h = 36),
  '글 카드 둥글기 다름': (v) => (v.pages['/notices/@360'].sections[0].cards[0].radius = 12),
  '같은 줄 카드 높이 다름': (v) => (v.pages['/@1440'].sections[0].cards[0].rowUneven = true),
  '카드 줄 움직임 빠짐': (v) => (v.pages['/songdo/@360'].sections[0].cards[0].stagger = false),
  '이유 없는 무움직임 목록': (v) => (v.pages['/notices/@360'].sections[0].cards[0].name = 'ul.new__list'),
  '칩 글자 크기 다름': (v) => (v.pages['/notices/@360'].chips[0].off.fs = 14),
  '고른 칩 화면 밖': (v) => (v.chipSelect['/notices/'][0].inView = false),
  // 채점 #138 막는 것 3 — 막는 것 1 · 2 와 총괄 4 를 놓치지 않는지
  '카드 줄 끝 남은 카드가 가운데(1440)': (v) => (v.pages['/@1440'].sections[0].cards[0].lastLineShift = 440),
  '카드 줄 1 · 2장이 가운데(1440 첫 줄 들어감)': (v) => (v.pages['/songdo/@1440'].sections[0].cards[0].firstLineInset = 220),
  '카드 줄 끝 남은 카드가 줄 너비로 늘어남': (v) => (v.pages['/@1440'].sections[0].cards[0].lastLineWidthDelta = 880),
  '왼쪽부터: 1024 이야기 5장 마지막 줄 가운데': (v) => (v.leftFill['/songdo/ 이야기 5 · 공지 1@1024'][0].lastLineShift = 160),
  '왼쪽부터: 768 설명회 1건 가운데': (v) => (v.leftFill['/ 설명회 1 · 입시정보 2@768'][0].firstLineInset = 175),
  '왼쪽부터: 768 넘기지 않는 2장 줄 가운데': (v) => (v.leftFill['/songdo/ 이야기 1 · 공지 2@768'][1].firstLineInset = 60),
  '왼쪽부터: 카드 줄을 못 찾음': (v) => (v.leftFill['/ 기본(설명회 3 · 입시정보 4)@1280'] = []),
  '카드 줄 1440 칸 수 다름': (v) => (v.pages['/songdo/@1440'].sections[0].cards[0].lineCounts = [2, 2]),
  '카드 줄 360 카드 폭 비율 다름': (v) => (v.pages['/songdo/@360'].sections[1].cards[0].cardRatio = 0.85),
  '같은 목록 안 줄끼리 카드 높이 다름': (v) => (v.pages['/songdo/@1440'].sections[0].cards[0].lineHeights = [[444, 444, 444], [391]]),
  '설명회 같은 줄 안 카드 높이 다름(1440)': (v) => (v.pages['/@1440'].sections[1].cards[0].lineHeights = [[206, 250], [206]]),
  '설명회 줄 끝 카드가 가운데': (v) => (v.pages['/@1440'].sections[1].cards[0].lastLineShift = 313),
  '작은 윗글 → 제목 간격 한 곳만 다름(360)': (v) => (v.pages['/@360'].sections[1].head.kicker.gap = 16),
  '글 목록 카드 높이 다름(신청 상태 칸)': (v) => Object.assign(v.pages['/notices/@1440'].sections[0].cards[0], { cardHeights: [446, 519, 446], titleLines: [2, 2, 2] }),
  '휴대폰 목록: 요약 있는 카드끼리 높이 다름': (v) => (v.pages['/notices/@360'].sections[0].cards[0].cardHeights = [391, 420, 314, 314, 367]),
  '휴대폰 목록: 요약 없는 카드끼리 높이 다름': (v) => (v.pages['/notices/@360'].sections[0].cards[0].cardHeights = [391, 391, 314, 340, 367]),
  '휴대폰 목록: 요약 없는 카드 제목 아래가 빔': (v) => (v.pages['/notices/@360'].sections[0].cards[0].titleGaps = [76, 76, 76, 23, 76]),
  '통합 설명회 일정 차례 움직임 빠짐': (v) => (v.pages['/@360'].sections[1].cards[0].stagger = false),
  '숫자판 한 곳만 이름 위(/results/)': (v) => (v.boards['/results/@360'] = '이름 위'),
  '빈 상자 한 곳만 왼쪽': (v) => (v.emptyLook['/notices/ p.plist__status@360'].align = 'start'),
  '설명회 단추가 긴 문구 카드만 아랫줄': (v) => Object.assign(v.evRow['/events/@320'][0], { sameLine: false, right: 214 }),
  '설명회 단추 높이 44 미만': (v) => (v.evRow['/events/@320'][1].h = 40),
  '설명회 상태 글 말줄임': (v) => (v.evRow['/events/@320'][0].clipped = true),
  '공지 카드 상태 글이 제목과 겹침': (v) => (v.evRow['/events/@320'][0].titleGap = -3),
  '날짜 덩어리 괄호 안에서 끊김': (v) => (v.evRow['/events/@320'][0].lines = ['신청 받는 중 · 2099년 12월 30일(', '수) 마감']),
  '날짜 덩어리 월 · 일 사이에서 끊김': (v) => (v.evRow['/events/@320'][0].lines = ['신청 받는 중 · 2099년 12월', '30일(수) 10:30 마감']),
  '"마/감" 으로 끊김': (v) => (v.evRow['/events/@320'][1].lines = ['신청 받는 중 · 7월 9일(목) 마', '감']),
  '"마감" 만 한 줄에 남음': (v) => (v.evRow['/events/@320'][1].lines = ['신청 받는 중 ·', '7월 9일(목)', '마감']),
  '센터 첫 화면 해 넘김 카드도 "마감" 혼자는 안 됨': (v) => (v.evRow['/songdo/@320 해 넘김'][0].lines = ['신청 받는 중 ·', '2099년 12월 30일(수)', '마감']),
  '해가 같은 마감 카드의 단추가 아랫줄(센터 첫 화면)': (v) => {
    const [a, b] = v.evRow['/songdo/@320 해 넘김'];
    v.evRow['/songdo/@360 해 넘김'] = [{ ...a, text: '신청 받는 중 · 12월 30일(수) 마감' }, b];
  },
  '해 넘김 카드 단추가 아랫줄(센터 첫 화면 밖)': (v) => (v.evRow['/songdo/notices/@320 해 넘김'] = v.evRow['/songdo/@320 해 넘김']),
  '해 넘김 카드 단추가 아랫줄(PC)': (v) => (v.evRow['/songdo/@1440 해 넘김'] = v.evRow['/songdo/@320 해 넘김']),
  '내린 단추 폭이 옆 카드와 다름': (v) => (v.evRow['/songdo/@320 해 넘김'][0].w = 73),
  '내린 단추 아랫선이 옆 카드와 다름': (v) => (v.evRow['/songdo/@320 해 넘김'][0].foot = 40),
  '내린 카드 아랫선이 옆 카드와 다름': (v) => (v.evRow['/songdo/@320 해 넘김'][0].cardEnd = 512),
  '설명회 단추 카드 하나뿐(긴 · 짧은 비교 못 함)': (v) => v.evRow['/events/@320'].pop(),
  '#구역으로 열었는데 안 읽힘': (v) => (v.lazy['#구역 열기 /#events@360'].pending = ['events']),
  '천천히 지나친 구역 안 읽힘(예전 whenNear)': (v) => (v.lazy['천천히 지나간 구역 /songdo/@360'].passed.notice = null),
  '한 번에 뛴 뒤 위로 올라와도 안 읽힘': (v) => (v.lazy['한 번에 뛰기 /@360'].left = ['events']),
  '늦게 바뀐 위 구역 때문에 화면이 튐': (v) => (v.lazy['한 번에 뛰기 /@360'].shift = 40),
  '요청 막힘인데 시간 안에 표시 없음': (v) => (v.lazy['요청 막힘 /songdo/@360'].loaded.notice = null),
  '요청 막힘인데 빌드 때 카드가 사라짐': (v) => (v.lazy['요청 막힘 /songdo/@360'].after.stories = 0),
  '칩으로 걸러 0건인데 준비 중입니다': (v) => (v.filterEmpty['/admission/?category=과학고'] = '준비 중입니다'),
  '카드 1장 폭 덜 참': (v) => (v.single['/songdo/#stories'].card = 250),
  '빈 상태 글자 다름': (v) => (v.empty['/notices/'] = '글이 없습니다'),
  '예약 양식 칸 차례가 한 입구만 다름': (v) => (v.formOrder['/songdo/ test@360'] = 'kind,subject,center_id,student_name,school,grade,parent_phone,preferred_date,preferred_time,interest,privacy_agreed'),
  '설명회 참석에서 설명회 칸이 센터 칸 위(세 입구 모두)': (v) => {
    for (const p of ['/', '/songdo/', '/reserve/']) v.formOrder[`${p} event@360`] = 'kind,event_id,center_id,subject,student_name,school,grade,parent_phone,privacy_agreed';
  },
};
for (const [name, mutate] of Object.entries(cases)) {
  test(`한 곳만 다르면 실패: ${name}`, () => {
    const v = sample();
    mutate(v);
    assert.ok(checkSame(v).fails.length >= 1, name);
  });
}

// 같은 글자 행동 단추(화면 통일 가1 · A-2): 첫 화면 56/16 · 본문 52/16 · 카드끼리 같음 · 화살표 없음 · 바탕 같음
const act = (o) => ({ page: '/', width: 360, text: '참석 예약', arrow: false, bg: 'gold', h: 52, fs: 16, fw: 700, where: 'body', ...o });
const actsOk = () => [
  act({ where: 'hero', h: 56 }),
  act({ page: '/events/x/' }),
  act({ page: '/songdo/notices/231/' }),
  act({ page: '/events/', where: 'card', h: 44, fs: 14, bg: 'navy' }),
  act({ page: '/songdo/notices/', where: 'card', h: 44, fs: 14, bg: 'navy' }),
  act({ text: '진단 테스트 예약', where: 'hero', h: 56 }),
  act({ text: '진단 테스트 예약', page: '/admission/302/' }),
];
test('같은 글자 단추: 같은 규칙이면 통과, 화살표 · 크기 · 바탕 · 카드끼리 다름은 실패', () => {
  assert.deepEqual(checkActions(actsOk()).fails, []);
  const bad = (i, o, re) => {
    const xs = actsOk();
    xs[i] = { ...xs[i], ...o };
    assert.match(checkActions(xs).fails.join('\n'), re);
  };
  bad(2, { arrow: true }, /화살표/);
  bad(1, { fs: 15 }, /크기/);
  bad(0, { h: 52 }, /크기/);
  bad(6, { h: 56 }, /크기/);
  bad(1, { bg: 'navy' }, /바탕/);
  bad(4, { h: 52 }, /카드 안 작은 단추/);
  bad(5, { fw: 600 }, /굵기/);
  assert.match(checkActions(actsOk().filter((a) => a.text !== '진단 테스트 예약')).fails.join('\n'), /못 찾음/);
});

test('머리 메뉴 지금 쪽: 같은 주소 · 하위 쪽 링크만 aria-current + 금색 700', () => {
  const links = (cur) => ['/#brand', '/results/', '/admission/', '/events/'].map((href) => ({ href, current: href === cur ? 'page' : null, color: href === cur ? 'gold' : 'ink', fw: href === cur ? 700 : 500 }));
  const nav = { '/results/@1440': { path: '/results/', links: links('/results/'), accent: 'gold' }, '/@1440': { path: '/', links: links(null), accent: 'gold' } };
  assert.deepEqual(checkNavNow(nav).fails, []);
  assert.match(checkNavNow({ x: { path: '/events/abc/', links: links(null), accent: 'gold' } }).fails.join(), /aria-current 없음/);
  assert.match(checkNavNow({ x: { path: '/', links: links('/results/'), accent: 'gold' } }).fails.join(), /아닌/);
  const dull = links('/results/').map((l) => (l.current ? { ...l, color: 'ink' } : l));
  assert.match(checkNavNow({ x: { path: '/results/', links: dull, accent: 'gold' } }).fails.join(), /표시/);
});

// 짝이 되는 요소(twins, 화면 맞대 보기 2026-12-25)
const TWINS = [
  { label: '탭', keys: ['h', 'fs'], want: { h: 48 }, at: [['/', '.a'], ['/songdo/', '.b']] },
  { label: '단계', keys: ['topSpread'], want: { topSpread: 0 }, wide: true, at: [['/', '.c']] },
];
const twinValues = () => {
  const got = {};
  for (const w of [360, 1440]) {
    got[`/ .a@${w}`] = { h: 48, fs: 15 };
    got[`/songdo/ .b@${w}`] = { h: 48, fs: 15 };
    got[`/ .c@${w}`] = { topSpread: w === 360 ? 300 : 0 };
  }
  return got;
};

test('짝 요소: 같으면 통과(세로로 쌓이는 360 의 단계 위 끝은 보지 않음), 자리마다 견주는 값이 있다', () => {
  assert.deepEqual(checkTwins(TWINS, twinValues(), [360, 1440]), { fails: [], checks: 3 });
  for (const t of twins('e1')) {
    assert.ok(t.keys.length && t.at.length, t.label);
    assert.ok(t.at.length > 1 || t.want, `${t.label}: 한 자리뿐이면 want 가 있어야 견줄 것이 있다`);
  }
});

for (const [name, spoil, re] of [
  ['한쪽 글자만 다름', (g) => (g['/songdo/ .b@360'].fs = 14), /탭 360: 화면마다 다름/],
  ['둘이 같아도 정한 값이 아님', (g) => (g['/ .a@1440'].h = g['/songdo/ .b@1440'].h = 44), /탭: .* h=44\(48/],
  ['단계 위 끝이 어긋남', (g) => (g['/ .c@1440'].topSpread = 8), /단계: .* topSpread=8/],
  ['자리를 못 찾음', (g) => (g['/songdo/ .b@360'] = null), /짝 요소를 못 찾음: 탭 ← \/songdo\/ \.b@360/],
]) {
  test(`짝 요소: ${name} → 실패`, () => {
    const got = twinValues();
    spoil(got);
    assert.match(checkTwins(TWINS, got, [360, 1440]).fails.join('\n'), re);
  });
}
