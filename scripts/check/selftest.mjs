/**
 * npm run check:selftest — 검사 규칙이 위반 예시는 잡고 정상 코드는 막지 않는지 시험한다.
 * 규칙을 고치거나 늘리면 여기에 통과·실패 예시를 함께 추가한다.
 * 예시 코드는 가상의 경로(file)로 검사하므로 저장소에 파일을 만들지 않는다.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import stylelint from 'stylelint';
import { ESLint } from 'eslint';
import { rules } from './rules.mjs';
import { classify, hasSharedReason, taskKeyOf } from './ownership.mjs';
import { checkSharedCopies } from './shared-copy.mjs';
import { PROMPT_MARKER } from '../../supabase/functions/_shared/prompt-marker.ts';
import { readFileSync } from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * @typedef {{ tool: 'stylelint' | 'eslint' | 'rules', rule: string, file: string, code: string, expect: 'pass' | 'fail' }} Case
 * @type {Case[]}
 */
/** 연결 파일 지금 꼴(통과해야 함)과 고치기 전 꼴(2026-12-17 전 — 모든 요청에 10초) */
const SUPABASE_TS = readFileSync(new URL('../../src/lib/supabase.ts', import.meta.url), 'utf8');
const OLD_SUPABASE_TS = [
  'const REQUEST_TIMEOUT_MS = 10_000;',
  'const fetchWithTimeout: typeof fetch = (input, init) => {',
  '  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);',
  '  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;',
  '  return fetch(input, { ...init, signal });',
  '};',
].join('\n');

