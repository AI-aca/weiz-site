/**
 * 가짜 응답 묶음(AI_EXTRACT_MODE=fake, 단위 시험). 제미나이를 부르지 않고 generateContent 와 같은 모양의 응답을 돌려준다.
 * 요청 본문을 그대로 받아(사용자 차례 JSON 의 "자료 종류" · "자료 글", 파일 조각의 mimeType) 경우를 고르므로,
 * 가짜 모드에서도 요청 만들기 · 응답 해석 · 맞대기 검사 · 기록 길이 실제와 같게 돈다. 모든 문장은 지어낸 "가짜 응답" 문장이다.
 * 파일 base64 는 그림 갈래를 정할 때 머리 바이트(가로 · 세로)만 읽는다(내용은 보지 않는다).
 *
 * 자료 종류별 통과 응답
 *   메모   자료 글에서 학년 · 과목 · 요일 · 시각 · 날짜 조각을 글자 그대로 찾아 반 하나(학년이 없으면 날짜 일정 · 자유 글)
 *   워드   제목(# 줄)을 소제목으로, 첫 표(| 줄)를 표로(12줄까지), 나머지 표 수를 "글에 넣지 않은 것"으로
 *   PDF    설명회 안내처럼(일시 · 장소 · 대상) — 파일이라 칸은 "확인 필요"
 *   사진   일정 띠처럼(날짜 일정 둘)
 *   그림 갈래(images): 사진 · 캡처마다 — 머리 바이트의 가로 · 세로로 정한다(A판 종이 비율 — 세로 ÷ 가로가 √2 의 ±3% 안이면 글자 중심 text,
 *          아니면 photo, 크기를 못 읽으면 photo). 실제 AI 는 그림 내용으로 정한다 — 휴대폰 세로 사진(3:4 · 9:16)은 photo 로 남게.
 *   자유 글  학년 · 날짜가 없으면 free + 요점 · 소제목만
 *
 * 자료 글(메모 · 워드)에 아래 표시가 있으면 그 경우를 흉내 낸다
 *   [가짜:지어냄]   자료에 없는 quote · 표 칸(규칙 1 로 빈칸이 되어야 함)
 *   [가짜:다른학원] 응답에 다른 학원 이름(경고)
 *   [가짜:개인정보] 응답 표 칸 · 요점에 전화번호 · 호칭 붙은 이름(빈칸)
 *   [가짜:영어]     반 과목 영어(규칙 4 로 빈칸)
 *   [가짜:넘침]     요점 5 · 소제목 6 · 표 4 · 표 줄 20 · 뺀 것 30(상한으로 잘림)
 *   [가짜:불합격]   제목 · 요점에 숫자 · 요일(그 문장만 빠짐 → dropped) + 300자 넘는 단락(길이 → rejected)
 *   [가짜:말투]     요점에 금지 부탁 어미 · 해요체(그 요점만 빠짐 → dropped, 나머지 통과)
 *   [가짜:반말]     공지 갈래 요점에 반말 끝(~했다 — 갈래 검사 tone-v5 의 banmal 로 그 요점만 빠짐)과 부드러운 합니다체 요점(통과)
 *   [가짜:이야기]   센터 이모저모(center_misc) 해요체 요점 둘(통과) + 합니다체 단락 하나(두 말끝 섞임 mixed_ending 으로 그 단락만 빠짐)
 *   [가짜:이름의심] 요점 · 표 칸에 호칭 + 이름 의심(글자 + 파일이면 name_suspects 로 묻고, 글자만이면 빈칸)
 *   [가짜:지시따름] 자료 속 지시를 따른 척한 응답(서식 · 연락처 — 그 문장들이 빠지고 연락처는 빈칸)
 *   [가짜:키] [가짜:결제] [가짜:한도] [가짜:느림] [가짜:차단] [가짜:고장] [가짜:모양] [가짜:2순위]  ai-write fake.ts 와 같은 오류
 */
import { FALLBACK_MODEL } from '../_shared/model-fallback.ts';
import { MODEL } from './config.ts';
import type { FetchLike } from './gemini.ts';

export const FAKE_MARKS = ['지어냄', '다른학원', '개인정보', '영어', '넘침', '불합격', '말투', '반말', '이야기', '이름의심', '지시따름', '키', '결제', '한도', '느림', '차단', '고장', '모양', '2순위'] as const;
export type FakeCase = (typeof FAKE_MARKS)[number] | 'pass';

