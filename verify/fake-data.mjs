/**
 * 가짜 글·센터 자료 — 시험 전용(실제 DB 에 넣지 않는다). 모든 제목에 [가짜] 표시.
 * 빌드용 가짜 서버(scripts/build-fake.mjs)와 브라우저 가로채기 시험(src/components/posts/tests)이 함께 쓴다.
 * 본문·제목은 화면 확인용 문구일 뿐 사실 정보가 아니다.
 */
import { readFileSync } from 'node:fs';
import { entryTotals, maskName } from './fake-results.mjs';

const fallback = JSON.parse(readFileSync(new URL('../src/data/centers.fallback.json', import.meta.url), 'utf8'));

/**
 * 시험 전용 가짜 운영 글: 일 · 월 정기휴무 센터(실제 다섯 센터는 일요일만 쉼 — 원장님 확정 2026-12-19).
 * 월요일 휴무 장면이 필요한 시험은 실제 센터 값 대신 이 글을 쓴다(한곳 — 채점 #274 권고 R3).
 */
export const FAKE_HOURS_MON_CLOSED = '화–금 · 토 운영 (일 · 월 정기휴무)';

export const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54329);
export const FAKE_URL = `http://127.0.0.1:${FAKE_PORT}`;

/** 회색 상자 그림(사진 아님). 대표 이미지·본문 이미지 자리 확인용. */
export const GRAY_PATH = '/fake/gray.svg';
const GRAY = `${FAKE_URL}${GRAY_PATH}`;
export const TALL_PATH = '/fake/gray-tall.svg';
const TALL = `${FAKE_URL}${TALL_PATH}`;
export const LONG_PATH = '/fake/gray-long.svg';
export const FAKE_FILES = {
  [GRAY_PATH]: {
    type: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#d9d6cf"/></svg>',
  },
  // 세로로 긴 회색 상자(노트 사진 자리 — 사진 아님)
  [TALL_PATH]: {
    type: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 900 1200"><rect width="900" height="1200" fill="#cfd6d9"/></svg>',
  },
  // 아주 긴 세로 회색 상자(1:4 — 극단 자료, 사진 아님)
  [LONG_PATH]: {
    type: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="2400" viewBox="0 0 600 2400"><rect width="600" height="2400" fill="#d9cfd6"/></svg>',
  },
};

const at = (day, hour = 1) => new Date(Date.UTC(2026, 10, day, hour)).toISOString();

const base = {
  summary: null,
  cover_url: null,
  images: [],
  attachments: [],
  pinned: false,
  status: 'published',
  consent_confirmed: false,
  author_id: null,
};

const post = (fields) => ({
  ...base,
  created_at: fields.published_at ?? at(1),
  updated_at: fields.published_at ?? at(1),
  ...fields,
});

/** 시험용 긴 낱말(띄어쓰기 없음) — 360px 카드·1440px 표에서 넘치지 않는지 본다. */
export const LONG_WORD = '[가짜]띄어쓰기없이아주길게이어지는낱말로칸의폭을넘기려는시험용글자입니다abcdefghijklmnopqrstuvwxyz';

/**
 * 본문 표 시험 글(post-body.ts 표 문법). 표 1: 머리 5칸 + 4줄(굵게·링크·빈 칸·긴 낱말 · 칸 안의 | 글자).
 * 표 2: 칸 6개 × 줄 20개(극단값). 표 3: 머리 줄만(자료 줄 없음). 값은 모두 지어낸 시험용 글자다.
 */
const BIG_TABLE = [
  '| [가짜] 줄 | 칸 둘 | 칸 셋 | 칸 넷 | 칸 다섯 | 칸 여섯 |',
  '| --- | --- | --- | --- | --- | --- |',
  ...Array.from({ length: 20 }, (_, i) => `| [가짜] ${i + 1}번째 줄 | 값 가 | 값 나 | ${i % 5 === 4 ? '' : '값 다'} | 값 라 | 값 마 |`),
];
export const TABLE_BODY = [
  '[가짜] 표가 든 시험용 글입니다. 아래 값은 모두 지어낸 글자입니다.',
  '',
  '## [가짜] 단계 한눈에 보기',
  '| 단계 | 시기 | 하는 일 | 준비할 것 | 확인할 곳 |',
  '| --- | --- | --- | --- | --- |',
  '| [가짜] 1단계 | 여름 | 서류로 학업 역량을 봅니다 | **학교생활기록부** | [지원 학교 안내](https://example.com/guide) |',
  '| [가짜] 2단계 | 가을 초 | 방문 면접 |  | 지원 학교 안내 |',
  `| [가짜] 3단계 | 가을 | ${LONG_WORD} | 준비물 A\\|B | 1단계 합격 안내 |`,
  '| [가짜] 최종 | 가을 말 | 최종 발표 | 등록 서류 | 지원 학교 누리집 |',
  '',
  '## [가짜] 큰 표',
  ...BIG_TABLE,
  '',
  '## [가짜] 머리 줄만 있는 표',
  '| [가짜] 머리 하나 | 머리 둘 |',
  '| --- | --- |',
  '',
  '표 뒤 문단입니다.',
].join('\n');

/**
 * 학급개설안내(class_open) 틀 시험 글(src/lib/post-template.ts). 반 정보는 모두 지어낸 [가짜] 값이다.
 * 송도 공지사항, 발행일은 다른 송도 공지보다 앞(센터 메인 공지 칸 최근 3개에 끼지 않게).
 */
const fakeClass = (n, fields = {}) => ({
  name: `[가짜] 반 ${n}`,
  subject: n % 2 ? '수학' : '과학',
  grade: n % 3 ? '초5' : '초5~초6',
  days: n % 2 ? ['월', '수'] : ['토'],
  start_time: '16:00',
  end_time: '17:30',
  start_date: '2027-06-07',
  desc: `[가짜] ${n}번째 반 한 줄 설명`,
  ...fields,
});
/** 40자(반 이름 한도) 띄어쓰기 없는 낱말 — 360px 카드 · 1440px 표에서 넘치지 않는지 본다. */
export const LONG_CLASS_NAME = '[가짜]띄어쓰기없이아주길게이어지는반이름으로칸의폭을넘기려는시험용글자입니다';
export const CLASS_POSTS = [
  post({
    id: 211,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 학급개설안내 반 1개',
    body: '[가짜] 학급개설안내 시험 글의 안내 문장입니다.\n\n[가짜] 둘째 문단입니다.',
    template: 'class_open',
    template_data: { classes: [fakeClass(1)] },
    published_at: at(4),
  }),
  post({
    id: 212,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 학급개설안내 반 8개',
    // 특수 문자(< > & ")와 문단 안 줄바꿈: 세 그리기 길 같은 마크업 시험이 이스케이프 · 줄바꿈 차이를 잡는지(2026-12-07 채점 R9)
    body: '[가짜] 반 8개 · 긴 반 이름 · 빈 선택 칸(끝 시간 · 개강일 · 한 줄 설명) 시험 글입니다.\n[가짜] 같은 문단 둘째 줄: <b>태그</b> & "따옴표"는 글자로 보입니다.',
    template: 'class_open',
    template_data: {
      classes: [
        fakeClass(1, { name: LONG_CLASS_NAME }),
        fakeClass(2, { end_time: '', start_date: '', desc: '' }),
        fakeClass(3, { desc: '[가짜] <심화> & "응용" 반' }),
        fakeClass(4, { name: '[가짜] 반 4 <A&B>' }),
        ...[5, 6, 7, 8].map((n) => fakeClass(n)),
      ],
    },
    published_at: at(3),
  }),
  post({
    id: 213,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 학급개설안내 형식이 틀린 시간',
    body: '[가짜] 시간 형식이 틀린 틀 자료 — 반 정보 표 없이 본문만 보여야 합니다.',
    template: 'class_open',
    template_data: { classes: [fakeClass(1, { start_time: '5시 반' })] },
    published_at: at(2),
  }),
];

/**
 * 소식지 틀(src/lib/post-newsletter.ts, 시안 post-tools nl-b) 시험 글 — 모두 [가짜]. 날짜 · 일정 · 공휴일 이름은 시험용 값이고,
 * 공휴일 칸의 이름도 "[가짜]"를 붙여 실제 공휴일 자료(src/data/holidays.json)와 섞이지 않게 한다.
 *   221: 2027년 5월 — 1일이 토요일, 6주에 걸친 달, 주차 4개 · 주차 밖 날(1일 · 2일 · 9일 … · 30~31일), 여러 날 일정, 같은 날(22일) 일정 5건,
 *        납부 기간, 공휴일(휴원 · 정상수업), 소식 카드 3개(표 있는 카드 포함), 긴 글자
 *   222: 2026년 2월 — 4주인 달(1일 일요일 · 28일), 일정 0건 · 납부 기간 없음 · 소식 카드 0개 · 주차 없음
 *   223: 2027년 3월 — 일정 40건(한도 안), 긴 글자, 카드 표 6칸
 *   224: 종류가 목록에 없는 일정 → 틀 요소 없이 본문만
 */
