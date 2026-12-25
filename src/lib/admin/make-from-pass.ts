/**
 * 자료로 만들기 → 글 만들기 화면의 AI(수업 살펴보기 · 학습노트 · 센터 이모저모 · 통합 입시정보)로 넘기기
 * (원장님 요구 2026-12-22 "모든 작성글은 … 업로드를 하면 AI가 알아서 분석해서 알아서 예쁘게 올려주는 형태").
 *
 *   글자: 읽은 자료 글(가린 뒤 — 보낸 그대로) → 그 화면의 [AI 에게 전할 말](메모). 입시정보는 [참고할 글]. 상한을 넘으면 잘랐다고 알린다.
 *     자료 글이 없으면(PDF · 사진만) AI 가 읽어 정리한 제목 · 요점 · 문단(검사를 통과한 것만 — composeText).
 *   사진: 넣은 사진 · 캡처 · 문서 속 그림 → 그 화면 사진 칸 위 "사진 후보"(write.ts docPhotoBox). 고른 장만 장마다 얼굴 가리기를 거쳐 올라간다
 *     (photos.addFiles mask — 가리기 화면을 닫으면 그 장은 올리지 않는다. 건너뛰는 길 없음).
 *   필수 한 줄: 수업 살펴보기 "어떤 수업이었나요?"는 자료에서 채운다(검사를 통과한 AI 제목, 없으면 자료 첫 줄 — 한 줄 · 60자 안 · 가린 자리 없음일 때만,
 *     최종 걸어 보기 1222 E3). 못 채우면 · 학습노트 "좋은 점"은 넘겨받은 화면 맨 위 안내가 "AI 가 채우지 않으니 직접 넣어 주세요"라고 한 번 말한다.
 *   입시정보: 분류(자료 낱말) · 어떤 내용(AI 제목) · 일정(읽은 날짜 줄) · 요점(읽은 요점)을 칸에 넣고, 학교 칸은 비운다(읽은 학교 목록이 없다).
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수(node --test: __tests__/make-from-pass.test.ts).
 */
import { ADMISSION_INFO_LIMITS, FACT_LINE_MAX } from '../post-template.ts';
import { ADMISSION_CATEGORIES } from '../posts.ts';
import { AI_INPUT_LIMITS } from '../ai-guard.ts';
import { cutText } from './text-decode.ts';
import { composeText, type MfExtracted } from './make-from-read.ts';

/** 입시정보 [참고할 글] 상한(editor/admission-fields.ts ADM_REFERENCE_MAX 와 같다 — 시험이 맞춰 본다) */
export const PASS_REFERENCE_MAX = 2500;
/** 메모 상한(글 만들기 AI 메모 — ai-guard.ts AI_INPUT_LIMITS.memo) */
export const PASS_MEMO_MAX = AI_INPUT_LIMITS.memo;

const n = (v: number) => v.toLocaleString('en-US');

/** 넘긴 글의 바탕: src 자료의 글자 · ai AI 가 읽고 정리한 글 · both 둘 다(정리한 글이 앞) · '' 없음 */
export type PassFrom = '' | 'src' | 'ai' | 'both';

