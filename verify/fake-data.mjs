/**
 * 가짜 글·센터 자료 — 시험 전용(실제 DB 에 넣지 않는다). 모든 제목에 [가짜] 표시.
 * 빌드용 가짜 서버(scripts/build-fake.mjs)와 브라우저 가로채기 시험(src/components/posts/tests)이 함께 쓴다.
 * 본문·제목은 화면 확인용 문구일 뿐 사실 정보가 아니다.
 */
import { readFileSync } from 'node:fs';

const fallback = JSON.parse(readFileSync(new URL('../src/data/centers.fallback.json', import.meta.url), 'utf8'));

export const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54329);
export const FAKE_URL = `http://127.0.0.1:${FAKE_PORT}`;

/** 회색 상자 그림(사진 아님). 대표 이미지·본문 이미지 자리 확인용. */
export const GRAY_PATH = '/fake/gray.svg';
const GRAY = `${FAKE_URL}${GRAY_PATH}`;
export const FAKE_FILES = {
  [GRAY_PATH]: {
    type: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#d9d6cf"/></svg>',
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
    body: '[가짜] 동의 확인을 받은 글이라는 가정의 시험용 본문입니다.',
    consent_confirmed: true,
    published_at: at(18),
  }),
  post({ id: 103, type: 'story', center_id: 'songdo', category: '수업 모습', title: '[가짜] 수업 모습', body: '[가짜] 본문', published_at: at(16) }),
  post({ id: 104, type: 'story', center_id: 'songdo', category: '행사', title: '[가짜] 행사 소식', body: '[가짜] 본문', published_at: at(14) }),
  post({
    id: 105,
    type: 'story',
    center_id: 'songdo',
    category: '수업 모습',
    title: '<img src=x onerror="window.__xss=1">[가짜] 태그가 든 제목',
    body: '<script>window.__xss=1</script>\n<b>굵게 아님</b> [눌러](javascript:window.__xss=1)',
    published_at: at(12),
  }),
  post({ id: 106, type: 'story', center_id: 'songdo', category: '수업 모습', title: '[가짜] 임시저장 글', body: '보이면 안 됨', status: 'draft', published_at: null }),
  post({ id: 107, type: 'story', center_id: 'cheongna', category: '행사', title: '[가짜] 청라 행사', body: '[가짜] 본문', published_at: at(10) }),
  post({ id: 201, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 송도 고정 공지', body: '[가짜] 공지 본문', pinned: true, published_at: at(5) }),
  post({ id: 202, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 송도 공지', body: '[가짜] 공지 본문', published_at: at(19) }),
  post({ id: 203, type: 'notice', center_id: null, category: null, title: '[가짜] 통합 공지', body: '[가짜] 5개 센터 공통 공지 본문', published_at: at(17) }),
  post({
    id: 301,
    type: 'admission',
    center_id: null,
    category: '영재학교',
    title: '[가짜] 영재학교 입시정보',
    summary: '[가짜] 입시정보 요약',
    cover_url: GRAY,
    body: '[가짜] 입시정보 본문입니다.\n\n### [가짜] 작은 소제목\n1. 하나\n2. 둘',
    published_at: at(22),
  }),
  post({ id: 302, type: 'admission', center_id: null, category: '과학고', title: '[가짜] 과학고 입시정보', body: '[가짜] 본문', published_at: at(15) }),
];

/** 빌드 뒤에 발행된 글(정적 페이지 없음) — 브라우저 가로채기 시험에서만 더한다. */
export const LATE_POSTS = [
  post({ id: 108, type: 'story', center_id: 'songdo', category: '행사', title: '[가짜] 빌드 뒤 발행된 글', body: '[가짜] 대체 주소로 그려지는 본문\n\n<script>window.__xss=1</script>', published_at: at(25) }),
];

export const FAKE_CENTERS = fallback.map((c) => ({
  ...c,
  address: null,
  phone: null,
  kakao_url: null,
  hours: null,
  map_url: null,
  lat: null,
  lng: null,
  corp_name: null,
  ceo_name: null,
  biz_no: null,
  academy_reg_no: null,
  privacy_officer: null,
  privacy_contact: null,
  subjects: ['math', 'science'],
  is_visible: true,
}));

/** 빌드용 가짜 서버가 돌려줄 표 */
export const FAKE_TABLES = {
  centers: FAKE_CENTERS,
  posts: FAKE_POSTS,
  results: [],
  results_total: [],
  events: [],
};
