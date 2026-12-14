// 화면끼리 같은 요소 검사(same-rules.mjs) 자가 시험: 같은 값이면 통과, 한 곳만 다르게 고치면 실패하는지
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSame } from './same-rules.mjs';

const head = (tag = 'h2', kicker = null) => ({ tag, fs: 30, fw: '700', ls: '-0.9px', lh: '39px', kicker });
const kicker = { text: '다섯 개 센터 통합', fs: 13, fw: '700', color: 'rgb(1, 2, 3)' };
const k = (text) => ({ ...kicker, text });
const more = { text: '전체 보기 →', where: 'head-below', align: 'center', h: 44, radius: 999, fs: 15, fw: '700', border: '1px x', bg: 'x', arrow: true };
const card = (name = 'ul.crow') => ({ name, cardCls: 'pcard__link', count: 3, radius: 16, border: '1px x', shadow: 'none', media: 1.5, pad: '16px', titleFs: 17, rowUneven: false, rowHeights: [400, 400, 400], stagger: true });
const chip = { h: 40, radius: 999, fs: 15, fw: '700', bg: 'x', color: 'y' };
const chips = [{ name: 'plist > ul', on: chip, off: { ...chip, bg: 'z' } }];

function sample() {
  const page = (p, width, sections) => ({ path: p, width, sections, chips: JSON.parse(JSON.stringify(chips)) });
  const pages = {};
  for (const w of [360, 1440]) {
    pages[`/@${w}`] = page('/', w, [
      { id: 'admission', shown: true, head: head('h2', kicker), more: [more], cards: [card()] },
      { id: 'events', shown: true, head: head('h2', kicker), more: [more], cards: [{ name: 'ul.events__list', count: 3, stagger: false }] },
      { id: 'reserve', shown: true, head: head('h2', k('다섯 개 센터')), more: [], cards: [] },
      { id: 'centers', shown: true, head: head('h2', k('다섯 개 센터')), more: [], cards: [] },
      { id: 'results', shown: true, head: head('h2', k('5개 센터 · 역대 누적')), more: [], cards: [] },
      { id: 'program', shown: true, head: head(), more: [], cards: [] },
    ]);
    pages[`/songdo/@${w}`] = page('/songdo/', w, [
      { id: 'stories', shown: true, head: head('h2', k('송도센터 소식')), more: [more], cards: [card()] },
      { id: 'notice', shown: true, head: head('h2', k('송도센터 · 통합')), more: [more], cards: [card()] },
      ...['roadmap', 'results', 'map', 'reserve'].map((id) => ({ id, shown: true, head: head('h2', id === 'roadmap' ? { ...k('송도센터'), color: 'rgb(9, 9, 9)' } : k('송도센터')), more: [], cards: [] })),
    ]);
    pages[`/notices/@${w}`] = page('/notices/', w, [{ id: 'page-head', shown: true, head: { ...head('h1', kicker), fs: 36 }, more: [], cards: [{ ...card('ul.plist__list'), stagger: false }] }]);
  }
  return {
    pages: JSON.parse(JSON.stringify(pages)), // 같은 객체를 나눠 쓰지 않게(한 곳만 고치는 시험)
    chipSelect: { '/notices/': [{ selected: '입시', inView: true }] },
    single: { '/songdo/#stories': { card: 320, list: 320 } },
    empty: { '/notices/': '준비 중입니다' },
  };
}

test('같은 값이면 통과', () => {
  const { fails, checks } = checkSame(sample());
  assert.deepEqual(fails, []);
  assert.ok(checks > 20);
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
  '카드 1장 폭 덜 참': (v) => (v.single['/songdo/#stories'].card = 250),
  '빈 상태 글자 다름': (v) => (v.empty['/notices/'] = '글이 없습니다'),
};
for (const [name, mutate] of Object.entries(cases)) {
  test(`한 곳만 다르면 실패: ${name}`, () => {
    const v = sample();
    mutate(v);
    assert.ok(checkSame(v).fails.length >= 1, name);
  });
}
