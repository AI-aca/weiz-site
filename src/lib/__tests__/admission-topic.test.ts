/**
 * 입시정보 카드 그림 칸(Item 159 2단계, 원장님 1안 승인 2026-12-17) 시험:
 * 대표 이미지 → 본문 표 미리보기(card-table.ts admissionTable) → 주제 기본 사진(notice-photo.ts admissionTopic — 여섯 주제마다 a · b, 이웃 카드는 다른 사진).
 * 실행: node --test src/lib/__tests__/admission-topic.test.ts. 글 · 주소는 모두 가짜.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  ADMISSION_TOPICS,
  ADMISSION_TOPIC_DEFAULT,
  ADMISSION_SCHOOL_TOPICS,
  ADMISSION_TOPIC_PREFIX,
  ADMISSION_TOPIC_WORDS,
  ADMISSION_WORD_TRAPS,
  admissionTopic,
  admissionTopicByWords,
  defaultPhotoCount,
  defaultPhotoName,
  defaultPhotoSet,
  photoOrder,
  type DefaultPhotoPost,
  type DefaultPhotoTable,
  type PhotoOrderPost,
} from '../notice-photo.ts';
import { admissionTable, extractCardTable } from '../card-table.ts';

const visuals = JSON.parse(readFileSync(new URL('../../data/visuals.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../data/image-manifest.json', import.meta.url), 'utf8'));
const TABLE = visuals.postDefaults as DefaultPhotoTable;

const TABLE_BODY = '[가짜] 일정 안내입니다.\n\n## [가짜] 단계\n| 단계 | 시기 |\n| --- | --- |\n| [가짜] 1단계 | 여름 |\n| [가짜] 2단계 | 가을 |';
const adm = (id: number, title: string, fields: Partial<DefaultPhotoPost> = {}): DefaultPhotoPost => ({
  id,
  type: 'admission',
  category: null,
  template: null,
  title,
  summary: null,
  ...fields,
});

test('주제 낱말은 닫힌 목록: 주제 · 낱말 · 차례가 정한 그대로(학교 종류가 일정 · 학습보다 먼저, 영재교육원이 영재학교보다 먼저)', () => {
  assert.deepEqual([...ADMISSION_TOPICS], ['gifted', 'science', 'special', 'institute', 'schedule', 'strategy']);
  assert.equal(ADMISSION_TOPIC_DEFAULT, 'strategy');
  assert.deepEqual(
    ADMISSION_TOPIC_WORDS.map(([k, w]) => [k, [...w]]),
    [
      ['institute', ['영재교육원', '영재원', '교육청 영재', '대학부설', '영재교육 대상자']],
      ['gifted', ['영재학교', '영재고', '과학영재', '과학예술영재']],
      ['science', ['과학고', '과고']],
      ['special', ['자사', '특목', '자율형사립', '자율형 사립', '외국어고', '외고', '국제고']],
      ['schedule', ['일정', '전형', '원서', '접수', '모집', '요강', '면접', '선발', '합격자 발표', '마감']],
      ['strategy', ['학습', '전략', '공부', '대비', '준비', '로드맵', '선행']],
    ],
  );
  assert.deepEqual(new Set(ADMISSION_TOPIC_WORDS.map(([k]) => k)), new Set(ADMISSION_TOPICS), '여섯 주제 모두 낱말이 있다');
  assert.deepEqual(
    ADMISSION_TOPIC_WORDS.slice(0, ADMISSION_SCHOOL_TOPICS).map(([k]) => k),
    ['institute', 'gifted', 'science', 'special'],
    '앞 네 주제가 학교 종류',
  );
  assert.deepEqual([...ADMISSION_WORD_TRAPS], ['결과고', '효과고', '해외고']);
});

test('줄임말(채점 #236 권고 1): 영재고 → 영재학교, 특목 · 자사 → 자사고·특목고', () => {
  assert.equal(admissionTopic({ title: '[가짜] 영재고 원서 접수 안내' }), 'gifted');
  assert.equal(admissionTopic({ title: '[가짜] 영재고 대비' }), 'gifted');
  assert.equal(admissionTopic({ title: '[가짜] 특목·자사 준비' }), 'special');
  assert.equal(admissionTopic({ title: '[가짜] 중1부터 시작하는 특목·자사 로드맵' }), 'special');
  assert.equal(admissionTopic({ title: '[가짜] 자사고와 일반고, 무엇이 다를까' }), 'special');
});

test('짧은 낱말 오탐 없음(채점 #236 권고 3): 결과고찰 · 효과고 · 해외고등학교는 과학고 · 자사고·특목고가 아니다', () => {
  assert.equal(admissionTopicByWords('[가짜] 학습 결과고찰'), 'strategy');
  assert.equal(admissionTopicByWords('[가짜] 결과고찰'), null);
  assert.equal(admissionTopicByWords('[가짜] 효과고르기'), null);
  assert.equal(admissionTopicByWords('[가짜] 해외고등학교 출신 전형'), 'schedule');
  // 학교 이름의 줄임말은 그대로 맞는다
  assert.equal(admissionTopicByWords('[가짜] 서울과고 · 한성과고 입시'), 'science');
  assert.equal(admissionTopicByWords('[가짜] 대원외고 설명회'), 'special');
  assert.equal(admissionTopicByWords('[가짜] 과고 준비 이렇게'), 'science');
});

test('학교 종류를 제목 · 요약 · 분류에서 먼저(채점 #236 권고 2), 그다음 일정 · 학습, 본문은 마지막', () => {
  assert.equal(admissionTopic({ title: '[가짜] 2027 입시 일정 안내', category: '과학고' }), 'science', '제목의 일정보다 분류의 학교 종류');
  assert.equal(admissionTopic({ title: '[가짜] 면접 준비', summary: '[가짜] 영재학교 2단계' }), 'gifted', '제목의 일정보다 요약의 학교 종류');
  assert.equal(admissionTopic({ title: '[가짜] 2027 입시 일정 안내', category: '일반', body: '[가짜] 과학고' }), 'schedule', '본문의 학교 종류는 제목의 일정보다 뒤');
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: '[가짜] 공부법', category: '일반', body: '[가짜] 자사고' }), 'strategy', '본문은 마지막');
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: '[가짜] 학습 전략', category: '일반', body: '[가짜] 원서 접수' }), 'strategy', '요약의 학습이 본문의 일정보다 먼저');
});

test('여섯 주제: 제목 표본마다 그 주제', () => {
  const samples: [string, string][] = [
    ['[가짜] 2027 영재학교 입시 총정리', 'gifted'],
    ['[가짜] 과학예술영재학교 지원 안내', 'gifted'],
    ['[가짜] 과학고 자기주도학습전형 정리', 'science'],
    ['[가짜] 과고 준비 로드맵', 'science'],
    ['[가짜] 자사고 · 특목고 선택 가이드', 'special'],
    ['[가짜] 외국어고와 국제고 차이', 'special'],
    ['[가짜] 교육청 영재 선발 안내', 'institute'],
    ['[가짜] 대학부설 과학영재교육원 모집', 'institute'],
    ['[가짜] 2027학년도 원서 접수 일정', 'schedule'],
    ['[가짜] 면접 대비 체크리스트', 'schedule'],
    ['[가짜] 중1 수학 학습 전략', 'strategy'],
    ['[가짜] 겨울방학 공부 계획', 'strategy'],
  ];
  for (const [title, want] of samples) assert.equal(admissionTopic({ title }), want, title);
});

test('우선순위: 학교 종류 > 일정 · 전형 > 학습 전략, "과학영재교육원" 은 영재교육원(영재학교 아님)', () => {
  assert.equal(admissionTopicByWords('[가짜] 영재학교 원서 접수 일정'), 'gifted', '일정 낱말이 있어도 학교 종류');
  assert.equal(admissionTopicByWords('[가짜] 과학고 대비 학습 전략'), 'science');
  assert.equal(admissionTopicByWords('[가짜] 자사고 면접 준비'), 'special');
  assert.equal(admissionTopicByWords('[가짜] 과학영재교육원 대비'), 'institute');
  assert.equal(admissionTopicByWords('[가짜] 전형 대비 공부법'), 'schedule', '일정 · 전형이 학습보다 먼저');
  assert.equal(admissionTopicByWords('[가짜] 알려 드립니다'), null);
  assert.equal(admissionTopicByWords(''), null);
  assert.equal(admissionTopicByWords(null), null);
});

test('제목 → 요약 → 분류 → 본문 차례: 앞 글자에 낱말이 있으면 뒤는 보지 않고, 어디에도 없으면 학습 전략', () => {
  assert.equal(admissionTopic({ title: '[가짜] 과학고 안내', summary: '[가짜] 영재학교', category: '영재교육원', body: '[가짜] 자사고' }), 'science', '제목이 먼저');
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: '[가짜] 영재교육원 선발', category: '과학고', body: '[가짜] 과학고' }), 'institute', '제목에 없으면 요약');
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: null, category: '영재학교', body: '[가짜] 원서 접수 일정' }), 'gifted', '요약에도 없으면 관리자가 고른 분류(본문보다 먼저)');
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: null, category: '일반', body: '[가짜] 올해 자사고 지원 흐름을 정리했습니다.' }), 'special', '분류가 일반이면 본문');
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: null, body: '[가짜] 올해 자사고 지원 흐름을 정리했습니다.' }), 'special', '요약에도 없으면 본문');
  for (const [category, want] of [['영재학교', 'gifted'], ['과학고', 'science'], ['영재교육원', 'institute']] as const) {
    assert.equal(admissionTopic({ title: '[가짜] 알림', category }), want, `분류 ${category}`);
  }
  assert.equal(admissionTopic({ title: '[가짜] 알림', summary: '', body: '' }), 'strategy');
  assert.equal(admissionTopic({}), 'strategy');
});

test('배정표: 여섯 주제마다 a · b 두 장, 3:2 원본 그대로 · 480 · 900 폭 · 장식 alt · public/img 에 파일, 주제끼리 사진을 나눠 쓰지 않는다', () => {
  const all: string[] = [];
  for (const topic of ADMISSION_TOPICS) {
    const key = ADMISSION_TOPIC_PREFIX + topic;
    assert.deepEqual(TABLE.photos[key], [`admission-${topic}-a`, `admission-${topic}-b`], key);
    assert.equal(defaultPhotoCount(TABLE, key), 2, key);
    for (const name of TABLE.photos[key]) {
      all.push(name);
      const entry = manifest.images[name];
      assert.ok(entry, `${name} 이 image-manifest.json 에 없음(npm run images)`);
      assert.deepEqual(entry.ratio, [1248, 832], `${name} 3:2 원본 그대로`);
      assert.deepEqual(entry.widths, [480, 900], `${name} 공지 사진과 같은 폭`);
      assert.equal(visuals.alt[name], '', `${name} 은 장식 그림`);
      for (const w of entry.widths) {
        for (const ext of ['webp', 'avif']) {
          assert.ok(existsSync(new URL(`../../../public/img/${name}-${w}.${ext}`, import.meta.url)), `${name}-${w}.${ext} 파일 없음`);
        }
      }
    }
  }
  assert.equal(new Set(all).size, 12);
});

test('입시정보 기본 사진 = 그 주제의 사진, 공지의 입시 낱말 사진(notice-admission a · b · c)은 그대로', () => {
  for (const topic of ADMISSION_TOPICS) {
    const post = adm(1, topic === 'strategy' ? '[가짜] 알림' : `[가짜] ${ADMISSION_TOPIC_WORDS.find(([k]) => k === topic)![1][0]} 안내`);
    const set = defaultPhotoSet(post, TABLE);
    assert.equal(set.key, ADMISSION_TOPIC_PREFIX + topic, topic);
    assert.ok(set.names.includes(defaultPhotoName(post, TABLE)), topic);
  }
  // 같은 글 · 같은 번호면 늘 같은 사진, 번호 % 2 로 a · b
  assert.equal(defaultPhotoName(adm(10, '[가짜] 과학고 안내'), TABLE), 'admission-science-a');
  assert.equal(defaultPhotoName(adm(11, '[가짜] 과학고 안내'), TABLE), 'admission-science-b');
  // 본문 낱말로도 주제(카드 · 글 화면 · 관리자 목록 모두 본문을 받는다)
  assert.equal(defaultPhotoName(adm(10, '[가짜] 알림', { body: '[가짜] 영재학교 1단계 결과' }), TABLE), 'admission-gifted-a');
  // 일반 공지의 입시 낱말은 예전 입시 사진
  assert.match(defaultPhotoName({ id: 5, type: 'notice', category: null, template: null, title: '[가짜] 과학고 합격을 축하합니다', summary: null }, TABLE), /^notice-admission-[abc]$/);
});

test('표 우선순위: 대표 이미지 > 본문 표 > 주제 사진(admissionTable)', () => {
  const t = admissionTable({ cover_url: null, body: TABLE_BODY });
  assert.ok(t, '대표 이미지 없고 본문 표 → 표 미리보기');
  assert.deepEqual(t, extractCardTable(TABLE_BODY), '센터 이야기와 같은 미니 표');
  assert.equal(t?.caption, '[가짜] 단계');
  assert.equal(t?.totalRows, 2);
  assert.equal(admissionTable({ cover_url: 'https://example.test/cover.webp', body: TABLE_BODY }), null, '대표 이미지가 있으면 표보다 먼저');
  assert.equal(admissionTable({ cover_url: null, body: '[가짜] 과학고 안내 글만 있음' }), null, '표가 없으면 주제 사진');
  assert.equal(admissionTable({ cover_url: null, body: '| 머리 | 줄 |\n| --- | --- |' }), null, '자료 줄 없는 표는 미리볼 것이 없음');
  assert.equal(admissionTable({ cover_url: null }), null);
});

/** posts-build.ts builtPhotoOrder 와 같은 규칙: 대표 이미지 · 본문 표 카드는 차례에서 뺀다 */
const kindOf = (p: DefaultPhotoPost & { cover_url?: string | null }) =>
  p.cover_url || admissionTable({ cover_url: p.cover_url ?? null, body: p.body }) ? null : defaultPhotoSet(p, TABLE).key;

