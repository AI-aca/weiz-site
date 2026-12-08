/** 통합 RSS(/rss.xml): 입시정보 + 통합 공지, 최신 50개(docs/12). */
import type { APIRoute } from 'astro';
import { rssXml } from '../components/seo/rss';
import { BRAND } from '../lib/site';
import { getCenters } from '../lib/centers';
import { POST_TYPE_LABEL, postDescription, postPath } from '../lib/posts';
import { getBuiltPosts } from '../lib/posts-build';
import { categoryLabel, templateSummary } from '../lib/post-template';

export const GET: APIRoute = async ({ site }) => {
  const posts = (await getBuiltPosts())
    .filter((p) => p.center_id === null && (p.type === 'admission' || p.type === 'notice'))
    .slice(0, 50);
  const xml = rssXml(
    {
      title: `${BRAND} 입시정보 · 공지사항`,
      path: '/',
      description: `${BRAND} ${(await getCenters()).length}개 센터 통합 입시정보와 공지사항`,
      items: posts.map((p) => ({
        title: p.title,
        path: postPath(p),
        // 소식지는 자료에서 만든 요약(post-template.ts templateSummary)
        description: postDescription({ ...p, summary: templateSummary(p, null) }, 200),
        published_at: p.published_at ?? '',
        // 글 화면의 분류 칩과 같은 이름(소식지 · 학급 안내 등 틀 이름 포함, post-template.ts categoryLabel)
        category: categoryLabel(p) ?? POST_TYPE_LABEL[p.type],
      })),
    },
    site,
  );
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
