/**
 * 구조화 데이터(JSON-LD) 만들기(docs/12 "구조화 데이터").
 *
 * 원칙
 * - 값이 없는(null) 칸은 빼고 만든다. 지어내거나 [자리표시] 글자를 넣지 않는다.
 *   검색엔진이 자리표시 글자를 실제 주소·전화로 읽으면 네이버 플레이스 정보와 어긋난다(docs/12).
 * - 절대 주소가 필요한 칸(url 등)은 사이트 주소(PUBLIC_SITE_URL → Astro.site)가 있을 때만 넣는다.
 *   도메인이 정해지기 전에도 빌드는 깨지지 않고, 해당 칸만 빠진다.
 * - 이름은 화면과 같게 쓴다: 통합은 BRAND, 센터는 "BRAND 센터명".
 */
import type { Center } from '../../lib/centers';
import { eventPlace, mentionsOnline } from '../../lib/event-place.ts';
import { firstPhone } from '../../lib/phone.ts';
import { BRAND, centerPath } from '../../lib/site.ts';

export type JsonLdNode = Record<string, unknown>;

/** 글 페이지 등이 레이아웃에 덧붙이는 공유 메타(Seo.astro 의 같은 이름 속성) */
export interface SeoExtra {
  image?: string;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  type?: 'website' | 'article';
  /** false: 검색에 넣지 않는 임시 화면(빌드 뒤 발행된 글의 대체 주소) */
  index?: boolean;
  /** canonical 경로(같은 내용이 다른 주소에 있을 때 그 주소, 예: 설명회 상세 → 짝인 안내 글). 없으면 이 쪽 주소 */
  canonical?: string;
}

/** 사이트 주소가 있으면 path 를 절대 주소로, 없으면 null. */
export function absoluteUrl(path: string, site: URL | string | undefined): string | null {
  if (!site) return null;
  try {
    return new URL(path, site).href;
  } catch {
    return null;
  }
}

/** null·undefined·빈 배열 칸을 뺀다(JSON-LD 에 빈 값을 남기지 않는다). */
function compact(node: JsonLdNode): JsonLdNode {
  return Object.fromEntries(
    Object.entries(node).filter(
      ([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0),
    ),
  );
}

const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su)';
const OPENING_HOURS = new RegExp(
  `^${DAY}(?:-${DAY})?(?:,${DAY}(?:-${DAY})?)* (?:[01]\\d|2[0-4]):[0-5]\\d-(?:[01]\\d|2[0-4]):[0-5]\\d$`,
);

/**
 * schema.org openingHours 형식("Mo-Fr 14:00-22:00", 여러 개는 ; 또는 줄바꿈으로 구분)일 때만 배열로 돌려준다.
 * 관리자가 "평일 오후 2시~10시"처럼 자유 문장으로 적은 값은 형식 오류가 되므로 넣지 않는다(화면에는 그대로 보인다).
 */
export function openingHoursOf(hours: string | null): string[] | null {
  if (!hours) return null;
  const parts = hours
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => OPENING_HOURS.test(p)) ? parts : null;
}

function postalAddress(address: string | null): JsonLdNode | null {
  return address ? { '@type': 'PostalAddress', streetAddress: address, addressCountry: 'KR' } : null;
}

function geoOf(center: Center): JsonLdNode | null {
  return center.lat !== null && center.lng !== null
    ? { '@type': 'GeoCoordinates', latitude: center.lat, longitude: center.lng }
    : null;
}

/** 센터 표시 이름. 화면(센터 메인 h1 "BRAND 센터명")과 같다. */
export function centerDisplayName(center: Center): string {
  return `${BRAND} ${center.name}`;
}

/** 통합 사이트(Organization) 참조. 센터의 parentOrganization 으로 쓴다. */
function siteOrganizationRef(site: URL | string | undefined): JsonLdNode {
  return compact({ '@type': 'Organization', name: BRAND, url: absoluteUrl('/', site) });
}

/** 센터 한 곳의 EducationalOrganization 본문(@context 없음). */
function centerNode(center: Center, site: URL | string | undefined): JsonLdNode {
  const url = absoluteUrl(centerPath(center.id), site);
  return compact({
    '@type': 'EducationalOrganization',
    '@id': url ? `${url}#organization` : null,
    name: centerDisplayName(center),
    url,
    address: postalAddress(center.address),
    telephone: firstPhone(center.phone),
    geo: geoOf(center),
    openingHours: openingHoursOf(center.hours),
    hasMap: center.map_url,
  });
}

/** 센터 페이지용: EducationalOrganization + parentOrganization(통합 사이트). */
export function centerJsonLd(center: Center, site: URL | string | undefined): JsonLdNode {
  return {
    '@context': 'https://schema.org',
    ...centerNode(center, site),
    parentOrganization: siteOrganizationRef(site),
  };
}

/** 통합 메인용: Organization + subOrganization(센터들). */
export function hubJsonLd(centers: readonly Center[], site: URL | string | undefined): JsonLdNode {
  const url = absoluteUrl('/', site);
  return compact({
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': url ? `${url}#organization` : null,
    name: BRAND,
    url,
    subOrganization: centers.map((c) => centerNode(c, site)),
  });
}

