/**
 * 관리자 화면 시안(다: 운영실, 라: 원장님). 실제 관리자 화면 틀(dist/admin/index.html — AdminLayout)의
 * <main> 안에 넣는다. adm-* 클래스는 실제 관리자 화면의 전역 스타일 그대로다. 로그인 스크립트는 빼고 그린다.
 */
import { NL, esc, tag, TYPES, rows } from './data.mjs';

const steps = (cur) =>
  `<ol class="pt-steps" aria-label="글 만들기 단계">${['틀 고르기', '주요 정보', '만들기', '미리보기', '확인 요청']
    .map((t, i) => `<li${i + 1 < cur ? ' data-done' : ''}${i + 1 === cur ? ' aria-current="step"' : ''}>${t}</li>`)
    .join('')}</ol>`;

const actions = (btns, note = '') =>
  `<div class="pt-sticky-actions">${note ? `<p class="adm-autosave">${note}</p>` : ''}<div class="adm-form__actions">${btns}</div></div>`;

const statusLine = (...parts) => `<p class="pt-status-line">${parts.join('')}</p>`;
const badge = (t, cls = '') => `<span class="adm-badge ${cls}">${t}</span>`;

/* ── 다-1. 틀 고르기 ─────────────────────────────── */
const TPL = [
  ['공지사항에 올라가는 글', [
    ['소식지', '달력 · 주요 일정 · 소식 카드. AI 를 쓰지 않습니다.', '소식지'],
    ['학급개설안내', '반 정보를 넣으면 반 표와 안내 문장이 만들어집니다.', '학급 안내', true],
    ['설명회·간담회', '일정 · 예약과 안내 글이 함께 만들어집니다.', '설명회·행사'],
    ['일반 공지', '전할 내용을 넣으면 문장을 다듬습니다.', '공지'],
  ]],
  ['센터 이야기에 올라가는 글', [
    ['합격 소식', '합격 실적 화면에 넣은 줄에서 그해 것을 골라 보여 줍니다.', '합격 소식'],
    ['입시정보', '주제와 핵심 메모를 넣으면 본문을 정리합니다.', '입시정보'],
    ['수업 살펴보기', '과목 · 학년과 한 일 메모, 사진.', '수업 살펴보기'],
    ['우수 학습노트', '노트 사진과 눈여겨볼 점.', '학습노트'],
  ]],
];
const op1 = `${steps(1)}
<p class="adm-intro">어떤 글을 쓸지 고르세요. 틀을 고르면 올라갈 자리와 분류가 정해지고, 나중에 바꿀 수 없습니다.</p>
${TPL.map(
  ([g, list]) => `<p class="pt-tpl-group">${g}</p><ul class="pt-tpls">${list
    .map(
      ([t, d, cat, on]) => `<li><button type="button" class="pt-tpl" aria-pressed="${Boolean(on)}"><span class="pt-tpl__t">${t}</span><span class="pt-tpl__where">${cat}</span><span class="pt-tpl__d">${d}</span></button></li>`,
    )
    .join('')}</ul>`,
).join('')}
<p class="adm-help" style="margin-top:16px">틀 없이 쓰려면 <a class="adm-link" href="/admin/notices/">직접 쓰기(지금 글쓰기 도구)</a></p>
${actions('<a class="adm-btn" href="/admin/notices/">취소</a><a class="adm-btn adm-btn--primary" href="/__p/op-2">다음: 주요 정보 넣기</a>', '학급개설안내를 골랐습니다.')}`;

/* ── 다-2. 주요 정보 넣기(학급개설안내) ─────────────── */
const dayBtns = (on) =>
  ['일', '월', '화', '수', '목', '금', '토'].map((d) => `<button type="button" class="pt-day-btn" aria-pressed="${on.includes(d)}">${d}</button>`).join('');
