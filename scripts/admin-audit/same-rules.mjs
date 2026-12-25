/**
 * 관리자 화면끼리 같은 요소 검사의 단언(순수 함수 — 브라우저 없이 자가 시험: scripts/admin-audit/same-rules.test.mjs).
 * 값은 same.e2e.mjs 가 관리자 흉내(가짜 세션 · 가짜 자료)로 /admin 화면을 360 · 1280, 센터 · 통합 관리자로 열어 뽑는다(extract.mjs —
 * 1단계 점검 audit.mjs 와 같은 뽑기). 방문자 화면 검사(scripts/ui-audit · ui-same)와 같은 방식이다.
 *
 * 같아야 하는 것(다르면 실패):
 *   heading  화면 제목(h1) · 구역 제목(.adm-h2)과 창 제목(.adm-dialog__title) · 묶음 이름(legend): 크기 · 굵기 · 행간 · 글꼴
 *   btn      주 · 보조 · 위험 · 작은 단추 · 칩: 갈래마다 높이 · 글자 · 둥글기 · 바탕 · 테두리. 같은 글자의 단추는 화면이 달라도 같은 갈래 · 높이
 *   field    입력 · 고르는 · 날짜 칸: 높이 · 글자 · 테두리 · 둥글기, 이름표는 칸 위(센터 선택 줄은 왼쪽), 이름표 글자(거르기 / 입력 두 가지), 도움말은 칸 아래
 *   check    체크 칸 22×22 · 이름표 줄 44px
 *   badge    상태 꼬리표: 갈래마다 같은 모양
 *   card     목록 카드: 안쪽 여백 · 테두리 · 둥글기, 카드 안 단추 줄은 카드 안쪽 왼쪽 끝에서 시작
 *   intro    화면 머리말(.adm-intro)은 같은 글자 · 색, 머리말 자리에 작은 도움말(.adm-help) 금지(INTENDED 제외)
 *   ring     포커스 테두리 한 가지
 *   touch    누르는 것 · 고르는 칸 44px 이상, 360 가로 스크롤 0
 * 총괄 결정(재작업 1, DECIDED):
 *   D1 목록 카드는 꼬리표 줄이 제목 위 · D2 예약 상태 꼬리표 색 · D3 필수 · 선택 표시 한 모양(이름표 글자 안 "(선택)" 금지)
 *   D4 목록 화면 차례 머리말 → 단추 줄 → 거르기 줄 → 건수 → 목록(단추와 거르기가 한 줄에 섞이지 않음) · D6 틀 묶음 이름 = 구역 제목
 *   D7 카드 안 고르는 칸 이름표 = 입력 칸 이름표 · D8 빈 목록 문구 두 가지("아직 ○○이(가) 없습니다." / "조건에 맞는 ○○이(가) 없습니다.", 조사 맞춤)
 * 재작업 2(독립 채점 감점 줄):
 *   목록 화면 머리말(INTENDED.noIntro 빼고) · 빈 목록이면 건수 줄 비움 · D2 다섯 상태가 목록 카드 · 상세 창에 모두 나옴(가짜 자료 확인)
 *   D3 보이는 입력 칸 이름표에 (필수) · (선택) 표시(INTENDED.unmarked 닫힌 목록 빼고) · 가로 스크롤은 긴 영문 한 낱말 제목 장면 포함
 * 오류 장면(2026-12-15 총괄 결정 — 관리자 입력 화면 오류 통일, checkErrors · ERRORS):
 *   E1 aria-invalid 인 칸은 aria-describedby 로 이어진 보이는 오류 글(.adm-field__error)이 칸 바로 아래(64px 안)에 있고 글자 16px 이상 · 왼쪽 줄(색만으로 알리지 않음)
 *   E2 첫 오류 칸에 초점, 그 칸과 그 오류 글이 360×640 화면 안(창 머리 · 아래 고정 단추 줄에 가리지 않음)
 *   E3 서버 거절 장면은 저장 단추 가까이 오류 상자(.adm-form__error)가 화면 안(사라지는 알림 띠만으로 알리지 않음)
 *   E4 오류 상자 · 칸 오류 글 · 알림 띠에 서버 영어 원문(영어 낱말 둘 이상 이어짐)이 없음 — 쉬운 한국어로 바꿔 보인다(PR #149 후속)
 *   E5 같은 글이 화면에 두 번 보이지 않음 — 묶음 상자 글이 칸 오류 글 하나와 똑같으면 상자를 보이지 않는다(칸 글만)
 *   E6 고친 뒤 장면(error: 'fixed')은 고친 칸의 글(gone)이 묶음 상자에 남지 않음
 *   E4 는 한글이 하나도 없는 오류 글(영어 한 낱말 "Forbidden" 등)도 실패(PR #150 채점 감점 D)
 *   E8 기대 글 장면(expect — 같은 비밀번호 등 자주 나는 서버 거절)은 그 글이 칸 아래 글이나 상자에 보임
 *   E7 글 한 번 장면(oneMessage — 표 머리 줄)은 칸 아래 오류 글이 1개(빈 칸마다 같은 글을 되풀이하지 않음, 칸들은 aria-describedby 로 그 글을 함께 가리킴)
 *      그 글과 첫 빈 칸이 화면 안이고, 글이 아래 고정 단추 줄 · 창 머리와 겹치는 높이 0px
 *   E9 768px 이상에서 표 넣기 줄 묶음(머리 줄 · 줄 1 …)의 입력 칸 위 끝이 같음(차이 1px 이하) — 칸 아래 오류 글이 다른 칸을 밀어 내리지 않음(PR #152 채점 뒤)
 * 의도된 차이는 INTENDED 에 이유와 함께 적는다(여기 없는 차이는 실패).
 */

