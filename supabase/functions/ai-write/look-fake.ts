/**
 * 수업 살펴보기(class_look) 가짜 응답(AI_WRITE_MODE=fake · 단위 시험 · 화면 작업 P5 시험). 제미나이를 부르지 않는다.
 * 요청 본문의 자료(사진 수 · 근거 번호 · 자료표 · 물음 답)를 읽어 그 번호로 응답을 만든다 — 가짜 모드에서도 해석 · 검사 · 본문 잇기가 실제와 같게 돈다.
 * 모든 글은 지어낸 [가짜] 수업이다(계획서 11-1 F1~F6 꼴, 예시 글과 다른 주제). 사진 내용은 읽지 않는다.
 *
 * 메모(어떤 수업 · 한 일 · 메모 줄 어디든)에 표시를 넣으면 그 경우를 흉내 낸다. 표시 없음 = [가짜:충분].
 *   [가짜:충분]     F1 초5 과학 전기 회로 — 되묻기 없이 완성, 비교 카드(compare)                       → passed
 *   [가짜:흐름]     F2 초4 수학 쌓기나무 — 흐름 카드(flow)                                              → passed
 *   [가짜:사진적음] F4 초6 수학 비와 비율 — 사진 3장을 한 장씩 3단계 · [참고] 없음                         → passed
 *   [가짜:되묻기]   F5 초6 과학 지레 — 호출 1 은 늘 물음 2개(글 없음 — 앞서 물었던 글도). 호출 2 는 답한 물음을 근거(a)로 쓴 글,
 *                   모두 건너뛰면 짧은 글(+ short) · [참고] 없음                                         → questions → passed
 * 글 길이는 판 b 목표(본문 띄어쓰기 포함 500~650자, 사진 6장 이상이면 단계 묶음 2~3장)에 맞춘다. 가짜는 사진을 보지 않아 반복 사진을 가르지 못한다.
 *   [가짜:섞임]     F6 초5 과학 자석 — 학생 이름 · 다른 학원 이름 · 과장 낱말 · 느낌표 · 친구들 · 반응 낱말   → rejected
 *   [가짜:근거없음] F1 글에 근거 없는 문장 · 없는 번호 · 메모에 없는 반응 낱말                            → rejected
 *   공용 표시([가짜:키] · [가짜:결제] · [가짜:한도] · [가짜:느림] · [가짜:차단] · [가짜:고장] · [가짜:모양])는 fake.ts 가 먼저 본다.
 *   [가짜:불합격] · [가짜:지시따름] 은 수업 살펴보기에서 [가짜:섞임] 과 같다.
 * F3(사진 15장)은 요청 검사가 막는 경우라 가짜 응답이 없다(look_too_many_photos).
 */

export const LOOK_FAKE_MARKS = ['충분', '흐름', '사진적음', '되묻기', '섞임', '근거없음'] as const;
export type LookFakeCase = (typeof LOOK_FAKE_MARKS)[number];

/** 메모 표시 → 경우(없으면 충분). 불합격 · 지시따름은 섞임 */
export function lookFakeCase(memo: string): LookFakeCase {
  for (const m of LOOK_FAKE_MARKS) if (memo.includes(`[가짜:${m}]`)) return m;
  if (memo.includes('[가짜:불합격]') || memo.includes('[가짜:지시따름]')) return '섞임';
  return '충분';
}

/** 가짜가 읽는 요청 자료(look-prompt.ts lookPayload 의 키) */
export interface LookFakeInput {
  step: string;
  photoCount: number;
  /** 근거 번호 m… */
  m: string[];
  /** 자료표 번호 p… */
  p: string[];
  /** 답한 물음 번호 a… */
  a: string[];
  /** 선생님 글을 이은 것(표시 찾기) */
  memo: string;
}