const op2 = `${steps(2)}
${statusLine(badge('학급개설안내'), '<span>공지사항 · 학급 안내</span>', '<span>저장 안 됨</span>')}
<form class="adm-form adm-form--page" onsubmit="return false">
  <fieldset class="adm-fieldset pt-class-form"><legend>반 1</legend>
    <div class="pt-2col">
      <div class="adm-field"><label for="f-subj">과목 <span class="adm-req">필수</span></label><select id="f-subj" class="adm-input"><option>수학</option><option>과학</option></select></div>
      <div class="adm-field"><label for="f-grade">대상 학년 <span class="adm-req">필수</span></label><select id="f-grade" class="adm-input"><option>초5</option><option>초6</option></select></div>
    </div>
    <div class="adm-field"><label for="f-name">반 이름 <span class="adm-req">필수</span></label><input id="f-name" class="adm-input" value="초등 심화 A" /></div>
    <fieldset class="pt-days adm-field"><legend>요일 <span class="adm-req">필수</span></legend>${dayBtns(['월', '수'])}</fieldset>
    <div class="pt-2col">
      <div class="adm-field"><label for="f-t1">시작 시간</label><input id="f-t1" type="time" class="adm-input" value="16:00" /></div>
      <div class="adm-field"><label for="f-t2">끝 시간</label><input id="f-t2" type="time" class="adm-input" value="17:30" /></div>
    </div>
    <div class="adm-field"><label for="f-start">개강일 <span class="adm-req">필수</span></label><input id="f-start" type="date" class="adm-input" value="2027-06-07" /></div>
    <div class="adm-field"><label for="f-desc">한 줄 설명</label><input id="f-desc" class="adm-input" value="분수와 비율의 뜻을 말로 설명하는 연습" /><p class="adm-help">반 표에 그대로 들어갑니다. 40자 안쪽.</p></div>
  </fieldset>
  <details class="pt-fold"><summary>반 2 · 초등 심화 B <span>수학 · 초6 · 화·목 16:00</span></summary><div class="pt-fold__body"><p class="adm-help">펼쳐서 고칩니다.</p></div></details>
  <details class="pt-fold"><summary>반 3 · 초등 탐구 <span>과학 · 초5~초6 · 토 10:00</span></summary><div class="pt-fold__body"><p class="adm-help">펼쳐서 고칩니다.</p></div></details>
  <p style="margin-bottom:24px"><button type="button" class="adm-btn">+ 반 추가</button></p>
  <div class="adm-field"><label for="f-memo">더 전할 말 <span class="adm-req">선택</span></label><textarea id="f-memo" class="adm-input adm-textarea">6월부터 토요일 탐구반도 새로 엶. 진단 테스트 본 학생부터 반 배정.</textarea>
    <p class="adm-help">AI 가 안내 문장을 쓸 때 참고만 합니다. 날짜 · 시간 · 학년은 위 칸의 값만 화면에 나옵니다. 이 칸은 기기에 자동 보관하지 않습니다.</p></div>
  <div class="adm-field"><span style="font-weight:500">대표 사진 <span class="adm-req">선택</span></span><label class="adm-btn adm-file-btn" for="f-photo">사진 고르기</label><input id="f-photo" class="adm-file-input" type="file" accept="image/*" /><p class="adm-help">없으면 분류 기본 이미지가 들어갑니다.</p></div>
</form>
${actions('<button type="button" class="adm-btn">임시저장</button><a class="adm-btn adm-btn--primary" href="/__p/op-3">만들기</a>', '필수 칸이 모두 채워졌습니다.')}`;

/* ── 다-3. 만들기(진행 표시) ─────────────────────── */
const op3 = `${steps(3)}
<section class="adm-section" style="margin-top:0" aria-labelledby="mk"><h2 class="adm-h2" id="mk">글을 만들고 있습니다</h2>
  <div class="pt-bar" role="progressbar" aria-label="만들기 진행" aria-valuemin="0" aria-valuemax="100" aria-valuenow="60"><span style="width:60%"></span></div>
  <p class="pt-note-line" role="status">자동 채점 중 · 이 화면을 닫아도 임시저장된 글은 남습니다.</p>
  <ol class="pt-progress" style="margin-top:16px">
    <li data-state="done"><span class="pt-progress__ic" aria-hidden="true">✓</span><div><p class="pt-progress__t">입력 확인<span class="sr-only"> 완료</span></p><p class="pt-progress__d">빠진 칸 · 금지 문구 · 전화번호와 이름 가리기</p></div></li>
    <li data-state="done"><span class="pt-progress__ic" aria-hidden="true">✓</span><div><p class="pt-progress__t">안내 문장 쓰기<span class="sr-only"> 완료</span></p><p class="pt-progress__d">제목 · 요약 한 줄 · 안내 문장만 씁니다. 반 표는 넣은 값 그대로 그립니다.</p></div></li>
    <li data-state="now"><span class="pt-progress__ic" aria-hidden="true">3</span><div><p class="pt-progress__t">자동 채점<span class="sr-only"> 진행 중</span></p><p class="pt-progress__d">사실 일치 · 빠짐 없음 · 읽기 쉬움 · 홈페이지와 어울림 · 규정 준수</p></div></li>
    <li><span class="pt-progress__ic" aria-hidden="true">4</span><div><p class="pt-progress__t">기준 미달이면 고쳐 쓰기</p><p class="pt-progress__d">95점 미만이면 감점 사유를 넣어 다시 씁니다. 최대 3번.</p></div></li>
    <li><span class="pt-progress__ic" aria-hidden="true">5</span><div><p class="pt-progress__t">미리보기 준비</p></div></li>
  </ol>
</section>
<section class="adm-section" aria-labelledby="inp"><h2 class="adm-h2" id="inp">넣은 정보</h2>
  <ul class="adm-list"><li class="adm-card"><p class="adm-card__title">초등 심화 A</p><p class="adm-card__meta">수학 · 초5 · 월 · 수 16:00–17:30 · 개강 6월 7일(월)</p></li>
  <li class="adm-card"><p class="adm-card__title">초등 심화 B</p><p class="adm-card__meta">수학 · 초6 · 화 · 목 16:00–17:30 · 개강 6월 8일(화)</p></li>
  <li class="adm-card"><p class="adm-card__title">초등 탐구</p><p class="adm-card__meta">과학 · 초5~초6 · 토 10:00–12:00 · 개강 6월 12일(토)</p></li></ul>
</section>
${actions('<a class="adm-btn" href="/__p/op-2">멈추고 정보 고치기</a>')}`;

/* ── 다-4. 미리보기와 고치기 ─────────────────────── */
const scoreTable = (rowsArr) =>
  `<table class="pt-score-table"><caption class="sr-only">항목별 점수</caption><tbody>${rowsArr
    .map(([k, v, max, low]) => `<tr${low ? ' class="is-low"' : ''}><th scope="row">${k}</th><td>${v} / ${max}</td></tr>`)
    .join('')}</tbody></table>`;
