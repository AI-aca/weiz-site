# 인수인계서 — 와이즈만 5개 센터 통합 홈페이지

- 작성일: 2026-11-29
- 요청자: 원장님 (5개 센터 대표)
- 대상: Orca로 실행하는 AI 코딩 에이전트(Claude Code, Codex 등) 및 사람 개발자
- 이 문서 하나만 읽어도 전체 그림이 잡히도록 썼습니다. 세부 사양은 `docs/` 아래 문서를 따릅니다.

---

## 1. 한 줄 요약

와이즈만 영재교육 **가맹 5개 센터(송도·청라·시흥배곧·김포한강·산본)** 의 **외부 홍보용 통합 홈페이지**를 만든다.
첫 화면(통합 메인)에서 5개 센터 합산 실적을 보여주고, 센터를 고르면 센터별 페이지로 넘어간다.
**모바일 최적화가 1순위**다.

## 2. 절대 원칙 (우선순위 순)

1. **모바일 최적화가 최우선.** 360px 폭에서 먼저 완성하고 PC로 넓힌다. (docs/09)
2. **외부 홍보 전용.** 메인 콘텐츠는 공지 · 합격 실적 안내 · 센터(학원) 안내. 강사 업무 기능은 만들지 않는다(별도 시스템 예정).
3. **방문자 로그인 없음.** 학부모·학생은 보기 + 예약(진단 테스트·상담·설명회)·수강신청 **제출만**, 회원가입 없이.
4. **로그인은 관리자만.** 통합 관리자(owner) / 센터 관리자(manager, 자기 센터만).
5. **실적은 우리 5개 센터 실적만.** 와이즈만 본사 실적 인용 금지. 숫자 아래 집계 기준 각주 필수.
6. **사실이 아닌 문구 금지.** 확인되지 않은 내용은 `[대괄호 자리표시]`로 남긴다. (예: "원장이 직접 상담" 같은 문구를 지어내지 않는다)
7. **센터마다 법인이 다를 수 있다.** 센터별 사업자 정보 표시, 예약 개인정보의 수집 주체는 "예약한 센터의 법인". (docs/11)

## 3. 확정된 결정 사항

| 항목 | 결정 |
|---|---|
| 센터 | 송도 · 청라 · 시흥배곧 · 김포한강 · 산본 (5개) |
| 과목 | 수학 · 과학만 (영어 없음) |
| 선생님 개별 소개 | 없음 |
| 방문자 계정 | 없음 |
| 관리자 | 통합 관리자 + 센터 관리자 (Supabase Auth) |
| 호스팅 | GitHub Pages (정적) + 커스텀 도메인 1개 |
| URL | 도메인 1개 + 경로: `/songdo` `/cheongna` `/baegot` `/gimpo` `/sanbon` |
| DB | Supabase 유료(Pro) 프로젝트 1개, 스키마 `supabase/schema.sql` |
| 디자인 방향 | "에디토리얼 아이보리": 아이보리 바탕, 잉크 블랙, 브라스 포인트, 넓은 여백 |
| 글꼴 | 제목 마루부리(MaruBuri) · 본문 프리텐다드(Pretendard) · 영문 장식 Cormorant Garamond |
| 주요 행동(CTA) | 1순위 진단 테스트 예약, 2순위 가까운 센터 찾기 · 상담 예약 |
| 모바일 고정 바 | 하단: 전화 · 카카오톡 · 예약하기 |
| 브랜드명 | **임시 "WEIZ"** — 본사 CI 수령 후 교체 (와이즈만 가맹) |

## 4. 아직 정해지지 않은 것 (임의로 정하지 말 것)

- 본사 로고·CI·색상 규정 (원장님이 추후 전달) → 받기 전까지 임시 "WEIZ" + 현재 토큰 사용
- 도메인 주소
- 사이트 운영 주체 법인 (도메인·GitHub·Supabase 계약 명의)
- 센터별 법인 정보, 주소, 전화, 카카오 채널, 운영시간, 좌표
- 실제 합격 실적 숫자와 카테고리 확정 (현재 임시: 영재학교 / 과학고 / 영재교육원 / 올림피아드)
- 수업·센터 사진, 프로그램 소개 문구, 교습비 표시 방식
- 예약 알림 방식 (이메일 / 문자 / 카카오 알림톡)
- 관리자 화면을 휴대폰으로도 쓸지 (현재 가정: 휴대폰에서도 쓸 수 있게 만든다)

전체 목록과 받을 자료: `docs/14-open-items-and-assets.md`

## 5. 파일 목록