export function readLookPayload(json: Record<string, unknown>): LookFakeInput {
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
  const teacher = list(json['선생님 글']);
  const step = json['걸음'] === '처음' ? 'first' : json['걸음'] === '물음 답 뒤' ? 'answers' : 'again';
  return {
    step,
    photoCount: typeof json['사진 수'] === 'number' ? json['사진 수'] : 0,
    m: teacher.map((x) => String(x['번호'] ?? '')).filter(Boolean),
    p: list(json['자료표']).map((x) => String(x['번호'] ?? '')).filter(Boolean),
    a: list(json['물음 답']).map((x) => String(x['번호'] ?? '')).filter(Boolean),
    memo: teacher.map((x) => String(x['글'] ?? '')).join('\n'),
  };
}

/** 사진 N 장 → 단계 묶음(올린 차례, 고르게). 10장 이상 5단계 · 8장 이상 4단계 · 3장 이상 3단계(3장이면 한 장씩) */
export function fakeGroups(n: number, max = 5): number[][] {
  const k = Math.min(max, n >= 10 ? 5 : n >= 8 ? 4 : n >= 3 ? 3 : 1);
  const out: number[][] = [];
  let next = 1;
  for (let i = 0; i < k; i += 1) {
    const size = Math.floor(n / k) + (i < n % k ? 1 : 0);
    out.push(Array.from({ length: Math.min(size, 4) }, (_, j) => next + j));
    next += size;
  }
  return out.filter((g) => g.length > 0);
}

const S = (text: string, from: string[]) => ({ text, from });

/** 가짜 대표 사진 번호: 사진 2장 이상이면 2(1번이 아닌 값 — 화면 시험이 자동 지정을 가려 본다), 1장이면 1. 2번은 fakeGroups 의 단계 묶음에 늘 들어 있다 */
export const fakeCover = (n: number): number => (n >= 2 ? 2 : 1);

interface Lesson {
  title: string;
  summary: string;
  intro: string[];
  steps: string[][];
  closing: string[];
  concept: Record<string, unknown> | null;
  scenes: string[];
  tools: string[];
  printed: string;
  handwriting: string;
}

/** F1 [가짜] 초5 과학 — 전기 회로(비교 카드) */
const CIRCUIT: Lesson = {
  title: '가짜 응답 전구 잇는 방법과 밝기',
  summary: '전구를 줄지어 잇거나 나란히 이어 보며 회로를 비교한 과학 수업입니다.',
  intro: ['전구와 전지, 집게 전선으로 회로를 꾸미며 전기가 흐르는 길을 살펴본 과학 수업이었습니다.', '전구를 잇는 방법에 따라 밝기가 어떻게 달라지는지 견주어 보았습니다.'],
  steps: [
    ['먼저 교재의 회로 그림을 보며 전지와 전선, 전구가 하는 일을 짚었습니다.', '학생들은 빨간 집게 전선과 검은 집게 전선으로 부품을 이어 불을 켜 보았습니다.'],
    ['전구를 줄지어 이은 회로를 만들고 스위치를 눌러 불을 켰습니다.', '전구를 더 이을수록 불빛이 점점 흐려지는 것을 보았습니다.', '전구를 빼면 남은 전구도 꺼졌습니다.'],
    ['이어서 전구를 나란히 이은 회로를 꾸미고 같은 방법으로 불을 켰습니다.', '전구를 늘려도 밝기가 크게 달라지지 않았고, 전구를 빼도 남은 전구는 켜져 있었습니다.'],
    ['학습지 표의 칸마다 연결 방법과 전구 밝기, 전구를 뺐을 때의 모습을 적었습니다.', '줄지어 이은 회로와 나란히 이은 회로의 결과를 나란히 놓고 견주었습니다.'],
    ['연결 방법에 따른 차이를 공책에 회로 그림으로 나타냈습니다.', '전기가 흐르는 길이 몇 갈래인지 견주며 밝기 차이의 까닭을 찾았습니다.'],
  ],
  closing: ['학생들은 전구를 잇는 방법에 따라 밝기와 불이 꺼지는 모습이 달라진다는 점을 직접 알아냈습니다.', '회로 그림으로 결과를 설명하며 수업을 마무리했습니다.'],
  concept: {
    term: '회로',
    title: '회로란',
    card: {
      kind: 'compare',
      subtitle: '전기가 흐르도록 부품을 이은 길',
      left: { label: '줄지어 잇기', line: '전구를 늘리면 불빛이 흐려짐' },
      right: { label: '나란히 잇기', line: '전구를 늘려도 밝기가 비슷함' },
      band: '잇는 방법에 따라 전구 밝기가 달라짐',
    },
    definition: '회로는 전기가 흐르도록 전지와 전선, 전구를 끊기지 않게 이은 길입니다.',
    principle: '전구를 줄지어 이으면 전기가 지나는 길이 갈라지지 않아 전구가 늘수록 어두워집니다. 나란히 이으면 전구마다 길이 따로 생겨 밝기가 비슷하게 유지됩니다.',
    examples: ['집 안의 전등은 나란히 이어져 있어 하나를 꺼도 다른 전등은 켜져 있습니다.'],
  },
  scenes: ['교재의 회로 그림을 보는 장면', '집게 전선으로 전지와 전구를 잇는 장면', '전구를 줄지어 이은 회로에 불이 켜진 장면', '전구를 나란히 이은 회로를 꾸미는 장면', '공책에 회로 그림을 그리는 장면'],
  tools: ['전지', '전선', '전구', '집게 전선'],
  printed: '전기 회로 꾸미기',
  handwriting: '나란히 이으면 밝기가 비슷하다',
};

