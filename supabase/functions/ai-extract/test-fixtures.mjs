/**
 * ai-extract 시험 도구(시험 파일만 import — 서버 함수 코드는 쓰지 않는다). 모든 자료는 지어낸 [가짜].
 */

/** 머리 바이트 + 채움으로 base64 파일을 만든다(내용 없음) */
export function fakeFile(mime, size = 64) {
  const heads = {
    'application/pdf': [...Buffer.from('%PDF-1.7\n')],
    'image/jpeg': [0xff, 0xd8, 0xff, 0xe0],
    'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    'image/webp': [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')],
  };
  const buf = Buffer.alloc(size, 0x20);
  Buffer.from(heads[mime]).copy(buf, 0);
  return buf.toString('base64');
}

/** 제미나이 200 응답(정해진 모양 JSON 을 글로) */
export const geminiOk = (data, usage = { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 20 }) => ({
  status: 200,
  text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] }, finishReason: 'STOP' }], usageMetadata: usage }),
});

const F = (value, quote) => ({ value, quote });
export const NONE = F('', '');
export const emptyClass = () => ({ name: NONE, subject: NONE, grade: NONE, days: NONE, start_time: NONE, end_time: NONE, start_date: NONE });
export const emptyEvent = () => ({ date: NONE, end_date: NONE, start_time: NONE, end_time: NONE, place: NONE, target: NONE, capacity: NONE });

/** 정해진 모양 응답(빈 칸 기본) */
export const reply = (over = {}) => ({
  kind_suggest: 'free',
  title: '가짜 응답 자료 정리',
  points: [],
  sections: [],
  tables: [],
  facts: { classes: [], event: emptyEvent(), dates: [] },
  omitted: [],
  ...over,
});

/** M1 메모(계획서 1-11) */
export const M1 = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시';

/** D1 같은 [가짜] 워드 구조 글(제목 단계 · 표 여럿) — 길이 n 자까지 채운다 */
export function fakeDocx(n = 5000) {
  const parts = ['# [가짜] 겨울 운영안', '## [가짜] 반 안내'];
  for (let t = 0; t < 15; t++) {
    parts.push(`## [가짜] 표 ${t + 1}`);
    parts.push('| 반 | 요일 | 시간 |\n| --- | --- | --- |\n| [가짜] 중1 심화 | 화목 | 17:00~19:00 |\n| [가짜] 중2 기본 | 월수 | 18:00~20:00 |');
  }
  let s = parts.join('\n\n');
  while ([...s].length < n) s += '\n\n[가짜] 가나다라마바사 운영 안내 문단입니다.';
  return [...s].slice(0, n).join('');
}
