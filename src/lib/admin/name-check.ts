/**
 * 공개 버튼 자동 검사의 "사람 이름으로 보이는 낱말" 줄(최종 점검 2부 꼭 고칠 것 1 — docs/08 "자동 검사 · 사람 이름").
 *
 * 이름 찾기 규칙은 새로 만들지 않는다. 글 만들기 AI 칸 · 자료로 만들기 메모가 보내기 전에 쓰는 것과 같은 함수
 * (../ai-guard.ts maskInput — ai-write.ts maskMemo 가 부르는 것, 서버 함수는 _shared 복사본)를 칸마다 돌린다:
 *   확실(이름 + 호칭, "박서연 학생이")  → maskInput 의 names
 *   의심(직함 뒤 · 띄어 쓴 이름 · "서연이가" 꼴) → maskInput 의 suspects
 * 둘 다 같은 줄로 묻는다(공개하는 글이라 확실한 이름도 막고 사람이 고치게 한다).
 *
 * 빼는 것:
 *   - 가린 이름 꼴: 명단 꼴(김O현 — ../roster-rules.ts isMaskedName)과 이름 찾기의 가린 꼴(김○현 · 김*현 … — ../ai-guard.ts isMaskedPersonName,
 *     가린 글자 목록은 docs/07 "가운데를 가린 이름"과 같은 MASK_CH 한 곳). 내신 우수자 글은 원장님 결정(2026-12-14)으로 가린 이름을 보인다.
 *     가린 꼴은 실제 이름이 드러나지 않으므로 어느 글에서도 묻지 않는다. 가리지 않은 온 이름은 묻는다.
 *   - "이름이 아닙니다"로 답한 낱말(notNames — 그 글에서 다시 묻지 않는다, publish-check.ts NotNameStore).
 *   - 같은 낱말은 한 번만(처음 나온 칸 · 문장).
 *   - 공휴일 이름(../holidays.ts — 소식지가 공휴일 자료에서 복사하는 공식 이름 "부처님 오신 날"의 "부처")은 그 글자 자리를 빈칸으로 두고 본다.
 * 이 모듈은 검사 모듈(ai-guard)을 가져오므로 publish-check.ts 가 import() 로 늦게 받는다(확인 대기 화면 첫 그림을 늦추지 않게).
 */
import { isMaskedPersonName, maskInput } from '../ai-guard.ts';
import { isMaskedName } from '../roster-rules.ts';
import { HOLIDAYS } from '../holidays.ts';
import { stripHidden } from '../text-guard.ts';
import { askKey } from './ai-write.ts';
import { sentenceAt, type CheckField, type CheckHit } from './publish-check.ts';

/** 공식 공휴일 이름(긴 것 먼저) */
const HOLIDAY_NAMES = [...new Set(HOLIDAYS.map((x) => x.name))].sort((a, b) => b.length - a.length);
/** 공휴일 이름 자리를 같은 길이 빈칸으로(자리는 그대로 — 문장은 원래 글에서 찾는다) */
const blankHolidays = (t: string): string => HOLIDAY_NAMES.reduce((x, n) => (x.includes(n) ? x.split(n).join(' '.repeat(n.length)) : x), t);

/** 확실(이름 + 호칭) 줄의 이유 */
export const SURE_NAME_WHY = '호칭(학생 · 군 · 어린이 …) 앞에 온 사람 이름입니다.';

/** 낱말 → 글에서 찾는 식(글자 사이 빈칸 하나까지 — "김 지우" = 김지우) */
export function wordPattern(key: string): RegExp {
  return new RegExp([...key].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s?'), 'u');
}

/** 칸마다 사람 이름으로 보이는 낱말(낱말마다 한 줄, 처음 나온 칸 · 문장). notNames = "이름이 아닙니다"로 답한 낱말 */
export function personNameHits(fields: readonly CheckField[], notNames: Iterable<string> = []): CheckHit[] {
  const no = new Set([...notNames].map(askKey));
  const seen = new Set<string>();
  const out: CheckHit[] = [];
  for (const { label, text: raw } of fields) {
    if (!raw) continue;
    const text = stripHidden(raw);
    const r = maskInput(blankHolidays(text), { notNames: [...no] });
    const words: { word: string; why: string; at?: { index: number; end: number } }[] = [...r.names.map((word) => ({ word, why: SURE_NAME_WHY })), ...r.suspects.map((s) => ({ word: s.text, why: s.why, at: s }))];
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
