/**
 * npm run score:collect — 품질 채점(npm run score)에 필요한 측정을 정해진 순서로 모두 돌려 결과를 남긴다.
 * 각 단계는 scripts/quality/record.mjs 로 실행돼 reports/quality/runs/<이름>.json 에 종료 코드·시험별 결과가 남는다.
 * 한 단계가 실패해도 다음 단계로 간다(채점이 실패를 감점으로 반영한다). 측정 자체가 못 돈 단계는 채점에서 '미채점'이 된다.
 *
 * 순서(배포용 빌드로 재는 것 → 가짜 글 빌드로 재는 것 → 배포용 빌드로 되돌림):
 *   build → check 5종 → static-probe → verify(6개 폭) → placeholders → design-probe(360·1440)
 *   → build-fake --facts(센터 정보를 채운 채점용) → ("build": "fake" 경로) verify · 정적 점검 · 자리표시 · 디자인 점검
 *   → build-fake → 단위 시험 → 글 화면 → 센터 가짜 데이터 → 실적·설명회 → 관리자 가짜 응답 → 글쓰기 → 자료로 만들기 → 예약 폼
 *   → (--lighthouse) Lighthouse 모든 경로 5회 → build
 *
 *   npm run score:collect                  # Lighthouse 빼고(약 15분)
 *   npm run score:collect -- --lighthouse  # Lighthouse 포함(경로 36개 × 5회, 한 시간 넘게 걸림. 다른 무거운 작업과 함께 돌리지 않는다)
 *   npm run score:collect -- --only verify,design-probe
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
import { FAKE_URL } from '../../verify/fake-data.mjs';

// 포트는 환경변수로 바꿀 수 있다(다른 작업공간과 함께 돌릴 때): FORMS_PORT · FAKE_SUPABASE_PORT(가짜 글 빌드 주소) 등
const FORMS_PORT = Number(process.env.FORMS_PORT ?? 4374);

const UNIT_TESTS = [
  'src/lib/__tests__/josa.test.ts',
  'src/lib/__tests__/posts.test.ts',
  'src/lib/admin/__tests__/editor.test.ts',
  'src/lib/admin/__tests__/db-rules.test.mjs',
  'scripts/check/site-url.test.mjs',
  'scripts/check/publish-check.test.mjs',
  'supabase/functions/rebuild-site/decide.test.ts',
];

/** 채점용 가짜 빌드에서 재는 단계: 브라우저가 읽는 가짜 센터 정보도 빌드와 같게 */
const FACTS = { FAKE_CENTER_FACTS: 'all' };

/** @type {{ id: string, cmd: string[], env?: Record<string, string>, server?: boolean, lighthouse?: boolean }[]} */
export const STEPS = [
  { id: 'build', cmd: ['npm', 'run', 'build'] },
  { id: 'check-types', cmd: ['npm', 'run', 'check:types'] },
  { id: 'check-style', cmd: ['npm', 'run', 'check:style'] },
  { id: 'check-lint', cmd: ['npm', 'run', 'check:lint'] },
  { id: 'check-rules', cmd: ['node', 'scripts/check/run.mjs', '--require-dist'] },
  { id: 'check-selftest', cmd: ['npm', 'run', 'check:selftest'] },
  { id: 'static-probe', cmd: ['node', 'scripts/quality/static-probe.mjs'] },
  { id: 'verify', cmd: ['npm', 'run', 'verify'] },
  { id: 'placeholders', cmd: ['npm', 'run', 'placeholders'] },
  { id: 'design-probe', cmd: ['node', 'scripts/quality/design-probe.mjs'] },
  { id: 'build-fake-facts', cmd: ['node', 'scripts/build-fake.mjs', '--facts'] },
  // 가짜 글이 있어야 생기는 경로(verify/routes.json "build": "fake" — 정적 설명회 안내 글 · 상세)
  { id: 'verify-fake', cmd: ['npm', 'run', 'verify', '--', '--fake'], env: FACTS },
  { id: 'static-probe-fake', cmd: ['node', 'scripts/quality/static-probe.mjs', '--fake'], env: FACTS },
  { id: 'placeholders-fake', cmd: ['node', 'scripts/placeholders.mjs', '--fake'], env: FACTS },
  { id: 'design-probe-fake', cmd: ['node', 'scripts/quality/design-probe.mjs', '--fake'], env: FACTS },
  // 흐름 시험은 센터 정보가 빈 보통 가짜 빌드를 본다
  { id: 'build-fake', cmd: ['node', 'scripts/build-fake.mjs'] },
  { id: 'unit', cmd: ['node', '--test', ...UNIT_TESTS] },
  { id: 'posts-e2e', cmd: ['node', '--test', 'src/components/posts/tests/posts.e2e.mjs'] },
  { id: 'center-fake', cmd: ['node', '--test', 'src/components/center/tests/fake-data.test.mjs'] },
  { id: 'hub-e2e', cmd: ['node', '--test', 'src/components/hub/tests/hub.e2e.mjs'] },
  { id: 'from-center-e2e', cmd: ['node', '--test', '--test-concurrency=1', 'src/components/hub/tests/from-center.e2e.mjs'] },
  { id: 'admin-mock', cmd: ['node', 'src/lib/admin/__tests__/admin-mock.e2e.mjs'], env: { PUBLIC_SUPABASE_URL: FAKE_URL } },
  { id: 'editor-e2e', cmd: ['node', 'src/lib/admin/__tests__/editor.e2e.mjs'], env: { PUBLIC_SUPABASE_URL: FAKE_URL } },
  { id: 'make-from-e2e', cmd: ['node', '--test', '--test-concurrency=1', 'src/lib/admin/__tests__/make-from.e2e.mjs'], env: { PUBLIC_SUPABASE_URL: FAKE_URL } },
  { id: 'forms-e2e', cmd: ['node', '--test', 'src/components/forms/tests/forms.e2e.ts'], env: { WEIZ_BASE: `http://127.0.0.1:${FORMS_PORT}` }, server: true },
  { id: 'lighthouse', cmd: ['npm', 'run', 'lighthouse', '--', '--pages', 'routes', '--out', 'reports/quality/lighthouse'], lighthouse: true },
  { id: 'rebuild', cmd: ['npm', 'run', 'build'] },
];

function run(cmd, args, env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('close', (c) => resolve(c ?? 1));
  });
}

async function startPreview(port) {
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    stdio: 'ignore',
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return child;
    } catch {
      // 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error(`미리보기 서버가 뜨지 않았습니다(포트 ${port}).`);
}

async function main() {
  const withLighthouse = process.argv.includes('--lighthouse');
  const i = process.argv.indexOf('--only');
  const only = i >= 0 ? process.argv[i + 1].split(',') : null;
  const steps = STEPS.filter((s) => (only ? only.includes(s.id) : !s.lighthouse || withLighthouse));
  const summary = [];
  for (const step of steps) {
    console.log(`\n━━ ${step.id}: ${step.cmd.join(' ')}`);
    const server = step.server ? await startPreview(FORMS_PORT) : null;
    try {
      const code = await run(process.execPath, [path.join(ROOT, 'scripts/quality/record.mjs'), step.id, '--', ...step.cmd], { ASTRO_TELEMETRY_DISABLED: '1', ...step.env });
      summary.push(`${code === 0 ? '✓' : '✗'} ${step.id}${code === 0 ? '' : ` (종료 코드 ${code})`}`);
    } finally {
      server?.kill();
    }
  }
  console.log(`\n측정 끝:\n${summary.join('\n')}\n결과: reports/quality/runs/. 채점: npm run score`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
