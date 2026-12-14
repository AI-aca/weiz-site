/**
 * 관리자 화면끼리 같은 요소 점검(admin-audit)의 화면 목록과 [가짜] 자료.
 * 관리자 흉내(src/lib/admin/__tests__/mock.mjs — 가짜 세션 · Supabase 요청 가로채기)로 연다. 실제 DB · AI 에 닿지 않는다.
 * 점검(audit.mjs)과 저장소 검사(same.e2e.mjs)가 같이 쓴다.
 */
import { FAKE_RESULT_ENTRIES } from '../../verify/fake-data.mjs';
import { MANAGER, OWNER } from '../../src/lib/admin/__tests__/mock.mjs';

export { MANAGER, OWNER };
export const ROLES = { manager: MANAGER, owner: OWNER };

const post = (id, type, status, o = {}) => ({
  id, type, center_id: type === 'admission' ? null : 'songdo', category: type === 'story' ? 'class' : null, title: `[가짜] ${type} 글 ${id}`,
  summary: null, body: '[가짜] 본문입니다.', cover_url: null, images: [], attachments: [], pinned: false, consent_confirmed: false,
  template: null, template_data: null, event_id: null, status,
  published_at: status === 'published' ? '2026-12-01T00:00:00Z' : null,
  requested_at: status === 'pending' ? '2026-12-06T05:10:00Z' : null,
  reviewed_at: status === 'published' || status === 'returned' ? '2026-12-05T01:00:00Z' : null,
  return_reason: status === 'returned' ? '[가짜] 개강일을 다시 확인해 주세요' : null,
  created_at: '2026-11-30T00:00:00Z', updated_at: '2026-12-06T00:00:00Z', ...o,
});

const INQUIRIES = [
  { id: 'inq-1', center_id: 'songdo', kind: 'test', event_id: null, subject: 'math', method: null, preferred_date: '2026-12-05', preferred_time: '평일 16:00–18:00', student_name: '가짜학생', school: '가짜중', grade: '중2', parent_phone: '010-1234-5678', message: '관심 분야: 수학 교과', privacy_agreed: true, status: 'new', admin_memo: null, created_at: '2026-11-29T01:00:00Z', events: null },
  { id: 'inq-2', center_id: 'songdo', kind: 'consult', event_id: null, subject: 'science', method: 'phone', preferred_date: null, preferred_time: null, student_name: '가짜둘', school: null, grade: '초6', parent_phone: '01098765432', message: null, privacy_agreed: true, status: 'contacted', admin_memo: '[가짜] 메모', created_at: '2026-11-28T01:00:00Z', events: null },
  { id: 'inq-3', center_id: 'songdo', kind: 'event', event_id: 'ev-1', subject: null, method: null, preferred_date: null, preferred_time: null, student_name: '가짜셋', school: null, grade: '중1', parent_phone: '01077778888', message: null, privacy_agreed: true, status: 'done', admin_memo: null, created_at: '2026-11-27T01:00:00Z', events: { title: '[가짜] 겨울 설명회', event_at: '2099-01-10T05:00:00Z' } },
];

const EVENTS = [
  { id: 'ev-1', center_id: 'songdo', kind: 'briefing', title: '[가짜] 겨울 설명회', event_at: '2099-01-10T05:00:00Z', ends_at: null, apply_until: null, location: '[가짜] 3층 강의실', target: null, capacity: 30, body: null, is_visible: true, is_closed: false, closed_at: null, closed_by: null, status: 'published', published_at: '2026-12-01T00:00:00Z', requested_at: null, reviewed_at: '2026-12-01T00:00:00Z', return_reason: null, updated_at: '2026-12-01T00:00:00Z' },
  { id: 'ev-2', center_id: 'songdo', kind: 'meeting', title: '[가짜] 학부모 간담회', event_at: '2099-02-10T05:00:00Z', ends_at: null, apply_until: null, location: null, target: null, capacity: null, body: null, is_visible: false, is_closed: false, closed_at: null, closed_by: null, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null, updated_at: '2026-12-02T00:00:00Z' },
];

const CENTER_ROW = { id: 'songdo', name: '송도센터', is_visible: true, sort_order: 1, address: '[가짜] 주소', phone: '032-000-0000', hours: '[가짜] 월~금', map_url: null, subjects: ['math', 'science'] };

/** 화면마다 새로 만든다(쓰기가 표를 바꿔도 다음 화면에 남지 않게) */
export function tables() {
  return {
    posts: [
      post(11, 'notice', 'draft'), post(12, 'notice', 'pending'), post(13, 'notice', 'published', { pinned: true }), post(14, 'notice', 'returned'),
      post(21, 'story', 'published'), post(22, 'story', 'draft'),
      post(31, 'admission', 'published'), post(32, 'admission', 'pending'),
    ],
    inquiries: structuredClone(INQUIRIES),
    events: structuredClone(EVENTS),
    result_entries: structuredClone(FAKE_RESULT_ENTRIES),
    result_settings: [],
    post_sources: [],
  };
}

