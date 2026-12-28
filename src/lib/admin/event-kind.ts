/**
 * 설명회 · 간담회 · 행사 가운데 무엇인가를 글자로 고른다(AI 를 부르지 않는다). 자료로 만들기(make-from-read.ts eventKindFrom)와
 * 글 만들기 메모 채우기(editor/memo-fill.ts planEventFill)가 같은 규칙을 쓴다.
 */
import type { EventKind } from '../post-event.ts';

/** 제목에 설명회 · 간담회 가운데 하나만 있으면 그것 → 아니면 글 전체에 하나만 있으면 그것 → 둘 다 있으면 설명회 → 둘 다 없으면 행사 */
export function kindOfText(title: string, all: string): EventKind {
  const one = (s: string): EventKind | 'both' | null => {
    const b = kindMention(s, '설명회');
    const m = kindMention(s, '간담회');
    return b && m ? 'both' : b ? 'briefing' : m ? 'meeting' : null;
  };
  const t = one(title);
  if (t === 'briefing' || t === 'meeting') return t;
  const s = one(all);
  if (s === 'meeting') return 'meeting';
  return s ? 'briefing' : 'other';
}

/** 설명회와 간담회가 둘 다 "한다"는 뜻으로 남는가 — 하나를 골라도 짐작이라 메모 채우기는 노란 칸(종류 짐작)으로 묻는다 */
export function kindUnsure(all: string): boolean {
  return kindMention(all, '설명회') && kindMention(all, '간담회');
}

/**
 * 종류 낱말 바로 뒤가 "는 없습니다 · 를 열지 않습니다 · 는 취소 · 가 아닌"처럼 그 낱말을 두고 하지 않는다고 맺는 꼴일 때만 하지 않는다는 말이다.
 * 낱말에서 떨어진 "빠짐없이 · 늦지 않게 · 남지 않았습니다 · 신청 없이"는 한다는 문장이라 세게 둔다(전체 돌아보기 1221 고치면 좋은 것 2).
 *   낱말 + (은 · 는 · 이 · 가 · 을 · 를 · 도)? + (낱말 하나: 따로 · 일정은 · 이번에 …)? + (없습 · 없음 · 없어 · 없다 · 열/열리/하/갖/진행하/개최하 지 않 · 아닙 · 아닌 · 아니고 · 취소)
 *   또는 낱말 바로 뒤 "없이"(설명회 없이 — "별도 신청 없이"처럼 떨어진 것은 셈).
 *   채점 고정 묶음(make-from.test.ts 21건)만 맞추고, 그 밖의 꼴은 알려진 한계로 둔다(종류는 사람이 바꿀 수 있다).
 */
const KIND_NOT = /^(?:(?:은|는|이|가|을|를|도)?\s*(?:\S{1,4}\s+)?(?:없습|없음|없어|없다|(?:열|열리|하|갖|진행하|개최하)지\s*않|아닙|아닌|아니고|취소)|\s*없이)/;

/**
 * "설명회 대신 간담회 · 설명회 말고 간담회 · 설명회가 아니라 간담회"의 앞 낱말도 세지 않는다(PR #441 채점 3). 이 세 꼴만 본다.
 * 낱말에 바로 붙은 것만: "설명회뿐 아니라 간담회도 · 설명회 말고도"는 둘 다 한다는 말이라 센다.
 */
const KIND_INSTEAD = /^(?:(?:을|를)? *대신(?:에|해|해서|하여)?|(?:은|는|을|를)? *말고|(?:이|가|은|는)? *아니라)(?=[\s,.·)]|$)/;

/** 그 낱말이 "한다"는 뜻으로 한 번이라도 쓰였는가(하지 않는다는 말 · "… 대신" · "지난 …"은 빼고) */
export function kindMention(s: string, word: string): boolean {
  for (let i = s.indexOf(word); i >= 0; i = s.indexOf(word, i + word.length)) {
    const after = s.slice(i + word.length);
    if (KIND_NOT.test(after) || KIND_INSTEAD.test(after) || /지난\s*$/.test(s.slice(Math.max(0, i - 4), i))) continue;
    return true;
  }
  return false;
}
