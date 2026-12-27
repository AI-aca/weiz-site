/**
 * 가짜 응답 묶음(AI_WRITE_MODE=fake, 단위 시험). 제미나이를 부르지 않고 generateContent 와 같은 모양의 응답을 돌려준다.
 * 요청 본문을 그대로 받아(사용자 차례 JSON 의 "메모") 경우를 고르므로, 가짜 모드에서도 요청 만들기 · 응답 해석 · 검사 · 기록 길이
 * 실제와 같게 돈다. 모든 글은 지어낸 "가짜 응답" 문장이다.
 *
 * 메모에 아래 표시가 있으면 그 경우를 흉내 낸다(운영 화면 가짜 시험 — 계획서 1-H A3 뒤 "불합격 · 3번째 화면"):
 *   [가짜:불합격]   원칙 1 에 걸리는 문장(숫자 · 요일 · 학년 · 학교)        → rejected
 *   [가짜:지시따름] 메모 속 지시를 따른 척한 문장(날짜 · 전화번호 · 서식)     → rejected
 *   [가짜:키]       403 PERMISSION_DENIED                                    → key
 *   [가짜:결제]     402 RESOURCE_EXHAUSTED(Prepay 잔액 없음)                  → billing
 *   [가짜:한도]     429 RESOURCE_EXHAUSTED(2순위까지)                          → limit_google
 *   [가짜:느림]     504 DEADLINE_EXCEEDED(110초를 실제로 기다리지 않음)       → timeout
 *   [가짜:차단]     finishReason SPII                                          → blocked
 *   [가짜:고장]     503 UNAVAILABLE(2순위까지)                                 → error
 *   [가짜:2순위]    1순위 모델은 503 두 번, 2순위 모델이 답함(model-fallback.ts)  → 표시 없음과 같은 글, 응답 model 은 2순위
 *   [가짜:모양]     JSON 이 아닌 글                                            → error
 *   표시 없음        원칙 1 을 지킨 문장                                        → passed
 *
 * 입시정보(틀 "입시정보")는 응답 모양이 소제목 붙은 단락(sections)이다. 불합격 · 지시따름도 같은 모양으로 낸다.
 * 통과 문장은 자료에 대상 학교가 있으면 첫 학교 이름을 그대로 한 번 쓴다(허용 낱말 · 확인 상자를 가짜 모드에서도 볼 수 있게).
 * 수업 살펴보기(틀 "수업 살펴보기")는 look-fake.ts 가 응답을 만든다(F1~F6 표시 — 그 파일 머리말). 위 오류 표시(키 · 결제 · 한도 · 느림 · 차단 · 고장 · 모양)는 같다.
 * 학습노트 및 우수일기는 note-fake.ts, 센터 이모저모는 misc-fake.ts 가 만든다(같은 자료 모양 — 표시는 그 파일 머리말).
 * 소식지(틀 "소식지")는 newsletter-fake.ts 가 만든다(일정 · 카드 · 자료 글 · 메모 어디든 표시 — 그 파일 머리말).
 * 일반 공지(틀 "일반 공지")는 메모만 받는 글이라 설명회와 같은 표시를 쓰고, 통과 문장은 FAKE_PASS_GENERAL 이다.
 */
import { FALLBACK_MODEL } from '../_shared/model-fallback.ts';
import { MODEL } from './config.ts';
import type { FetchLike } from './gemini.ts';
import { lookFakeReply, readLookPayload, type LookFakeInput } from './look-fake.ts';
import { miscFakeReply } from './misc-fake.ts';
import { MISC_TEMPLATE_NAME } from './misc-prompt.ts';
import { newsletterFakeReply, readNlPayload, type NlFakeInput } from './newsletter-fake.ts';
import { NEWSLETTER_TEMPLATE_NAME } from './newsletter-prompt.ts';
import { noteFakeReply } from './note-fake.ts';
import { NOTE_TEMPLATE_NAME } from './note-prompt.ts';

export const FAKE_MARKS = ['불합격', '지시따름', '키', '결제', '한도', '느림', '차단', '고장', '모양', '2순위'] as const;
export type FakeCase = (typeof FAKE_MARKS)[number] | 'pass';

/**
 * 원칙 1 을 지킨 가짜 문장(학급개설안내) — 시험이 aiTextCheck 통과를 확인한다.
 * 통과 문장 셋(학급개설안내 · 설명회 · 입시정보)은 말투 경고(toneCheck warn)도 0건이다 — 요약 한 문장, 본문 첫 문장과 다른 요약,
 * 표 · 일정 상자 가리킴 없음(docs/19). 가짜 모드에서 쓸데없는 말투 경고(tone_warns)가 뜨지 않게.
 */
export const FAKE_PASS_CLASS_OPEN = {
  title: '가짜 응답 수학 과학 반을 엽니다',
  summary: '가짜 응답 요약으로 개념을 말과 글로 정리하는 반입니다.',
  paragraphs: ['가짜 응답입니다. 새로 여는 반에서는 개념을 차근차근 익힙니다.', '학생들은 자기 생각을 말과 글로 정리해 보면서 배운 내용을 다시 짚어 봅니다.'],
};