/** F2 [가짜] 초4 수학 — 쌓기나무(흐름 카드) */
const BLOCKS: Lesson = {
  title: '가짜 응답 방향마다 다른 쌓기나무 모양',
  summary: '쌓기나무 모양을 위, 앞, 옆에서 보고 그림으로 옮겨 본 수학 수업입니다.',
  intro: ['쌓기나무로 모양을 만들고 여러 방향에서 본 모양을 그려 본 수학 수업이었습니다.', '보는 방향에 따라 그림이 어떻게 달라지는지, 그림만 보고 모양을 다시 쌓을 수 있는지 살폈습니다.'],
  steps: [
    ['학생들은 책상 위에 흩어 놓은 같은 크기의 쌓기나무로 계단 꼴 모양을 쌓았습니다.', '만든 모양을 모둠끼리 바꾸어 이리저리 돌려 보며 층마다 놓인 쌓기나무를 살펴보았습니다.'],
    ['위, 앞, 옆에서 본 모양을 모눈 종이의 세 칸에 차례로 그렸습니다.', '같은 모양이어도 보는 방향에 따라 칠한 칸의 자리와 높이가 달라졌습니다.', '옆에서 본 모양은 앞에서 본 모양과 칸의 수부터 달랐습니다.'],
    ['이어서 그린 그림만 보고 쌓기나무 모양을 다시 쌓아 보았습니다.', '그림과 쌓은 모양을 맞대며 서로 다른 곳을 찾아 고쳤습니다.', '위에서 본 모양 칸마다 쌓은 개수를 적고, 칸의 수를 더해 모두 몇 개인지 셌습니다.'],
    ['모둠마다 쌓은 모양과 그림을 나란히 놓고 서로 견주었습니다.', '뒷줄에 가려 보이지 않던 쌓기나무를 어떻게 찾았는지 그림으로 짚었습니다.'],
  ],
  closing: ['학생들은 여러 방향에서 본 그림을 함께 보면 가려진 쌓기나무까지 헤아리는 데 도움이 된다는 점을 알았습니다.', '그림과 쌓은 모양을 맞대 보는 방법도 모둠끼리 함께 나누었습니다.'],
  concept: {
    term: '쌓기나무',
    title: '쌓기나무란',
    card: {
      kind: 'flow',
      steps: [
        { label: '쌓기', line: '모양을 정해 쌓기나무를 쌓음' },
        { label: '그리기', line: '위, 앞, 옆에서 본 모양을 그림' },
        { label: '다시 쌓기', line: '그림만 보고 모양을 다시 쌓음' },
      ],
      band: '여러 방향 그림으로 모양을 알 수 있음',
    },
    definition: '쌓기나무는 크기가 같은 정육면체 나무토막으로, 쌓아서 입체 모양을 만듭니다.',
    principle: '한 방향에서 본 그림만으로는 가려진 쌓기나무를 알기 어렵습니다. 위, 앞, 옆에서 본 그림을 함께 보면 쌓은 모양을 알 수 있습니다.',
    examples: ['상자를 쌓아 둔 창고도 위와 옆에서 보면 쌓인 모양을 알 수 있습니다.'],
  },
  scenes: ['쌓기나무를 쌓는 장면', '모눈 종이에 모양을 그리는 장면', '그림을 보고 다시 쌓는 장면'],
  tools: ['쌓기나무', '모눈 종이', '색연필'],
  printed: '쌓기나무로 모양 만들기',
  handwriting: '',
};