```
weiz-site-handoff/
├─ HANDOFF.md                 ← 이 문서 (인수인계서)
├─ AGENTS.md                  ← 모든 AI 에이전트 공통 작업 지침 (필독)
├─ CLAUDE.md                  ← Claude Code용 진입점 (AGENTS.md를 따르라는 안내)
├─ .env.example               ← 환경변수 예시
├─ docs/
│  ├─ 01-project-overview.md      목적 · 대상 · 범위 · 성공 기준
│  ├─ 02-sitemap-and-urls.md      사이트 구조도(뎁스) · URL 규칙
│  ├─ 03-design-system.md         색 · 글꼴 · 간격 · 컴포넌트 규격
│  ├─ 04-page-hub.md              통합 메인 섹션별 사양
│  ├─ 05-page-center.md           센터 메인 섹션별 사양
│  ├─ 06-booking-flow.md          예약 · 수강신청 흐름과 검증
│  ├─ 07-database-and-security.md DB 테이블 · 권한(RLS) · 조회 예시
│  ├─ 08-admin.md                 관리자 화면 사양
│  ├─ 09-mobile-and-performance.md 모바일 규칙 · 성능 · 접근성 체크리스트
│  ├─ 10-motion.md                애니메이션 사양
│  ├─ 11-legal-and-content-rules.md 법인 정보 · 개인정보 · 학원법 · 문구 규칙
│  ├─ 12-seo.md                   검색 노출 · 메타 · 구조화 데이터
│  ├─ 13-tasks-for-orca.md        Orca 병렬 작업 분할 · 붙여넣기용 프롬프트
│  ├─ 14-open-items-and-assets.md 미정 사항 · 받아야 할 자료
│  └─ 15-references-and-competitors.md 참고 · 경쟁사 분석
├─ supabase/
│  ├─ schema.sql              ← DB 전체 (Supabase SQL Editor에서 실행, 로컬 Postgres로 권한 테스트 완료)
│  └─ seed-sample.sql         ← 개발용 샘플 데이터 (전부 [샘플] 표시, 운영 DB에 넣지 말 것)
├─ design/
│  ├─ tokens.css              ← 디자인 토큰(CSS 변수) + 글꼴 선언
│  └─ reference/
│     ├─ README.md            ← 시안 파일 읽는 법 · 캔버스 링크
│     ├─ Hub.dc.html          ← 통합 메인 시안 (마크업·CSS 참고용)
│     └─ Center.dc.html       ← 센터 메인 시안 (마크업·CSS 참고용)
└─ public/fonts/
   ├─ MaruBuri-*.woff2, Pretendard-*.woff2
   └─ licenses/               ← 글꼴 라이선스 원문·안내
```

## 6. 기술 스택 (권장)

| 영역 | 선택 | 이유 |
|---|---|---|
| 사이트 | **Astro** (정적 출력) + TypeScript | 페이지별 HTML 생성 → 검색 노출 유리, 자바스크립트 최소 |
| 동적 데이터 | Supabase JS v2 (브라우저에서 조회) | 관리자가 수정하면 재배포 없이 바로 반영 |
| 모션 | GSAP + ScrollTrigger | 사파리(아이폰) 포함 동일 동작 |
| 배포 | GitHub Actions → GitHub Pages, `CNAME` | 정적 호스팅, 무료 |
| 관리자 | 같은 사이트의 `/admin` (클라이언트 전용, noindex) | 별도 서버 없이 Supabase Auth + RLS |

다른 프레임워크를 써도 되지만 **정적 출력 + 센터별 개별 HTML + 모바일 성능** 조건은 지켜야 한다.

## 7. 진행 순서 (Orca)

1. **T0 스캐폴드**를 먼저 단독으로 끝내고 main에 병합 (공용 레이아웃·토큰·글꼴·Supabase 클라이언트·배포)
2. **T1~T5**를 Orca에서 워크트리별로 병렬 실행 (담당 폴더가 겹치지 않게 나눠 둠)
3. **T6 모션**, **T7 QA**는 T1·T2 병합 후
4. 각 작업 프롬프트는 `docs/13-tasks-for-orca.md`에 붙여넣기용으로 정리

## 8. Supabase 준비 (사람이 할 일)

1. Supabase 대시보드 → 새 프로젝트 (리전은 서울 등 가까운 곳)
2. SQL Editor에 `supabase/schema.sql` 전체 붙여넣고 실행
3. Authentication → Sign In / Providers → **"Allow new users to sign up" 끄기**
4. Authentication → Users에서 통합 관리자 계정 생성 → SQL로 `admins`에 owner 등록 (schema.sql 맨 아래 예시)
5. Storage → 공개(public) 버킷 `media` 생성 (사진·시간표·분석 파일)
6. Project Settings → API에서 URL과 anon key를 `.env`에 입력 (anon key는 공개돼도 됨. 보안은 RLS가 담당. **service_role 키는 절대 프론트엔드에 넣지 말 것**)

## 9. 디자인 시안

- 캔버스: https://claude.ai/artifact/FPMwXBmVqgYQPxzcsYjXTR
  - 페이지 "5개 센터 · 모바일 우선": ① 통합 메인, ② 센터 메인 ← **이게 기준**
  - 페이지 "초기 시안": A/B/C안, 글꼴 비교 (참고용, 구현 대상 아님)
- 링크는 원장님 계정에서 공유해야 다른 사람이 열 수 있다. 에이전트는 `design/reference/*.dc.html` 마크업을 기준으로 삼는다.

## 10. 완료 기준 (요약)

- 360·390·768·1024·1440px 폭에서 가로 스크롤 없음, 레이아웃 깨짐 없음
- Lighthouse 모바일: 성능 90+, 접근성 95+, SEO 100 목표
- 모든 버튼·링크 터치 영역 44px 이상, 입력칸 글자 16px 이상, 핀치 줌 허용
- 예약 제출이 회원가입 없이 동작하고, 해당 센터 관리자만 볼 수 있음
- 센터 5개 페이지가 각각 고유 제목·설명·사업자 정보를 가짐
- `[자리표시]`가 남아 있는 곳은 목록으로 정리해 원장님께 보고

자세한 체크리스트: `docs/09-mobile-and-performance.md`
