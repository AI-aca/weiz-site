/**
 * 공지 · 입시정보(원장님 결정 2026-12-14) · 센터 이야기(원장님 지시 2026-12-16) 기본 사진 고르기(src/lib/notice-photo.ts) 시험.
 * 실행: node --test src/lib/__tests__/notice-photo.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ADMISSION_TOPICS,
  ADMISSION_TOPIC_PREFIX,
  PHOTO_KINDS,
  PHOTO_WORDS,
  STORY_PHOTO_PREFIX,
  defaultPhotoCount,
  defaultPhotoName,
  defaultPhotoSet,
  photoIndex,
  photoKindByWords,
  photoKindOf,
  photoOrder,
  photoSeq,
  type DefaultPhotoTable,
  type PhotoOrderPost,
} from '../notice-photo.ts';

const visuals = JSON.parse(readFileSync(new URL('../../data/visuals.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../data/image-manifest.json', import.meta.url), 'utf8'));

test('낱말 목록은 닫힌 목록: 종류 · 낱말 · 차례가 정한 그대로', () => {
  assert.deepEqual(
    PHOTO_WORDS.map(([k, w]) => [k, [...w]]),
    [
      ['briefing', ['설명회', '간담회']],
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
  assert.equal(g('[가짜] 학부모 간담회'), 'briefing', '간담회는 설명회 및 간담회(2026-12-17 합침)');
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
  assert.equal(n('event_notice', '[가짜] 입시 안내', 'meeting'), 'briefing', '짝 일정 간담회도 설명회 및 간담회 사진');
  assert.equal(n('event_notice', '[가짜] 설명회', 'other'), 'event');
  assert.equal(n('event_notice', '[가짜] 설명회'), 'event', '짝 일정을 모르면 행사');
  assert.equal(n('newsletter', '[가짜] 설명회 소식'), 'newsletter');
  assert.equal(n('class_open', '[가짜] 간담회'), 'class');
  assert.equal(n('general_notice', '[가짜] 간담회'), 'briefing', '일반 공지 틀은 낱말로');
  assert.equal(photoKindOf({ type: 'admission', template: 'admission_info', title: '[가짜] 설명회' }), 'admission');
  assert.equal(photoKindOf({ type: 'story', template: null, title: '[가짜] 설명회' }), null);
});

// 채점 #135 B 낱말 표본 12개(제목만, 틀 없음) — 기대값은 채점서 표에서 영재학교 · 과학고 → admission 으로 고친 것.
// 겨울방학 일정 알림은 요약에 "특강"이 있으면 class(가짜 글 209 와 같은 꼴).
test('채점 #135 낱말 표본 12개 + 요약 특강', () => {
  const g = (title: string, summary: string | null = null) => photoKindOf({ type: 'notice', template: null, title, summary });
  const samples: [string, string][] = [
    ['겨울방학 입시 설명회 안내', 'briefing'],
    ['중등 학부모 간담회', 'briefing'],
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

test('카드 = 글 화면 같은 사진: 종류 사진 둘 가운데 번호 % 2 — 설명회 231 · 232 가 다르고, 간담회 짝 일정도 같은 사진 목록', () => {
  const ev = (id: number, kind = 'briefing') => pick({ id, type: 'notice', template: 'event_notice', title: '[가짜] 안내', summary: null }, kind);
  assert.equal(ev(231), 'notice-briefing-b');
  assert.equal(ev(232), 'notice-briefing-a');
  assert.equal(ev(233), 'notice-briefing-b');
  assert.notEqual(ev(231), ev(232));
  assert.equal(ev(232), ev(232));
  assert.equal(ev(232, 'meeting'), ev(232), '간담회 짝 일정 = 설명회 및 간담회 사진');
  // 입시정보 8건 이어진 번호: 셋이 돌아가며
  const adm = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => pick({ id, type: 'admission', template: null }));
  for (let i = 0; i + 1 < adm.length; i += 1) assert.notEqual(adm[i], adm[i + 1]);
  assert.equal(new Set(adm).size, 3);
});

test('배정표(visuals.json photos)와 이미지 목록(image-manifest.json): 공지 다섯 종류는 a · b 두 장(2026-12-17 5톤), 입시정보는 a · b · c 세 장, 3:2 원본 그대로(자르는 위치 없음), alt 는 장식(빈 값)', () => {
  const photos = visuals.postDefaults.photos as Record<string, string[]>;
  assert.deepEqual(Object.keys(photos).sort(), [...PHOTO_KINDS, ...ADMISSION_TOPICS.map((t) => ADMISSION_TOPIC_PREFIX + t)].sort());
  assert.deepEqual([...PHOTO_KINDS], ['briefing', 'newsletter', 'class', 'event', 'general', 'admission'], '간담회(meeting) 사진 종류는 없음');
  for (const kind of PHOTO_KINDS) {
    const want = kind === 'admission' ? ['a', 'b', 'c'] : ['a', 'b'];
    assert.deepEqual(photos[kind], want.map((x) => `notice-${kind}-${x}`), kind);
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

/** 화면 목록 정렬(posts.ts comparePosts: 상단 고정 → 발행 최신 → 번호 큰 것)으로 늘어놓은 차례 */
const shownOrder = (x: PhotoOrderPost, y: PhotoOrderPost) => {
  const t = (p: PhotoOrderPost) => (p.published_at ? Date.parse(p.published_at) : 0);
  return Number(y.pinned ?? false) - Number(x.pinned ?? false) || t(y) - t(x) || y.id - x.id;
};