export const PASS_TEXT = {
  /** 관문 상자: 넘어가는 것 */
  gatePassAi: 'AI 가 자료를 읽고 정리한 글은 그 화면의 [AI 에게 전할 말]로, 넣은 사진 · 문서 속 그림은 사진 후보로 넘어갑니다. 사진은 고른 장마다 얼굴 가리기를 거쳐 올라갑니다.',
  gatePassBoth: 'AI 가 자료를 읽고 정리한 글과 자료의 글자는 그 화면의 [AI 에게 전할 말]로, 넣은 사진 · 문서 속 그림은 사진 후보로 넘어갑니다. 사진은 고른 장마다 얼굴 가리기를 거쳐 올라갑니다.',
  gatePass: '자료의 글자는 그 화면의 [AI 에게 전할 말]로, 넣은 사진 · 문서 속 그림은 사진 후보로 넘어갑니다. 사진은 고른 장마다 얼굴 가리기를 거쳐 올라갑니다.',
  /** 넘겨받은 글 만들기 화면 맨 위 */
  note: (pics: number, text: boolean | PassFrom = true) => `${text === 'ai' ? 'AI 가 자료를 읽고 정리한 글을 [AI 에게 전할 말]에 넣었습니다. 자료에 적힌 그대로가 아니니 맞는지 확인해 주세요.' : text === 'both' ? 'AI 가 자료를 읽고 정리한 글(앞)과 자료의 글자(뒤)를 [AI 에게 전할 말]에 넣었습니다. 정리한 글은 자료에 적힌 그대로가 아니니 맞는지 확인해 주세요.' : text ? '자료로 만들기에서 가져온 글자를 [AI 에게 전할 말]에 넣었습니다.' : '자료에서 가져온 글자는 없습니다. 어떤 내용인지 [AI 에게 전할 말]에 적어 주세요.'}${pics ? ` 사진 후보 ${pics}장은 사진 칸 위에서 고르면 장마다 얼굴 가리기를 거쳐 올라갑니다.` : ''}`,
  noteAdmission: '자료로 만들기에서 읽은 분류 · 어떤 내용 · 일정 · 요점을 칸에 넣고, 자료 글은 [참고할 글]에 넣었습니다. 맞는지 확인해 주세요.',
  noteAdmissionAi: (both: boolean) => `자료로 만들기에서 읽은 분류 · 어떤 내용 · 일정 · 요점을 칸에 넣고, [참고할 글]에는 AI 가 자료를 읽고 정리한 글${both ? '(앞)과 자료의 글자(뒤)를' : '을'} 넣었습니다. 정리한 글은 자료에 적힌 그대로가 아니니 맞는지 확인해 주세요.`,
  noteAdmissionNone: '자료로 만들기에서 읽은 분류 · 어떤 내용 · 일정 · 요점을 칸에 넣었습니다. [참고할 글]에 넣을 글은 찾지 못했습니다. 맞는지 확인해 주세요.',
  /** 검사에 걸려 AI 문장을 뺐다 · AI 가 읽은 PDF 에서 넣을 글이 나오지 않았다 */
  aiPartial: 'AI 가 정리한 문장은 검사에 걸려 넣지 않고 표 · 날짜만 넣었습니다.',
  aiEmpty: 'AI 가 PDF 에서 넣을 글을 찾지 못했습니다. PDF 의 내용은 직접 적어 주세요.',
  memoCut: (chars: number, max: number) => `가져온 글 ${n(chars)}자 가운데 앞 ${n(max)}자만 넣었습니다(이 칸은 ${n(max)}자까지). 필요한 부분만 남겨 고쳐 주세요.`,
  /** 수업 살펴보기 필수 한 줄을 자료에서 채웠을 때 · 못 채웠을 때, 학습노트 필수 한 줄(AI 가 채우지 않음) */
  lessonFilled: '"어떤 수업이었나요?" 칸은 자료에서 채웠습니다. 맞는지 확인해 주세요.',
  lessonAsk: '"어떤 수업이었나요?" 한 줄은 AI 가 채우지 않습니다. [다음]을 누르기 전에 직접 넣어 주세요.',
  strengthAsk: '"이 노트의 좋은 점은 무엇인가요?" 한 줄은 AI 가 채우지 않습니다. [다음]을 누르기 전에 직접 넣어 주세요.',
} as const;

/** 가린 자리(전화 · 이메일 · 주민번호 · 이름)가 든 줄은 방문자에게 보일 칸에 넣지 않는다 */
const MASKED_RE = /\[(?:전화번호|이메일|주민번호|이름)\]/;

/**
 * 수업 살펴보기 "어떤 수업이었나요?" 한 줄을 사람이 넣은 자료 글(가린 뒤)의 첫 줄에서(목록 기호 · 제목 # 을 뗌).
 * AI 제목은 쓰지 않는다 — AI 가 제안한 다른 종류 글의 제목이라 수업 이름이 아닐 수 있다(PR #321 채점 D2).
 * 한 줄 · FACT_LINE_MAX 자 안 · 가린 자리가 없을 때만 — 자르지 않는다(뜻이 바뀌지 않게). 못 찾으면 '' (화면이 직접 넣으라고 한 번 알림).
 * 첫 줄이 수업 이름 꼴일 때만 쓴다(lessonNameLike — PR #321 재채점 D2: "안녕하세요, 이번 주 수업 사진 보내 드립니다."가 방문자 상자까지 갔다).
 */
export function lessonFrom(src: string): string {
  const first = src.split('\n').filter((l) => !/^\s*== .+ ==\s*$/.test(l)).map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)]|#{1,6})\s+/, '').trim()).find(Boolean) ?? '';
  const t = first.replace(/\s+/g, ' ').trim();
  return t && [...t].length <= FACT_LINE_MAX && !MASKED_RE.test(t) && lessonNameLike(t) ? t : '';
}

/** 수업 이름으로 볼 줄의 최대 글자 수(그보다 길면 문장으로 본다) */
export const LESSON_NAME_MAX = 40;
/** 인사 · 부탁 · 전하는 말 낱말(수업 이름에는 나오지 않는 말) */
const GREETING_RE = /안녕|반갑|감사|고맙|수고|부탁|드립니다|드려요|드릴게|드릴께|보내\s?드|알려\s?드|전해\s?드|공유/;
/** 문장 끝: 마침표 · 물음표 · 느낌표 · 말줄임, 또는 "~다 · ~요 · ~죠 · ~까 · ~네"로 끝남 */
const SENTENCE_END_RE = /(?:[.!?。…~]|다|요|죠|까|네)\s*$/;

