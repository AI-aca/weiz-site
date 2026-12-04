/**
 * 방문자 화면 시안(가: 소식지 3안, 나: 틀별 글 모양).
 * 실제 글 페이지(dist 의 /songdo/notices/view/)의 <article> 자리에 넣는다. {{c}} 는 serve.mjs 가
 * 실제 글 틀(PostArticle)의 범위 속성(data-astro-cid-…)으로 바꿔, 지금 글 모양(제목·본문·목록으로)이 그대로 적용된다.
 */
import {
  NL, esc, calendar, legend, agenda, groupedAgenda, newsCards, tag, summaryTags,
  RES, PERIODS, countCat, resLegend, resRows, byYear,
} from './data.mjs';

const RESERVE = '/reserve/?center=songdo';

function cover(name, big, cls = 'post__cover') {
  return `<figure class="${cls}" {{c}}><picture {{c}}><source type="image/avif" srcset="/img/${name}-480.avif 480w, /img/${name}-${big}.avif ${big}w" sizes="(min-width: 1024px) 960px, 100vw" /><img src="/img/${name}-${big}.webp" srcset="/img/${name}-480.webp 480w, /img/${name}-${big}.webp ${big}w" sizes="(min-width: 1024px) 960px, 100vw" width="1037" height="691" alt="" {{c}} /></picture></figure>`;
}

function head(category, date, title, extra = '') {
  return `<header class="post__head" {{c}}><p class="post__meta" {{c}}><span class="post__category" {{c}}>${esc(category)}</span><time {{c}}>${esc(date)}</time>${extra}</p><h1 class="post__title" {{c}}>${esc(title)}</h1></header>`;
}

const back = (href = '/songdo/notices/') => `<p class="post__back" {{c}}><a href="${href}" {{c}}>목록으로</a></p>`;
const article = (cls, inner) => `<article class="container post ${cls}" {{c}}>${inner}</article>`;

/* ── 가. 소식지 ───────────────────────────────────── */
const S = summaryTags();
const sumTags = `<p class="pt-nl-month__sum"><span class="pt-tag">주요 일정 ${S.total}건</span>${tag('closed', `휴원 ${S.closed}일`)}${tag('pay', `납부 ${NL.pay.s}–${NL.pay.e}일`)}</p>`;

const nlA = article(
  'pt-nl pt-nl-a',
  `${head('소식지', '2027년 4월 28일', `${NL.year}년 ${NL.month}월 소식지`)}
  <div class="pt-nl-month"><p class="pt-nl-month__num" aria-hidden="true">05</p><p class="pt-nl-month__label">${NL.year}년 ${NL.month}월 · ${NL.center}</p>${sumTags}</div>
  <div class="pt-nl-legend"><p class="pt-legend__title" id="lgA">표시 설명 — 색이 아니라 모양과 글자로 구분합니다</p>${legend()}</div>
  <div class="pt-nl-cal">${calendar({ text: true, big: true, id: 'calA' })}</div>
  <section class="pt-only-narrow" aria-labelledby="agA"><h2 class="pt-section-t" id="agA"><small>달력 아래 날짜순</small>${NL.month}월 일정</h2>${agenda()}</section>
  <section aria-labelledby="cardsA"><h2 class="pt-section-t" id="cardsA"><small>${NL.center}</small>${NL.month}월 소식</h2>${newsCards()}</section>
  ${back()}`,
);

