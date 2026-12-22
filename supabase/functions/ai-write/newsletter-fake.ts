/**
 * 소식지(newsletter) 가짜 응답(AI_WRITE_MODE=fake · 단위 시험 · 화면 시험). 제미나이를 부르지 않는다 — 원장님 결정 2026-12-22.
 * 요청 자료(일정 · 카드 · 자료 글 · 메모 · 물음 답의 근거 번호, 카드 제목)를 읽어 그 번호로 응답을 만든다 — 해석 · 검사가 실제와 같게 돈다.
 * 실제 응답 모양(2026-12-22 실제 시험 M2 — 문장마다 from 근거 번호, 줄마다 한두 번호)을 따른다. 모든 글은 지어낸 [가짜] 이야기다.
 * 글에는 화면 이름 검사(name-check.ts)가 사람 이름으로 볼 낱말을 쓰지 않는다.
 *
 * 일정 · 카드 · 자료 글 · 메모 어디든 표시를 넣으면 그 경우를 흉내 낸다. 표시 없음 = [가짜:충분].
 *   [가짜:충분]     머리말 + 카드마다(3개까지) 제목 · 2문장, 카드가 없으면 새 소식 1개(card 0)              → passed
 *   [가짜:되묻기]   호출 1 은 늘 물음 2개(글 없음). 호출 2 는 답한 물음을 근거(a)로 쓴 글, 모두 건너뛰면 더 짧은 글 → questions → passed
 *   [가짜:섞임]     학생 이름 · 날짜 · 과장 낱말 · 느낌표 · 없는 카드 번호                                   → rejected
 *   [가짜:근거없음] 근거 없는 문장 · 없는 번호                                                              → rejected
 *   공용 표시([가짜:키] · [가짜:결제] · [가짜:한도] · [가짜:느림] · [가짜:차단] · [가짜:고장] · [가짜:모양])는 fake.ts 가 먼저 본다.
 *   [가짜:불합격] · [가짜:지시따름] 은 [가짜:섞임] 과 같다.
 */

export const NL_FAKE_MARKS = ['충분', '되묻기', '섞임', '근거없음'] as const;
export type NlFakeCase = (typeof NL_FAKE_MARKS)[number];

export function nlFakeCase(text: string): NlFakeCase {
  for (const m of NL_FAKE_MARKS) if (text.includes(`[가짜:${m}]`)) return m;
  if (text.includes('[가짜:불합격]') || text.includes('[가짜:지시따름]')) return '섞임';
  return '충분';
}

/** 가짜가 읽는 요청 자료(newsletter-prompt.ts newsletterPayload 의 키) */
export interface NlFakeInput {
  step: 'first' | 'answers' | 'again';
  /** 근거 번호 e… · s… · m… */
  e: string[];
  s: string[];
  m: string[];
  /** 소식 카드 { 번호 c…, 카드 번호, 제목 } */
  cards: { id: string; card: number; title: string }[];
  /** 답한 물음 번호 a… */
  a: string[];
  /** 모든 글(표시 찾기) */
  text: string;
}

export function readNlPayload(json: Record<string, unknown>): NlFakeInput {
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
  const ids = (v: unknown) => list(v).map((x) => String(x['번호'] ?? '')).filter(Boolean);
  const step = json['걸음'] === '처음' ? 'first' : json['걸음'] === '물음 답 뒤' ? 'answers' : 'again';
  const texts = ['주요 일정', '소식 카드', '자료 글', '메모'].flatMap((k) => list(json[k]).map((x) => String(x['글'] ?? '')));
  return {
    step,
    e: ids(json['주요 일정']),
    s: ids(json['자료 글']),
    m: ids(json['메모']),
    cards: list(json['소식 카드']).map((x) => ({ id: String(x['번호'] ?? ''), card: Number(x['카드'] ?? 0), title: String(x['제목'] ?? '') })),
    a: ids(json['물음 답']),
    text: texts.join('\n'),
  };
}

const S = (text: string, from: string[]) => ({ text, from });

const QUESTIONS = [
  { text: '이 소식지에서 가장 먼저 알리고 싶은 일은 무엇인가요?', choices: ['겨울 특강 안내', '자습실 운영 안내'] },
  { text: '새로 알릴 소식이 더 있나요?', choices: [] },
];

/** 카드 설명 두 문장(카드마다 돌려 쓴다 — 자료 낱말 없이 카드 번호만 근거) */
const CARD_LINES = [
  ['센터에서 준비한 프로그램입니다.', '궁금한 점은 센터로 물어봐 주세요.'],
  ['센터에서 운영하는 일정입니다.', '필요한 준비는 센터에서 함께 안내합니다.'],
  ['센터에서 알리는 소식입니다.', '참여를 원하시면 센터로 알려 주세요.'],
];

/** 가짜 응답 JSON(제미나이가 낼 응답 글) */
export function newsletterFakeReply(input: NlFakeInput): Record<string, unknown> {
  const kind = nlFakeCase(input.text);
  const first = input.step === 'first';
  const any = input.e[0] ?? input.cards[0]?.id ?? input.s[0] ?? input.m[0] ?? 'm1';
  const wrap = (draft: Record<string, unknown>) => (first ? { questions: [], draft } : { draft });
  const cardNews = input.cards.slice(0, 3).map((c, i) => ({
    card: c.card,
    title: c.title || '가짜 응답 소식',
    sentences: CARD_LINES[i % CARD_LINES.length].map((t) => S(t, [c.id])),
  }));
  const news = cardNews.length ? cardNews : [{ card: 0, title: '가짜 응답 센터 소식', sentences: CARD_LINES[0].map((t) => S(t, [any])) }];

  if (kind === '되묻기') {
    if (first) return { questions: QUESTIONS };
    const a1 = input.a.includes('a1');
    return wrap({
      intro: [S(a1 ? '겨울 특강을 먼저 알립니다.' : '센터에서 준비한 소식을 모았습니다.', a1 ? ['a1'] : [any])],
      news: news.slice(0, 1),
    });
  }

  if (kind === '섞임') {
    return wrap({
      intro: [S('12월 24일 김가짜 학생이 최고의 성적을 냈습니다!', [any])],
      news: [{ card: input.cards.length + 5, title: '가짜중학교 학생 모임', sentences: [S('정말 최고의 하루였습니다!', [any]), S('모두 즐거워했습니다.', [any])] }],
    });
  }

  const draft: Record<string, unknown> = {
    intro: [S('센터에서 준비한 소식을 모아 전합니다.', [any]), S('소식마다 무엇을 하는지 짧게 정리했습니다.', [any])],
    news,
  };
  if (kind === '근거없음') {
    draft.intro = [S('센터에서 준비한 소식을 모아 전합니다.', [])];
    draft.news = news.map((n, i) => (i === 0 ? { ...n, sentences: [S('소식 내용을 정리했습니다.', ['x9']), ...n.sentences.slice(1)] } : n));
  }
  return wrap(draft);
}