test('사진 차례: 상단 고정 공지(오래된 글)와 바로 아래 일반 공지는 두 장(a · b)일 때도 다른 사진(채점 #218 권고 1)', () => {
  const g = (id: number, center: string | null, day: number, pinned = false): PhotoOrderPost => ({
    id,
    center_id: center,
    published_at: `2026-11-${String(day).padStart(2, '0')}T00:00:00Z`,
    kind: 'general',
    pinned,
  });
  // 통합 목록: 고정 401(11-01) 이 맨 위, 그 아래 403(11-10) · 402(11-09). 발행일 차례만 보면 401 · 403 이 같은 a
  const all = [g(401, null, 1, true), g(402, null, 9), g(403, null, 10)];
  const order = photoOrder(all, 2);
  const shown = [...all].sort(shownOrder).map((p) => order[p.id]);
  assert.deepEqual([...all].sort(shownOrder).map((p) => p.id), [401, 403, 402], '화면 차례(전제)');
  for (let i = 0; i + 1 < shown.length; i += 1) assert.notEqual(shown[i], shown[i + 1], JSON.stringify(shown));
  // 센터 목록: 센터 고정 글 · 통합 고정 글이 섞여도 이웃은 다른 사진(세 장)
  const mixed = [g(501, 'songdo', 2, true), g(502, null, 3, true), g(503, 'songdo', 12), g(504, 'songdo', 11), g(505, null, 4), g(506, 'songdo', 1)];
  const order3 = photoOrder(mixed, 3);
  for (const center of [null, 'songdo']) {
    const list = mixed
      .filter((p) => (center ? p.center_id === center || p.center_id === null : p.center_id === null))
      .sort(shownOrder)
      .map((p) => order3[p.id]);
    for (let i = 0; i + 1 < list.length; i += 1) assert.notEqual(list[i], list[i + 1], `${center} ${JSON.stringify(list)}`);
  }
});

