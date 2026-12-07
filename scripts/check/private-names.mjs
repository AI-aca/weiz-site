/**
 * 방문자 빌드 결과에 합격 실적 실명 길이 없는지(원장님 결정 2026-12-08, supabase/result-entries.sql 9B).
 * scripts/check/run.mjs 가 dist 가 있으면 부른다.
 *
 * 방문자 페이지(dist 의 /admin/ 밖 HTML)마다 HTML 본문과, 그 페이지에서 닿는 모든 JS(정적 · 동적 import · Vite 미리받기 목록,
 * budget.mjs pageChunks)에서 실명을 읽는 길(rules.mjs privateNamePaths: 실명 함수 이름 · 실적 칸 목록 속 실명 칸 · 실적 표를 다루는 조각의
 * 실명 칸)을 찾는다. student_name 은 예약 신청 칸 이름이기도 해서 이름만으로는 잡지 않는다.
 * 관리자 페이지만 받는 조각(src/lib/admin/result-entries.ts)은 방문자 페이지에서 닿지 않으므로 보지 않는다 —
 * 방문자 코드가 관리자 모듈을 끌어오면 그 조각이 방문자 페이지에서 닿게 되어 여기서 잡힌다.
 * 페이지에 딸리지 않은 dist 의 다른 글자 파일(JSON · XML · txt 등)도 관리자 조각이 아니면 본다.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pageChunks } from './budget.mjs';
import { privateNamePaths, PRIVATE_NAME_REASON } from './rules.mjs';

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const hits = (text) => [...new Set(privateNamePaths(text).map((f) => f.why))];

/**
 * @param {string} distDir
 * @returns {Promise<{ findings: { file: string, message: string }[], pages: number, scripts: number }>}
 */
export async function checkPrivateNames(distDir) {
  const findings = [];
  const all = await walk(distDir);
  const rel = (f) => '/' + path.relative(distDir, f).split(path.sep).join('/');
  const readDist = async (url) => {
    try {
      return await readFile(path.join(distDir, ...url.split('/').filter(Boolean)));
    } catch {
      return null;
    }
  };
  const visitorJs = new Set();
  let pages = 0;
  for (const file of all.filter((f) => f.endsWith('.html'))) {
    const url = rel(file);
    if (url.startsWith('/admin/')) continue;
    pages += 1;
    const html = await readFile(file, 'utf8');
    for (const name of hits(html)) findings.push({ file: url, message: `방문자 페이지에 ${name}. ${PRIVATE_NAME_REASON}` });
    const { files } = await pageChunks(html, url, readDist);
    for (const js of files) {
      if (visitorJs.has(js)) continue;
      visitorJs.add(js);
      const buf = await readDist(js);
      if (!buf) continue;
      for (const name of hits(buf.toString('utf8'))) {
        findings.push({ file: js, message: `방문자 페이지(${url} 등)가 받는 스크립트에 ${name}. ${PRIVATE_NAME_REASON}` });
      }
    }
  }
  // 페이지에 딸리지 않은 글자 파일(관리자 페이지 · JS 조각 · 이미지 · 글꼴 제외)
  for (const file of all) {
    const url = rel(file);
    if (url.startsWith('/admin/') || /\.(html|js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|avif|gif|ico|svg|pdf|mp4|map)$/i.test(url)) continue;
    const text = (await readFile(file)).toString('utf8');
    for (const name of hits(text)) findings.push({ file: url, message: `빌드 결과 파일에 ${name}. ${PRIVATE_NAME_REASON}` });
  }
  return { findings, pages, scripts: visitorJs.size };
}