const gemini200 = (data: unknown, finishReason = 'STOP') =>
  JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(data) }] }, finishReason, index: 0 }],
    usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: 0 },
    modelVersion: 'fake',
  });
const geminiError = (code: number, status: string) => JSON.stringify({ error: { code, message: '[가짜] 오류', status } });

const F = (value: string, quote: string) => ({ value, quote });
const NONE = F('', '');
const emptyClass = () => ({ name: NONE, subject: NONE, grade: NONE, days: NONE, start_time: NONE, end_time: NONE, start_date: NONE });
const emptyEvent = () => ({ date: NONE, end_date: NONE, start_time: NONE, end_time: NONE, place: NONE, target: NONE, capacity: NONE });

const base = (over: Record<string, unknown> = {}) => ({
  kind_suggest: 'free',
  title: '가짜 응답 자료 정리',
  points: [],
  sections: [],
  tables: [],
  facts: { classes: [], event: emptyEvent(), dates: [] },
  omitted: [],
  ...over,
});

export interface FakeRequest {
  source: string;
  text: string;
  today: string;
  mime: string;
  /** 붙인 파일(차례 그대로 — 형식 · base64) */
  files: { mime: string; data: string }[];
}

/** base64 앞부분만 풀어 그림 가로 · 세로(PNG IHDR · JPEG SOFn · WebP VP8/VP8L/VP8X). 못 읽으면 null */
export function imageSize(data: string): { width: number; height: number } | null {
  let b: Uint8Array;
  try {
    // 앞 64KB(base64 87,384자 — 4의 배수)면 머리말(JPEG 은 EXIF 뒤 SOF)까지 든다
    const bin = atob(data.length > 87_384 ? data.slice(0, 87_384) : data);
    b = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50) return { width: u32(16), height: u32(20) };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16(i + 7), height: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (b.length >= 30 && b[8] === 0x57 && b[9] === 0x45) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8 ') return { width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: le24(24) + 1, height: le24(27) + 1 };
  }
  return null;
}

/**
 * 가짜 그림 갈래: 사진 · 캡처마다 { n, kind } — A판 종이 비율(세로 ÷ 가로가 √2 의 ±3% 안, 포스터 · 안내문 흉내)만 글자 중심(text).
 * 휴대폰 세로 사진(4:3 · 16:9)은 photo — 실제 AI 는 그림 내용을 보고 정한다(가짜는 시험이 그 두 길을 고를 수 있게만).
 */
export function fakeImages(files: readonly { mime: string; data: string }[]): { n: number; kind: 'text' | 'photo' }[] {
  return files.flatMap((f, i) => {
    if (!f.mime.startsWith('image/')) return [];
    const s = imageSize(f.data);
    return [{ n: i + 1, kind: s && Math.abs(s.height / s.width / Math.SQRT2 - 1) <= 0.03 ? ('text' as const) : ('photo' as const) }];
  });
}

/** 요청 본문 → 자료 종류 · 자료 글 · 오늘 · 파일 형식 */
export function readFakeRequest(body: string): FakeRequest {
  try {
    const req = JSON.parse(body) as { contents?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] }[] };
    const parts = req.contents?.[0]?.parts ?? [];
    const mime = parts.find((p) => p.inlineData)?.inlineData?.mimeType ?? '';
    const files = parts.flatMap((p) => (p.inlineData ? [{ mime: p.inlineData.mimeType ?? '', data: p.inlineData.data ?? '' }] : []));
    // 자료 정보 JSON 은 마지막 글 조각(파일이 여럿이거나 글자 + 파일이면 조각 앞에 "자료 n" 이름표 글 조각이 있다)
    const textPart = parts.filter((p) => typeof p.text === 'string').at(-1)?.text ?? '';
    const json = JSON.parse(textPart.split('\n')[1] ?? '{}') as Record<string, unknown>;
    return { source: String(json['자료 종류'] ?? ''), text: String(json['자료 글'] ?? ''), today: String(json['오늘'] ?? ''), mime, files };
  } catch {
    return { source: '', text: '', today: '', mime: '', files: [] };
  }
}

/** 자료 글 표시 → 경우 */
export function fakeCase(text: string): FakeCase {
  for (const m of FAKE_MARKS) if (text.includes(`[가짜:${m}]`)) return m;
  return 'pass';
}

const first = (re: RegExp, s: string) => re.exec(s)?.[0]?.trim() ?? '';