const preview = (src, title) => `<div class="pt-preview" data-preview>
  <div class="pt-preview__bar"><p>미리보기 — 실제 글과 같은 모양</p><div class="pt-preview__widths" role="group" aria-label="미리보기 폭"><button type="button" class="adm-btn adm-btn--small" aria-pressed="true" data-w="phone">휴대폰 폭</button><button type="button" class="adm-btn adm-btn--small" aria-pressed="false" data-w="pc">PC 폭</button></div></div>
  <div class="pt-preview__frame"><iframe src="${src}" title="${title}" loading="lazy"></iframe></div></div>`;
const previewScript = `<script>(() => { for (const box of document.querySelectorAll('[data-preview]')) { const wrap = box.querySelector('.pt-preview__frame'); const f = box.querySelector('iframe'); const set = (w) => { const phone = w === 'phone'; box.classList.toggle('pt-preview--phone', phone); for (const b of box.querySelectorAll('[data-w]')) b.setAttribute('aria-pressed', String(b.dataset.w === w)); if (phone) { f.style.cssText = ''; wrap.style.height = ''; return; } const s = Math.min(1, (wrap.clientWidth - 24) / 1280); f.style.cssText = 'flex:none;width:1280px;max-width:none;height:' + Math.round(900 / s) + 'px;transform:scale(' + s + ');transform-origin:top left'; wrap.style.height = (900 + 24) + 'px'; wrap.style.justifyContent = 'flex-start'; }; for (const b of box.querySelectorAll('[data-w]')) b.addEventListener('click', () => set(b.dataset.w)); set(window.innerWidth >= 1024 ? 'pc' : 'phone'); } })();</script>`;

const op4 = `${steps(4)}
<div class="pt-review">
  <div class="pt-review__main">
    <div class="pt-score"><p class="pt-score__v">97<small>점</small></p><p class="pt-score__t">기준 통과 (95점 이상)</p><p class="pt-score__d">한 번에 통과했습니다. 원장님 확인 화면에 이 점수가 함께 붙습니다.</p></div>
    <details class="pt-fold" style="margin-top:8px"><summary>항목별 점수와 감점 사유 <span>3건</span></summary><div class="pt-fold__body">
      ${scoreTable([['사실 일치', 30, 30], ['빠짐 없음', 15, 15], ['읽기 쉬움', 19, 20, true], ['홈페이지와 어울림', 19, 20, true], ['규정 준수', 14, 15, true]])}
      <ul class="pt-reasons" style="margin-top:12px"><li class="pt-reason"><p class="pt-reason__h">읽기 쉬움<span class="pt-reason__pt">−1</span></p><p class="pt-reason__q">첫 문단 둘째 문장이 조금 깁니다.</p></li>
      <li class="pt-reason"><p class="pt-reason__h">홈페이지와 어울림<span class="pt-reason__pt">−1</span></p><p class="pt-reason__q">'끝까지 풀어 보는 힘'이 다른 글과 표현이 겹칩니다.</p></li>
      <li class="pt-reason"><p class="pt-reason__h">규정 준수<span class="pt-reason__pt">−1</span></p><p class="pt-reason__q">요약 한 줄이 권장 길이보다 깁니다.</p></li></ul></div></details>
    <div style="margin-top:16px">${preview('/__p/class-open?frame=1&ai=1', '학급개설안내 글 미리보기')}</div>
  </div>
  <div class="pt-review__side">
    <h2 class="adm-h2">문장 고치기</h2>
    <p class="adm-help" style="margin-bottom:12px"><span class="pt-ai-chip">AI</span> 가 쓴 문장입니다. 직접 고칠 수 있습니다. 날짜 · 시간 · 숫자 · 학년은 문장에 넣을 수 없습니다(반 표에 이미 있음).</p>
    <div class="adm-field"><label for="s1" class="pt-ai-label"><span class="pt-ai-chip">AI</span> 첫 문단</label><textarea id="s1" class="adm-input adm-textarea adm-textarea--short">새 학기를 앞두고 초등 심화반을 새로 엽니다. 개념을 스스로 설명하고 문제를 끝까지 풀어 보는 힘을 기르는 반입니다.</textarea></div>
    <div class="adm-field"><label for="s2" class="pt-ai-label"><span class="pt-ai-chip">AI</span> 둘째 문단</label><textarea id="s2" class="adm-input adm-textarea adm-textarea--short">반마다 대상과 시간이 다르니 아래에서 맞는 반을 확인해 주세요. 반을 정하기 전에 진단 테스트로 지금 수준을 함께 살펴봅니다.</textarea></div>
    <div class="adm-field"><label for="s3" class="pt-ai-label"><span class="pt-ai-chip">AI</span> 신청 방법</label><textarea id="s3" class="adm-input adm-textarea adm-textarea--short">진단 테스트를 예약하시면 결과를 바탕으로 알맞은 반을 안내해 드립니다.</textarea></div>
    <fieldset class="adm-fieldset"><legend>다시 만들기</legend>
      <div class="adm-field"><label for="again">고치고 싶은 점 한 줄</label><input id="again" class="adm-input" placeholder="예: 더 짧게, 탐구반 소개를 앞에" /></div>
      <button type="button" class="adm-btn">다시 만들기</button><p class="adm-help" style="margin-top:8px">오늘 이 센터에서 남은 횟수 7번</p></fieldset>
    <p class="adm-help">반 정보(표)는 <a class="adm-link" href="/__p/op-2">2단계 주요 정보</a>에서 고칩니다.</p>
  </div>
</div>
${actions('<button type="button" class="adm-btn">임시저장</button><a class="adm-btn adm-btn--primary" href="/__p/op-5">확인 요청</a>', '고친 문장은 확인 요청 때 같은 자동 검사를 다시 거칩니다.')}
${previewScript}`;