/**
 * 날짜 · 주차 · 요일 · 때를 가리키는 말과 "수업 · 사진" 같은 두루 쓰는 말. 이것들을 다 떼면 남는 것이 없는 줄("12월 3주차 수업",
 * "이번 주 수업 사진", "2026.12.21(월) 수업")은 때만 말하므로 수업 이름이 아니다(PR #323 채점 D2 −1). 낱말 사이 · 붙은 토씨(의 · 및)도 뗀다.
 */
const WHEN_ONLY_RES: readonly RegExp[] = [
  /\[[^\]]*\]/g,
  /\d{2,4}\s*[./-]\s*\d{1,2}(?:\s*[./-]\s*\d{1,2})?\.?/g,
  /\d{1,2}\s*[./]\s*\d{1,2}\.?/g,
  /\d{2,4}\s*년/g,
  /\d{1,2}\s*월/g,
  /\d{1,2}\s*일/g,
  /제?\s*\d+\s*(?:번째|째)?\s*주\s*차?/g,
  /(?:이번|지난|다음|저번|금|첫|둘째|셋째|넷째|다섯째|마지막)\s*주(?:간|차)?/g,
  /[월화수목금토일]요일/g,
  /\(\s*[월화수목금토일]\s*\)/g,
  /주간|오늘|어제|내일|금일|오전|오후/g,
  /\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?/g,
  /수업|사진|소식|활동|기록|모습|현장|영상|일지/g,
  /[의및]/g,
];

/** 때 · 두루 쓰는 말만 있는 줄인지(lessonNameLike 가 수업 이름에서 뺀다) */
export function whenOnly(line: string): boolean {
  let t = line;
  for (const re of WHEN_ONLY_RES) t = t.replace(re, ' ');
  return t.replace(/[\s\p{P}\p{S}]/gu, '') === '';
}

/**
 * 수업 이름 꼴인지: 짧고(LESSON_NAME_MAX 자 안) · 인사 · 부탁 말이 없고 · 문장 끝이 아니고 · 때만 말하는 줄이 아닌 것(whenOnly).
 * 알려진 한계(일부러 단순하게 둠): 끝말 없는 짧은 안내("이번 주 수업 사진")는 걸러내지 못하고, "~다"로 끝나는 수업 이름("물질은 변한다")은 비운다.
 */
export function lessonNameLike(line: string): boolean {
  const t = line.trim();
  return t !== '' && [...t].length <= LESSON_NAME_MAX && !GREETING_RE.test(t) && !SENTENCE_END_RE.test(t) && !whenOnly(t);
}

/** 넘길 자료 글: 보낸 자료 글(가린 뒤), 없으면 AI 가 정리한 글(검사 통과분) */
export function passSource(x: MfExtracted | null, sent: string, passed: boolean): string {
  if (sent.trim()) return sent.trim();
  if (!x) return '';
  const t = composeText(x, passed, { dates: true });
  return [t.title, t.summary, t.body].map((s) => s.trim()).filter(Boolean).join('\n\n');
}

/** 칸 상한에 맞춰 자르고, 잘랐으면 알림 한 줄 */
export function passCut(text: string, max: number, over = 0): { text: string; note: string } {
  const c = cutText(text, max);
  return { text: c.text, note: c.cut ? PASS_TEXT.memoCut(c.length + over, max) : '' };
}

/**
 * 읽은 뒤 넘길 글: 자료의 글자(src) + PDF 를 이 기기에서 다 읽지 못했으면 AI 가 정리한 글(앞에 — 칸이 짧아 뒤가 잘려도 남게). 글자가 없으면 정리한 글만.
 * from 은 잘린 뒤에 실제로 남은 것이다 — 화면 안내(PASS_TEXT.note · noteAdmission)가 넣지 않은 것을 넣었다고 말하지 않게(PR 391 채점).
 */
export function passParts(x: MfExtracted | null, src: string, o: { passed: boolean; pdf: boolean; max: number; over?: number }): { text: string; from: PassFrom; notes: string[] } {
  const own = src.trim();
  const ai = o.pdf || !own ? passSource(x, '', o.passed) : '';
  const c = passCut([ai, own].filter(Boolean).join('\n\n'), o.max, o.over);
  const kept = !!own && (!ai || [...c.text].length > [...ai].length + 2);
  return { text: c.text, from: ai ? (kept ? 'both' : 'ai') : own ? 'src' : '', notes: [ai && !o.passed ? PASS_TEXT.aiPartial : '', o.pdf && !ai ? PASS_TEXT.aiEmpty : '', c.note].filter(Boolean) };
}