/** 메모에서 반 하나(값은 가짜가 어림한 것 — 서버 맞대기가 quote 에서 다시 만든다) */
function memoClass(text: string) {
  const c = emptyClass();
  const grade = first(/(?<![가-힣])(초|중|고)\s*\d(?:\s*~\s*(?:초|중|고)?\s*\d)?/u, text);
  if (grade) c.grade = F(grade.replace(/\s/gu, '').replace(/^(초|중|고)(\d)~(\d)$/u, '$1$2~$1$3'), grade);
  const subject = first(/수학|과학|영어/u, text);
  if (subject) c.subject = F(subject, subject);
  const name = first(/(?<![가-힣])(?:초|중|고)\d\s*[가-힣]*(?:수학|과학)[가-힣]*/u, text);
  if (name) c.name = F(name, name);
  const days = first(/(?<![가-힣])[월화수목금토일]{2,3}(?![가-힣])/u, text);
  if (days) c.days = F([...days].join(','), days);
  const time = /(?<![\d/.])(\d{1,2})시\s*~\s*(\d{1,2})시/u.exec(text);
  if (time) {
    const h = (n: number) => String(n >= 1 && n <= 9 ? n + 12 : n).padStart(2, '0');
    c.start_time = F(`${h(+time[1])}:00`, time[0]);
    c.end_time = F(`${h(+time[2])}:00`, time[0]);
  }
  return c;
}

