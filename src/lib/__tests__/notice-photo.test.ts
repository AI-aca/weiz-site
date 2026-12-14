/**
 * 공지 · 입시정보 기본 사진 고르기(src/lib/notice-photo.ts, 원장님 결정 2026-12-14) 시험.
 * 실행: node --test src/lib/__tests__/notice-photo.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PHOTO_KINDS, PHOTO_WORDS, photoIndex, photoKindByWords, photoKindOf, photoOrder, photoSeq, type PhotoOrderPost } from '../notice-photo.ts';

const visuals = JSON.parse(readFileSync(new URL('../../data/visuals.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../data/image-manifest.json', import.meta.url), 'utf8'));

test('낱말 목록은 닫힌 목록: 종류 · 낱말 · 차례가 정한 그대로', () => {
  assert.deepEqual(
    PHOTO_WORDS.map(([k, w]) => [k, [...w]]),
    [
      ['briefing', ['설명회']],
      ['meeting', ['간담회']],
      ['newsletter', ['소식지']],
      ['class', ['개강', '개설', '시간표', '특강']],
      ['event', ['행사', '캠프']],
      ['admission', ['입시', '전형', '원서', '영재학교', '과학고', '합격']],
    ],
  );
});

test('일반 공지: 제목 → 요약 차례로 낱말을 찾고, 없으면 general', () => {
  const g = (title: string, summary: string | null = null) => photoKindOf({ type: 'notice', template: null, title, summary });
  assert.equal(g('[가짜] 겨울방학 설명회 일정'), 'briefing');
  assert.equal(g('[가짜] 학부모 간담회'), 'meeting');
  assert.equal(g('[가짜] 12월 소식지'), 'newsletter');
  assert.equal(g('[가짜] 1월 개강 안내'), 'class');
  assert.equal(g('[가짜] 새 반 개설'), 'class');
  assert.equal(g('[가짜] 겨울 시간표'), 'class');
  assert.equal(g('[가짜] 송년 행사'), 'event');
  assert.equal(g('[가짜] 방학 특강'), 'class');
  assert.equal(g('[가짜] 과학 캠프'), 'event');
  assert.equal(g('[가짜] 영재학교 입시 일정'), 'admission');
  assert.equal(g('[가짜] 전형 안내'), 'admission');
  assert.equal(g('[가짜] 원서 접수'), 'admission');
  assert.equal(g('[가짜] 휴원 안내'), 'general');
  // 제목에 없으면 요약에서(본문은 보지 않는다 — 목록 조회에 본문이 없다)
  assert.equal(g('[가짜] 알려 드립니다', '[가짜] 다음 주 설명회가 있습니다'), 'briefing');
  // 제목이 요약보다 먼저
  assert.equal(g('[가짜] 방학 특강', '[가짜] 설명회도 엽니다'), 'class');
  // 같은 글자 안에서는 목록 차례(설명회가 입시보다 먼저)
  assert.equal(g('[가짜] 입시 설명회'), 'briefing');
  assert.equal(photoKindByWords(null), null);
  assert.equal(photoKindByWords(''), null);
});

test('틀 · 짝 일정 종류가 낱말보다 먼저: 종류 사진. 입시정보는 admission, 센터 이야기는 null', () => {
  const n = (template: string | null, title: string, ev?: string | null) =>
    photoKindOf({ type: 'notice', template: template as never, title, summary: null }, ev);
  assert.equal(n('event_notice', '[가짜] 입시 안내', 'briefing'), 'briefing');
  assert.equal(n('event_notice', '[가짜] 입시 안내', 'meeting'), 'meeting');
  assert.equal(n('event_notice', '[가짜] 설명회', 'other'), 'event');
  assert.equal(n('event_notice', '[가짜] 설명회'), 'event', '짝 일정을 모르면 행사');
  assert.equal(n('newsletter', '[가짜] 설명회 소식'), 'newsletter');
  assert.equal(n('class_open', '[가짜] 간담회'), 'class');
  assert.equal(n('general_notice', '[가짜] 간담회'), 'meeting', '일반 공지 틀은 낱말로');
  assert.equal(photoKindOf({ type: 'admission', template: 'admission_info', title: '[가짜] 설명회' }), 'admission');
  assert.equal(photoKindOf({ type: 'story', template: null, title: '[가짜] 설명회' }), null);
});

// 채점 #135 B 낱말 표본 12개(제목만, 틀 없음) — 기대값은 채점서 표에서 영재학교 · 과학고 → admission 으로 고친 것.
// 겨울방학 일정 알림은 요약에 "특강"이 있으면 class(가짜 글 209 와 같은 꼴).
test('채점 #135 낱말 표본 12개 + 요약 특강', () => {
  const g = (title: string, summary: string | null = null) => photoKindOf({ type: 'notice', template: null, title, summary });
  const samples: [string, string][] = [
    ['겨울방학 입시 설명회 안내', 'briefing'],
    ['중등 학부모 간담회', 'meeting'],
    ['1월 개강 예정 반', 'class'],
    ['12월 소식지', 'newsletter'],
    ['겨울방학 일정 알림', 'general'],
    ['설 연휴 휴원 안내', 'general'],
    ['2027 입시 일정 정리', 'admission'],
    ['영재학교 지원 준비', 'admission'],
    ['과학고 합격을 축하합니다', 'admission'],
    ['송년 행사 사진', 'event'],
    ['신입생 모집', 'general'],
    ['알려 드립니다', 'general'],
  ];
  for (const [title, want] of samples) assert.equal(g(title), want, title);
  assert.equal(g('겨울방학 일정 알림', '겨울방학 특강 일정을 알려 드립니다.'), 'class');
  assert.equal(g('[가짜] 겨울방학 일정 알림', '[가짜] 겨울방학 특강 일정을 알려 드립니다.'), 'class', '가짜 글 209');
});

test('몇째 사진: 글 번호 % 장수 — 같은 글은 늘 같고, 이어진 번호 셋은 모두 다르다', () => {
  assert.equal(photoIndex(9, 3), 0);
  assert.equal(photoIndex(10, 3), 1);
  assert.equal(photoIndex(11, 3), 2);
  assert.equal(photoIndex(10, 3), photoIndex(10, 3));
  for (let id = 1; id < 30; id += 1) assert.equal(new Set([id, id + 1, id + 2].map((n) => photoIndex(n, 3))).size, 3);
  // 같은 짝 · 홀 글끼리 이어져도(232 · 234, 칩으로 거른 목록) 다른 사진
  assert.notEqual(photoIndex(232, 3), photoIndex(234, 3));
  assert.equal(photoIndex(undefined, 3), 0);
  assert.equal(photoIndex(1.5, 3), 0);
  assert.equal(photoIndex(-4, 3), 1);
  assert.equal(photoIndex(5, 0), 0);
});

// images.ts postDefaultImage 와 같은 고르기(images.ts 는 JSON import 라 node --test 로 직접 부르지 않는다 — posts.test.ts 와 같은 방식)
const pick = (post: Parameters<typeof photoKindOf>[0], ev?: string | null) => {
  const kind = photoKindOf(post, ev);
  const names = (visuals.postDefaults.photos as Record<string, string[]>)[kind as string];
  return names[photoIndex(post.id, names.length)];
};

test('카드 = 글 화면 같은 사진: 종류 사진 셋 가운데 번호 % 3 — 설명회 232 · 234 가 다르다', () => {
  const ev = (id: number) => pick({ id, type: 'notice', template: 'event_notice', title: '[가짜] 안내', summary: null }, 'briefing');
  assert.equal(ev(231), 'notice-briefing-a');
  assert.equal(ev(232), 'notice-briefing-b');
  assert.equal(ev(233), 'notice-briefing-c');
  assert.notEqual(ev(232), ev(234));
  assert.equal(ev(232), ev(232));
  // 입시정보 8건 이어진 번호: 셋이 돌아가며
  const adm = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => pick({ id, type: 'admission', template: null }));
  for (let i = 0; i + 1 < adm.length; i += 1) assert.notEqual(adm[i], adm[i + 1]);
  assert.equal(new Set(adm).size, 3);
});

test('배정표(visuals.json photos)와 이미지 목록(image-manifest.json): 종류마다 a · b · c 세 장, 3:2 원본 그대로(자르는 위치 없음), alt 는 장식(빈 값)', () => {
  const photos = visuals.postDefaults.photos as Record<string, string[]>;
  assert.deepEqual(Object.keys(photos).sort(), [...PHOTO_KINDS].sort());
  for (const kind of PHOTO_KINDS) {
    assert.deepEqual(photos[kind], [`notice-${kind}-a`, `notice-${kind}-b`, `notice-${kind}-c`], kind);
    for (const name of photos[kind]) {
      const entry = manifest.images[name];
      assert.ok(entry, `${name} 이 image-manifest.json 에 없음(npm run images)`);
      assert.deepEqual(entry.ratio, [1248, 832], `${name} 3:2 원본 그대로`);
      assert.equal(entry.cardY, undefined, `${name}: 카드도 3:2 라 자르는 세로 위치를 두지 않는다`);
      assert.equal(visuals.alt[name], '', `${name} 은 장식 그림`);
    }
  }
  // 예전 하나짜리 배정(공지 P4 · 입시정보 P1)은 더 쓰지 않는다
  assert.equal(visuals.postDefaults.notice, undefined);
  assert.equal(visuals.postDefaults.admission, undefined);
});

test('사진 차례(ui-audit d4): 목록(발행 최신순)에서 이웃한 같은 종류 글은 번호 차가 3 의 배수여도 다른 사진', () => {
  // 가짜 입시정보 302 · 311: 번호 % 3 이 둘 다 2 라 통합 메인 · /admission/ 에 같은 사진이 나란히 나왔다
  assert.equal(photoIndex(302, 3), photoIndex(311, 3), '예전 규칙에서는 같은 사진(이 시험의 전제)');
  const adm = (id: number, day: number): PhotoOrderPost => ({ id, center_id: null, published_at: `2026-11-${String(day).padStart(2, '0')}T00:00:00Z`, kind: 'admission' });
  const posts = [adm(301, 22), adm(302, 15), adm(311, 9), adm(312, 8), adm(313, 7), adm(314, 6), adm(315, 5), adm(316, 4)];
  const order = photoOrder(posts);
  const shown = [...posts].sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!)).map((p) => photoIndex(photoSeq(p.id, order), 3));
  for (let i = 0; i + 1 < shown.length; i += 1) assert.notEqual(shown[i], shown[i + 1], `이웃 ${i}`);
  assert.equal(new Set(shown).size, 3, '셋이 돌아가며');
  assert.deepEqual(photoOrder(posts), order, '같은 글 목록이면 늘 같은 표');
  // 같은 날 발행이면 번호 차례
  assert.deepEqual(photoOrder([adm(9, 1), adm(4, 1)]), { 4: 0, 9: 1 });
});

test('사진 차례: 센터 목록에 통합 글이 섞여도(가짜 송도 공지 201 · 202 + 통합 203) 이웃은 다른 사진 · 통합 목록도', () => {
  const g = (id: number, center: string | null, day: number): PhotoOrderPost => ({ id, center_id: center, published_at: `2026-11-${String(day).padStart(2, '0')}T00:00:00Z`, kind: 'general' });
  const posts = [g(201, 'songdo', 5), g(202, 'songdo', 19), g(203, null, 17), g(204, 'cheongna', 18), g(205, 'cheongna', 16), g(206, null, 1), g(207, 'songdo', 2), g(208, null, 20)];
  const order = photoOrder(posts);
  const listOf = (center: string | null) =>
    posts
      .filter((p) => (center ? p.center_id === center || p.center_id === null : p.center_id === null))
      .sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!))
      .map((p) => order[p.id]);
  for (const list of [listOf('songdo'), listOf('cheongna'), listOf(null)]) {
    for (let i = 0; i + 1 < list.length; i += 1) assert.notEqual(list[i], list[i + 1], JSON.stringify(list));
  }
  for (const v of Object.values(order)) assert.ok(v >= 0 && v < 3);
});

test('사진 차례: 다섯 센터 · 통합 글이 무작위로 섞인 200 묶음에서 어느 목록이든 이웃은 다른 사진', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'];
  for (let round = 0; round < 200; round += 1) {
    const posts: PhotoOrderPost[] = Array.from({ length: 30 }, (_, i) => ({
      id: 1000 + i,
      center_id: rand() < 0.25 ? null : CENTERS[Math.floor(rand() * 5)],
      published_at: new Date(Date.UTC(2026, 0, 1 + Math.floor(rand() * 60))).toISOString(),
      kind: 'general',
    }));
    const order = photoOrder(posts);
    const t = (x: PhotoOrderPost) => Date.parse(x.published_at!);
    for (const center of [null, ...CENTERS]) {
      const list = posts
        .filter((x) => (center ? x.center_id === center || x.center_id === null : x.center_id === null))
        .sort((x, y) => t(y) - t(x) || y.id - x.id)
        .map((x) => order[x.id]);
      for (let i = 0; i + 1 < list.length; i += 1) assert.notEqual(list[i], list[i + 1], `round ${round} ${center}`);
    }
  }
});

test('사진 차례: 종류마다 따로 세고, 사진 종류가 없는 글(센터 이야기)은 넣지 않는다 · 표에 없는 글은 글 번호', () => {
  const at = '2026-11-01T00:00:00Z';
  const order = photoOrder([
    { id: 1, center_id: 'songdo', published_at: at, kind: 'general' },
    { id: 3, center_id: 'songdo', published_at: at, kind: 'briefing' },
    { id: 5, center_id: 'songdo', published_at: at, kind: null },
  ]);
  assert.deepEqual(order, { 1: 0, 3: 0 });
  assert.equal(photoSeq(1, order), 0);
  assert.equal(photoSeq(99, order), 99, '빌드 뒤 새 글');
  assert.equal(photoSeq(7, null), 7);
  assert.equal(photoSeq(undefined, order), undefined);
});