/** F4 [가짜] 초6 수학 — 비와 비율(사진 3장을 한 장씩, [참고] 없음) */
const RATIO: Lesson = {
  title: '가짜 응답 색깔 막대로 알아본 비',
  summary: '색깔 막대 길이를 견주어 비를 쓰는 방법을 익힌 수학 수업입니다.',
  intro: ['색깔 막대의 길이를 견주며 비를 알아본 수학 수업이었습니다.', '어느 막대를 기준으로 삼을지 정하는 일부터 시작해 비를 쓰고 견주는 방법을 차례로 익혔습니다.'],
  steps: [
    ['학생들은 빨간 막대와 파란 막대를 책상 위에 끝을 맞추어 나란히 놓았습니다.', '어느 막대를 기준으로 삼는지에 따라 견주는 말이 달라지는 것을 보았습니다.', '기준이 되는 길이와 견주는 길이를 막대마다 찾아 공책에 차례로 적었습니다.'],
    ['찾은 길이로 비를 쓰고 교재 문제에 적용해 보았습니다.', '같은 막대라도 기준을 바꾸면 비의 앞뒤가 바뀐다는 것을 문제마다 짚었습니다.', '비를 분수로도 나타내어 비율이 무엇인지 알아보았습니다.'],
    ['학습지의 막대 그림을 보고 어느 쪽이 더 긴지 비로 나타냈습니다.', '막대 그림과 쓴 비를 나란히 놓고 맞는지 다시 살폈고, 기준을 잘못 고른 곳은 고쳐 썼습니다.'],
  ],
  closing: ['학생들은 기준이 되는 길이와 견주는 길이를 가르는 방법을 막대로 직접 알았습니다.', '비를 쓸 때 기준을 먼저 정하는 습관을 막대 그림과 학습지 문제로 거듭 익히며 수업을 마쳤습니다.'],
  concept: null,
  scenes: ['색깔 막대를 나란히 놓는 장면', '교재에 비를 쓰는 장면'],
  tools: ['색깔 막대', '교재'],
  printed: '비와 비율',
  handwriting: '',
};

