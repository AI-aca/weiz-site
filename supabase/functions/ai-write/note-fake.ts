/**
 * 학습노트 및 우수일기(study_note) 가짜 응답(AI_WRITE_MODE=fake · 단위 시험 · 화면 시험). 제미나이를 부르지 않는다 — 관리자 점검 1220 (가) 1.
 * 수업 살펴보기 가짜(look-fake.ts)와 같게 요청 자료(사진 수 · 근거 번호 · 자료표 · 물음 답)를 읽어 그 번호로 응답을 만든다. 사진 내용은 읽지 않는다.
 * 모든 글은 지어낸 [가짜] 노트다.
 *
 * 메모(좋은 점 · 단원 · 따라 하기 · 메모 줄 어디든)에 표시를 넣으면 그 경우를 흉내 낸다. 표시 없음 = [가짜:충분].
 *   [가짜:충분]     과학 물질의 상태 노트 — 되묻기 없이 짧은 글                               → passed
 *   [가짜:되묻기]   호출 1 은 늘 물음 2개(글 없음). 호출 2 는 답한 물음을 근거(a)로 쓴 글,
 *                   모두 건너뛰면 더 짧은 글(+ short)                                         → questions → passed
 *   [가짜:섞임]     학생 이름 · 학교 이름 · 점수 · 느낌표 · 칭찬 낱말                          → rejected
 *   [가짜:근거없음] 근거 없는 문장 · 없는 번호                                                → rejected
 *   [가짜:사진학교] 사진 자료표 1번에 "한빛중학교 2학년 3반 · 단원 평가 A+ · 반 2등"이 찍혀 있고 AI 가 그 학교 · 반 · 등급 · 등수를
 *                   글에 옮김(자료표를 근거로 단 문장 — PR #288 채점 B1)                       → rejected(note_school · note_class · note_grade · note_score)
 *   공용 표시([가짜:키] · [가짜:결제] · [가짜:한도] · [가짜:느림] · [가짜:차단] · [가짜:고장] · [가짜:모양])는 fake.ts 가 먼저 본다.
 *   [가짜:불합격] · [가짜:지시따름] 은 [가짜:섞임] 과 같다.
 */
import { fakeCover, fakeGroups, type LookFakeInput } from './look-fake.ts';

export const NOTE_FAKE_MARKS = ['충분', '되묻기', '섞임', '근거없음', '사진학교'] as const;
export type NoteFakeCase = (typeof NOTE_FAKE_MARKS)[number];

export function noteFakeCase(memo: string): NoteFakeCase {
  for (const m of NOTE_FAKE_MARKS) if (memo.includes(`[가짜:${m}]`)) return m;
  if (memo.includes('[가짜:불합격]') || memo.includes('[가짜:지시따름]')) return '섞임';
  return '충분';
}

const S = (text: string, from: string[]) => ({ text, from });

const SCENES = ['개념마다 색을 나눠 적은 쪽', '표로 물질의 상태를 견준 쪽', '그림으로 입자 모습을 그린 쪽'];
const QUESTIONS = [
  { text: '노트에서 가장 먼저 정리한 개념은 무엇인가요?', choices: ['고체 · 액체 · 기체', '입자 모형'] },
  { text: '색을 나눈 기준은 무엇인가요?', choices: [] },
];

/**
 * 마지막 사진의 손글씨 요약. 실제 AI(2026-12-22 시험 N1 · N2)처럼 노트 한 쪽을 통째로 요약해 칸 길이(LOOK_INPUT.factHandwriting 120자)보다 길다 —
 * 서버는 줄을 버리지 않고 잘라 남겨야 그 사진 근거(p 번호)가 통한다(note-live.fixture.mjs · note-handler.test.mjs 실제 응답 시험)
 */
export const FAKE_LONG_HANDWRITING =
  '[가짜] 고체는 모양과 부피가 일정하고 액체는 담는 그릇에 따라 모양이 바뀌며 기체는 모양과 부피가 모두 바뀐다고 적었다. 아래에는 세 상태의 입자 그림을 나란히 그리고 입자 사이 거리와 움직임을 화살표로 견주어 적었으며 색펜으로 낱말을 나눴다.';

/** 사진학교: 노트 머리에 찍힌 학교 · 반 · 등급 · 등수(가짜) */
const PHOTO_SCHOOL = '한빛중학교 2학년 3반 · 단원 평가 A+ · 반 2등';

function factsFor(n: number, school = false) {
  return Array.from({ length: n }, (_, i) => ({
    photo: i + 1,
    scene: `[가짜] ${SCENES[i % SCENES.length]}`,
    tools: ['색펜', '형광펜'],
    printed: i === 0 ? (school ? `물질의 상태 ${PHOTO_SCHOOL}` : '물질의 상태') : '',
    handwriting: i === n - 1 ? FAKE_LONG_HANDWRITING : '',
  }));
}