test('사진 차례: 고정 글이 섞인 다섯 센터 · 통합 글 200 묶음에서도 화면 차례 이웃은 다른 사진', () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'];
  for (let round = 0; round < 200; round += 1) {
    const posts: PhotoOrderPost[] = Array.from({ length: 30 }, (_, i) => ({
      id: 2000 + i,
      center_id: rand() < 0.25 ? null : CENTERS[Math.floor(rand() * 5)],
      published_at: new Date(Date.UTC(2026, 0, 1 + Math.floor(rand() * 60))).toISOString(),
      kind: 'general',
      pinned: rand() < 0.2,
    }));
    const order = photoOrder(posts);
    for (const center of [null, ...CENTERS]) {
      const list = posts
        .filter((x) => (center ? x.center_id === center || x.center_id === null : x.center_id === null))
        .sort(shownOrder)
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

// ── 센터 이야기 기본 사진(원장님 지시 2026-12-16 — 사진 없는 글이 나란히 있을 때 같은 사진이 이어지지 않게) ──
const TABLE = visuals.postDefaults as DefaultPhotoTable;
const STORY_CATS = ['내신분석', '내신 우수자', '수업 살펴보기', '학습노트 및 우수일기', '센터 이모저모'];
const story = (id: number, category: string | null) => ({ id, type: 'story' as const, category, template: null, title: '[가짜] 이야기', summary: null });
/** 센터 목록(발행 최신순) 하나를 만들어 빌드 때와 같은 차례 표로 고른 사진 이름들(posts-build.ts builtPhotoOrder 와 같은 셈) */
const storyRow = (items: [number, string | null][], center = 'songdo') => {
  const posts = items.map(([id, category], i) => ({ ...story(id, category), center_id: center, published_at: new Date(Date.UTC(2026, 10, 30 - i)).toISOString() }));
  const order = photoOrder(
    posts.map((p) => ({ id: p.id, center_id: p.center_id, published_at: p.published_at, kind: defaultPhotoSet(p, TABLE).key })),
    (k) => defaultPhotoCount(TABLE, k),
  );
  return { names: posts.map((p) => defaultPhotoName(p, TABLE, null, order)), order };
};

test('센터 이야기 배정표: 분류 다섯 모두 사진 종류가 있고, 종류마다 세 장(내신 우수자 · 학습노트도 내신분석과 겹치지 않는 a — 2026-12-17), 3:2 원본 · 장식 alt', () => {
  assert.deepEqual(TABLE.categories, { 내신분석: 'analysis', '내신 우수자': 'honors', '수업 살펴보기': 'class', '학습노트 및 우수일기': 'note', '센터 이모저모': 'daily' });
  assert.equal(TABLE.story, 'class', '목록에 없는 분류는 수업 살펴보기 사진');
  assert.deepEqual(TABLE.storyPhotos, {
    analysis: ['post-analysis', 'story-analysis-b', 'story-analysis-c'],
    honors: ['story-honors-a', 'story-honors-b', 'story-honors-c'],
    class: ['post-class', 'story-class-b', 'story-class-c'],
    note: ['story-note-a', 'story-note-b', 'story-note-c'],
    daily: ['post-event', 'story-daily-b', 'story-daily-c'],
  });
  const all = Object.values(TABLE.storyPhotos).flat();
  assert.equal(new Set(all).size, all.length, '분류끼리 같은 사진을 나눠 쓰지 않는다(다른 분류 글이 이웃해도 같은 사진이 아님)');
  for (const name of all) {
    const entry = manifest.images[name];
    assert.ok(entry, `${name} 이 image-manifest.json 에 없음(npm run images)`);
    if (name.startsWith('story-')) {
      assert.deepEqual(entry.ratio, [1248, 832], `${name} 3:2 원본 그대로`);
      assert.deepEqual(entry.widths, [480, 900], `${name} 공지 사진과 같은 폭`);
    }
    assert.equal(visuals.alt[name], '', `${name} 은 장식 그림`);
  }
});

test('센터 이야기: 분류가 다르면 그 분류의 사진, 목록에 없는 분류 · 분류 없음은 수업 살펴보기 사진, 공지 · 입시정보는 예전 그대로', () => {
  for (const c of STORY_CATS) {
    const { key, names } = defaultPhotoSet(story(1, c), TABLE);
    assert.equal(key, STORY_PHOTO_PREFIX + TABLE.categories[c]);
    assert.ok(names.includes(defaultPhotoName(story(1, c), TABLE)), c);
    for (const other of STORY_CATS.filter((x) => TABLE.categories[x] !== TABLE.categories[c])) {
      assert.ok(!defaultPhotoSet(story(1, other), TABLE).names.includes(defaultPhotoName(story(1, c), TABLE)), `${c} 사진이 ${other} 목록에 없음`);
    }
  }
  assert.deepEqual(defaultPhotoSet(story(1, '수업 모습'), TABLE).names, TABLE.storyPhotos.class);
  assert.deepEqual(defaultPhotoSet(story(1, null), TABLE).names, TABLE.storyPhotos.class);
  for (const k of ['analysis', 'honors', 'class', 'note', 'daily']) assert.equal(defaultPhotoCount(TABLE, `story-${k}`), 3, k);
  assert.equal(defaultPhotoCount(TABLE, 'story-class'), 3);
  // 공지 · 입시정보: 종류 열쇠 · 사진은 바뀌지 않음(공지 종류 class 와 이야기 종류 class 는 다른 열쇠)
  assert.equal(defaultPhotoSet({ id: 5, type: 'notice', category: null, template: null, title: '[가짜] 겨울 특강 개강', summary: null }, TABLE).key, 'class');
  for (const id of [1, 2, 3, 4, 302, 311]) {
    // 입시정보는 주제 사진(낱말이 없으면 학습 전략 a · b — Item 159 2단계)
    assert.equal(defaultPhotoName({ id, type: 'admission', category: null, template: null }, TABLE), `admission-strategy-${'ab'[id % 2]}`);
    assert.equal(defaultPhotoName({ id, type: 'notice', category: null, template: 'event_notice', title: '안내', summary: null }, TABLE, 'briefing'), `notice-briefing-${'ab'[id % 2]}`);
    assert.equal(defaultPhotoName({ id, type: 'notice', category: null, template: 'event_notice', title: '안내', summary: null }, TABLE, 'meeting'), `notice-briefing-${'ab'[id % 2]}`);
  }
});

test('센터 이야기: 같은 글은 늘 같은 사진(차례 표는 같은 글 목록이면 같고, 카드 · 글 화면이 같은 표) · 표에 없는 새 글은 글 번호 % 장수', () => {
  const items: [number, string][] = [[243, '수업 살펴보기'], [242, '수업 살펴보기'], [241, '수업 살펴보기'], [104, '센터 이모저모'], [102, '내신 우수자']];
  const a = storyRow(items);
  const b = storyRow(items);
  assert.deepEqual(a, b, '빌드할 때마다 같음');
  for (const [id, c] of items) assert.equal(defaultPhotoName(story(id, c), TABLE, null, a.order), defaultPhotoName(story(id, c), TABLE, null, a.order));
  assert.equal(defaultPhotoName(story(905, '수업 살펴보기'), TABLE, null, a.order), TABLE.storyPhotos.class[905 % 3], '빌드 뒤 새 글');
  assert.equal(defaultPhotoName(story(905, '내신 우수자'), TABLE, null, null), TABLE.storyPhotos.honors[905 % 3]);
});

test('센터 이야기: 같은 분류 글이 이어질 때 이웃끼리 다른 사진 — 3장(수업 살펴보기 3 · 4개, 가짜 241 · 242 · 243 · 내신 우수자 · 학습노트 넷) · 목록이 두 장인 배정표도 번갈아', () => {
  const neighbours = (names: string[]) => {
    for (let i = 0; i + 1 < names.length; i += 1) assert.notEqual(names[i], names[i + 1], `이웃 ${i}: ${names.join(' ')}`);
  };
  const three = storyRow([[243, '수업 살펴보기'], [242, '수업 살펴보기'], [241, '수업 살펴보기']]).names;
  neighbours(three);
  assert.equal(new Set(three).size, 3, '셋이 모두 다름');
  // 글 번호 % 3 이 같은 이웃(번호 차 3 의 배수)도 다름
  neighbours(storyRow([[309, '수업 살펴보기'], [306, '수업 살펴보기'], [303, '수업 살펴보기'], [300, '수업 살펴보기']]).names);
  for (const c of ['내신 우수자', '학습노트 및 우수일기']) {
    const four = storyRow([[410, c], [408, c], [406, c], [404, c]]).names;
    neighbours(four);
    assert.equal(new Set(four).size, 3, `${c} 세 장이 돌아가며`);
    assert.deepEqual(new Set(four.slice(0, 3)).size, 3, `${c} 이어진 셋은 모두 다름`);
  }
  // 장수는 목록 길이: 두 장짜리 배정표(예전 내신 우수자)여도 이웃은 번갈아 다름
  const twoTable: DefaultPhotoTable = { ...TABLE, storyPhotos: { ...TABLE.storyPhotos, honors: ['story-honors-b', 'story-honors-c'] } };
  const twoPosts = [410, 408, 406, 404].map((id, i) => ({ ...story(id, '내신 우수자'), center_id: 'songdo', published_at: new Date(Date.UTC(2026, 10, 30 - i)).toISOString() }));
  const twoOrder = photoOrder(
    twoPosts.map((p) => ({ id: p.id, center_id: p.center_id, published_at: p.published_at, kind: defaultPhotoSet(p, twoTable).key })),
    (k) => defaultPhotoCount(twoTable, k),
  );
  const two = twoPosts.map((p) => defaultPhotoName(p, twoTable, null, twoOrder));
  neighbours(two);
  assert.equal(new Set(two).size, 2);
  // 분류가 섞인 목록: 칩으로 거른 같은 분류 목록(발행순 그대로)에서도 이웃이 다르고, 섞인 목록에서 이웃한 다른 분류 글은 사진 목록이 겹치지 않아 늘 다름
  const mixed: [number, string][] = [[20, '수업 살펴보기'], [19, '내신 우수자'], [18, '내신 우수자'], [17, '수업 살펴보기'], [16, '학습노트 및 우수일기'], [15, '수업 살펴보기'], [14, '학습노트 및 우수일기'], [13, '센터 이모저모'], [12, '내신분석'], [11, '내신분석']];
  const row = storyRow(mixed);
  neighbours(row.names);
  for (const c of STORY_CATS) neighbours(mixed.map(([, cat], i) => [cat, row.names[i]] as const).filter(([cat]) => cat === c).map(([, n]) => n));
});

test('센터 이야기: 대표 이미지가 있는 글은 차례에서 빠진다(kind null) — 사진 없는 같은 분류 글끼리 이어 다름', () => {
  const at = (d: number) => new Date(Date.UTC(2026, 10, d)).toISOString();
  const key = defaultPhotoSet(story(1, '수업 살펴보기'), TABLE).key;
  // 3(사진 없음) · 2(대표 이미지) · 1(사진 없음): 2 를 빼면 1 · 3 은 차례 표에서 바로 이웃
  const order = photoOrder(
    [
      { id: 1, center_id: 'songdo', published_at: at(1), kind: key },
      { id: 2, center_id: 'songdo', published_at: at(2), kind: null },
      { id: 3, center_id: 'songdo', published_at: at(3), kind: key },
    ],
    (k) => defaultPhotoCount(TABLE, k),
  );
  assert.deepEqual(Object.keys(order).map(Number).sort(), [1, 3]);
  assert.notEqual(order[1], order[3]);
});
