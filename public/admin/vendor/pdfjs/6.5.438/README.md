# 같이 둔 파일 — pdf.js(pdfjs-dist) 6.5.438

관리자 화면의 자료로 만들기가 PDF 속 그림을 사진 후보로 꺼낼 때와 글자를 뽑을 때(2026-12-25부터, `getTextContent`) 쓴다(`src/lib/admin/pdf-images.ts`, 글자 정리는 `pdf-text.ts`).
PDF 를 AI 에 보내기 전에 쪽을 그려 사람 얼굴을 찾을 때도 쓴다(`src/lib/admin/pdf-pages.ts`).
자료로 만들기 · 글 만들기의 [문서 올리기(PDF)]에서 PDF 를 고를 때만 받는다. 방문자 화면 · 관리자 첫 화면은 이 폴더를 받지 않는다. PDF 와 그림은 브라우저 밖으로 나가지 않는다
(PDF 를 AI 에 보내는 것은 [자료 읽기] 등을 눌렀을 때 따로다. 얼굴이 있는 쪽은 뺀다).

받은 날짜: 2026-12-22

## 출처

| 파일 | 출처 | 받은 곳 |
|---|---|---|
| `pdf.min.mjs` | npm `pdfjs-dist@6.5.438` 묶음 안 `package/build/pdf.min.mjs` | `https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz` |
| `pdf.worker.min.mjs` | 같은 묶음 `package/build/pdf.worker.min.mjs` | 위와 같음 |
| `LICENSE` | 같은 묶음 `package/LICENSE`(Apache License 2.0) | 위와 같음 |

- 판 6.5.438: npm 등록처 `time["6.5.438"]` = 2026-11-01T18:22:21Z(받은 날 기준 51일 지남, 받은 날의 `latest`).
- 묶음 무결성: 등록처 `versions["6.5.438"].dist.integrity` =
  `sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`
  받은 tgz 의 `openssl dgst -sha512 -binary | base64` 가 같음을 확인한 뒤 풀었다(shasum `e7f8986ec4ea04057b5d9d2f0e5b63ea94d2303f` 도 같음).
- 쓰지 않아 두지 않은 것: `pdf.mjs`(줄이지 않은 판) · `.map` · `pdf.renderer*` · `pdf.sandbox*` · `web/`(보기 화면) · `cmaps/` · `standard_fonts/`(글꼴을 넣지 않은 PDF 는 쪽을 그릴 때 이 기기의 글꼴로 그린다. 문자표가 없으므로 글자 표(ToUnicode)도 글꼴도 넣지 않은 PDF 의 글자는 못 읽고, 화면이 못 읽었다고 적는다) ·
  `wasm/`(JPEG 2000 · JBIG2 해독 — 그런 그림은 꺼내지 못한 그림으로 세고, 얼굴 보기에서는 "확인하지 못한 쪽"으로 묻는다) · `legacy/` · `image_decoders/`.

## 파일별 크기 · sha256

| 파일 | 바이트 | gzip -9 | sha256 |
|---|---:|---:|---|
| `pdf.min.mjs` | 474,284 | 135,980 | `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440` |
| `pdf.worker.min.mjs` | 1,271,915 | 378,112 | `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa` |
| `LICENSE` | 10,174 | — | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

파일을 고치지 않았다 — 위 값이 받은 그대로의 값이다. 확인: 저장소 루트에서 `sha256sum public/admin/vendor/pdfjs/6.5.438/*`.

## 쓰는 방법 · 지키는 것

- `isEvalSupported: false`(문자열을 코드로 실행하지 않음), `disableFontFace: true`. 사진 후보를 꺼낼 때는 쪽을 그리지 않고 연산자 목록의 그림 그리기(`paintImageXObject`)만 따라가 그림 객체를 받는다. 쪽을 그리는 것은 얼굴 보기(긴 변 1600px)와 남은 쪽 다시 묶기뿐이다.
- 일꾼(`pdf.worker.min.mjs`)은 같은 사이트 주소에서 받는다. 두 파일 안에 적힌 바깥 주소는 XML 이름공간 · 라이선스 주소 · 보기 글자(`https://foo.bar`)뿐이다(받은 날 grep). 이 화면은 PDF 를 바이트로 넘기므로 pdf.js 의 PDF · 글꼴 · 문자표 받기(`fetch`)가 쓰이지 않는다.
- 시험: `src/lib/admin/__tests__/doc-photos.e2e.mjs` PDF 시나리오가 꺼내는 동안 이 사이트 · 가짜 Supabase 밖으로 나간 요청이 0건인지 본다.
- 잰 값(2026-12-22, 이 PC Chromium, 4쪽 · 쪽마다 1600×1200 JPEG 한 장 PDF 196KB):
  - CPU 그대로: 부품 받기(로컬) 82ms · 열기 157ms · 쪽당 그림 꺼내기 4~32ms.
  - CPU 4배 느리게(휴대폰 흉내): 부품 받기(로컬) 256ms · 열기 147ms · 쪽당 그림 꺼내기 5~55ms.
  - 대안이던 쪽 그림(긴 변 1600px로 그리기)은 CPU 4배 느리게에서 쪽당 137~307ms 였고, 사진이 아니라 쪽 전체(글자 포함)가 되어 사진 후보로 맞지 않아 쓰지 않았다.
