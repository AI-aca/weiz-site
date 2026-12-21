/**
 * 센터 이모저모(center_misc) 가짜 응답(AI_WRITE_MODE=fake · 단위 시험 · 화면 시험). 제미나이를 부르지 않는다 — 원장님 요구 2026-12-16.
 * 학습노트 가짜(note-fake.ts)와 같게 요청 자료(사진 수 · 근거 번호 · 자료표 · 물음 답)를 읽어 그 번호로 응답을 만든다. 사진 내용은 읽지 않는다.
 * 모든 글은 지어낸 [가짜] 이야기다. 글에는 화면 이름 검사(name-check.ts)가 사람 이름으로 볼 낱말을 쓰지 않는다(예: 눈송이 → "눈송").
 *
 * 한 줄 · 메모 어디든 표시를 넣으면 그 경우를 흉내 낸다. 표시 없음 = [가짜:충분].
 *   [가짜:충분]     교실 꾸미기 — 되묻기 없이 짧은 글                                          → passed
 *   [가짜:되묻기]   호출 1 은 늘 물음 2개(글 없음). 호출 2 는 답한 물음을 근거(a)로 쓴 글,
 *                   모두 건너뛰면 더 짧은 글(+ short)                                         → questions → passed
 *   [가짜:섞임]     학생 이름 · 학교 이름 · 점수 · 느낌표 · 지어낸 날짜                          → rejected
 *   [가짜:근거없음] 근거 없는 문장 · 없는 번호                                                → rejected
 *   공용 표시([가짜:키] · [가짜:결제] · [가짜:한도] · [가짜:느림] · [가짜:차단] · [가짜:고장] · [가짜:모양])는 fake.ts 가 먼저 본다.
 *   [가짜:불합격] · [가짜:지시따름] 은 [가짜:섞임] 과 같다.
 */
import { fakeCover, fakeGroups, type LookFakeInput } from './look-fake.ts';

export const MISC_FAKE_MARKS = ['충분', '되묻기', '섞임', '근거없음'] as const;
export type MiscFakeCase = (typeof MISC_FAKE_MARKS)[number];

export function miscFakeCase(memo: string): MiscFakeCase {
  for (const m of MISC_FAKE_MARKS) if (memo.includes(`[가짜:${m}]`)) return m;
  if (memo.includes('[가짜:불합격]') || memo.includes('[가짜:지시따름]')) return '섞임';
  return '충분';
}

const S = (text: string, from: string[]) => ({ text, from });

const SCENES = ['창문에 종이 장식을 붙인 교실', '복도 게시판에 붙인 그림', '책상 위에 놓은 새 실험 도구'];
const QUESTIONS = [
  { text: '사진 속 꾸미기는 어떤 자리였나요?', choices: ['계절 맞이 교실 꾸미기', '행사 준비'] },
  { text: '꾸미기에 쓴 재료는 무엇인가요?', choices: [] },
];

function factsFor(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    photo: i + 1,
    scene: `[가짜] ${SCENES[i % SCENES.length]}`,
    tools: ['색종이', '풀'],
    printed: '',
    handwriting: '',
  }));
}

/** 묶음 안 자료표 번호(없으면 첫 선생님 글) */
function stepFrom(group: readonly number[], p: readonly string[], fallback: string): string[] {
  const own = group.map((n) => `p${n}`).filter((id) => p.includes(id));
  return own.length ? own.slice(0, 2) : [fallback];
}

/** 가짜 응답 JSON(제미나이가 낼 응답 글) */
export function miscFakeReply(input: LookFakeInput): Record<string, unknown> {
  const kind = miscFakeCase(input.memo);
  const n = Math.max(1, input.photoCount);
  const first = input.step === 'first';
  const m1 = input.m[0] ?? 'm1';
  const groups = fakeGroups(n, 3).slice(0, 3);
  const facts = first ? factsFor(n) : [];
  const p = first ? facts.map((f) => `p${f.photo}`) : input.p;
  const wrap = (draft: Record<string, unknown>) => (first ? { facts, groups, questions: [], draft } : { draft });

  if (kind === '되묻기') {
    if (first) return { facts, groups, questions: QUESTIONS };
    const a1 = input.a.includes('a1');
    return wrap({
      title: '가짜 응답 센터 교실 꾸미기',
      summary: '센터 교실을 계절에 맞게 꾸민 모습을 전합니다.',
      intro: [S('센터 교실을 새로 꾸몄습니다.', [m1])],
      steps: [{ photos: groups[0] ?? [1], sentences: [S(a1 ? '계절을 맞아 교실 창문을 함께 꾸몄습니다.' : '교실 창문을 꾸민 모습입니다.', a1 ? ['a1'] : stepFrom(groups[0] ?? [1], p, m1))] }],
      closing: [S('달라진 교실에서 수업을 이어 갑니다.', [m1])],
      cover_index: fakeCover(n),
    });
  }

  if (kind === '섞임') {
    return wrap({
      title: '가짜 응답 김가짜 학생의 만점 축하',
      summary: '가짜중학교 학생들이 함께한 자리입니다.',
      intro: [S('12월 24일 김가짜 학생이 교실을 꾸몄습니다.', [m1])],
      steps: [{ photos: groups[0] ?? [1], sentences: [S('시험에서 100점을 받은 학생들이 모였습니다.', stepFrom(groups[0] ?? [1], p, m1))] }],
      closing: [S('정말 최고의 하루였습니다!', [m1])],
      cover_index: fakeCover(n),
    });
  }

  const lines = [
    ['창문에 종이 장식을 붙여 교실을 꾸몄습니다.', '밝은 색 장식이 들어오는 햇빛과 어울려 교실이 한결 환해졌습니다.'],
    ['복도 게시판에도 그림을 붙여 오가며 볼 수 있게 했습니다.'],
    ['새로 들인 실험 도구를 책상 위에 가지런히 두었습니다.'],
  ];
  const draft: Record<string, unknown> = {
    title: '가짜 응답 새로 꾸민 센터 교실',
    summary: '창문과 게시판을 꾸민 센터 교실 모습을 사진으로 전합니다.',
    intro: [S('센터 교실을 새로 꾸몄습니다.', [m1, ...p.slice(0, 1)])],
    steps: groups.map((g, i) => ({ photos: g, sentences: lines[i % lines.length].map((t) => S(t, stepFrom(g, p, m1))) })),
    closing: [S('달라진 교실에서 수업을 이어 갑니다.', [m1]), S('꾸민 자리는 수업을 오가며 누구나 볼 수 있습니다.', [m1])],
    cover_index: fakeCover(n),
  };
  if (kind === '근거없음') {
    draft.intro = [S('센터 교실을 새로 꾸몄습니다.', [])];
    const s0 = (draft.steps as { sentences: unknown[] }[])[0];
    if (s0) s0.sentences = [S('창문을 꾸몄습니다.', ['p99'])];
  }
  return wrap(draft);
}
