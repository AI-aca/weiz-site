/**
 * 공지 · 입시정보 카드의 대표 사진 위 글자(원장님 결정 2026-12-24 · 12-25: 종류와 상관없이 모두 주제) — 빌드(PostCard.astro)와 브라우저(client.ts)가 같이 쓴다.
 * - 안내 글: 종류(설명회 / 간담회 / 행사) + 글 제목 + "대상 · 날짜"(짝 일정 값). 짝 일정을 모르면(없음 · 공개 끝남) 종류는 "행사", 작은 줄은 없다.
 * - 소식지 · 개강반 · 일반 공지 · 틀 없는 공지 · 입시정보: 종류(카드 아래 알약과 같은 말) + 글 제목. 작은 줄은 없다.
 * - 센터 이야기는 null — 사진 위에 아무것도 얹지 않는다. 사진 대신 표 미리보기를 보이는 입시정보 카드도 부르는 쪽이 얹지 않는다.
 * - "사진 위에 제목 얹지 않기"를 켠 글(원장님 결정 2026-12-25, cover_plain): 종류만 남기고 주제 · 작은 줄 · 덮개를 뺀다(plain).
 * 그림 파일은 만들지 않는다(화면 글자). 모양은 card-over.css.
 */
import { EVENT_KIND_LABEL, eventTargetText, eventWhenText, formatTargetGrades, type PostEvent } from '../../lib/post-event.ts';
import { cardLabel, type PostSummary } from '../../lib/posts.ts';

export interface CardOver {
  kind: string;
  title: string;
  /** 작은 줄 앞의 대상 학년("중1~중2 ", 프로그램이 만든 글자라 운영 DB 글자 표시를 달지 않는다). 없으면 빈 글 */
  grades: string;
  /** 작은 줄 앞: 대상에 덧붙인 말 — 운영 DB 글자 */
  who: string | null;
  /** 작은 줄 뒤: 행사 날짜 "1월 23일(토)"(올해가 아니면 해를 붙임 — 사이트 날짜 표기) */
  day: string | null;
  /** 종류만 보인다(주제 · 작은 줄 · 덮개 없음). 켠 글에만 있다 */
  plain?: true;
}

/** 끝의 한 글자 낱말("… 새 반"의 "반")은 앞 낱말과 붙여 둔다 — 둘째 줄에 한 글자만 떨어지지 않게(text-wrap: balance 는 원장님이 확정한 간담회 카드의 줄바꿈까지 바꾼다) */
const keepLast = (title: string): string => title.replace(/ (\S)$/, '\u00a0$1');

export function cardOver(
  post: Pick<PostSummary, 'type' | 'category' | 'template' | 'title' | 'cover_plain'>,
  event: PostEvent | null,
  now?: number,
): CardOver | null {
  if (post.type === 'story') return null;
  if (post.cover_plain) {
    const kind = post.template === 'event_notice' ? EVENT_KIND_LABEL[event?.kind ?? 'other'] : (cardLabel(post) ?? '');
    return { kind, title: '', grades: '', who: null, day: null, plain: true };
  }
  if (post.template !== 'event_notice') return { kind: cardLabel(post) ?? '', title: keepLast(post.title), grades: '', who: null, day: null };
  // 날짜만(시각은 글 화면 · 일정 상자에) — 표기는 eventWhenText 하나를 따른다
  const day = event ? eventWhenText({ event_at: event.event_at, ends_at: null }, now).replace(/ \d{2}:\d{2}$/, '') : '';
  // 대상 글자는 eventTargetText 그대로 — 앞에 학년 범위를 붙인 때만 둘로 나눈다(덧붙인 말이 같은 학년을 이미 적었으면 덧붙인 말만 온다)
  const target = event ? (eventTargetText(event) ?? '') : '';
  const range = event ? formatTargetGrades(event.target_grades) : '';
  const note = event?.target?.trim() ?? '';
  const split = range !== '' && target === [range, note].filter(Boolean).join(' ');
  const grades = split ? (note ? `${range} ` : range) : '';
  return { kind: EVENT_KIND_LABEL[event?.kind ?? 'other'], title: keepLast(post.title), grades, who: target.slice(grades.length) || null, day: day || null };
}