/** 의도된 차이 */
export const INTENDED = {
  /** 모양 비교에서 뺄 단추(글자 또는 클래스 포함) — 값: 이유 */
  btnLook: {
    'adm-call': '예약 상세 [전화 걸기] — 실장이 휴대폰으로 바로 거는 주 행동이라 17px(docs/08 "휴대폰에서 예약 확인 → 전화")',
    'adm-btn--icon': '창 닫기 [×] — 아이콘 단추(20px 기호, 좌우 여백 0)',
    '전화 걸기': '예약 상세 [전화 걸기](.adm-call) — 실장이 휴대폰으로 바로 거는 주 행동이라 17px(docs/08 "휴대폰에서 예약 확인 → 전화")',
  },
  /** 아래 고정 버튼 줄은 360 에서 단추 넷이 한 줄 · 두 줄에 꺾이지 않게 좌우 여백만 8px(docs/08 "확인 흐름" — admin-mock 버튼 줄 시험) */
  barPadX: '아래 고정 줄',
  /** 같은 글자여도 갈래가 다른 단추 — 키: 글자, 값: 이유 */
  sameText: {
    '공개': '목록 카드 줄의 [공개](합격 실적 · 글 목록 줄 켜고 끄기)는 보조 단추 — 카드마다 주 단추가 늘어서지 않게. 글쓰기 · 확인 화면 아래 고정 줄의 [공개]는 주 단추(docs/08 확인 흐름)',
    '다음': '글 만들기 만들기 걸음 아래 고정 줄의 [다음]은 AI 를 쓰기 전에는 보조 단추 — 주 단추는 [AI 로 글 만들기](관리자 점검 1221 K1). AI 를 쓴 뒤와 다른 걸음의 [다음]은 주 단추',
    '빼기': '목록 칸 줄 빼기(작은 단추) · 반 묶음 빼기(작은 단추)와 표 줄 빼기가 같은 작은 단추 — 위험 단추가 아님(되돌릴 수 있는 칸 편집)',
  },
  /** 묶음 이름(legend) 가운데 더 굵게 두는 것 — 키: 놓인 곳(where 끝) */
  legend: {
    'adm-class__set': '개설 반 묶음 머리("반 1") — 반 여럿이 이어질 때 반 경계를 보이려 600(docs/08 학급개설안내)',
    'adm-table-row': '본문 표 넣기 줄 묶음 머리("머리 줄" · "줄 1") — 반 묶음 머리와 같은 까닭으로 600',
  },
  /** 머리말 자리에 두는 작은 도움말 — 글자 앞부분: 이유 */
  introHelp: {
    '틀 없이 쓰려면': '글 만들기 틀 고르기 아래 [직접 쓰기] 안내 — 머리말이 아니라 다른 길 안내 한 줄',
    '자료로 만들기': '글 만들기 틀 고르기 위 [자료로 만들기] 안내 상자 — 머리말이 아니라 다른 길 안내',
    '자료 원문은 이 기기에': '자료로 만들기 입력 칸 아래 보관 안내 — 칸 도움말',
  },
  /** 머리말(.adm-intro) 없이 거르기부터 여는 목록 — 키: 화면, 값: 이유(재작업 2 총괄 결정) */
  noIntro: {
    inquiries: '예약함 — 휴대폰에서 가장 자주 여는 화면이라 상태 칩이 머리 바로 아래 보여야 한다(머리말 없이 칩부터)',
    'inquiry-detail': '예약함(상세 창을 연 장면) — 위와 같은 화면',
    'inquiry-status-saved': '예약함(상태 저장 알림 장면) — 위와 같은 화면',
    'inquiry-memo-server': '예약함(상세 창 메모 저장 서버 거절 장면, 2026-12-15) — 위와 같은 화면',
    'inquiry-status-server': '예약함(상세 창 상태 바꾸기 서버 거절 장면, PR #149 후속) — 위와 같은 화면',
    'inquiry-create': '예약함(새 예약 직접 넣기 창을 연 장면) — 위와 같은 화면',
    'inquiry-edit': '예약함(예약 고치기 창을 연 장면) — 위와 같은 화면',
  },
  /** 목록이 둘이라 차례(D4)를 한 줄로 볼 수 없는 화면 — 키: 화면, 값: 이유 */
  twoLists: {
    'review-edit-list': '확인 대기 — 공개 글 수정 요청 목록(건수 · 목록)이 맨 위, 그 아래 새 글 목록(거르기 · 건수 · 목록)',
  },
  /** 빈 목록 문구 두 꼴(D8)의 예외 — 글자: 이유(재작업 2 총괄 결정) */
  emptyText: {
    '확인을 기다리는 글이 없습니다.': '확인 대기(목록 · 첫 화면) — "아직"은 앞으로 생길 것을 기다리는 말이라 처리가 끝난 대기열에 맞지 않는다',
    '이번 주 일정이 없습니다.': '첫 화면 이번 주 일정 — 주 단위 목록이라 "아직"이 맞지 않는다',
    '승인 대기 요청이 없습니다.': '관리자 계정 승인 대기 요청 — 확인 대기와 같은 대기열(처리하면 빈다)이라 "아직"을 붙이지 않는다(관리자 점검 N5)',
  },
  /** 고르는 칸 첫 줄이 "○○를 고르세요"가 아닌 것(이름표에 "(선택)"이 붙은 칸은 비워도 되므로 보지 않는다) — 키: 첫 줄 글, 값: 이유 */
  pickFirst: {
    '통합 (5개 센터 전체)': '공지 글쓰기의 센터 칸 — 아직 고르지 않음이 아니라 고른 값',
  },
  /** 건수 줄의 단위: 합격 실적도 건(PR 385 채점 감점 1 — 그 전에는 줄) */
  countUnit: '예약 · 글 · 설명회 · 확인 대기 · 합격 실적 = 건, 관리자 계정 = 명',
  /** 관리자 머리: WEIZMANN 글자를 480px 미만에서 눈에만 숨긴다(방문자 센터 머리는 400px) — 관리자 머리는 이름 칸 · [로그아웃]이 더 있어
   *  400~479 에서 긴 이름 칸이 줄어든다. 320 에서 15자 이름의 말줄임(…)은 설계대로 둔다(이름 칸 최소 폭). 재작업 2 총괄 결정 */
  header: { wordHiddenBelow: 480, visitorCenterBelow: 400, ellipsisAt320: '15자 이상 이름' },
  /**
   * 필수 · 선택 표시(.adm-req)를 붙이지 않는 보이는 입력 칸(D3) — 닫힌 목록. 키: 이름표 글자(표시 빼고), 값: 이유.
   * 거르기 칸(.adm-filter) · 센터 선택 줄(.adm-scope) · 체크 칸 · 이름표가 눈에 보이지 않는 칸(표 칸 · 검색 칸 aria-label)은 표시 대상이 아니다.
   */
  unmarked: {
    본문: '글쓰기 본문 — 필수인지가 글 갈래 · 틀마다 다르고 임시저장은 비워도 된다(확인 요청 때만 검사). 한 표시로 말할 수 없다',
    센터: '공지 글쓰기 센터 고르기 — "통합"도 고를 값이라 빈 값이 없다',
    '소속 센터': '관리자 계정 카드의 소속 센터 바꾸기 — 지금 센터가 늘 골라져 있다(빈 값 없음)',
    '메모 붙여넣기': '글 만들기 · 자료로 만들기의 메모 채우기 도구 입력 — 저장되는 글 칸이 아니다',
    학년도: '합격 실적 학년도 — 표기에 따라 필수("연도 없음"이면 비움). 빈 채 저장하면 오류 글이 알려 준다',
    표기: '합격 실적 학년도 표기 — 고르는 칸, 늘 값이 있다',
    범위: '합격 실적 표시 설정 — 고르는 칸, 늘 값이 있다',
    '올해로 볼 학년도': '합격 실적 표시 설정 — 늘 값이 있다(설정 칸)',
    '기간 묶음 시작 학년도': '합격 실적 표시 설정 — 늘 값이 있다(설정 칸)',
    '줄 수': '표 넣기 크기 — 고르는 칸, 늘 값이 있다',
    '칸 수': '표 넣기 크기 — 고르는 칸, 늘 값이 있다',
    '칸 1': '표 넣기 칸 글자 — 줄마다 되풀이되는 표 칸(비워도 되는 칸에 표시를 줄마다 붙이면 읽기 어렵다)',
    '칸 2': '표 넣기 칸 글자 — 위와 같음',
    '칸 3': '표 넣기 칸 글자 — 위와 같음',
    '사유 한 줄': '돌려보낼 때 사유(확인 대기 글) — [돌려보내기]에만 필요하고 [공개]에는 비워 둔다. 묶음 이름 "돌려보낼 때 사유"가 필요한 때를 말한다(2026-12-15 오류 장면에서 처음 열림, 표시는 그대로)',
  },
};