const nlB = article(
  'pt-nl pt-nl-b',
  `<div class="pt-nlb-head">${head('소식지', '2027년 4월 28일', `${NL.year}년 ${NL.month}월 소식지`)}${cover('post-notice', 810, 'pt-nlb-thumb')}</div>
  <dl class="pt-glance" aria-label="이번 달 한눈에">
    <div class="pt-glance__i pt-glance__i--closed"><dt>${tag('closed')}</dt><dd><strong>${S.closed}일</strong><span>5월 5일(수) 어린이날</span></dd></div>
    <div class="pt-glance__i"><dt>${tag('exam')}</dt><dd><strong>${S.exams}건</strong><span>단원 평가 · 중3 모의 평가</span></dd></div>
    <div class="pt-glance__i"><dt>${tag('event')}</dt><dd><strong>${S.events}건</strong><span>간담회 · 발표회 · 특강</span></dd></div>
    <div class="pt-glance__i"><dt>${tag('pay')}</dt><dd><strong>${NL.pay.s}–${NL.pay.e}일</strong><span>${NL.pay.t}</span></dd></div>
  </dl>
  <div class="pt-nlb-grid">
    <aside class="pt-nlb-side" aria-label="${NL.month}월 달력">${calendar({ text: false, id: 'calB' })}<div class="pt-nlb-legend">${legend()}</div></aside>
    <section class="pt-nlb-list" aria-labelledby="agB"><h2 class="pt-section-t pt-section-t--first" id="agB"><small>주차별로 묶은</small>${NL.month}월 일정</h2>${groupedAgenda()}</section>
  </div>
  <section aria-labelledby="cardsB"><h2 class="pt-section-t" id="cardsB"><small>${NL.center}</small>${NL.month}월 소식</h2>${newsCards('pt-ncards pt-ncards--rows')}</section>
  ${back()}`,
);

const nlC = article(
  'pt-nl pt-nl-c',
  `<div class="pt-nlc-hero">
    <div class="pt-nlc-hero__text">${head('소식지', '2027년 4월 28일', `${NL.year}년 ${NL.month}월 소식지`)}
      <p class="pt-nlc-lead">${NL.center}의 ${NL.month}월 일정과 소식입니다. 주요 일정 ${S.total}건, 휴원 ${S.closed}일, 수강료 납부는 ${NL.pay.s}일부터 ${NL.pay.e}일까지입니다.</p>
    </div>
    ${cover('post-notice', 810, 'pt-nlc-hero__img')}
  </div>
  <section class="pt-three" aria-labelledby="threeC"><h2 class="pt-three__t" id="threeC">이번 달 꼭 챙길 세 가지</h2>
    <ol class="pt-three__list">
      <li><p class="pt-three__no">01</p>${tag('closed')}<p class="pt-three__h">5월 5일(수) 휴원</p><p class="pt-three__d">어린이날. 이날 수업은 없습니다.</p></li>
      <li><p class="pt-three__no">02</p>${tag('exam')}<p class="pt-three__h">평가 두 번</p><p class="pt-three__d">중등 단원 평가 5월 6일–8일, 중3 모의 평가 5월 22일(토).</p></li>
      <li><p class="pt-three__no">03</p>${tag('pay')}<p class="pt-three__h">수강료 납부 5월 24일–29일</p><p class="pt-three__d">${NL.pay.t}입니다.</p></li>
    </ol>
  </section>
  <section aria-labelledby="calCt"><h2 class="pt-section-t" id="calCt"><small>달력</small>${NL.month}월 한눈에</h2>
    <div class="pt-nl-legend">${legend()}</div>
    <div class="pt-nl-cal">${calendar({ text: true, id: 'calC' })}</div>
    <div class="pt-only-narrow"><h3 class="pt-sub-t">날짜순 일정</h3>${agenda()}</div>
  </section>
  <section aria-labelledby="cardsC"><h2 class="pt-section-t" id="cardsC"><small>${NL.center}</small>${NL.month}월 소식</h2>${newsCards('pt-ncards pt-ncards--mag')}</section>
  ${back()}`,
);

/* ── 나. 틀별 글 모양 ──────────────────────────────── */
const CLASSES = [
  { name: '초등 심화 A', subj: '수학', grade: '초5', days: '월 · 수', time: '16:00–17:30', start: '6월 7일(월)', desc: '분수와 비율의 뜻을 말로 설명하는 연습' },
  { name: '초등 심화 B', subj: '수학', grade: '초6', days: '화 · 목', time: '16:00–17:30', start: '6월 8일(화)', desc: '방정식의 뜻부터 다시 세우는 중등 준비' },
  { name: '초등 탐구', subj: '과학', grade: '초5~초6', days: '토', time: '10:00–12:00', start: '6월 12일(토)', desc: '실험을 설계하고 관찰 기록 노트를 씁니다' },
];