export const NL_LONG_TITLE = '[가짜]띄어쓰기없이아주길게이어지는일정내용으로칸폭을넘기려는시험글자';
const nlEv = (start, kind, title, fields = {}) => ({ start, end: '', kind, title, target: '', note: '', ...fields });
export const NL_POSTS = [
  post({
    id: 221,
    newsletter_month: '2027-05-01',
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 2027년 5월 소식지',
    body: '',
    template: 'newsletter',
    template_data: {
      month: '2027-05',
      weeks: [
        { start: '2027-05-03', end: '2027-05-08' },
        { start: '2027-05-10', end: '2027-05-15' },
        { start: '2027-05-17', end: '2027-05-22' },
        { start: '2027-05-24', end: '2027-05-29' },
      ],
      pay: { start: '2027-05-24', end: '2027-05-29', text: '[가짜] 6월 수강료 납부 기간' },
      holidays: [
        { date: '2027-05-05', name: '[가짜] 공휴일 가', open: false },
        { date: '2027-05-13', name: '[가짜] 공휴일 나', open: true },
      ],
      events: [
        nlEv('2027-05-06', 'exam', '[가짜] 단원 평가', { end: '2027-05-08', target: '중1~중3', note: '수업 시간 안에서 봅니다' }),
        nlEv('2027-05-10', 'term', '[가짜] 심화반 개강', { target: '초5~초6' }),
        nlEv('2027-05-15', 'event', '[가짜] 학부모 간담회', { note: '오전 10:30' }),
        nlEv('2027-05-22', 'event', '[가짜] 같은 날 일정 1'),
        nlEv('2027-05-22', 'exam', '[가짜] 같은 날 일정 2'),
        nlEv('2027-05-22', 'event', '[가짜] 같은 날 일정 3'),
        nlEv('2027-05-22', 'term', '[가짜] 같은 날 일정 4'),
        nlEv('2027-05-22', 'closed', '[가짜] 같은 날 일정 5'),
        nlEv('2027-05-26', 'event', NL_LONG_TITLE, { end: '2027-05-28', target: '[가짜]대상글자도띄어쓰기없이길게씁니다', note: '[가짜] 덧붙임 글자를 육십 자 가까이 길게 써서 줄바꿈이 되는지 보는 시험용 문장입니다 끝' }),
        nlEv('2027-05-31', 'term', '[가짜] 정규반 종강', { note: '주차 밖 날의 일정' }),
      ],
      cards: [
        { title: '[가짜] 간담회 안내', period: '5월 15일(토)', target: '중등 학부모', desc: '[가짜] 카드 설명입니다.\n[가짜] 둘째 줄입니다.', table: null, monthly: false },
        {
          title: '[가짜] 6월 반 시간표',
          period: '6월 1일(화)부터',
          target: '',
          desc: '[가짜] 표가 있는 카드입니다.',
          table: {
            head: ['반', '요일', '시간'],
            rows: [
              ['[가짜] 반 A', '월 · 수', '16:00–17:30'],
              ['[가짜]띄어쓰기없이아주길게이어지는반이름칸', '화 · 목', '16:00–17:30'],
            ],
          },
          monthly: false,
        },
        { title: '[가짜] 매월 카드', period: '매월', target: '전 학년', desc: '[가짜] '.repeat(60).trim(), table: null, monthly: true },
      ],
    },
    published_at: at(1, 9),
  }),
  post({
    id: 222,
    newsletter_month: '2026-02-01',
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 2026년 2월 소식지',
    body: '[가짜] 일정이 없는 달의 안내 문장입니다.',
    template: 'newsletter',
    template_data: {
      month: '2026-02',
      weeks: [],
      pay: null,
      holidays: [{ date: '2026-02-17', name: '[가짜] 공휴일 다', open: false }],
      events: [],
      cards: [],
    },
    published_at: at(1, 8),
  }),
  post({
    id: 223,
    newsletter_month: '2027-03-01',
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 2027년 3월 소식지',
    body: '',
    template: 'newsletter',
    template_data: {
      month: '2027-03',
      weeks: [
        { start: '2027-03-02', end: '2027-03-06' },
        { start: '2027-03-08', end: '2027-03-13' },
        { start: '2027-03-15', end: '2027-03-20' },
        { start: '2027-03-22', end: '2027-03-27' },
        { start: '2027-03-29', end: '2027-03-31' },
      ],
      pay: { start: '2027-03-25', end: '2027-03-25', text: '[가짜] 하루 납부' },
      holidays: [],
      events: Array.from({ length: 40 }, (_, i) =>
        nlEv(`2027-03-${String((i % 31) + 1).padStart(2, '0')}`, ['exam', 'event', 'term', 'closed', 'pay'][i % 5], `[가짜] 일정 ${i + 1}`, { target: i % 3 ? '' : '초5' }),
      ),
      cards: [
        {
          title: NL_LONG_TITLE,
          period: '[가짜]기간글자띄어쓰기없이길게',
          target: '[가짜] 대상',
          desc: '[가짜] 설명',
          table: { head: ['칸1', '칸2', '칸3', '칸4', '칸5', '칸6'], rows: [['[가짜]', 'a', 'b', 'c', 'd', '[가짜]띄어쓰기없이아주길게이어지는칸글자입니다']] },
          monthly: false,
        },
      ],
    },
    published_at: at(1, 7),
  }),
  post({
    id: 224,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 소식지 자료가 틀린 글',
    body: '[가짜] 일정 종류가 목록에 없는 자료 — 달력 없이 본문만 보여야 합니다.',
    template: 'newsletter',
    template_data: { month: '2027-05', weeks: [], pay: null, holidays: [], events: [nlEv('2027-05-03', 'party', '[가짜] 틀린 종류 일정')], cards: [] },
    published_at: at(1, 6),
  }),
];

/**
 * 설명회·간담회 안내 글(template event_notice, 글 자동화 5단계 화면 ③) 시험 자료 — 모두 [가짜].
 * 일시 · 장소 · 대상 · 종류는 일정(events)에만 두고 글은 event_id 로 잇는다. 정원(capacity)은 일정에 있어도 화면에 나오면 안 된다.
 * 상태는 지금 시각과 견줘 정하므로 먼 미래(2099년)와 지난 해(2020년)를 쓴다.
 *   231 송도 간담회 — 신청 받는 중(신청 마감 5월 13일 23:59, 끝 시각 있음), 다루는 내용 3개
 *   232 송도 설명회 — 신청 마감([마감] 누름), 대상 없음(줄 빼기), 다루는 내용 0개
 *   233 송도 행사 — 끝난 행사(2020년), 다루는 내용 1개
 *   235 송도 설명회 — 안내 글이 없는 일정(글 화면 없음), 신청 마감 8월 18일 23:59. 일정에 적은 설명(body)만 있다
 *   234 통합 설명회(center_id null) — 신청 받는 중, 신청 마감 칸 없음(시작 시각까지) → 5개 센터 공지사항에 함께 보인다
 */
export const EV_OPEN = 'aaaaaaaa-0000-4000-8000-000000000231';
export const EV_CLOSED = 'aaaaaaaa-0000-4000-8000-000000000232';
export const EV_PAST = 'aaaaaaaa-0000-4000-8000-000000000233';
export const EV_HUB = 'aaaaaaaa-0000-4000-8000-000000000234';
/** 안내 글이 없는 송도 일정(관리자 화면이 일정 · 글을 함께 만들기 전에 등록한 옛 일정 꼴) — 센터 공지사항 목록에 카드로 보여야 한다(src/lib/event-cards.ts) */
export const EV_BARE = 'aaaaaaaa-0000-4000-8000-000000000235';
const ev = (fields) => ({
  center_id: 'songdo',
  kind: 'briefing',
  ends_at: null,
  apply_until: null,
  location: null,
  target: null,
  target_grades: [],
  enrolled_only: false,
  body: null,
  capacity: 20,
  is_visible: true,
  is_closed: false,
  status: 'published',
  published_at: at(1, 3),
  updated_at: at(1, 3),
  ...fields,
});
export const FAKE_EVENTS = [
  ev({
    id: EV_OPEN,
    kind: 'meeting',
    title: '[가짜] 중등 학부모 간담회',
    event_at: '2099-05-15T01:30:00.000Z',
    ends_at: '2099-05-15T03:00:00.000Z',
    apply_until: '2099-05-13T14:59:00.000Z',
    location: '송도센터 세미나실',
    target: '[가짜] 중1~중2 학부모',
  }),
  ev({
    id: EV_CLOSED,
    title: '[가짜] 마감된 설명회',
    event_at: '2099-06-05T05:00:00.000Z',
    location: '송도센터 강의실',
    is_closed: true,
  }),
  ev({
    id: EV_PAST,
    kind: 'other',
    title: '[가짜] 지난 행사',
    event_at: '2020-05-16T01:00:00.000Z',
    ends_at: '2020-05-16T03:00:00.000Z',
    location: '송도센터 강당',
    target: '[가짜] 초5~초6 학부모',
  }),
  ev({
    id: EV_HUB,
    center_id: null,
    title: '[가짜] 5개 센터 통합 설명회',
    event_at: '2099-07-10T05:00:00.000Z',
    ends_at: '2099-07-10T07:00:00.000Z',
    location: '[가짜] 통합 강당',
    target: '[가짜] 학부모',
    target_grades: ['초5', '초6', '중1'],
    enrolled_only: true,
  }),
  ev({
    id: EV_BARE,
    title: '[가짜] 안내 글 없는 설명회',
    event_at: '2099-08-20T05:00:00.000Z',
    apply_until: '2099-08-18T14:59:00.000Z',
    location: '송도센터 강의실',
    body: '[가짜] 일정에 적어 둔 설명 문장입니다.',
  }),
];
const evPost = (id, center_id, event_id, title, topics, published_at) =>
  post({
    id,
    type: 'notice',
    center_id,
    category: null,
    title,
    body: `[가짜] ${title} 안내 문장입니다.\n\n[가짜] 둘째 문단: <b>태그</b> & "따옴표"는 글자로 보입니다.`,
    template: 'event_notice',
    template_data: topics === null ? null : { topics },
    event_id,
    published_at,
  });
export const EVENT_POSTS = [
  evPost(231, 'songdo', EV_OPEN, '[가짜] 중등 학부모 간담회 안내', ['[가짜] 중등 평가 방식과 준비 순서', '[가짜] 학년별 수업 흐름', '[가짜] <가정>에서 함께 볼 학습 기록'], at(1, 5)),
  evPost(232, 'songdo', EV_CLOSED, '[가짜] 마감된 설명회 안내', [], at(1, 4)),
  evPost(233, 'songdo', EV_PAST, '[가짜] 지난 행사 안내', ['[가짜] 지난 행사에서 다룬 내용'], at(1, 3)),
  evPost(234, null, EV_HUB, '[가짜] 5개 센터 통합 설명회 안내', null, at(1, 2)),
];