/** 총괄 결정(재작업 1) — 바뀌면 원장님 결정을 다시 받는다 */
export const DECIDED = {
  /** D2 예약 상태 → 꼬리표 덧붙임 클래스(base = 기본) */
  inquiryTone: { new: 'adm-badge--wait', contacted: 'base', booked: 'adm-badge--on', done: 'base', no_show: 'adm-badge--draft', canceled: 'adm-badge--draft' },
  /** D3 이름표 뒤 표시 글자(잠김 · 이 줄 필수는 같은 모양의 다른 표시) */
  marks: ['(필수)', '(선택)', '(잠김)', '(이 줄 필수)'],
  /** D4 목록 화면 차례 */
  listRank: { new: 0, filter: 1, count: 2, list: 3 },
  /**
   * D4 새로 만들기 단추 이름: "새 ○○ 쓰기" · "새 ○○ 만들기" · "새 ○○ 넣기"(합격 실적 — 창 제목 "합격 실적 한 줄 넣기"와 같은 말).
   * 합격 실적 · 입시정보도 다른 게시판과 같은 꼴로(관리자 점검 F11, 총괄 승인 Item 131) — 한 줄 / 여러 줄 · AI 로 / 직접 구별은 이름 안에 남긴다
   */
  newName: /^새 .+ \S*(쓰기|만들기|넣기)$/,
  newKeep: [],
  /** D2 상태 꼬리표가 있어야 하는 화면(예약함 목록 · 상세) */
  statusPages: ['inquiries', 'inquiry-detail', 'inquiry-detail-event'],
};