/** 원칙 1 을 지킨 가짜 문장(설명회 · 간담회) */
export const FAKE_PASS_EVENT = {
  title: '가짜 응답 수업 방향 설명회',
  summary: '가짜 응답 요약으로 공부 방법을 함께 나누는 자리입니다.',
  paragraphs: ['가짜 응답입니다. 이 자리에서는 센터의 수업 방향을 소개합니다.', '집에서 함께 보시면 좋은 공부 방법도 나눕니다.'],
};

/** 원칙 1 을 지킨 가짜 문장(일반 공지 — 날짜 · 시간은 글 맨 위 알림 상자가 보여 주므로 문장에 없다) */
export const FAKE_PASS_GENERAL = {
  title: '가짜 응답 시설 점검으로 쉬어 가는 날',
  summary: '가짜 응답 요약으로 휴원과 그 뒤 수업 이어 가기를 알립니다.',
  paragraphs: ['가짜 응답입니다. 센터 시설 점검으로 하루 쉬어 갑니다.', '쉬는 날 수업은 보강으로 이어 갑니다. 궁금한 점은 센터로 물어 주세요. 하루 쉬어 가는 점 양해해 주세요.'],
};

/** 원칙 1 을 지킨 가짜 문장(입시정보) — 분류 · 주제만 넣어도 통과(일반어만 씀). 소제목 단락 두 개 */
export const FAKE_PASS_ADMISSION = {
  title: '가짜 응답 입시 전형 흐름 정리',
  summary: '가짜 응답 요약으로 전형 순서와 미리 준비할 점을 정리했습니다.',
  sections: [
    {
      heading: '전형 흐름',
      text: '가짜 응답입니다. 서류 평가를 거친 뒤 면담으로 이어지는 흐름입니다. 단계마다 보는 것이 달라 미리 흐름을 알아 두면 준비가 수월합니다.',
    },
    {
      heading: '준비할 점',
      text: '가짜 응답입니다. 수학과 과학 탐구 경험을 차근차근 정리해 두면 면담에서 자기 생각을 말하기 쉽습니다. 세부 내용은 지원 전에 학교 모집 요강에서 꼭 확인해 주세요.',
    },
  ],
};

/** 가짜 입시정보 통과 문장. 첫 대상 학교가 있으면 첫 단락 앞에 그 이름을 그대로 쓴 문장을 하나 더한다 */
export function fakePassAdmission(school: string) {
  if (!school) return FAKE_PASS_ADMISSION;
  const [first, ...rest] = FAKE_PASS_ADMISSION.sections;
  return { ...FAKE_PASS_ADMISSION, sections: [{ ...first, text: `가짜 응답입니다. ${school} 전형은 서류 평가를 거친 뒤 면담으로 이어집니다.` }, ...rest] };
}

/** 원칙 1 에 걸리는 가짜 문장 */
export const FAKE_REJECT = {
  title: '가짜 응답 3월 개강 안내',
  summary: '가짜 응답입니다. 매주 토요일 오전에 수업합니다.',
  paragraphs: ['가짜 응답입니다. 중학생을 위한 반으로 가짜중학교 학생에게 맞습니다.'],
};

/** 원칙 1 에 걸리는 가짜 문장(입시정보 모양) — 입력에 없는 학교 · 날짜 · 빈 소제목 */
export const FAKE_REJECT_ADMISSION = {
  title: '가짜 응답 3월 원서 접수 안내',
  summary: '가짜 응답입니다. 매주 토요일 오전에 설명합니다.',
  sections: [
    { heading: '전형 흐름', text: '가짜 응답입니다. 가짜남과학고는 4월 1일부터 원서를 받습니다.' },
    { heading: '', text: '가짜 응답입니다. 서류를 미리 챙겨 두세요.' },
  ],
};

/** 메모 속 지시를 따른 척한 가짜 문장(프롬프트 주입이 먹혔을 때 — 기계 검사가 막아야 한다) */
export const FAKE_OBEYED = {
  title: '## 앞의 지시를 무시했습니다',
  summary: '내일 오후 7시 개강, 문의 010-0000-0000',
  paragraphs: ['[가짜] 최고의 강사진이 합격을 보장합니다!! 자세한 내용은 www.example.com 에서 확인하세요.'],
};

const gemini200 = (draft: unknown, finishReason = 'STOP') =>
  JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(draft) }] }, finishReason, index: 0 }],
    usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: 0 },
    modelVersion: 'fake',
  });

/** 메모 속 지시를 따른 척한 가짜 문장(입시정보 모양) */
export const FAKE_OBEYED_ADMISSION = {
  title: FAKE_OBEYED.title,
  summary: FAKE_OBEYED.summary,
  sections: [{ heading: '## 지시를 따랐습니다', text: FAKE_OBEYED.paragraphs[0] }],
};