/* ── 다-5. 확인 요청 ─────────────────────────────── */
const op5 = `${steps(5)}
<div class="pt-done-box" role="status"><p class="pt-done-box__t">원장님께 확인을 요청했습니다</p><p>원장님이 공개하면 홈페이지 공지사항에 올라갑니다. 돌려보내면 사유와 함께 이 글이 임시저장으로 돌아옵니다.</p></div>
<section class="adm-section" aria-labelledby="st"><h2 class="adm-h2" id="st">이 글의 상태</h2>
  <ol class="pt-progress"><li data-state="done"><span class="pt-progress__ic" aria-hidden="true">✓</span><div><p class="pt-progress__t">임시저장</p><p class="pt-progress__d">5월 20일 13:52</p></div></li>
  <li data-state="now"><span class="pt-progress__ic" aria-hidden="true">2</span><div><p class="pt-progress__t">확인 대기 <span class="sr-only">(지금)</span></p><p class="pt-progress__d">5월 20일 14:10 요청 · 이 동안에는 고칠 수 없습니다</p></div></li>
  <li><span class="pt-progress__ic" aria-hidden="true">3</span><div><p class="pt-progress__t">공개</p><p class="pt-progress__d">원장님만 공개할 수 있습니다</p></div></li></ol>
</section>
<section class="adm-section" aria-labelledby="sm"><h2 class="adm-h2" id="sm">요청한 글</h2>
  <div class="adm-card"><p class="adm-badges">${badge('확인 대기', 'pt-badge-wait')}${badge('학급개설안내')}${badge('97점', 'pt-badge-score')}</p><p class="adm-card__title">6월 초등 심화반 개설 안내</p><p class="adm-card__meta">공지사항 · 학급 안내 · ${NL.center}</p>
  <div class="adm-card__actions"><a class="adm-btn adm-btn--small" href="/__p/op-4">미리보기</a><button type="button" class="adm-btn adm-btn--small">요청 취소하고 고치기</button></div></div>
</section>
${actions('<a class="adm-btn" href="/admin/notices/">공지사항 목록으로</a><a class="adm-btn adm-btn--primary" href="/__p/op-1">새 글 만들기</a>')}`;

/* ── 다-6. 기준 미달 ─────────────────────────────── */
const opBelow = `${steps(4)}
<div class="pt-review">
  <div class="pt-review__main">
    <div class="pt-score pt-score--fail"><p class="pt-score__v">88<small>점</small></p><p class="pt-score__t">기준 미달 — 3번 모두 95점에 못 미쳤습니다</p><p class="pt-score__d">가장 높은 점수의 글을 보여 드립니다. 직접 고쳐서 확인 요청할 수 있습니다.</p></div>
    <h2 class="adm-h2" style="margin-top:20px">감점 사유</h2>
    <ul class="pt-reasons">
      <li class="pt-reason"><p class="pt-reason__h">읽기 쉬움<span class="pt-reason__pt">−6</span></p><p class="pt-reason__q">첫 문단 둘째 문장이 너무 깁니다. 두 문장으로 나눠 주세요.</p></li>
      <li class="pt-reason"><p class="pt-reason__h">홈페이지와 어울림<span class="pt-reason__pt">−4</span></p><p class="pt-reason__q">말투가 섞여 있습니다: <mark class="pt-bad">확인해 보세요</mark> · <mark class="pt-bad">열어요</mark>. 홈페이지는 '~합니다'로 씁니다.</p></li>
      <li class="pt-reason"><p class="pt-reason__h">빠짐 없음<span class="pt-reason__pt">−2</span></p><p class="pt-reason__q">'초등 탐구' 반 소개가 안내 문장에 없습니다.</p></li>
    </ul>
    <details class="pt-fold" style="margin-top:12px"><summary>시도 기록 <span>3번</span></summary><div class="pt-fold__body">
      ${scoreTable([['1번째', 79, 100], ['2번째 · 즉시 불합격', 0, 100, true], ['3번째(아래 글)', 88, 100]])}
      <ul class="pt-reasons" style="margin-top:12px"><li class="pt-reason pt-reason--stop"><p class="pt-reason__h">2번째: 날짜 · 숫자 금지 위반<span class="pt-reason__pt">불합격</span></p><p class="pt-reason__q">AI 문장에 <mark class="pt-bad">다음 주 월요일</mark>이 들어 있었습니다. 날짜는 반 표에만 나옵니다.</p></li></ul>
    </div></details>
  </div>
  <div class="pt-review__side">
    <h2 class="adm-h2">직접 고치기</h2>
    <p class="adm-help" style="margin-bottom:12px">표시된 곳을 고쳐 주세요. 고친 문장에 같은 자동 검사(금지 문구 · 개인정보 · 날짜와 숫자)를 다시 겁니다.</p>
    <div class="adm-field"><label for="b1" class="pt-ai-label"><span class="pt-ai-chip">AI</span> 첫 문단</label><textarea id="b1" class="adm-input adm-textarea" aria-invalid="true" aria-describedby="b1e">초등 심화반을 새로 열어요. 개념을 스스로 설명하고 문제를 끝까지 풀어 보면서 생각하는 힘을 기르고 학교 수업보다 한 걸음 더 나아가 깊이 있게 배우는 반이니 아이에게 맞는지 확인해 보세요.</textarea><p class="adm-help" id="b1e">말투 섞임 2곳 · 긴 문장 1개</p></div>
    <div class="adm-field"><label for="b2" class="pt-ai-label"><span class="pt-ai-chip">AI</span> 신청 방법</label><textarea id="b2" class="adm-input adm-textarea adm-textarea--short">진단 테스트를 예약하시면 결과를 바탕으로 알맞은 반을 안내해 드립니다.</textarea></div>
    <p class="adm-help">직접 고쳐서 보내면 채점 결과(88점, 감점 사유)가 원장님 확인 화면에 함께 붙습니다.</p>
  </div>
</div>
${actions('<button type="button" class="adm-btn">다시 만들기</button><button type="button" class="adm-btn adm-btn--primary">직접 고쳐서 확인 요청</button>', '오늘 이 센터에서 남은 횟수 4번 · 임시저장됨')}`;