const cases = [
  // ── 색상 hex (stylelint: .css, .astro <style>) ──
  { tool: 'stylelint', rule: 'color-no-hex', expect: 'fail', file: 'src/components/hub/A.astro', code: '<div></div>\n<style>.a { color: #1C1B19; }</style>' },
  { tool: 'stylelint', rule: 'color-no-hex', expect: 'fail', file: 'src/styles/extra.css', code: '.a { background: #fff; }' },
  { tool: 'stylelint', rule: 'color-no-hex', expect: 'pass', file: 'src/components/hub/A.astro', code: '<div></div>\n<style>.a { color: var(--c-ink); border-color: transparent; fill: currentColor; }</style>' },
  { tool: 'stylelint', rule: 'color-no-hex', expect: 'pass', file: 'src/styles/tokens.css', code: ':root { --c-ink: #1C1B19; }' },
  { tool: 'stylelint', rule: 'function-disallowed-list', expect: 'fail', file: 'src/components/hub/A.astro', code: '<style>.a { box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08); }</style>' },
  { tool: 'stylelint', rule: 'function-disallowed-list', expect: 'pass', file: 'src/components/hub/A.astro', code: '<style>.a { background: color-mix(in srgb, var(--c-ink) 40%, transparent); }</style>' },
  { tool: 'stylelint', rule: 'color-named', expect: 'fail', file: 'src/components/hub/A.css', code: '.a { color: white; }' },
  // ── rem 금지 ──
  { tool: 'stylelint', rule: 'unit-disallowed-list', expect: 'fail', file: 'src/components/center/B.astro', code: '<style>.a { margin: 1.5rem; }</style>' },
  { tool: 'stylelint', rule: 'unit-disallowed-list', expect: 'pass', file: 'src/components/center/B.astro', code: '<style>.a { margin: 24px; letter-spacing: 0.2em; }</style>' },
  // ── max-width 미디어쿼리 금지 ──
  { tool: 'stylelint', rule: 'media-feature-name-disallowed-list', expect: 'fail', file: 'src/components/hub/C.astro', code: '<style>@media (max-width: 767px) { .a { display: none; } }</style>' },
  { tool: 'stylelint', rule: 'media-feature-range-notation', expect: 'fail', file: 'src/components/hub/C.astro', code: '<style>@media (width < 768px) { .a { display: none; } }</style>' },
  { tool: 'stylelint', rule: 'media-feature-name-disallowed-list', expect: 'pass', file: 'src/components/hub/C.astro', code: '<style>.a { display: none; } @media (min-width: 1024px) { .a { display: flex; } }</style>' },
  { tool: 'stylelint', rule: 'media-feature-name-disallowed-list', expect: 'pass', file: 'src/components/hub/C.astro', code: '<style>.a { max-width: 480px; }</style>' },

  // ── 인라인 style·SVG 속성 (rules) ──
  { tool: 'stylelint', rule: 'color-no-hex', expect: 'fail', file: 'src/components/hub/D.astro', code: '<p style="color: #7A5C2E">x</p>' },
  { tool: 'stylelint', rule: 'unit-disallowed-list', expect: 'fail', file: 'src/components/hub/D.astro', code: '<p style="margin: 1rem">x</p>' },
  { tool: 'rules', rule: 'inline-color-unit', expect: 'fail', file: 'src/components/hub/D.astro', code: '<p style={`color: #7A5C2E`}>x</p>' },
  { tool: 'rules', rule: 'inline-color-unit', expect: 'fail', file: 'src/components/hub/D.astro', code: '<svg><path stroke="#1C1B19" d="M0 0"/></svg>' },
  { tool: 'rules', rule: 'inline-color-unit', expect: 'fail', file: 'src/components/hub/D.astro', code: '---\nconst s = 2;\n---\n<p style={`margin: ${s}rem`}>x</p>' },
  { tool: 'rules', rule: 'inline-color-unit', expect: 'fail', file: 'src/components/hub/D.astro', code: '<p style={`background: rgba(0,0,0,.1)`}>x</p>' },
  { tool: 'rules', rule: 'inline-color-unit', expect: 'pass', file: 'src/components/hub/D.astro', code: '---\nconst h = 40;\n---\n<a href="#about">x</a>\n<div style={`--h: ${h}px; color: var(--c-ink)`}></div>\n<svg><path stroke="currentColor" d="M0 0"/></svg>' },
  { tool: 'rules', rule: 'inline-color-unit', expect: 'pass', file: 'src/components/hub/D.astro', code: '---\nconst id = "#abc";\n---\n<script>const c = "#fff";</script>\n<p>#123 번 공지</p>' },
  { tool: 'rules', rule: 'script-style-color', expect: 'fail', file: 'src/lib/motion.ts', code: "el.style.color = '#ffffff';" },
  { tool: 'rules', rule: 'script-style-color', expect: 'pass', file: 'src/lib/motion.ts', code: "el.style.opacity = '1';\nconst link = '#reserve';" },
  { tool: 'rules', rule: 'media-max-width-script', expect: 'fail', file: 'src/components/center/E.ts', code: "const m = window.matchMedia('(max-width: 1023px)');" },
  { tool: 'rules', rule: 'media-max-width-script', expect: 'pass', file: 'src/components/center/E.ts', code: "const m = window.matchMedia('(min-width: 1024px)');" },

  // ── viewport 확대 금지 ──
  { tool: 'rules', rule: 'viewport-zoom', expect: 'fail', file: 'src/layouts/X.astro', code: '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">' },
  { tool: 'rules', rule: 'viewport-zoom', expect: 'fail', file: 'dist/index.html', code: '<meta name="viewport" content="width=device-width, user-scalable=no">' },
  { tool: 'rules', rule: 'viewport-zoom', expect: 'pass', file: 'src/layouts/X.astro', code: '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' },

  // ── service_role ──
  { tool: 'rules', rule: 'no-service-role', expect: 'fail', file: 'src/lib/admin/api.ts', code: "const key = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;" },
  { tool: 'rules', rule: 'no-service-role', expect: 'fail', file: 'dist/_astro/index.js', code: 'var r="service_role";' },
  { tool: 'rules', rule: 'no-service-role', expect: 'pass', file: 'src/lib/admin/api.ts', code: "const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;" },

  // ── createClient 는 supabase.ts 에서만 (eslint) ──
  { tool: 'eslint', rule: 'no-restricted-imports', expect: 'fail', file: 'src/components/forms/F.ts', code: "import { createClient } from '@supabase/supabase-js';\nexport const c = createClient('a', 'b');\n" },
  { tool: 'eslint', rule: 'no-restricted-imports', expect: 'fail', file: 'src/components/hub/F.astro', code: "---\nimport { createClient } from '@supabase/supabase-js';\nconst c = createClient('a', 'b');\n---\n<p>{String(c)}</p>\n" },
  { tool: 'eslint', rule: 'no-restricted-imports', expect: 'pass', file: 'src/lib/supabase.ts', code: "import { createClient } from '@supabase/supabase-js';\nexport const c = createClient('a', 'b');\n" },
  { tool: 'eslint', rule: 'no-restricted-imports', expect: 'pass', file: 'src/lib/admin/types.ts', code: "import type { SupabaseClient } from '@supabase/supabase-js';\nexport type C = SupabaseClient;\n" },

  // ── 방문자 제출 insert 뒤 select 금지 (eslint) ──
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'fail', file: 'src/lib/booking.ts', code: "declare const s: { from(t: string): { insert(r: object): { select(): Promise<void> } } };\nexport const run = () => s.from('inquiries').insert({}).select();\n" },
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'fail', file: 'src/components/forms/G.astro', code: "<script>\n  import { getSupabase } from '../../lib/supabase';\n  getSupabase()?.from('inquiries').insert({ a: 1 }).select('id');\n</script>\n" },
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'pass', file: 'src/lib/booking.ts', code: "declare const s: { from(t: string): { insert(r: object): Promise<void> } };\nexport const run = () => s.from('inquiries').insert({});\n" },
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'pass', file: 'src/lib/admin/x.ts', code: "declare const s: { from(t: string): { insert(r: object): { select(): Promise<void> } } };\nexport const run = () => s.from('notices').insert({}).select();\n" },

  // ── 영역 간 import ──
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/hub/H.astro', code: "---\nimport X from '../center/CenterStories.astro';\n---" },
  // 글 공용 틀(components/posts)은 영역이 아니어서 hub·center 가 쓸 수 있고, posts 는 영역에 기대지 않는다.
  { tool: 'rules', rule: 'area-imports', expect: 'pass', file: 'src/components/hub/H.astro', code: "---\nimport C from '../posts/PostCard.astro';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/posts/H.astro', code: "---\nimport X from '../center/CenterSubPage.astro';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/center/H.astro', code: "---\nimport X from '../admin/Table.astro';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/forms/H.ts', code: "import { a } from '../hub/util';" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/admin/H.ts', code: "import { a } from '../forms/BookingForm.astro';" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/hub/H.astro', code: "---\nimport P from '../forms/parts/Consent.astro';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/common/H.astro', code: "---\nimport X from '../hub/Hero.astro';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/pages/index.astro', code: "---\nimport { listInquiries } from '../lib/admin/inquiries';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'pass', file: 'src/components/hub/H.astro', code: "---\nimport BookingForm from '../forms/BookingForm.astro';\nimport Button from '../common/Button.astro';\nimport { getCenters } from '../../lib/centers';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'pass', file: 'src/pages/[center]/index.astro', code: "---\nimport BookingForm from '../../components/forms/BookingForm.astro';\nimport About from '../../components/center/About.astro';\n---" },
  { tool: 'rules', rule: 'area-imports', expect: 'pass', file: 'src/pages/admin/index.astro', code: "---\nimport Inbox from '../../components/admin/Inbox.astro';\nimport { listInquiries } from '../../lib/admin/inquiries';\n---" },

  // ── 금지 문구 ──
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'src/components/center/I.astro', code: '<p>상담은 원장이 직접 합니다.</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'src/components/center/I.astro', code: '<p>원장이 매 학기\n직접 반을 편성합니다</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'src/components/hub/I.astro', code: '<p>지역 최강 수학 학원</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'src/data/x.json', code: '{"t": "합격자 수 1위"}' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/index.html', code: '<p>최다 합격</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'pass', file: 'src/components/hub/I.astro', code: '<p>내신 최상위 · 11위 → 3위</p><p>[센터 소개 한두 줄]</p>' },
  // 목록 파일(src/lib/content-rules.ts)은 금지 문구를 담고 있어 검사에서 뺀다. 다른 파일·빌드 결과는 그대로 검사한다.
  { tool: 'rules', rule: 'banned-phrases', expect: 'pass', file: 'src/lib/content-rules.ts', code: "// 예: 최고 · 최다\nexport const x = /최강/g;" },
  { tool: 'rules', rule: 'banned-phrases', expect: 'pass', file: 'src/lib/tone.ts', code: "export const W = [{ label: '최고의 · 최고급 · 최고 수준' }];" },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'src/lib/tone-copy.ts', code: "export const W = '최고의 수업';" },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'src/lib/admin/publish-check.ts', code: "// 최고 수준" },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/_astro/review.js', code: 'const t="독보적";' },

  // ── 끝 슬래시 정책 ──
  { tool: 'rules', rule: 'trailing-slash', expect: 'fail', file: 'src/components/hub/J.astro', code: '<a href="/songdo">송도</a>' },
  { tool: 'rules', rule: 'trailing-slash', expect: 'fail', file: 'src/lib/nav.ts', code: "export const n = [{ label: 'x', href: '/results' }];" },
  { tool: 'rules', rule: 'trailing-slash', expect: 'fail', file: 'src/components/hub/J.astro', code: '<a href="/reserve?center=songdo">예약</a>' },
  { tool: 'rules', rule: 'trailing-slash', expect: 'pass', file: 'src/components/hub/J.astro', code: '---\nconst id = "songdo";\n---\n<a href="/songdo/">송도</a><a href="/">홈</a><a href="/#centers">센터</a><a href="/reserve/?center=songdo">예약</a><a href={`/privacy/#${id}`}>방침</a><a href={`/${id}/`}>센터</a><link rel="preload" href="/fonts/MaruBuri-SemiBold.woff2"><a href="https://example.com/x">외부</a><a href="tel:0320000000">전화</a>' },

  // ── 방문자 코드의 posts 전체 칸 읽기 금지(review-flow 묶음 C) ──
  { tool: 'rules', rule: 'posts-select-star', expect: 'fail', file: 'src/lib/posts-data.ts', code: "const r = await sb.from('posts').select('*').eq('id', 1);" },
  { tool: 'rules', rule: 'posts-select-star', expect: 'fail', file: 'src/components/hub/K.astro', code: "---\nconst r = await sb\n  .from(\"posts\")\n  .select()\n  .limit(1);\n---" },
  { tool: 'rules', rule: 'posts-select-star', expect: 'fail', file: 'src/components/posts/K.ts', code: "sb.from('posts').select(' *, centers(name)')" },
  { tool: 'rules', rule: 'posts-select-star', expect: 'pass', file: 'src/lib/posts-data.ts', code: "sb.from('posts').select(POST_COLUMNS).eq('status', 'published'); sb.from('posts').select('id,title'); sb.from('events').select('*');" },
  { tool: 'rules', rule: 'posts-select-star', expect: 'pass', file: 'src/lib/admin/screens/posts.ts', code: "ctx.supabase.from('posts').select('*').eq('id', id);" },
  // ── 방문자 코드의 events 전체 칸 읽기 금지(event-notice 묶음 5F) ──
  { tool: 'rules', rule: 'events-select-star', expect: 'fail', file: 'src/components/hub/hub-data.ts', code: "const r = await sb.from('events').select('*').eq('is_visible', true);" },
  { tool: 'rules', rule: 'events-select-star', expect: 'fail', file: 'src/lib/booking.ts', code: "const r = await client\n  .from(\"events\")\n  .select()\n  .limit(20);" },
  { tool: 'rules', rule: 'events-select-star', expect: 'fail', file: 'src/pages/events/K.astro', code: "---\nconst r = await sb.from('events').select('*, centers(name)');\n---" },
  { tool: 'rules', rule: 'events-select-star', expect: 'pass', file: 'src/components/hub/hub-data.ts', code: "sb.from('events').select(EVENT_COLUMNS).eq('is_visible', true); sb.from('events').select('id,title,event_at,center_id'); sb.from('posts').select('*');" },
  { tool: 'rules', rule: 'events-select-star', expect: 'pass', file: 'src/lib/admin/screens/dashboard.ts', code: "ctx.supabase.from('events').select('*').eq('id', id);" },
  // ── 방문자 코드의 정원(events.capacity) 읽기 금지(event-notice 묶음 5F-2, 원장님 결정 2026-12-07) ──
  { tool: 'rules', rule: 'events-capacity-visitor', expect: 'fail', file: 'src/components/hub/hub-data.ts', code: "export const EVENT_COLUMNS = 'id, center_id, title, event_at, capacity';" },
  { tool: 'rules', rule: 'events-capacity-visitor', expect: 'fail', file: 'src/components/hub/EventDetail.astro', code: "---\nconst n = event.capacity;\n---\n<dd>{event?.capacity}명</dd>" },
  { tool: 'rules', rule: 'events-capacity-visitor', expect: 'pass', file: 'src/lib/post-event.ts', code: "/** 정원(capacity)은 보이지 않는다 */\n// capacity 없음\nconst url = 'https://example.com'; const cols = 'id,kind';" },
  { tool: 'rules', rule: 'events-capacity-visitor', expect: 'pass', file: 'src/lib/admin/screens/content.ts', code: "ctx.supabase.from('events').select('id, capacity');" },
  { tool: 'rules', rule: 'events-capacity-visitor', expect: 'pass', file: 'src/components/hub/tests/hub.e2e.mjs', code: "const EVENTS = [{ id: 'a', capacity: 30 }];" },

  // ── 화면 글자 조사 괄호 금지(관리자 작은 고침 2, 2026-12-17) ──
  { tool: 'rules', rule: 'josa-paren', expect: 'fail', file: 'src/lib/post-newsletter.ts', code: "whole(`${label}은(는) ${max}개까지 넣을 수 있습니다.`);" },
  { tool: 'rules', rule: 'josa-paren', expect: 'fail', file: 'src/components/hub/X.astro', code: '<p>센터(으)로 가기</p>' },
  { tool: 'rules', rule: 'josa-paren', expect: 'fail', file: 'supabase/functions/ai-write/errors.ts', code: "export const M = '파일이(가) 없습니다.'; // 주석 뒤" },
  { tool: 'rules', rule: 'josa-paren', expect: 'fail', file: 'src/lib/admin/x.ts', code: "const url = 'https://a.b/c'; const m = '값을(를) 넣으세요';" },
  { tool: 'rules', rule: 'josa-paren', expect: 'pass', file: 'src/lib/admin/x.ts', code: "// 빈 목록 \"아직 ○○이(가) 없습니다\"\n/** 은(는) · (으)로 설명 */\nconst m = `${w}${eunNeun(w)} 없습니다`; const u = 'https://a.b'; // 을(를) 고름" },
  { tool: 'rules', rule: 'josa-paren', expect: 'pass', file: 'src/lib/__tests__/josa.test.ts', code: "assert.equal(eulReul('WEIZ'), '을(를)');" },
  { tool: 'rules', rule: 'josa-paren', expect: 'pass', file: 'src/lib/josa.ts', code: "if (f === null) return '을(를)';" },
  { tool: 'rules', rule: 'josa-paren', expect: 'pass', file: 'supabase/functions/_shared/x.ts', code: "const m = '이(가)';" },

  // ── 관리자 화면 옛 역할 이름(관리자 점검 F1, 2026-12-17) ──
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/lib/admin/review-ui.ts', code: "export const T = { request: '원장님께 확인을 요청했습니다' };" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/lib/admin/screens/results.ts', code: 'const m = `운영실이 넣은 줄은 ${x}`;' },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/lib/admin/screens/accounts.ts', code: "h('input', { placeholder: '예: 송도 실장' });" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/pages/admin/review.astro', code: '---\n---\n<p>원장 확인 뒤 공개</p>' },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/components/admin/nav.ts', code: "const label = '운영실'; // 메뉴" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'src/lib/admin/review-ui.ts', code: "// 원장님 결정 2026-12-17\n/** 운영실 · 실장 옛 이름 */\nexport const T = { request: '총괄 관리자에게 확인을 요청했습니다', back: '센터 관리자에게 보입니다' };" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'src/lib/admin/__tests__/db-rules.mjs', code: "deny('공개는 원장님만 할 수 있습니다.');" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'src/lib/admin/__tests__/x.e2e.mjs', code: "await page.getByText('운영실').waitFor();" },
  // Item 131 후속: 관리자 화면에도 나오는 공용 파일(글 틀 사진 도움말 · 금지 문구 글)과 서버 함수 안내 글도 본다. AI 지시문 · 가짜 응답 · _shared 복사본은 보지 않는다
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/lib/content-rules.ts', code: "export const B = [{ why: '원장님 확정 문구를 받으세요.' }];" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'src/lib/post-template.ts', code: "const help = '운영실이 올린 사진은 공개 전에 확인합니다.';" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'supabase/functions/ai-image/handler.ts', code: "export const M = 'AI 대표 이미지 만들기는 원장님만 쓸 수 있습니다.';" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'fail', file: 'supabase/functions/invite-admin/index.ts', code: "return json({ error: '실장 계정은 만들 수 없습니다.' });" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'supabase/functions/ai-write/prompt.ts', code: "'고칠 점은 원장님이 바라는 말투를 다듬는 참고로만 쓴다.'," },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'supabase/functions/ai-extract/fake.ts', code: "rows: [['원장 도가람']]," },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'supabase/functions/_shared/content-rules.ts', code: "why: '원장님 확정 문구'" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'src/lib/content-rules.ts', code: "// 삭제된 문구: 원장이 직접 …\nexport const B = [{ why: '총괄 관리자에게 확정 문구를 받으세요.' }];" },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'src/lib/tone.ts', code: "principal: '원장'," },
  { tool: 'rules', rule: 'admin-role-names', expect: 'pass', file: 'src/lib/ai-guard.ts', code: "const WORDS = '원장님 원장 실장님 실장'.split(' ');" },

  // ── 방문자 코드의 합격 실적 실명 길 금지(result-entries 9B, 원장님 결정 2026-12-08) ──
  { tool: 'rules', rule: 'result-private-visitor', expect: 'fail', file: 'src/lib/results.ts', code: "export const COLS = 'id, masked_name, student_name';" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'fail', file: 'src/components/hub/results-data.ts', code: "await sb.rpc('result_entries_private', { p_ids: null });" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'fail', file: 'src/components/center/CenterResults.astro', code: "---\n// result_entries 를 읽는다. 실명(student_name)은 안 읽는다\n---\n<p>x</p>" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'fail', file: 'src/components/hub/r.ts', code: 'const COLS = `id,\n  institution,\n  student_name`;' },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'pass', file: 'src/lib/booking.ts', code: "await sb.from('inquiries').insert({ center_id, student_name: name, grade });\nconst cols = 'center_id, student_name, grade';" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'fail', file: 'src/pages/results/index.astro', code: "---\nconst { data } = await sb.from('result_entries').select('*');\n---" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'fail', file: 'src/components/hub/x.ts', code: "sb.from('result_settings')\n  .select()" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'pass', file: 'src/lib/results.ts', code: "export const COLS = 'id, center_ids, masked_name, origin_school';\nsb.from('result_entries').select(COLS);\nconst studentName = 1; const my_student_name_x = 2;" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'pass', file: 'src/lib/admin/result-entries.ts', code: "c.rpc('result_entries_private', { p_ids: null }); const x = r.student_name;" },
  { tool: 'rules', rule: 'result-private-visitor', expect: 'pass', file: 'src/components/hub/tests/results.e2e.mjs', code: "const ROW = { student_name: '가짜하나' };" },

  // ── 방문자 코드의 조회수 표 읽기 금지(Item 156 묶음 PV, 원장님 결정 2026-12-17) ──
  { tool: 'rules', rule: 'post-views-visitor', expect: 'fail', file: 'src/lib/post-views.ts', code: "const { data } = await sb.from('post_views').select('views').eq('post_id', id);" },
  { tool: 'rules', rule: 'post-views-visitor', expect: 'fail', file: 'src/components/posts/PostArticle.astro', code: '---\n---\n<script>\n  sb.from( `post_views` ).select("*");\n</script>' },
  { tool: 'rules', rule: 'post-views-visitor', expect: 'fail', file: 'src/components/hub/x.ts', code: 'sb.from("post_views")\n  .select("post_id,views")' },
  { tool: 'rules', rule: 'post-views-visitor', expect: 'pass', file: 'src/lib/post-views.ts', code: "/** 표 post_views 는 읽지 않는다 */\nawait sb.rpc('increment_post_view', { p_post_id: id });" },
  { tool: 'rules', rule: 'post-views-visitor', expect: 'pass', file: 'src/lib/admin/post-views.ts', code: "await supabase.from('post_views').select('post_id,views').in('post_id', ids);" },
  { tool: 'rules', rule: 'post-views-visitor', expect: 'pass', file: 'src/lib/admin/__tests__/x.e2e.mjs', code: "page.evaluate(() => sb.from('post_views').select());" },
  { tool: 'rules', rule: 'post-views-visitor', expect: 'pass', file: 'src/components/posts/tests/posts.e2e.mjs', code: "const q = sb.from('post_views');" },

  // ── AI 글쓰기 프롬프트 표시 글자가 화면 코드 · 빌드 결과에 없음(글 자동화 7단계, 계획서 1-I) ──
  { tool: 'rules', rule: 'ai-prompt-marker', expect: 'fail', file: 'dist/_astro/write.js', code: `const p="${PROMPT_MARKER}\\n너는 학원 안내 문장을 쓴다";` },
  { tool: 'rules', rule: 'ai-prompt-marker', expect: 'fail', file: 'dist/admin/write/index.html', code: `<script>var s=\`${PROMPT_MARKER}\`</script>` },
  { tool: 'rules', rule: 'ai-prompt-marker', expect: 'fail', file: 'src/lib/admin/ai-write.ts', code: `export const SYSTEM = '${PROMPT_MARKER} 역할: 안내 문장';` },
  { tool: 'rules', rule: 'ai-prompt-marker', expect: 'fail', file: 'public/data/prompt.txt', code: `${PROMPT_MARKER}` },
  { tool: 'rules', rule: 'ai-prompt-marker', expect: 'pass', file: 'src/lib/admin/ai-write.ts', code: "export const call = (sb, body, c) => sb.functions.invoke('ai-write', { body, signal: c.signal });" },
  { tool: 'rules', rule: 'ai-prompt-marker', expect: 'pass', file: 'dist/_astro/write.js', code: 'const r=await s.functions.invoke("ai-write",{body:b});' },

  // ── 연결 시간 제한(supabase-timeout · fn-invoke-signal, 2026-12-17: 공통 10초가 서버 함수에 걸려 AI 가 10.0초에 끊김) ──
  { tool: 'rules', rule: 'supabase-timeout', expect: 'pass', file: 'src/lib/supabase.ts', code: SUPABASE_TS },
  // 일부러 넣은 잘못: 고치기 전 꼴(모든 요청에 10초)
  { tool: 'rules', rule: 'supabase-timeout', expect: 'fail', file: 'src/lib/supabase.ts', code: OLD_SUPABASE_TS },
  // 서버 함수 주소를 공통 제한으로 되돌림 · 바닥 제한을 150초보다 짧게
  { tool: 'rules', rule: 'supabase-timeout', expect: 'fail', file: 'src/lib/supabase.ts', code: SUPABASE_TS.replace(/return FUNCTION_TIMEOUT_MS/, 'return REQUEST_TIMEOUT_MS') },
  { tool: 'rules', rule: 'supabase-timeout', expect: 'fail', file: 'src/lib/supabase.ts', code: SUPABASE_TS.replace(/FUNCTION_TIMEOUT_MS = [\d_]+;/, 'FUNCTION_TIMEOUT_MS = 10_000;') },
  { tool: 'rules', rule: 'supabase-timeout', expect: 'fail', file: 'src/lib/supabase.ts', code: SUPABASE_TS.replace(/timeout\(timeoutFor\(url, method\)\)/, 'timeout(REQUEST_TIMEOUT_MS)') },
  { tool: 'rules', rule: 'fn-invoke-signal', expect: 'fail', file: 'src/lib/admin/accounts.ts', code: "export const call = (sb, body) => sb.functions.invoke('invite-admin', { body });" },
  { tool: 'rules', rule: 'fn-invoke-signal', expect: 'fail', file: 'src/lib/admin/x.ts', code: "export const call = (sb) =>\n  sb.functions.invoke('ai-image', {\n    body: { a: (1) },\n  });" },
  { tool: 'rules', rule: 'fn-invoke-signal', expect: 'pass', file: 'src/lib/admin/x.ts', code: "export const call = (sb, ctrl) =>\n  sb.functions.invoke('ai-image', {\n    body: { a: (1) },\n    signal: ctrl.signal,\n  });" },
  // 시험 파일은 보지 않는다
  { tool: 'rules', rule: 'fn-invoke-signal', expect: 'pass', file: 'src/lib/admin/__tests__/x.test.ts', code: "export const call = (sb, body) => sb.functions.invoke('ai-write', { body });" },

  // ── 일정 묶음 이름(event-names: "설명회·간담회·행사" · 줄여 "일정", 화면 통일 가6) ──
  { tool: 'rules', rule: 'event-names', expect: 'fail', file: 'src/components/hub/EventList.astro', code: '<p class="events__empty">예정된 설명회가 없습니다.</p>' },
  { tool: 'rules', rule: 'event-names', expect: 'fail', file: 'src/lib/admin/screens/dashboard.ts', code: "const t = '이번 주 설명회';" },
  { tool: 'rules', rule: 'event-names', expect: 'fail', file: 'src/components/admin/nav.ts', code: "export const x = { label: '설명회·간담회' };" },
  { tool: 'rules', rule: 'event-names', expect: 'fail', file: 'dist/events/index.html', code: '<p>다른 일정은 설명회 목록에서 확인해 주세요.</p>' },
  { tool: 'rules', rule: 'event-names', expect: 'pass', file: 'src/components/admin/nav.ts', code: "export const x = { label: '설명회·간담회·행사' };" },
  { tool: 'rules', rule: 'event-names', expect: 'pass', file: 'src/lib/posts.ts', code: "export const k = '설명회 및 간담회'; // 설명회·간담회 묶음(주석은 보지 않음)" },
  { tool: 'rules', rule: 'event-names', expect: 'pass', file: 'src/lib/admin/__tests__/x.test.ts', code: "assert.equal(t, '이번 주 설명회');" },
  // ── 없앤 기능 낱말(removed-features: 카카오톡 상담 · 수강신청 · 수강후기 · 시간표 · 내신분석 칸 — 원장님 결정) ──
  // 일부러 넣은 잘못: 문서에 있는 기능처럼 남음(PR #105 에서 채점자가 찾은 꼴)
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'docs/13-tasks-for-orca.md', code: '- 실적(센터별, 각주), 학년별 로드맵, 수강신청 탭(센터 subjects 기준)' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'HANDOFF.md', code: '| 모바일 고정 바 | 하단: 전화 · 카카오톡 상담 · 예약하기 3칸 |' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'AGENTS.md', code: '- 센터 정보: 주소 · 전화 · 카카오 채널 링크' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'docs/05-page-center.md', code: '  시간표·설명회·공지·후기, 오시는 길' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'docs/05-page-center.md', code: '- 내신분석 메뉴에서 학교별 글을 본다' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'docs/04-page-hub.md', code: '## 7. 수강 후기' },
  // 코드 문자열 · 마크업 · 빌드된 화면
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'src/components/hub/R.astro', code: '---\nconst a = 1;\n---\n<a href="/reviews/">수강후기 보기</a>' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'src/components/common/BottomBar.astro', code: '<a class="bar__kakao" href="#">카카오톡 상담</a>' },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'src/lib/admin/screens/center.ts', code: "export const label = '카카오톡 채널 주소';" },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'src/lib/x.ts', code: "const a = '수강신청'; // 쓰지 않음 — 주석에 적어도 문자열은 화면에 남는다" },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'src/lib/x.ts', code: "const u = 'https://example.com/a'; const t = '수강후기';" },
  { tool: 'rules', rule: 'removed-features', expect: 'fail', file: 'dist/songdo/index.html', code: '<nav><a href="/songdo/apply/">수강신청</a></nav>' },
  // 정상: 없앴다는 기록 · 지금 쓰는 낱말 · 주석 · 시험 · 참고 문서
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'HANDOFF.md', code: '| 없앤 기능 | 수강신청 · 강좌 · 시간표 · 내신분석(→ 센터 이야기 분류) · 수강후기 (원장님 결정 2026-11-30). DB 표는 남김 |' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'docs/03-design-system.md', code: '| 하단 고정 바 | 2칸: 전화 · 예약하기. 카카오톡 상담은 쓰지 않는다(원장 결정 2026-12-12) |' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'docs/06-booking-flow.md', code: '## ~~B. 수강신청 → 테이블 course_applications~~ (삭제, 원장님 결정 2026-11-30)\n수강신청서 화면을 지웠고 표는 남아 있다.' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'docs/08-admin.md', code: '| 센터 정보 | 지도 링크(네이버·카카오맵) · 카카오톡 공유 미리보기 · 카카오톡 인앱 브라우저에서 확인 |' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'docs/07-database-and-security.md', code: '| category | 센터 이야기: 내신분석 · 내신 우수자 · 수업 살펴보기 · 학습노트 · 행사 |\n- 주변 학교 목록(내신분석용)' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'src/lib/booking.ts', code: '/**\n * 예약 제출 규칙. 옛 수강신청 화면 참고\n */\n// 카카오 채널 칸은 DB 에만\nexport const a = 1;\n<!-- 수강후기 -->' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'src/lib/ai-guard.ts', code: "const WORDS = '교재 시간표 진도표';\nexport const CATS = ['내신분석', '학습노트'];" },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'src/lib/admin/__tests__/admin-mock.e2e.mjs', code: "assert.equal(await page.getByText('새 수강신청').count(), 0, '수강신청 건수가 남아 있습니다');" },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'docs/15-references-and-competitors.md', code: '- 메뉴: 학원소개 · 수강신청(학기별) · 시간표/내신분석 · 수강후기' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'docs/quality/2026-12-07-stage2b.json', code: '{"note": "수강신청 탭"}' },
  { tool: 'rules', rule: 'removed-features', expect: 'pass', file: 'dist/songdo/index.html', code: '<script type="application/ld+json">{"x":"수강신청"}</script><p>센터 이야기 · 공지</p>' },
  // 예외 하나(총괄 결정 2026-12-29): 문항 메모 안에 붙여 쓴 교재 단계 이름 — 받는 꼴 둘, 여전히 막는 꼴
  { tool: 'rules', rule: 'banned-phrases', expect: 'pass', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>일품의 최고수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'pass', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>일품의 최고수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'pass', file: 'dist/cheongna/stories/9/index.html', code: '<table class="post-qtable" role="table"><tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader">14</th><td role="cell">상</td><td role="cell">신경향</td><td role="cell">식의 계산</td><td role="cell">일품의 최고수준 문제</td></tr></tbody></table>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'pass', file: 'dist/cheongna/stories/9/index.html', code: '<table class="post-qtable" role="table"><tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader">14</th><td role="cell">상</td><td role="cell">신경향</td><td role="cell">식의 계산</td><td role="cell">일품의 최고수준 문제</td></tr></tbody></table>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>시험 개요</h2>\n<p>일품의 최고수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>시험 개요</h2>\n<p>일품의 최고수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>최고 수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>최고 수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>최고의 문제입니다.</p>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>최고의 문제입니다.</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>메모입니다.</p>\n<h2>학습 전략</h2>\n<h3>14번 · 난이도 상</h3>\n<p>일품의 최고수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>메모입니다.</p>\n<h2>학습 전략</h2>\n<h3>14번 · 난이도 상</h3>\n<p>일품의 최고수준 문제입니다.</p>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<table class="post-qtable" role="table"><tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader">14</th><td role="cell">상</td><td role="cell">신경향</td><td role="cell">최고수준 단원</td><td role="cell">메모</td></tr></tbody></table>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<table class="post-qtable" role="table"><tbody role="rowgroup"><tr role="row"><th scope="row" role="rowheader">14</th><td role="cell">상</td><td role="cell">신경향</td><td role="cell">최고수준 단원</td><td role="cell">메모</td></tr></tbody></table>' },
  { tool: 'rules', rule: 'banned-phrases', expect: 'fail', file: 'dist/cheongna/stories/9/index.html', code: '<h2>눈여겨볼 문항</h2>\n<h3>14번 · 난이도 상 · 신경향 · 식의 계산</h3>\n<p>최고수준의 수업입니다.</p>' },
  // ── 보이는 과장 낱말(visible-exaggeration: tone.ts EXAGGERATION_WORDS 14종 + 성과 100% — 하네스 고도화 2차 7번) ──
  // 방문자가 읽는 글자(빌드된 HTML 본문 · src/data 의 글자 값)만 본다. style · 주석 · 속성 · 스크립트 · 관리자 페이지 · 다른 칸의 100% 는 통과
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/index.html', code: '<main><p>완벽한 합격 보장</p></main>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'dist/songdo/index.html', code: '<section>\n<h2>지역 <b>유일</b>의 수업</h2>\n<p>합격률 <strong>100%</strong></p></section>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'fail', file: 'src/data/programs.json', code: '[{"id": "a", "summary": "프리미엄 영재 과정"}]' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'pass', file: 'dist/index.html', code: '<style>/* 완벽 */ .a{}</style><div data-note="프리미엄" title="명문"><p>최상위 선발반 수업</p></div><!-- 최초 -->' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'pass', file: 'dist/index.html', code: '<script>const t = "독점 보장";</script><ul><li>합격 설명회</li><li>농도 100% 용액 실험</li></ul>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'pass', file: 'dist/admin/index.html', code: '<p>프리미엄 낱말 검사 목록</p>' },
  { tool: 'rules', rule: 'visible-exaggeration', expect: 'pass', file: 'src/data/roadmap.json', code: '{"최초": "자유일기와 안전보장 수업", "n": 100}' },

  // ── 로고 자리(logo-placement: 머리 · 관리자 머리 = 원 + W, 바닥 = 전체 로고 — 원장님 결정 2026-12-15) ──
  { tool: 'rules', rule: 'logo-placement', expect: 'fail', file: 'src/components/common/SiteHeader.astro', code: '<a class="site-header__logo" href="/"><Logo tone="light" />{BRAND}</a>' },
  { tool: 'rules', rule: 'logo-placement', expect: 'fail', file: 'src/components/admin/AdminLayout.astro', code: '<a href="/admin/"><Logo tone="light" class="adm-brand__logo" /></a>' },
  { tool: 'rules', rule: 'logo-placement', expect: 'fail', file: 'src/components/common/Footer.astro', code: '<p class="site-footer__logo"><Logo tone="light" mark />{BRAND}</p>' },
  { tool: 'rules', rule: 'logo-placement', expect: 'fail', file: 'src/components/common/CenterHeader.astro', code: '<img src="/logo/weizmann-light-h40.png" alt="" />' },
  { tool: 'rules', rule: 'logo-placement', expect: 'pass', file: 'src/components/common/CenterHeader.astro', code: '<a href="/"><Logo tone="light" mark />{BRAND}</a>' },
  { tool: 'rules', rule: 'logo-placement', expect: 'pass', file: 'src/components/admin/AdminLayout.astro', code: '<a href="/admin/"><Logo tone="light" mark class="adm-brand__logo" /></a>' },
  { tool: 'rules', rule: 'logo-placement', expect: 'pass', file: 'src/components/common/Footer.astro', code: '<p class="site-footer__logo"><Logo tone="dark" />{BRAND}</p>' },
];

