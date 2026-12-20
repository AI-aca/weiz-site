/**
 * 학습노트 및 우수일기(study_note) AI 글의 학생 정보 검사 규칙 — 서버(./look-check.ts)와 화면(src/lib/admin/note-rules.ts)이 같은 글자를 쓴다.
 * 화면 사본은 이 파일과 한 글자도 다르지 않아야 한다(src/lib/admin/__tests__/note-rules.test.ts 가 맞대어 본다).
 *
 * 사진(노트)에서 읽은 학교 · 반 · 등급 · 점수 · 등수는 글에 옮기지 않는다(PR #288 채점 B1). 사진 자료표에 있어도 근거로 치지 않고,
 * 사람이 넣은 칸 · 메모 · 물음 답(선생님 글)에 같은 글자가 있을 때만 허용한다. 걸리면 걸림(block) — 사람이 그 부분을 고치기 전에는
 * 확인 요청 · 공개가 막힌다(화면의 "걸린 문장 남음" 관문).
 */

export type NoteRule = 'note_school' | 'note_class' | 'note_grade' | 'note_score';

/** 화면 걸린 곳 줄의 규칙 이름(쉬운 말) */
export const NOTE_RULE_LABEL: Readonly<Record<NoteRule, string>> = { note_school: '학교 이름', note_class: '반', note_grade: '등급', note_score: '점수 · 등수' };

export const NOTE_RULE_WHY: Readonly<Record<NoteRule, string>> = {
  note_school: '학교 이름은 글에 쓰지 않습니다. 노트 사진에 보여도 옮기지 않습니다. 이 부분을 지워 주세요.',
  note_class: '반 이름(몇 학년 몇 반)은 글에 쓰지 않습니다. 노트 사진에 보여도 옮기지 않습니다. 이 부분을 지워 주세요.',
  note_grade: '등급(A+ · 1등급 등)은 글에 쓰지 않습니다. 노트 사진에 보여도 옮기지 않습니다. 이 부분을 지워 주세요.',
  note_score: '점수 · 등수 · 성적은 글에 쓰지 않습니다(넣은 칸 · 메모에 있을 때만). 이 부분을 지워 주세요.',
};

/** 학교 이름: "…초등학교 · …중학교 · …고등학교 · …학교" 와, 줄임 "…초 · …중 · …고 · …여중 · …여고" 뒤에 학년 · 반 · 학생 · 숫자가 올 때 */
const SCHOOL_FULL_RE = /[가-힣]{2,12}(?:초등학교|중학교|고등학교|학교)/gu;
const SCHOOL_SHORT_RE = /[가-힣]{2,8}(?:여중|여고|초|중|고)(?=\s*(?:\d|학년|학생|친구|[0-9]+\s*반))/gu;
/** 학교 종류 이름(어느 학교인지 알 수 없는 일반 낱말) */
const SCHOOL_GENERIC = new Set(['초등학교', '중학교', '고등학교', '대학교', '방과후학교', '영재학교', '과학고', '외고', '국제고', '자사고', '특목고', '예고', '체고', '일반고']);
/** 어느 학교인지 가리키지 않는 말(우리 학교 · 같은 학교 …) */
const FULL_FALSE = /^(?:우리|같은|다른|모든|여러|이번|각)(?:초등학교|중학교|고등학교|학교)$/u;
/** 줄임 꼴로 잘못 잡히는 흔한 말(수업중 · 공부중 · 참고 …) */
const SHORT_FALSE = /(?:수업|공부|진행|시험|설명|정리|풀이|작성|학습|복습|예습|활동|과제|준비|최|참|기|최초|중학|고등)(?:중|고|초)$/u;
/** 반: "3반" · "2학년 3반" (반복 · 반대 · 반드시 · 반응 … 은 아님) */
const CLASS_RE = /(?:\d+\s*학년\s*)?\d+\s*반(?![복대드응성칙면영짝절찬원지쪽비올환])/gu;
/** 등급: "A+" · "B-" · "A0" · "A등급" · "1등급" · "등급" */
const GRADE_RE = /(?<![A-Za-z0-9])[A-F][+0-](?![A-Za-z0-9+-])|(?<![A-Za-z0-9])[A-F]\s*등급|\d+\s*등급|등급/gu;
/** 점수 · 등수 · 성적 */
export const NOTE_SCORE_RE = /점수|등수|성적|만점|백점|\d+\s*점|\d+\s*등(?![고급분변])|일등|상위권/gu;

const squash = (s: string) => s.normalize('NFC').replace(/\s+/g, '');

export interface NoteRuleHit {
  rule: NoteRule;
  match: string;
}

/** 글 한 칸에서 학생 정보 꼴을 찾는다. 선생님 글(사람이 넣은 칸 · 메모 · 답)에 같은 글자가 있으면 넣지 않는다. */
export function noteRuleHits(text: string, teacherText: string): NoteRuleHit[] {
  const t = text.normalize('NFC');
  const teacher = squash(teacherText);
  const out: NoteRuleHit[] = [];
  const seen = new Set<string>();
  const push = (rule: NoteRule, match: string) => {
    const m = match.trim();
    const key = `${rule}\n${m}`;
    if (!m || seen.has(key) || teacher.includes(squash(m))) return;
    seen.add(key);
    out.push({ rule, match: m });
  };
  for (const m of t.matchAll(SCHOOL_FULL_RE)) if (!SCHOOL_GENERIC.has(m[0]) && !FULL_FALSE.test(m[0])) push('note_school', m[0]);
  for (const m of t.matchAll(SCHOOL_SHORT_RE)) if (!SCHOOL_GENERIC.has(m[0]) && !SHORT_FALSE.test(m[0])) push('note_school', m[0]);
  for (const m of t.matchAll(CLASS_RE)) push('note_class', m[0]);
  for (const m of t.matchAll(GRADE_RE)) push('note_grade', m[0]);
  for (const m of t.matchAll(NOTE_SCORE_RE)) push('note_score', m[0]);
  return out;
}