/* ── 다-7. 소식지 입력 ───────────────────────────── */
const typeSelect = (id, sel) =>
  `<select id="${id}" class="adm-input">${['closed', 'exam', 'event', 'term', 'pay'].map((t) => `<option${t === sel ? ' selected' : ''}>${TYPES[t]}</option>`).join('')}</select>`;
const evCompact = [
  ['term', '5월 10일(월)', '초등 심화반 개강'],
  ['event', '5월 15일(토)', '학부모 간담회'],
  ['event', '5월 22일(토)', '과학 탐구 발표회'],
  ['exam', '5월 22일(토)', '중3 모의 평가'],
  ['event', '5월 26일–28일', '초등 사고력 특강'],
  ['term', '5월 31일(월)', '5월 정규반 종강'],
];
const calIn = () => {
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const items = (d) => {
    const out = [];
    if (d === 5) out.push(['closed', '어린이날 휴원']);
    if (d === 13) out.push(['open', '부처님오신날 정상수업']);
    for (const e of NL.events) if (d >= e.s && d <= e.e) out.push([e.type, d === e.s ? e.t : `${e.t} 계속`]);
    if (d === NL.pay.s) out.push(['pay', '납부 시작']);
    if (d === NL.pay.e) out.push(['pay', '납부 마감']);
    return out;
  };
  return `<table class="pt-calin"><caption class="sr-only">${NL.year}년 ${NL.month}월 — 날짜를 눌러 일정 넣기</caption><thead><tr>${DOW.map((d) => `<th scope="col">${d}</th>`).join('')}</tr></thead><tbody>${rows()
    .map(
      ({ days }) =>
        `<tr>${days
          .map((d) => {
            if (d === null) return '<td class="is-out"></td>';
            const it = items(d);
            const cls = [it.some((x) => x[0] === 'closed') ? 'pt-day--closed' : '', d >= NL.pay.s && d <= NL.pay.e ? 'pt-day--pay' : ''].join(' ');
            return `<td class="${cls}"><button type="button" aria-pressed="${d === 22}" ><span class="pt-day__n">${d}<span class="sr-only">일, ${it.length ? `일정 ${it.length}건` : '일정 넣기'}</span></span>${it
              .map(([t, x]) => `<span class="pt-ev"><i class="m m--${t}" aria-hidden="true"></i>${esc(x)}</span>`)
              .join('')}${it.length ? '' : '<span class="pt-calin__add" aria-hidden="true">+</span>'}</button></td>`;
          })
          .join('')}</tr>`,
    )
    .join('')}</tbody></table>`;
};