const eslint = new ESLint({ cwd: ROOT });

async function run(c) {
  if (c.tool === 'stylelint') {
    const result = await stylelint.lint({ code: c.code, codeFilename: path.join(ROOT, c.file), cwd: ROOT });
    return result.results.flatMap((r) => r.warnings.map((w) => ({ rule: w.rule, text: w.text })));
  }
  if (c.tool === 'eslint') {
    const [result] = await eslint.lintText(c.code, { filePath: path.join(ROOT, c.file) });
    return result.messages.map((m) => ({ rule: m.ruleId ?? 'parse', text: m.message }));
  }
  const rule = rules.find((r) => r.id === c.rule);
  if (!rule) throw new Error(`규칙 없음: ${c.rule}`);
  if (!rule.applies(c.file)) return [];
  return rule.check(c.file, c.code).map((f) => ({ rule: rule.id, text: f.message }));
}

let failed = 0;
for (const c of cases) {
  const found = await run(c);
  const hit = found.filter((f) => f.rule === c.rule);
  // 정상 예시는 다른 규칙에도 걸리면 안 된다(정상 코드를 막지 않는지 확인).
  const parseErrors = found.filter((f) => f.rule === 'parse');
  const ok = c.expect === 'fail' ? hit.length > 0 : found.length === 0;
  if (!ok || parseErrors.length) {
    failed += 1;
    console.error(`✗ [${c.tool}:${c.rule}] ${c.expect === 'fail' ? '위반을 잡지 못함' : '정상 코드를 막음'} — ${c.file}`);
    for (const f of found) console.error(`    ${f.rule}: ${f.text}`);
  } else {
    console.log(`✓ [${c.tool}:${c.rule}] ${c.expect} — ${c.file}`);
  }
}


