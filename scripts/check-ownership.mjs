/**
 * npm run check:ownership — 작업 브랜치(t1~t7)가 AGENTS.md 3절 폴더 소유권 밖 파일을 바꿨는지 검사한다.
 *
 * 브랜치: GITHUB_HEAD_REF(PR) → 없으면 현재 git 브랜치. 마지막 경로 조각이 t1~t7 로 시작하면 해당 작업으로 본다.
 *   예) t2-center, AI-aca/t2-center, feature/t3_forms
 * 비교 기준: GITHUB_BASE_REF(PR 대상) → 없으면 main. origin/<기준> 과의 merge-base 이후 변경 파일을 본다.
 * 공용 파일(레이아웃·공용 컴포넌트·스타일·supabase.ts·package.json 등)은 PR 설명(PR_BODY)에
 * "## 공용 파일 변경 이유" 절과 내용이 있을 때만 통과한다.
 *
 * 소유권 표를 바꾸면 AGENTS.md 3절도 함께 고친다.
 */
import { execFileSync } from 'node:child_process';

/** @type {Record<string, { name: string, owns: RegExp[], attributeOnly?: RegExp }>} */
const TASKS = {
  t1: { name: 'T1 통합 메인', owns: [/^src\/pages\/index\.astro$/, /^src\/components\/hub\//] },
  t2: {
    name: 'T2 센터 페이지',
    owns: [/^src\/pages\/\[center\]\//, /^src\/components\/center\//, /^src\/data\/roadmap\.json$/],
  },
  t3: {
    name: 'T3 예약 폼',
    owns: [/^src\/components\/forms\//, /^src\/lib\/booking\.ts$/, /^src\/pages\/reserve\//],
  },
  t4: {
    name: 'T4 관리자',
    owns: [
      /^src\/pages\/admin\//,
      /^src\/components\/admin\//,
      /^src\/lib\/admin\//,
      /^supabase\/storage-policies\.sql$/,
      /^supabase\/functions\/invite-admin\//,
      /^docs\/07-database-and-security\.md$/,
    ],
  },
  t5: {
    name: 'T5 SEO',
    owns: [/^src\/components\/seo\//, /^public\/robots\.txt$/, /^astro\.config\.(mjs|ts|js)$/],
  },
  t6: {
    name: 'T6 모션',
    owns: [/^src\/lib\/motion\.ts$/],
    // 그 밖의 .astro 파일은 data-motion 속성만 더하거나 뺄 수 있다.
    attributeOnly: /^src\/.*\.astro$/,
  },
  t7: { name: 'T7 QA', owns: [/^QA-REPORT\.md$/] },
};

/** 모든 작업이 늘려 쓰는 공동 목록 */
const COMMON_EDITABLE = [/^verify\/routes\.json$/];

/** 바꾸려면 PR 설명에 이유가 필요한 공용 파일 */
const SHARED = [
  /^src\/layouts\//,
  /^src\/components\/common\//,
  /^src\/styles\//,
  /^src\/lib\/supabase\.ts$/,
  /^src\/lib\/centers\.ts$/,
  /^src\/lib\/site\.ts$/,
  /^package(-lock)?\.json$/,
];

function git(...args) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

const branch = process.env.GITHUB_HEAD_REF || git('rev-parse', '--abbrev-ref', 'HEAD');
const match = /^t([1-7])(?:[-_]|$)/i.exec(branch.split('/').pop() ?? '');
if (!match) {
  console.log(`브랜치 "${branch}" 는 작업 브랜치(t1~t7)가 아니라 소유권 검사를 건너뜁니다.`);
  process.exit(0);
}
const taskKey = `t${match[1]}`;
const task = TASKS[taskKey];

const baseRef = process.env.GITHUB_BASE_REF || 'main';
let base;
try {
  base = git('merge-base', `origin/${baseRef}`, 'HEAD');
} catch {
  base = git('merge-base', baseRef, 'HEAD');
}
const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);

const body = process.env.PR_BODY ?? '';
const reasonMatch = /^##\s*공용 파일 변경 이유\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(body);
const hasSharedReason = Boolean(reasonMatch && reasonMatch[1].replace(/<!--[\s\S]*?-->/g, '').trim());

/** data-motion="…" 만 다른 변경인지 */
function onlyMotionAttributes(file) {
  const diff = git('diff', '--unified=0', `${base}...HEAD`, '--', file);
  const strip = (l) => l.slice(1).replace(/\s*data-motion(?:=(?:"[^"]*"|'[^']*'|\{[^}]*\}))?/g, '').trim();
  const removed = [];
  const added = [];
  for (const l of diff.split('\n')) {
    if (l.startsWith('---') || l.startsWith('+++')) continue;
    if (l.startsWith('-')) removed.push(strip(l));
    else if (l.startsWith('+')) added.push(strip(l));
  }
  return removed.filter(Boolean).join('\n') === added.filter(Boolean).join('\n');
}

const outside = [];
const shared = [];
for (const file of changed) {
  if (task.owns.some((re) => re.test(file)) || COMMON_EDITABLE.some((re) => re.test(file))) continue;
  if (task.attributeOnly?.test(file) && onlyMotionAttributes(file)) continue;
  if (SHARED.some((re) => re.test(file))) shared.push(file);
  else outside.push(file);
}

let failed = false;
if (outside.length) {
  failed = true;
  console.error(
    `✗ ${task.name} 브랜치가 담당 폴더 밖 파일을 바꿨습니다. 병렬 작업끼리 같은 파일을 고치면 병합 충돌과 덮어쓰기가 생깁니다(AGENTS.md 3절).`,
  );
  for (const f of outside) console.error(`    - ${f}`);
  console.error('  고치는 방법: 이 변경을 되돌리거나, 해당 폴더 담당 작업에 이슈로 넘기세요.');
}
if (shared.length && !hasSharedReason) {
  failed = true;
  console.error('✗ 공용 파일을 바꿨는데 PR 설명에 이유가 없습니다. 공용 파일은 모든 작업이 쓰므로 바꾼 이유가 기록돼야 합니다.');
  for (const f of shared) console.error(`    - ${f}`);
  console.error('  고치는 방법: PR 설명에 "## 공용 파일 변경 이유" 절을 만들어 이유를 적고, 공용 파일 변경은 별도 커밋으로 나누세요.');
}
if (failed) process.exit(1);

console.log(
  `소유권 검사 통과: ${task.name}, 변경 파일 ${changed.length}개${shared.length ? ` (공용 파일 ${shared.length}개, 이유 기재됨)` : ''}`,
);