const classTable = `<div class="pt-block pt-only-wide"><div class="pt-scroll" role="region" aria-label="개설 반 표" tabindex="0"><table class="pt-table"><caption>개설 반 ${CLASSES.length}개</caption><thead><tr><th scope="col">반</th><th scope="col">과목 · 대상</th><th scope="col">요일</th><th scope="col">시간</th><th scope="col">개강일</th></tr></thead><tbody>${CLASSES.map(
  (c) => `<tr><th scope="row">${esc(c.name)}<span class="pt-table__sub">${esc(c.desc)}</span></th><td>${c.subj} · ${c.grade}</td><td class="pt-num">${c.days}</td><td class="pt-num">${c.time}</td><td class="pt-num">${c.start}</td></tr>`,
).join('')}</tbody></table></div></div>
<ul class="pt-block pt-classes pt-only-narrow" aria-label="개설 반 ${CLASSES.length}개">${CLASSES.map(
  (c) => `<li class="pt-class"><p class="pt-class__name">${esc(c.name)}</p><p class="pt-class__tags"><span class="pt-tag">${c.subj}</span><span class="pt-tag">${c.grade}</span></p><dl class="pt-class__dl"><dt>요일</dt><dd>${c.days}</dd><dt>시간</dt><dd>${c.time}</dd><dt>개강일</dt><dd>${c.start}</dd></dl><p class="pt-class__desc">${esc(c.desc)}</p></li>`,
).join('')}</ul>`;

const reserveBox = (t, d, label, href = RESERVE) =>
  `<div class="pt-block pt-cta"><div><p class="pt-cta__t">${t}</p><p class="pt-cta__d">${d}</p></div><a class="pt-btn" href="${href}">${label} <span aria-hidden="true">→</span></a></div>`;

const classOpen = article(
  'pt-post',
  `${head('학급 안내', '2027년 5월 20일', '6월 초등 심화반 개설 안내')}
  ${cover('post-class', 900)}
  <div class="post-body" {{c}}>
    <p><span class="pt-ai">새 학기를 앞두고 초등 심화반을 새로 엽니다. 개념을 스스로 설명하고 문제를 끝까지 풀어 보는 힘을 기르는 반입니다.</span></p>
    <p><span class="pt-ai">반마다 대상과 시간이 다르니 아래에서 맞는 반을 확인해 주세요. 반을 정하기 전에 진단 테스트로 지금 수준을 함께 살펴봅니다.</span></p>
    <h2>개설 반</h2>
    ${classTable}
    <h2>신청 방법</h2>
    <p><span class="pt-ai">진단 테스트를 예약하시면 결과를 바탕으로 알맞은 반을 안내해 드립니다.</span></p>
    ${reserveBox('진단 테스트 예약', '반을 정하기 전에 지금 수준을 확인합니다. 회원가입 없이 예약할 수 있습니다.', '진단 테스트 예약')}
  </div>
  ${back()}`,
);