// ── 폴더 소유권 (scripts/check/ownership.mjs, CI 의 check-ownership 이 사용) ──
/** @type {{ branch: string, file: string, expect: 'own' | 'shared' | 'outside', motionOnly?: boolean }[]} */
const ownershipCases = [
  { branch: 'AI-aca/t1-hub', file: 'src/pages/index.astro', expect: 'own' },
  { branch: 'AI-aca/t1-hub', file: 'src/components/hub/Hero.astro', expect: 'own' },
  { branch: 'AI-aca/t1-hub', file: 'src/pages/results/index.astro', expect: 'own' },
  { branch: 'AI-aca/t1-hub', file: 'src/pages/events/[id].astro', expect: 'own' },
  { branch: 'AI-aca/t1-hub', file: 'src/pages/privacy/index.astro', expect: 'outside' },
  { branch: 'AI-aca/t1-hub', file: 'src/components/center/About.astro', expect: 'outside' },
  { branch: 'AI-aca/t1-hub', file: 'src/components/common/Button.astro', expect: 'shared' },
  { branch: 't1-hub', file: 'verify/routes.json', expect: 'own' },
  { branch: 'AI-aca/t2-center', file: 'src/pages/[center]/timetable.astro', expect: 'own' },
  { branch: 'AI-aca/t2-center', file: 'src/data/roadmap.json', expect: 'own' },
  { branch: 'AI-aca/t2-center', file: 'src/pages/results/index.astro', expect: 'outside' },
  { branch: 'AI-aca/t3-forms', file: 'src/pages/privacy/index.astro', expect: 'own' },
  { branch: 'AI-aca/t3-forms', file: 'src/pages/reserve/index.astro', expect: 'own' },
  { branch: 'feature/t3_forms', file: 'src/components/forms/BookingForm.astro', expect: 'own' },
  { branch: 'AI-aca/t3-forms', file: 'src/pages/events/index.astro', expect: 'outside' },
  { branch: 'AI-aca/t4-admin', file: 'src/pages/privacy/index.astro', expect: 'outside' },
  { branch: 'AI-aca/t4-admin', file: 'supabase/storage-policies.sql', expect: 'own' },
  { branch: 'AI-aca/t5-seo', file: 'package.json', expect: 'shared' },
  { branch: 'AI-aca/t6-motion', file: 'src/components/hub/Hero.astro', expect: 'own', motionOnly: true },
  { branch: 'AI-aca/t6-motion', file: 'src/components/hub/Hero.astro', expect: 'outside', motionOnly: false },
  { branch: 'AI-aca/t7-qa', file: 'QA-REPORT.md', expect: 'own' },
  { branch: 'AI-aca/t1-hub', file: 'src/pages/admission/[no].astro', expect: 'own' },
  { branch: 'AI-aca/t2-center', file: 'src/pages/[center]/stories/[no].astro', expect: 'own' },
  { branch: 'AI-aca/t2-center', file: 'src/components/posts/PostCard.astro', expect: 'shared' },
  { branch: 'AI-aca/t4-admin', file: 'src/lib/posts.ts', expect: 'shared' },
  { branch: 'AI-aca/t1-hub', file: 'src/lib/post-template.ts', expect: 'shared' },
  { branch: 'AI-aca/t1-hub', file: 'src/lib/text-guard.ts', expect: 'shared' },
  { branch: 'AI-aca/t4-admin', file: 'src/lib/post-newsletter.ts', expect: 'shared' },
  { branch: 'AI-aca/t2-center', file: 'src/data/holidays.json', expect: 'shared' },
  { branch: 'AI-aca/t4-admin', file: 'src/lib/content-rules.ts', expect: 'shared' },
  { branch: 'AI-aca/t4-admin', file: 'src/lib/privacy-patterns.ts', expect: 'shared' },
  { branch: 'AI-aca/t2-center', file: 'verify/fake-data.mjs', expect: 'own' },
  // 글 자동화 7단계(계획서 1-I): AI 글쓰기 서버 함수 · 서버 함수 공용 폴더 · DB 묶음은 T4, 검사 모듈은 공용
  { branch: 'AI-aca/t4-admin', file: 'supabase/functions/ai-write/index.ts', expect: 'own' },
  { branch: 'AI-aca/t4-admin', file: 'supabase/functions/_shared/ai-guard.ts', expect: 'own' },
  { branch: 'AI-aca/t4-admin', file: 'supabase/ai-write.sql', expect: 'own' },
  { branch: 'AI-aca/t4-admin', file: 'supabase/ai-write-extra.sql', expect: 'outside' },
  { branch: 'AI-aca/t4-admin', file: 'src/lib/ai-guard.ts', expect: 'shared' },
  { branch: 'AI-aca/t1-hub', file: 'supabase/functions/ai-write/index.ts', expect: 'outside' },
  { branch: 'AI-aca/t1-hub', file: 'src/lib/ai-guard.ts', expect: 'shared' },
  // 관리자 전용 정적 파일(public/admin/**)은 T4, 다른 public 파일은 아님
  { branch: 'AI-aca/t4-admin', file: 'public/admin/vendor/mediapipe/1.2.3/vision_bundle.mjs', expect: 'own' },
  { branch: 'AI-aca/t4-admin', file: 'public/robots.txt', expect: 'outside' },
  { branch: 'AI-aca/t1-hub', file: 'public/admin/vendor/mediapipe/1.2.3/README.md', expect: 'outside' },
];
let ownershipTotal = 0;
for (const c of ownershipCases) {
  ownershipTotal += 1;
  const key = taskKeyOf(c.branch);
  const got = key ? classify(key, c.file, () => Boolean(c.motionOnly)) : '(작업 브랜치 아님)';
  if (got !== c.expect) {
    failed += 1;
    console.error(`✗ [ownership] ${c.branch} · ${c.file}: 기대 ${c.expect}, 결과 ${got}`);
  } else {
    console.log(`✓ [ownership] ${c.branch} · ${c.file} → ${got}`);
  }
}
const branchCases = [
  ['AI-aca/t0-scaffold', null],
  ['main', null],
  ['t12-x', null],
  ['AI-aca/t2-center', 't2'],
  ['T7', 't7'],
];
for (const [branch, expect] of branchCases) {
  ownershipTotal += 1;
  const got = taskKeyOf(branch);
  if (got !== expect) {
    failed += 1;
    console.error(`✗ [ownership] 브랜치 ${branch}: 기대 ${expect}, 결과 ${got}`);
  } else console.log(`✓ [ownership] 브랜치 ${branch} → ${got}`);
}
const reasonCases = [
  ['## 바꾼 것\n- x', false],
  ['## 공용 파일 변경 이유\n버튼 크기 변형이 필요함\n## 확인 방법', true],
  ['## 공용 파일 변경 이유\n<!-- 여기에 -->\n## 확인', false],
  ['## 공용 파일 변경 이유\n마지막 절이어도 내용이 있으면 통과', true],
];
for (const [body, expect] of reasonCases) {
  ownershipTotal += 1;
  if (hasSharedReason(body) !== expect) {
    failed += 1;
    console.error(`✗ [ownership] 공용 파일 이유 판정 오류: ${JSON.stringify(body)}`);
  } else console.log(`✓ [ownership] 공용 파일 이유 ${expect ? '있음' : '없음'}`);
}

