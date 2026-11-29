# 12. 검색 노출 (SEO)

학부모는 "송도 수학학원", "청라 과학학원", "배곧 영재학교 대비" 처럼 **지역 + 과목**으로 검색한다. 센터 페이지마다 독립된 정적 HTML과 고유 메타가 핵심이다.

## 페이지별 메타

| 페이지 | title | description |
|---|---|---|
| `/` | `[브랜드명] 수학·과학 \| 송도·청라·시흥배곧·김포한강·산본` | `[확정 필요]` |
| `/songdo` 등 | `{센터명} 수학·과학 학원 \| [브랜드명]` | `{지역} 영재학교·과학고·내신 대비 수학·과학. 진단 테스트 예약.` `[확정 필요]` |
| 글 상세 | `{글 제목} \| {센터명}` | 본문 앞 80자 |

- `canonical` 절대 경로, `og:title / og:description / og:image(1200×630) / og:url`, 카카오톡 공유 미리보기 확인
- `lang="ko"`

## 구조화 데이터 (JSON-LD)

- 센터 페이지: `EducationalOrganization`(또는 `LocalBusiness`) — name, address(PostalAddress), telephone, url, geo(lat/lng), openingHours, parentOrganization(통합 사이트)
- 통합 메인: `Organization` + `subOrganization` 5개
- 설명회 상세: `Event` (startDate, location)

## 기술 설정

- `sitemap.xml` 자동 생성(@astrojs/sitemap), `/admin` 제외
- `robots.txt`: `Disallow: /admin`, Sitemap 경로
- 네이버 서치어드바이저, 구글 서치 콘솔 소유 확인 메타 태그 자리(`[원장님 계정으로 발급]`)
- 네이버 플레이스(지도) 센터별 등록 정보와 사이트의 주소·전화가 **완전히 같게**
- 동적 섹션(공지 등)은 클라이언트 렌더라 검색 반영이 늦을 수 있음 → 센터 페이지의 핵심 텍스트(센터 소개, 과목, 주소, 실적 최신값)는 빌드 시 정적으로 넣는 것을 권장. 실적은 하루 1회 예약 빌드로 갱신.
- 404 페이지: 센터 바로가기 5개 + 홈 링크