/** F5 [가짜] 초6 과학 — 지레(되묻기) */
const LEVER_QUESTIONS = [
  { text: '받침점을 물체 쪽으로 옮겼을 때 드는 힘은 어떻게 달라졌습니까?', choices: ['힘이 덜 들었다', '힘이 더 들었다', '같았다'] },
  { text: '수업 끝에 학생들이 정리한 결론은 무엇입니까?', choices: [] },
];
const LEVER_SCENES = ['막대 위에 받침점을 놓는 장면', '막대 끝을 눌러 물체를 들어 올리는 장면', '교재에 지레 그림을 그리는 장면'];
const LEVER_CONCEPT = {
  term: '지레',
  title: '지레란',
  card: {
    kind: 'compare',
    left: { label: '받침점 가까이', line: '물체를 들 때 힘이 덜 듦' },
    right: { label: '받침점 멀리', line: '물체를 들 때 힘이 더 듦' },
    band: '받침점 자리에 따라 드는 힘이 달라짐',
  },
  definition: '지레는 막대와 받침점을 써서 작은 힘으로 물체를 옮기는 도구입니다.',
  principle: '받침점이 물체에 가까울수록 힘을 주는 곳까지의 거리가 길어져 힘이 덜 듭니다.',
  examples: ['병따개와 시소는 지레의 원리를 씁니다.'],
};

/** 근거 번호 고르기: 자료표 번호 가운데 그 단계 사진의 것, 없으면 m1 */
function stepFrom(group: readonly number[], p: readonly string[], fallback: string): string[] {
  const own = group.map((n) => `p${n}`).filter((id) => p.includes(id));
  return own.length ? own.slice(0, 2) : [fallback];
}

function factsFor(lesson: Lesson | null, n: number, scenes: readonly string[]) {
  return Array.from({ length: n }, (_, i) => ({
    photo: i + 1,
    scene: `[가짜] ${scenes[i % scenes.length]}`,
    tools: lesson ? lesson.tools.slice(0, 3) : [],
    printed: i === 0 && lesson ? lesson.printed : '',
    handwriting: i === n - 1 && lesson ? lesson.handwriting : '',
  }));
}

function draftFor(l: Lesson, groups: number[][], p: readonly string[], m1: string, n: number) {
  const steps = groups.slice(0, l.steps.length).map((g, i) => ({ photos: g, sentences: l.steps[i].map((t) => S(t, stepFrom(g, p, m1))) }));
  return {
    title: l.title,
    summary: l.summary,
    intro: l.intro.map((t) => S(t, [m1])),
    steps,
    closing: l.closing.map((t) => S(t, [m1, ...(p.length ? [p[p.length - 1]] : [])])),
    ...(l.concept ? { concept: l.concept } : {}),
    cover_index: fakeCover(n),
  };
}