// ── 성능 예산(budget.mjs): 임시 폴더에 가짜 dist 를 만들어 검사한다(저장소에는 만들지 않음) ──
const { checkBudget, staticImports } = await import('./budget.mjs');
const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const { randomBytes } = await import('node:crypto');
let budgetTotal = 0;
const expectBudget = (name, ok, detail) => {
  budgetTotal += 1;
  if (ok) console.log(`✓ [perf-budget] ${name}`);
  else {
    failed += 1;
    console.error(`✗ [perf-budget] ${name}: ${detail}`);
  }
};
{
  // 95% 알림(budgetWarnings): 한도 안 95% 초과만, 네 예산 모두, 가장 큰 쪽 주소
  const { budgetWarnings } = await import('./budget.mjs');
  const B = { firstScreenJsGzip: 1000, renderBlockingCssGzip: 1000, preloadFontBytes: 1000, firstScreenImageBytes: 1000 };
  const pg = (url, js, css, fontBytes, imageMax) => ({ url, js, css, fontBytes, imageMax });
  const keys = (pages) => budgetWarnings(pages, B).map((w) => `${w.key}@${w.url}`).join(',');
  expectBudget('95% 알림: 모두 95% 이하면 알림 없음', keys([pg('/a', 950, 900, 0, 10)]) === '', keys([pg('/a', 950, 900, 0, 10)]));
  expectBudget('95% 알림: JS · CSS · 글꼴 · 이미지가 95% 를 넘으면 각각 알림(가장 큰 쪽 주소)', keys([pg('/a', 951, 960, 999, 1000), pg('/b', 10, 990, 0, 0)]) === 'js@/a,css@/b,fontBytes@/a,imageMax@/a', keys([pg('/a', 951, 960, 999, 1000), pg('/b', 10, 990, 0, 0)]));
  expectBudget('95% 알림: 한도를 넘은 것은 알림이 아니라 실패(알림 줄에 넣지 않음)', keys([pg('/a', 1001, 0, 0, 0)]) === '', keys([pg('/a', 1001, 0, 0, 0)]));
}
{
  const got = staticImports('import{a as b}from"./x.js";import"./y.js";const c=()=>import("./big.js");export{d}from"./z.js";o.import("./w.js")');
  expectBudget('정적 import 만 첫 화면으로 센다', JSON.stringify(got) === JSON.stringify(['./x.js', './y.js', './z.js']), JSON.stringify(got));
}
{
  const { rewritePreload, chunkOwners } = await import('../build/page-scripts.mjs');
  const astro = path.join(tmpdir(), 'd', '_astro');
  const owner = chunkOwners(
    [
      { type: 'chunk', fileName: 'page.N1.js', moduleIds: [path.join(astro, '__page-entry-x.js'), path.join(astro, 'posts.O2.js')] },
      { type: 'chunk', fileName: 'supabase.N3.js', moduleIds: [path.join(astro, 'supabase.O3.js'), path.join(tmpdir(), 'node_modules', 'x.js')] },
      { type: 'asset', fileName: 'a.css' },
    ],
    astro,
  );
  const got = rewritePreload('n=[`_astro/supabase.O3.js`,"_astro/posts.O2.js",\'_astro/other.O9.js\'];import(`./supabase.N3.js`)', owner);
  expectBudget(
    '다시 묶기: 미리받기 목록의 원래 조각 이름을 새 조각 이름으로 바꾼다(모르는 이름은 그대로)',
    got === 'n=[`_astro/p/supabase.N3.js`,"_astro/p/page.N1.js",\'_astro/other.O9.js\'];import(`./supabase.N3.js`)',
    got,
  );
}
const BIG = randomBytes(40 * 1024).toString('base64'); // 압축이 거의 안 되는 큰 파일(gzip 약 41KB)
/** 첫 페인트 전 글자 검사용 글꼴 CSS: P 400 · 500 의 c5(한글 전체) 다음에 s(주어진 범위) — 뒤에 선언한 s 가 이긴다(scripts/fonts.mjs 와 같은 차례). */
const GLYPH_CSS = (sRange) =>
  [400, 500]
    .map((w) => {
      const n = w === 400 ? 'Regular' : 'Medium';
      return `@font-face{font-family:'P';font-weight:${w};src:url('/fonts/subset/P-${n}.c5.woff2') format('woff2');unicode-range:U+AC00-D7A3}` +
        `@font-face{font-family:'P';font-weight:${w};src:url('/fonts/subset/P-${n}.s.woff2') format('woff2');unicode-range:${sRange}}`;
    })
    .join('') + 'body{font-family:P,sans-serif;font-weight:400}';