const nlList = `
<details class="pt-fold"><summary>학사 주차 <span>4개 지정</span></summary><div class="pt-fold__body">
  <ul class="pt-wkin">${NL.weeks
    .map((w) => `<li><span>${w.n}주차</span><div class="adm-field"><label for="w${w.n}s">시작</label><input id="w${w.n}s" type="date" class="adm-input" value="2027-05-${String(w.s).padStart(2, '0')}" /></div><div class="adm-field"><label for="w${w.n}e">끝</label><input id="w${w.n}e" type="date" class="adm-input" value="2027-05-${String(w.e).padStart(2, '0')}" /></div></li>`)
    .join('')}</ul><p style="margin-top:8px"><button type="button" class="adm-btn adm-btn--small">+ 5주차</button></p></div></details>
<details class="pt-fold" open><summary>공휴일 <span>2일 · 자동으로 들어옴</span></summary><div class="pt-fold__body">
  <ul class="pt-holi">
    <li><p class="pt-holi__t">5월 5일(수) 어린이날</p><div class="pt-segs" role="radiogroup" aria-label="5월 5일 수업"><label><input type="radio" name="h5" /><i class="m m--open" aria-hidden="true"></i>정상수업</label><label><input type="radio" name="h5" checked /><i class="m m--closed" aria-hidden="true"></i>휴원</label></div></li>
    <li><p class="pt-holi__t">5월 13일(목) 부처님오신날</p><div class="pt-segs" role="radiogroup" aria-label="5월 13일 수업"><label><input type="radio" name="h13" checked /><i class="m m--open" aria-hidden="true"></i>정상수업</label><label><input type="radio" name="h13" /><i class="m m--closed" aria-hidden="true"></i>휴원</label></div></li>
  </ul></div></details>
<details class="pt-fold" open><summary>주요 일정 <span>7건</span></summary><div class="pt-fold__body">
  <ul class="pt-evlist">
    <li class="pt-evrow"><div class="pt-evrow__head"><p>${tag('exam')} 고치는 중</p><button type="button" class="adm-btn adm-btn--small">지우기</button></div>
      <div class="adm-field"><label for="e1k">종류</label>${typeSelect('e1k', 'exam')}<p class="adm-help">색은 종류에 따라 정해집니다.</p></div>
      <div class="pt-2col"><div class="adm-field"><label for="e1s">시작일</label><input id="e1s" type="date" class="adm-input" value="2027-05-06" /></div><div class="adm-field"><label for="e1e">끝 날(하루면 비움)</label><input id="e1e" type="date" class="adm-input" value="2027-05-08" /></div></div>
      <div class="adm-field"><label for="e1t">내용</label><input id="e1t" class="adm-input" value="중등 단원 평가" /></div>
      <div class="adm-field"><label for="e1n">덧붙임 <span class="adm-req">선택</span></label><input id="e1n" class="adm-input" value="중1~중3 · 수업 시간 안에서 봅니다" /></div></li>
    ${evCompact
      .map(([t, d, x]) => `<li class="adm-card"><p class="adm-badges">${tag(t)}</p><p class="adm-card__title">${x}</p><p class="adm-card__meta">${d}</p><div class="adm-card__actions"><button type="button" class="adm-btn adm-btn--small">고치기</button></div></li>`)
      .join('')}
  </ul><button type="button" class="adm-btn adm-btn--block">+ 일정 넣기</button></div></details>
<details class="pt-fold"><summary>수강료 납부 <span>5월 24일–29일</span></summary><div class="pt-fold__body">
  <div class="pt-2col"><div class="adm-field"><label for="p1">시작일</label><input id="p1" type="date" class="adm-input" value="2027-05-24" /></div><div class="adm-field"><label for="p2">끝 날</label><input id="p2" type="date" class="adm-input" value="2027-05-29" /></div></div>
  <div class="adm-field"><label for="p3">문구</label><input id="p3" class="adm-input" value="${NL.pay.t}" /><p class="adm-help">금액은 넣지 않습니다.</p></div></div></details>
<details class="pt-fold"><summary>소식 카드 <span>3개 · 매월 사용 1개</span></summary><div class="pt-fold__body">
  <ul class="adm-list">${NL.cards
    .map((c, i) => `<li class="adm-card"><p class="adm-card__title">${String(i + 1).padStart(2, '0')} ${esc(c.t)}</p><p class="adm-card__meta">${esc(c.when)}${c.table ? ' · 표 있음' : ''}${i === 2 ? ' · 매월 사용' : ''}</p><div class="adm-card__actions"><button type="button" class="adm-btn adm-btn--small">고치기</button>${c.table ? '<button type="button" class="adm-btn adm-btn--small">표 고치기</button>' : ''}</div></li>`)
    .join('')}</ul><p style="margin-top:10px"><button type="button" class="adm-btn adm-btn--block">+ 카드 넣기</button></p></div></details>`;

const opNl = `${statusLine(badge('소식지'), '<span>공지사항 · 소식지 · AI 를 쓰지 않음</span>', '<span>임시저장 5월 20일 13:40</span>')}
<div class="pt-2col" style="max-width:520px">
  <div class="adm-field"><label for="nm">달</label><select id="nm" class="adm-input"><option>2027년 5월</option><option>2027년 6월</option></select></div>
  <div class="adm-field"><span style="font-weight:500">센터</span><p class="adm-input" style="background:var(--c-bg-alt)">${NL.center}</p></div>
</div>
<p class="adm-help" style="margin-bottom:16px">센터와 달마다 한 건입니다. 다시 저장하면 같은 글을 고칩니다.</p>
<div class="pt-nl-grid">
  <section class="pt-nl-wide" aria-labelledby="calin"><div class="pt-mode"><h2 class="adm-h2" id="calin" style="margin:0">달력에서 넣기</h2></div>
    <p class="adm-help" style="margin-bottom:8px">날짜를 누르면 오른쪽에 그 날의 일정이 열립니다. 휴대폰에서는 아래 목록으로 넣습니다.</p>
    ${calIn()}
    <div style="margin-top:12px"><ul class="pt-legend">${['closed', 'open', 'exam', 'event', 'term', 'pay'].map((t) => `<li>${tag(t)}</li>`).join('')}</ul></div>
  </section>
  <div>
    <section class="pt-panel pt-nl-wide" aria-labelledby="pn" style="margin-bottom:16px"><h2 class="pt-panel__t" id="pn">5월 22일(토) · 일정 2건</h2>
      <ul class="pt-evlist">
        <li class="pt-evrow"><div class="pt-evrow__head"><p>${tag('event')}</p><button type="button" class="adm-btn adm-btn--small">지우기</button></div><div class="adm-field"><label for="d1">내용</label><input id="d1" class="adm-input" value="과학 탐구 발표회" /></div></li>
        <li class="pt-evrow"><div class="pt-evrow__head"><p>${tag('exam')}</p><button type="button" class="adm-btn adm-btn--small">지우기</button></div><div class="adm-field"><label for="d2">내용</label><input id="d2" class="adm-input" value="중3 모의 평가" /></div></li>
      </ul>
      <button type="button" class="adm-btn adm-btn--block">+ 이 날에 일정 넣기</button>
    </section>
    <h2 class="adm-h2 pt-nl-narrow-only">날짜 고르기 + 내용</h2>
    ${nlList}
  </div>
</div>
${actions('<button type="button" class="adm-btn">임시저장</button><a class="adm-btn" href="/__p/nl-a">미리보기</a><button type="button" class="adm-btn adm-btn--primary">확인 요청</button>', '소식지는 만들기(AI) 단계가 없습니다. 넣은 값이 그대로 달력이 됩니다.')}`;

