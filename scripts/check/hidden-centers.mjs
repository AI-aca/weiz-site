/**
 * 감춘 센터(is_visible = false, 예: 산본 — 원장님 지시 2026-12-08 "우선 비활성")의 이름 · 주소 · 전화 · id 가
 * 방문자 빌드 결과에 들어가지 않았는지(총괄 결정 2026-12-18 다듬기 7차 3-6). scripts/check/run.mjs 가 dist 가 있으면 부른다.
 *
 * 어느 센터가 감춰졌는지는 빌드 결과로 정한다: 센터 목록(src/data/centers.fallback.json — 다섯 센터의 id · 이름 · 주소 · 전화) 가운데
 * 센터 페이지(dist/<id>/index.html)가 없는 센터. 빌드가 DB 의 is_visible 을 따르므로 DB 에서 다시 켜면 페이지가 생기고 검사도 그 센터를 보지 않는다.
 * 센터 페이지가 하나도 없는 dist(시험용 조각 등)는 보지 않는다.
 * 비교값(이름 · 주소 · 전화)도 이 폴백 JSON 에서 읽는다 — 운영 DB 는 이 검사가 읽지 않는다. 관리자 화면에서 감춘 센터의 이름 · 주소 · 전화를 바꾸면
 * 폴백 JSON 도 같은 값으로 고쳐야 새 값을 잡는다(PR #264 채점 권고 3, docs/03 공유 미리보기 줄 · docs/08 센터 정보).
 *
 * 보는 곳(private-names.mjs 와 같은 범위): 방문자 페이지(/admin/ 밖 HTML), 그 페이지에서 닿는 모든 JS(budget.mjs pageChunks),
 * 페이지에 딸리지 않은 글자 파일(JSON · XML · txt 등, /admin/ 밖). 관리자 페이지만 받는 조각(예: 관리자 AI 문장 검사의 지명 낱말 목록)은 보지 않는다.
 * 파일 이름: /admin/ 밖 경로 조각에 감춘 센터 id 가 있으면(예: /og/sanbon.jpg) 실패.
 * 찾는 글자: 센터 이름(예: "산본센터") · 주소 · 전화번호 · id 낱말(대소문자 무시, 앞뒤가 영문 · 숫자 · _ · - 가 아닐 때 — "/sanbon/" · "sanbon" · "Sanbon").
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageChunks } from './budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const HIDDEN_CENTER_REASON =
  '감춘 센터는 방문자 화면 · 공용 스크립트 · 자료 파일에 이름 · 주소 · 전화 · id 가 들어가면 안 됩니다(총괄 결정 2026-12-18). ' +
  '센터 목록은 getCenters()(보이는 센터만)로 받고, DB 줄(실적 center_ids · 글 · 일정)의 감춘 센터 값은 빌드 때 걸러 내세요. 다시 보이게 하려면 DB 의 is_visible 을 켭니다.';

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const exists = (p) => stat(p).then(() => true, () => false);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 한 센터의 찾을 글자 → [{ label, re }] */
export function centerNeedles(c) {
  const out = [{ label: `id "${c.id}"`, re: new RegExp(`(?<![A-Za-z0-9_-])${escapeRe(c.id)}(?![A-Za-z0-9_-])`, 'i') }];
  for (const [label, v] of [['이름', c.name], ['주소', c.address], ['전화', c.phone]]) {
    if (typeof v === 'string' && v.trim().length >= 3) out.push({ label: `${label} "${v}"`, re: new RegExp(escapeRe(v.trim())) });
  }
  return out;
}

/**
 * @param {string} distDir
 * @param {{ id: string, name: string, address?: string | null, phone?: string | null }[]} [centers] 기본은 centers.fallback.json
 * @returns {Promise<{ findings: { file: string, message: string }[], hidden: string[], skipped: boolean }>}
 */
export async function checkHiddenCenters(distDir, centers) {
  const list = centers ?? JSON.parse(await readFile(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'));
  const shown = [];
  const hiddenList = [];
  for (const c of list) ((await exists(path.join(distDir, c.id, 'index.html'))) ? shown : hiddenList).push(c);
  if (shown.length === 0 || hiddenList.length === 0) return { findings: [], hidden: hiddenList.map((c) => c.id), skipped: shown.length === 0 };
  const needles = hiddenList.flatMap((c) => centerNeedles(c).map((n) => ({ ...n, center: c.name })));
  const hits = (text) => needles.filter((n) => n.re.test(text)).map((n) => `${n.center} ${n.label}`);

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
  const seenJs = new Set();
  for (const file of all.filter((f) => f.endsWith('.html'))) {
    const url = rel(file);
    if (url.startsWith('/admin/')) continue;
    const html = await readFile(file, 'utf8');
    for (const h of hits(html)) findings.push({ file: url, message: `방문자 페이지에 감춘 센터 ${h}. ${HIDDEN_CENTER_REASON}` });
    const { files } = await pageChunks(html, url, readDist);
    for (const js of files) {
      if (seenJs.has(js)) continue;
      seenJs.add(js);
      const buf = await readDist(js);
      if (!buf) continue;
      for (const h of hits(buf.toString('utf8'))) findings.push({ file: js, message: `방문자 페이지(${url} 등)가 받는 스크립트에 감춘 센터 ${h}. ${HIDDEN_CENTER_REASON}` });
    }
  }
  // 파일 이름(예: 공유 미리보기 /og/sanbon.jpg — 그림에 센터 이름이 그려져 있음, scripts/build/hidden-centers.mjs 가 뺀다)
  const idRes = hiddenList.map((c) => ({ c, re: centerNeedles(c)[0].re }));
  for (const file of all) {
    const url = rel(file);
    if (url.startsWith('/admin/')) continue;
    for (const { c, re } of idRes) if (url.split('/').some((seg) => re.test(seg))) findings.push({ file: url, message: `빌드 결과에 감춘 센터 ${c.name} id "${c.id}" 이름의 파일. ${HIDDEN_CENTER_REASON}` });
  }
  for (const file of all) {
    const url = rel(file);
    if (url.startsWith('/admin/') || /\.(html|js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|avif|gif|ico|svg|pdf|mp4|map)$/i.test(url)) continue;
    const text = (await readFile(file)).toString('utf8');
    for (const h of hits(text)) findings.push({ file: url, message: `빌드 결과 파일에 감춘 센터 ${h}. ${HIDDEN_CENTER_REASON}` });
  }
  return { findings, hidden: hiddenList.map((c) => c.id), skipped: false };
}
