/**
 * 일정의 장소 칸(관리자가 100자까지 자유로 적는 글)이 어디를 말하는가 — 검색용 구조 정보(components/seo/schema.ts eventJsonLd)는
 * center 인 일정만 센터 주소 · 좌표로 내고, online · other 는 내지 않는다(PR 404 채점: 시민회관 · 온라인 일정에도 센터 주소가 나갔다).
 *   center: 비었거나, 그 센터 안을 가리키는 말(그 센터 이름 · 층 · 호 · 강의실 …)로만 되어 있음
 *   online: 온라인을 뜻하는 말로만 되어 있음
 *   other:  그 밖. 모르는 말이 하나라도 남으면 여기다 — 틀린 주소를 내는 것보다 주소를 빼는 쪽이 낫다
 */
export type EventPlace = 'center' | 'online' | 'other';

/** 센터 안 자리를 가리키는 말. 강당은 바깥 건물에도 흔해 센터 이름이 함께 있을 때만 안으로 본다 */
const INSIDE = /(?:지하|지상)?\s*\d{1,2}\s*층|\d{1,4}\s*호실?|제?\s*\d*\s*(?:강의실|교실|세미나실|상담실|회의실|자습실|실험실)|안내\s*데스크|데스크|로비|본원|학원|센터|(?<![A-Za-z])[A-Za-z](?![A-Za-z])/g;
/** "B학원 3층": 이름을 영문 한 글자로 적은 다른 학원(PR 413 채점). 한 글자만 있으면 "A 강의실" 처럼 센터 안 자리다 */
const OTHER_ACADEMY = /(?<![A-Za-z])[A-Za-z]\s*학원/;
const HALL = /[대중소]?강당/g;
const ONLINE = /온라인|비대면|화상|(?<![가-힣])줌(?=으로|에서|을|$|[^가-힣])|(?<![a-z])(?:zoom|zep|youtube|google\s*meet|webinar|webex)(?![a-z])|구글\s*(?:미트|밋)|웨비나|유튜브|라이브/gi;
/** 온라인으로 여는 방법을 덧붙인 말("줌, 링크는 문자로 안내") */
const ONLINE_MORE = /https?:\/\/\S+|설명회|간담회|회의|강의|수업|실시간|방송|생중계|중계|(?:링크|주소)(?:는|은)?|접속|참여|참석|진행|개별|문자|안내|발송|예정|추후|신청자|통해서?|에게|에서|으로|로|을|를/g;
/** 글자 · 숫자가 하나도 남지 않았는가(띄어쓰기 · 문장부호만) */
const empty = (s: string): boolean => !/[\p{L}\p{N}]/u.test(s);

export function eventPlace(location: string | null | undefined, centerName: string): EventPlace {
  const text = (location ?? '').normalize('NFC').trim();
  if (empty(text)) return 'center';
  // "송도센터" · "송도 센터"
  const name = new RegExp(centerName.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/센터$/, '\\s*센터'), 'g');
  const rest = text.replace(name, ' ');
  if (OTHER_ACADEMY.test(rest)) return 'other';
  if (empty((rest === text ? rest : rest.replace(HALL, ' ')).replace(INSIDE, ' '))) return 'center';
  if (text.search(ONLINE) >= 0 && empty(text.replace(ONLINE, ' ').replace(ONLINE_MORE, ' '))) return 'online';
  return 'other';
}