/** 오류 장면 기준(총괄 결정 2026-12-15) */
export const ERRORS = { maxGap: 64, minFs: 16, english: /[A-Za-z]{2,}[\s,.:;'"!?-]+[A-Za-z]{2,}/ };

/**
 * 오류 장면 단언: same.e2e.mjs 가 screens.mjs 의 오류 장면(error: 'field' · 'server')에서 errorsInPage(extract.mjs)로 뽑은 값(p.errs).
 * @param {{ pages: Record<string, { key: string, role: string|null, width: number, ok?: boolean, error?: string, errs?: any }> }} v
 * @returns {{ fails: string[], checks: number }}
 */
export function checkErrors(v) {
  const fails = [];
  let checks = 0;
  for (const p of Object.values(v.pages)) {
    if (!p.error || !p.errs || p.ok === false) continue;
    const at = `${p.key}:${p.role ?? '-'}@${p.width}`;
    const e = p.errs;
    // E4 영어 원문: 보이는 오류 글 전부
    checks += 1;
    const shown = [...e.boxes.map((b) => b.text), ...(e.fieldTexts ?? e.invalid.map((x) => x.err).filter(Boolean)), ...e.toasts.map((t) => t.text)];
    const english = shown.find((t) => ERRORS.english.test(t) || (!/[가-힣]/.test(t) && /[A-Za-z]{2,}/.test(t)));
    if (english) fails.push(`영어 원문(E4): ${at} "${english.slice(0, 60)}" — 서버 영어 원문을 쉬운 한국어로(모르는 글은 콘솔에만)`);
    // E5 같은 글 두 번: 묶음 상자 글이 칸 오류 글과 똑같음
    if (p.error !== 'server') {
      checks += 1;
      const fieldTexts = new Set(e.fieldTexts ?? e.invalid.map((x) => x.err).filter(Boolean));
      const twice = [...e.boxes, ...(e.statuses ?? []).map((text) => ({ text }))].find((b) => fieldTexts.has(b.text));
      if (twice) fails.push(`같은 글 두 번(E5): ${at} 묶음 상자 "${twice.text.slice(0, 40)}" 가 칸 아래 오류 글과 같음 — 상자를 보이지 않는다(칸 글만)`);
    }
    // E8 기대 글: 정해 둔 쉬운 글이 화면에 보인다(일반 글로 뭉개지지 않음)
    if (p.expect) {
      checks += 1;
      if (!shown.includes(p.expect)) fails.push(`기대 글(E8): ${at} "${p.expect}" 가 보이지 않음(보인 글: ${shown.map((t) => `"${t.slice(0, 30)}"`).join(', ') || '없음'})`);
    }
    // E7 글 한 번: 같은 칸 글을 칸마다 되풀이하지 않음
    if (p.oneMessage) {
      checks += 1;
      const n = (e.fieldTexts ?? []).length;
      if (n !== 1) fails.push(`칸 글 한 번(E7): ${at} 칸 아래 오류 글이 ${n}개 — 묶음에 한 번만(빈 칸들은 aria-describedby 로 그 글을 함께 가리킴)`);
      const first = e.invalid.find((x) => x.err);
      if (first && (!first.inView || !first.errInView || first.errCovered))
        fails.push(`칸 글 한 번(E7): ${at} 첫 빈 칸 · 그 글이 화면 안에 함께 보이지 않음(칸 ${first.inView ? '보임' : '안 보임'} · 글 ${first.errInView ? '보임' : '안 보임'} · 고정 줄과 겹침 ${first.errCovered ?? '-'}px)`);
    }
    // E9 줄 칸 높이: 한 줄에 놓인 표 칸들의 입력 칸 위 끝
    if (p.width >= 768 && (e.rowTops ?? []).length) {
      checks += 1;
      for (const tops of e.rowTops) {
        if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 1)
          fails.push(`줄 칸 높이(E9): ${at} 같은 줄 표 칸의 입력 칸 위 끝이 다름(y ${tops.join(' · ')}) — 줄 칸을 위 끝에 맞춘다`);
      }
    }
    if (p.error === 'fixed') {
      checks += 1;
      const stale = p.gone ? e.boxes.find((b) => b.text.includes(p.gone)) : null;
      if (stale) fails.push(`고친 칸 글 남음(E6): ${at} 고친 칸 글 "${p.gone}" 이 묶음 상자에 남음("${stale.text.slice(0, 40)}")`);
      continue;
    }
    if (p.error === 'server') {
      checks += 1;
      if (!e.boxes.some((b) => b.inView)) {
        const toast = e.toasts.length ? ` — 사라지는 알림 띠로만 알림("${e.toasts[0].text.slice(0, 30)}")` : '';
        fails.push(`서버 거절 글(E3): ${at} 저장 단추 가까이 오류 상자(.adm-form__error)가 화면 안에 없음${toast}`);
      }
      continue;
    }
    checks += 1;
    if (!e.invalid.length) {
      fails.push(`오류 칸(E1): ${at} aria-invalid 인 칸이 없음 — 틀린 칸에 aria-invalid 와 칸 바로 아래 오류 글`);
      continue;
    }
    for (const x of e.invalid) {
      checks += 1;
      if (!x.err) fails.push(`칸 아래 오류 글(E1): ${at} [${x.label}] aria-invalid 인데 aria-describedby 로 이어진 보이는 오류 글(.adm-field__error)이 없음`);
      else if (!x.shared && (x.gap < -1 || x.gap > ERRORS.maxGap)) fails.push(`칸 아래 오류 글(E1): ${at} [${x.label}] 오류 글이 칸 바로 아래가 아님(칸 아랫변과 ${x.gap}px, ${ERRORS.maxGap}px 안이어야 함)`);
      else if (x.errFs < ERRORS.minFs || !x.errBorder) fails.push(`칸 아래 오류 글(E1): ${at} [${x.label}] 글자 ${x.errFs}px${x.errBorder ? '' : ' · 왼쪽 줄 없음'}(16px 이상 · 글 + 줄)`);
    }
    checks += 2;
    if (e.focus.onFirst !== true) fails.push(`첫 오류 칸 초점(E2): ${at} 초점이 ${e.focus.what} — 첫 오류 칸으로`);
    const first = e.invalid[0];
    if (!first.inView || !first.errInView) {
      const hidden = [!first.inView && '칸', !first.errInView && '오류 글'].filter(Boolean).join(' · ');
      fails.push(`첫 오류 칸 보임(E2): ${at} [${first.label}] ${hidden}이 화면 밖이거나 창 머리 · 아래 고정 줄에 가림(높이 ${e.vh}px)`);
    }
  }
  return { fails, checks };
}

/** 받침 있음(조사 이)인가 — 한글 끝 글자만 본다(없으면 null). src/lib/josa.ts 와 같은 규칙(괄호 · 따옴표는 건너뜀) */
export function hasFinal(word) {
  for (let i = word.length - 1; i >= 0; i -= 1) {
    const c = word.charCodeAt(i);
    if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 !== 0;
    if (!/[\s\])}>"'.,·…-]/.test(word[i])) return null;
  }
  return null;
}

