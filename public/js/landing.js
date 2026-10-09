(function () {
  var nav = document.querySelector('.landing-nav');
  var btn = document.getElementById('landingMenuBtn');
  var menu = document.getElementById('landingMenu');
  if (!nav || !btn || !menu) return;

  function setOpen(open) {
    nav.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
  }

  btn.addEventListener('click', function () {
    setOpen(!nav.classList.contains('is-open'));
  });

  menu.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () { setOpen(false); });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') setOpen(false);
  });

  window.addEventListener('resize', function () {
    if (window.matchMedia('(min-width: 901px)').matches) setOpen(false);
  });
})();

(function () {
  const reveals = document.querySelectorAll('.landing-reveal');
  if (!reveals.length || typeof IntersectionObserver === 'undefined') {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
    return;
  }

  const observer = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.16, rootMargin: '0px 0px -8% 0px' },
  );

  reveals.forEach(function (el) { observer.observe(el); });
})();
