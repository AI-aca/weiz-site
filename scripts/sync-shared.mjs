/**
 * 서버 함수용 복사본 만들기: src/lib 의 AI 문장 검사 모듈과 의존 파일, 말투 기준(tone.ts)을 supabase/functions/_shared/ 로 그대로 복사한다.
 * 실행: node scripts/sync-shared.mjs
 * 목록은 scripts/check/shared-copy.mjs(SHARED_COPY_FILES) 한 곳. npm run check 가 원본과 복사본이 같은지 본다.
 * 복사본은 직접 고치지 않는다(원본을 고치고 이 명령을 다시 실행).
 */
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHARED_COPY_DEST, SHARED_COPY_FILES, SHARED_COPY_SRC, checkSharedCopies } from './check/shared-copy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(ROOT, ...SHARED_COPY_DEST.split('/'));
await mkdir(dest, { recursive: true });
for (const name of SHARED_COPY_FILES) {
  await copyFile(path.join(ROOT, ...SHARED_COPY_SRC.split('/'), name), path.join(dest, name));
  console.log(`복사: ${SHARED_COPY_SRC}/${name} → ${SHARED_COPY_DEST}/${name}`);
}
const findings = await checkSharedCopies(ROOT);
for (const f of findings) console.error(`${f.file}  ${f.message}`);
if (findings.length) process.exit(1);
console.log(`복사본 ${SHARED_COPY_FILES.length}개가 원본과 같습니다.`);