const eventBody = (past) => {
  const box = past
    ? `<div class="pt-block pt-summary pt-summary--past"><div class="pt-summary__head"><span class="pt-summary__kind">간담회</span><span class="pt-summary__state">끝난 행사입니다</span></div>
      <dl><dt>일시</dt><dd class="pt-summary__when">2027년 5월 15일(토) 10:30–12:00</dd><dt>장소</dt><dd>${NL.center} 3층 세미나실</dd><dt>대상</dt><dd>중1~중2 학부모</dd></dl>
      <p class="pt-past-note">이 간담회는 끝났습니다. 다음 설명회·간담회 일정은 센터 페이지에서 확인해 주세요.</p></div>`
    : `<div class="pt-block pt-summary"><div class="pt-summary__head"><span class="pt-summary__kind">간담회</span><span class="pt-summary__state">신청 받는 중 · 5월 13일(목) 마감</span></div>
      <dl><dt>일시</dt><dd class="pt-summary__when">2027년 5월 15일(토) 10:30–12:00</dd><dt>장소</dt><dd>${NL.center} 3층 세미나실</dd><dt>대상</dt><dd>중1~중2 학부모</dd><dt>정원</dt><dd>20가정</dd></dl>
      <div class="pt-summary__actions"><a class="pt-btn pt-btn--gold" href="${RESERVE}&amp;type=event">참석 예약 <span aria-hidden="true">→</span></a><a class="pt-btn pt-btn--line-dark" href="/songdo/#location">오시는 길</a></div></div>`;
  return `${box}
    <p><span class="pt-ai">중등 과정에서 평가가 어떻게 이루어지는지, 가정에서는 무엇을 함께 보면 좋은지 이야기 나누는 자리입니다.</span></p>
    <p><span class="pt-ai">궁금한 점을 미리 적어 오시면 그 자리에서 함께 답을 찾아보겠습니다.</span></p>
    <h2>다루는 내용</h2>
    <ul><li>중등 평가 방식과 준비 순서</li><li>학년별 수업 흐름</li><li>가정에서 함께 볼 학습 기록</li></ul>
    ${past ? `<p><a href="/songdo/">${NL.center} 설명회·간담회 일정 보기</a></p>` : reserveBox('참석 예약', '자리가 정해져 있어 미리 신청해 주세요. 회원가입 없이 신청할 수 있습니다.', '참석 예약', `${RESERVE}&amp;type=event`)}`;
};

const eventOpen = article('pt-post', `${head('설명회·행사', '2027년 5월 3일', '중등 학부모 간담회 안내')}${cover('post-event', 810)}<div class="post-body" {{c}}>${eventBody(false)}</div>${back()}`);
const eventPast = article(
  'pt-post',
  `${head('설명회·행사', '2027년 5월 3일', '중등 학부모 간담회 안내', '<span class="pt-tag">끝남</span>')}${cover('post-event', 810)}<div class="post-body" {{c}}>${eventBody(true)}</div>${back()}`,
);

/* 실적: 센터 이야기 합격 소식 글(그해 것만) */
const Y = PERIODS[2];
const resPost = article(
  'pt-post pt-respost',
  `${head('합격 소식', '2027년 2월 20일', '2027학년도 합격 소식')}
  <div class="post-body" {{c}}>
    <p><span class="pt-ai">학생들이 꾸준히 쌓아 온 탐구와 풀이의 힘으로 좋은 결과를 얻었습니다. 함께 애써 준 학생과 학부모님께 축하의 마음을 전합니다.</span></p>
    <div class="pt-block pt-res-dark"><p class="pt-res-dark__kicker">${Y.label}</p>
      <div class="pt-res-totals">${RES.map((c) => `<p class="pt-res-total"><span class="pt-res-total__k">${c.name}</span><span class="pt-res-total__v">${countCat(c, Y.test)}<small>명</small></span></p>`).join('')}</div>
      <p class="pt-res-dark__note">${NL.center} 재원생 기준. 숫자는 아래 줄 수를 그대로 센 값입니다.</p></div>
    <div class="pt-block">${resLegend()}</div>
    ${RES.map((c) => {
      const schools = c.schools.map((s) => ({ ...s, rows: s.rows.filter((r) => Y.test(r.year)) })).filter((s) => s.rows.length);
      if (!schools.length) return '';
      return `<h2 class="pt-res-h2">${c.name} <span>${countCat(c, Y.test)}명</span></h2>${schools
        .map((s) => `<h3 class="pt-res-h3">${s.school} <span>${s.rows.length}명</span></h3>${resRows(s.rows)}`)
        .join('')}`;
    }).join('')}
    <p class="pt-res-foot">집계 기준: 2027학년도 최종 합격, ${NL.center}에 다닌 학생. 한 학생이 여러 학교에 합격하면 학교마다 한 줄씩 적습니다. 학교 이름은 시안용으로 지어낸 이름입니다.</p>
    <p><a href="/__p/results-page">${NL.center} 전체 합격 실적 보기</a></p>
  </div>
  ${back('/songdo/stories/')}`,
);

