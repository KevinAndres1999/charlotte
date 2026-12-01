(function () {
  var WA_NUMBER = '593964245339';

  function courseFromPath() {
    var path = location.pathname.toLowerCase();
    if (path.indexOf('panaderia') !== -1) return 'panadería y pastelería';
    if (path.indexOf('belleza') !== -1) return 'belleza';
    if (path.indexOf('asesoria') !== -1) return 'asesoría técnica';
    return '';
  }

  function whatsappUrl(course) {
    var text = course
      ? 'Hola, quiero información del curso de ' + course
      : 'Hola, quiero información de los cursos de Charlotte';
    return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(text);
  }

  function addWhatsappButton() {
    if (document.querySelector('.wa-float')) return;
    var link = document.createElement('a');
    link.className = 'wa-float';
    link.href = whatsappUrl(courseFromPath());
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', 'Escríbenos por WhatsApp');
    link.innerHTML = '<i class="fab fa-whatsapp" aria-hidden="true"></i><span>WhatsApp</span>';
    document.body.appendChild(link);
  }

  function setYear() {
    document.querySelectorAll('[data-year]').forEach(function (node) {
      node.textContent = new Date().getFullYear();
    });
  }

  function lazyVideos() {
    var videos = document.querySelectorAll('video[data-src]');
    if (!videos.length) return;

    function load(video) {
      if (!video.dataset.src) return;
      video.src = video.dataset.src;
      video.removeAttribute('data-src');
      video.load();
      var played = video.play();
      if (played && played.catch) played.catch(function () {});
    }

    if (!('IntersectionObserver' in window)) {
      videos.forEach(load);
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var video = entry.target;
        if (entry.isIntersecting) {
          if (video.dataset.src) load(video);
          else video.play().catch(function () {});
        } else if (!video.dataset.src) {
          video.pause();
        }
      });
    }, { rootMargin: '150px' });

    videos.forEach(function (video) { observer.observe(video); });
  }

  function enrollForms() {
    document.querySelectorAll('form[data-whatsapp-form]').forEach(function (form) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        var data = new FormData(form);
        var lines = [
          'Hola, quiero inscribirme en el curso de ' + ((data.get('curso') || '').toString() || form.dataset.course || courseFromPath() || 'Charlotte'),
          'Nombre: ' + (data.get('nombre') || '').toString().trim(),
          'Teléfono: ' + (data.get('telefono') || '').toString().trim(),
          'Sede: ' + (data.get('sede') || 'Por definir')
        ];
        window.open(
          'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(lines.join('\n')),
          '_blank',
          'noopener'
        );
      });
    });
  }

  function init() {
    addWhatsappButton();
    setYear();
    lazyVideos();
    enrollForms();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  document.addEventListener('componentsLoaded', setYear);
})();
