/**
 * 알맹이 낱말 대조(PR 310 채점 감점 −2 — "숫자 없는 지어낸 사실이 아무 근거 번호나 달면 통과"). 순수 모듈.
 *
 * 문장에서 알맹이 낱말(명사 — 조사를 떼고, "~합니다 · ~입니다"의 앞 낱말도)을 뽑아, 그 문장이 단 근거 줄에 같은 글자(두 글자 조각 하나 이상)가 있는지 본다.
 * 근거 줄에 없는 낱말이 남으면 그 낱말을 돌려준다("참가비는 따로 받지 않습니다" · "특강은 강당에서 진행합니다" · "셔틀버스를 운행합니다").
 * 형태소 분석기가 아니라 낱말 끝 모양으로 고르는 규칙이다. 놓치는 꼴(술어로 보아 건너뛴 낱말)은 있어도, 흔한 일반 낱말(GENERIC_WORDS)은 묻지 않는다.
 *
 * 어디에 쓰는가(2026-12-16~22 실제 응답 기록 214건 · 고정 묶음으로 돌려 본 결과 — 보고서 newsletter-ai-1222):
 *   unsupportedFacts(사실 주장 낱말, 막음): 소식지(문장마다 단 근거 줄과) · 사진 세 틀(문장마다 단 근거 줄 + 선생님 글과, 수업 물건 CLASS_THING_FACTS 는 뺌) ·
 *     학급개설안내 · 설명회 · 일반 공지(입력 글 전체와). 실제 응답 본문 문장 2565개에서 잘못 걸린 것 0건.
 *   ungroundedWords(일반 알맹이 낱말, 경고만): 소식지만. 사진 세 틀은 사진에 보이는 것(색 · 펜 · 줄 · 칸)을 쓴 문장, 일반 공지 · 설명회는
 *     메모를 바꿔 말한 문장(조정 · 변경 등)이 실제 응답에서 많이 걸려 막을 수 없었다 — 소식지도 화면 노란 확인으로만 둔다.
 */

/** 조사(긴 것 먼저) */
const JOSA = [
  '에서는', '에게는', '으로는', '으로도', '에서도', '까지는', '부터는', '이라도', '이라는', '에서', '에게', '께서', '한테', '으로', '까지', '부터', '마다', '처럼', '보다', '이나', '이랑',
  '라도', '와', '과', '은', '는', '이', '가', '을', '를', '의', '에', '도', '로', '만', '랑',
];
/** "~하다 · ~되다" 끝(앞 낱말이 명사 — 진행합니다 → 진행) */
const HADA_RE = /^(.{2,}?)(?:하겠습니다|했습니다|합니다|됩니다|되었습니다|됐습니다|해야|해서|하여|하면|하며|하고|하는|하던|하게|하지|해|한|할|된|되는|되어|돼)$/u;
/** 서술격 조사 끝(프로그램입니다 → 프로그램) */
const COPULA_RE = /^(.{2,}?)(?:이었습니다|였습니다|입니다|이며|이고|이라|이다)$/u;
/** 그 밖의 술어 끝(뜻 낱말이 아님 — 건너뜀) */
const PREDICATE_RE = /(?:니다|니까|세요|어요|아요|해요|지요|네요|려고|도록|지만|면서|으며|으면|아서|어서|여서|거나|든지|겠|었|았|고|며|서|게|지|면|요|다|[아어여워와겨춰려쳐져해돼봐줘써펴켜혀]|[한할던인운런른은는된될])$/u;

/** 묻지 않는 일반 낱말(글 짜임 · 센터 · 사람 부름 · 때 없는 일반어). 두 글자 이상만 */
export const GENERIC_WORDS = [
  '센터', '학생', '학생들', '학부모', '보호자', '가정', '소식', '소식지', '안내', '내용', '이번', '함께', '모두', '여러', '다양', '자리', '동안', '위해', '따로', '바로', '우리',
  '이용', '운영', '진행', '준비', '참여', '시간', '수업', '과정', '방법', '도움', '마련', '정리', '소개', '확인', '문의', '일정', '계획', '활동', '모습', '공부', '학습', '이후',
  '처음', '마지막', '새로', '그대로', '한눈', '궁금', '필요', '이어', '계속', '차례', '하나', '사항', '부분', '관련', '대상', '선생님', '아이', '아이들', '여러분', '모든', '각자',
  '가운데', '사이', '정도', '이상', '이하', '앞서', '먼저', '다음', '지금', '앞으로', '그동안', '또한', '이처럼', '그래서', '그리고', '하지만', '전합니다', '알립니다',
  '무엇', '어떤', '무슨', '어느', '프로그램',
] as const;

const squash = (s: string) => s.normalize('NFC').replace(/\s+/gu, '');
const GENERIC = new Set<string>(GENERIC_WORDS);