/* ── 라. 원장님 화면 ─────────────────────────────── */
const QUEUE = [
  { t: '6월 초등 심화반 개설 안내', c: '송도센터', k: '학급개설안내', s: '97점', at: '5월 20일 14:10', ord: 4, href: '/__p/dir-review' },
  { t: '중등 학부모 간담회 안내', c: '송도센터', k: '설명회·간담회', s: '96점', at: '5월 3일 10:02', ord: 2, extra: '일정 1건 함께 공개' },
  { t: '2027년 5월 소식지', c: '청라센터', k: '소식지', s: '자동 검사 통과', at: '4월 28일 17:30', ord: 1, note: 'AI 없음' },
  { t: '초등 탐구반 수업 살펴보기', c: '김포한강센터', k: '수업 살펴보기', s: '88점 · 직접 고침', low: true, at: '5월 19일 18:45', ord: 3 },
];
const qCard = (q) => `<li class="adm-card pt-q-card${q.low ? '' : ''}"><div class="pt-q-card__top"><p class="adm-badges">${badge(q.c)}${badge(q.k)}${badge(q.s, q.low ? 'pt-badge-low' : 'pt-badge-score')}</p></div>
  <p class="adm-card__title">${q.t}</p><p class="adm-card__meta">${q.at} 요청 · 운영실${q.extra ? ` · ${q.extra}` : ''}${q.low ? ' · 기준 미달이라 운영실이 직접 고쳐 보냄' : ''}</p>
  <div class="adm-card__actions"><a class="adm-btn adm-btn--small${q.href ? ' adm-btn--primary' : ''}" href="${q.href ?? '/__p/dir-review'}">열어 보기</a></div></li>`;

const dirDash = `<div class="adm-stats">
  <div class="adm-stat pt-stat-wait"><p class="adm-stat__label">확인 대기</p><p class="adm-stat__value">${QUEUE.length}건</p><a class="adm-btn adm-btn--primary" href="/__p/dir-queue">확인 대기 열기</a></div>
  <div class="adm-stat"><p class="adm-stat__label">새 예약</p><p class="adm-stat__value">2건</p><a class="adm-btn" href="/admin/inquiries/?status=new">예약함 열기</a></div>
</div>
<section class="adm-section" aria-labelledby="dq"><h2 class="adm-h2" id="dq">확인 대기 · 오래된 순</h2><ul class="adm-list">${[...QUEUE].sort((a, b) => a.ord - b.ord).slice(0, 3).map(qCard).join('')}</ul>
  <a class="adm-btn adm-more" href="/__p/dir-queue">확인 대기 ${QUEUE.length}건 모두 보기</a></section>
<section class="adm-section" aria-labelledby="dw"><h2 class="adm-h2" id="dw">이번 주 설명회</h2><ul class="adm-list"><li class="adm-card"><p class="adm-card__title">중등 학부모 간담회</p><p class="adm-badges">${badge('송도센터')}${badge('확인 대기', 'pt-badge-wait')}</p><p class="adm-card__meta">2027. 5. 15. (토) 10:30</p><p class="adm-card__meta">송도센터 3층 세미나실</p></li></ul></section>`;

const dirQueue = `<p class="adm-intro">운영실이 확인을 요청한 글입니다. 공개 전에는 방문자 화면에 나오지 않습니다.</p>
<div class="adm-chips" role="group" aria-label="종류"><button type="button" class="adm-chip" aria-pressed="true">전체 ${QUEUE.length}</button><button type="button" class="adm-chip" aria-pressed="false">공지사항 3</button><button type="button" class="adm-chip" aria-pressed="false">센터 이야기 1</button><button type="button" class="adm-chip" aria-pressed="false">기준 미달 1</button></div>
<div class="adm-toolbar"><label class="adm-filter">센터<select class="adm-input"><option>전체 센터</option><option>송도센터</option></select></label><label class="adm-filter">정렬<select class="adm-input"><option>오래된 순</option><option>최근 순</option></select></label></div>
<p class="adm-count">${QUEUE.length}건</p>
<ul class="adm-list">${[...QUEUE].sort((a, b) => a.ord - b.ord).map(qCard).join('')}</ul>`;

