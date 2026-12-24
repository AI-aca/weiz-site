/**
 * 공지 카드의 대표 사진 위 글자(원장님 결정 2026-12-24): 설명회 · 간담회 · 행사 안내 글과 소식지 — 빌드(PostCard.astro)와 브라우저(client.ts)가 같이 쓴다.
 * - 안내 글: 종류(설명회 / 간담회 / 행사) + 글 제목 + "대상 · 날짜"(짝 일정 값). 짝 일정을 모르면(없음 · 공개 끝남) 종류는 "행사", 작은 줄은 없다.
 * - 소식지: "소식지" + "2027년 1월"(posts.newsletter_month) + 센터 이름. 달 값이 없으면 글 제목을 쓴다(지어내지 않는다).
 * - 그 밖의 글은 null — 사진 위에 아무것도 얹지 않는다.
 * 그림 파일은 만들지 않는다(화면 글자). 모양은 card-event.css.
 */
import { EVENT_KIND_LABEL, eventTargetText, eventWhenText, formatTargetGrades, type PostEvent } from '../../lib/post-event.ts';
import type { PostSummary } from '../../lib/posts.ts';

export interface CardOver {
  kind: string;
  title: string;
  /** 큰 글자가 글 제목인가(운영 DB 글자 — data-db-text 표시). 소식지의 달은 고정 문구다 */
  fromTitle: boolean;
  /** 작은 줄 앞의 대상 학년("중1~중2 ", 프로그램이 만든 글자라 운영 DB 글자 표시를 달지 않는다). 없으면 빈 글 */
  grades: string;
  /** 작은 줄 앞: 대상에 덧붙인 말(안내 글) · 센터 이름(소식지) — 운영 DB 글자 */
  who: string | null;
  /** 작은 줄 뒤: 행사 날짜 "1월 23일(토)"(올해가 아니면 해를 붙임 — 사이트 날짜 표기) */
  day: string | null;
}

/** '2027-01-01' → "2027년 1월". 모양이 다르면 null */
export function newsletterMonthText(month: string | null | undefined): string | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])(-01)?$/.exec(month ?? '');
  return m ? `${m[1]}년 ${Number(m[2])}월` : null;
}

export function cardOver(
  post: Pick<PostSummary, 'type' | 'template' | 'title' | 'newsletter_month'>,
  event: PostEvent | null,
  centerName: string | null,
  now?: number,
): CardOver | null {
  if (post.type !== 'notice') return null;
  if (post.template === 'newsletter') {
    const month = newsletterMonthText(post.newsletter_month);
    return { kind: '소식지', title: month ?? post.title, fromTitle: !month, grades: '', who: centerName, day: null };
  }
  if (post.template !== 'event_notice') return null;
  // 날짜만(시각은 글 화면 · 일정 상자에) — 표기는 eventWhenText 하나를 따른다
  const day = event ? eventWhenText({ event_at: event.event_at, ends_at: null }, now).replace(/ \d{2}:\d{2}$/, '') : '';
  // 대상 글자는 eventTargetText 그대로 — 앞에 학년 범위를 붙인 때만 둘로 나눈다(덧붙인 말이 같은 학년을 이미 적었으면 덧붙인 말만 온다)
  const target = event ? (eventTargetText(event) ?? '') : '';
  const range = event ? formatTargetGrades(event.target_grades) : '';
  const note = event?.target?.trim() ?? '';
  const split = range !== '' && target === [range, note].filter(Boolean).join(' ');
  const grades = split ? (note ? `${range} ` : range) : '';
  return { kind: EVENT_KIND_LABEL[event?.kind ?? 'other'], title: post.title, fromTitle: true, grades, who: target.slice(grades.length) || null, day: day || null };
}