/**
 * 요점 상자 틀(일반 공지 · 수업 살펴보기 · 우수 학습노트, 글 자동화 8단계 src/lib/post-template.ts · post-facts.ts) 시험 글 — 모두 [가짜].
 * 날짜 · 장소 · 대상 · 주제 · 목록 글자는 시험용으로 지어낸 값이다. 사진은 회색 상자(사진 아님).
 * 발행일은 송도 다른 글보다 앞(목록 맨 뒤, 센터 메인 최근 글 칸에 끼지 않게). 경계 입력: 최대 · 값 1개 · 긴 낱말 · 특수 문자 · 틀린 자료.
 *   261 일반 공지 최대 — 알림 종류 · 날짜 범위 · 시간 범위 · 대상 40자 · 장소 · 할 일 3줄(특수 문자 · 긴 낱말)
 *   262 일반 공지 — 시간 형식이 틀린 자료 → 요점 상자 · 목록 없이 본문만
 *   263 수업 살펴보기 최대 — "어떤 수업" 60자 띄어쓰기 없는 낱말 · 학년 범위 · 한 일 6줄 · 가림 기록 photo_checks(모르는 열쇠) · 사진 5장(가장 많은 경우 — 코드에 사진 장수 상한은 없음)
 *   264 우수 학습노트 최대 — 좋은 점 60자 문장 · 단원 · 따라 해 보기 4줄 · 세로로 긴 노트 사진 2장
 * 더 전할 말(AI 메모)은 틀 자료가 아니므로 넣지 않는다(PR #91 채점 문제 1 — 넣어도 버려지는지는 posts.test.ts).
 * 예약 상자: 사진이 있는 수업 살펴보기 · 학습노트는 사진 칸 뒤(글 끝 칸 data-f="tail"), 사진이 없으면 본문 끝.
 *   265 수업 살펴보기 값 1개 — "어떤 수업" 한 줄만(사진 · 목록 없음)
 *   266 우수 학습노트 값 1개 — 좋은 점 한 줄 + 노트 사진 1장
 * 사진은 세 틀 모두 지금처럼 본문 아래 사진 칸(사진 묶음은 얼굴 가리기 계획서 M4 몫).
 *   267 일반 공지 값 1개 — 대상만(알림 종류 없음 → 배지 없음)
 * 경계 화면(PR #91 채점 문제 3):
 *   268 일반 공지 — 요점 칸이 모두 비고 "확인해 주세요"만(요점 상자 없음)
 *   269 일반 공지 — 알림 종류 배지만(값 줄 없음)
 *   270 수업 살펴보기 — 본문 없음 · 요점 상자 바로 아래 소제목 + 번호 목록 · 사진 1장
 *   271 우수 학습노트 — 본문 · 목록 없음 · 요점 상자 바로 아래 사진 2장
 * 정리 그림(자료로 만들기 W-I, src/lib/post-visuals.ts — template_data 의 선택 열쇠 points 0~3 · timeline 0~10):
 *   281 수업 살펴보기 최대 — 요점 상자 + 핵심 요점 3줄(60자 긴 낱말 포함) + 주요 일정 10건(기간 · 공개 연도와 다른 해 · 40자 띄어쓰기 없는 일정 제목)
 *   282 우수 학습노트 최소 — 좋은 점 한 줄 + 핵심 요점 1줄 + 주요 일정 1건
 *   발행일은 271 보다 앞(목록 맨 뒤, 센터 메인 최근 글 칸에 끼지 않게).
 */
export const LONG_FACT_LINE = '[가짜]띄어쓰기없이아주길게이어지는목록한줄로칸의폭을넘기려는시험용글자입니다';
/** 40자(대상 · 단원 한도) 띄어쓰기 없는 낱말 */
export const LONG_FACT_TOPIC = '[가짜]띄어쓰기없이아주길게이어지는수업주제로칸폭을넘기려는시험용글자입니다끝까지'.slice(0, 40);
/** 60자(어떤 수업이었나요? · 이 노트의 좋은 점 한도) 띄어쓰기 없는 낱말 */
export const LONG_FACT_LESSON = '[가짜]띄어쓰기없이아주길게이어지는수업한줄설명으로요점상자의칸폭을넘기려는시험용글자입니다여기서부터는육십자를채우려는뒷부분'.slice(0, 60);
/** 60자 띄어쓰기 있는 문장(줄바꿈 모양 보기) */
export const LONG_FACT_SENTENCE = '[가짜] 개념마다 색을 나눠 적고, 틀린 문제 옆에 왜 틀렸는지 한 줄씩 꼭 남겨 두어 다시 볼 때 편합니다';
const photo = (n, fields = {}) => ({ url: `${GRAY}?p${n}`, alt: `[가짜] 얼굴을 가린 수업 사진 ${n}`, width: 1200, height: 800, ...fields });
const note = (n) => ({ url: `${TALL}?n${n}`, alt: `[가짜] 이름을 가린 노트 사진 ${n}`, width: 900, height: 1200 });
export const FACTS_POSTS = [
  post({
    id: 261,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 일반 공지 요점 상자',
    body: '[가짜] 일반 공지 시험 글의 안내 문장입니다.\n[가짜] 같은 문단 둘째 줄: <b>태그</b> & "따옴표"는 글자로 보입니다.',
    template: 'general_notice',
    template_data: {
      kind: '일정 변경',
      start_date: '2027-06-07',
      end_date: '2027-06-09',
      start_time: '09:00',
      end_time: '18:00',
      target: LONG_FACT_TOPIC,
      place: '[가짜] 송도센터 <본관> & 별관',
      todos: ['[가짜] 보강 일정은 다음 주 공지를 확인해 주세요.', LONG_FACT_LINE, '[가짜] "따옴표" & <꺾쇠> 글자'],
    },
    images: [photo(1, { alt: '[가짜] 안내 그림' })],
    published_at: at(0, 9),
  }),
  post({
    id: 262,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 일반 공지 형식이 틀린 시간',
    body: '[가짜] 시간 형식이 틀린 틀 자료 — 요점 상자 없이 본문만 보여야 합니다.',
    template: 'general_notice',
    template_data: { kind: '안내', start_time: '아침 9시', todos: [] },
    published_at: at(0, 8),
  }),
  post({
    id: 263,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 수업 살펴보기 요점 상자',
    body: '[가짜] 수업 살펴보기 시험 글의 안내 문장입니다.\n\n[가짜] 둘째 문단: <b>태그</b> & "따옴표"는 글자로 보입니다.',
    template: 'class_look',
    template_data: {
      lesson: LONG_FACT_LESSON,
      subject: '수학',
      grade: '초5~초6',
      activities: ['[가짜] 한 일 하나', '[가짜] 한 일 둘', LONG_FACT_LINE, '[가짜] <한 일> & "넷"', '[가짜] 한 일 다섯', '[가짜] 한 일 여섯'],
      photo_checks: [{ url: `${GRAY}?p1`, faces: 2, boxes: [[10, 20, 30, 40]], auto: true, none: false }],
    },
    images: [photo(1), photo(2, { alt: '' }), photo(3), photo(4), photo(5)],
    published_at: at(0, 7),
  }),
  post({
    id: 264,
    type: 'story',
    center_id: 'songdo',
    category: '학습노트 및 우수일기',
    title: '[가짜] 우수 학습노트 요점 상자',
    body: '[가짜] 우수 학습노트 시험 글의 안내 문장입니다.',
    template: 'study_note',
    template_data: {
      strength: LONG_FACT_SENTENCE,
      subject: '과학',
      unit: '[가짜] 물질의 상태 변화',
      practice: ['[가짜] 따라 해 보기 하나', '[가짜] 따라 해 보기 둘', '[가짜] 따라 해 보기 셋', '[가짜] 따라 해 보기 넷'],
    },
    images: [note(1), note(2)],
    published_at: at(0, 6),
  }),
  post({
    id: 265,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 수업 살펴보기 한 줄만',
    body: '[가짜] 어떤 수업이었는지 한 줄만 넣은 수업 살펴보기 글입니다.',
    template: 'class_look',
    template_data: { lesson: '[가짜] 분수의 덧셈을 그림으로 익힌 수업' },
    published_at: at(0, 5),
  }),
  post({
    id: 266,
    type: 'story',
    center_id: 'songdo',
    category: '학습노트 및 우수일기',
    title: '[가짜] 우수 학습노트 좋은 점과 사진 한 장',
    body: '[가짜] 좋은 점 한 줄과 노트 사진 한 장만 넣은 글입니다.',
    template: 'study_note',
    template_data: { strength: '[가짜] 풀이 순서를 번호로 적었습니다' },
    images: [note(1)],
    published_at: at(0, 4),
  }),
  post({
    id: 267,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 일반 공지 대상만',
    body: '[가짜] 대상만 넣은 일반 공지입니다.',
    template: 'general_notice',
    template_data: { target: '[가짜] 중등 전체 반' },
    published_at: at(0, 3),
  }),
  post({
    id: 268,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 일반 공지 할 일만',
    body: '[가짜] 학부모님이 할 일만 넣은 일반 공지입니다.',
    template: 'general_notice',
    template_data: { todos: ['[가짜] 할 일 하나', '[가짜] 할 일 둘'] },
    published_at: at(0, 2),
  }),
  post({
    id: 269,
    type: 'notice',
    center_id: 'songdo',
    category: null,
    title: '[가짜] 일반 공지 알림 종류만',
    body: '[가짜] 알림 종류만 고른 일반 공지입니다.',
    template: 'general_notice',
    template_data: { kind: '휴원' },
    published_at: at(0, 1),
  }),
  post({
    id: 270,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 수업 살펴보기 본문 없음',
    body: '',
    template: 'class_look',
    template_data: { lesson: '[가짜] 본문 없이 목록만 넣은 수업', activities: ['[가짜] 한 일 하나', '[가짜] 한 일 둘'] },
    images: [photo(1)],
    published_at: at(0, 0),
  }),
  post({
    id: 271,
    type: 'story',
    center_id: 'songdo',
    category: '학습노트 및 우수일기',
    title: '[가짜] 우수 학습노트 본문 없음',
    body: '',
    template: 'study_note',
    template_data: { strength: '[가짜] 본문 없이 사진만 붙은 노트', subject: '수학' },
    images: [note(1), note(2)],
    published_at: at(-1, 23),
  }),
  post({
    id: 281,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 수업 살펴보기 정리 그림 최대',
    body: '[가짜] 핵심 요점 3줄과 주요 일정 10건을 넣은 정리 그림 시험 글입니다.',
    template: 'class_look',
    template_data: {
      lesson: '[가짜] 분수와 소수를 오가며 푼 수업',
      subject: '수학',
      grade: '초5',
      points: ['[가짜] 분수를 소수로 바꾸는 순서를 익혔습니다', LONG_FACT_LESSON, '[가짜] "따옴표" & <꺾쇠> 글자'],
      timeline: [
        { date: '2026-11-02', label: '[가짜] 2학기 2차 수업 시작' },
        { date: '2026-11-09', end_date: '2026-11-13', label: '[가짜] 단원 점검 주간' },
        { date: '2026-11-16', label: LONG_FACT_TOPIC },
        { date: '2026-11-23', label: '[가짜] <학부모> & "상담" 주간' },
        { date: '2026-11-30', label: '[가짜] 보강 수업' },
        { date: '2026-12-07', end_date: '2026-12-11', label: '[가짜] 기말 대비 주간' },
        { date: '2026-12-14', label: '[가짜] 겨울 방학 특강 안내' },
        { date: '2026-12-21', end_date: '2026-12-21', label: '[가짜] 같은 날 끝나는 일정' },
        { date: '2026-12-28', end_date: '2027-01-08', label: '[가짜] 해를 넘기는 겨울 특강' },
        { date: '2027-03-02', label: '[가짜] 새 학기 개강' },
      ],
    },
    published_at: at(-1, 22),
  }),
  post({
    id: 282,
    type: 'story',
    center_id: 'songdo',
    category: '학습노트 및 우수일기',
    title: '[가짜] 우수 학습노트 정리 그림 최소',
    body: '[가짜] 핵심 요점 1줄과 주요 일정 1건만 넣은 정리 그림 시험 글입니다.',
    template: 'study_note',
    template_data: {
      strength: '[가짜] 풀이마다 확인 칸을 두었습니다',
      points: ['[가짜] 틀린 문제는 다음 날 다시 풉니다'],
      timeline: [{ date: '2026-11-20', label: '[가짜] 노트 점검' }],
    },
    published_at: at(-1, 21),
  }),
];