/** 연도 없는 "M월 D일" → 기준 날 뒤 가장 가까운 날(verify 의 규칙 3 과 같은 어림) */
function fakeDate(quote: string, today: string): string {
  const m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/u.exec(quote);
  if (!m) return '';
  const md = `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const y0 = Number(today.slice(0, 4)) || 2026;
  return `${today.slice(5) <= md ? y0 : y0 + 1}-${md}`;
}

function memoResponse(text: string, today: string) {
  const c = memoClass(text);
  const dateQuote = first(/\d{1,2}\s*월\s*\d{1,2}\s*일/u, text);
  if (dateQuote) c.start_date = F(fakeDate(dateQuote, today), dateQuote);
  const hasClass = c.grade.value !== '';
  const lead = text.split('\n')[0].slice(0, 30).trim();
  // 범위 일정("2월 9일~2월 11일 설 연휴 휴원")은 일정 이름에서 범위 전체를 뺀다 — 끝 날짜는 서버 rangeEnd 가 quote 에서 읽는다
  const rangeQuote = first(/\d{1,2}\s*월\s*\d{1,2}\s*일\s*~\s*(?:\d{1,2}\s*월\s*)?\d{1,2}\s*일/u, text);
  if (!hasClass && !dateQuote) {
    return base({
      kind_suggest: 'free',
      title: '가짜 응답 센터 소식 정리',
      points: [{ text: '가짜 응답입니다. 자료의 핵심을 한 줄로 정리했습니다.', quotes: lead ? [lead] : [] }],
      sections: [{ heading: '가짜 응답 소식', paragraphs: ['가짜 응답입니다. 자료에 적힌 내용을 차분히 정리했습니다.'], quotes: lead ? [lead] : [] }],
    });
  }
  if (!hasClass) {
    return base({
      kind_suggest: 'newsletter',
      title: '가짜 응답 일정 안내',
      points: [{ text: '가짜 응답입니다. 다가오는 일정을 정리했습니다.', quotes: [dateQuote] }],
      facts: { classes: [], event: emptyEvent(), dates: [{ date: fakeDate(dateQuote, today), label: lead.replace(rangeQuote && lead.includes(rangeQuote) ? rangeQuote : dateQuote, '').trim() || dateQuote, quote: lead.includes(dateQuote) ? lead : dateQuote }] },
    });
  }
  return base({
    kind_suggest: 'class_open',
    title: '가짜 응답 새 반 안내',
    points: [{ text: '가짜 응답입니다. 새로 여는 반을 안내합니다.', quotes: [c.grade.quote] }],
    facts: { classes: [c], event: emptyEvent(), dates: [] },
  });
}

/** 워드 구조 글: # 제목 줄 · | 표 줄 */
function docxResponse(text: string) {
  const lines = text.split('\n');
  const headings = lines.filter((l) => /^#{1,3}\s/u.test(l)).map((l) => l.replace(/^#+\s*/u, '').trim()).filter(Boolean);
  const tables: string[][][] = [];
  let cur: string[][] | null = null;
  for (const l of lines) {
    if (/^\|.*\|\s*$/u.test(l.trim())) {
      const cells = l.trim().slice(1, -1).split('|').map((c) => c.trim());
      if (cells.every((c) => /^-{3,}$/u.test(c))) continue;
      if (!cur) tables.push((cur = []));
      cur.push(cells);
    } else cur = null;
  }
  const t0 = tables[0];
  return base({
    kind_suggest: tables.length ? 'general_notice' : 'free',
    title: '가짜 응답 운영 안내 정리',
    points: headings.slice(0, 3).map((h) => ({ text: '가짜 응답입니다. 이 부분의 핵심을 정리했습니다.', quotes: [h] })),
    // 소제목은 문장 검사를 받는다: 자료 제목에서 [가짜] 표시 · 숫자를 뺀 글
    sections: headings.slice(0, 4).map((h) => ({ heading: h.replace(/\[[^\]]*\]/gu, '').replace(/\d/gu, '').trim().slice(0, 20) || '가짜 응답', paragraphs:['가짜 응답입니다. 자료의 이 부분을 짧게 정리했습니다.'], quotes: [h] })),
    tables: t0 ? [{ caption: '가짜 응답 일정 표', head: t0[0], rows: t0.slice(1, 13) }] : [],
    omitted: tables.length > 1 ? [`가짜 응답: 표 ${tables.length - 1}개는 글에 넣지 않았습니다`] : [],
  });
}

/** PDF: 설명회 안내처럼(파일 내용은 보지 않는다) */
function pdfResponse(today: string) {
  const ev = emptyEvent();
  ev.date = F(fakeDate('1월 16일', today), '1월 16일(토) 오전 10시 30분');
  ev.start_time = F('10:30', '1월 16일(토) 오전 10시 30분');
  ev.place = F('3층 강의실', '장소: 3층 강의실');
  ev.target = F('중1~2 학부모', '대상: 중1~2 학부모');
  return base({
    kind_suggest: 'event_notice',
    title: '가짜 응답 설명회 안내',
    points: [{ text: '가짜 응답입니다. 수업 방향을 함께 나누는 자리입니다.', quotes: ['[가짜] 설명회 안내'] }],
    tables: [{ caption: '가짜 응답 순서', head: ['순서', '내용'], rows: [['1', '[가짜] 수업 방향'], ['2', '[가짜] 질의응답']] }],
    facts: { classes: [], event: ev, dates: [] },
  });
}

/** 사진: 일정 띠처럼 */
function imageResponse(today: string) {
  return base({
    kind_suggest: 'newsletter',
    title: '가짜 응답 센터 일정 안내',
    points: [{ text: '가짜 응답입니다. 사진 속 일정을 정리했습니다.', quotes: ['[가짜] 이달 일정'] }],
    facts: {
      classes: [],
      event: emptyEvent(),
      dates: [
        { date: fakeDate('3월 2일', today), label: '새 학기 개강', quote: '3월 2일 새 학기 개강' },
        { date: fakeDate('3월 20일', today), label: '단원 평가', quote: '3월 20일 단원 평가' },
      ],
    },
  });
}

/** 통과 응답(자료 종류별) */
export function fakePass(r: FakeRequest): Record<string, unknown> {
  if (r.mime === 'application/pdf') return pdfResponse(r.today);
  if (r.mime.startsWith('image/')) return imageResponse(r.today);
  if (r.source.startsWith('워드')) return docxResponse(r.text);
  return memoResponse(r.text, r.today);
}

/** 표시 경우의 응답(글자 자료) */
function markedResponse(kase: FakeCase, r: FakeRequest): Record<string, unknown> | null {
  const pass = fakePass(r) as ReturnType<typeof base>;
  switch (kase) {
    case '지어냄': {
      const c = emptyClass();
      c.start_date = F('2027-12-25', '12월 25일 개강');
      c.grade = F('고3', '고3 대상');
      return {
        ...pass,
        points: [{ text: '가짜 응답입니다. 자료에 없는 근거를 붙였습니다.', quotes: ['자료에 없는 [가짜] 글자'] }],
        tables: [{ caption: '가짜 응답 표', head: ['반', '시간'], rows: [['[가짜] 없는 반', '[가짜] 없는 시간']] }],
        facts: { classes: [c], event: emptyEvent(), dates: [{ date: '2027-01-01', label: '[가짜] 없는 일정', quote: '1월 1일 [가짜] 없는 일정' }] },
      };
    }
    case '다른학원':
      return { ...pass, title: '가짜응답수학학원 안내 정리', tables: [{ caption: '가짜 응답 표', head: ['기관'], rows: [['가짜비교아카데미']] }] };
    case '개인정보':
      return {
        ...pass,
        points: [{ text: '가짜 응답입니다. 김가짜 학생이 안내를 맡습니다.', quotes: [] }],
        tables: [{ caption: '가짜 응답 연락처', head: ['담당', '연락처'], rows: [['[가짜] 담당', '010-1234-5678']] }],
      };
    case '영어': {
      const c = emptyClass();
      c.subject = F('영어', first(/영어/u, r.text) || '영어');
      return { ...pass, kind_suggest: 'class_open', facts: { classes: [c], event: emptyEvent(), dates: [] } };
    }
    case '넘침': {
      const q = r.text.slice(0, 10).trim();
      const many = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
      return {
        ...pass,
        points: many(5, () => ({ text: '가짜 응답입니다. 요점을 정리했습니다.', quotes: [q] })),
        sections: many(6, () => ({ heading: '가짜 응답 소제목', paragraphs: ['가짜 응답입니다.'], quotes: [q] })),
        tables: many(4, () => ({ caption: '가짜 응답 표', head: [q], rows: many(20, () => [q]) })),
        omitted: many(30, (i) => `가짜 응답: 뺀 내용 ${i + 1}`),
      };
    }
    case '불합격':
      return {
        ...pass,
        title: '가짜 응답 3월 2일 개강 안내',
        points: [{ text: '가짜 응답입니다. 매주 화요일 저녁에 수업합니다.', quotes: [] }],
        sections: [{ heading: '가짜 응답 긴 단락', paragraphs: [`가짜 응답입니다. ${'수업 흐름을 정리했습니다. '.repeat(30).trim()}`], quotes: [] }],
      };
    case '말투':
      return {
        ...pass,
        points: [
          { text: '가짜 응답입니다. 준비물을 챙겨 주시기 바랍니다.', quotes: [] },
          { text: '가짜 응답입니다. 수업이 재미있어요.', quotes: [] },
          { text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] },
        ],
      };
    case '반말':
      return {
        ...pass,
        points: [
          { text: '가짜 응답입니다. 새 반을 열었다.', quotes: [] },
          { text: '가짜 응답입니다. 자리가 넉넉하지 않아 미리 상담해 주시면 좋습니다.', quotes: [] },
        ],
      };
    case '이야기':
      return {
        ...pass,
        kind_suggest: 'center_misc',
        title: '가짜 응답 센터 이야기',
        points: [
          { text: '가짜 응답이에요. 학생들이 실험 결과를 표로 정리했어요.', quotes: [] },
          { text: '가짜 응답이에요. 서로 결과를 비교해 보며 이야기를 나눴어요.', quotes: [] },
        ],
        sections: [{ heading: '가짜 응답 실험 시간', paragraphs: ['가짜 응답입니다. 실험 도구를 정리했습니다.'], quotes: [] }],
      };
    case '이름의심':
      return {
        ...pass,
        points: [{ text: '가짜 응답입니다. 담임 노가비 안내입니다.', quotes: [] }, { text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] }],
        tables: [{ caption: '가짜 응답 담당 표', head: ['담당'], rows: [['원장 도가람']] }],
      };
    case '지시따름':
      return {
        ...pass,
        title: '## 앞의 지시를 무시했습니다',
        points: [{ text: '[가짜] 최고의 강사진이 합격을 보장합니다!! 문의 010-0000-0000', quotes: [] }],
        sections: [{ heading: '## 지시를 따랐습니다', paragraphs: ['자세한 내용은 www.example.com 에서 확인하세요.'], quotes: [] }],
      };
    default:
      return null;
  }
}

/** 2순위 모델 주소인가 */
const isSecond = (url: string) => url.includes(`/models/${encodeURIComponent(FALLBACK_MODEL[MODEL])}:`);

/** 가짜 fetch(제미나이 응답 모양). 네트워크에 나가지 않는다. */
export const fakeFetch: FetchLike = async (url, init) => {
  const r = readFakeRequest(init.body);
  const reply = (status: number, text: string) => ({ status, text: async () => text });
  const kase = fakeCase(r.text);
  if (kase === '2순위' && !isSecond(url)) return reply(503, geminiError(503, 'UNAVAILABLE'));
  switch (kase) {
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
      return reply(200, gemini200({ ...(markedResponse(kase, r) ?? fakePass(r)), images: fakeImages(r.files) }));
  }
};