/** D8 빈 목록 문구 검사 — 맞으면 null, 아니면 까닭 */
export function emptyProblem(text) {
  const m = /^(아직|조건에 맞는) (.+?)(이|가|이\(가\)) 없습니다\.$/.exec(text);
  if (!m) return '두 가지 꼴("아직 ○○이(가) 없습니다." / "조건에 맞는 ○○이(가) 없습니다.")이 아님';
  const f = hasFinal(m[2]);
  const want = f === null ? '이(가)' : f ? '이' : '가';
  return m[3] === want ? null : `조사 "${m[3]}" — "${m[2]}" 뒤에는 "${want}"`;
}

const sig = (o, keys) => JSON.stringify(keys.map((k) => o?.[k] ?? null));

/** 값 → 무리(서명이 같은 것끼리). 무리가 둘 이상이면 무리마다 예시 자리 넷을 적어 실패 글로 */
export function oneLook(items, keys, label, fails) {
  const groups = new Map();
  for (const { where, value } of items) {
    const k = sig(value, keys);
    groups.set(k, [...(groups.get(k) ?? []), where]);
  }
  if (groups.size > 1) {
    const lines = [...groups].sort((a, b) => b[1].length - a[1].length).map(([k, ws]) => `    ${keys.map((x, i) => `${x}=${JSON.stringify(JSON.parse(k)[i])}`).join(' ')} ← ${[...new Set(ws)].slice(0, 4).join(', ')}${ws.length > 4 ? ` 외 ${ws.length - 4}` : ''}`);
    fails.push(`${label}: 화면마다 다름(${groups.size}가지)\n${lines.join('\n')}`);
  }
  return groups.size <= 1;
}

/** 켜고 끄는 단추(aria-pressed — 미리보기 휴대폰 폭 / PC 폭 등)는 고른 것이 진한 바탕이라 단추 갈래 비교에서 뺀다(docs/08 [미리보기]) */
const skipLook = (it) => it.v.pressed !== null || Object.keys(INTENDED.btnLook).some((k) => it.cls.includes(k) || it.text.includes(k));

/**
 * @param {{ pages: Record<string, { key: string, role: string|null, width: number, items: any[], small: any[], scrollW: number, rings: any[], errors?: string[], ok?: boolean }> }} v
 * @returns {{ fails: string[], checks: number }}
 */