export const ACCOUNTS = {
  list: () => ({
    admins: [
      { ...OWNER, created_at: null, last_sign_in_at: '2026-11-29T00:00:00Z', invited_at: null, confirmed: true, disabled: false },
      { ...MANAGER, created_at: null, last_sign_in_at: null, invited_at: '2026-11-28T00:00:00Z', confirmed: false, disabled: false },
    ],
  }),
};

/**
 * 점검할 화면. roles: 열 역할(로그인 전 화면은 [null]). ready: 다 그려졌다고 볼 요소. open: 연 뒤 할 일(대화상자 열기 등).
 * centers: centers 표를 바꿀 때(센터 정보).
 */
export const SCREENS = [
  { key: 'login', name: '로그인', path: '/admin/login/', roles: [null], ready: 'form' },
  { key: 'reset', name: '비밀번호 재설정', path: '/admin/reset/', roles: [null], ready: 'main' },
  { key: 'dashboard', name: '첫 화면', path: '/admin/', roles: ['manager', 'owner'], ready: '.adm-stat' },
  { key: 'inquiries', name: '예약함 목록', path: '/admin/inquiries/', roles: ['manager', 'owner'], ready: '.adm-card' },
  {
    key: 'inquiry-detail', name: '예약 상세(창)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('.adm-card--button').first().click();
      await page.locator('dialog[open]').waitFor();
    },
  },
  { key: 'notices', name: '공지 목록', path: '/admin/notices/', roles: ['manager', 'owner'], ready: '.adm-card' },
  { key: 'notice-new', name: '공지 글쓰기(새 글)', path: '/admin/notices/#new', roles: ['manager', 'owner'], ready: '[data-post-actions]' },
  { key: 'notice-edit', name: '공지 글쓰기(돌려보낸 글)', path: '/admin/notices/#edit-14', roles: ['manager'], ready: '[data-post-actions]' },
  { key: 'stories', name: '센터 이야기 목록', path: '/admin/stories/', roles: ['manager'], ready: '.adm-card' },
  { key: 'story-new', name: '센터 이야기 글쓰기', path: '/admin/stories/#new', roles: ['manager'], ready: '[data-post-actions]' },
  { key: 'admission', name: '입시정보 목록', path: '/admin/admission/', roles: ['owner'], ready: '.adm-card' },
  { key: 'admission-new', name: '입시정보 글쓰기', path: '/admin/admission/#new', roles: ['owner'], ready: '[data-post-actions]' },
  { key: 'write', name: '글 만들기 1(틀 고르기)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]' },
  {
    key: 'write-class', name: '글 만들기 2(학급개설안내)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="class_open"]').first().click();
      await page.locator('[data-post-actions]').waitFor();
    },
  },
  {
    key: 'write-event', name: '글 만들기 2(설명회·간담회)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="event_notice"]').first().click();
      await page.locator('[data-post-actions]').waitFor();
    },
  },
  {
    key: 'write-notice', name: '글 만들기 2(일반 공지)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="general_notice"]').first().click();
      await page.locator('[data-post-actions]').waitFor();
    },
  },
  { key: 'make-from', name: '자료로 만들기', path: '/admin/make-from/', roles: ['manager'], ready: '[data-mf-stage]' },
  { key: 'review', name: '확인 대기 목록', path: '/admin/review/', roles: ['owner'], ready: '.adm-card, .adm-notice' },
  { key: 'review-post', name: '확인 대기 글 보기', path: '/admin/review/#post-12', roles: ['owner'], ready: '[data-post-actions], .adm-notice' },
  { key: 'events', name: '설명회 목록', path: '/admin/events/', roles: ['manager', 'owner'], ready: '.adm-card' },
  {
    key: 'event-edit', name: '설명회 고치기(창)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('button[data-row-edit]').first().click();
      await page.locator('dialog[open], [data-post-actions]').first().waitFor();
    },
  },
  { key: 'results', name: '합격 실적', path: '/admin/results/', roles: ['manager', 'owner'], ready: '[data-entry-id]' },
  {
    key: 'result-new', name: '합격 실적 한 줄 넣기(창)', path: '/admin/results/', roles: ['manager'], ready: '[data-entry-id]',
    open: async (page) => {
      await page.getByRole('button', { name: /한 줄 넣기|줄 넣기|새 줄/ }).first().click();
      await page.locator('dialog[open]').waitFor();
    },
  },
  { key: 'center', name: '센터 정보', path: '/admin/center/', roles: ['manager'], ready: 'form', centers: [CENTER_ROW] },
  { key: 'accounts', name: '관리자 계정', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-card' },
];
