/**
 * 서버 함수용 복사본 검사(글 자동화 7단계 W1, 계획서 1-C · 1-I).
 * AI 문장 검사 모듈(src/lib/ai-guard.ts)과 그 의존 셋을 서버 함수가 쓸 수 있게 supabase/functions/_shared/ 에 복사해 둔다
 * (Supabase API 배포가 함수 폴더 밖 파일을 함께 올리는지 확인하지 못해 복사본 방식 — 계획서 4절 미확인 7).
 * 원본과 복사본이 어긋나면 서버와 화면의 검사 기준이 갈라지므로 npm run check(scripts/check/run.mjs)가 이 검사를 부른다.
 *
 * 보는 것
 *   1) 목록의 파일마다 복사본이 있고 원본과 글자가 같은지(줄바꿈 CRLF/LF 차이만 같게 본다 — git 의 text=auto 가 저장소 안에서는 맞춘다)
 *   2) 원본이 목록 밖 파일을 import 하지 않는지(복사본에서 깨지지 않게 · 서버에서도 도는 순수 모듈로 남게). 패키지 import 도 막는다.
 * 고치는 법: node scripts/sync-shared.mjs
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { importSpecifiers } from './rules.mjs';

export const SHARED_COPY_SRC = 'src/lib';
export const SHARED_COPY_DEST = 'supabase/functions/_shared';
/** 복사하는 파일(원본 폴더 기준 이름). ai-guard.ts 가 import 하는 것을 모두 넣는다. tone.ts(말투 기준, docs/19)는 import 없는 단독 모듈 */
export const SHARED_COPY_FILES = ['ai-guard.ts', 'content-rules.ts', 'formal-tone.ts', 'privacy-patterns.ts', 'roster-rules.ts', 'text-guard.ts', 'tone.ts'];

const FIX = '원본(src/lib)을 고친 뒤 node scripts/sync-shared.mjs 로 다시 복사하세요. 복사본은 직접 고치지 않습니다.';

async function readText(file) {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

/** 처음 다른 줄 번호(1부터) */
function firstDiffLine(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if (x[i] !== y[i]) return i + 1;
  return 0;
}

/**
 * @param {string} root 저장소 뿌리
 * @param {{ files?: string[], src?: string, dest?: string }} [opts] 자가 시험용
 * @returns {Promise<{ file: string, message: string }[]>}
 */
export async function checkSharedCopies(root, opts = {}) {
  const files = opts.files ?? SHARED_COPY_FILES;
  const srcDir = opts.src ?? SHARED_COPY_SRC;
  const destDir = opts.dest ?? SHARED_COPY_DEST;
  const findings = [];
  for (const name of files) {
    const srcRel = `${srcDir}/${name}`;
    const destRel = `${destDir}/${name}`;
    const src = await readText(path.join(root, ...srcRel.split('/')));
    if (src === null) {
      findings.push({ file: srcRel, message: `복사 목록(scripts/check/shared-copy.mjs SHARED_COPY_FILES)에 있는 원본이 없습니다. 목록을 고치세요.` });
      continue;
    }
    const dest = await readText(path.join(root, ...destRel.split('/')));
    if (dest === null) {
      findings.push({ file: destRel, message: `서버 함수용 복사본이 없습니다. ${FIX}` });
    } else {
      const a = src.replace(/\r\n/g, '\n');
      const b = dest.replace(/\r\n/g, '\n');
      if (a !== b) {
        findings.push({
          file: destRel,
          message: `서버 함수용 복사본이 원본 ${srcRel} 과 다릅니다(${firstDiffLine(a, b)}행부터). 서버 함수와 관리자 화면의 검사 기준이 갈라집니다. ${FIX}`,
        });
      }
    }
    for (const { spec } of importSpecifiers(src)) {
      if (!spec.startsWith('./')) {
        findings.push({
          file: srcRel,
          message: `"${spec}" 을 import 합니다. 서버 함수와 함께 쓰는 검사 모듈은 같은 폴더의 복사 목록 파일만 import 합니다(순수 모듈, 패키지 · 화면 코드 금지). 필요하면 그 파일을 SHARED_COPY_FILES 에 넣고 다시 복사하세요.`,
        });
      } else if (!files.includes(spec.slice(2))) {
        findings.push({
          file: srcRel,
          message: `"${spec}" 은 복사 목록(SHARED_COPY_FILES) 밖 파일이라 복사본에서 깨집니다. scripts/check/shared-copy.mjs 의 목록에 넣고 node scripts/sync-shared.mjs 를 실행하세요.`,
        });
      }
    }
  }
  return findings;
}