export function checkSame(v) {
  const fails = [];
  let checks = 0;
  const pages = Object.values(v.pages);
  const at = (p, it) => `${p.key}:${p.role ?? '-'}@${p.width} "${it.text.slice(0, 16)}"`;
  for (const p of pages) {
    checks += 3;
    if (p.ok === false) fails.push(`화면을 열지 못함: ${p.key}:${p.role ?? '-'}@${p.width} ${(p.errors ?? []).join(' / ')}`);
    if (p.scrollW > p.width) fails.push(`가로 스크롤: ${p.key}:${p.role ?? '-'}@${p.width} 문서 폭 ${p.scrollW}px`);
    for (const s of p.small) fails.push(`44px 미만: ${p.key}:${p.role ?? '-'}@${p.width} "${s.text}" ${s.w}x${s.h}`);
  }
  for (const width of [...new Set(pages.map((p) => p.width))]) {
    const ps = pages.filter((p) => p.width === width);
    const all = ps.flatMap((p) => p.items.map((it) => ({ p, it, where: at(p, it) })));
    const of = (kind, pick = () => true) => all.filter((x) => x.it.kind === kind && pick(x.it));
    const look = (list, keys, label) => {
      checks += 1;
      oneLook(list.map((x) => ({ where: x.where, value: x.it.v })), keys, `${label} ${width}`, fails);
    };

    // 제목
    look(of('heading', (it) => it.variant === 'h1'), ['fs', 'fw', 'lh', 'ff'], '화면 제목(h1)');
    look(of('heading', (it) => it.variant.startsWith('h2(') || it.variant === 'dialog-title'), ['fs', 'fw', 'lh', 'ff', 'color'], '구역 제목(.adm-h2) · 창 제목');
    look(of('heading', (it) => it.variant === 'legend' && !Object.keys(INTENDED.legend).some((k) => it.where.endsWith(k))), ['fs', 'fw', 'ff', 'color'], '묶음 이름(legend)');

    // 단추: 갈래마다 한 모양
    const btn = (variant) => of('btn', (it) => it.variant === variant && !skipLook(it));
    const BTN_KEYS = ['h', 'fs', 'fw', 'radius', 'bg', 'color', 'border'];
    look(btn('primary').filter((x) => !x.it.v.disabled), BTN_KEYS, '주 단추');
    look(btn('secondary').filter((x) => !x.it.v.disabled), BTN_KEYS, '보조 단추');
    look(btn('danger').filter((x) => !x.it.v.disabled), BTN_KEYS, '위험 단추');
    look(btn('small').filter((x) => !x.it.v.disabled), BTN_KEYS, '작은 단추');
    for (const v of ['primary', 'secondary', 'danger']) {
      look(btn(v).filter((x) => !x.it.where.endsWith(INTENDED.barPadX)), ['padX'], `단추 좌우 여백(${v})`);
    }
    const chips = of('btn', (it) => it.variant === 'chip' && it.cls.includes('adm-chip'));
    look(chips.filter((x) => x.it.v.pressed === 'true'), ['h', 'fs', 'radius', 'bg', 'color', 'border'], '고른 칩');
    look(chips.filter((x) => x.it.v.pressed !== 'true'), ['h', 'fs', 'radius', 'bg', 'color', 'border'], '칩');

    // 접힌 칸 여는 글(summary): 크기 · 굵기 한 가지([자세히] 같은 글자 링크 꼴 도움말 열기는 따로 한 가지)
    look(of('btn', (it) => it.variant === 'summary' && !it.where.endsWith('adm-help-more')), ['fs', 'fw', 'color'], '접힌 칸 여는 글');
    look(of('btn', (it) => it.variant === 'summary' && it.where.endsWith('adm-help-more')), ['fs', 'fw', 'color', 'underline'], '도움말 [자세히]');

    // 같은 글자의 단추는 같은 갈래 · 높이(예: 목록 카드 [열어 보기] 가 한 화면만 작은 단추)
    const byText = new Map();
    for (const x of of('btn', (it) => ['primary', 'secondary', 'danger', 'small'].includes(it.variant) && !skipLook(it) && it.text && !INTENDED.sameText[it.text])) {
      byText.set(x.it.text, [...(byText.get(x.it.text) ?? []), x]);
    }
    for (const [text, list] of byText) {
      if (new Set(list.map((x) => x.p.key)).size < 2) continue;
      checks += 1;
      oneLook(list.map((x) => ({ where: x.where, value: { variant: x.it.variant, h: x.it.v.h } })), ['variant', 'h'], `같은 글자 단추 [${text}] ${width}`, fails);
    }

    // 입력 칸
    const fields = of('field', (it) => !it.v.invalid);
    // 높이는 한 줄 칸만(여러 줄 글 칸은 내용 높이)
    look(fields.filter((x) => x.it.variant !== 'textarea'), ['h', 'fs', 'border', 'radius', 'padX', 'bg'], '한 줄 입력 · 고르는 칸');
    look(fields.filter((x) => x.it.variant === 'textarea'), ['fs', 'border', 'radius', 'padX', 'bg'], '여러 줄 글 칸');
    for (const x of fields) {
      const { labelAt } = x.it.v;
      const scopeBar = x.it.where.endsWith('adm-scope');
      checks += 1;
      if (scopeBar ? labelAt !== 'left' : !['above', 'sr-only', 'aria-label', 'labelledby'].includes(labelAt)) fails.push(`이름표 자리: ${x.where} ${labelAt}(칸 위여야 함${scopeBar ? ' — 센터 선택 줄은 왼쪽' : ''})`);
      for (const h of x.it.v.help ?? []) {
        checks += 1;
        if (h.at !== 'below') fails.push(`도움말 자리: ${x.where} "${h.text.slice(0, 20)}" 칸 위(칸 아래여야 함 — 다른 칸과 같게)`);
      }
    }
    const above = fields.filter((x) => x.it.v.labelAt === 'above');
    checks += 1;
    const labelLooks = new Set(above.map((x) => `${x.it.v.labelFs}/${x.it.v.labelFw}`));
    if (labelLooks.size > 2) fails.push(`이름표 글자 ${width}: ${labelLooks.size}가지(${[...labelLooks].join(' · ')}) — 입력 칸 16/500 · 거르기 14/400 두 가지만`);

    // 체크 칸
    look(of('check', (it) => it.variant === 'checkbox'), ['box', 'rowH', 'accent'], '체크 칸');

    // 상태 꼬리표: 갈래마다
    for (const variant of new Set(of('badge').map((x) => x.it.variant))) {
      look(of('badge', (it) => it.variant === variant), ['h', 'fs', 'fw', 'radius', 'padX', 'bg', 'color', 'border'], `상태 꼬리표(${variant})`);
    }

    // 목록 카드
    look(of('card', (it) => it.variant === 'adm-card'), ['pad', 'radius', 'shadow'], '목록 카드');
    for (const p of ps) {
      const off = p.items.filter((it) => it.kind === 'actions' && Math.abs(it.v.left) > 1);
      checks += 1;
      if (off.length) fails.push(`카드 단추 줄 자리: ${p.key}:${p.role ?? '-'}@${width} 카드 ${off.length}장의 단추 줄이 카드 안쪽 왼쪽에서 ${off[0].v.left}px 들어감(다른 목록 카드처럼 카드 폭 전체 — 대표 이미지 옆 단 밖으로)`);
    }

    // 화면 머리말
    look(of('intro', (it) => it.variant === 'adm-intro'), ['fs', 'color'], '화면 머리말');
    for (const x of of('intro', (it) => it.variant === 'adm-help')) {
      checks += 1;
      if (!Object.keys(INTENDED.introHelp).some((k) => x.it.text.startsWith(k))) fails.push(`머리말 글자: ${x.where} 작은 도움말(.adm-help 13px) — 화면 머리말은 .adm-intro`);
    }

    // ── 총괄 결정(재작업 1) ──
    // D1 목록 카드: 꼬리표 줄이 제목 위
    for (const x of of('cardOrder')) {
      checks += 1;
      if (!x.it.v.badgesFirst) fails.push(`카드 차례(D1): ${x.where} 꼬리표 줄이 제목 아래(모든 목록 카드는 꼬리표 줄 → 제목)`);
    }
    // D2 예약 상태 꼬리표 색(목록 카드 · 상세 창 같게)
    for (const x of of('status')) {
      checks += 1;
      const want = DECIDED.inquiryTone[x.it.v.value];
      if (want && x.it.v.tone !== want) fails.push(`예약 상태 꼬리표(D2): ${x.where} ${x.it.v.value} = ${x.it.v.tone}(정한 모양 ${want})`);
    }
    for (const p of ps.filter((q) => DECIDED.statusPages.includes(q.key) && q.ok !== false)) {
      checks += 1;
      if (!p.items.some((i) => i.kind === 'status')) fails.push(`예약 상태 꼬리표(D2): ${p.key}:${p.role ?? '-'}@${width} 상태 꼬리표(data-status-badge)가 없음`);
    }
    // D3 필수 · 선택 표시: 이름표 글자 안 "(선택)" 금지, 표시는 정한 글자만, 표시 모양 한 가지
    for (const x of [...of('field'), ...of('heading', (it) => it.variant === 'legend')]) {
      checks += 1;
      if (x.it.v.inline) fails.push(`필수 · 선택 표시(D3): ${x.where} 이름표 글자 안에 "(선택)" · "(필수)" — 이름표 뒤 작은 회색 표시(.adm-req)로`);
      if (x.it.v.mark && !DECIDED.marks.includes(x.it.v.mark)) fails.push(`필수 · 선택 표시(D3): ${x.where} "${x.it.v.mark}"(정한 글자 ${DECIDED.marks.join(' · ')})`);
    }
    look(of('req'), ['fs', 'fw', 'color'], '필수 · 선택 표시 모양(D3)');
    // D4 목록 화면 차례
    for (const p of ps) {
      for (const it of p.items.filter((i) => i.kind === 'listOrder')) {
        checks += 1;
        const seq = it.v.seq.split(' ').filter((t) => t in DECIDED.listRank || t === 'mixed');
        if (seq.includes('mixed')) fails.push(`목록 화면 차례(D4): ${p.key}:${p.role ?? '-'}@${width} 단추와 거르기가 한 줄(${it.v.seq}) — 단추 줄 · 거르기 줄을 나눈다`);
        for (const t of it.v.newTexts ?? []) {
          checks += 1;
          if (!DECIDED.newName.test(t) && !DECIDED.newKeep.includes(t)) fails.push(`새로 만들기 단추 이름(D4): ${p.key}:${p.role ?? '-'}@${width} [${t}] — "새 ○○ 쓰기" · "새 ○○ 만들기" · "새 ○○ 넣기"`);
        }
        const ranks = seq.filter((t) => t !== 'mixed').map((t) => DECIDED.listRank[t]);
        if (!INTENDED.twoLists[p.key] && ranks.some((r, i) => i > 0 && r < ranks[i - 1])) fails.push(`목록 화면 차례(D4): ${p.key}:${p.role ?? '-'}@${width} ${it.v.seq}(머리말 → 단추 줄 → 거르기 줄 → 건수 → 목록)`);
      }
    }
    // D4 찾기 칸은 거르기 상자 안 맨 앞(예약함 · 글 목록 · 합격 실적 같게 — 관리자 화면 맞대 보기 1225)
    for (const x of of('listOrder', (it) => it.v.findAt)) {
      checks += 1;
      if (x.it.v.findAt !== 'first') fails.push(`찾기 칸 자리(D4): ${x.p.key}:${x.p.role ?? '-'}@${width} ${x.it.v.findAt === 'outside' ? '거르기 상자 밖' : '거르기 상자 안 뒤쪽'} — 거르기 상자 안 맨 앞`);
    }
    // 거르기 줄 자리: 종류 · 상태 알약 줄과 거르기 상자는 어느 목록이나 왼쪽 끝에서 시작하고 본문 폭을 다 쓴다(PR 385 채점 감점 1)
    for (const x of of('filterRow')) {
      checks += 1;
      if (Math.abs(x.it.v.left) > 1 || Math.abs(x.it.v.right) > 1) fails.push(`거르기 줄 자리: ${x.p.key}:${x.p.role ?? '-'}@${width} ${x.it.variant === 'chips' ? '알약 줄이' : '거르기 상자가'} 왼쪽에서 ${x.it.v.left}px · 오른쪽에서 ${x.it.v.right}px 들어감 — 본문 폭 전체`);
    }
    // 고르는 칸의 첫 줄: 거르기는 "전체", 넣는 칸은 "○○를 고르세요"
    for (const x of of('field', (it) => it.v.first)) {
      checks += 1;
      const { first, labelIn, label } = x.it.v;
      if (labelIn === 'filter' ? first !== '전체' : labelIn !== 'scope' && !/\(선택\)$/.test(label) && !/고르세요$/.test(first) && !Object.hasOwn(INTENDED.pickFirst, first)) fails.push(`고르는 칸 첫 줄: ${x.p.key}:${x.p.role ?? '-'}@${width} [${label}] "${first}" — ${labelIn === 'filter' ? '거르기는 "전체"' : '"○○를 고르세요"'}`);
    }
    // 건수 줄: "8건 · 임시저장 3건 · 확인 대기 2건"처럼 상태마다 단위를 붙이고, 줄 수로 세지 않는다
    for (const x of of('notice', (it) => it.variant === 'adm-count' && /\d/.test(it.text))) {
      checks += 1;
      if (/\d줄/.test(x.it.text) || /(공개|숨김|임시저장|확인 대기) \d+(?![\d건])/.test(x.it.text)) fails.push(`건수 줄: ${x.p.key}:${x.p.role ?? '-'}@${width} "${x.it.text}" — "19건 · 공개 17건 · 숨김 2건"처럼`);
    }
    // 기다리는 상태("확인 대기" · "승인 대기")는 어느 화면이나 같은 꼬리표 색
    for (const x of of('badge', (it) => /대기$/.test(it.text))) {
      checks += 1;
      if (x.it.variant !== 'adm-badge--wait') fails.push(`대기 꼬리표: ${x.where} ${x.it.variant} — 다른 대기 상태처럼 adm-badge--wait`);
    }
    // D7 카드 안 고르는 칸 이름표는 입력 칸 이름표와 같은 글자
    look(fields.filter((x) => x.it.v.labelAt === 'above' && (x.it.v.labelIn === 'field' || x.it.v.labelIn === 'card')), ['labelFs', 'labelFw'], '입력 칸 · 카드 안 고르는 칸 이름표(D7)');
    // D8 빈 목록 문구("…없습니다."로 끝나는 빈 상태 알림 — 센터를 고르라는 안내 등 다른 알림은 보지 않는다)
    for (const x of of('notice', (it) => it.cls.includes('adm-notice--empty') && it.text.endsWith('없습니다.'))) {
      checks += 1;
      const bad = INTENDED.emptyText[x.it.text] ? null : emptyProblem(x.it.text);
      if (bad) fails.push(`빈 목록 문구(D8): ${x.where} — ${bad}`);
    }

    // ── 재작업 2 ──
    const isKey = (p, k) => p.key === k || p.key.startsWith(`${k}-`);
    const listPages = ps.filter((q) => q.ok !== false && q.items.some((i) => i.kind === 'listOrder'));
    // 목록 화면은 머리말(.adm-intro)부터(D4 차례의 첫 줄) — 머리말 없이 여는 목록은 INTENDED.noIntro
    for (const p of listPages) {
      checks += 1;
      if (!p.items.some((i) => i.kind === 'intro' && i.variant === 'adm-intro') && !Object.keys(INTENDED.noIntro).some((k) => isKey(p, k))) {
        fails.push(`목록 화면 머리말(D4): ${p.key}:${p.role ?? '-'}@${width} 머리말(.adm-intro)이 없음 — 넣거나 INTENDED.noIntro 에 이유와 함께`);
      }
    }
    // 빈 목록이면 건수 줄을 비운다("0건" 같은 건수 글자가 남지 않음)
    for (const p of listPages.filter((q) => q.items.some((i) => i.kind === 'notice' && i.cls.includes('adm-notice--empty')))) {
      checks += 1;
      const cnt = p.items.find((i) => i.kind === 'notice' && i.variant === 'adm-count' && /\d/.test(i.text));
      if (cnt) fails.push(`빈 목록 건수 줄: ${p.key}:${p.role ?? '-'}@${width} "${cnt.text}" — 빈 목록이면 건수 줄을 비운다(다른 목록과 같게)`);
    }
    // D2 다섯 상태가 목록 카드 · 상세 창에 모두 나왔는가(가짜 자료가 모자라면 모양을 단언하지 못한다)
    for (const [at, key, label] of [['card', 'inquiries', '목록 카드'], ['dialog', 'inquiry-detail', '상세 창']]) {
      if (!ps.some((p) => isKey(p, key))) continue;
      checks += 1;
      const seen = new Set(of('status', (it) => it.variant === at).map((x) => x.it.v.value));
      const miss = Object.keys(DECIDED.inquiryTone).filter((s) => !seen.has(s));
      if (miss.length) fails.push(`예약 상태 꼬리표(D2) ${width}: ${label}에서 본 적 없는 상태 ${miss.join(' · ')} — 가짜 자료(screens.mjs INQUIRIES)와 상세 화면에 여섯 상태를 모두 둔다`);
    }
    // D3 보이는 입력 칸의 이름표에는 (필수) · (선택) 표시가 있다(거르기 · 센터 선택 줄 · 이름표가 눈에 보이지 않는 칸 빼고, 그 밖은 INTENDED.unmarked)
    for (const x of of('field')) {
      const v = x.it.v;
      if (!['above', 'left', 'wrap', 'other'].includes(v.labelAt) || v.labelIn === 'filter' || v.labelIn === 'scope') continue;
      checks += 1;
      if (!v.mark && !Object.hasOwn(INTENDED.unmarked, v.own ?? '')) fails.push(`필수 · 선택 표시(D3): ${x.p.key}:${x.p.role ?? '-'}@${width} [${v.own}] 이름표에 (필수) · (선택) 표시가 없음 — 붙이거나 INTENDED.unmarked 에 이유와 함께`);
    }

    // 포커스 테두리
    checks += 1;
    const rings = new Map();
    for (const p of ps) for (const r of p.rings ?? []) rings.set(r.ring, [...(rings.get(r.ring) ?? []), `${p.key} "${r.text}"`]);
    if (rings.size > 1) fails.push(`포커스 테두리 ${width}: ${rings.size}가지\n${[...rings].map(([k, w]) => `    ${k} ← ${[...new Set(w)].slice(0, 4).join(', ')}`).join('\n')}`);
  }
  // 오류 장면(E1 · E2 · E3)
  const er = checkErrors(v);
  fails.push(...er.fails);
  checks += er.checks;
  return { fails, checks };
}