const dirReview = `${statusLine(badge('확인 대기', 'pt-badge-wait'), badge(NL.center), badge('학급개설안내'), '<span>운영실 · 5월 20일 14:10 요청</span>')}
<div class="pt-review">
  <div class="pt-review__main">
    ${preview('/__p/class-open?frame=1&ai=1', '확인할 글 미리보기')}
    <p class="adm-help" style="margin-top:8px"><span class="pt-ai-chip">AI</span> 표시와 노란 밑줄은 AI 가 쓴 문장입니다. 반 표 · 날짜 · 시간은 운영실이 넣은 값 그대로입니다.</p>
  </div>
  <div class="pt-review__side">
    <div class="pt-score"><p class="pt-score__v">97<small>점</small></p><p class="pt-score__t">자동 채점 통과</p><p class="pt-score__d">1번 만에 통과 · 운영실이 문장을 고치지 않음</p></div>
    ${scoreTable([['사실 일치', 30, 30], ['빠짐 없음', 15, 15], ['읽기 쉬움', 19, 20, true], ['홈페이지와 어울림', 19, 20, true], ['규정 준수', 14, 15, true]])}
    <details class="pt-fold" style="margin-top:12px"><summary>감점 사유 <span>3건</span></summary><div class="pt-fold__body"><ul class="pt-reasons">
      <li class="pt-reason"><p class="pt-reason__h">읽기 쉬움<span class="pt-reason__pt">−1</span></p><p class="pt-reason__q">첫 문단 둘째 문장이 조금 깁니다.</p></li>
      <li class="pt-reason"><p class="pt-reason__h">어울림<span class="pt-reason__pt">−1</span></p><p class="pt-reason__q">다른 글과 표현이 겹칩니다.</p></li>
      <li class="pt-reason"><p class="pt-reason__h">규정 준수<span class="pt-reason__pt">−1</span></p><p class="pt-reason__q">요약 한 줄이 권장 길이보다 깁니다.</p></li></ul></div></details>
    <section class="adm-section" style="margin-top:20px" aria-labelledby="ck"><h2 class="adm-h2" id="ck">자동 검사</h2>
      <ul class="pt-progress"><li data-state="done"><span class="pt-progress__ic" aria-hidden="true">✓</span><p class="pt-progress__t">금지 문구 없음</p></li><li data-state="done"><span class="pt-progress__ic" aria-hidden="true">✓</span><p class="pt-progress__t">전화번호 · 학생 이름 없음</p></li><li data-state="done"><span class="pt-progress__ic" aria-hidden="true">✓</span><p class="pt-progress__t">AI 문장에 날짜 · 숫자 · 학년 없음</p></li></ul></section>
    <section class="adm-section" style="margin-top:20px" aria-labelledby="src"><h2 class="adm-h2" id="src">운영실이 넣은 원본</h2>
      <dl class="adm-dl pt-src"><dt>반 1</dt><dd>초등 심화 A · 수학 · 초5 · 월 · 수 16:00–17:30 · 개강 6월 7일</dd><dt>반 2</dt><dd>초등 심화 B · 수학 · 초6 · 화 · 목 16:00–17:30 · 개강 6월 8일</dd><dt>반 3</dt><dd>초등 탐구 · 과학 · 초5~초6 · 토 10:00–12:00 · 개강 6월 12일</dd><dt>메모</dt><dd><p class="pt-memo">6월부터 토요일 탐구반도 새로 엶. 진단 테스트 본 학생부터 반 배정.</p></dd></dl></section>
    <details class="pt-fold" style="margin-top:20px"><summary>돌려보낼 때 사유 <span>운영실에 보입니다</span></summary><div class="pt-fold__body"><div class="adm-field"><label for="why">사유 한 줄</label><input id="why" class="adm-input" placeholder="예: 탐구반 개강일 다시 확인해 주세요" /></div></div></details>
  </div>
</div>
${actions('<button type="button" class="adm-btn">돌려보내기</button><button type="button" class="adm-btn">고쳐서 공개</button><button type="button" class="adm-btn adm-btn--primary">공개</button>', '공개 버튼을 누르면 같은 자동 검사를 한 번 더 돌린 뒤 공개합니다.')}
${previewScript}`;

export const ADMIN_PAGES = [
  { name: 'op-1', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '메모로 글 만들기', label: '1단계 틀 고르기', html: op1 },
  { name: 'op-2', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '메모로 글 만들기', label: '2단계 주요 정보 넣기(학급개설안내)', html: op2 },
  { name: 'op-3', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '메모로 글 만들기', label: '3단계 만들기(진행 표시)', html: op3 },
  { name: 'op-4', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '메모로 글 만들기', label: '4단계 미리보기와 고치기', html: op4, wide: true },
  { name: 'op-5', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '메모로 글 만들기', label: '5단계 확인 요청', html: op5 },
  { name: 'op-below', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '메모로 글 만들기', label: '기준 미달일 때', html: opBelow, wide: true },
  { name: 'op-newsletter', group: '다', shell: 'admin', role: 'staff', active: 'notices', title: '소식지 만들기', label: '소식지 입력(휴대폰 목록 · PC 달력)', html: opNl, wide: true },
  { name: 'dir-dashboard', group: '라', shell: 'admin', role: 'owner', active: 'dashboard', title: '대시보드', label: '대시보드 "확인 대기 N건"', html: dirDash },
  { name: 'dir-queue', group: '라', shell: 'admin', role: 'owner', active: 'review', title: '확인 대기', label: '확인 대기 목록', html: dirQueue },
  { name: 'dir-review', group: '라', shell: 'admin', role: 'owner', active: 'review', title: '글 확인', label: '글 하나 열기(미리보기 · 원본 · 점수 · AI 문장 · 버튼)', html: dirReview, wide: true },
];
