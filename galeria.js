(function () {
  var data = window.GALERIA_DATA;
  if (!data) return;

  var PAGE = 24;
  var dialog = document.getElementById('galLightbox');
  var stage = dialog && dialog.querySelector('img');
  var caption = dialog && dialog.querySelector('.pg-gal-cap');
  var counter = dialog && dialog.querySelector('.pg-gal-count');
  var current = { items: [], index: 0 };

  function enc(path) { return encodeURI(path); }

  function openAt(items, index) {
    if (!dialog || typeof dialog.showModal !== 'function') return;
    current.items = items;
    current.index = index;
    show();
    dialog.showModal();
  }

  function show() {
    var item = current.items[current.index];
    stage.src = enc(item.f);
    stage.alt = item.a;
    caption.textContent = item.a;
    counter.textContent = (current.index + 1) + ' / ' + current.items.length;
  }

  function step(dir) {
    current.index = (current.index + dir + current.items.length) % current.items.length;
    show();
  }

  if (dialog) {
    dialog.querySelector('.pg-gal-prev').addEventListener('click', function () { step(-1); });
    dialog.querySelector('.pg-gal-next').addEventListener('click', function () { step(1); });
    dialog.querySelector('.pg-gal-x').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', function () { stage.removeAttribute('src'); });
    dialog.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'Escape') dialog.close();
    });
    var startX = null;
    dialog.addEventListener('touchstart', function (e) { startX = e.touches[0].clientX; }, { passive: true });
    dialog.addEventListener('touchend', function (e) {
      if (startX === null) return;
      var dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
      startX = null;
    }, { passive: true });
  }

  function photoButton(item, index, items, lazy) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'pg-photo';
    button.setAttribute('aria-label', 'Ampliar foto: ' + item.a);
    var img = document.createElement('img');
    img.src = enc(item.t);
    img.alt = item.a;
    img.width = 420;
    img.height = 525;
    img.decoding = 'async';
    if (lazy) img.loading = 'lazy';
    button.appendChild(img);
    button.addEventListener('click', function () { openAt(items, index); });
    return button;
  }

  var sets = data.graduados.map(function (c) {
    return {
      id: c.id,
      label: c.label,
      items: c.names.map(function (n, i) {
        return { t: c.thumbBase + n.toLowerCase() + '.webp', f: c.fullBase + n + '.jpg', a: c.alt + ' (foto ' + (i + 1) + ')' };
      })
    };
  });
  sets.push({ id: 'promocion', label: 'Promoción 2024–2025', items: data.promocion });

  var grid = document.getElementById('galGrid');
  var moreBtn = document.getElementById('galMore');
  var countEl = document.getElementById('galCount');
  var tabs = document.querySelectorAll('.pg-tab[data-set]');
  var active = null;
  var shown = 0;

  function render() {
    var batch = active.items.slice(shown, shown + PAGE);
    batch.forEach(function (item, i) {
      grid.appendChild(photoButton(item, shown + i, active.items, shown + i >= 8));
    });
    shown += batch.length;
    countEl.textContent = 'Mostrando ' + shown + ' de ' + active.items.length + ' fotos';
    moreBtn.parentNode.style.display = shown >= active.items.length ? 'none' : '';
  }

  function select(id) {
    active = sets.filter(function (s) { return s.id === id; })[0] || sets[0];
    shown = 0;
    grid.innerHTML = '';
    tabs.forEach(function (t) { t.setAttribute('aria-selected', t.dataset.set === active.id ? 'true' : 'false'); });
    render();
  }

  if (grid) {
    tabs.forEach(function (t) { t.addEventListener('click', function () { select(t.dataset.set); }); });
    moreBtn.addEventListener('click', render);
    select(location.hash === '#galeria-estudiantes' ? 'promocion' : 'recepcion');
  }

  document.querySelectorAll('.pg-works').forEach(function (box) {
    var items = [];
    box.querySelectorAll('button[data-full]').forEach(function (b) {
      items.push({ f: b.dataset.full, a: b.dataset.alt });
    });
    box.querySelectorAll('button[data-full]').forEach(function (b, i) {
      b.addEventListener('click', function () { openAt(items, i); });
    });
  });
})();
