/**
 * 방문자 글 목록 찾기 파일(/post-find/<목록>.json, src/lib/post-find.ts). 목록 화면에서 처음 [찾기]를 누를 때만 받는다(DB 요청 없음).
 * 발행돼 그 목록에 이미 보이는 글의 카드 칸만(본문 · 내부 칸 없음). 감춘 센터는 목록 화면이 없으므로 파일도 없다(getCenters 는 보이는 센터만).
 * 검색 엔진: robots.txt Disallow /post-find/ · 사이트맵 제외(.json).
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCenters } from '../../lib/centers';
import { builtCards } from '../../lib/posts-build';
import { findListKey, toFindEntry } from '../../lib/post-find';
import type { Scope } from '../../lib/posts-data';

export const getStaticPaths = (async () => {
  const scopes: Scope[] = [
    { type: 'notice', centerId: null },
    { type: 'admission', centerId: null },
  ];
  for (const c of await getCenters()) scopes.push({ type: 'story', centerId: c.id }, { type: 'notice', centerId: c.id, withHub: true });
  return scopes.map((scope) => ({ params: { list: findListKey(scope) }, props: { scope } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const scope = (props as { scope: Scope }).scope;
  // 센터 공지사항은 안내 글 없는 일정 카드까지(목록 화면과 같은 묶음 — posts-build.ts builtCards)
  const entries = (await builtCards(scope)).map(({ post, event }) => toFindEntry(post, event));
  return new Response(JSON.stringify(entries), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