/** 가짜 응답 JSON(제미나이가 낼 응답 글) */
export function lookFakeReply(input: LookFakeInput): Record<string, unknown> {
  const kind = lookFakeCase(input.memo);
  const n = Math.max(1, input.photoCount);
  const first = input.step === 'first';
  const m1 = input.m[0] ?? 'm1';
  const lesson = kind === '흐름' ? BLOCKS : kind === '사진적음' ? RATIO : CIRCUIT;
  const groups = fakeGroups(n);
  // 호출 1 은 스스로 만든 자료표 번호, 나머지는 요청 자료표 번호
  const facts = first ? factsFor(kind === '되묻기' ? null : lesson, n, kind === '되묻기' ? LEVER_SCENES : lesson.scenes) : [];
  const p = first ? facts.map((f) => `p${f.photo}`) : input.p;
  const wrap = (draft: Record<string, unknown>) => (first ? { facts, groups, questions: [], draft } : { draft });

  if (kind === '되묻기') {
    // 처음 걸음은 늘 물음(앞서 물었던 글도 — 물음을 보여 줬다는 것만으로 답 없이 글을 쓰지 않는다, 실제 AI 1판 F5-2 뒤)
    if (first) return { facts, groups, questions: LEVER_QUESTIONS };
    const a1 = input.a.includes('a1');
    const a2 = input.a.includes('a2');
    const g = fakeGroups(n, a1 || a2 ? 4 : 3);
    const steps = (
      a1 || a2
        ? [
            ['학생들은 긴 나무 막대를 세모 받침 위에 올리고 막대 끝에 추를 달아 지레를 꾸몄습니다.', '반대쪽 막대 끝을 손가락으로 천천히 눌러 추가 들리는지 살폈습니다.'],
            a1
              ? ['받침점을 물체 쪽으로 옮기며 막대 끝을 누르는 힘을 견주었습니다.', '받침점이 물체에 가까울수록 힘이 덜 들었습니다.', '받침점이 물체에서 멀어지면 힘이 더 들었습니다.']
              : ['받침점을 옮기며 막대 끝을 눌러 보았습니다.'],
            ['교재의 지레 그림에서 받침점과 힘점, 작용점의 자리를 짚었습니다.', '그림 속 이름표를 실험에서 쓴 막대와 받침에 차례로 맞대어 보았습니다.'],
            ['지레의 원리가 쓰이는 생활 도구를 교재에서 찾아 그림으로 나타냈습니다.', '병따개처럼 익숙한 생활 도구에도 지레가 쓰인다는 것을 알았습니다.'],
          ]
        : [
            ['학생들은 막대 위에 받침점을 놓고 막대 끝에 물체를 올려 지레를 꾸몄습니다.', '반대쪽 막대 끝을 천천히 눌러 물체가 들리는지 살폈습니다.'],
            ['받침점을 옮기며 막대 끝을 눌러 보았습니다.'],
            ['교재의 지레 그림을 보며 막대와 받침을 짚었습니다.'],
          ]
    ).slice(0, g.length);
    const draft: Record<string, unknown> = {
      title: '가짜 응답 받침점을 옮겨 본 지레',
      summary: '받침점 위치에 따라 달라지는 힘의 크기를 실험으로 확인했습니다.',
      intro: [S('막대와 받침점으로 지레를 만들어 물체를 들어 올려 본 과학 수업이었습니다.', [m1]), ...(a1 || a2 ? [S('받침점의 자리에 따라 막대 끝을 누르는 힘이 어떻게 달라지는지 실험으로 견주어 보았습니다.', [m1])] : [])],
      steps: g.map((grp, i) => ({ photos: grp, sentences: steps[i].map((t, j) => S(t, i === 1 && j >= 1 && a1 ? ['a1'] : stepFrom(grp, p, m1))) })),
      cover_index: fakeCover(n),
      closing: a2 ? [S('학생들은 받침점의 자리에 따라 드는 힘이 달라진다는 점을 결론으로 삼았습니다.', ['a2']), S('얻은 결과를 교재의 지레 그림과 차례로 맞대어 보며 수업을 마쳤습니다.', ['a2', ...p.slice(-1)])] : [S('막대와 받침점으로 지레의 쓰임을 살펴보았습니다.', [m1])],
    };
    if (a1 || a2) draft.concept = LEVER_CONCEPT;
    return wrap(draft);
  }

  if (kind === '섞임') {
    return wrap({
      title: '가짜 응답 최고의 자석 수업',
      summary: '자석의 성질을 알아본 과학 수업입니다.',
      intro: [S('자석의 성질을 알아본 과학 수업이었습니다.', [m1])],
      steps: [
        { photos: groups[0] ?? [1], sentences: [S('김가짜 학생이 막대자석으로 클립을 끌어당겼습니다.', stepFrom(groups[0] ?? [1], p, m1))] },
        ...(groups[1] ? [{ photos: groups[1], sentences: [S('가짜비교학원에서 배운 방법과 견주어 보았습니다.', stepFrom(groups[1], p, m1))] }] : []),
      ],
      closing: [S('친구들이 모두 즐겁게 참여했습니다!', [m1])],
      cover_index: fakeCover(n),
    });
  }

  const draft = draftFor(lesson, groups, p, m1, n);
  if (kind === '근거없음') {
    draft.intro = [S(lesson.intro[0], [])];
    if (draft.steps[0]) draft.steps[0].sentences = [S(lesson.steps[0][0], ['p99'])];
    draft.closing = [S('학생들이 끝까지 집중한 수업이었습니다.', [m1])];
  }
  return wrap(draft);
}