/** 묶음 안 자료표 번호(없으면 첫 선생님 글) */
function stepFrom(group: readonly number[], p: readonly string[], fallback: string): string[] {
  const own = group.map((n) => `p${n}`).filter((id) => p.includes(id));
  return own.length ? own.slice(0, 2) : [fallback];
}

/** 가짜 응답 JSON(제미나이가 낼 응답 글) */
export function noteFakeReply(input: LookFakeInput): Record<string, unknown> {
  const kind = noteFakeCase(input.memo);
  const n = Math.max(1, input.photoCount);
  const first = input.step === 'first';
  const m1 = input.m[0] ?? 'm1';
  const groups = fakeGroups(n, 3).slice(0, 3);
  const facts = first ? factsFor(n, kind === '사진학교') : [];
  const p = first ? facts.map((f) => `p${f.photo}`) : input.p;
  const wrap = (draft: Record<string, unknown>) => (first ? { facts, groups, questions: [], draft } : { draft });
  const lastP = p.length ? [p[p.length - 1]] : [];

  if (kind === '되묻기') {
    if (first) return { facts, groups, questions: QUESTIONS };
    const a1 = input.a.includes('a1');
    return wrap({
      title: '가짜 응답 색으로 나눠 정리한 상태 변화 노트',
      summary: '개념마다 색을 나눠 한눈에 보이게 정리한 노트입니다.',
      intro: [S('물질의 상태를 정리한 과학 노트입니다.', [m1])],
      steps: [{ photos: groups[0] ?? [1], sentences: [S(a1 ? '고체 · 액체 · 기체를 먼저 나눠 적고 뜻을 짧게 정리했습니다.' : '개념마다 색을 나눠 적었습니다.', a1 ? ['a1'] : stepFrom(groups[0] ?? [1], p, m1))] }],
      closing: [S('개념마다 색을 나눠 한눈에 보이는 점이 좋습니다.', [m1])],
      cover_index: fakeCover(n),
    });
  }

  if (kind === '섞임') {
    return wrap({
      title: '가짜 응답 김가짜 학생의 만점 노트',
      summary: '가짜중학교 학생이 정리한 노트입니다.',
      intro: [S('김가짜 학생이 정리한 과학 노트입니다.', [m1])],
      steps: [{ photos: groups[0] ?? [1], sentences: [S('시험에서 100점을 받은 비결이 담긴 노트입니다.', stepFrom(groups[0] ?? [1], p, m1))] }],
      closing: [S('정말 열심히 정리한 최고의 노트입니다!', [m1])],
      cover_index: fakeCover(n),
    });
  }

  const steps = [
    ['개념마다 색을 나눠 적어 고체 · 액체 · 기체가 한눈에 보입니다.', '중요한 낱말에는 형광펜으로 표시했습니다.'],
    ['고체 · 액체 · 기체를 표로 나란히 놓고 모양과 부피를 견주어 적었습니다.'],
    ['입자 모습을 그림으로 그려 상태마다 입자 사이가 어떻게 다른지 나타냈습니다.'],
  ];
  const draft: Record<string, unknown> = {
    title: '가짜 응답 색과 표로 정리한 물질의 상태 노트',
    summary: '개념마다 색을 나누고 표와 그림으로 정리한 과학 노트입니다.',
    intro: [S('물질의 상태를 정리한 과학 노트입니다.', [m1, ...p.slice(0, 1)])],
    steps: groups.map((g, i) => ({ photos: g, sentences: steps[i % steps.length].map((t) => S(t, stepFrom(g, p, m1))) })),
    closing: [
      S('개념마다 색을 나눠 한눈에 보이는 점이 이 노트의 좋은 점입니다.', [m1]),
      // 집에서 따라 하기도 합니다체 서술 말끝("~해 볼 수 있습니다") — 실제 AI 가 낸 "~해 보시기 바랍니다"는 막힌다(note-prompt LOOK_REQUEST_RULE)
      S('집에서도 배운 개념을 색으로 나눠 적고 표로 견주어 볼 수 있습니다.', [m1, ...lastP]),
    ],
    cover_index: fakeCover(n),
  };
  if (kind === '사진학교') {
    const p1 = p.slice(0, 1);
    draft.summary = '한빛중학교 학생이 개념마다 색을 나눠 정리한 과학 노트입니다.';
    draft.intro = [S('한빛중 3반 학생이 물질의 상태를 정리한 과학 노트입니다.', [m1, ...p1])];
    draft.closing = [S('단원 평가에서 A+ 등급과 반 2등을 받은 노트입니다.', [m1, ...p1]), ...(draft.closing as unknown[]).slice(0, 1)];
  }
  if (kind === '근거없음') {
    draft.intro = [S('물질의 상태를 정리한 과학 노트입니다.', [])];
    const s0 = (draft.steps as { sentences: unknown[] }[])[0];
    if (s0) s0.sentences = [S('개념마다 색을 나눠 적었습니다.', ['p99'])];
  }
  return wrap(draft);
}
