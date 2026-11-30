/**
 * 가짜 글로 빌드(시험 전용): 가짜 Supabase(verify/fake-postgrest.mjs)를 띄우고 그 주소로 npm run build 를 실행한다.
 * 실제 DB 에 닿지 않는다. 결과 dist 에는 가짜 글의 정적 글 페이지가 생긴다(글 페이지 화면 시험·Lighthouse 측정용).
 * 배포용 빌드가 아니다 — 시험이 끝나면 npm run build 로 다시 빌드한다.
 *
 * 실행: node scripts/build-fake.mjs            (가짜 서버 주소: http://127.0.0.1:54329, FAKE_SUPABASE_PORT 로 바꿈)
 *       node scripts/build-fake.mjs --serve    (빌드 뒤 가짜 서버를 계속 띄워 둔다 — 브라우저가 가짜 글을 조회하는 Lighthouse 측정용)
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase } from '../verify/fake-postgrest.mjs';
import { FAKE_FILES, FAKE_PORT, FAKE_TABLES, FAKE_URL } from '../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serve = process.argv.includes('--serve');

const server = await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES });
console.log(`가짜 Supabase: ${FAKE_URL}`);

const code = await new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      PUBLIC_SUPABASE_URL: FAKE_URL,
      PUBLIC_SUPABASE_ANON_KEY: 'fake-anon-key-for-tests',
    },
  });
  child.on('exit', (c) => resolve(c ?? 1));
});

if (code !== 0 || !serve) {
  server.close();
  process.exit(code);
}
console.log('가짜 Supabase 를 계속 띄워 둡니다. 끝내려면 Ctrl+C.');