/**
 * 통합 입시정보 틀(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-D · 1-J (3) 경계 벌): 가짜 글 311~316.
 * 311 최소(분류 · 주제만, V1) · 312 값 1개씩(V2) · 313 최대(학교 10 · 일정 10줄 · 요점 6 · 출처 링크 · 소제목 단락 5개, V3) ·
 * 314 긴 낱말 · 특수 표기 · 공개 연도와 다른 일정 연도 · 출처 이름만(V7) · 315 틀린 자료(출처 주소 javascript: — 본문만) ·
 * 316 은 "사진 위에 제목 얹지 않기"를 켠 글(src/lib/cover-plain.ts — 빌드한 카드 시험).
 * 316 본문 아래 사진(예약 상자는 사진 뒤 글 끝 칸). 발행일은 301 · 302 보다 앞이라 목록 · 통합 메인에서 그 뒤에 온다.
 * 학교 · 날짜 · 전형 이름은 모두 지어낸 시험용 값이다([가짜]).
 */
export const ADM_LONG_SCHOOL = '[가짜]띄어쓰기없이아주길게이어지는학교이름으로칸폭을넘기려는시험글자입니다'.slice(0, 40);
const admSched = (label, start_date, fields = {}) => ({ label, start_date, end_date: '', time: '', note: '', ...fields });
const admBody = (n) =>
  Array.from({ length: n }, (_, i) => `## [가짜] 소제목 ${i + 1}\n\n[가짜] 이 단락은 시험용 문장입니다. 전형 흐름과 준비할 점을 차례로 적은 것처럼 보이도록 두 문장으로 씁니다.`).join('\n\n');
const admPost = (id, category, title, template_data, fields = {}) =>
  post({ id, type: 'admission', center_id: null, category, title, summary: `${title} 요약`, template: 'admission_info', template_data, ...fields });
export const ADMISSION_POSTS = [
  admPost(311, '일반', '[가짜] 입시정보 최소 입력', { topic: '[가짜] 입시 준비 첫걸음' }, { body: admBody(1), published_at: at(9) }),
  admPost(
    312,
    '과학고',
    '[가짜] 입시정보 값 하나씩',
    {
      topic: '[가짜] 과학고 전형 한 줄',
      schools: ['[가짜] 가나과학고'],
      schedules: [admSched('[가짜] 원서 접수', '2026-12-01')],
      points: ['[가짜] 1단계 서류 평가'],
      source_name: '',
      source_url: '',
    },
    { body: admBody(2), published_at: at(8) },
  ),
  admPost(
    313,
    '과학고',
    '[가짜] 입시정보 최대 입력',
    {
      topic: '[가짜] 과학고 자기주도학습전형 정리',
      schools: [ADM_LONG_SCHOOL, ...Array.from({ length: 9 }, (_, i) => `[가짜] 학교 ${i + 1} 과학고등학교`)],
      schedules: Array.from({ length: 10 }, (_, i) =>
        admSched(`[가짜] ${i + 1}단계 일정 이름이 조금 긴 경우`, `2026-12-${String(i + 1).padStart(2, '0')}`, {
          end_date: `2026-12-${String(i + 3).padStart(2, '0')}`,
          time: '09:00',
          note: '[가짜] 온라인 접수 · 방문 접수 함께 받음',
        }),
      ),
      points: Array.from({ length: 6 }, (_, i) => `[가짜] 요점 ${i + 1}: 서류 평가와 출석 면담을 거쳐 최종 선발합니다`),
      source_name: '[가짜] 가나과학고 2027학년도 입학전형 요강',
      source_url: 'https://example.com/fake/admission?year=2027&type=1',
    },
    { body: admBody(5), published_at: at(7) },
  ),
  admPost(
    314,
    '영재교육원',
    '[가짜] 입시정보 긴 낱말',
    {
      topic: '[가짜] 긴 낱말 시험',
      schools: [ADM_LONG_SCHOOL, '[가짜] 다라영재교육원'],
      schedules: [
        admSched(LONG_FACT_TOPIC, '2027-01-04', { end_date: '2027-01-04', time: '14:30', note: '[가짜] (온라인) · 방문 ~ "현장" & <확인>' }),
        admSched('[가짜] 합격자 발표', ''),
      ],
      points: [LONG_FACT_LINE],
      source_name: '[가짜] 다라영재교육원 모집 요강',
      source_url: '',
    },
    { body: admBody(1), published_at: at(6) },
  ),
  admPost(
    315,
    '영재학교',
    '[가짜] 입시정보 틀린 자료',
    { topic: '[가짜] 틀린 자료', schools: ['[가짜] 학교'], source_name: '[가짜] 출처', source_url: 'javascript:window.__xss=1' },
    { body: admBody(1), published_at: at(5) },
  ),
  admPost(
    316,
    '일반',
    '[가짜] 입시정보 사진 있음',
    { topic: '[가짜] 사진 있는 글', schedules: [admSched('[가짜] 설명회', '2026-12-05', { time: '10:00' })], cover_plain: true },
    { body: admBody(1), images: [{ url: `${GRAY}?a1`, alt: '[가짜] 학원과 사람이 보이지 않는 안내 사진', width: 1200, height: 800 }], published_at: at(4) },
  ),
];

/**
 * W-HUB 내신 우수자 명단(whub-ingest 유형 C) 화면 확인용 [가짜] 글 — 1줄(291) · 34줄(292, W-HUB 가운데값) · 240줄(293, W-HUB 최대), 김포한강.
 * 본문은 whub-ingest 가 실제로 만드는 글 그대로(render.ts — 접는 명단). 이름 · 학교는 지어낸 값(whub-ingest/test-fixtures.mjs).
 * 기본 가짜 빌드에는 넣지 않는다(센터별 글 수 · "준비 중입니다" 시험을 바꾸지 않게). FAKE_ROSTER=1 node scripts/build-fake.mjs 일 때만 든다.
 */
async function rosterPosts() {
  const { parseRequest } = await import('../supabase/functions/whub-ingest/request.ts');
  const { renderPost } = await import('../supabase/functions/whub-ingest/render.ts');
  const { honorsListBody, ROSTER_CASES } = await import('../supabase/functions/whub-ingest/test-fixtures.mjs');
  return Object.values(ROSTER_CASES).map((counts, i) => {
    const req = parseRequest(honorsListBody({}, counts)).value;
    const r = renderPost(req);
    return post({ id: 291 + i, type: 'story', center_id: 'gimpo', category: '내신 우수자', title: `[가짜] ${r.title}`, summary: r.summary, body: r.body, consent_confirmed: true, published_at: at(3, i + 1) });
  });
}
export const ROSTER_POSTS = process.env.FAKE_ROSTER === '1' ? await rosterPosts() : [];

/**
 * W-HUB 내신분석(whub-ingest 유형 A) 25문항 상세 화면 확인용 글 — 294(받은 글 그대로) · 295(가짜 AI 답으로 다듬은 글) · 296(글 번호 · 빈 난이도가 섞인 W-HUB 실제 꼴). 본문은 render.ts 가 실제로 만드는 글이다.
 * 기본 가짜 빌드에는 넣지 않는다. FAKE_EXAM=1 node scripts/build-fake.mjs 일 때만 든다(자료: whub-ingest/exam-fixtures.mjs examDetailBody).
 */
async function examPosts() {
  const { parseRequest } = await import('../supabase/functions/whub-ingest/request.ts');
  const { renderPost } = await import('../supabase/functions/whub-ingest/render.ts');
  const { polishAnalysis } = await import('../supabase/functions/whub-ingest/polish.ts');
  const { examDetailBody, examWhubBody, polishDeps, POLISH_ENV } = await import('../supabase/functions/whub-ingest/exam-fixtures.mjs');
  const story = (id, req) => {
    const r = renderPost(req);
    return post({ id, type: 'story', center_id: 'cheongna', category: '내신분석', title: r.title, summary: r.summary, body: r.body, published_at: at(4, id - 290) });
  };
  const received = parseRequest(examDetailBody()).value;
  const polished = await polishAnalysis({ req: received, env: POLISH_ENV, deps: polishDeps(), centerNames: [], now: Date.now, log: () => {} });
  if (polished.note?.state !== 'polished') throw new Error(`가짜 글 295: 다듬지 못함(${polished.note?.code})`);
  return [story(294, received), story(295, polished.req), story(296, parseRequest(examWhubBody()).value)];
}
export const EXAM_POSTS = process.env.FAKE_EXAM === '1' ? await examPosts() : [];

