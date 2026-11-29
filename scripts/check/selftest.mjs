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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * @typedef {{ tool: 'stylelint' | 'eslint' | 'rules', rule: string, file: string, code: string, expect: 'pass' | 'fail' }} Case
 * @type {Case[]}
 */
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
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'fail', file: 'src/components/forms/G.astro', code: "<script>\n  import { getSupabase } from '../../lib/supabase';\n  getSupabase()?.from('course_applications').insert({ a: 1 }).select('id');\n</script>\n" },
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'pass', file: 'src/lib/booking.ts', code: "declare const s: { from(t: string): { insert(r: object): Promise<void> } };\nexport const run = () => s.from('inquiries').insert({});\n" },
  { tool: 'eslint', rule: 'no-restricted-syntax', expect: 'pass', file: 'src/lib/admin/x.ts', code: "declare const s: { from(t: string): { insert(r: object): { select(): Promise<void> } } };\nexport const run = () => s.from('notices').insert({}).select();\n" },

  // ── 영역 간 import ──
  { tool: 'rules', rule: 'area-imports', expect: 'fail', file: 'src/components/hub/H.astro', code: "---\nimport X from '../center/CourseCard.astro';\n---" },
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

  // ── 끝 슬래시 정책 ──
  { tool: 'rules', rule: 'trailing-slash', expect: 'fail', file: 'src/components/hub/J.astro', code: '<a href="/songdo">송도</a>' },
  { tool: 'rules', rule: 'trailing-slash', expect: 'fail', file: 'src/lib/nav.ts', code: "export const n = [{ label: 'x', href: '/results' }];" },
  { tool: 'rules', rule: 'trailing-slash', expect: 'fail', file: 'src/components/hub/J.astro', code: '<a href="/reserve?center=songdo">예약</a>' },
  { tool: 'rules', rule: 'trailing-slash', expect: 'pass', file: 'src/components/hub/J.astro', code: '---\nconst id = "songdo";\n---\n<a href="/songdo/">송도</a><a href="/">홈</a><a href="/#centers">센터</a><a href="/reserve/?center=songdo">예약</a><a href={`/privacy/#${id}`}>방침</a><a href={`/${id}/`}>센터</a><link rel="preload" href="/fonts/MaruBuri-SemiBold.woff2"><a href="https://example.com/x">외부</a><a href="tel:0320000000">전화</a>' },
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

const total = cases.length + ownershipTotal;
if (failed) {
  console.error(`\n자가 시험 실패 ${failed}/${total}`);
  process.exit(1);
}
console.log(`\n자가 시험 통과 ${total}/${total}`);
