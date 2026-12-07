/**
 * 빌드 전용: 글에 쓰인 글자만 든 woff2 를 만들어 data: 주소로 돌려준다(src/lib/post-fonts.ts 설명).
 * 원본은 fonts/source(scripts/fonts.mjs 와 같은 원본), 글꼴 이름·저작권·라이선스 이름 항목은 그대로 남긴다.
 * subset-font 에 타입 선언이 없어 이 파일만 .js 로 둔다. 브라우저 스크립트에서 import 하지 않는다.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontverter from 'fontverter';
import subsetFont from 'subset-font';

/** scripts/fonts.mjs 의 KEEP_NAME_IDS 와 같다 */
const KEEP_NAME_IDS = [0, 1, 2, 3, 4, 5, 6, 13, 14];

/** @type {Map<string, Promise<Buffer>>} */
const sources = new Map();
function sfnt(file) {
  if (!sources.has(file)) {
    sources.set(
      file,
      readFile(path.join(process.cwd(), 'fonts/source', file)).then((buf) =>
        fontverter.detectFormat(buf) === 'sfnt' ? buf : fontverter.convert(buf, 'sfnt'),
      ),
    );
  }
  return sources.get(file);
}

/**
 * @param {'Pretendard-Bold.woff2' | 'Pretendard-Regular.woff2' | 'Pretendard-Medium.woff2'} file fonts/source 의 원본
 * @param {number[]} codepoints 넣을 글자
 * @returns {Promise<string>} data:font/woff2;base64,… (글자가 없으면 빈 문자열)
 */
export async function subsetDataUrl(file, codepoints) {
  if (!codepoints.length) return '';
  const out = await subsetFont(await sfnt(file), String.fromCodePoint(...codepoints), {
    targetFormat: 'woff2',
    preserveNameIds: KEEP_NAME_IDS,
  });
  return `data:font/woff2;base64,${Buffer.from(out).toString('base64')}`;
}
