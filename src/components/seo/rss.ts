/**
 * RSS 2.0(docs/12 "글 SEO·RSS"). 통합 /rss.xml(입시정보 + 통합 공지), 센터별 /{center}/rss.xml(센터 이야기 + 센터 공지).
 * 빌드 때 발행된 글로 만든다. 주소는 사이트 주소(PUBLIC_SITE_URL)가 있으면 절대 주소, 없으면(도메인 미정) 경로만 적는다.
 */
import { absoluteUrl } from './schema';

export interface RssItem {
  title: string;
  path: string;
  description: string;
  published_at: string;
  category: string | null;
}

export interface RssChannel {
  title: string;
  path: string;
  description: string;
  items: readonly RssItem[];
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // XML 1.0 에서 쓸 수 없는 제어 문자는 뺀다.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

export function rssXml(channel: RssChannel, site: URL | string | undefined): string {
  const url = (path: string) => absoluteUrl(path, site) ?? path;
  const items = channel.items
    .map((item) => {
      const link = escapeXml(url(item.path));
      const date = new Date(item.published_at);
      return [
        '    <item>',
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${link}</link>`,
        `      <guid isPermaLink="true">${link}</guid>`,
        Number.isNaN(date.getTime()) ? '' : `      <pubDate>${date.toUTCString()}</pubDate>`,
        item.category ? `      <category>${escapeXml(item.category)}</category>` : '',
        `      <description>${escapeXml(item.description)}</description>`,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeXml(channel.title)}</title>`,
    `    <link>${escapeXml(url(channel.path))}</link>`,
    `    <description>${escapeXml(channel.description)}</description>`,
    '    <language>ko</language>',
    items,
    '  </channel>',
    '</rss>',
    '',
  ]
    .filter((line) => line !== '')
    .join('\n')
    .concat('\n');
}