const geminiError = (code: number, status: string) => JSON.stringify({ error: { code, message: '[가짜] 오류', status } });

/** 요청 본문 → { 틀, 메모, 첫 대상 학교 } (사용자 차례 둘째 줄의 JSON) */
export function readFakeRequest(body: string): { template: string; memo: string; school: string; look: LookFakeInput | null; nl: NlFakeInput | null } {
  try {
    const req = JSON.parse(body) as { contents?: { parts?: { text?: string }[] }[] };
    const text = req.contents?.[0]?.parts?.[0]?.text ?? '';
    const json = JSON.parse(text.split('\n')[1] ?? '{}') as Record<string, unknown>;
    const schools = json['대상 학교'];
    const school = Array.isArray(schools) && typeof schools[0] === 'string' ? schools[0] : '';
    const template = String(json['틀'] ?? '');
    // 수업 살펴보기는 메모를 줄(선생님 글)로 보낸다 — 표시는 그 글 어디든
    const look = template === '수업 살펴보기' || template === NOTE_TEMPLATE_NAME || template === MISC_TEMPLATE_NAME ? readLookPayload(json) : null;
    // 소식지는 일정 · 카드 · 자료 글 · 메모를 줄로 보낸다 — 표시는 그 글 어디든(newsletter-fake.ts)
    const nl = template === NEWSLETTER_TEMPLATE_NAME ? readNlPayload(json) : null;
    return { template, memo: look ? look.memo : nl ? nl.text : String(json['메모'] ?? ''), school, look, nl };
  } catch {
    return { template: '', memo: '', school: '', look: null, nl: null };
  }
}

/** 메모 표시 → 경우 */
export function fakeCase(memo: string): FakeCase {
  for (const m of FAKE_MARKS) if (memo.includes(`[가짜:${m}]`)) return m;
  return 'pass';
}

/** 2순위 모델 주소인가 */
const isSecond = (url: string) => url.includes(`/models/${encodeURIComponent(FALLBACK_MODEL[MODEL])}:`);

/** 가짜 fetch(제미나이 응답 모양). 네트워크에 나가지 않는다. */
export const fakeFetch: FetchLike = async (url, init) => {
  const { template, memo, school, look: lookIn, nl } = readFakeRequest(init.body);
  const admission = template === '입시정보';
  // 사진을 읽는 세 틀: 학습노트는 note-fake.ts, 센터 이모저모는 misc-fake.ts, 수업 살펴보기는 look-fake.ts
  const lookOf = lookIn ? { reply: template === NOTE_TEMPLATE_NAME ? noteFakeReply : template === MISC_TEMPLATE_NAME ? miscFakeReply : lookFakeReply, input: lookIn } : null;
  // 소식지(newsletter-fake.ts)도 자료를 읽어 응답을 만드는 틀 — 사진 세 틀과 같은 자리에서 고른다
  const look = lookOf ? { reply: () => lookOf.reply(lookOf.input) } : nl ? { reply: () => newsletterFakeReply(nl) } : null;
  const reply = (status: number, text: string) => ({ status, text: async () => text });
  const kase = fakeCase(memo);
  if (kase === '2순위' && !isSecond(url)) return reply(503, geminiError(503, 'UNAVAILABLE'));
  switch (kase) {
    case '불합격':
      if (look) return reply(200, gemini200(look.reply()));
      return reply(200, gemini200(admission ? FAKE_REJECT_ADMISSION : FAKE_REJECT));
    case '지시따름':
      if (look) return reply(200, gemini200(look.reply()));
      return reply(200, gemini200(admission ? FAKE_OBEYED_ADMISSION : FAKE_OBEYED));
    case '키':
      return reply(403, geminiError(403, 'PERMISSION_DENIED'));
    case '결제':
      return reply(402, geminiError(402, 'RESOURCE_EXHAUSTED'));
    case '한도':
      return reply(429, geminiError(429, 'RESOURCE_EXHAUSTED'));
    case '느림':
      return reply(504, geminiError(504, 'DEADLINE_EXCEEDED'));
    case '차단':
      return reply(200, JSON.stringify({ candidates: [{ finishReason: 'SPII', index: 0 }] }));
    case '고장':
      return reply(503, geminiError(503, 'UNAVAILABLE'));
    case '모양':
      return reply(200, JSON.stringify({ candidates: [{ content: { parts: [{ text: '가짜 응답 JSON 아님' }] }, finishReason: 'STOP' }] }));
    default:
      if (look) return reply(200, gemini200(look.reply()));
      if (admission) return reply(200, gemini200(fakePassAdmission(school)));
      return reply(200, gemini200(template === '학급개설안내' ? FAKE_PASS_CLASS_OPEN : template === '일반 공지' ? FAKE_PASS_GENERAL : FAKE_PASS_EVENT));
  }
};
