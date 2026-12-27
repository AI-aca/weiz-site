/**
 * 공개 버튼 자동 검사의 "사람 이름으로 보이는 낱말" 줄(최종 점검 2부 꼭 고칠 것 1 — docs/08 "자동 검사 · 사람 이름").
 *
 * 이름 찾기 규칙은 새로 만들지 않는다. 글 만들기 AI 칸 · 자료로 만들기 메모가 보내기 전에 쓰는 것과 같은 함수
 * (../ai-guard.ts maskInput — ai-write.ts maskMemo 가 부르는 것, 서버 함수는 _shared 복사본)를 칸마다 돌린다:
 *   확실(이름 + 호칭, "박서연 학생이")  → maskInput 의 names
 *   의심(직함 뒤 · 띄어 쓴 이름 · "서연이가" 꼴) → maskInput 의 suspects
 *   늘어선 이름(참가자 · 명단 줄, 이름 열 — 호칭이 없어 위 둘이 못 찾는 것) → ./name-list.ts listNames(PR 380 채점). 내신 우수자 본문은 honorHits 가 막는 줄을 빼고 rowNames(점수 · 상 · 학교와 나란히 적은 낱말, 합격자 표)만 묻는다(PR 427 채점).
 *   이름으로 정해진 낱말(물음에 "이름입니다" · 답하지 않아 가림 · [고치러 가기]) → 앞뒤에 무엇이 붙었든 들어 있으면(./name-known.ts, PR 380 재채점)
 * 모두 같은 줄로 묻는다(공개하는 글이라 확실한 이름도 막고 사람이 고치게 한다).
 *
 * 빼는 것:
 *   - 가린 이름 꼴: 명단 꼴(김O현 — ../roster-rules.ts isMaskedName)과 이름 찾기의 가린 꼴(김○현 · 김*현 … — ../ai-guard.ts isMaskedPersonName,
 *     가린 글자 목록은 docs/07 "가운데를 가린 이름"과 같은 MASK_CH 한 곳). 내신 우수자 글은 원장님 결정(2026-12-14)으로 가린 이름을 보인다.
 *     가린 꼴은 실제 이름이 드러나지 않으므로 어느 글에서도 묻지 않는다. 가리지 않은 온 이름은 묻는다.
 *   - 접는 명단(::: 명단 … :::) 표의 이름 칸: 명단 이름은 자동 검사 roster_name 한 곳에서만 본다(review-warnings.ts visibleBody 와 같은 판정).
 *     "김민현 학생" · "서연이가"처럼 호칭 · 조사를 붙여 적어도 roster_name 이 줄 자리만으로 막고, 이 줄(person_name)의 낱말 · 문장에는 나오지 않는다.
 *   - "이름이 아닙니다"로 답한 낱말(notNames — 그 글에서 다시 묻지 않는다, publish-check.ts NotNameStore).
 *   - 같은 낱말은 한 번만(처음 나온 칸 · 문장).
 * 내신 우수자 글의 본문 명단 같은 줄(표 줄 · 점수로 끝나는 줄)은 여기서 묻지 않는다 — publish-check.ts honorHits 가 가린 꼴이 아니면 막는다
 *   ([이름이 아닙니다] 한 번으로 실명이 지나가지 않게 · 그 낱말이 post_sources 로 가지 않게, PR #266 채점 권고 1).
 *   - 공휴일 이름(../holidays.ts — 소식지가 공휴일 자료에서 복사하는 공식 이름 "부처님 오신 날"의 "부처")은 그 글자 자리를 빈칸으로 두고 본다.
 * 이 모듈은 검사 모듈(ai-guard)을 가져오므로 publish-check.ts 가 import() 로 늦게 받는다(확인 대기 화면 첫 그림을 늦추지 않게).
 */
import { isMaskedPersonName, maskInput } from '../ai-guard.ts';
import { isMaskedName } from '../roster-rules.ts';
import { HOLIDAYS } from '../holidays.ts';
import { stripHidden } from '../text-guard.ts';
import { splitTableRow, tableSpans } from '../body-table.ts';
import { askKey } from './ai-write.ts';
import { LIST_WHY, listNames, rowNames } from './name-list.ts';
import { knownNamesIn } from './name-known.ts';
import { honorBlockedRows, sentenceAt, type CheckField, type CheckHit } from './publish-check.ts';

/** 공식 공휴일 이름(긴 것 먼저) */
const HOLIDAY_NAMES = [...new Set(HOLIDAYS.map((x) => x.name))].sort((a, b) => b.length - a.length);
/** 공휴일 이름 자리를 같은 길이 빈칸으로(자리는 그대로 — 문장은 원래 글에서 찾는다) */
const blankHolidays = (t: string): string => HOLIDAY_NAMES.reduce((x, n) => (x.includes(n) ? x.split(n).join(' '.repeat(n.length)) : x), t);

const ROSTER_OPEN_LINE = /^:::\s*명단(\s+펼침)?\s*:\s*\S/;
const ROSTER_CLOSE_LINE = /^:::$/;
/**
 * 접는 명단 표의 이름 칸(첫 칸) 글자를 같은 길이 빈칸으로(줄 바꿈 · 나머지 칸은 그대로). 명단 판정은 본문 해석(post-body.ts roster)과 같다
 * (여는 줄 바로 아래 2~4칸 표 + 표 바로 아래 닫는 줄 — publish-check.ts rosterHits 가 보는 명단과 같은 범위).
 */
