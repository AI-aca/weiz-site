/**
 * 배포 응답 머리(dist/_headers — public/_headers 를 빌드가 옮긴다)를 검사한다. scripts/check/run.mjs 가 dist 가 있으면 부른다.
 * 마지막 점검 1223b N1: 저장소에 _headers 가 없어 /_covers/ 작은 판 · /fonts/ 글꼴이 max-age=0 으로 나갔다.
 *
 * - dist/_headers 가 있어야 한다.
 * - /_covers/* 는 1년 · immutable. 이름이 바이트 해시라 내용이 바뀌면 이름이 바뀐다 — 그래서 dist/_covers/ 파일 이름이 모두
 *   `<16자 hex>-<폭>.webp` 꼴인지도 본다(이 꼴이 아니면 immutable 이 옛 그림을 붙잡을 수 있다 — 얼굴 가리기 규칙).
 * - /fonts/* 는 이름이 내용 해시가 아니므로 immutable 금지, max-age 는 1초~7일.
 * - immutable 은 이름에 내용 해시가 든 폴더(IMMUTABLE_OK)에만.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/** 이름에 내용 해시가 든 폴더(immutable 을 붙여도 되는 곳) */
export const IMMUTABLE_OK = ['/_covers/*', '/_astro/*'];
export const COVER_NAME = /^[0-9a-f]{16}-\d+\.(?:webp|jpg)$/;
const WEEK = 7 * 24 * 3600;

/** _headers 글 → { '/경로': { 'cache-control': '…' } } */
export function parseHeaders(text) {
  const rules = {};
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      cur = raw.trim();
      rules[cur] ??= {};
    } else if (cur) {
      const at = raw.indexOf(':');
      if (at > 0) rules[cur][raw.slice(0, at).trim().toLowerCase()] = raw.slice(at + 1).trim();
    }
  }
  return rules;
}

const maxAge = (cc) => Number(/max-age=(\d+)/.exec(cc ?? '')?.[1] ?? NaN);

/** 머리 규칙만 본다(파일 없이 시험할 수 있게) */
export function checkHeaderRules(text) {
  const findings = [];
  if (text == null) return [{ file: '/_headers', message: 'dist/_headers 가 없습니다. public/_headers 를 두세요(/_covers/ · /fonts/ 캐시, 마지막 점검 1223b N1).' }];
  const rules = parseHeaders(text);
  for (const [p, h] of Object.entries(rules)) {
    if (/immutable/i.test(h['cache-control'] ?? '') && !IMMUTABLE_OK.includes(p)) {
      findings.push({ file: '/_headers', message: `${p}: 이름에 내용 해시가 없는 곳에 immutable 을 붙였습니다(바뀐 파일을 브라우저가 1년 동안 다시 확인하지 않음).` });
    }
  }
  const covers = rules['/_covers/*']?.['cache-control'];
  if (!covers || !/immutable/i.test(covers) || !(maxAge(covers) >= 31536000)) {
    findings.push({ file: '/_headers', message: `/_covers/*: Cache-Control 이 "public, max-age=31536000, immutable" 이어야 합니다(지금: ${covers ?? '없음'}).` });
  }
  const astro = rules['/_astro/*']?.['cache-control'];
  if (!astro || !/immutable/i.test(astro) || !(maxAge(astro) >= 31536000)) {
    findings.push({ file: '/_headers', message: `/_astro/*: Cache-Control 이 "public, max-age=31536000, immutable" 이어야 합니다(지금: ${astro ?? '없음'}).` });
  }
  const fonts = rules['/fonts/*']?.['cache-control'];
  const fa = maxAge(fonts);
  if (!fonts || /immutable/i.test(fonts) || !(fa >= 1 && fa <= WEEK)) {
    findings.push({ file: '/_headers', message: `/fonts/*: 이름이 내용 해시가 아니라 immutable 없이 max-age 1초~7일이어야 합니다(지금: ${fonts ?? '없음'}).` });
  }
  return findings;
}

/** dist 전체 검사 */
export async function checkHeaders(distDir) {
  const text = await readFile(path.join(distDir, '_headers'), 'utf8').catch(() => null);
  const findings = checkHeaderRules(text);
  const names = await readdir(path.join(distDir, '_covers')).catch(() => []);
  for (const n of names) {
    if (!COVER_NAME.test(n)) findings.push({ file: `/_covers/${n}`, message: '작은 판 이름이 바이트 해시 꼴(<16자 hex>-<폭>.webp · .jpg)이 아닙니다 — immutable 캐시가 옛 그림을 붙잡을 수 있습니다.' });
  }
  return { findings, covers: names.length };
}
