(function () {
  function toggleMobileMenu() {
    var menu = document.getElementById('mobile-menu');
    var burger = document.querySelector('.hamburger-menu');
    if (!menu) return;
    menu.classList.toggle('active');
    if (burger) burger.classList.toggle('active');
    document.body.classList.toggle('menu-open');
  }
  window.toggleMobileMenu = toggleMobileMenu;

  function reveal() {
    var items = document.querySelectorAll('.pg-reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('pg-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('pg-in');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    items.forEach(function (el) { io.observe(el); });
  }

  function lightbox() {
    var dialog = document.getElementById('pgLightbox');
    if (!dialog || typeof dialog.showModal !== 'function') return;
    var img = dialog.querySelector('img');
    var caption = dialog.querySelector('p');
    document.querySelectorAll('[data-full]').forEach(function (button) {
      button.addEventListener('click', function () {
        img.src = button.dataset.full;
        img.alt = button.dataset.alt || '';
        caption.textContent = button.dataset.alt || '';
        dialog.showModal();
      });
    });
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog || event.target.classList.contains('pg-close')) dialog.close();
    });
    dialog.addEventListener('close', function () { img.removeAttribute('src'); });
  }

  function tapVideos() {
    document.querySelectorAll('.pg-video[data-video]').forEach(function (box) {
      box.addEventListener('click', function () {
        var video = document.createElement('video');
        video.src = box.dataset.video;
        video.controls = true;
        video.autoplay = true;
        video.playsInline = true;
        video.setAttribute('aria-label', box.dataset.label || 'Video del curso');
        box.innerHTML = '';
        box.appendChild(video);
        box.style.cursor = 'default';
      }, { once: true });
    });
  }

  function stickyBar() {
    var bar = document.querySelector('.pg-sticky');
    var hero = document.querySelector('.pg-hero, .pg-page-hero');
    var final = document.getElementById('inscripcion');
    if (!bar || !hero || !('IntersectionObserver' in window)) return;
    var heroVisible = true;
    var finalVisible = false;
    function update() { bar.classList.toggle('pg-show', !heroVisible && !finalVisible); }
    new IntersectionObserver(function (e) { heroVisible = e[0].isIntersecting; update(); }).observe(hero);
    if (final) new IntersectionObserver(function (e) { finalVisible = e[0].isIntersecting; update(); }).observe(final);
  }

  function init() {
    reveal();
    lightbox();
    tapVideos();
    stickyBar();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