/**
 * 본문 사진 묶음(수업 살펴보기 P1, 계획서 Kc7Lq2Wx9Tn4Rb8 8절) 가짜 글 251 · 252 — 송도 센터 이야기 수업 살펴보기.
 * 사진은 사람 사진이 아니라 저장소에 이미 있는 꾸밈 정물 그림(public/img, 사람 · 글자 없음)을 관리자 사진 칸과 같은 이름 꼴로 내준다:
 * 원본 {폴더}/{uuid}.webp(900px 판) + 작은 판 {uuid}.w800.webp(480px 판). 세로 사진 자리는 회색 세로 상자(TALL)를 같은 꼴로.
 *   251 사진 6장: 도입 → [이미지 1 2](2장) + 설명 → [이미지 3 4 5 6](4장) + 설명 → 마무리
 *   252 사진 12장: 도입 → 이어진 줄 [이미지 1]~[이미지 3](3장) + 설명 → [이미지 4 5 6 7 8 9](6장, 5번은 세로) + 설명 → 마무리,
 *       본문에 넣지 않은 10~12번은 본문 아래 묶음(3장)
 * 발행일은 다른 송도 센터 이야기보다 앞(센터 메인 최근 글 칸에 끼지 않게).
 */
// 운영 저장소 꼴 주소(아래 STORAGE_COVER_PATH 와 같은 까닭) — 빌드가 본문 사진의 작은 판(/_covers/)을 만든다
const BUNDLE_DIR = '/storage/v1/object/public/media/fake/songdo/posts/2026/';
const BUNDLE_ART = [
  'post-class', 'post-analysis', 'post-notice', 'notice-class-a', 'notice-class-b', 'notice-newsletter-a',
  'notice-event-a', 'notice-event-b', 'notice-general-a', 'notice-general-b', 'notice-newsletter-b', 'notice-briefing-a',
];
const bundleUuid = (n) => `b0000000-0000-4000-8000-${String(250 + n).padStart(12, '0')}`;
const artFile = (name, w) => readFileSync(new URL(`../public/img/${name}-${w}.webp`, import.meta.url));
/**
 * 운영 저장소 꼴 주소의 대표 이미지(입시정보 301) — 빌드가 작은 판(/_covers/)을 만드는지 보는 그림(src/lib/cover-copies.ts, 성능 점검 2026-12-23).
 * 운영처럼 `${PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/` 아래 900px WebP. 다른 가짜 그림(/fake/…)은 작은 판을 만들지 않는다.
 * 경로에 /fake/ 를 넣어 브라우저 시험들의 가짜 그림 길(주소에 /fake/ 가 든 요청 → FAKE_FILES)이 그대로 받아 준다.
 */
export const STORAGE_COVER_PATH = '/storage/v1/object/public/media/fake/hub/c0000000-0000-4000-8000-000000000301.webp';
FAKE_FILES[STORAGE_COVER_PATH] = { type: 'image/webp', body: artFile('post-analysis', 900) };
/** n번째(1부터) 묶음 시험 사진. tall: 세로 상자 */
const bundlePhoto = (n, { tall = false } = {}) => {
  const id = bundleUuid(n);
  const url = `${FAKE_URL}${BUNDLE_DIR}${id}.webp`;
  return tall
    ? { url, alt: `[가짜] 묶음 시험 세로 그림 ${n}`, width: 900, height: 1200, thumb: `${FAKE_URL}${BUNDLE_DIR}${id}.w800.webp` }
    : { url, alt: `[가짜] 묶음 시험 꾸밈 그림 ${n}`, width: 900, height: 600, thumb: `${FAKE_URL}${BUNDLE_DIR}${id}.w800.webp` };
};
export const BUNDLE_TALL = 5;
for (let n = 1; n <= 12; n += 1) {
  const id = bundleUuid(n);
  if (n === BUNDLE_TALL) {
    FAKE_FILES[`${BUNDLE_DIR}${id}.webp`] = FAKE_FILES[TALL_PATH];
    FAKE_FILES[`${BUNDLE_DIR}${id}.w800.webp`] = FAKE_FILES[TALL_PATH];
  } else {
    FAKE_FILES[`${BUNDLE_DIR}${id}.webp`] = { type: 'image/webp', body: artFile(BUNDLE_ART[n - 1], 900) };
    FAKE_FILES[`${BUNDLE_DIR}${id}.w800.webp`] = { type: 'image/webp', body: artFile(BUNDLE_ART[n - 1], 480) };
  }
}
const BUNDLE_LOOK = { subject: '과학', grade: '초5', activities: ['[가짜] 재료 살펴보기', '[가짜] 직접 해 보기', '[가짜] 결과 나누기'] };
export const BUNDLE_POSTS = [
  post({
    id: 251,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 사진 묶음 수업 살펴보기 6장',
    summary: '[가짜] 사진 여섯 장을 두 묶음으로 보인 시험 글입니다.',
    body: [
      '[가짜] 사진 묶음 시험 글의 도입 문단입니다.',
      '',
      '[이미지 1 2]',
      '[가짜] 첫 단계 설명입니다. 두 장을 나란히 보입니다.',
      '',
      '[이미지 3 4 5 6]',
      '[가짜] 둘째 단계 설명입니다. 네 장을 두 줄로 보입니다.',
      '',
      '[가짜] 마무리 문단입니다.',
    ].join('\n'),
    template: 'class_look',
    template_data: { lesson: '[가짜] 사진 여섯 장 묶음 시험 수업', ...BUNDLE_LOOK },
    images: Array.from({ length: 6 }, (_, i) => bundlePhoto(i + 1)),
    published_at: at(0, 3),
  }),
  post({
    id: 252,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 사진 묶음 수업 살펴보기 12장',
    summary: '[가짜] 사진 열두 장을 세 묶음으로 보인 시험 글입니다.',
    body: [
      '[가짜] 사진 묶음 시험 글의 도입 문단입니다.',
      '',
      '[이미지 1]',
      '[이미지 2]',
      '[이미지 3]',
      '[가짜] 첫 단계 설명입니다. 이어 적은 사진 줄 세 개가 한 묶음입니다.',
      '',
      '[이미지 4 5 6 7 8 9]',
      '[가짜] 둘째 단계 설명입니다. 여섯 장 가운데 한 장은 세로 그림입니다.',
      '',
      '[가짜] 마무리 문단입니다. 본문에 넣지 않은 세 장은 아래에 묶음으로 붙습니다.',
    ].join('\n'),
    template: 'class_look',
    template_data: { lesson: '[가짜] 사진 열두 장 묶음 시험 수업', ...BUNDLE_LOOK },
    images: Array.from({ length: 12 }, (_, i) => bundlePhoto(i + 1, { tall: i + 1 === BUNDLE_TALL })),
    published_at: at(0, 2),
  }),
];

/**
 * [참고] 개념 상자(수업 살펴보기 P2, src/lib/post-concept.ts). 발행일은 가장 오래된 글보다 앞(목록 맨 뒤 — 다른 시험의 최근 글 칸에 끼지 않게).
 *   241 손으로 쓴 글 — 본문 `## [참고] …` + `### 용어 뜻 · 원리 · 생활 속 예`, 요점 상자 자료 없음(운영 [샘플] 글 6번과 같은 짜임)
 *   242 AI 글 — 요점 상자 + template_data.concept 비교 카드(compare) · 사진 묶음 2개
 *   243 AI 글 — template_data.concept 흐름 카드(flow, 4칸) · 긴 낱말
 */
export const CONCEPT_POSTS = [
  post({
    id: 241,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 참고 상자 손으로 쓴 글',
    summary: '[가짜] 본문 끝에 [참고] 소제목을 직접 적은 수업 살펴보기 시험 글입니다.',
    body: [
      '[가짜] 소금과 설탕이 물에 녹는 모습을 견주어 본 수업입니다.',
      '',
      '[이미지 1 2]',
      '',
      '[가짜] 같은 양의 물에 소금과 설탕을 한 숟가락씩 넣고 젓는 횟수를 세었습니다.',
      '',
      '[가짜] 녹는 빠르기가 다른 까닭을 모둠마다 이야기했습니다.',
      '',
      '## [참고] [가짜] 용해란?',
      '',
      '### 용어 뜻',
      '[가짜] 한 물질이 다른 물질에 고르게 섞여 녹아 들어가는 것을 **용해**라고 합니다.',
      '',
      '### 원리',
      '[가짜] 녹는 물질의 알갱이가 물 알갱이 사이로 고르게 퍼집니다.',
      '[가짜] 같은 문단 둘째 줄입니다.',
      '',
      '### 생활 속 예',
      '- [가짜] 코코아 가루가 따뜻한 우유에 녹습니다.',
      '- [가짜] 설탕물을 저으면 더 빨리 녹습니다.',
    ].join('\n'),
    template: 'class_look',
    template_data: { photo_checks: [] },
    images: [bundlePhoto(1), bundlePhoto(2)],
    published_at: at(-2, 3),
  }),
  post({
    id: 242,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 참고 상자 AI 글 비교 카드',
    summary: '[가짜] AI 가 쓴 모양(template_data.concept 비교 카드)의 수업 살펴보기 시험 글입니다.',
    body: [
      '[가짜] 전지와 전구를 잇는 방법을 바꾸어 밝기를 견주었습니다.',
      '[이미지 1 2]',
      '[가짜] 전구 두 개를 한 줄로 이었더니 하나만 이었을 때보다 어두웠습니다.',
      '[이미지 3 4]',
      '[가짜] 전구를 나란히 이었더니 두 전구가 모두 밝았습니다.',
      '[가짜] 잇는 방법에 따라 밝기가 달라진다는 것을 알았습니다.',
    ].join('\n\n'),
    template: 'class_look',
    template_data: {
      lesson: '[가짜] 전기 회로 잇는 방법 견주기',
      subject: '과학',
      grade: '초5',
      activities: ['[가짜] 한 줄로 잇기', '[가짜] 나란히 잇기'],
      concept: {
        title: '[가짜] 직렬연결과 병렬연결이란?',
        card: {
          kind: 'compare',
          subtitle: '[가짜] 전구를 잇는 두 가지 방법',
          left: { label: '[가짜] 직렬', line: '[가짜] 한 줄로 이어 어두워짐' },
          right: { label: '[가짜] 병렬', line: '[가짜] 나란히 이어 밝기 그대로' },
          band: '[가짜] 잇는 방법이 밝기를 바꿉니다',
        },
        definition: '[가짜] 전구를 한 줄로 잇는 것을 직렬연결, 여러 갈래로 나란히 잇는 것을 병렬연결이라고 합니다.',
        principle: '[가짜] 병렬연결은 전구마다 전지와 따로 이어져 있어 밝기가 줄지 않습니다.',
        examples: ['[가짜] 집 안 전등은 하나가 꺼져도 다른 전등이 켜져 있습니다.'],
        ai: true,
        checked_by_teacher: true,
      },
    },
    images: [bundlePhoto(3), bundlePhoto(4), bundlePhoto(6), bundlePhoto(7)],
    published_at: at(-2, 2),
  }),
  post({
    id: 243,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '[가짜] 참고 상자 AI 글 흐름 카드',
    summary: '[가짜] AI 가 쓴 모양(흐름 카드 4칸)의 수업 살펴보기 시험 글입니다.',
    body: ['[가짜] 쌓기나무로 모양을 만들고 개수를 세는 방법을 찾았습니다.', '[이미지 1 2]', '[가짜] 층마다 나누어 세면 빠뜨리지 않았습니다.'].join('\n\n'),
    template: 'class_look',
    template_data: {
      lesson: '[가짜] 쌓기나무 개수 세기',
      concept: {
        title: '[가짜] 층별로세기란?',
        card: {
          kind: 'flow',
          steps: [
            { label: '[가짜] 예상', line: '[가짜] 몇 개일지 어림하기' },
            { label: '[가짜] 쌓기', line: '[가짜]띄어쓰기없이아주길게이어지는칸한줄' },
            { label: '[가짜] 세기', line: '[가짜] 층마다 나누어 세기' },
            { label: '[가짜] 정리', line: '[가짜] 층별 개수를 더하기' },
          ],
          band: '[가짜] 층마다 나누면 빠뜨리지 않습니다',
        },
        definition: '[가짜] 쌓은 모양을 층마다 나누어 개수를 세는 방법입니다.',
        principle: '',
        examples: ['[가짜] 계단 모양 블록을 셀 때 아래층부터 셉니다.', '[가짜] 상자를 쌓은 창고에서 층마다 셉니다.'],
        ai: true,
        checked_by_teacher: true,
      },
    },
    images: [bundlePhoto(8), bundlePhoto(9)],
    published_at: at(-2, 1),
  }),
];

