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