/* 실적 페이지(센터 한 곳의 전체 목록) — <main> 전체를 바꾼다 */
const resPage = `<div class="container pt-page">
  <p class="pt-page__kicker">${NL.center}</p><h1 class="pt-page__t">합격 실적</h1>
  <p class="pt-page__d">${NL.center} 재원생의 합격 기록입니다. 합격 한 건을 한 줄로, 이름은 가운데 글자를 가려 적습니다.</p>
  <section class="pt-block pt-res-dark pt-res-dark--page" aria-labelledby="resSum"><h2 class="pt-res-dark__title" id="resSum">구분별 합계</h2>
    <div class="pt-seg" role="group" aria-label="기간">${PERIODS.map((p, i) => `<button type="button" aria-pressed="${i === 0}" data-period="${p.key}">${p.label}</button>`).join('')}</div>
    <div class="pt-res-totals">${RES.map(
      (c) => `<p class="pt-res-total"><span class="pt-res-total__k">${c.name}</span><span class="pt-res-total__v"><span ${PERIODS.map((p) => `data-${p.key}="${countCat(c, p.test)}"`).join(' ')} data-total>${countCat(c, PERIODS[0].test)}</span><small>명</small></span></p>`,
    ).join('')}</div>
    <p class="pt-res-dark__note" data-period-note>역대 누적: 2019 이전 기록까지 모두 셉니다. 숫자는 아래 줄 수를 그대로 센 값입니다.</p>
  </section>
  <div class="pt-block">${resLegend()}</div>
  <nav class="pt-tabs" aria-label="구분">${RES.map((c, i) => `<a href="#res-${c.key}"${i === 0 ? ' aria-current="true"' : ''}>${c.name} <small>${countCat(c, () => true)}</small></a>`).join('')}</nav>
  ${RES.map(
    (c) => `<section class="pt-res-cat" id="res-${c.key}" aria-labelledby="h-${c.key}"><h2 class="pt-res-cat__t" id="h-${c.key}">${c.name}<small>${countCat(c, () => true)}명</small></h2>${c.schools
      .map(
        (s, si) => `<details class="pt-school"${si === 0 && c.key === RES[0].key ? ' open' : ''}><summary><span class="pt-school__name">${s.school}</span><span class="pt-school__n">${s.rows.length}명</span></summary><div class="pt-school__body">${byYear(s.rows)
          .map(([y, rs]) => `<div class="pt-year"><p class="pt-year__t">${y === '2019 이전' ? y : `${y}학년도`} <span>${rs.length}명</span></p>${resRows(rs)}</div>`)
          .join('')}</div></details>`,
      )
      .join('')}</section>`,
  ).join('')}
  <p class="pt-res-foot">집계 기준: ${NL.center}에 다닌 학생의 최종 합격. 한 학생이 여러 학교에 합격하면 학교마다 한 줄씩 적습니다. 여러 센터를 다닌 학생은 통합 합계에서 한 번만 셉니다. 학교 이름·이름·출신 학교는 모두 시안용으로 지어낸 값입니다.</p>
</div>
<script>
  (() => {
    const notes = { all: '역대 누적: 2019 이전 기록까지 모두 셉니다.', range: '2020~2027학년도 합격만 셉니다.', y2027: '2027학년도 최종 합격만 셉니다.' };
    const btns = document.querySelectorAll('[data-period]');
    for (const b of btns) b.addEventListener('click', () => {
      for (const o of btns) o.setAttribute('aria-pressed', String(o === b));
      for (const t of document.querySelectorAll('[data-total]')) t.textContent = t.dataset[b.dataset.period];
      document.querySelector('[data-period-note]').textContent = notes[b.dataset.period] + ' 숫자는 아래 줄 수를 그대로 센 값입니다.';
    });
  })();
</script>`;

