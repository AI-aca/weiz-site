/**
 * 관리자 화면끼리 같은 요소 점검(admin-audit)의 화면 목록과 [가짜] 자료.
 * 관리자 흉내(src/lib/admin/__tests__/mock.mjs — 가짜 세션 · Supabase 요청 가로채기)로 연다. 실제 DB · AI 에 닿지 않는다.
 * 점검(audit.mjs)과 저장소 검사(same.e2e.mjs)가 같이 쓴다.
 */
import { FAKE_RESULT_ENTRIES } from '../../verify/fake-data.mjs';
import { MANAGER, OWNER } from '../../src/lib/admin/__tests__/mock.mjs';
import { fillClass } from '../../src/lib/admin/__tests__/write.e2e.mjs';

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
  // 재작업 2: 다섯 상태(D2)가 목록 · 상세에 모두 나오게 예약확정 · 취소 줄
  { id: 'inq-4', center_id: 'songdo', kind: 'test', event_id: null, subject: 'science', method: null, preferred_date: '2026-12-12', preferred_time: '토 10:00–12:00', student_name: '가짜넷', school: '가짜초', grade: '초5', parent_phone: '01055556666', message: null, privacy_agreed: true, status: 'booked', admin_memo: null, created_at: '2026-11-26T01:00:00Z', events: null },
  { id: 'inq-5', center_id: 'songdo', kind: 'consult', event_id: null, subject: 'math', method: 'visit', preferred_date: null, preferred_time: null, student_name: '가짜다섯', school: null, grade: '중3', parent_phone: '01011112222', message: null, privacy_agreed: true, status: 'canceled', admin_memo: null, created_at: '2026-11-25T01:00:00Z', events: null },
];