test('a · b 순환: 통합 입시정보 목록(최신순)에서 같은 주제 사진 카드가 이웃하면 늘 다른 사진(사이의 표 · 대표 이미지 카드는 건너뜀)', () => {
  const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}T00:00:00Z`;
  type Row = DefaultPhotoPost & { cover_url?: string | null; published_at: string };
  const rows: Row[] = [
    { ...adm(320, '[가짜] 과학고 전형 정리'), published_at: day(20) },
    { ...adm(321, '[가짜] 과학고 면접', { body: TABLE_BODY }), published_at: day(19) },
    { ...adm(322, '[가짜] 과학고 원서'), published_at: day(18), cover_url: 'https://example.test/c.webp' },
    { ...adm(324, '[가짜] 과학고 자기소개서'), published_at: day(17) },
    { ...adm(326, '[가짜] 과학고 합격 수기'), published_at: day(16) },
    { ...adm(327, '[가짜] 영재학교 일정'), published_at: day(15) },
    { ...adm(329, '[가짜] 영재학교 결과'), published_at: day(14) },
  ];
  const order = photoOrder(
    rows.map((p) => ({ id: p.id!, center_id: null, published_at: p.published_at, kind: kindOf(p) })),
    (k) => defaultPhotoCount(TABLE, k),
  );
  assert.equal(order[321], undefined, '표 카드는 차례에 없음');
  assert.equal(order[322], undefined, '대표 이미지 카드는 차례에 없음');
  const shown = rows
    .filter((p) => kindOf(p))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .map((p) => defaultPhotoName(p, TABLE, null, order));
  assert.deepEqual(shown, ['admission-science-a', 'admission-science-b', 'admission-science-a', 'admission-gifted-b', 'admission-gifted-a']);
  for (let i = 0; i + 1 < shown.length; i += 1) assert.notEqual(shown[i], shown[i + 1], `이웃 ${i}`);
});

test('a · b 순환: 주제가 무작위로 섞인 200 묶음에서 이웃한 사진 카드는 같은 사진이 아니다', () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const TITLES = ['영재학교', '과학고', '자사고', '영재교육원', '원서 접수', '학습 전략', '알림'];
  for (let round = 0; round < 200; round += 1) {
    const posts = Array.from({ length: 24 }, (_, i) => ({
      ...adm(2000 + i, `[가짜] ${TITLES[Math.floor(rand() * TITLES.length)]}`, rand() < 0.2 ? { body: TABLE_BODY } : {}),
      published_at: new Date(Date.UTC(2026, 0, 1 + Math.floor(rand() * 40))).toISOString(),
    }));
    const order = photoOrder(
      posts.map((p): PhotoOrderPost => ({ id: p.id!, center_id: null, published_at: p.published_at, kind: kindOf(p) })),
      (k) => defaultPhotoCount(TABLE, k),
    );
    const t = (x: { published_at: string; id?: number }) => Date.parse(x.published_at);
    const shown = posts
      .filter((p) => kindOf(p))
      .sort((a, b) => t(b) - t(a) || b.id! - a.id!)
      .map((p) => defaultPhotoName(p, TABLE, null, order));
    for (let i = 0; i + 1 < shown.length; i += 1) assert.notEqual(shown[i], shown[i + 1], `round ${round} 이웃 ${i}: ${shown.join(',')}`);
  }
});
