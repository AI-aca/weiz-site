/**
 * 대표 사진 위 제목(card-over.css)의 드문 글자만 든 작은 글꼴 — OverFonts.astro 가 쓴다(PR 386 채점, 빌드 전용).
 * 굵은 제목 글꼴 조각은 글자 하나만 걸려도 통째로(25~43KB) 받는다. 제목에 '값' · '씩' 같은 글자가 있으면 통합 메인 +76KB, 공지 목록 +139KB, 입시정보 목록 +170KB 였다.
 * 목록 화면은 카드 아래 제목(500) · 요약(400)도 같다 — 입시정보 목록은 네 글자(값 · 씩 · 띄 · 폭)로 조각 다섯 개 182KB 를 받았다(PR 392 채점 3).
 * 어느 화면이나 이미 받는 조각(k0)의 글자는 넣지 않고, 나머지를 글 화면과 같은 방법(lib/post-fonts-subset.js)으로 화면에 넣는다. 같은 원본이라 모양은 같다.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { codepoints } from '../../lib/post-fonts.ts';

/** 화면 하나에 넣는 글꼴의 한도(글자 수 = 바이트, 총괄 결정 2026-12-25: 10KB 안쪽) */
export const OVER_FONT_MAX = 10_000;

interface Pack {
  name: string;
  ranges: [number, number][];
}
export type Face = 'Bold' | 'Medium' | 'Regular';
let packs: (Pack & { face: string })[] | undefined;
/** 글꼴 조각(src/styles/fonts.css — npm run fonts 가 만든다) */
function facePacks(face: Face): Pack[] {
  packs ??= [...readFileSync(path.join(process.cwd(), 'src/styles/fonts.css'), 'utf8').matchAll(/Pretendard-(\w+)\.(\w+)\.woff2[^}]*unicode-range:\s*([^;}]+)/g)].map((m) => ({
    face: m[1],
    name: m[2],
    ranges: m[3].split(',').map((r) => {
      const [from, to = from] = r.trim().slice(2).split('-').map((x) => parseInt(x, 16));
      return [from, to];
    }),
  }));
  return packs.filter((p) => p.face === face);
}
/** 그 글자를 부르면 받는 조각. 범위가 겹치면 뒤에 적힌 것이 이긴다(CSS 규칙) */
const packOf = (cp: number, from: Pack[]): string | undefined => from.findLast((p) => p.ranges.some(([a, b]) => cp >= a && cp <= b))?.name;

/**
 * 첫 화면들(통합 메인 · 센터 첫 화면)은 카드와 상관없이 사이트 글의 글자를 모은 조각(s)도 받는다 — 거기에 또 넣으면 HTML 만 늘어난다(PR 389 채점).
 * 목록 화면은 k0 만 받으므로 기본값을 쓴다.
 */
export const HOME_PACKS: readonly string[] = ['k0', 's'];

/** 제목들의 드문 글자를 조각별로 묶는다 — 적게 걸린 조각부터(글자 몇 개로 조각 하나를 던다). loaded: 그 화면이 어차피 받는 조각 */
export function rareGlyphs(titles: readonly string[], loaded: readonly string[] = ['k0'], face: Face = 'Bold'): number[][] {
  const from = facePacks(face);
  const by = new Map<string, number[]>();
  for (const cp of codepoints(titles.join(''))) {
    const pack = packOf(cp, from);
    if (!pack || loaded.includes(pack)) continue;
    by.set(pack, [...(by.get(pack) ?? []), cp]);
  }
  return [...by.values()].sort((a, b) => a.length - b.length);
}

/** 한도(max) 안에서 되도록 많은 조각을 덜어 내는 글꼴(data: 주소)과 그 글자. 넘치면 글자가 가장 많이 걸린 조각부터 뺀다 — 그 조각은 전처럼 받는다 */
async function fit(groups: number[][], subset: (cps: number[]) => Promise<string>, max: number): Promise<{ src: string; cps: number[] }> {
  for (; groups.length; groups = groups.slice(0, -1)) {
    const cps = groups.flat();
    const src = await subset(cps);
    if (src.length <= max) return { src, cps };
  }
  return { src: '', cps: [] };
}

/** 사진 위 제목(굵은 글꼴)의 드문 글자 글꼴 */
export async function overFont(titles: readonly string[], subset: (cps: number[]) => Promise<string>, loaded?: readonly string[]): Promise<string> {
  return (await fit(rareGlyphs(titles, loaded), subset, OVER_FONT_MAX)).src;
}

/** 목록 카드 아래 글자(제목 500 · 요약 400)의 드문 글자 글꼴 — 사진 위 제목 글꼴이 쓰고 남은 한도(used) 안에서. 본문 글꼴의 s 는 어느 화면이나 받는다 */
export async function cardFonts(
  texts: { face: Face; text: readonly string[] }[],
  subset: (face: Face, cps: number[]) => Promise<string>,
  used = 0,
): Promise<{ face: Face; src: string; cps: number[] }[]> {
  const out = [];
  for (const { face, text } of texts) {
    const got = await fit(rareGlyphs(text, ['s'], face), (cps) => subset(face, cps), OVER_FONT_MAX - used);
    if (got.src) out.push({ face, ...got });
    used += got.src.length;
  }
  return out;
}
