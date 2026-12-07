/** 센터별 RSS(/{center}/rss.xml): 센터 이야기 + 센터 공지, 최신 50개(docs/12). */
import type { APIRoute, GetStaticPaths } from 'astro';
import { rssXml } from '../../components/seo/rss';
import { centerStaticPaths } from '../../components/center/lib/paths';
import type { Center } from '../../lib/centers';
import { BRAND, centerPath } from '../../lib/site';
import { POST_TYPE_LABEL, postDescription, postPath } from '../../lib/posts';
import { getBuiltPosts } from '../../lib/posts-build';
import { categoryLabel, templateSummary } from '../../lib/post-template';

export const getStaticPaths = (() => centerStaticPaths()) satisfies GetStaticPaths;

export const GET: APIRoute<{ center: Center }> = async ({ props, site }) => {
  const { center } = props;
  const posts = (await getBuiltPosts())
    .filter((p) => p.center_id === center.id && (p.type === 'story' || p.type === 'notice'))
    .slice(0, 50);
  const xml = rssXml(
    {
      title: `${BRAND} ${center.name} 센터 이야기 · 공지사항`,
      path: centerPath(center.id),
      description: `${BRAND} ${center.name}의 센터 이야기와 공지사항`,
      items: posts.map((p) => ({
        title: p.title,
        path: postPath(p),
        // 소식지는 자료에서 만든 요약(post-template.ts templateSummary)
        description: postDescription({ ...p, summary: templateSummary(p, center.name) }, 200),
        published_at: p.published_at ?? '',
        // 글 화면의 분류 칩과 같은 이름(소식지 · 학급 안내 등 틀 이름 포함, post-template.ts categoryLabel)
        category: categoryLabel(p) ?? POST_TYPE_LABEL[p.type],
      })),
    },
    site,
  );
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
