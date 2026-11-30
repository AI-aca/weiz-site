// 시안 보기용 스크립트(사이트 코드 아님).
// 1) 모바일 메뉴 열고 닫기
// 2) 자료 0건 칸(실적·설명회)은 기본으로 감춘다. 주소 끝에 ?show=results,events 를 붙이면 [예시] 변형을 보여 준다.
(function () {
  var btn = document.querySelector('[data-menu]');
  var drawer = document.getElementById('drawer');
  if (btn && drawer) {
    btn.addEventListener('click', function () {
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!open));
      drawer.hidden = open;
    });
  }
  var show = new URLSearchParams(location.search).get('show') || '';
  show.split(',').forEach(function (key) {
    if (!key) return;
    document.querySelectorAll('[data-optional="' + key + '"]').forEach(function (el) {
      el.hidden = false;
    });
  });
  // 예약 폼은 시안이라 제출하지 않는다.
  document.querySelectorAll('form').forEach(function (f) {
    f.addEventListener('submit', function (e) { e.preventDefault(); });
  });
})();