/** 띄어쓰기 없는 긴 영문 한 낱말(120자) — 카드 제목 가로 넘침 장면(재작업 2) */
const LONG_WORD = 'Weizmann'.repeat(15);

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
  // 재작업 2: 예약 상세 — 연락함 · 예약확정 · 취소(새 예약은 inquiry-detail, 완료는 inquiry-detail-event)
  ...[['contacted', '가짜둘', '연락함'], ['booked', '가짜넷', '예약확정'], ['canceled', '가짜다섯', '취소']].map(([value, who, label]) => ({
    key: `inquiry-detail-${value}`, name: `예약 상세(${label})`, path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('.adm-card--button', { hasText: who }).click();
      await page.locator('dialog[open]').waitFor();
    },
  })),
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

  // ── 재작업 1: 보지 못한 화면 ─────────────────────────────
  { key: 'reset-link', name: '비밀번호 재설정(메일 링크로 들어옴)', path: '/admin/reset/', roles: ['manager'], ready: '[data-newpw-form]:not([hidden])' },
  {
    key: 'inquiry-detail-event', name: '예약 상세(설명회 참석)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('.adm-card--button', { hasText: '가짜셋' }).click();
      await page.locator('dialog[open]').waitFor();
    },
  },
  ...['newsletter', 'class_look', 'study_note'].map((code) => ({
    key: `write-${code}`, name: `글 만들기 2(${code})`, path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator(`[data-template="${code}"]`).first().click();
      await page.locator('[data-write-step="info"]').waitFor();
    },
  })),
  {
    key: 'write-class-make', name: '글 만들기 3(학급개설안내 만들기)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="class_open"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
    },
  },
  { key: 'write-notice-preview', name: '글 만들기 3(일반 공지 미리보기)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]', open: (page) => noticeTo(page, 'preview') },
  { key: 'write-notice-request', name: '글 만들기 4(일반 공지 확인 요청)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]', open: (page) => noticeTo(page, 'request') },
  {
    key: 'write-table', name: '표 넣기(본문 서식)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="general_notice"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-write-step] [data-format="table"]').first().click();
      await page.locator('[data-write-step] [data-table-cols]').first().waitFor();
    },
  },
  {
    key: 'result-paste', name: '합격 실적 여러 줄 붙여넣기(창)', path: '/admin/results/', roles: ['manager', 'owner'], ready: '[data-entry-id]',
    open: async (page) => {
      await page.locator('[data-results-paste]').click();
      await page.locator('dialog[open]').waitFor();
    },
  },

  // ── 재작업 1: 상태(빈 목록 · 거른 빈 목록 · 불러오기 실패 · 저장 알림 · 칸 오류) ──
  { key: 'dashboard-empty', name: '첫 화면(빈 목록)', path: '/admin/', roles: ['manager', 'owner'], ready: '.adm-notice', tables: emptyAll },
  { key: 'inquiries-empty', name: '예약함(빈 목록)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-notice', tables: (t) => (t.inquiries = []) },
  { key: 'inquiries-empty-filtered', name: '예약함(거른 빈 목록)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-notice', tables: (t) => (t.inquiries = []), open: (page) => chip(page, '완료') },
  { key: 'notices-empty', name: '공지 목록(빈 목록)', path: '/admin/notices/', roles: ['manager'], ready: '.adm-notice', tables: (t) => (t.posts = []) },
  {
    key: 'notices-empty-filtered', name: '공지 목록(거른 빈 목록)', path: '/admin/notices/', roles: ['manager'], ready: '.adm-notice', tables: (t) => (t.posts = []),
    open: async (page) => {
      await page.getByLabel('상태').selectOption({ index: 2 });
      await page.getByText('조건에 맞는').waitFor();
    },
  },
  { key: 'events-empty', name: '설명회 목록(빈 목록)', path: '/admin/events/', roles: ['manager'], ready: '.adm-notice', tables: (t) => (t.events = []) },
  { key: 'results-empty', name: '합격 실적(빈 목록)', path: '/admin/results/', roles: ['manager'], ready: '.adm-notice', tables: (t) => (t.result_entries = []) },
  {
    key: 'results-empty-filtered', name: '합격 실적(거른 빈 목록)', path: '/admin/results/', roles: ['owner'], ready: '[data-entry-id]',
    tables: (t) => (t.result_entries = t.result_entries.filter((e) => e.category === 'gifted_school')),
    open: async (page) => {
      await page.locator('[data-filter-category]').selectOption('contest');
      await page.getByText('조건에 맞는').waitFor();
    },
  },
  { key: 'review-empty', name: '확인 대기(빈 목록)', path: '/admin/review/', roles: ['owner'], ready: '.adm-notice', tables: emptyAll },
  { key: 'review-empty-filtered', name: '확인 대기(거른 빈 목록)', path: '/admin/review/', roles: ['owner'], ready: '.adm-notice', tables: emptyAll, open: (page) => chipData(page, 'notice') },
  { key: 'accounts-empty', name: '관리자 계정(빈 목록)', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-notice', functions: { list: () => ({ admins: [] }) } },
  { key: 'inquiries-error', name: '예약함(불러오기 실패)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-notice--error', before: (page) => failRest(page, 'inquiries') },
  { key: 'notices-error', name: '공지 목록(불러오기 실패)', path: '/admin/notices/', roles: ['manager'], ready: '.adm-notice--error', before: (page) => failRest(page, 'posts') },
  { key: 'events-error', name: '설명회 목록(불러오기 실패)', path: '/admin/events/', roles: ['manager'], ready: '.adm-notice--error', before: (page) => failRest(page, 'events') },
  { key: 'review-error', name: '확인 대기(불러오기 실패)', path: '/admin/review/', roles: ['owner'], ready: '.adm-notice--error', before: (page) => failRest(page, 'posts') },
  { key: 'results-error', name: '합격 실적(불러오기 실패)', path: '/admin/results/', roles: ['manager'], ready: '[data-results-preparing]', before: (page) => failRest(page, 'result_entries') },
  {
    key: 'center-saved', name: '센터 정보(저장 알림)', path: '/admin/center/', roles: ['manager'], ready: 'form', centers: [CENTER_ROW],
    open: async (page) => {
      await page.getByRole('button', { name: '저장', exact: true }).click();
      await page.locator('.adm-toast').first().waitFor();
    },
  },
  {
    key: 'inquiry-status-saved', name: '예약 상세(상태 저장 알림)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('.adm-card--button').first().click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-chip', { hasText: '연락함' }).click();
      // 바꾼 결과는 창 안 상태 줄(알림 띠는 창 뒤에 깔려 보이지 않는다 — PR #149 후속)
      await page.locator('dialog[open] [data-status-done]:not([hidden])').waitFor();
    },
  },
  {
    key: 'center-error', error: 'field', name: '센터 정보(칸 오류)', path: '/admin/center/', roles: ['manager'], ready: 'form', centers: [CENTER_ROW],
    open: async (page) => {
      // 개설 과목을 모두 끈다(체크 칸을 눌러 끄면 다음 칸 자리가 바뀌어 기다림이 길어진다 — 값만 바꾼다)
      await page.locator('form input[type=checkbox]').evaluateAll((els) => els.forEach((e) => (e.checked = false)));
      await page.getByRole('button', { name: '저장', exact: true }).click();
      await page.locator('[data-field-error], .adm-form__error:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'result-new-error', error: 'field', name: '합격 실적 한 줄 넣기(칸 오류)', path: '/admin/results/', roles: ['manager'], ready: '[data-entry-id]',
    open: async (page) => {
      await page.locator('[data-results-new]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'notice-new-error', error: 'field', name: '공지 글쓰기(칸 오류)', path: '/admin/notices/#new', roles: ['manager'], ready: '[data-post-actions]',
    open: async (page) => {
      await page.locator('[data-post-actions] .adm-btn--primary').first().click();
      await page.locator('[data-field-error], [data-post-error]:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'write-info-error', error: 'field', name: '글 만들기 2(칸 오류)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="general_notice"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.getByText('제목을 입력하세요.').first().waitFor();
    },
  },
  {
    key: 'accounts-error', error: 'field', name: '관리자 초대(칸 오류)', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-card',
    open: async (page) => {
      await page.getByRole('button', { name: '초대 메일 보내기' }).click();
      await page.locator('.adm-form__error:not([hidden])').waitFor();
    },
  },
  // 재작업 2: 띄어쓰기 없는 긴 영문 제목(공지 목록 · 첫 화면 확인 대기 · 이번 주 설명회 · 설명회 목록)
  {
    key: 'long-word-notices', name: '공지 목록(긴 영문 한 낱말 제목)', path: '/admin/notices/', roles: ['manager', 'owner'], ready: '.adm-card',
    tables: (t) => t.posts.unshift(post(15, 'notice', 'pending', { title: LONG_WORD, summary: LONG_WORD })),
  },
  {
    key: 'long-word-dashboard', name: '첫 화면(긴 영문 한 낱말 제목)', path: '/admin/', roles: ['manager', 'owner'], ready: '.adm-stat',
    tables: (t) => {
      t.posts.unshift(post(15, 'notice', 'pending', { title: LONG_WORD }));
      t.events.unshift({ ...EVENTS[0], id: 'ev-9', title: LONG_WORD, event_at: new Date(Date.now() + 3600e3).toISOString(), location: LONG_WORD });
    },
  },
  {
    key: 'long-word-events', name: '설명회 목록(긴 영문 한 낱말 제목)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    tables: (t) => t.events.unshift({ ...EVENTS[1], id: 'ev-9', title: LONG_WORD, location: LONG_WORD }),
  },
  {
    key: 'reset-link-error', error: 'field', name: '비밀번호 재설정(칸 오류)', path: '/admin/reset/', roles: ['manager'], ready: '[data-newpw-form]:not([hidden])',
    open: async (page) => {
      await page.getByLabel('새 비밀번호 (필수)', { exact: true }).fill('short');
      await page.getByLabel('새 비밀번호 확인').fill('short');
      await page.getByRole('button', { name: '비밀번호 저장' }).click();
      await page.getByText('비밀번호는 10자 이상이어야 합니다.').first().waitFor();
    },
  },
  // ── 오류 장면(관리자 입력 화면 오류 통일, 2026-12-15): 빈 채 · 틀린 값 저장(error: 'field'), 서버 거절(error: 'server') ──
  // 휴대폰 폭은 360×640 으로 연다(harness.mjs). 규칙: same-rules.mjs checkErrors
  {
    key: 'login-error', error: 'field', name: '로그인(빈 채)', path: '/admin/login/', roles: [null], ready: 'form',
    open: async (page) => {
      await page.locator('[data-login-submit]').click();
      await page.locator('[data-login-message]:not([hidden])').waitFor();
    },
  },
  {
    key: 'login-server', error: 'server', name: '로그인(틀린 비밀번호)', path: '/admin/login/', roles: [null], ready: 'form',
    before: (page) => page.route(/\/auth\/v1\/token/, (route) => route.fulfill({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid login credentials' } })),
    open: async (page) => {
      await page.locator('#login-email').fill('manager@example.test');
      await page.locator('#login-password').fill('wrong-password-1');
      await page.locator('[data-login-submit]').click();
      await page.getByText('이메일 또는 비밀번호가 맞지 않습니다.').waitFor();
    },
  },
  {
    key: 'login-reset-error', error: 'field', name: '비밀번호 재설정 메일(빈 채)', path: '/admin/login/', roles: [null], ready: 'form',
    open: async (page) => {
      await page.locator('summary', { hasText: '비밀번호를 잊었습니다' }).click();
      await page.getByRole('button', { name: '재설정 메일 보내기' }).click();
      await page.locator('#reset-email[aria-invalid="true"], [data-reset-message]:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'reset-link-mismatch', error: 'field', name: '비밀번호 재설정(두 비밀번호 다름)', path: '/admin/reset/', roles: ['manager'], ready: '[data-newpw-form]:not([hidden])',
    open: async (page) => {
      await page.getByLabel('새 비밀번호 (필수)', { exact: true }).fill('long-enough-1');
      await page.getByLabel('새 비밀번호 확인').fill('long-enough-2');
      await page.getByRole('button', { name: '비밀번호 저장' }).click();
      await page.getByText('두 비밀번호가 같지 않습니다.').first().waitFor();
    },
  },
  {
    key: 'reset-link-server', error: 'server', name: '비밀번호 재설정(서버 거절)', path: '/admin/reset/', roles: ['manager'], ready: '[data-newpw-form]:not([hidden])',
    before: (page) => page.route(/\/auth\/v1\/user/, (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 422, json: { code: 422, msg: 'Password is known to be weak' } }) : route.fallback())),
    open: async (page) => {
      await page.getByLabel('새 비밀번호 (필수)', { exact: true }).fill('long-enough-1');
      await page.getByLabel('새 비밀번호 확인').fill('long-enough-1');
      await page.getByRole('button', { name: '비밀번호 저장' }).click();
      await page.locator('[data-newpw-message]:not([hidden])').waitFor();
    },
  },
  {
    key: 'notice-new-server', error: 'server', name: '공지 글쓰기(서버 거절)', path: '/admin/notices/#new', roles: ['manager'], ready: '[data-post-actions]',
    before: (page) => failWrite(page, 'posts'),
    open: async (page) => {
      await page.locator('[data-field="title"]').first().fill('[가짜] 서버 거절 점검');
      await page.locator('[data-post-actions] [data-action="draft"], [data-post-actions] .adm-btn--primary').first().click();
      await page.locator('[data-post-error]:not([hidden])').waitFor();
    },
  },
  {
    key: 'event-edit-error', error: 'field', name: '설명회 고치기(빈 제목)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('.adm-card', { hasText: '학부모 간담회' }).locator('button[data-row-edit]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] [data-field="title"]').fill('');
      await page.locator('dialog[open] .adm-dialog__footer .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'event-edit-server', error: 'server', name: '설명회 고치기(서버 거절)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    before: (page) => failWrite(page, 'events'),
    open: async (page) => {
      await page.locator('.adm-card', { hasText: '학부모 간담회' }).locator('button[data-row-edit]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-dialog__footer .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'result-new-server', error: 'server', name: '합격 실적 한 줄 넣기(서버 거절)', path: '/admin/results/', roles: ['manager'], ready: '[data-entry-id]',
    before: (page) => failWrite(page, 'result_entries'),
    open: async (page) => {
      await page.locator('[data-results-new]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] [data-field="institution"]').fill('[가짜] 영재학교');
      await page.locator('dialog[open] [data-field="school_year"]').fill('2026');
      await page.locator('dialog[open] [data-field="student_name"]').fill('가짜하나');
      await page.locator('dialog[open] .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'result-paste-error', error: 'field', name: '합격 실적 여러 줄 붙여넣기(빈 채 미리 보기)', path: '/admin/results/', roles: ['manager'], ready: '[data-entry-id]',
    open: async (page) => {
      await page.locator('[data-results-paste]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] [data-action="preview"]').click();
      await page.getByText('붙여 넣은 줄이 없습니다.').first().waitFor();
    },
  },
  {
    key: 'result-settings-error', error: 'field', name: '합격 실적 학년도 보기 설정(틀린 기간)', path: '/admin/results/', roles: ['owner'], ready: '[data-settings-form]',
    open: async (page) => {
      const form = page.locator('[data-settings-form]').first();
      await form.locator('[data-period="range"]').check();
      const years = await form.locator('[data-field="current_year"] option').evaluateAll((os) => os.map((o) => o.value));
      await form.locator('[data-field="current_year"]').selectOption(years[years.length - 1]);
      await form.locator('[data-field="range_from"]').selectOption(years[0]);
      await form.locator('[data-action="save-settings"]').click();
      await page.getByText('기간 묶음 시작은 올해 학년도보다 뒤일 수 없습니다.').first().waitFor();
    },
  },
  {
    key: 'center-server', error: 'server', name: '센터 정보(서버 거절)', path: '/admin/center/', roles: ['manager'], ready: 'form', centers: [CENTER_ROW],
    before: (page) => failWrite(page, 'centers'),
    open: async (page) => {
      await page.getByRole('button', { name: '저장', exact: true }).click();
      await page.locator('.adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'accounts-server', error: 'server', name: '관리자 초대(서버 거절)', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-card',
    before: (page) => failFunction(page, 'invite', '이미 등록된 이메일입니다.'),
    open: async (page) => {
      await page.getByLabel('이메일').first().fill('new@example.test');
      await page.getByLabel('이름(화면 표시용)').fill('[가짜] 새 실장');
      await page.locator('form select').first().selectOption('songdo');
      await page.getByRole('button', { name: '초대 메일 보내기' }).click();
      await page.locator('.adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'account-center-server', error: 'server', name: '관리자 계정 센터 변경(서버 거절)', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-card',
    before: (page) => failFunction(page, 'update', '[가짜] 센터를 바꾸지 못했습니다.'),
    open: async (page) => {
      const card = page.locator('.adm-card', { hasText: MANAGER.name });
      await card.locator('select').selectOption('cheongna');
      await card.getByRole('button', { name: '센터 변경' }).click();
      await page.getByText('[가짜] 센터를 바꾸지 못했습니다.').first().waitFor();
    },
  },
  {
    key: 'inquiry-memo-server', error: 'server', name: '예약 상세 메모(서버 거절)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-card',
    before: (page) => failWrite(page, 'inquiries'),
    open: async (page) => {
      await page.locator('.adm-card--button').first().click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] textarea').fill('[가짜] 메모');
      await page.getByRole('button', { name: '메모 저장' }).click();
      await page.getByText('권한이 없습니다').first().waitFor();
    },
  },
  {
    key: 'review-return-error', error: 'field', name: '확인 대기 글 돌려보내기(빈 사유)', path: '/admin/review/#post-12', roles: ['owner'], ready: '[data-post-actions]',
    open: async (page) => {
      await page.locator('[data-post-actions] [data-action="return"]').click();
      await page.locator('[data-field-error], [data-post-error]:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'make-from-error', error: 'field', name: '자료로 만들기(빈 채)', path: '/admin/make-from/', roles: ['manager'], ready: '[data-mf-stage]',
    open: async (page) => {
      await page.locator('[data-mf-busy]').first().click();
      await page.locator('[data-field-error], [data-mf-error]:not([hidden])').first().waitFor();
    },
  },
  // ── 오류 장면 2(PR #149 후속, 2026-12-15): 본문 링크 · 반 목록 · 표 머리 줄 · 예약 상태 거절 · 영어 원문 · 고친 뒤 상자 ──
  {
    key: 'link-error', error: 'field', name: '본문 링크 넣기(틀린 주소)', path: '/admin/notices/#new', roles: ['manager'], ready: '[data-post-actions]',
    open: async (page) => {
      await page.locator('[data-format="link"]').first().click();
      await page.locator('[data-link-url]').fill('ftp://example');
      await page.locator('[data-link-insert]').click();
      await page.locator('[data-link-panel] .adm-field__error, [data-link-panel] .adm-form__error:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'class-list-error', error: 'field', name: '반 목록(빈 반 둘 · 확인 요청)', path: '/admin/notices/#edit-41', roles: ['manager'], ready: '[data-class-panel]',
    tables: (t) => t.posts.push(post(41, 'notice', 'draft', { title: '[가짜] 학급개설안내', template: 'class_open', template_data: null, body: '[가짜] 안내 문장입니다.' })),
    open: async (page) => {
      await page.locator('[data-class-panel] [data-class-add]').click();
      await page.locator('[data-post-actions] [data-action="request"]').click();
      await page.locator('[data-class-problem]').first().waitFor();
    },
  },
  {
    key: 'table-head-error', error: 'field', oneMessage: true, name: '표 넣기(빈 머리 줄)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="general_notice"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-write-step] [data-format="table"]').first().click();
      await page.locator('[data-write-step] [data-table-insert]').click();
      await page.locator('[data-table-panel] .adm-field__error, [data-table-panel] .adm-form__error:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'inquiry-status-server', error: 'server', name: '예약 상세 상태 바꾸기(서버 거절)', path: '/admin/inquiries/', roles: ['manager'], ready: '.adm-card',
    before: (page) => failWrite(page, 'inquiries'),
    open: async (page) => {
      await page.locator('.adm-card--button').first().click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-chip[aria-pressed="false"]').first().click();
      await page.getByText('권한이 없습니다').first().waitFor({ state: 'attached' });
    },
  },
  {
    key: 'event-edit-english', error: 'server', name: '설명회 고치기(서버 영어 원문)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    before: (page) => failWrite(page, 'events', { status: 500, code: 'XX000', message: 'unexpected server failure' }),
    open: async (page) => {
      await page.locator('.adm-card', { hasText: '학부모 간담회' }).locator('button[data-row-edit]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-dialog__footer .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'account-english', error: 'server', name: '관리자 계정 센터 변경(함수 영어 원문)', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-card',
    before: (page) => failFunction(page, 'update', 'unknown action'),
    open: async (page) => {
      const card = page.locator('.adm-card', { hasText: MANAGER.name });
      await card.locator('select').selectOption('cheongna');
      await card.getByRole('button', { name: '센터 변경' }).click();
      await card.locator('[data-card-error]:not([hidden])').waitFor();
    },
  },
  // ── 오류 장면 3(PR #150 후속, 2026-12-15): 표 머리 칸 글 한 번 · 괄호 영어 · 같은 비밀번호 ──
  {
    key: 'table-head-one', error: 'field', oneMessage: true, name: '표 넣기(머리 칸 하나만 빈 채)', path: '/admin/write/', roles: ['manager'], ready: '[data-template]',
    open: async (page) => {
      await page.locator('[data-template="general_notice"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-write-step] [data-format="table"]').first().click();
      await page.locator('[data-write-step] [data-table-cell="h-0"]').fill('칸 1');
      await page.locator('[data-write-step] [data-table-cell="h-2"]').fill('칸 3');
      await page.locator('[data-write-step] [data-table-insert]').click();
      await page.locator('[data-table-panel] .adm-field__error, [data-table-panel] .adm-form__error:not([hidden])').first().waitFor();
    },
  },
  {
    key: 'event-edit-paren', error: 'server', name: '설명회 고치기(서버 글 끝 괄호 영어)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    before: (page) => failWrite(page, 'events', { status: 400, code: 'P0001', message: '저장할 수 없습니다 (deadlock detected)' }),
    open: async (page) => {
      await page.locator('.adm-card', { hasText: '학부모 간담회' }).locator('button[data-row-edit]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-dialog__footer .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'event-edit-forbidden', error: 'server', name: '설명회 고치기(서버 영어 한 낱말)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    before: (page) => failWrite(page, 'events', { status: 403, code: 'XX000', message: 'Forbidden' }),
    open: async (page) => {
      await page.locator('.adm-card', { hasText: '학부모 간담회' }).locator('button[data-row-edit]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-dialog__footer .adm-btn--primary').first().click();
      await page.locator('dialog[open] .adm-form__error:not([hidden])').waitFor();
    },
  },
  {
    key: 'reset-same-password', error: 'field', expect: '지금 쓰는 비밀번호와 다른 비밀번호를 정하세요.', name: '비밀번호 재설정(지금과 같은 비밀번호)', path: '/admin/reset/', roles: ['manager'], ready: '[data-newpw-form]:not([hidden])',
    before: (page) => page.route(/\/auth\/v1\/user/, (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 422, json: { code: 'same_password', error_code: 'same_password', msg: 'New password should be different from the old password.' } }) : route.fallback())),
    open: async (page) => {
      await page.getByLabel('새 비밀번호 (필수)', { exact: true }).fill('long-enough-1');
      await page.getByLabel('새 비밀번호 확인').fill('long-enough-1');
      await page.getByRole('button', { name: '비밀번호 저장' }).click();
      await page.locator('[data-newpw-message]:not([hidden]), [data-field-error]').first().waitFor();
    },
  },
  {
    key: 'accounts-fixed', error: 'fixed', gone: '이메일 주소를 확인하세요.', name: '관리자 초대(빈 채 → 이메일만 채움)', path: '/admin/accounts/', roles: ['owner'], ready: '.adm-card',
    open: async (page) => {
      await page.getByRole('button', { name: '초대 메일 보내기' }).click();
      await page.locator('input[type="email"][aria-invalid="true"]').waitFor();
      await page.locator('input[type="email"][aria-invalid="true"]').fill('new-admin@example.test');
    },
  },
  {
    key: 'result-new-fixed', error: 'fixed', gone: '합격 학교 · 기관 · 대회를 적으세요.', name: '합격 실적 한 줄 넣기(빈 채 → 학교만 채움)', path: '/admin/results/', roles: ['manager'], ready: '[data-entry-id]',
    open: async (page) => {
      await page.locator('[data-results-new]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] .adm-btn--primary').first().click();
      await page.locator('dialog[open] [data-field="institution"][aria-invalid="true"]').waitFor();
      await page.locator('dialog[open] [data-field="institution"]').fill('[가짜] 영재학교');
    },
  },
  // 고친 뒤(error: 'fixed'): 오류 뒤 칸 하나를 고치면 그 칸의 글이 묶음 상자에 남지 않는다(gone — 상자에 남으면 안 되는 글)
  {
    key: 'login-fixed', error: 'fixed', gone: '이메일', name: '로그인(빈 채 → 이메일만 채움)', path: '/admin/login/', roles: [null], ready: 'form',
    open: async (page) => {
      await page.locator('[data-login-submit]').click();
      await page.locator('#login-email[aria-invalid="true"]').waitFor();
      await page.locator('#login-email').fill('manager@example.test');
    },
  },
  {
    key: 'event-edit-fixed', error: 'fixed', gone: '제목', name: '설명회 고치기(빈 제목 · 일시 → 제목만 채움)', path: '/admin/events/', roles: ['manager'], ready: '.adm-card',
    open: async (page) => {
      await page.locator('.adm-card', { hasText: '학부모 간담회' }).locator('button[data-row-edit]').click();
      await page.locator('dialog[open]').waitFor();
      await page.locator('dialog[open] [data-field="title"]').fill('');
      await page.locator('dialog[open] [data-field="event_at"]').fill('');
      await page.locator('dialog[open] .adm-dialog__footer .adm-btn--primary').first().click();
      await page.locator('dialog[open] [data-field="title"][aria-invalid="true"]').waitFor();
      await page.locator('dialog[open] [data-field="title"]').fill('[가짜] 학부모 간담회');
    },
  },
  {
    key: 'notice-new-fixed', error: 'fixed', gone: '제목을 입력하세요.', name: '공지 글쓰기(빈 채 → 제목만 채움)', path: '/admin/notices/#new', roles: ['manager'], ready: '[data-post-actions]',
    open: async (page) => {
      await page.locator('[data-post-actions] .adm-btn--primary').first().click();
      const title = page.locator('[data-field="title"]');
      await page.locator('[data-field="title"][aria-invalid="true"]').waitFor();
      await title.fill('[가짜] 공지 제목');
    },
  },
];

/** 그 표 쓰기(POST · PATCH · DELETE)만 권한 거절(읽기는 가짜 응답 그대로) — 서버 거절 오류 장면 */
async function failWrite(page, table, { status = 403, code = '42501', message = 'new row violates row-level security policy' } = {}) {
  await page.route(new RegExp(`/rest/v1/${table}(\\?|$)`), (route) =>
    ['POST', 'PATCH', 'DELETE'].includes(route.request().method())
      ? route.fulfill({ status, json: { code, message, details: null, hint: null } })
      : route.fallback(),
  );
}
/** 관리자 계정 함수의 그 동작만 거절(함수가 돌려주는 { error } 글) */
async function failFunction(page, action, message) {
  await page.route(/\/functions\/v1\//, (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    return route.request().method() === 'POST' && body.action === action ? route.fulfill({ status: 400, json: { error: message } }) : route.fallback();
  });
}

/** 상태 화면 도우미 */
function emptyAll(t) {
  for (const k of ['posts', 'inquiries', 'events', 'result_entries']) t[k] = [];
}
async function chip(page, label) {
  await page.locator('.adm-chip', { hasText: label }).first().click();
  await page.getByText('조건에 맞는').waitFor();
}
async function chipData(page, key) {
  await page.locator(`[data-chip="${key}"]`).click();
  await page.getByText('조건에 맞는').waitFor();
}
/** 그 표 읽기만 서버 오류(쓰기 · 다른 표는 가짜 응답 그대로) */
async function failRest(page, table) {
  await page.route(new RegExp(`/rest/v1/${table}(\\?|$)`), (route) =>
    route.request().method() === 'GET' || route.request().method() === 'HEAD'
      ? route.fulfill({ status: 500, json: { code: 'XX000', message: 'Failed to fetch', details: null, hint: null } })
      : route.fallback(),
  );
}
/** 글 만들기 일반 공지: 주요 정보를 채우고 미리보기(3) · 확인 요청(4)까지 */
async function noticeTo(page, step) {
  await page.locator('[data-template="general_notice"]').first().click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.locator('[data-write-step] [data-field="title"]').fill('[가짜] 일반 공지 점검 글');
  await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 점검 본문입니다.');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
  if (step === 'request') {
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="request"]').waitFor();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  }
}