/** DB events 행 중 JSON-LD 에 쓰는 칸(schema.sql 8절). */
export interface EventRow {
  id: string;
  center_id: string | null;
  title: string;
  /** timestamptz(ISO 8601 문자열) */
  event_at: string;
  /** 끝 시각(없을 수 있음) */
  ends_at?: string | null;
  location: string | null;
  body: string | null;
}

const DESCRIPTION_MAX = 160;

function shorten(text: string | null): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  return flat.length > DESCRIPTION_MAX ? `${flat.slice(0, DESCRIPTION_MAX - 1)}…` : flat;
}

/**
 * 설명회용 Event. 장소는 장소 칸(자유 글)에 따라 다르게 낸다(lib/event-place.ts, PR 404 채점):
 * - 비었거나 그 센터 안: 개최 센터의 주소 · 좌표. 센터 주소를 모르면 null(예전과 같음)
 * - 온라인: 온라인 행사(VirtualLocation)와 적은 글자만. 접속 주소는 자료에 없어 넣지 않는다
 * - 그 밖(바깥 장소 · 어디인지 모름): 적은 이름만. 주소 · 좌표는 자료에 없어 뺀다 — 센터 주소를 붙이면 학부모를 다른 곳으로 보낸다
 * 통합 설명회(center_id 가 null)는 여는 센터를 정할 수 없어 null 이다.
 *
 * @param center 개최 센터(event.center_id 에 해당). 통합 설명회면 null.
 * @param pagePath 설명회가 보이는 페이지 경로(기본 /events/).
 */
export function eventJsonLd(
  event: EventRow,
  center: Center | null,
  site: URL | string | undefined,
  pagePath = '/events/',
): JsonLdNode | null {
  const start = new Date(event.event_at);
  if (!event.title.trim() || Number.isNaN(start.getTime())) return null;
  if (!center) return null;
  const where = event.location?.trim() || null;
  const place = eventPlace(where, center.name);
  const address = postalAddress(center.address);
  if (place === 'center' && !address) return null;
  // 현장과 온라인을 함께 적은 곳("3층 · 온라인 동시")은 여는 방법을 정하지 않는다
  const mode = place === 'online' ? 'Online' : place === 'other' && mentionsOnline(where) ? null : 'Offline';

  return compact({
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    startDate: event.event_at,
    endDate: event.ends_at ?? null,
    eventAttendanceMode: mode && `https://schema.org/${mode}EventAttendanceMode`,
    location: compact({
      '@type': place === 'online' ? 'VirtualLocation' : 'Place',
      name: where ?? centerDisplayName(center),
      address: place === 'center' ? address : null,
      geo: place === 'center' ? geoOf(center) : null,
    }),
    description: shorten(event.body),
    url: absoluteUrl(pagePath, site),
    organizer: compact({
      '@type': 'EducationalOrganization',
      name: centerDisplayName(center),
      url: absoluteUrl(centerPath(center.id), site),
    }),
  });
}

/** 글(posts) 중 JSON-LD 에 쓰는 칸(supabase/posts.sql). */
export interface PostLdInput {
  title: string;
  description: string;
  published_at: string | null;
  updated_at: string | null;
  cover_url: string | null;
}

/**
 * 글 페이지용 BlogPosting(docs/12 "글 SEO"). 작성 주체는 센터(통합 글은 통합 사이트).
 * 발행일이 없으면(임시저장) null — 정적 글 페이지는 발행된 글만 만들므로 보통 생기지 않는다.
 *
 * @param center 센터 글이면 그 센터, 통합 글(입시정보·통합 공지)이면 null
 * @param pagePath 글의 정적 주소(canonical)
 */
export function postJsonLd(
  post: PostLdInput,
  center: Center | null,
  site: URL | string | undefined,
  pagePath: string,
): JsonLdNode | null {
  if (!post.title.trim() || !post.published_at || Number.isNaN(new Date(post.published_at).getTime())) return null;
  const url = absoluteUrl(pagePath, site);
  const author = center
    ? compact({ '@type': 'EducationalOrganization', name: centerDisplayName(center), url: absoluteUrl(centerPath(center.id), site) })
    : siteOrganizationRef(site);
  return compact({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title.length > 110 ? `${post.title.slice(0, 109)}…` : post.title,
    description: shorten(post.description),
    datePublished: post.published_at,
    dateModified: post.updated_at ?? post.published_at,
    image: post.cover_url ? [post.cover_url] : null,
    url,
    mainEntityOfPage: url,
    author,
    publisher: author,
    inLanguage: 'ko-KR',
  });
}

/** U+2028·U+2029: JSON 에서는 문자열 안에 그대로 둘 수 있지만 오래된 JS 파서에서는 줄 끝으로 읽힌다. */
const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g');

/**
 * <script type="application/ld+json"> 안에 넣을 문자열.
 * "</script>" 등으로 태그가 끝나지 않도록 < > & 를 유니코드 이스케이프한다(JSON 으로는 같은 값).
 */
export function serializeJsonLd(data: JsonLdNode | readonly JsonLdNode[]): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(LINE_SEPARATORS, (ch) => `\\u${ch.charCodeAt(0).toString(16)}`);
}
