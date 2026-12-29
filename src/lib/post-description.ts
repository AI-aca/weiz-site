/**
 * 글의 검색 · 공유 · RSS 설명(요약, 비면 본문 앞부분). 방문자 첫 화면 JS 에 들지 않게 posts.ts 와 따로 둔다 —
 * 글 화면은 틀 그리기 조각(post-template.ts)과 함께 나중에 받는다.
 */
import { questionsOf, rosterOf, tableSpans } from './body-table.ts';
import { eventTargetText, eventWhen, plainWhen, type PostEvent } from './post-event.ts';
import type { Post } from './posts.ts';

/**
 * 목록 줄: 본문 해석(post-body.ts BULLET · ORDERED)의 "- " · "* " · "1. " · "1) " 과, 손으로 적는 "· • ① ■ ※ 가." 같은 머리 기호(띄어 쓰지 않은 "-김가짜"도).
 * "**굵게** 문장" · "○○중학교" · "-5도" · "3.5점" 은 목록이 아니다
 */
const LIST_LINE = /^\s*(?:\*\*)?(?:[-*+–—](?=\s|[가-힣])|([·•ㆍ∙‣▪▫■□▶▷►◆◇○●◦※★☆✓✔☑✅👉🔹🔸📌🏆🏅🥇🥈🥉])(?!\1)|[①-⑳]|\d+[.)]\s|\d{1,3}(?:\.(?=[가-힣])|\)(?=\S))|\(\d{1,3}\)|[가나다라마바사아자차카타파하][.)]\s)/u;

/**
 * 정해 두지 않은 머리 기호: 줄 맨 앞이 글자 · 숫자가 아닌 기호 + 띄어쓰기("▲ ", "→ ", "⭐ ", "㉠ ", "❶ ")면 목록 줄로 본다. 글자처럼 생긴 머리 "(가)" · "ㅇ" 도.
 * 따옴표 · 괄호 · 말줄임으로 시작하는 문장과 소제목(#) · 접는 명단 여는 줄(:::) 은 아니다
 */
const MARK_LINE = /^\s*(?:\*\*)?((?![#"'“”‘’「『《〈<([{【…]|:::)[^\p{L}\p{Nd}\s]+(?=\s)|\([가나다라마바사아자차카타파하]\)|[ㄱ-ㅎ](?=\s))/u;

/** 문장으로 끝나는 줄("△ ABC 를 그립니다", "☎ 번호로 전화 주세요") — "▲ 김가짜 98점" 은 아니다 */
const SENTENCE_END = /\s\S.*(?:니다|니까|세요|[해어아여예에까지네군]요|죠|[한된인은는]다|[이있없했었았였겠]다)[.!?…~]*(?:\*\*)?\s*$/;

/** 반 이름으로 시작하는 문장("(가)반은 3시에 시작합니다") — "(가)반 김가짜 98점" 처럼 문장이 아니면 목록 줄이다 */
const CLASS_NAME = /^\s*(?:\*\*)?\([가-하]\)반/;

/** 머리 기호. 차례를 매기는 글자("(가)" · "ㄱ" · "㉠" · "⑴" · "❶")는 줄마다 달라도 한 기호로 본다 */
function markOf(line: string | undefined): string | null {
  const mark = MARK_LINE.exec(line ?? '')?.[1];
  if (!mark || (CLASS_NAME.test(line ?? '') && SENTENCE_END.test(line ?? ''))) return null;
  return /[\p{L}\p{N}\u3200-\u32ff]/u.test(mark) ? '차례' : mark;
}

/**
 * 머리 기호로 시작하는 줄이 목록인가: 문장이 아니면 한 줄뿐이어도 목록. 문장이면 글 전체에 같은 기호의 줄이 또 있거나(사이에 다른 줄이 끼어도),
 * 바로 붙은 위아래 줄이 목록 줄 · 다른 머리 기호 줄("⭐ … / 🌟 …")일 때만. 빈 줄로 떨어진 다른 기호 문장은 문장 둘로 본다.
 * 기호를 앞에 단 보통 문장까지 설명에서 빠지던 것을 고쳤다(PR 434 채점)
 */
function markedList(lines: readonly string[], i: number): boolean {
  const mark = markOf(lines[i]);
  if (!mark) return false;
  if (!SENTENCE_END.test(lines[i])) return true;
  const beside = [lines[i - 1] ?? '', lines[i + 1] ?? ''];
  return lines.some((line, at) => at !== i && markOf(line) === mark) || beside.some((line) => LIST_LINE.test(line) || markOf(line) !== null);
}

/**
 * 표와 목록 줄을 뺀 줄들. 설명(검색 · 공유 · RSS · 검색용 자료)에는 문장만 쓴다 — 학생 이름은 거의 표와 목록에 적히는데,
 * 머리 글자나 이름 꼴을 하나씩 맞혀 빼는 방법은 새는 꼴이 끝없이 나왔다(PR 404 · 413 · 427 채점).
 * | 가 든 줄은 나눔 줄이 빠져 표로 그려지지 않는 줄까지 모두 뺀다. 접는 명단(::: 명단: 제목)은 제목만 남긴다.
 */
function proseLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const title = new Map<number, string>();
  for (const sp of tableSpans(lines)) {
    const roster = rosterOf(lines, sp);
    if (roster) title.set(sp.head - 1, roster.title).set(sp.end + 1, '');
    // 접는 문항표의 제목("전체 25문항 보기")은 누르는 말이라 설명에 쓰지 않는다
    else if (questionsOf(lines, sp)) title.set(sp.head - 1, '').set(sp.end + 1, '');
  }
  let inList = false;
  return lines.flatMap((line, i) => {
    const kept = title.get(i);
    if (kept !== undefined) return [kept];
    // 목록 줄 바로 아래 들여 쓴 줄은 그 항목이 이어진 것
    inList = LIST_LINE.test(line) || markedList(lines, i) || (inList && /^\s+\S/.test(line));
    return inList || line.includes('|') ? [] : [line];
  });
}

/** 본문(제한된 마크다운)의 문장을 평범한 글자 한 줄로: 표 · 목록 · 이미지 줄과 기호를 빼고 링크는 글자만 남긴다. */
export function plainText(body: string): string {
  return proseLines(body)
    .filter((line) => !/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line) && !/^\s*\[이미지\s*\d+\]\s*$/.test(line))
    .map((line) => line.replace(/^\s*#{1,3}\s+/, ''))
    .join(' ')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** 일정 칸의 값: "일시 … · 장소 … · 대상 …" — 적힌 것만 */
function eventLine(e: PostEvent): string {
  return [['일시', plainWhen(eventWhen(e))], ['장소', e.location?.trim()], ['대상', eventTargetText(e)]].flatMap(([k, v]) => (v ? [`${k} ${v}`] : [])).join(' · ');
}

/** 목록·검색 설명: 요약, 비면 짝 일정의 일시 · 장소 · 대상, 그것도 없으면 본문 앞부분(문장만). 요약을 여러 줄로 적었으면 그 안의 표 · 목록 줄도 뺀다. */
export function postDescription(post: Pick<Post, 'summary' | 'body'> & { event?: PostEvent | null }, n = 120): string {
  const own = post.summary?.trim() ?? '';
  const summary = (own.includes('\n') ? proseLines(own).join(' ') : own).replace(/\s+/g, ' ').trim();
  return cut(summary || (post.event ? eventLine(post.event) : '') || plainText(post.body), n);
}