export function blankRosterNames(text: string): string {
  const lines = text.split('\n');
  for (const sp of tableSpans(lines)) {
    if (!ROSTER_OPEN_LINE.test((lines[sp.head - 1] ?? '').trim()) || !ROSTER_CLOSE_LINE.test((lines[sp.end + 1] ?? '').trim())) continue;
    // 칸 수가 2~4 가 아니면 본문 해석(post-body.ts)이 보통 표로 그리고 roster_name 도 보지 않으므로 비우지 않는다
    const columns = splitTableRow(lines[sp.head]).length;
    if (columns < 2 || columns > 4) continue;
    for (let i = sp.head + 2; i <= sp.end; i += 1) lines[i] = lines[i].replace(/^(\s*\|?)((?:\\\||[^|])*)/, (_m, lead: string, cell: string) => lead + ' '.repeat(cell.length));
  }
  return lines.join('\n');
}

/** 확실(이름 + 호칭) 줄의 이유 */
export const SURE_NAME_WHY = '호칭(학생 · 군 · 어린이 …) 앞에 온 사람 이름입니다.';

/** 자료로 만들기 · 이 화면에서 이름으로 정해진 낱말이 다시 나온 줄의 이유 */
export const KNOWN_WHY = '앞에서 이름으로 가린 낱말입니다.';

/** 이름으로 정해진 낱말(words)과 다시 연 글에서 읽은 맞춰 보기용 값(keys — ./name-known.ts) */
export interface KnownNames { words: readonly string[]; keys: readonly string[] }

/** 낱말 → 글에서 찾는 식(글자 사이 빈칸 하나까지 — "김 지우" = 김지우) */
export function wordPattern(key: string): RegExp {
  return new RegExp([...key].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s?'), 'u');
}

/** 내신 우수자 본문: honorHits 가 이름으로 이미 막은 줄은 빼고, 점수 · 상 · 학교와 나란히 적은 낱말 · 합격자 표의 칸만 묻는다 */
function honorAsks(text: string): string[] {
  const blocked = honorBlockedRows(text);
  return rowNames(text).filter((w) => !blocked.some((s) => s.includes(w)));
}

/** 칸마다 사람 이름으로 보이는 낱말(낱말마다 한 줄, 처음 나온 칸 · 문장). notNames = "이름이 아닙니다"로 답한 낱말 */
export function personNameHits(fields: readonly CheckField[], notNames: Iterable<string> = [], known: KnownNames = { words: [], keys: [] }): CheckHit[] {
  const no = new Set([...notNames].map(askKey));
  const seen = new Set<string>();
  const out: CheckHit[] = [];
  // 이름으로 정해진 글자열은 낱말 경계 · 칸 종류를 보지 않고 들어 있기만 하면 막는다(PR 380 재채점). 규칙이 찾는 낱말보다 먼저
  for (const { label, text: raw } of fields) {
    if (!raw) continue;
    const text = stripHidden(raw).normalize('NFC');
    for (const key of knownNamesIn(text, known.words, known.keys)) {
      if (seen.has(key) || no.has(key)) continue;
      seen.add(key);
      const m = wordPattern(key).exec(text);
      out.push({ kind: 'person_name', field: label, sentence: m ? sentenceAt(text, m.index, m[0].length) : '', match: key, why: KNOWN_WHY });
    }
  }
  for (const { label, text: raw, honor } of fields) {
    if (!raw) continue;
    // 명단 이름 칸은 비우고 본다(roster_name 이 따로 막는다 — 이름 글자가 이 줄에 새지 않게). 자리는 그대로라 문장도 이 글에서 찾는다
    const text = blankRosterNames(stripHidden(raw));
    const r = maskInput(blankHolidays(text), { notNames: [...no] });
    const words: { word: string; why: string; at?: { index: number; end: number } }[] = [...r.names.map((word) => ({ word, why: SURE_NAME_WHY })), ...r.suspects.map((s) => ({ word: s.text, why: s.why, at: s })), ...(honor ? honorAsks(text) : listNames(blankHolidays(text))).map((word) => ({ word, why: LIST_WHY }))];
    for (const w of words) {
      const key = askKey(w.word);
      if (key.length < 2 || seen.has(key) || no.has(key) || isMaskedName(key) || isMaskedPersonName(key)) continue;
      seen.add(key);
      // 문장은 원래 글에서 찾는다. 못 찾으면(숫자 · 기호가 낀 꼴 — "외 12명") 의심 자리의 가린 뒤 글에서(가린 이름은 [이름]으로)
      const m = wordPattern(key).exec(text);
      const sentence = m ? sentenceAt(text, m.index, m[0].length) : w.at ? sentenceAt(r.text, w.at.index, w.at.end - w.at.index).replace(/\[학생\]/g, '[이름]') : '';
      out.push({ kind: 'person_name', field: label, sentence, match: key, why: w.why });
    }
  }
  return out;
}