/* 입시정보: 본문 표가 들어간 일반 글 */
const ADM_ROWS = [
  ['1단계', '[가상] 여름', '서류로 학업 역량을 봅니다', '학교생활기록부, 자기소개서', '지원 학교 입학 안내'],
  ['2단계', '[가상] 가을 초', '방문 면접과 소집 면접', '면접 준비 노트', '지원 학교 입학 안내'],
  ['3단계', '[가상] 가을', '합숙·캠프형 평가(학교마다 다름)', '준비물 안내문', '1단계 합격 안내'],
  ['최종', '[가상] 가을 말', '최종 합격 발표', '입학 등록 서류', '지원 학교 누리집'],
];
const admTable = (stack) => {
  const h = ['단계', '시기', '하는 일', '준비할 것', '확인할 곳'];
  const table = `<table class="pt-table ${stack ? 'pt-table--stack' : 'pt-table--wide'}"><caption>전형 단계 한눈에 보기(가상 예시)</caption><thead><tr>${h.map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${ADM_ROWS.map(
    (r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((x, i) => `<td data-label="${h[i + 1]}">${esc(x)}</td>`).join('')}</tr>`,
  ).join('')}</tbody></table>`;
  return stack
    ? `<div class="pt-block">${table}</div>`
    : `<div class="pt-block"><div class="pt-scroll" role="region" aria-label="전형 단계 표, 옆으로 밀어 볼 수 있음" tabindex="0">${table}</div><p class="pt-scroll-hint"><span aria-hidden="true">←</span> 표를 옆으로 밀어 보세요 <span aria-hidden="true">→</span></p></div>`;
};
const admission = (stack) =>
  article(
    'pt-post',
    `${head('입시정보', '2027년 3월 10일', '과학고 입학 전형, 단계별로 정리했습니다')}
    ${cover('post-admission', 900)}
    <div class="post-body" {{c}}>
      <p>과학고 입학 전형은 여러 단계로 나뉘어 있고, 단계마다 준비할 것이 다릅니다. 이 글은 단계의 순서와 준비물을 한 표로 정리한 시안용 예시입니다. 실제 일정은 지원 학교의 입학 안내를 꼭 확인해 주세요.</p>
      <h2>전형 단계 한눈에 보기</h2>
      ${admTable(stack)}
      <h2>단계별로 챙길 것</h2>
      <p>서류 단계에서는 학교생활기록부의 탐구 기록이 어떻게 이어지는지가 중요합니다. 면접 단계에서는 자신이 한 탐구를 처음부터 끝까지 말로 설명할 수 있어야 합니다.</p>
      <ul><li>탐구 기록은 날짜순으로 정리해 둡니다.</li><li>면접 연습은 설명하고 질문받는 순서로 합니다.</li></ul>
    </div>
    ${back('/songdo/stories/')}`,
  );

export const VISITOR_PAGES = [
  { name: 'nl-a', group: '가', shell: 'notice', title: '소식지 A안 — 달력이 주인공', html: nlA },
  { name: 'nl-b', group: '가', shell: 'notice', title: '소식지 B안 — 일정 목록이 주인공', html: nlB },
  { name: 'nl-c', group: '가', shell: 'notice', title: '소식지 C안 — 잡지형', html: nlC },
  { name: 'class-open', group: '나', shell: 'notice', title: '학급개설안내', html: classOpen },
  { name: 'event-open', group: '나', shell: 'notice', title: '설명회·간담회 안내(신청 중)', html: eventOpen },
  { name: 'event-past', group: '나', shell: 'notice', title: '설명회·간담회 안내(지난 뒤)', html: eventPast },
  { name: 'results-post', group: '나', shell: 'story', title: '합격 소식 글(그해 합격만)', html: resPost },
  { name: 'results-page', group: '나', shell: 'main', title: '센터 합격 실적 페이지(전체 목록)', html: resPage },
  { name: 'admission-a', group: '나', shell: 'story', title: '입시정보 + 표(옆으로 밀기)', html: admission(false) },
  { name: 'admission-b', group: '나', shell: 'story', title: '입시정보 + 표(휴대폰에서 줄마다 카드)', html: admission(true) },
];