function stripJosa(w: string): string {
  for (const j of JOSA) if (w.length > j.length && w.endsWith(j)) return w.slice(0, -j.length);
  return w;
}

/** 문장 → 알맹이 낱말 후보(두 글자 이상, 일반 낱말 뺌) */
export function coreWords(sentence: string): string[] {
  const out: string[] = [];
  for (const raw of sentence.normalize('NFC').split(/[^\p{Script=Hangul}A-Za-z0-9]+/u)) {
    if (!/\p{Script=Hangul}/u.test(raw)) continue;
    let w = raw;
    const hada = HADA_RE.exec(w);
    const cop = COPULA_RE.exec(w);
    if (hada) w = hada[1];
    else if (cop) w = cop[1];
    else {
      w = stripJosa(w);
      if (w === raw && PREDICATE_RE.test(w)) continue;
    }
    w = stripJosa(w);
    if ([...w].length < 2 || GENERIC.has(w) || out.includes(w)) continue;
    out.push(w);
  }
  return out;
}

/** 두 글자 조각 하나 이상이 근거 글(빈칸 뺀)에 있는가 */
function grounded(word: string, sourceSquash: string): boolean {
  const cs = [...word];
  for (let i = 0; i + 1 < cs.length; i += 1) if (sourceSquash.includes(cs[i] + cs[i + 1])) return true;
  return false;
}

/** 문장의 알맹이 낱말 가운데 근거 글에 없는 것 */
export function ungroundedWords(sentence: string, sourceText: string): string[] {
  const src = squash(sourceText);
  return coreWords(sentence).filter((w) => !grounded(w, src));
}

/**
 * 자료에 없으면 막는 "사실 주장" 낱말(비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상). 문장에 있고 근거 글에 같은 글자가 없으면 지어낸 사실로 본다.
 * 한 글자 낱말 · 다른 낱말 안에 흔히 들어가는 조각은 넣지 않는다(look-rules.ts THING_WORDS 와 같은 원칙).
 */
export const FACT_WORDS = [
  // 비용
  '참가비', '수강료', '교재비', '재료비', '회비', '비용', '무료', '유료', '할인', '환불', '납부금', '원비', '장학금', '수업료',
  // 장소
  '강당', '체육관', '운동장', '세미나실', '강의실', '회의실', '야외', '공원', '도서관', '온라인', '화상', '비대면', 'Zoom', 'ZOOM', '지하철',
  // 준비물
  '준비물', '필기구', '교재', '실내화', '도시락', '간식', '물통', '노트북', '계산기', '교복', '다과',
  // 교통
  '셔틀', '버스', '차량', '주차', '픽업', '통학',
  // 마감 · 인원
  '선착순', '마감', '정원', '대기자', '추첨',
  // 효과 · 결과
  '성적', '점수', '향상', '보장', '효과',
  // 상
  '수료증', '상장', '상품', '선물', '경품', '기념품', '시상',
] as const;

/**
 * 사진 세 틀(수업 살펴보기 · 학습노트 · 이모저모)에서는 묻지 않는 낱말.
 * - 수업 물건: 교재 · 필기구는 사진에 늘 보이는 물건이라 사실 주장이 아니다(고정 묶음 F5 "교재에서 찾아 그림으로 나타냈습니다"가 걸림) — 그 틀은 도구 낱말을 look_unsupported(경고)로 따로 본다.
 * - 문제 속 낱말: 수학 · 과학 문제 장면("버스 노선도로 최단 경로" · "공원 지도로 넓이" · "점수를 매기는 놀이" · "마감되는 시각")에 흔한 말(PR 314 채점 감점 −3).
 *   학습노트 · 이모저모의 점수는 note-rules.ts(점수 · 등급 규칙)가 따로 막는다.
 */
export const CLASS_THING_FACTS = ['준비물', '필기구', '교재', '계산기', '노트북', '버스', '공원', '점수', '마감'] as const;

/** 낱말 속 조각으로 걸리는 꼴(PR 314 채점 감점 −3): "효과적으로"(방법 말) · "문화상품권"(온라인 뜻 "화상" 아님) */
const FACT_NOT = [/효과적/gu, /문화상품권/gu];

/** 문장에 나온 사실 주장 낱말 가운데 근거 글에 없는 것. skip: 이 틀에서 묻지 않는 낱말 */
export function unsupportedFacts(sentence: string, sourceText: string, skip: readonly string[] = []): string[] {
  const s = FACT_NOT.reduce((x, re) => x.replace(re, (m) => (m === '문화상품권' ? '상품권' : '')), squash(sentence));
  const src = squash(sourceText);
  return FACT_WORDS.filter((w) => !skip.includes(w) && s.includes(w) && !src.includes(w));
}