/** 입시정보 분류: 자료에 가장 많이 나온 분류 낱말(영재학교 · 과학고 · 영재교육원). 같은 수로 갈리거나 없으면 '' — 되묻기가 묻는다 */
export function admissionCategoryFrom(text: string): string {
  // "과학고 전형은 다루지 않습니다" · "과학고 말고"는 세지 않는다
  const plain = text.replace(/(?:영재학교|과학고(?:등학교)?|영재교육원)[^.,\n]{0,14}?(?:말고|아니|아닙|아님|제외|빼고|않|없)/g, ' ');
  const count = (re: RegExp) => (plain.match(re) ?? []).length;
  const scores = [
    ['영재학교', count(/영재학교/g)],
    ['과학고', count(/과학고(?:등학교)?/g)],
    ['영재교육원', count(/영재교육원/g)],
  ] as const;
  const best = [...scores].sort((a, b) => b[1] - a[1]);
  if (!best[0][1] || best[0][1] === best[1][1]) return '';
  return ADMISSION_CATEGORIES.includes(best[0][0]) ? best[0][0] : '';
}

/** 사람이 적은 분류 → 네 값(영재학교 · 과학고 · 영재교육원 · 일반) 가운데 하나. 맞는 낱말이 없으면 '' */
export function admissionCategoryOf(v: string): string {
  const s = v.replace(/\s+/g, '');
  if (!s) return '';
  if (ADMISSION_CATEGORIES.includes(s)) return s;
  if (/영재교육원/.test(s)) return '영재교육원';
  if (/영재학교|영재고/.test(s)) return '영재학교';
  if (/과학고|과고/.test(s)) return '과학고';
  if (/일반|그밖|기타/.test(s)) return '일반';
  return '';
}

export interface AdmissionPass {
  category: string;
  templateData: { topic: string; schools: string[]; schedules: { label: string; start_date: string; end_date: string; time: string; note: string }[]; points: string[]; source_name: string; source_url: string };
  reference: string;
  note: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const fieldText = (f: { value: string | string[]; status: string } | undefined): string => (f && f.status !== 'empty' && typeof f.value === 'string' ? f.value.trim() : '');

/**
 * 입시정보 칸(admission-fields.ts AdmissionRaw 모양) · 분류 · 참고 글. 칸 상한을 넘는 값은 넣지 않는다(자르지 않음 — 뜻이 바뀌지 않게).
 * 문장 검사에 걸린 결과(passed=false)면 AI 가 쓴 제목 · 요점은 넣지 않는다.
 */
export function admissionFrom(x: MfExtracted, sent: string, passed: boolean, pdf = false): AdmissionPass {
  const L = ADMISSION_INFO_LIMITS;
  const fits = (s: string, max: number) => s !== '' && [...s].length <= max;
  // 되묻기 답(사람 값)이 먼저, 없으면 AI 제목
  const topic = fieldText(x.facts.adm_topic) || (passed && fits(x.title.trim(), L.topic) ? x.title.trim() : '');
  const points = passed ? x.points.map((p) => p.text.trim()).filter((p) => fits(p, L.point)).slice(0, L.points) : [];
  const schedules = x.facts.dates
    .map((d) => ({ label: fieldText(d.label), date: fieldText(d.date), end: d.end_date ? fieldText(d.end_date) : '' }))
    // 날짜만 읽고 "무엇"을 못 읽은 줄도 넣는다 — 글 만들기 검사가 "무엇을 적어 주세요"로 그 칸을 묻는다(admission-fields.ts admissionClean)
    .filter((d) => DATE_RE.test(d.date) && (d.label === '' || fits(d.label, L.scheduleLabel)))
    .slice(0, L.schedules)
    // 범위 일정은 끝 날짜도(서버 rangeEnd — 실제 시험 12-23 F6)
    .map((d) => ({ label: d.label, start_date: d.date, end_date: DATE_RE.test(d.end) && d.end > d.date ? d.end : '', time: '', note: '' }));
  const ref = passParts(x, sent, { passed, pdf, max: PASS_REFERENCE_MAX });
  return {
    category: admissionCategoryOf(fieldText(x.facts.adm_category)) || admissionCategoryFrom(`${sent}\n${x.title}\n${x.points.map((p) => p.text).join('\n')}`),
    templateData: { topic, schools: [], schedules, points, source_name: '', source_url: '' },
    reference: ref.text,
    note: [ref.from === 'src' ? PASS_TEXT.noteAdmission : ref.from ? PASS_TEXT.noteAdmissionAi(ref.from === 'both') : PASS_TEXT.noteAdmissionNone, ...ref.notes].join(' '),
  };
}