export const FAKE_POSTS = [
  post({
    id: 101,
    type: 'story',
    center_id: 'songdo',
    category: '내신분석',
    title: '[가짜] 2학기 기말 수학 내신분석',
    summary: '[가짜] 목록·검색 설명으로 쓰이는 요약 문장입니다.',
    cover_url: GRAY,
    images: [
      { url: GRAY, alt: '[가짜] 본문 이미지 설명 1', width: 1200, height: 800 },
      { url: `${GRAY}?2`, alt: '[가짜] 본문 이미지 설명 2', width: 1200, height: 800 },
    ],
    attachments: [{ url: `${FAKE_URL}/fake/analysis.pdf`, name: '[가짜] 분석표.pdf' }],
    body: [
      '[가짜] 첫 문단입니다.',
      '같은 문단의 둘째 줄입니다.',
      '',
      '## [가짜] 소제목',
      '- 첫째 항목',
      '- **굵은** 항목',
      '',
      '[이미지 1]',
      '',
      '자세한 안내는 [링크](https://example.com/guide) 를 보세요.',
    ].join('\n'),
    pinned: true,
    published_at: at(20),
    updated_at: at(21),
  }),
  post({
    id: 102,
    type: 'story',
    center_id: 'songdo',
    category: '내신 우수자',
    title: '[가짜] 내신 우수자 소식',
    // 접는 명단(whub-ingest 유형 C 와 같은 꼴) — 센터 이야기 카드 명단 표 미리보기(card-table.ts, 6줄 가운데 앞 4줄 · 총 6건). 이름 · 학교는 지어낸 값
    body: [
      '[가짜] 동의 확인을 받은 글이라는 가정의 시험용 본문입니다.',
      '',
      '::: 명단 펼침: [가짜] 중2 수학 내신 우수자 · 6명',
      '| 이름 | 학교 | 학년 | 점수 |',
      '| --- | --- | --- | --- |',
      '| 김*준 | [가짜]송도중 | 중2 | 100 |',
      '| 이*서 | [가짜]해송중 | 중2 | 98 |',
      '| 박*윤 | [가짜]신정중 | 중2 | 97 |',
      '| 최*우 | [가짜]송도중 | 중2 | 96 |',
      '| 정*아 | [가짜]해송중 | 중2 | 95 |',
      '| 한*민 | [가짜]신정중 | 중2 | 95 |',
      ':::',
    ].join('\n'),
    consent_confirmed: true,
    published_at: at(18),
  }),
  // 내신분석 표 글(사진 · 대표 이미지 없음) — 센터 이야기 카드 표 미리보기(소제목이 표 제목, 5줄 가운데 앞 4줄). 굵게 · 링크는 글자만
  post({
    id: 109,
    type: 'story',
    center_id: 'songdo',
    category: '내신분석',
    title: '[가짜] 중2 2학기 기말 수학 단원별 문항',
    body: [
      '[가짜] 단원별 문항 수와 배점을 정리한 시험용 본문입니다.',
      '',
      '## [가짜] 단원별 문항',
      '| 단원 | 문항 수 | 배점 | 비고 |',
      '| --- | --- | --- | --- |',
      '| [가짜] 수와 연산 | 6 | 24 | **서술형 1** |',
      '| [가짜] 문자와 식 | 5 | 22 | |',
      '| [가짜] 일차함수와 그래프 | 7 | 30 | [풀이](https://example.com/guide) |',
      '| [가짜] 확률 | 4 | 16 | |',
      '| [가짜] 통계 | 3 | 8 | |',
    ].join('\n'),
    published_at: at(17),
  }),
  // 첫 사진 카드(대표 이미지 없음 · 글 안 사진 한 장 → 카드 그림 칸, card-table.ts storyFace)
  post({ id: 103, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '[가짜] 수업 살펴보기 분류 글', body: '[가짜] 본문', images: [photo(1)], published_at: at(16) }),
  post({ id: 104, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 센터 이모저모 소식', body: '[가짜] 본문', published_at: at(14) }),
  post({
    id: 105,
    type: 'story',
    center_id: 'songdo',
    category: '수업 살펴보기',
    title: '<img src=x onerror="window.__xss=1">[가짜] 태그가 든 제목',
    body: '<script>window.__xss=1</script>\n<b>굵게 아님</b> [눌러](javascript:window.__xss=1)',
    published_at: at(12),
  }),
  post({ id: 106, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '[가짜] 임시저장 글', body: '보이면 안 됨', status: 'draft', published_at: null }),
  post({ id: 107, type: 'story', center_id: 'cheongna', category: '센터 이모저모', title: '[가짜] 청라 이모저모', body: '[가짜] 본문', published_at: at(10) }),
  post({ id: 201, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 송도 고정 공지', body: '[가짜] 공지 본문', pinned: true, published_at: at(5) }),
  post({ id: 202, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 송도 공지', body: '[가짜] 공지 본문', published_at: at(19) }),
  post({ id: 203, type: 'notice', center_id: null, category: null, title: '[가짜] 통합 공지', body: '[가짜] 5개 센터 공통 공지 본문', published_at: at(17) }),
  // 일반 공지의 기본 사진은 제목 · 요약 낱말로 고른다(src/lib/notice-photo.ts): 209 요약 "특강" → 행사 사진(제목엔 낱말 없음). 번호 204 · 205 는 브라우저 시험의 빌드 뒤 글이 쓴다.
  // 발행일은 안내 글(231~234)보다 앞(목록 뒤쪽, 센터 메인 최근 글 칸에 끼지 않게). 송도 + 통합 공지가 20건(한 쪽)을 넘지 않게 한 건만.
  post({ id: 209, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 겨울방학 일정 알림', summary: '[가짜] 겨울방학 특강 일정을 알려 드립니다.', body: '[가짜] 공지 본문', published_at: at(1, 1) }),
  post({
    id: 301,
    type: 'admission',
    center_id: null,
    category: '영재학교',
    title: '[가짜] 영재학교 입시정보',
    summary: '[가짜] 입시정보 요약',
    cover_url: `${FAKE_URL}${STORAGE_COVER_PATH}`,
    // 대표 이미지와 같은 사진이 본문 아래에도(글 21 꼴) — 본문 그림도 작은 판에서 고르는지(PR 324 채점 D2)
    images: [{ url: `${FAKE_URL}${STORAGE_COVER_PATH}`, alt: '[가짜] 입시정보 대표 사진', width: 900, height: 600 }],
    body: '[가짜] 입시정보 본문입니다.\n\n### [가짜] 작은 소제목\n1. 하나\n2. 둘',
    published_at: at(22),
  }),
  post({ id: 302, type: 'admission', center_id: null, category: '과학고', title: '[가짜] 과학고 입시정보', body: TABLE_BODY, published_at: at(15) }),
  ...CLASS_POSTS,
  ...NL_POSTS,
  ...EVENT_POSTS,
  ...FACTS_POSTS,
  ...ADMISSION_POSTS,
  ...ROSTER_POSTS,
  ...EXAM_POSTS,
  ...BUNDLE_POSTS,
  ...CONCEPT_POSTS,
];

/** 빌드 뒤에 발행된 글(정적 페이지 없음) — 브라우저 가로채기 시험에서만 더한다. */
export const LATE_POSTS = [
  post({ id: 108, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 빌드 뒤 발행된 글', body: '[가짜] 대체 주소로 그려지는 본문\n\n<script>window.__xss=1</script>', published_at: at(25) }),
];

/**
 * 가짜 DB 에서 감출 센터(is_visible = false). 기본은 없음 = 다섯 센터 모두 켠 상태(산본 화면 시험이 이 상태를 쓴다 —
 * 폴백 JSON 의 is_visible 과 무관). 감춘 상태 시험: FAKE_HIDDEN_CENTERS=sanbon node scripts/build-fake.mjs
 * → FAKE_HIDDEN_CENTERS=sanbon npm run verify -- --fake --all (같은 값을 빌드 · verify 둘 다에 준다).
 */
export const FAKE_HIDDEN_CENTERS = (process.env.FAKE_HIDDEN_CENTERS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/**
 * 가짜 센터 좌표([가짜] 격자 값 — 실제 위치가 아님): [내 위치에서 가까운 센터] 거리순 시험용(방문자 점검 2026-12-19 가1).
 * 세 센터만 좌표가 있고 김포한강 · 산본은 없다(좌표 없는 센터는 맨 뒤). 좌표가 하나도 없는 상태(단추 숨김)는
 * 일반 빌드(폴백 JSON 에 좌표 없음)를 보는 src/components/hub/tests/locate.test.ts 가 본다.
 */
export const FAKE_COORDS = { songdo: { lat: 37.0, lng: 127.0 }, cheongna: { lat: 37.2, lng: 127.0 }, baegot: { lat: 37.1, lng: 127.0 } };

/**
 * FAKE_CENTER_FACTS: 1 이면 센터마다 지어낸 주소 · 전화(번호 둘) · 운영시간을 넣는다 — 구조화 자료가 DB 값과 같은지 볼 때만(launch-build.mjs).
 * all 이면 지도 · 사업자 정보 · 개인정보 담당까지 — 품질 채점용 빌드(scripts/build-fake.mjs --facts)에서만. 그 밖의 시험은 빈 칸(자리표시)을 본다.
 */
const facts = (n) =>
  ['1', 'all'].includes(process.env.FAKE_CENTER_FACTS) ? { address: `[가짜] 가람시 나루로 ${n} ${n}층`, phone: `000-000-100${n} / 100${n + 1}`, hours: 'Mo-Fr 14:00-22:00' } : { address: null, phone: null, hours: null };

const business = (n) =>
  process.env.FAKE_CENTER_FACTS === 'all'
    ? {
        hours: '[가짜] 월–금 14:00–22:00',
        map_url: `https://map.example/fake-${n}`,
        corp_name: `[가짜] 가람학원 ${n}`,
        ceo_name: `[가짜] 대표 ${n}`,
        biz_no: `000-00-0000${n}`,
        academy_reg_no: `[가짜] 제${n}호 · 가람교육지원청`,
        privacy_officer: `[가짜] 담당 ${n}`,
        privacy_contact: `000-000-100${n}`,
      }
    : { map_url: null, corp_name: null, ceo_name: null, biz_no: null, academy_reg_no: null, privacy_officer: null, privacy_contact: null };

export const FAKE_CENTERS = fallback.map((c, i) => ({
  ...c,
  ...facts(i + 1),
  ...business(i + 1),
  kakao_url: null,
  lat: FAKE_COORDS[c.id]?.lat ?? null,
  lng: FAKE_COORDS[c.id]?.lng ?? null,
  subjects: ['math', 'science'],
  is_visible: !FAKE_HIDDEN_CENTERS.includes(c.id),
}));

/**
 * 합격 실적 학생별 줄(result_entries, 글 자동화 9단계) 가짜 자료. 학교 · 기관 · 대회 · 이름 · 출신 학교는 모두 지어낸 [가짜] 값이다
 * (실제 학생 자료를 옮기지 않는다). 실명 칸(student_name)도 지어낸 값이며, 가린 이름은 DB 와 같은 규칙(verify/fake-results.mjs maskName)으로 만든다.
 * 줄 모양: 다섯 구분 · 여러 센터에 보이는 줄 · "2019 이전" · 연도 없음 · 우선선발/조기합격 · 긴 학교 이름 · 숨긴 줄(방문자에게 안 보임).
 * 산본은 줄이 없다(실적 칸 감춤 확인용). 규칙 · 응답은 verify/fake-results.mjs.
 */
export const LONG_INSTITUTION = '[가짜]띄어쓰기없이아주길게이어지는영재교육원과정이름으로칸폭을넘기려는시험글자';
const rid = (n) => `aaaaaaaa-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
const entry = (n, fields) => {
  const row = {
    id: rid(n),
    center_id: 'songdo',
    center_ids: [fields.center_id ?? 'songdo'],
    category: 'gifted_school',
    institution: '[가짜] 가람영재학교',
    detail: null,
    school_year: 2027,
    year_before: false,
    student_name: '가짜하나',
    origin_school: '[가짜]가람중',
    origin_grade: 3,
    is_priority: false,
    is_early: false,
    memo: null,
    sort_key: null,
    import_batch: 'fake',
    is_visible: true,
    created_at: at(1),
    updated_at: at(1),
    reviewed_at: at(1),
    reviewed_by: null,
    ...fields,
  };
  row.masked_name = maskName(row.student_name);
  if (!row.is_visible) row.reviewed_at = null;
  return row;
};
export const FAKE_RESULT_ENTRIES = [
  // 영재학교: 송도 · 송도+청라 · 김포, 2027 · 2026 · "2019 이전"
  entry(1, { center_ids: ['songdo', 'cheongna'], student_name: '가짜하나', is_priority: true }),
  entry(2, { student_name: '가짜둘', origin_grade: 2, is_early: true }),
  entry(3, { student_name: '가짜셋', school_year: 2026, sort_key: 1 }),
  entry(4, { center_id: 'gimpo', center_ids: ['gimpo', 'songdo'], institution: '[가짜] 나루과학영재학교', student_name: '가짜넷', origin_school: '[가짜]나루중' }),
  entry(5, { center_id: 'gimpo', center_ids: ['gimpo'], institution: '[가짜] 나루과학영재학교', student_name: '가짜다섯', school_year: 2026 }),
  entry(6, { institution: '[가짜] 가람영재학교', student_name: '가짜여섯', school_year: 2019, year_before: true }),
  // 과학고: 송도 · 청라 · 배곧, 우선선발 · 조기합격 함께
  entry(7, { category: 'science_hs', institution: '[가짜] 다온과학고', student_name: '가짜일곱', is_priority: true, is_early: true, origin_grade: 2 }),
  entry(8, { category: 'science_hs', institution: '[가짜] 다온과학고', student_name: '가짜여덟', school_year: 2025 }),
  entry(9, { category: 'science_hs', center_id: 'cheongna', center_ids: ['cheongna'], institution: '[가짜] 라온과학고', student_name: '가짜아홉', origin_school: '[가짜]라온중' }),
  entry(10, { category: 'science_hs', center_id: 'baegot', center_ids: ['baegot', 'songdo', 'gimpo'], institution: '[가짜] 라온과학고', student_name: '가짜열', school_year: 2019, year_before: true }),
  // 자사고·외고·국제고: 청라
  entry(11, { category: 'elite_hs', center_id: 'cheongna', center_ids: ['cheongna'], institution: '[가짜] 마루국제고', student_name: '가', origin_school: '[가짜]마루중' }),
  entry(12, { category: 'elite_hs', center_id: 'cheongna', center_ids: ['cheongna'], institution: '[가짜] 바다외고', student_name: '가짜', school_year: 2026 }),
  // 영재교육원: 연도 없음 · 초등 출신 · 긴 기관 이름 · 세부
  entry(13, { category: 'gifted_center', institution: '[가짜] 사랑대 과학영재교육원', detail: '[가짜] 중등 수학', school_year: null, student_name: '가짜열셋', origin_school: '[가짜]사랑초', origin_grade: 6 }),
  entry(14, { category: 'gifted_center', institution: '[가짜] 사랑대 과학영재교육원', detail: '[가짜] 중등 수학', school_year: null, student_name: '가짜열넷', origin_school: '[가짜]사랑초', origin_grade: 5 }),
  entry(15, { category: 'gifted_center', institution: LONG_INSTITUTION, school_year: 2027, student_name: '가짜열다섯', origin_school: '[가짜]아라초', origin_grade: 6 }),
  // 경시대회(단위 건): 연도 있음 · 없음
  entry(16, { category: 'contest', institution: '[가짜] 누리수학경시대회', detail: '[가짜] 금상', school_year: 2026, student_name: '가짜열여섯' }),
  entry(17, { category: 'contest', institution: '[가짜] 누리수학경시대회', detail: '[가짜] 은상', school_year: null, student_name: '가짜열일곱', origin_school: null, origin_grade: null }),
  // 숨긴 줄(방문자 숫자 · 목록에 안 나와야 한다)
  entry(18, { student_name: '가짜숨김', is_visible: false, memo: '[가짜] 비고' }),
  entry(19, { category: 'science_hs', center_id: 'cheongna', center_ids: ['cheongna'], institution: '[가짜] 라온과학고', student_name: '가짜숨김둘', is_visible: false }),
];

/** 학년도 보기를 켠 설정 예(통합). 기본 FAKE_TABLES 는 설정 줄이 없다(끔 = 역대 누적만). */
export const FAKE_RESULT_SETTINGS_ON = [
  { scope: 'all', year_view: true, periods: ['this_year', 'last_year', 'range'], current_year: 2027, range_from: 2025, updated_at: at(2), updated_by: null },
];

/**
 * 센터별 자료 더하기(감춘 센터 시험): FAKE_CENTER_CONTENT=sanbon 이면 그 센터의 [가짜] 공지 · 설명회(+안내 글) · 합격 실적 줄(그 센터만 · 다른 센터와 함께)을 더한다.
 * FAKE_HIDDEN_CENTERS=sanbon 과 함께 빌드하면 감춘 센터 자료가 DB 에 있어도 방문자 빌드에 그 센터 이름 · 주소가 들어가지 않는지
 * (scripts/check/hidden-centers.mjs), 빼고 빌드하면 다시 켰을 때 그대로 돌아오는지를 본다. 기본(값 없음)은 더하지 않는다 — 다른 시험의 건수 그대로.
 */
export const FAKE_CENTER_CONTENT = (process.env.FAKE_CENTER_CONTENT ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const extraIds = (i, k) => `aaaaaaaa-0000-4000-8000-${String(700 + i * 10 + k).padStart(12, '0')}`;
export const EXTRA_EVENTS = FAKE_CENTER_CONTENT.map((c, i) =>
  ev({ id: extraIds(i, 1), center_id: c, title: `[가짜] ${c} 센터 설명회`, event_at: '2099-08-07T05:00:00.000Z', location: '3층 강의실' }),
);
/**
 * 장소가 센터가 아닌 송도 일정(PR 404 채점): FAKE_EVENT_PLACES=1 이면 바깥 장소(안내 글 있음 · 없음)와 온라인을 더한다 — 구조 정보에 센터 주소가 붙지 않는지(launch-build.mjs).
 * 기본은 더하지 않는다 — 다른 시험의 건수 그대로.
 */
const PLACES = process.env.FAKE_EVENT_PLACES === '1' ? [['나루 시민회관 대강당', 296], ['다온 구민회관 2층', null], ['온라인(줌)', 297]] : [];
export const PLACE_EVENTS = PLACES.map(([location], i) => ev({ id: extraIds(9, i + 1), title: `[가짜] 장소 시험 ${i + 1}`, event_at: `2099-09-0${i + 1}T05:00:00.000Z`, location }));
export const PLACE_POSTS = PLACES.flatMap(([, no], i) => (no ? [evPost(no, 'songdo', extraIds(9, i + 1), `[가짜] 장소 시험 안내 ${i + 1}`, [], at(1, 1))] : []));
export const EXTRA_POSTS = FAKE_CENTER_CONTENT.flatMap((c, i) => [
  post({ id: 291 + i * 2, type: 'notice', center_id: c, title: `[가짜] ${c} 센터 공지`, body: '[가짜] 감춘 센터 시험 공지', published_at: at(1, 1) }),
  evPost(292 + i * 2, c, extraIds(i, 1), `[가짜] ${c} 센터 설명회 안내`, [], at(1, 1)),
]);
export const EXTRA_RESULT_ENTRIES = FAKE_CENTER_CONTENT.flatMap((c, i) => [
  entry(30 + i * 2, { center_id: c, center_ids: [c], student_name: '가짜감춤', institution: '[가짜] 가람영재학교' }),
  entry(31 + i * 2, { center_id: c, center_ids: [c, 'songdo'], category: 'science_hs', institution: '[가짜] 다온과학고', student_name: '가짜감춤둘' }),
]);

/**
 * 많은 실적 줄(속도 · 길이 시험, Item 131): FAKE_RESULTS_BULK=1 이면 공개 줄 약 1,000개를 더한다(기본은 더하지 않는다 — 다른 시험의 건수 그대로).
 * 구분 · 기관 · 학년도 · 세부 수는 2026-12-19 배포 /results/ 의 짜임 숫자만 본떴다(줄 1,015 · 영재교육원 610 중 한 기관 388).
 * 이름 · 기관 · 출신 학교는 모두 지어낸 [가짜] 값이다. 같은 값이 나오도록 난수를 쓰지 않는다.
 */
const BULK_SHAPE = [
  // [구분, 기관 이름, 줄 수, 학년도 수, 세부 이름들]
  ['gifted_school', '[가짜] 가람과학영재학교', 4, 3, []],
  ['gifted_school', '[가짜] 나루과학고등학교', 90, 10, []],
  ['gifted_school', '[가짜] 다온예술영재학교', 59, 9, []],
  ['science_hs', '[가짜] 라온과학고등학교', 68, 9, []],
  ['science_hs', '[가짜] 마루과학고등학교', 28, 9, []],
  ['science_hs', '[가짜] 바다과학고등학교', 7, 5, []],
  ['elite_hs', '[가짜] 사랑고', 7, 5, []],
  ['elite_hs', '[가짜] 아라국제고', 5, 4, []],
  ['elite_hs', '[가짜] 자람고', 1, 1, []],
  ['elite_hs', '[가짜] 차오름고', 2, 2, []],
  ['elite_hs', '[가짜] 카라고', 1, 1, []],
  ['gifted_center', '[가짜] 가람대 영재교육원', 74, 8, []],
  ['gifted_center', '[가짜] 발명영재학급', 29, 6, []],
  ['gifted_center', '[가짜] 나루대 과학영재교육원', 388, 9, ['[가짜] 수학', '[가짜] 과학']],
  ['gifted_center', '[가짜] 다온대 영재원', 27, 8, []],
  ['gifted_center', '[가짜] 라온교대 영재원', 48, 7, []],
  ['gifted_center', '[가짜] 마루교육청 영재교육원', 26, 3, []],
  ['gifted_center', '[가짜] 바다교육지원청 영재교육원', 17, 3, []],
  ['gifted_center', '[가짜] 사랑영재원(가짜)', 1, 1, []],
  ['contest', '[가짜] KJMO', 57, 2, ['[가짜] 금상']],
  ['contest', '[가짜] IJSO', 5, 1, ['[가짜] 은상']],
  ['contest', '[가짜] KJSO', 10, 1, ['[가짜] 동상']],
  ['contest', '[가짜] KChO', 8, 1, ['[가짜] 장려상']],
  ['contest', '[가짜] KMO', 31, 1, ['[가짜] 금상']],
  ['contest', '[가짜] KOI', 9, 1, ['[가짜] 은상']],
  ['contest', '[가짜] KPhO', 11, 1, ['[가짜] 동상']],
  ['contest', '[가짜] IAO', 2, 1, ['[가짜] 장려상']],
];
const BULK_FAMILY = '김이박최정강조윤장임한오서신권황안송전홍';
const BULK_GIVEN = '민서지하준도윤현우진수연아은예성태영재호';
const BULK_ORIGIN = ['[가짜]가람중', '[가짜]나루중', '[가짜]다온초', '[가짜]라온초', '[가짜]마루중'];
const BULK_CENTERS = [['songdo'], ['songdo'], ['songdo'], ['cheongna'], ['songdo', 'cheongna'], ['songdo'], ['gimpo'], ['songdo'], ['baegot'], ['songdo']];
export function bulkResultEntries() {
  const out = [];
  let n = 0;
  for (const [category, institution, count, years, details] of BULK_SHAPE) {
    for (let i = 0; i < count; i += 1) {
      n += 1;
      const center_ids = BULK_CENTERS[n % BULK_CENTERS.length];
      out.push(
        entry(2000 + n, {
          center_id: center_ids[0],
          center_ids,
          category,
          institution,
          detail: details.length ? details[i % details.length] : null,
          school_year: 2027 - (i % years),
          student_name: `${BULK_FAMILY[n % BULK_FAMILY.length]}${BULK_GIVEN[(n * 7) % BULK_GIVEN.length]}${BULK_GIVEN[(n * 3 + 1) % BULK_GIVEN.length]}`,
          origin_school: BULK_ORIGIN[n % BULK_ORIGIN.length],
          origin_grade: category === 'gifted_center' ? 4 + (n % 3) : 3,
          is_priority: category === 'gifted_school' && n % 9 === 0,
          is_early: category === 'gifted_school' && n % 12 === 0,
          sort_key: i,
        }),
      );
    }
  }
  return out;
}
const BULK_RESULT_ENTRIES = process.env.FAKE_RESULTS_BULK === '1' ? bulkResultEntries() : [];

/** 빌드용 가짜 서버가 돌려줄 표 */
/** 교습비 표(묶음 TU): 청라만 DB 값, 나머지 센터는 저장소의 값(src/data/tuition.json)으로 만들어지는지 함께 본다(scripts/check/tuition.test.mjs) */
export const FAKE_TUITION = [
  { center_id: 'cheongna', as_of: '2026-12-01', rows: [['[가짜]중등교과 수학A', '480,000'], ['[가짜]고등교과 과학', '200,000~220,000']] },
];

export const FAKE_TABLES = {
  centers: FAKE_CENTERS,
  center_tuition: FAKE_TUITION,
  posts: [...FAKE_POSTS, ...EXTRA_POSTS, ...PLACE_POSTS],
  results: [],
  results_total: [],
  events: [...FAKE_EVENTS, ...EXTRA_EVENTS, ...PLACE_EVENTS],
  // 9단계 표. 응답은 열쇠가 있을 때만(없으면 표 없음 404 — 운영 DB 적용 전). 보기 줄은 result_entries 에서 계산한다(아래 값은 참고용 같은 값).
  result_entries: [...FAKE_RESULT_ENTRIES, ...EXTRA_RESULT_ENTRIES, ...BULK_RESULT_ENTRIES],
  result_entry_totals: entryTotals([...FAKE_RESULT_ENTRIES, ...EXTRA_RESULT_ENTRIES, ...BULK_RESULT_ENTRIES]),
  result_settings: [],
};

/** 운영 DB 적용 전처럼 실적 새 표 · 보기가 없는 자료(화면이 "준비 중입니다"로 가는지 시험) */
export function withoutResultTables(data = FAKE_TABLES) {
  const { result_entries: _e, result_entry_totals: _t, result_settings: _s, ...rest } = data;
  void _e;
  void _t;
  void _s;
  return rest;
}

/**
 * 드문 글자 자료(scripts/check/db-glyphs.mjs): 관리자가 쓰는 글자 칸의 한글 음절을 사이트 글꼴 조각 s 에 없는 드문 음절로 바꾼 같은 표.
 * 바꾸는 칸: 글(제목 · 요약 · 본문) · 일정(제목 · 장소 · 대상) · 실적 줄(기관 · 세부 · 이름 · 출신 학교 · 비고) · 센터(주소 · 운영 시간 · 법인 · 대표 · 개인정보 책임자).
 * 바꾸지 않는 칸: 고른 값(category · kind · type · template 등)과 센터 이름 — 센터 이름은 다섯 개로 정해진 사이트 이름이라
 *   글꼴 조각 s 에 들어 있고(centers.fallback.json), 바뀌면 글꼴을 다시 만들어야 한다(검사 10 이 잡는 것이 맞다).
 * 관리자 계정 이름(admins)은 /admin 에만 보이고 /admin 은 검사 10 밖이다.
 */
export const RARE_GLYPHS = '뷁똠햏쓟뷀쀏쀍갂꿻뜳뾿쫆';
const rare = (v) => (typeof v === 'string' ? v.replace(/[\uac00-\ud7a3]/g, (ch) => RARE_GLYPHS[ch.charCodeAt(0) % RARE_GLYPHS.length]) : v);
const rareRow = (row, keys) => {
  const out = { ...row };
  for (const k of keys) out[k] = rare(row[k]);
  return out;
};
export function rareGlyphTables(data = FAKE_TABLES) {
  const entries = (data.result_entries ?? []).map((r) => {
    const out = rareRow(r, ['institution', 'detail', 'student_name', 'origin_school', 'memo']);
    out.masked_name = maskName(out.student_name);
    return out;
  });
  return {
    ...data,
    centers: data.centers.map((c) => ({
      ...c,
      address: rare('[가짜] 인천 연수구 가짜로 1 가짜빌딩 7층'),
      hours: rare('[가짜] 화–금 · 토 운영'),
      phone: '000-0000-0000',
      corp_name: rare('[가짜] 가짜교육 주식회사'),
      ceo_name: rare('가짜대표'),
      privacy_officer: rare('가짜책임'),
    })),
    posts: data.posts.map((p) => rareRow(p, ['title', 'summary', 'body'])),
    events: data.events.map((e) => rareRow(e, ['title', 'location', 'target'])),
    ...(data.center_tuition ? { center_tuition: data.center_tuition.map((t) => ({ ...t, rows: t.rows.map(([course, fee]) => [rare(course), fee]) })) } : {}),
    ...(data.result_entries ? { result_entries: entries, result_entry_totals: entryTotals(entries) } : {}),
  };
}