const budgetCases = [
  {
    name: '큰 라이브러리를 정적 import 하면 실패',
    files: { 'index.html': '<script type="module" src="/_astro/a.js"></script>', '_astro/a.js': 'import"./big.js";', '_astro/big.js': `var x="${BIG}";` },
    expect: ['첫 화면 JS'],
  },
  {
    name: '큰 라이브러리를 동적 import 하면 통과',
    files: { 'index.html': '<script type="module" src="/_astro/a.js"></script>', '_astro/a.js': 'const m=()=>import("./big.js");', '_astro/big.js': `var x="${BIG}";` },
    expect: [],
  },
  {
    name: '관리자 페이지는 첫 화면 JS 예산에서 제외',
    files: { 'admin/index.html': '<script type="module" src="/_astro/a.js"></script>', '_astro/a.js': 'import"./big.js";', '_astro/big.js': `var x="${BIG}";` },
    expect: [],
  },
  {
    name: '글꼴 preload 2개는 실패',
    files: {
      'index.html': '<link rel="preload" href="/fonts/subset/a.woff2" as="font" crossorigin><link rel="preload" href="/fonts/subset/b.woff2" as="font" crossorigin>',
      'fonts/subset/a.woff2': 'x',
      'fonts/subset/b.woff2': 'x',
      '_astro/s.css': "src:url('/fonts/subset/a.woff2');src:url('/fonts/subset/b.woff2')",
    },
    expect: ['글꼴 preload 2개'],
  },
  {
    name: '큰 글꼴 preload 는 실패',
    files: {
      'index.html': '<link rel="preload" href="/fonts/MaruBuri-SemiBold.woff2" as="font" type="font/woff2" crossorigin>',
      'fonts/MaruBuri-SemiBold.woff2': BIG,
      '_astro/s.css': "src:url('/fonts/MaruBuri-SemiBold.woff2')",
    },
    expect: ['preload 글꼴'],
  },
  {
    name: '작은 조각 1개 preload 는 통과',
    files: {
      'index.html': '<link rel="preload" href="/fonts/subset/k0.woff2" as="font" type="font/woff2" crossorigin>',
      'fonts/subset/k0.woff2': 'x'.repeat(14 * 1024),
      '_astro/s.css': "src:url('/fonts/subset/k0.woff2')",
    },
    expect: [],
  },
  {
    name: '첫 화면 이미지(fetchpriority=high)가 크면 실패',
    files: { 'index.html': '<img src="/img/hero.jpg" fetchpriority="high" alt="">', 'img/hero.jpg': BIG.repeat(2) },
    expect: ['첫 화면 이미지'],
  },
  {
    name: '첫 화면 이미지 preload 의 srcset 후보 하나라도 크면 실패',
    files: {
      'index.html': '<link rel="preload" as="image" type="image/avif" imagesrcset="/img/h-400.avif 400w, /img/h-800.avif 800w">',
      'img/h-400.avif': 'x'.repeat(5 * 1024),
      'img/h-800.avif': BIG.repeat(2),
    },
    expect: ['첫 화면 이미지'],
  },
  {
    name: '작은 첫 화면 이미지(휴대폰판·PC판 preload 2개)는 통과, 외부 주소는 재지 않음',
    files: {
      'index.html':
        '<link rel="preload" as="image" imagesrcset="/img/t-400.avif 400w" media="not all and (min-width: 768px)">' +
        '<link rel="preload" as="image" imagesrcset="/img/w-800.avif 800w" media="(min-width: 768px)">' +
        '<img src="https://example.com/cover.jpg" fetchpriority="high" alt="">',
      'img/t-400.avif': 'x'.repeat(5 * 1024),
      'img/w-800.avif': 'x'.repeat(9 * 1024),
    },
    expect: [],
  },
  {
    name: '이미지 preload 3개는 실패',
    files: {
      'index.html': '<link rel="preload" as="image" href="/img/a.avif"><link rel="preload" as="image" href="/img/b.avif"><link rel="preload" as="image" href="/img/c.avif">',
      'img/a.avif': 'x',
      'img/b.avif': 'x',
      'img/c.avif': 'x',
    },
    expect: ['이미지 preload 3개'],
  },
  {
    name: '렌더를 막는 CSS 가 크면 실패',
    files: { 'index.html': '<head><link rel="stylesheet" href="/_astro/big.css"></head><p>x</p>', '_astro/big.css': `a{b:"${BIG}"}` },
    expect: ['렌더를 막는 CSS'],
  },
  {
    name: '글 페이지 인라인 글꼴(data: URI)은 CSS 용량에서 빼고 통과',
    files: {
      'index.html': `<head><style>@font-face{font-family:P;src:url(data:font/woff2;base64,${BIG})}</style></head><p>x</p>`,
    },
    expect: [],
  },
  {
    name: '첫 화면 제목 글자가 preload 조각에 없으면 실패',
    files: {
      'index.html':
        '<head><link rel="preload" href="/fonts/subset/k0.woff2" as="font" crossorigin><style>main>section+section{content-visibility:auto}</style></head>' +
        '<p data-motion="hero-label">Ab</p><h1 data-motion="hero-title">가나<br />다Z</h1><div data-motion="hero-media"></div>',
      'fonts/subset/k0.woff2': 'x',
      '_astro/s.css': "@font-face{src:url('/fonts/subset/k0.woff2');unicode-range:U+AC00,U+B098,U+B2E4}",
    },
    // 라벨(Ab)은 본문 글꼴이라 k0 검사에서 빠지고(첫 페인트 전 글자 검사 10 이 본다) 제목의 Z 만 걸린다
    expect: ['첫 화면 제목 글자 "Z"'],
  },
  {
    name: '첫 화면 제목 글자가 모두 preload 조각에 있으면 통과(라벨은 k0 에 없어도 됨)',
    files: {
      'index.html':
        '<head><link rel="preload" href="/fonts/subset/k0.woff2" as="font" crossorigin><style>main>section+section{content-visibility:auto}</style></head>' +
        '<p data-motion="hero-label">A &amp; b</p><h1 data-motion="hero-title">가나,<br />다</h1><div data-motion="hero-media"></div>',
      'fonts/subset/k0.woff2': 'x',
      '_astro/s.css': "@font-face{src:url('/fonts/subset/k0.woff2');unicode-range:U+20,U+2C,U+AC00,U+B098,U+B2E4}",
    },
    expect: [],
  },
  {
    name: '첫 화면 정물이 있는 페이지에 첫 화면 뒤 칸 그리기 미룸이 없으면 실패',
    files: { 'index.html': '<head><style>main{display:block}</style></head><section><div data-motion="hero-media"></div></section>' },
    expect: ['첫 화면 뒤 칸 그리기 미룸'],
  },
  {
    name: '다시 묶은 조각의 미리받기 목록이 원래 조각을 가리키면(같은 조각 두 번) 실패',
    files: {
      'index.html': '<script type="module" src="/_astro/p/page.A1.js"></script>',
      '_astro/p/page.A1.js': 'const n=[`_astro/supabase.OLD1.js`];const g=()=>import(`./supabase.NEW1.js`);',
      '_astro/p/supabase.NEW1.js': 'export const s=1;',
      '_astro/supabase.OLD1.js': 'export const s=1;',
    },
    expect: ['같은 조각 "supabase" 을 2번'],
  },
  {
    name: '묶은 페이지가 이름이 겹치지 않는 원래 조각(묶음에 합쳐진 posts)을 미리받으면 실패',
    files: {
      'index.html': '<script type="module" src="/_astro/p/page.A1.js"></script>',
      '_astro/p/page.A1.js': 'const n=["_astro/posts.OLD1.js"];',
      '_astro/posts.OLD1.js': 'export const p=1;',
    },
    expect: ['묶음 밖 원래 조각'],
  },
  {
    name: '미리받기 목록이 없는 조각을 가리키면 실패',
    files: { 'index.html': '<script type="module" src="/_astro/p/page.A1.js"></script>', '_astro/p/page.A1.js': 'const n=["_astro/p/gone.X1.js"];' },
    expect: ['조각 /_astro/p/gone.X1.js 없음'],
  },
  {
    name: '미리받기 목록이 새 조각 이름이면 통과(rewritePreload 결과)',
    files: {
      'index.html': '<script type="module" src="/_astro/p/page.A1.js"></script>',
      '_astro/p/page.A1.js': 'const n=[`_astro/p/supabase.NEW1.js`];const g=()=>import(`./supabase.NEW1.js`);',
      '_astro/p/supabase.NEW1.js': 'export const s=1;',
    },
    expect: [],
  },
  {
    name: '숨은 장면 그림에 fetchpriority="high" 가 있으면 실패',
    files: {
      'index.html': '<div class="hc"><div data-hc-slide>a</div><div class="hs" data-hc-slide data-hc-kind="reserve" inert><div><p>b</p></div><div class="hs__media"><picture><img src="/img/r-880.webp" fetchpriority="high" alt=""></picture></div></div></div>',
      'img/r-880.webp': 'x',
    },
    expect: ['숨은 장면 그림 /img/r-880.webp 에 fetchpriority="high"'],
  },
  {
    name: '숨은 장면 그림을 preload 하면 실패',
    files: {
      'index.html':
        '<head><link rel="preload" as="image" imagesrcset="/img/r-880.avif 880w"></head><div data-hc-slide inert><picture><source type="image/avif" srcset="/img/r-880.avif 880w"><img src="/img/r-880.webp" loading="lazy" fetchpriority="low" alt=""></picture></div>',
      'img/r-880.avif': 'x',
    },
    expect: ['숨은 장면 그림 preload'],
  },
  {
    name: '숨은 장면 그림이 lazy · fetchpriority="low" 면 통과(보이는 첫 장면 그림은 high 여도 됨)',
    files: {
      'index.html':
        '<div data-hc-slide><img src="/img/a-400.avif" fetchpriority="high" alt=""></div><div data-hc-slide inert><div><img src="/img/r-880.webp" loading="lazy" fetchpriority="low" alt=""></div></div>',
      'img/a-400.avif': 'x',
    },
    expect: [],
  },
  {
    name: '첫 페인트 전 글자: 굵기 700 글자가 Medium(500) s 조각에 없으면 실패(하단 바 "예약하기"의 "하" 를 일부러 뺌)',
    files: {
      'index.html': '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><nav class="bottom-bar"><a style="font-weight:700">예약하기</a></nav></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00,U+AE30,U+C57D,U+C608'),
    },
    expect: ['첫 페인트 전 글자 "하"(하단 바, P 700)가 s · k0 밖 조각 P-Medium.c5.woff2'],
  },
  {
    name: '첫 페인트 전 글자: 모든 글자가 맞는 굵기의 s 조각에 있으면 통과',
    files: {
      'index.html': '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><nav class="bottom-bar"><a style="font-weight:700">예약하기</a></nav></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00,U+AE30,U+C57D,U+C608,U+D558'),
    },
    expect: [],
  },
  {
    name: '첫 페인트 전 글자: 운영 DB 글자([data-db-text] · data-slot title · summary)와 content-visibility: auto 칸 글자는 빼고 통과',
    files: {
      'index.html':
        '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><main id="main">' +
        '<div data-hc-slide inert><h2 data-db-text>하</h2></div><p><span data-slot="title">하</span></p>' +
        '<section style="content-visibility:auto">하</section><div style="height:2000px"></div><section style="content-visibility:auto"><p>하</p></section></main></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00'),
    },
    expect: [],
  },
  {
    name: '첫 페인트 전 글자: 첫 화면 아래라도 배치된 고정 글자(content-visibility 칸 밖)가 s 밖이면 실패(#151 처리방침 아래 문단)',
    files: {
      'index.html':
        '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><main id="main"><p>가</p><div style="height:2000px"></div><p>하</p></main></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00'),
    },
    expect: ['첫 페인트 전 글자 "하"(첫 화면 아래(배치됨), P 400)가 s · k0 밖 조각 P-Regular.c5.woff2'],
  },
  {
    name: '첫 페인트 전 글자: 목록 카드의 DB 글자(설명회 이름 · 장소 · 일시)는 빼고 통과',
    files: {
      'index.html':
        '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><ul><li><a>' +
        '<span>가</span><span data-db-text>하 하</span><span data-db-text>하</span><span data-db-text>하</span></a></li></ul></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00'),
    },
    expect: [],
  },
  {
    name: '첫 페인트 전 글자: 카드 틀 고정 문구(data-slot="link" 등 title · summary 밖)는 검사해 실패',
    files: {
      'index.html': '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><p><span data-slot="title">하</span><span data-slot="link">가하</span></p></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00'),
    },
    expect: ['첫 페인트 전 글자 "하"(첫 화면 안, P 400)가 s · k0 밖 조각 P-Regular.c5.woff2'],
  },
  {
    name: '첫 페인트 전 글자: 숨은 장면(inert, 보이지 않음)의 고정 글자도 검사해 실패',
    files: {
      'index.html': '<head><link rel="stylesheet" href="/_astro/f.css"></head><body><div class="hc"><div data-hc-slide>가</div><div data-hc-slide inert style="visibility:hidden"><p>하</p></div></div></body>',
      '_astro/f.css': GLYPH_CSS('U+20-7E,U+AC00'),
    },
    expect: ['첫 페인트 전 글자 "하"(숨은 장면, P 400)가 s · k0 밖 조각 P-Regular.c5.woff2'],
  },
  {
    name: 'CSS 에서 안 쓰는 글꼴 파일(통글꼴 원본)이 배포되면 실패',
    files: { 'index.html': '<p>x</p>', 'fonts/Pretendard-Regular.woff2': 'x', '_astro/s.css': 'body{}' },
    expect: ['CSS 에서 쓰지 않는 글꼴'],
  },
];
for (const c of budgetCases) {
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-budget-'));
  try {
    for (const [rel, body] of Object.entries(c.files)) {
      const full = path.join(dir, ...rel.split('/'));
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
    }
    const { findings } = await checkBudget(dir);
    const ok = findings.length === c.expect.length && c.expect.every((e, i) => findings[i].message.includes(e));
    expectBudget(c.name, ok, `기대 ${JSON.stringify(c.expect)}, 결과 ${JSON.stringify(findings.map((f) => f.message.slice(0, 40)))}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ── 방문자 빌드 결과의 실명 길(private-names.mjs): 임시 폴더의 가짜 dist ──
const { checkPrivateNames } = await import('./private-names.mjs');
const privCases = [
  {
    name: '관리자 페이지만 받는 조각의 실명 이름은 통과',
    files: {
      'index.html': '<script type="module" src="/_astro/hub.js"></script>',
      '_astro/hub.js': 'import"./results.js";',
      '_astro/results.js': 'export const C="id, masked_name";',
      'admin/results/index.html': '<script type="module" src="/_astro/admin.js"></script>',
      '_astro/admin.js': 'x.rpc("result_entries_private");const n=r.student_name;',
    },
    expect: [],
  },
  {
    name: '방문자 페이지가 정적 import 로 받는 조각의 실적 칸 목록에 실명 칸이 있으면 실패',
    files: { 'index.html': '<script type="module" src="/_astro/hub.js"></script>', '_astro/hub.js': 'import"./c.js";', '_astro/c.js': 'const s="id,masked_name,student_name";' },
    expect: ['실적 칸 목록에 실명 칸'],
  },
  {
    name: '방문자 페이지가 동적 import 로 받는 조각에 실명 함수 이름이 있으면 실패',
    files: { 'results/index.html': '<script type="module">import("/_astro/lazy.js")</script>', '_astro/lazy.js': 'sb.rpc("result_entries_private")' },
    expect: ['실명 읽기 함수 이름'],
  },
  {
    name: '방문자 HTML 본문 · 페이지 밖 JSON 이 실적 표와 실명 칸을 함께 쓰면 실패',
    files: { 'songdo/index.html': '<pre>result_entries {"student_name":"x"}</pre>', 'data/x.json': '{"result_settings":1,"student_name":1}' },
    expect: ['방문자 페이지에 실적 표를 다루는 코드에', '빌드 결과 파일에 실적 표를 다루는 코드에'],
  },
  {
    name: '예약 신청(inquiries)의 student_name 은 통과(실적 코드와 한 조각으로 묶여도 실적 칸 목록에 없으면)',
    files: {
      'reserve/index.html': '<script type="module" src="/_astro/p/page.js"></script>',
      '_astro/p/page.js': 'sb.from("inquiries").insert({student_name:n});const C="id, masked_name, center_ids";sb.from("result_entries").select(C);',
    },
    expect: [],
  },
];
let privTotal = 0;
for (const c of privCases) {
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-private-'));
  try {
    for (const [rel, body] of Object.entries(c.files)) {
      const full = path.join(dir, ...rel.split('/'));
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
    }
    const { findings } = await checkPrivateNames(dir);
    const ok = findings.length === c.expect.length && c.expect.every((e, i) => findings[i].message.includes(e));
    privTotal += 1;
    if (ok) console.log(`✓ [result-private-dist] ${c.name}`);
    else {
      failed += 1;
      console.error(`✗ [result-private-dist] ${c.name}: 기대 ${JSON.stringify(c.expect)}, 결과 ${JSON.stringify(findings.map((f) => f.message.slice(0, 50)))}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ── 감춘 센터 값(hidden-centers.mjs): 임시 폴더의 가짜 dist. 센터 페이지가 없는 센터 = 감춘 센터 ──
const { checkHiddenCenters } = await import('./hidden-centers.mjs');
const HC = [
  { id: 'songdo', name: '송도센터', address: '인천 연수구 가짜로 1', phone: '032-000-0001' },
  { id: 'sanbon', name: '산본센터', address: '경기 군포시 가짜로 9', phone: '031-000-0009' },
];
const hcCases = [
  {
    name: '감춘 센터 값이 없으면 통과(관리자 페이지만 받는 조각의 이름은 보지 않음)',
    files: { 'songdo/index.html': '<p>송도센터</p>', 'index.html': '<script type="module" src="/_astro/hub.js"></script>', '_astro/hub.js': 'export const a=1;', 'admin/index.html': '<script type="module" src="/_astro/adm.js"></script>', '_astro/adm.js': 'const w="송도 산본센터";' },
    expect: [],
  },
  {
    name: '다시 켠 센터(센터 페이지가 있음)는 이름 · id 가 있어도 통과',
    files: { 'songdo/index.html': '<p>송도센터</p>', 'sanbon/index.html': '<p>산본센터</p>', 'index.html': '<a href="/sanbon/">산본센터</a>' },
    expect: [],
  },
  {
    name: '방문자 HTML 의 감춘 센터 이름 · 페이지 자료 JSON 의 id 는 실패',
    files: { 'songdo/index.html': '<p>송도센터</p>', 'index.html': '<p>산본센터</p>', 'results/index.html': '<script type="application/json">{"center_ids":["sanbon","songdo"]}</script>' },
    expect: ['방문자 페이지에 감춘 센터 산본센터 이름', '방문자 페이지에 감춘 센터 산본센터 id'],
  },
  {
    name: '방문자 페이지가 받는 스크립트 · 페이지 밖 자료 파일의 감춘 센터 주소 · 전화는 실패',
    files: { 'songdo/index.html': '<script type="module" src="/_astro/c.js"></script>', '_astro/c.js': 'const a="경기 군포시 가짜로 9";', 'post-find/x.json': '{"t":"031-000-0009"}' },
    expect: ['받는 스크립트에 감춘 센터 산본센터 주소', '빌드 결과 파일에 감춘 센터 산본센터 전화'],
  },
  {
    name: '감춘 센터 id 이름의 파일(공유 미리보기 /og/sanbon.jpg)은 실패, 관리자 폴더는 보지 않음',
    files: { 'songdo/index.html': '<p>송도센터</p>', 'og/sanbon.jpg': 'x', 'og/songdo.jpg': 'x', 'admin/sanbon/index.html': '<p></p>' },
    expect: ['감춘 센터 산본센터 id "sanbon" 이름의 파일'],
  },
];
for (const c of hcCases) {
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-hidden-'));
  try {
    for (const [rel, body] of Object.entries(c.files)) {
      const full = path.join(dir, ...rel.split('/'));
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
    }
    const { findings } = await checkHiddenCenters(dir, HC);
    const msgs = findings.map((x) => x.message);
    const ok = msgs.length === c.expect.length && c.expect.every((e) => msgs.some((m) => m.includes(e)));
    privTotal += 1;
    if (ok) console.log(`✓ [hidden-center-dist] ${c.name}`);
    else {
      failed += 1;
      console.error(`✗ [hidden-center-dist] ${c.name}: 기대 ${JSON.stringify(c.expect)}, 결과 ${JSON.stringify(msgs.map((m) => m.slice(0, 50)))}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ── 서버 함수용 복사본(shared-copy.mjs): 임시 폴더에 가짜 원본 · 복사본을 만들어 검사한다 ──
const copyCases = [
  {
    name: '원본과 복사본이 같으면 통과(줄바꿈 CRLF/LF 차이는 같게 봄)',
    files: { 'src/a.ts': "import { b } from './b.ts';\nexport const a = b;\n", 'src/b.ts': 'export const b = 1;\n', 'dest/a.ts': "import { b } from './b.ts';\r\nexport const a = b;\r\n", 'dest/b.ts': 'export const b = 1;\n' },
    expect: [],
  },
  {
    name: '복사본이 원본과 다르면 실패(몇 행부터인지)',
    files: { 'src/a.ts': 'export const a = 1;\nexport const z = 2;\n', 'src/b.ts': '', 'dest/a.ts': 'export const a = 1;\nexport const z = 3;\n', 'dest/b.ts': '' },
    expect: ['원본 src/a.ts 과 다릅니다(2행부터)'],
  },
  {
    name: '복사본이 없으면 실패',
    files: { 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': '', 'dest/a.ts': 'export const a = 1;\n' },
    expect: ['복사본이 없습니다'],
  },
  {
    name: '원본이 복사 목록 밖 파일 · 패키지를 import 하면 실패',
    files: {
      'src/a.ts': "import { h } from './admin/dom.ts';\nimport { c } from '@supabase/supabase-js';\nexport const a = h;\n",
      'src/b.ts': '',
      'dest/a.ts': "import { h } from './admin/dom.ts';\nimport { c } from '@supabase/supabase-js';\nexport const a = h;\n",
      'dest/b.ts': '',
    },
    expect: ['"./admin/dom.ts" 은 복사 목록', '"@supabase/supabase-js" 을 import'],
  },
];
let copyTotal = 0;
for (const c of copyCases) {
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-shared-'));
  try {
    for (const [rel, body] of Object.entries(c.files)) {
      const full = path.join(dir, ...rel.split('/'));
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
    }
    const findings = await checkSharedCopies(dir, { files: ['a.ts', 'b.ts'], src: 'src', dest: 'dest' });
    const ok = findings.length === c.expect.length && c.expect.every((e, i) => findings[i].message.includes(e));
    copyTotal += 1;
    if (ok) console.log(`✓ [shared-copy] ${c.name}`);
    else {
      failed += 1;
      console.error(`✗ [shared-copy] ${c.name}: 기대 ${JSON.stringify(c.expect)}, 결과 ${JSON.stringify(findings.map((f) => f.message.slice(0, 60)))}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
// 실제 저장소의 복사본도 원본과 같아야 한다(npm run check:rules 와 같은 검사)
copyTotal += 1;
const realCopy = await checkSharedCopies(ROOT);
if (realCopy.length === 0) console.log('✓ [shared-copy] 저장소의 supabase/functions/_shared 복사본이 src/lib 원본과 같음');
else {
  failed += 1;
  for (const f of realCopy) console.error(`✗ [shared-copy] ${f.file}: ${f.message}`);
}

// ── 인코딩(encoding.mjs: utf8-no-bom · no-replacement-char) · 커밋 전 검사(pre-commit-check.mjs) · 단위 시험 탐색(unit-tests.mjs) ──
// 고정 표본은 바이트로 만든다. 깨짐 문자 · 가짜 비밀 키는 이 파일 자체가 걸리지 않게 실행 중에 조립한다.
const { checkEncoding, isEncodingTarget } = await import('./encoding.mjs');
const { checkStagedFile } = await import('../pre-commit-check.mjs');
const { excludeReason } = await import('./unit-tests.mjs');
const FFFD = String.fromCharCode(0xfffd);
const utf8 = (s) => new Uint8Array(Buffer.from(s, 'utf8'));
const BOM = [0xef, 0xbb, 0xbf];
const FAKE_SB_SECRET = ['sb', 'secret', 'abcdefghij0123456789'].join('_');
const FAKE_GOOGLE = 'AI' + 'za' + 'B'.repeat(35);
const FAKE_SBP = 'sb' + 'p_' + 'a1'.repeat(20);
/** @type {{ name: string, rule: string, fn: () => { rule: string, line: number }[], expect: [string, number][] }[]} */
const byteCases = [
  { name: '한글 UTF-8(BOM 없음)은 통과', rule: 'utf8-no-bom', fn: () => checkEncoding('src/a.ts', utf8('// 한글 주석\nexport const a = "가";\n')), expect: [] },
  { name: '맨 앞 BOM 은 실패(1행)', rule: 'utf8-no-bom', fn: () => checkEncoding('src/a.ts', new Uint8Array([...BOM, ...utf8('export const a = 1;\n')])), expect: [['utf8-no-bom', 1]] },
  { name: 'CP949 바이트(한글)는 실패(그 줄 번호)', rule: 'utf8-no-bom', fn: () => checkEncoding('docs/a.md', new Uint8Array([...utf8('# 제목\n\n'), 0xc7, 0xd1, 0xb1, 0xdb, 0x0a])), expect: [['utf8-no-bom', 3]] },
  { name: '본문 가운데 BOM 꼴 글자(U+FEFF)는 이 규칙 밖(맨 앞만 봄)', rule: 'utf8-no-bom', fn: () => checkEncoding('src/a.ts', utf8('const z = "\uFEFF";\n')), expect: [] },
  { name: '깨짐 문자 U+FFFD 는 실패(그 줄 번호)', rule: 'no-replacement-char', fn: () => checkEncoding('src/a.astro', utf8(`<p>안내</p>\n<p>학${FFFD}원</p>\n`)), expect: [['no-replacement-char', 2]] },
  { name: '\\uFFFD 이스케이프 글자는 통과', rule: 'no-replacement-char', fn: () => checkEncoding('src/a.ts', utf8('const r = /\\uFFFD/;\n')), expect: [] },
  { name: 'BOM 과 깨짐 문자가 함께 있으면 둘 다', rule: 'no-replacement-char', fn: () => checkEncoding('src/a.ts', new Uint8Array([...BOM, ...utf8(`x${FFFD}\n`)])), expect: [['utf8-no-bom', 1], ['no-replacement-char', 1]] },
  // 대상 범위: 다섯 폴더의 글자 파일만(바이너리 · 범위 밖은 보지 않음)
  { name: '대상: src · public · supabase · scripts · docs 글자 파일', rule: 'utf8-no-bom', fn: () => ['src/a.astro', 'public/robots.txt', 'supabase/x.sql', 'scripts/a.mjs', 'docs/a.md'].filter((f) => !isEncodingTarget(f)).map((f) => ({ rule: f, line: 0 })), expect: [] },
  { name: '대상 밖: 그림 · 글꼴 · dist · node_modules 바깥 경로', rule: 'utf8-no-bom', fn: () => ['public/img/a.webp', 'public/fonts/a.woff2', 'dist/index.html', 'design/a.md', 'srcx/a.ts'].filter((f) => isEncodingTarget(f)).map((f) => ({ rule: f, line: 0 })), expect: [] },
  // 커밋 전 검사(check:staged): 바이트 검사 + rem + 비밀 키 꼴
  { name: '[staged] 정상 CSS · astro 는 통과', rule: 'check-staged', fn: () => [...checkStagedFile('src/styles/a.css', utf8('.a { margin: 24px; letter-spacing: 0.2em; }\n')), ...checkStagedFile('src/components/hub/A.astro', utf8('<p style="margin: 8px">1rem 이라는 글자</p>\n<style>.a { gap: 12px; }</style>\n'))], expect: [] },
  { name: '[staged] .css 의 rem 은 실패', rule: 'check-staged', fn: () => checkStagedFile('src/styles/a.css', utf8('.a {\n  margin: 1.5rem;\n}\n')), expect: [['no-rem', 2]] },
  { name: '[staged] .astro <style> · style 속성의 rem 은 실패, 주석 안은 통과', rule: 'check-staged', fn: () => checkStagedFile('src/components/hub/A.astro', utf8('<p style="padding: .5rem">x</p>\n<style>\n/* 2rem 은 옛 값 */\n.a { gap: 2rem; }\n</style>\n')), expect: [['no-rem', 1], ['no-rem', 4]] },
  { name: '[staged] 비밀 키 꼴(Supabase 비밀 키 · Google API 키 · Supabase 개인 토큰)은 실패', rule: 'check-staged', fn: () => checkStagedFile('src/lib/a.ts', utf8(`const a = "${FAKE_SB_SECRET}";\nconst b = "${FAKE_GOOGLE}";\nconst c = "${FAKE_SBP}";\n`)), expect: [['no-secret', 1], ['no-secret', 2], ['no-secret', 3]] },
  { name: '[staged] 공개 키 이름 · 짧은 비슷한 글자는 통과', rule: 'check-staged', fn: () => checkStagedFile('src/lib/a.ts', utf8('const k = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;\nconst n = "AIza-short";\n')), expect: [] },
  { name: '[staged] BOM 이 있는 파일은 실패', rule: 'check-staged', fn: () => checkStagedFile('scripts/a.mjs', new Uint8Array([...BOM, ...utf8('export {};\n')])), expect: [['utf8-no-bom', 1]] },
  { name: '[staged] 문서에 남은 없앤 기능 낱말은 실패, 없앤 기록은 통과', rule: 'check-staged', fn: () => checkStagedFile('docs/13-tasks-for-orca.md', utf8('# 작업\n- 수강신청 탭 만들기\n- 수강신청은 쓰지 않는다\n')), expect: [['removed-features', 2]] },
  { name: '[staged] 1행에 UTF-8 이 아닌 바이트가 있으면 인코딩만 알리고 글자 검사는 하지 않음(PR #106 권고 3)', rule: 'check-staged', fn: () => checkStagedFile('src/styles/a.css', new Uint8Array([0xc7, 0xd1, ...utf8(' .a { margin: 1rem; }\n')])), expect: [['utf8-no-bom', 1]] },
  { name: '[staged] 같이 둔 남의 파일(public/admin/vendor) · 바이너리는 보지 않음', rule: 'check-staged', fn: () => [...checkStagedFile('public/admin/vendor/x/a.js', new Uint8Array([...BOM, 0x31])), ...checkStagedFile('public/img/a.webp', new Uint8Array([0xff, 0xfe]))], expect: [] },
];
let byteTotal = 0;
for (const c of byteCases) {
  byteTotal += 1;
  const got = c.fn().map((f) => [f.rule, f.line]);
  if (JSON.stringify(got) === JSON.stringify(c.expect)) console.log(`✓ [${c.rule}] ${c.name}`);
  else {
    failed += 1;
    console.error(`✗ [${c.rule}] ${c.name}: 기대 ${JSON.stringify(c.expect)}, 결과 ${JSON.stringify(got)}`);
  }
}
const unitCases = [
  { file: 'src/lib/__tests__/josa.test.ts', text: "import { test } from 'node:test';", expect: null },
  { file: 'supabase/functions/ai-write/handler.test.mjs', text: '', expect: null },
  { file: 'src/components/center/tests/fake-data.test.mjs', text: "import { chromium } from 'playwright';", expect: '브라우저 시험' },
  { file: 'src/components/hub/tests/hub.e2e.mjs', text: '', expect: '브라우저 시험' },
  { file: 'src/components/forms/tests/anon-live.test.ts', text: '', expect: '운영 DB' },
  { file: 'scripts/quality/tests/score.test.mjs', text: '', expect: '품질 채점' },
];
for (const c of unitCases) {
  byteTotal += 1;
  const got = excludeReason(c.file, c.text);
  const ok = c.expect === null ? got === null : typeof got === 'string' && got.includes(c.expect);
  if (ok) console.log(`✓ [unit-tests] ${c.file} → ${got ?? '단위 시험에 넣음'}`);
  else {
    failed += 1;
    console.error(`✗ [unit-tests] ${c.file}: 기대 ${c.expect ?? '넣음'}, 결과 ${got ?? '넣음'}`);
  }
}

// 지금 저장소(main)의 문서 · 코드 · 빌드 화면에는 없앤 기능 낱말이 없어야 한다(규칙이 정상 문구를 막지 않는지 — 오탐 0건)
{
  const { readdir, readFile, stat } = await import('node:fs/promises');
  const { checkRemovedFeatures, isRemovedFeaturesTarget } = await import('./removed-features.mjs');
  const walkAll = async (dir) => {
    const out = [];
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...(await walkAll(full)));
      else out.push(full);
    }
    return out;
  };
  const targets = [];
  for (const r of ['src', 'scripts', 'docs', 'dist']) targets.push(...(await walkAll(path.join(ROOT, r))));
  for (const r of ['HANDOFF.md', 'AGENTS.md']) if (await stat(path.join(ROOT, r)).catch(() => null)) targets.push(path.join(ROOT, r));
  let scanned = 0;
  const hits = [];
  for (const full of targets) {
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (!isRemovedFeaturesTarget(rel)) continue;
    scanned += 1;
    for (const f of checkRemovedFeatures(rel, await readFile(full, 'utf8'))) hits.push(`${rel}:${f.line}`);
  }
  byteTotal += 1;
  if (hits.length === 0 && scanned > 100) console.log(`✓ [removed-features] 지금 저장소 문서 · 코드 ${scanned}개에 없앤 기능 낱말 0건`);
  else {
    failed += 1;
    console.error(`✗ [removed-features] 지금 저장소에서 ${hits.length}건(검사 파일 ${scanned}개): ${hits.slice(0, 10).join(', ')}`);
  }
}

// ── ci-local 단계 ↔ GitHub 검사 맞대기(ci-parity.mjs) ──
{
  const { checkCiParity } = await import('./ci-parity.mjs');
  const { readFile } = await import('node:fs/promises');
  const local = "const a = { name: 'unit', cmd }; const b = { name: 'mask-e2e', cmd }; const c = { name: 'restore-build' };";
  const opts = { aliases: {}, except: { 'restore-build': 'PC 전용' } };
  const parityCases = [
    { name: '단계가 ci.yml 에 있고 빠진 것은 예외에 있으면 통과', yml: 'record.mjs unit -- x\nrecord.mjs mask-e2e -- y', expect: [] },
    { name: 'ci.yml 에 없고 예외에도 없으면 실패', yml: 'record.mjs unit -- x', expect: ['mask-e2e'] },
    { name: '이름 앞부분만 같으면(mask-e2e ≠ mask-e2e-x) 없음으로 봄', yml: 'record.mjs unit -- x\nrecord.mjs mask-e2e-x -- y', expect: ['mask-e2e'] },
    { name: '예외인데 ci.yml 에 들어왔으면 예외에서 빼라고 실패', yml: 'record.mjs unit\nrecord.mjs mask-e2e\nrecord.mjs restore-build', expect: ['restore-build'] },
  ];
  for (const c of parityCases) {
    const got = checkCiParity(local, c.yml, opts).map((f) => f.step);
    byteTotal += 1;
    if (JSON.stringify(got) === JSON.stringify(c.expect)) console.log(`✓ [ci-parity] ${c.name}`);
    else {
      failed += 1;
      console.error(`✗ [ci-parity] ${c.name}: 기대 ${JSON.stringify(c.expect)}, 결과 ${JSON.stringify(got)}`);
    }
  }
  // 예외 · 다른 꼴 목록에 ci-local 에 없는 이름이 남으면 실패
  const stale = checkCiParity(local, 'record.mjs unit\nrecord.mjs mask-e2e', { aliases: { gone: 'x' }, except: { 'restore-build': 'PC 전용' } }).map((f) => f.step);
  byteTotal += 1;
  if (JSON.stringify(stale) === '["gone"]') console.log('✓ [ci-parity] 목록에 ci-local 에 없는 이름이 남으면 실패');
  else {
    failed += 1;
    console.error(`✗ [ci-parity] 남은 이름: 결과 ${JSON.stringify(stale)}`);
  }
  // 지금 저장소의 두 파일(npm run check:rules 와 같은 검사)
  const realLocal = await readFile(path.join(ROOT, 'scripts/ci-local.mjs'), 'utf8');
  const realYml = await readFile(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  // 2026-12-17 GitHub 에 넣은 두 단계: ci.yml 에서 일부러 빼면 잡는다(예외 목록에 없으므로)
  for (const step of ['verify-selftest', 'check-tests']) {
    const cut = realYml.replace(new RegExp(`record\\.mjs ${step}(?![a-z0-9-])`, 'g'), 'record.mjs removed-for-selftest');
    const got = checkCiParity(realLocal, cut).map((f) => f.step);
    byteTotal += 1;
    if (cut !== realYml && JSON.stringify(got) === JSON.stringify([step])) console.log(`✓ [ci-parity] 저장소 ci.yml 에서 ${step} 를 빼면 잡음`);
    else {
      failed += 1;
      console.error(`✗ [ci-parity] ${step} 를 뺀 ci.yml: 기대 ["${step}"], 결과 ${JSON.stringify(got)}`);
    }
  }
  const real = checkCiParity(realLocal, realYml);
  byteTotal += 1;
  if (real.length === 0) console.log('✓ [ci-parity] 저장소의 ci-local 단계는 모두 ci.yml 에 있거나 빠진 까닭이 적혀 있음');
  else {
    failed += 1;
    for (const f of real) console.error(`✗ [ci-parity] ${f.message}`);
  }
}

const total = cases.length + ownershipTotal + budgetTotal + privTotal + copyTotal + byteTotal;
if (failed) {
  console.error(`\n자가 시험 실패 ${failed}/${total}`);
  process.exit(1);
}
console.log(`\n자가 시험 통과 ${total}/${total}`);
