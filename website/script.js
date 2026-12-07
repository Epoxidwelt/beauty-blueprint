document.getElementById('year').textContent = new Date().getFullYear();

// ---------------------------------------------------------------------------
// Bewegung nach Apple-Prinzipien: Federn statt fester Dauern. Eine Feder startet immer beim
// aktuellen Wert, nimmt die Geschwindigkeit mit und lässt sich jederzeit umlenken.
// damping 1 = ohne Überschwingen, < 1 nur nach einer Geste mit Schwung. response in Sekunden.
// ---------------------------------------------------------------------------
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function createSpring(initial, onUpdate) {
  let x = initial, v = 0, target = initial, frame = 0, last = 0;
  let stiffness = 0, friction = 0, precision = 0.5, onRest = null;

  function stop() { if (frame) cancelAnimationFrame(frame); frame = 0; }
  function finish() {
    stop();
    x = target; v = 0;
    onUpdate(x);
    const done = onRest; onRest = null;
    if (done) done();
  }
  function tick(now) {
    let dt = Math.min((now - last) / 1000, 0.064);
    last = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      v += (-stiffness * (x - target) - friction * v) * h;
      x += v * h;
      dt -= h;
    }
    if (Math.abs(x - target) < precision && Math.abs(v) < precision * 10) { finish(); return; }
    onUpdate(x);
    frame = requestAnimationFrame(tick);
  }
  return {
    get value() { return x; },
    set(value) { stop(); onRest = null; x = target = value; v = 0; onUpdate(x); },
    stop() { stop(); onRest = null; },
    to(next, opts) {
      const o = opts || {};
      const response = o.response || 0.35;
      const damping = o.damping === undefined ? 1 : o.damping;
      stiffness = Math.pow((2 * Math.PI) / response, 2);
      friction = (4 * Math.PI * damping) / response;
      precision = o.precision || 0.5;
      target = next;
      onRest = o.onRest || null;
      if (o.velocity !== undefined) v = o.velocity;
      if (document.hidden) { finish(); return; } // im Hintergrund-Tab läuft keine Animation
      stop();
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
}

// Wo käme eine Wischbewegung zur Ruhe? (Abbremsen wie beim Scrollen)
const projectMomentum = (velocity) => (velocity / 1000) * 0.998 / (1 - 0.998);
// Weicher Anschlag: je weiter über die Grenze, desto weniger folgt das Element
const rubberband = (over, dim) => (over * dim * 0.55) / (dim + 0.55 * Math.abs(over));

// Der gemeinsame Dialog von Selbsttest und Eignungscheck. Am Handy ein Blatt von unten, das man
// mit dem Finger wieder herunterziehen kann; am Rechner wächst er aus dem angeklickten Knopf.
const finderSheet = (function () {
  const overlay = document.getElementById('finderOverlay');
  if (!overlay) return { open() {}, close() {} };
  const modal = overlay.querySelector('.finder-modal');
  const head = overlay.querySelector('.finder-head');
  const asSheet = window.matchMedia('(max-width: 640px)');
  let isOpen = false;
  let mode = 'dialog'; // 'sheet' | 'dialog' | 'fade'

  // p: 0 = geschlossen, 1 = offen. Hintergrund und Fenster folgen demselben Wert.
  function paint(p) {
    const shown = Math.max(0, Math.min(1, p));
    overlay.style.setProperty('--scrim', shown.toFixed(3));
    if (mode === 'sheet') {
      const height = modal.offsetHeight || window.innerHeight;
      modal.style.transform = 'translate3d(0,' + ((1 - p) * height).toFixed(1) + 'px,0)';
      modal.style.opacity = '';
      modal.style.filter = '';
    } else if (mode === 'dialog') {
      modal.style.transform = p === 1 ? '' : 'scale(' + (0.92 + 0.08 * p).toFixed(4) + ')';
      modal.style.opacity = shown.toFixed(3);
      modal.style.filter = shown > 0.995 ? '' : 'blur(' + ((1 - shown) * 8).toFixed(2) + 'px)';
    } else {
      modal.style.transform = '';
      modal.style.filter = '';
      modal.style.opacity = shown.toFixed(3);
    }
  }
  const spring = createSpring(0, paint);

  function chooseMode() {
    mode = reducedMotion.matches ? 'fade' : (asSheet.matches ? 'sheet' : 'dialog');
  }

  function open(trigger) {
    const wasHidden = overlay.hidden;
    isOpen = true;
    overlay.classList.remove('is-closing');
    overlay.hidden = false;
    chooseMode();
    if (wasHidden) {
      modal.scrollTop = 0;
      modal.style.transform = '';
      const from = trigger && trigger.getBoundingClientRect ? trigger.getBoundingClientRect() : null;
      if (from && from.width && mode === 'dialog') {
        const box = modal.getBoundingClientRect();
        modal.style.transformOrigin =
          (from.left + from.width / 2 - box.left) + 'px ' + (from.top + from.height / 2 - box.top) + 'px';
      } else {
        modal.style.transformOrigin = '';
      }
      spring.set(0);
    }
    spring.to(1, { response: mode === 'fade' ? 0.2 : 0.38, precision: 0.002 });
  }

  // Schließen läuft denselben Weg zurück; währenddessen ist die Seite darunter schon bedienbar.
  function close(opts) {
    if (!isOpen) return;
    isOpen = false;
    overlay.classList.add('is-closing');
    const o = opts || {};
    spring.to(0, {
      response: mode === 'fade' ? 0.18 : 0.3,
      damping: 1,
      velocity: o.velocity,
      precision: 0.002,
      onRest() { overlay.hidden = true; overlay.classList.remove('is-closing'); }
    });
  }

  // Ziehen am Kopf des Blatts: folgt dem Finger 1:1, Schwung entscheidet über Zu oder Offen.
  let drag = null;
  head.addEventListener('pointerdown', (e) => {
    if (!asSheet.matches || reducedMotion.matches || !e.isPrimary) return;
    if (e.target.closest('button')) return;
    spring.stop(); // mitten in der Bewegung greifbar
    mode = 'sheet';
    const height = modal.offsetHeight;
    drag = {
      id: e.pointerId, startY: e.clientY, height: height,
      base: (1 - spring.value) * height, active: false,
      samples: [{ y: e.clientY, t: e.timeStamp }]
    };
    try { head.setPointerCapture(e.pointerId); } catch (err) { /* ohne Capture weiter */ }
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.startY;
    drag.samples.push({ y: e.clientY, t: e.timeStamp });
    while (drag.samples.length > 2 && e.timeStamp - drag.samples[0].t > 100) drag.samples.shift();
    if (!drag.active && Math.abs(dy) < 10) return;
    drag.active = true;
    let offset = drag.base + dy;
    if (offset < 0) offset = rubberband(offset, drag.height);
    spring.set(1 - offset / drag.height);
  });
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    const first = d.samples[0];
    const lastSample = d.samples[d.samples.length - 1];
    const dt = (lastSample.t - first.t) / 1000;
    const stale = e.timeStamp - lastSample.t > 80; // Finger stand zuletzt still
    const vy = dt > 0 && !stale ? (lastSample.y - first.y) / dt : 0; // px/s
    const offset = (1 - spring.value) * d.height;
    const velocity = -vy / d.height;
    if (d.active && e.type !== 'pointercancel' && offset + projectMomentum(vy) > d.height * 0.5) {
      document.getElementById('finderClose').click(); // gleicher Weg wie der Schließen-Knopf
      spring.to(0, { response: 0.3, velocity: velocity, precision: 0.002,
        onRest() { overlay.hidden = true; overlay.classList.remove('is-closing'); } });
    } else {
      spring.to(1, { response: 0.3, damping: d.active ? 0.8 : 1, velocity: velocity, precision: 0.002 });
    }
  }
  head.addEventListener('pointerup', release);
  head.addEventListener('pointercancel', release);

  return { open: open, close: close };
})();

// :active (Druck-Rückmeldung) greift auf iOS nur, wenn ein Touch-Listener existiert
document.addEventListener('touchstart', () => {}, { passive: true });


// progress bar + header state
const progressBar = document.getElementById('progressBar');
const header = document.getElementById('siteHeader');
function onScroll(){
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  progressBar.style.transform = 'scaleX(' + (docHeight > 0 ? Math.min(scrollTop / docHeight, 1) : 0) + ')';
  header.classList.toggle('scrolled', scrollTop > 40);
}
document.addEventListener('scroll', onScroll, { passive: true });
onScroll();

// Klebende Leisten (Preissuche, Seitennavigation) sitzen immer genau unter der Kopfleiste
if ('ResizeObserver' in window) {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--header-h', header.offsetHeight + 'px');
  }).observe(header, { box: 'border-box' });
}

// mobile nav — fährt von rechts herein und geht denselben Weg wieder hinaus
const navToggle = document.getElementById('navToggle');
const mainNav = document.getElementById('mainNav');
const navScrim = document.createElement('div');
navScrim.className = 'nav-scrim';
document.body.appendChild(navScrim);

function setNav(open) {
  mainNav.style.transition = '';
  mainNav.style.transform = '';
  navScrim.style.opacity = '';
  mainNav.classList.toggle('open', open);
  navScrim.classList.toggle('open', open);
  navToggle.classList.toggle('open', open);
  navToggle.setAttribute('aria-expanded', String(open));
  navToggle.setAttribute('aria-label', open ? 'Menü schließen' : 'Menü öffnen');
}
navToggle.addEventListener('click', () => setNav(!mainNav.classList.contains('open')));
navScrim.addEventListener('click', () => setNav(false));
mainNav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setNav(false)));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mainNav.classList.contains('open')) { setNav(false); navToggle.focus(); }
});

let navSwipe = null;
mainNav.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || !mainNav.classList.contains('open')) return;
  navSwipe = { x: e.clientX, y: e.clientY, t: e.timeStamp, active: false, dx: 0 };
});
mainNav.addEventListener('pointermove', (e) => {
  if (!navSwipe) return;
  const dx = e.clientX - navSwipe.x;
  if (!navSwipe.active) {
    if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - navSwipe.y)) return;
    navSwipe.active = true;
    mainNav.style.transition = 'none';
  }
  const width = mainNav.offsetWidth;
  navSwipe.dx = dx < 0 ? rubberband(dx, width) : dx;
  mainNav.style.transform = 'translateX(' + navSwipe.dx + 'px)';
  navScrim.style.opacity = String(1 - Math.max(0, navSwipe.dx) / width);
});
function endNavSwipe(e) {
  if (!navSwipe) return;
  const swipe = navSwipe;
  navSwipe = null;
  if (!swipe.active) return;
  const dt = Math.max(e.timeStamp - swipe.t, 1) / 1000;
  const projected = swipe.dx + projectMomentum(swipe.dx / dt) * 0.5;
  setNav(e.type === 'pointercancel' || projected < mainNav.offsetWidth / 2);
}
mainNav.addEventListener('pointerup', endNavSwipe);
mainNav.addEventListener('pointercancel', endNavSwipe);

// active nav link — highlights the current page (or section) in the main nav
const currentPage = window.location.pathname.split('/').pop() || 'index.html';
const inTreatmentSubpage = window.location.pathname.indexOf('/behandlungen/') !== -1;
mainNav.querySelectorAll('a[href]').forEach(a => {
  const href = a.getAttribute('href');
  if (!href || href.startsWith('http')) return;
  const hrefFile = href.split('/').pop();
  const isMatch = hrefFile === currentPage || (inTreatmentSubpage && hrefFile === 'behandlungen.html');
  if (isMatch) { a.classList.add('current'); a.setAttribute('aria-current', 'page'); }
});

// reveal on scroll
const revealEls = document.querySelectorAll('.reveal');
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('in');
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.15, rootMargin: '0px 0px -60px 0px' });
revealEls.forEach(el => revealObserver.observe(el));

// animated stat counters (e.g. "seit 2004", "100 m²") — count up once when scrolled into view
const countEls = document.querySelectorAll('[data-count-to]');
if (countEls.length) {
  const reduceMotionCount = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const countObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      const target = parseInt(el.getAttribute('data-count-to'), 10);
      countObserver.unobserve(el);
      if (reduceMotionCount || !target) {
        el.textContent = target;
        return;
      }
      const duration = 1400;
      const start = performance.now();
      const tick = (now) => {
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = Math.round(target * eased);
        if (progress < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, { threshold: 0.4 });
  countEls.forEach(el => countObserver.observe(el));
}

// testimonial carousel — single quote, crossfade
const quoteViewport = document.getElementById('quoteViewport');
const dotsWrap = document.getElementById('testimonialDots');
const quotePrev = document.getElementById('quotePrev');
const quoteNext = document.getElementById('quoteNext');
if (quoteViewport && dotsWrap) {
  const slides = Array.from(quoteViewport.children);
  let current = slides.findIndex(s => s.classList.contains('active'));
  if (current < 0) current = 0;

  slides.forEach((_, i) => {
    const dot = document.createElement('button');
    dot.setAttribute('aria-label', 'Zu Bewertung ' + (i + 1));
    if (i === current) dot.classList.add('active');
    dot.addEventListener('click', () => goTo(i));
    dotsWrap.appendChild(dot);
  });
  const dots = Array.from(dotsWrap.children);

  function goTo(index) {
    current = (index + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === current));
    dots.forEach((d, i) => d.classList.toggle('active', i === current));
  }

  quotePrev.addEventListener('click', () => { goTo(current - 1); resetAutoplay(); });
  quoteNext.addEventListener('click', () => { goTo(current + 1); resetAutoplay(); });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let autoplayId = null;
  function startAutoplay() {
    if (reduceMotion) return;
    autoplayId = window.setInterval(() => goTo(current + 1), 7000);
  }
  function resetAutoplay() {
    if (autoplayId) window.clearInterval(autoplayId);
    startAutoplay();
  }
  const stage = quoteViewport.closest('.quote-stage');
  stage.addEventListener('mouseenter', () => autoplayId && window.clearInterval(autoplayId));
  stage.addEventListener('mouseleave', startAutoplay);
  startAutoplay();
}

// contact form (kontakt.html only) — no backend, so it hands off to the visitor's own
// mail client via mailto: (same pattern as the Behandlungsfinder result screen) instead of
// silently discarding the message with a fake "submitted" confirmation.
const form = document.getElementById('contactForm');
const formSuccess = document.getElementById('formSuccess');
if (form) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const message = form.elements.message.value.trim();
    const subject = 'Nachricht von der Website — ' + name;
    const body =
      'Name: ' + name + '\n' +
      'E-Mail: ' + email + '\n\n' +
      message;
    const mailtoHref = 'mailto:info@beautylounge-neuss.de?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    window.location.href = mailtoHref;
    formSuccess.hidden = false;
    form.reset();
  });
}

// Google Maps — Zwei-Klick-Lösung (kontakt.html): der iframe wird erst nach
// ausdrücklichem Klick eingesetzt, vorher geht keine Anfrage an Google raus.
const mapFrame = document.getElementById('mapFrame');
const mapLoadBtn = document.getElementById('mapLoadBtn');
if (mapFrame && mapLoadBtn) {
  mapLoadBtn.addEventListener('click', () => {
    const iframe = document.createElement('iframe');
    iframe.title = 'Anfahrt Beauty Lounge Neuss';
    iframe.src = mapFrame.getAttribute('data-map-src');
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'no-referrer-when-downgrade';
    mapFrame.innerHTML = '';
    mapFrame.appendChild(iframe);
  });
}

// FAQ accordion (treatment landing pages)
document.querySelectorAll('.faq-item').forEach((item) => {
  const question = item.querySelector('.faq-question');
  question.setAttribute('aria-expanded', String(item.classList.contains('open')));
  question.addEventListener('click', () => {
    const isOpen = item.classList.contains('open');
    item.closest('.faq-list').querySelectorAll('.faq-item.open').forEach((openItem) => {
      if (openItem === item) return;
      openItem.classList.remove('open');
      openItem.querySelector('.faq-question').setAttribute('aria-expanded', 'false');
    });
    item.classList.toggle('open', !isOpen);
    question.setAttribute('aria-expanded', String(!isOpen));
  });
});

// Schnellleiste (nur Handy, per CSS): Anrufen und Termin buchen
if (!document.querySelector('.quickbar')) {
  const bar = document.createElement('div');
  bar.className = 'quickbar';
  bar.innerHTML = '<a class="btn btn-ghost" href="tel:+4921314506806">Anrufen</a>' +
    '<a class="btn btn-primary" href="https://www.studiobookr.com/beauty-lounge-66137" target="_blank" rel="noopener">Termin buchen</a>';
  document.body.appendChild(bar);
}

// Filter auf der Behandlungsübersicht
const filterBar = document.querySelector('.filter-bar');
if (filterBar) {
  const rows = Array.from(document.querySelectorAll('.showcase-row[data-cat]'));
  filterBar.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const f = chip.getAttribute('data-filter');
      filterBar.querySelectorAll('.chip').forEach((c) => {
        const on = c === chip;
        c.classList.toggle('active', on);
        c.setAttribute('aria-pressed', String(on));
      });
      rows.forEach((row) => { row.hidden = f !== 'alle' && row.getAttribute('data-cat') !== f; });
    });
  });
}

// Preisliste: Suche + Kategorie-Filter
const priceTools = document.getElementById('priceTools');
if (priceTools) {
  const groups = Array.from(document.querySelectorAll('.price-group'));
  const input = document.getElementById('priceSearch');
  const status = document.getElementById('priceStatus');
  const empty = document.getElementById('priceEmpty');
  const chips = Array.from(priceTools.querySelectorAll('.chip'));
  const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();
  const index = groups.map((g) => ({
    el: g,
    cat: g.getAttribute('data-cat'),
    title: norm(g.querySelector('h3').textContent),
    rows: Array.from(g.querySelectorAll('.price-row')).map((r) => ({ el: r, text: norm(r.textContent) }))
  }));
  let filter = 'alle';
  function apply() {
    const terms = norm(input.value).split(' ').filter(Boolean);
    let shownRows = 0;
    let shownGroups = 0;
    index.forEach((g) => {
      const inCat = filter === 'alle' || g.cat === filter;
      let visible = 0;
      g.rows.forEach((r) => {
        // ein Suchbegriff passt, wenn er in der Zeile oder im Gruppentitel steht
        const ok = inCat && terms.every((t) => r.text.indexOf(t) !== -1 || g.title.indexOf(t) !== -1);
        r.el.hidden = !ok;
        if (ok) visible += 1;
      });
      g.el.hidden = visible === 0;
      if (visible) { shownGroups += 1; shownRows += visible; }
    });
    empty.hidden = shownRows !== 0;
    status.textContent = (terms.length || filter !== 'alle') && shownRows
      ? shownRows + (shownRows === 1 ? ' Leistung' : ' Leistungen') + ' in ' + shownGroups + (shownGroups === 1 ? ' Kategorie' : ' Kategorien')
      : '';
  }
  chips.forEach((chip) => chip.addEventListener('click', () => {
    filter = chip.getAttribute('data-filter');
    chips.forEach((c) => { const on = c === chip; c.classList.toggle('active', on); c.setAttribute('aria-pressed', String(on)); });
    apply();
  }));
  input.addEventListener('input', apply);
}

// lokale Navigation (Behandlungsseiten): den Abschnitt hervorheben, in dem man gerade liest
const localNav = document.querySelector('.local-nav');
if (localNav) {
  const navLinks = Array.from(localNav.querySelectorAll('a[href^="#"]'));
  const byTarget = new Map();
  navLinks.forEach((a) => {
    const target = document.querySelector(a.getAttribute('href'));
    if (target) byTarget.set(target, a);
  });
  const spy = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const active = byTarget.get(entry.target);
      navLinks.forEach((l) => l.classList.toggle('active', l === active));
    });
  }, { rootMargin: '-35% 0px -55% 0px' });
  byTarget.forEach((_, target) => spy.observe(target));
}

// selbsttest (früher "Behandlungsfinder") — geführte Behandlungsempfehlung.
// Fünf Fragen: Bereich -> Anliegen -> zwei Vertiefungsfragen (je nach Anliegen) -> Zeitrahmen.
// Das Ergebnis nennt neben der Behandlungsgruppe die konkrete Leistung mit Dauer und Preis.
(function () {
  const TREATMENTS = {
    gesicht: {
      name: 'Gesichtsbehandlungen',
      desc: 'Individuell abgestimmte Pflege für strahlende, gesunde Haut.',
      page: 'behandlungen/gesichtsbehandlungen.html'
    },
    forma: {
      name: 'FORMA Hautstraffung',
      desc: 'Radiofrequenz-Kollagenaufbau für straffere Haut — ohne OP, ohne Filler.',
      page: 'behandlungen/forma-hautstraffung.html',
      secondary: 'gesicht'
    },
    wimpern: {
      name: 'Wimpernlifting & Browlift',
      desc: 'Ein offener Blick: Wimpernlifting für einen natürlichen Schwung (4–8 Wochen) und Browlift für voller wirkende Brauen.',
      page: 'behandlungen/wimpernlifting.html'
    },
    haende: {
      name: 'Hand & Nagelpflege',
      desc: 'Maniküre und Nageldesign mit hochwertigen Alessandro-Produkten.',
      page: 'behandlungen/hand-nagelpflege.html'
    },
    fuesse: {
      name: 'Fußpflege',
      desc: 'Wohltuende medizinische und kosmetische Fußpflege mit Gehwol.',
      page: 'behandlungen/fusspflege.html'
    },
    diolaze: {
      name: 'DIOLAZE Haarentfernung',
      desc: 'Dauerhafte Haarentfernung mit dem InMode Alexandrit-Dioden-Laser — für Frauen und Männer.',
      page: 'behandlungen/diolaze-haarentfernung.html'
    }
  };

  const ROOT_PREFIX = (window.location.pathname.indexOf('/behandlungen/') !== -1 || window.location.pathname.indexOf('/maenner/') !== -1) ? '../' : '';

  // Bildmaße je Behandlung — dieselben Dateien wie in behandlungen.html/index.html,
  // hier klein für die Ergebniskarte im Finder-Modal.
  const TREATMENT_IMG_DIMS = {
    gesicht: { w: 1400, h: 933 },
    forma: { w: 1400, h: 933 },
    fuesse: { w: 1400, h: 933 },
    haende: { w: 1400, h: 933 },
    diolaze: { w: 1400, h: 933 },
    'diolaze-herren': { w: 1400, h: 933 },
    'herren-gesicht': { w: 1400, h: 933 },
    'herren-fuesse': { w: 1400, h: 933 },
    'maenner-forma': { w: 1400, h: 933 },
    wimpern: { w: 1400, h: 933 }
  };

  function treatmentPictureHtml(key, name) {
    const dims = TREATMENT_IMG_DIMS[key];
    if (!dims) return '';
    const base = ROOT_PREFIX + 'assets/img/treatments/' + key;
    return '<div class="finder-treatment-media"><picture>' +
      '<source type="image/webp" srcset="' + base + '-760.webp 760w, ' + base + '-1400.webp 1400w" sizes="(max-width:640px) 92vw, 540px">' +
      '<img src="' + base + '-760.jpg" srcset="' + base + '-760.jpg 760w, ' + base + '-1400.jpg 1400w" sizes="(max-width:640px) 92vw, 540px" width="' + dims.w + '" height="' + dims.h + '" alt="' + name + '" loading="lazy" decoding="async">' +
      '</picture></div>';
  }

  // Leistungen mit Dauer (Min.), Preis (EUR) und Online-Buchbarkeit.
  // Quelle: docs/knowledge-base/exports/Beauty_Lounge_Behandlungskatalog.xlsx (Studiolution-Export, Stand 23.08.2026).
  // Bei Preisänderungen zusätzlich preise.html (und ggf. die Behandlungsseiten) anpassen.
  const PRICE_STAND = '08/2026';
  const SVC = {
    startup: { name: 'Start Up Behandlung', min: 90, price: 149, online: true, book: 424011 },
    clean: { name: 'Clean & Activ Behandlung', min: 50, price: 93, online: true, book: 424012 },
    relax: { name: 'Relax Behandlung', min: 70, price: 129, online: true, book: 424014 },
    aquaderm: { name: 'AquaDerm', min: 60, price: 159, online: true, book: 424019 },
    asa: { name: 'ASA PEEL Fruchtsäure', min: 50, price: 149, online: true, book: 424020 },
    asakur: { name: 'ASA Fruchtsäure KUR', min: 50, price: 447, online: true, book: 424021, meta: '3 Sitzungen · je 50 Min.' },
    softneedling: { name: 'Soft Needling', min: 60, price: 149, online: true, book: 800571 },
    microneedling: { name: 'Micro Needling', min: 60, price: 149, online: true, book: 450801 },
    microderm: { name: 'MicroDerm', min: 60, price: 149, online: true, book: 772801 },
    hyaluron: { name: 'Soft Needling meets Hyaluron', min: 90, price: 239, online: true, book: 722705 },
    glow: { name: 'MicroDerm meets AquaDerm', min: 80, price: 199, online: true, book: 807617 },
    deluxe: { name: 'Deluxe Treatments', min: 90, price: 205, online: true, book: 635014 },
    forma_beratung: { name: 'FORMA GRATIS Beratungsgespräch', min: 30, price: 0, online: true, book: 816666 },
    forma_augen: { name: 'FORMA Augen', min: 40, price: 129, online: true, book: 807738 },
    forma_jaw: { name: 'FORMA Jawline inkl. unteren Wangenbereich', min: 45, price: 129, online: true, book: 819745 },
    forma_hals: { name: 'FORMA Hals', min: 40, price: 129, online: true, book: 816623 },
    forma_lippen: { name: 'FORMA Lippen', min: 40, price: 129, online: false, book: 816694 },
    forma2: { name: 'FORMA 2 Zonen', min: 75, price: 219, online: true, book: 826808 },
    forma3: { name: 'FORMA 3 Zonen', min: 105, price: 319, online: false, book: 816616 },
    forma4: { name: 'FORMA 4 Zonen', min: 110, price: 399, online: false, book: 816618 },
    lash_lift: { name: 'Wimpernlifting inkl. Keratin Versiegelung', min: 50, price: 80, online: true, book: 424031 },
    browlift: { name: 'Browlift inkl. Keratin Versiegelung', min: 35, price: 59, online: true, book: 424033 },
    lash_tint_add: { name: '+ Wimpern färben Lifting/ Welle', min: 10, price: 19, online: true, book: 424059 },
    brow_tint_add: { name: '+ Augenbrauen färben Browlift', min: 5, price: 15, online: true, book: 424060 },
    brow_pluck: { name: 'Augenbrauen zupfen', min: 10, price: 18, online: true, book: 424028 },
    brow_wax: { name: 'Augenbrauen Wachsen', min: 10, price: 18, online: true, book: 424029 },
    brow_tint: { name: 'Augenbrauen färben', min: 10, price: 18, online: true, book: 424027 },
    mani: { name: 'Wellness Maniküre', min: 30, price: 50, online: true, book: 424034 },
    spa_hand: { name: '+ SPA Hand', min: 20, price: 33, online: true, book: 458806 },
    polish: { name: '+ Nagellack Maniküre', min: 10, price: 16, online: true, book: 424035 },
    uvpolish: { name: '+ UV-Nagellack Maniküre', min: 15, price: 27, online: false, book: 424036 },
    nail_strength: { name: 'Natur Nagel Verstärkung NEU', min: 60, price: 94, online: true, book: 424038 },
    gel_new: { name: 'Neue Gel Modellage mit Verlängerung Tips/Schablone', min: 80, price: 125, online: true, book: 424040 },
    farbgel: { name: '+ Farbgel / French/ Babyboomer', min: 10, price: 18, online: true, book: 424043 },
    pedi: { name: 'Wellness Fußpflege', min: 40, price: 63, online: true, book: 424063 },
    spa_foot: { name: '+ SPA Fuß', min: 20, price: 33, online: true, book: 458805 },
    foot_peel: { name: '+ Fußpeeling GEHWOL Fuß', min: 5, price: 10, online: true, book: 682891 },
    foot_massage: { name: '+ Fußmassage', min: 5, price: 12, online: true, book: 464642 },
    foot_polish: { name: '+ Nagellack Fuß', min: 10, price: 16, online: true, book: 424064 },
    foot_uvpolish: { name: '+ UV-Nagellack Fuß', min: 20, price: 31, online: true, book: 424065 },
    hand_foot: { name: 'Beautiful Hand & Fuß', min: 110, price: 169, online: false, book: 464640 },
    hair_consult: { name: 'GRATIS Beratungsgespräch Inkl. Haar- & Hautanalyse', min: 45, price: 0, online: true, book: 819748 },
    lipchin: { name: 'Oberlippe + Kinn', min: 30, price: 79, online: true, book: 819763 },
    lip: { name: 'Oberlippe', min: 20, price: 49, online: true, book: 819750 },
    chin: { name: 'Kinn', min: 20, price: 49, online: true, book: 819751 },
    armpit: { name: 'Achseln', min: 30, price: 89, online: true, book: 807739 },
    bikini: { name: 'Bikini Zone', min: 20, price: 85, online: true, book: 819753 },
    intim: { name: 'Intim Bereich', min: 30, price: 139, online: true, book: 819754 },
    legs: { name: 'Beine Komplett', min: 50, price: 275, online: true, book: 819761 },
    lowerleg: { name: 'Bein Unterschenkel', min: 30, price: 149, online: true, book: 819759 },
    upperleg: { name: 'Bein Oberschenkel', min: 40, price: 159, online: true, book: 819760 },
    arms: { name: 'Arme Komplett', min: 45, price: 199, online: true, book: 819766 },
    forearm: { name: 'Unterarme', min: 30, price: 109, online: true, book: 819767 },
    upperarm: { name: 'Oberarm', min: 35, price: 119, online: true, book: 819768 },
    pkg_ab: { name: 'MUST HAVE Achseln + Bikini', min: 40, price: 155, online: true, book: 819756 },
    pkg_ai: { name: 'MUST HAVE Achseln + Intim Bereich', min: 45, price: 199, online: true, book: 819765 },
    pkg_aib: { name: 'MUST HAVE Achseln + Intim Bereich + Beine Komplett', min: 80, price: 439, online: true, book: 823960 },
    h_chest: { name: 'Brust (Männer)', min: 30, price: 115, online: true, book: 823726 },
    h_belly: { name: 'Bauch (Männer)', min: 30, price: 129, online: true, book: 823727 },
    h_neck: { name: 'Nacken (Männer)', min: 20, price: 69, online: true, book: 823728 },
    h_shoulders: { name: 'Schultern (Männer)', min: 20, price: 89, online: true, book: 823729 },
    h_back: { name: 'Rücken (Männer)', min: 40, price: 169, online: true, book: 823730 },
    h_partback: { name: 'Teilrücken (Männer)', min: 20, price: 79, online: true, book: 823731 },
    h_armpit: { name: 'Achseln (Männer)', min: 30, price: 95, online: true, book: 823732 },
    h_chest_belly: { name: 'Brust + Bauch (Männer)', min: 50, price: 199, online: true, book: 819772 },
    h_back_shoulder: { name: 'Rücken + Schulter (Männer)', min: 50, price: 229, online: true, book: 823754 },
    h_neck_shoulder: { name: 'Nacken + Schulter (Männer)', min: 30, price: 135, online: true, book: 823770 },
    h_bsn: { name: 'Rücken + Schulter + Nacken (Männer)', min: 60, price: 259, online: true, book: 823734 },
    h_all3: { name: 'Brust + Bauch + Rücken (Männer)', min: 75, price: 329, online: true, book: 823735 },
    h_arms: { name: 'Arme Komplett (Männer)', min: 45, price: 219, online: true, book: 823737 },
    h_legs: { name: 'Beine Komplett (Männer)', min: 50, price: 295, online: true, book: 823738 }
  };

  const fmtMin = (m) => m + '\u00a0Min.';
  const fmtPrice = (p) => (p === 0 ? 'kostenlos' : (Number.isInteger(p) ? String(p) : p.toFixed(2).replace('.', ',')) + '\u00a0€');
  const plain = (t) => t.replace(/\u00a0/g, ' ');
  const L = (id, tag, later) => ({ id: id, tag: tag, later: !!later });
  const joinList = (arr) => (arr.length < 2 ? arr.join('') : arr.slice(0, -1).join(', ') + ' und ' + arr[arr.length - 1]);
  // ASA Peel ist wegen der UV-Strahlung nur von Herbst (Sep./Okt.) bis März buchbar.
  const asaSeason = () => { const m = new Date().getMonth(); return m >= 8 || m <= 2; };

  // ---- Antwortmöglichkeiten
  const TINT_OPTIONS = [
    { id: 'ja', label: 'Ja, gern gefärbt', short: 'Mit Färben' },
    { id: 'nein', label: 'Nein, natürlich belassen', short: 'Ohne Färben' },
    { id: 'vorort', label: 'Das besprechen wir vor Ort', short: 'Färben: vor Ort klären' }
  ];

  const QUESTIONS = {
    skin: {
      text: 'Und wie fühlt sich Ihre Haut meistens an?',
      options: [
        { id: 'eher-trocken', label: 'Eher trocken' },
        { id: 'eher-fettig', label: 'Eher fettig oder glänzend' },
        { id: 'mischhaut', label: 'Mischhaut — je nach Zone' },
        { id: 'empfindlich', label: 'Schnell gereizt und empfindlich' },
        { id: 'unsicher', label: 'Das weiß ich nicht genau' }
      ]
    },
    client: {
      text: 'Waren Sie schon einmal bei uns?',
      options: [
        { id: 'neu', label: 'Nein, ich bin zum ersten Mal hier', short: 'Erster Besuch' },
        { id: 'bekannt', label: 'Ja, ich war schon einmal da', short: 'Schon bei uns gewesen' }
      ]
    },
    forma_zone: {
      text: 'Welche Partie möchten Sie straffen?',
      options: [
        { id: 'augen', label: 'Die Augenpartie' },
        { id: 'jawline', label: 'Jawline und unterer Wangenbereich' },
        { id: 'hals', label: 'Den Hals' },
        { id: 'lippen', label: 'Lippen und Mundpartie' },
        { id: 'mehrere', label: 'Mehrere Partien' }
      ]
    },
    lash_focus: {
      text: 'Was soll behandelt werden?',
      options: [
        { id: 'wimpern', label: 'Vor allem die Wimpern' },
        { id: 'beides', label: 'Wimpern und Brauen zusammen' }
      ]
    },
    brow_how: {
      text: 'Was schwebt Ihnen bei den Brauen vor?',
      options: [
        { id: 'zupfen', label: 'Zupfen für eine saubere Form' },
        { id: 'wachsen', label: 'Wachsen für eine saubere Form' },
        { id: 'lift', label: 'Browlift — voller und dichter wirken' },
        { id: 'beraten', label: 'Beraten Sie mich gern' }
      ]
    },
    tint_lash: { text: 'Sollen die Wimpern (und Brauen) zusätzlich gefärbt werden?', options: TINT_OPTIONS },
    tint_brow: { text: 'Sollen die Brauen zusätzlich gefärbt werden?', options: TINT_OPTIONS },
    hand_wish: {
      text: 'Was schwebt Ihnen vor?',
      options: [
        { id: 'natur', label: 'Gepflegter Naturnagel' },
        { id: 'gel', label: 'Gel — Verstärkung oder Modellage' },
        { id: 'pflege', label: 'Vor allem Pflege und Entspannung' },
        { id: 'beraten', label: 'Beraten Sie mich gern' }
      ]
    },
    color: {
      text: 'Soll eine Farbe dazu?',
      options: [
        { id: 'ohne', label: 'Nein, ohne Farbe', short: 'Ohne Farbe' },
        { id: 'lack', label: 'Ja, mit Nagellack', short: 'Mit Nagellack' },
        { id: 'lange', label: 'Ja, mit Farbe, die lange hält', short: 'Mit langanhaltender Farbe' }
      ]
    },
    foot_priority: {
      text: 'Was ist Ihnen dabei am wichtigsten?',
      options: [
        { id: 'pflege', label: 'Gründliche Pflege' },
        { id: 'entspannung', label: 'Entspannung und Wohlgefühl' },
        { id: 'optik', label: 'Gepflegte Optik' }
      ]
    },
    hair_who: {
      text: 'Für wen ist die Behandlung?',
      options: [
        { id: 'frau', label: 'Für eine Frau', short: 'Für eine Frau' },
        { id: 'mann', label: 'Für einen Mann', short: 'Für einen Mann' }
      ]
    },
    hair_zone_f: {
      text: 'Welche Zone soll behandelt werden?',
      options: [
        { id: 'gesicht', label: 'Gesicht (Oberlippe, Kinn)' },
        { id: 'achseln', label: 'Achseln' },
        { id: 'bikini', label: 'Bikinizone oder Intimbereich' },
        { id: 'beine', label: 'Beine' },
        { id: 'arme', label: 'Arme' },
        { id: 'mehrere', label: 'Mehrere Zonen' }
      ]
    },
    hair_zone_m: {
      text: 'Welche Zone soll behandelt werden?',
      options: [
        { id: 'brustbauch', label: 'Brust und Bauch' },
        { id: 'ruecken', label: 'Rücken' },
        { id: 'nackenschulter', label: 'Nacken und Schultern' },
        { id: 'achseln', label: 'Achseln' },
        { id: 'armebeine', label: 'Arme oder Beine' },
        { id: 'mehrere', label: 'Mehrere Zonen' }
      ]
    },
    hand_m_wish: {
      text: 'Was ist Ihnen bei der Handpflege wichtig?',
      options: [
        { id: 'natur', label: 'Gepflegte Nägel und Nagelhaut — schlicht, ohne Lack' },
        { id: 'pflege', label: 'Pflege für raue, trockene Hände' },
        { id: 'beraten', label: 'Beraten Sie mich gern' }
      ]
    },
    relax_type: {
      text: 'Wobei entspannen Sie am besten?',
      options: [
        { id: 'gesicht', label: 'Bei einer Gesichtsbehandlung' },
        { id: 'fuss', label: 'Bei einer Fußpflege mit SPA' },
        { id: 'beides', label: 'Am liebsten beides an einem Tag' }
      ]
    },
    relax_time: {
      text: 'Wie viel Zeit möchten Sie sich nehmen?',
      options: [
        { id: 'std', label: 'Etwa eine Stunde', short: 'Etwa eine Stunde' },
        { id: 'lang', label: 'Anderthalb Stunden oder mehr', short: 'Anderthalb Stunden und mehr' }
      ]
    }
  };

  // ---- Ergebnislogik je Anliegen-Typ ("Flow"). Jeder Flow stellt zwei Vertiefungsfragen
  // und leitet daraus konkrete Leistungen ab. `later` = Folgetermin, wird nicht mitgerechnet.
  const SKIN_NOTES = {
    'eher-trocken': 'Wir setzen den Schwerpunkt auf Feuchtigkeit und eine reichhaltige Pflege.',
    'eher-fettig': 'Wir arbeiten klärend und porenverfeinernd, ohne die Haut auszutrocknen.',
    'mischhaut': 'Wir behandeln die Zonen unterschiedlich — klärend in der T-Zone, pflegend an den Wangen.',
    'empfindlich': 'Wir wählen besonders milde Wirkstoffe und arbeiten behutsam.',
    'unsicher': 'Kein Problem — wir starten mit einer kurzen Hautanalyse vor Ort.'
  };

  function resolveFace(sel) {
    const c = sel.concern.id;
    const skin = sel.a1.id;
    const neu = sel.a2.id === 'neu';
    const anlass = sel.occasion.id === 'anlass';
    const notes = [];
    let main;
    let alts = [];
    let anlassNote = null;

    if (c === 'fahl') {
      if (skin === 'empfindlich' || skin === 'eher-trocken') {
        main = 'aquaderm';
        alts = [{ id: 'glow', text: 'Intensiver' }];
        notes.push('AquaDerm reinigt die Haut per Vakuum in der Tiefe und versorgt sie intensiv mit Wirkstoffen — für ein gepflegtes, aufgepolstertes Ergebnis.');
      } else {
        main = 'glow';
        alts = [{ id: 'aquaderm', text: 'Kompakter' }];
        notes.push('MicroDerm meets AquaDerm trägt abgestorbene Hautzellen ab und schleust Wirkstoffe tief ein — für ein samtweiches, strahlendes Hautbild.');
      }
      anlassNote = 'Der Glow ist schon nach einer einzigen Behandlung sichtbar — ideal kurz vor dem Anlass.';
    } else if (c === 'trocken') {
      if (skin === 'empfindlich') {
        main = 'relax';
        alts = [{ id: 'softneedling', text: 'Für die Hautbarriere' }];
        notes.push('Die Relax Behandlung verwöhnt Gesicht, Hals und Dekolleté mit Massage, Maske und Wirkstoff-Ampulle — sanft und beruhigend.');
      } else if (anlass) {
        main = 'hyaluron';
        alts = [{ id: 'softneedling', text: 'Kompakter' }];
        notes.push('Soft Needling mit dreifacher Hyaluronsäure versorgt die Haut in der Tiefe mit Feuchtigkeit — ganz ohne Ausfallzeit.');
        anlassNote = 'Glow und aufgepolsterte Haut sind sofort sichtbar, ohne Ausfallzeit — ideal kurz vor dem Anlass.';
      } else {
        main = 'softneedling';
        alts = [{ id: 'hyaluron', text: 'Intensiver' }];
        notes.push('Soft Needling stärkt die Hautbarriere und aktiviert die Haut in der Tiefe — ganz ohne Ausfallzeit.');
      }
    } else if (c === 'rasur') {
      if (skin === 'empfindlich' || skin === 'eher-trocken') {
        main = 'aquaderm';
        alts = [{ id: 'relax', text: 'Beruhigend' }];
        notes.push('AquaDerm reinigt schonend per Vakuum und versorgt die Haut mit Wirkstoffen — wohltuend nach täglicher Rasur.');
      } else {
        main = 'clean';
        alts = [{ id: 'aquaderm', text: 'Schonender' }];
        notes.push('Die Clean & Activ Behandlung reinigt tief und beugt Pickelchen und eingewachsenen Haaren vor.');
      }
    } else if (c === 'unrein') {
      main = 'clean';
      notes.push('Die Clean & Activ Behandlung reinigt intensiv aus — ideal bei tiefliegenden Unreinheiten.');
      anlassNote = 'Bei einer tiefen Ausreinigung planen wir ausreichend Abstand zu Ihrem Anlass ein.';
    } else if (c === 'pigment') {
      if (asaSeason()) {
        main = 'asa';
        alts = [{ id: 'asakur', text: 'Empfohlen als Kur' }];
        notes.push('ASA ist eine Fruchtsäure-Kombination, die die Hautoberfläche verfeinert — für ein ebenmäßigeres Hautbild mit weniger Pigmenten.');
        notes.push('Wir empfehlen die 3er-Kur — mit Heimpflege im Wert von 30 € gratis dazu.');
      } else {
        main = 'microderm';
        notes.push('ASA Peel (Fruchtsäure) ist wegen der UV-Strahlung nur von Herbst bis März buchbar. Bis dahin verfeinert MicroDerm das Hautbild sanft.');
      }
    } else {
      main = 'microneedling';
      notes.push('Micro Needling regt die Selbstheilung der Haut an — bei Narben und Unebenheiten wirkt es am besten als Kur. Bitte eine kurze Ausfallzeit einplanen.');
      anlassNote = 'Micro Needling hat eine Ausfallzeit — planen Sie ausreichend Abstand zu Ihrem Anlass ein.';
    }

    const lines = [];
    if (neu) {
      lines.push(L('startup', 'Einstieg'));
      lines.push(L(main, 'Danach passend', true));
      notes.unshift('Für den Einstieg empfehlen wir die Start Up Behandlung: Nach einer digitalen Hautanalyse erstellen wir Ihren individuellen Pflege- und Behandlungsplan.');
    } else {
      lines.push(L(main, 'Behandlung'));
    }
    notes.push(SKIN_NOTES[skin]);
    return { treatment: 'gesicht', lines: lines, alts: neu ? [] : alts, notes: notes, anlass: anlassNote };
  }

  function resolveForma(sel) {
    const zone = sel.a1.id;
    const neu = sel.a2.id === 'neu';
    const svc = { augen: 'forma_augen', jawline: 'forma_jaw', hals: 'forma_hals', lippen: 'forma_lippen', mehrere: 'forma2' }[zone];
    const zoneNotes = {
      augen: 'FORMA strafft gezielt den Augenbereich — oberes Augenlid und unter dem Auge.',
      jawline: 'Auch Doppelkinn und unterer Wangenbereich werden gezielt gestrafft.',
      hals: 'FORMA aktiviert Kollagen in der Tiefe und baut über Wärme neue Kollagenstrukturen auf.',
      lippen: 'FORMA strafft gezielt Lippenfältchen und die umliegende Partie.',
      mehrere: 'Bei mehreren Partien planen wir gemeinsam, welche Zonen in welcher Reihenfolge behandelt werden.'
    };
    const lines = neu ? [L('forma_beratung', 'Einstieg'), L(svc, 'Behandlung')] : [L(svc, 'Behandlung')];
    const notes = [zoneNotes[zone], 'FORMA wirkt als Kur: Für ein sichtbares, langfristiges Ergebnis empfehlen wir in der Regel eine 6er-Kur.'];
    notes.push(neu
      ? 'Im kostenlosen Beratungsgespräch prüfen wir gemeinsam, ob FORMA für Sie das Richtige ist.'
      : 'Kur-Angebote besprechen wir gern persönlich.');
    const alts = zone === 'mehrere' ? [{ id: 'forma3', text: 'Drei Zonen' }, { id: 'forma4', text: 'Vier Zonen' }] : [];
    return {
      treatment: 'forma', lines: lines, alts: alts, notes: notes,
      anlass: 'FORMA wirkt als Kur — starten Sie frühzeitig, damit das Ergebnis bis zum Anlass sichtbar wird.'
    };
  }

  function resolveLash(sel) {
    const both = sel.a1.id === 'beides';
    const tint = sel.a2.id === 'ja';
    const lines = [L('lash_lift', 'Behandlung')];
    if (both) lines.push(L('browlift', 'Behandlung'));
    if (tint) {
      lines.push(L('lash_tint_add', 'Dazu'));
      if (both) lines.push(L('brow_tint_add', 'Dazu'));
    }
    const notes = ['Das Ergebnis hält je nach Wimper etwa 4–8 Wochen.'];
    if (both) notes.push('Wimpernlifting und Browlift lassen sich gut in einem Termin kombinieren.');
    if (sel.concern.id === 'mascara') notes.push('Mit Lifting und Färben kommen Sie im Alltag oft ganz ohne Mascara aus.');
    if (!tint) notes.push('Färben lässt sich jederzeit als Extra zum Termin dazu buchen.');
    return {
      treatment: 'wimpern', lines: lines, alts: [], notes: notes,
      anlass: 'Das Ergebnis hält etwa 4–8 Wochen — ein Termin kurz vor dem Anlass passt gut.'
    };
  }

  function resolveBrow(sel) {
    const how = sel.a1.id;
    const tint = sel.a2.id === 'ja';
    const main = { zupfen: 'brow_pluck', wachsen: 'brow_wax', lift: 'browlift', beraten: 'brow_pluck' }[how];
    const lines = [L(main, 'Behandlung')];
    if (tint) lines.push(L(how === 'lift' ? 'brow_tint_add' : 'brow_tint', 'Dazu'));
    const notes = [];
    if (how === 'lift') notes.push('Der Browlift lässt Ihre Augenbrauen voller und dichter erscheinen.');
    else if (how === 'beraten') notes.push('Vor Ort besprechen wir gemeinsam Form und Farbe Ihrer Brauen.');
    else notes.push('Für eine saubere, gepflegte Form — schnell und unkompliziert.');
    if (!tint) notes.push('Brauen färben lässt sich jederzeit als Extra dazu buchen.');
    return { treatment: 'wimpern', lines: lines, alts: [], notes: notes, anlass: null };
  }

  function resolveHands(sel) {
    const c = sel.concern.id;
    const wish = sel.a1.id;
    const color = sel.a2.id;
    const gel = wish === 'gel';
    const notes = [];
    let main = 'mani';
    if (gel) main = c === 'brueckig' ? 'nail_strength' : 'gel_new';
    const lines = [L(main, 'Behandlung')];
    if (!gel && (wish === 'pflege' || c === 'rau')) lines.push(L('spa_hand', 'Dazu'));
    if (gel) lines.push(L('farbgel', 'Dazu'));
    else if (color === 'lack') lines.push(L('polish', 'Dazu'));
    else if (color === 'lange') lines.push(L('uvpolish', 'Dazu'));

    if (gel && main === 'nail_strength') notes.push('Die Natur Nagel Verstärkung stärkt Ihre eigenen Nägel mit Gel — ganz ohne Verlängerung.');
    else if (gel) notes.push('Die Gel Modellage kann mit Tips oder Schablone verlängert werden.');
    else if (wish === 'natur') notes.push('Wir pflegen Ihren Naturnagel und bringen ihn in Form.');
    else if (wish === 'beraten') notes.push('Wir schauen vor Ort gemeinsam, was zu Ihren Nägeln passt.');
    if (!gel && (wish === 'pflege' || c === 'rau')) notes.push('Das SPA Hand bringt Peeling, Serum, Handpackung und Handmassage — pure Pflege für trockene, raue Hände.');
    if (gel) notes.push('Bei Gel gehört Farbe oder French immer dazu.');
    if (!gel && color === 'lange') notes.push('Der UV-Nagellack hält etwa 14 Tage und ist nur zusammen mit der Wellness Maniküre buchbar.');
    return { treatment: 'haende', lines: lines, alts: [], notes: notes, anlass: null };
  }

  function resolveHandsMen(sel) {
    const wish = sel.a1.id;
    const pflege = wish === 'pflege' || sel.concern.id === 'rau';
    const lines = [L('mani', 'Behandlung')];
    const notes = ['Die Wellness Maniküre umfasst Handbad, Nagel- und Nagelhautpflege sowie eine Handmassage — auf Wunsch ganz ohne Lack.'];
    if (pflege) {
      lines.push(L('spa_hand', 'Dazu'));
      notes.push('Das SPA Hand bringt Peeling, Serum, Handpackung und Handmassage — pure Pflege für trockene, raue Hände.');
    }
    if (wish === 'beraten') notes.push('Vor Ort besprechen wir gemeinsam, was Ihre Hände brauchen.');
    return { treatment: 'haende', lines: lines, alts: [], notes: notes, anlass: null };
  }

  function resolveFeet(sel) {
    const c = sel.concern.id;
    const priority = sel.a1.id;
    const color = sel.a2.id;
    const lines = [L('pedi', 'Behandlung')];
    const notes = ['Die Wellness Fußpflege umfasst Fußbad, Behandlung von Nägeln, Nagelhaut und Hornhaut sowie eine Fußmassage.'];
    if (priority === 'entspannung') {
      lines.push(L('spa_foot', 'Dazu'));
      notes.push('Das SPA Fuß bringt Peeling, Serum, Fußpackung und eine zusätzliche Fußmassage — Wohlgefühl für müde, schwere Füße.');
    } else if (c === 'muede-fuesse') {
      lines.push(L('foot_massage', 'Dazu'));
      notes.push('Die zusätzliche Fußmassage aktiviert das Nervensystem — wohltuend bei müden, schweren Füßen.');
    } else if (c === 'hornhaut' || priority === 'pflege') {
      lines.push(L('foot_peel', 'Dazu'));
      notes.push('Mit dem GEHWOL Fußpeeling werden raue Stellen und Hornhaut besonders gründlich abgetragen.');
    }
    if (color === 'lack') {
      lines.push(L('foot_polish', 'Dazu'));
      notes.push('Der Nagellack hält etwa 4 Wochen.');
    } else if (color === 'lange') {
      lines.push(L('foot_uvpolish', 'Dazu'));
      notes.push('Der UV-Nagellack hält etwa 4–6 Wochen.');
    }
    return { treatment: 'fuesse', lines: lines, alts: [], notes: notes, anlass: null };
  }

  function resolveHair(sel) {
    const byFlow = sel.concern.flow;
    const mann = byFlow === 'hair_m' || (byFlow === 'hair' && sel.a1.id === 'mann');
    const zone = byFlow === 'hair' ? sel.a2.id : sel.a1.id;
    const plan = mann ? {
      brustbauch: { main: 'h_chest_belly', alts: [['h_chest', 'Nur Brust'], ['h_belly', 'Nur Bauch']], note: 'Brust und Bauch behandeln wir gern in einem Termin.' },
      ruecken: { main: 'h_back', alts: [['h_partback', 'Nur Teilrücken'], ['h_back_shoulder', 'Mit Schultern']], note: 'Für den Rücken planen wir etwas mehr Zeit pro Sitzung ein.' },
      nackenschulter: { main: 'h_neck_shoulder', alts: [['h_neck', 'Nur Nacken'], ['h_shoulders', 'Nur Schultern']], note: 'Nacken und Schultern lassen sich gut zusammen behandeln.' },
      achseln: { main: 'h_armpit', alts: [], note: 'Die Achseln sind schnell behandelt.' },
      armebeine: { main: 'h_arms', alts: [['h_legs', 'Beine komplett']], note: 'Arme oder Beine — im Beratungsgespräch besprechen wir, was für Sie sinnvoll ist.' },
      mehrere: { main: 'h_all3', alts: [['h_bsn', 'Rücken, Schulter, Nacken']], note: 'Für mehrere Zonen lohnt sich ein gemeinsamer Behandlungsplan — dafür ist das kostenlose Beratungsgespräch ideal.' }
    } : {
      gesicht: { main: 'lipchin', alts: [['lip', 'Nur Oberlippe'], ['chin', 'Nur Kinn']], note: 'Kleine Zonen wie Oberlippe oder Kinn sind schnell behandelt.' },
      achseln: { main: 'armpit', alts: [], note: 'Die Achseln sind eine der schnellsten Zonen.' },
      bikini: { main: 'bikini', alts: [['intim', 'Intimbereich']], note: 'Wir besprechen den gewünschten Umfang diskret und in Ruhe.' },
      beine: { main: 'legs', alts: [['lowerleg', 'Nur Unterschenkel'], ['upperleg', 'Nur Oberschenkel']], note: 'Für die Beine planen wir etwas mehr Zeit pro Sitzung ein.' },
      arme: { main: 'arms', alts: [['forearm', 'Nur Unterarme'], ['upperarm', 'Nur Oberarme']], note: 'Ober- und Unterarme behandeln wir wahlweise einzeln oder komplett.' },
      mehrere: { main: 'pkg_ab', alts: [['pkg_ai', 'Achseln + Intimbereich'], ['pkg_aib', 'Achseln, Intim, Beine']], note: 'Für mehrere Zonen lohnt sich ein gemeinsamer Behandlungsplan — dafür ist das kostenlose Beratungsgespräch ideal.' }
    };
    const p = plan[zone];
    const notes = [p.note, 'Für ein glattes, langfristiges Ergebnis ist in der Regel eine Serie von Behandlungen nötig.'];
    if (mann) notes.unshift('Die Behandlung ist für Frauen und Männer geeignet — für Männer gibt es eigene Zonen und Pakete.');
    notes.push('Zur Vorbereitung: 24 Stunden vorher rasieren, 4 Wochen vorher nicht zupfen, epilieren oder waxen.');
    return {
      treatment: 'diolaze',
      lines: [L('hair_consult', 'Zum Kennenlernen'), L(p.main, 'Behandlung')],
      alts: p.alts.map((a) => ({ id: a[0], text: a[1] })),
      notes: notes,
      anlass: 'Für ein glattes Ergebnis sind mehrere Sitzungen nötig — starten Sie deshalb frühzeitig.'
    };
  }

  function resolveRelax(sel) {
    const type = sel.a1.id;
    const lang = sel.a2.id === 'lang';
    const notes = [];
    let treatment = 'gesicht';
    let secondary = null;
    let lines;
    if (type === 'gesicht') {
      lines = [L(lang ? 'deluxe' : 'relax', 'Behandlung')];
      notes.push(lang
        ? 'Die Deluxe Treatments verbinden die Regeneration der Haut mit einer Auszeit für die Seele.'
        : 'Die Relax Behandlung ist unsere Verwöhnbehandlung für eine kleine Auszeit vom Alltag — mit Massage, Maske und Pflege.');
    } else if (type === 'fuss') {
      treatment = 'fuesse';
      if (lang) {
        secondary = 'haende';
        lines = [L('hand_foot', 'Behandlung')];
        notes.push('Beautiful Hand & Fuß verwöhnt Hände und Füße gemeinsam in einer ausgiebigen Kombi-Behandlung.');
      } else {
        lines = [L('pedi', 'Behandlung'), L('spa_foot', 'Dazu')];
        notes.push('Wir schenken Ihren Füßen eine Auszeit vom Alltag: mit Fußbad, Fußpflege, Peeling, Packung und Massage.');
      }
    } else {
      secondary = 'fuesse';
      lines = lang
        ? [L('deluxe', 'Gesicht'), L('pedi', 'Füße'), L('spa_foot', 'Dazu')]
        : [L('relax', 'Gesicht'), L('pedi', 'Füße')];
      notes.push('Gesichtsbehandlung und Fußpflege lassen sich gut an einem Tag kombinieren.');
    }
    const total = lines.reduce((s, l) => s + SVC[l.id].min, 0);
    if (type === 'beides') notes.push('Dafür sollten Sie etwa ' + Math.floor(total / 60) + ' Std. ' + (total % 60 ? (total % 60) + ' Min. ' : '') + 'einplanen.');
    return { treatment: treatment, secondary: secondary, lines: lines, alts: [], notes: notes, anlass: null };
  }

  const FLOWS = {
    face: { q: ['skin', 'client'], resolve: resolveFace },
    forma: { q: ['forma_zone', 'client'], resolve: resolveForma },
    lash: { q: ['lash_focus', 'tint_lash'], resolve: resolveLash },
    brow: { q: ['brow_how', 'tint_brow'], resolve: resolveBrow },
    hands: { q: ['hand_wish', 'color'], resolve: resolveHands },
    feet: { q: ['foot_priority', 'color'], resolve: resolveFeet },
    hair_f: { q: ['hair_zone_f', 'client'], resolve: resolveHair },
    hair_m: { q: ['hair_zone_m', 'client'], resolve: resolveHair },
    hands_m: { q: ['hand_m_wish', 'client'], resolve: resolveHandsMen },
    feet_m: { q: ['foot_priority', 'client'], resolve: resolveFeet },
    hair: { q: ['hair_who', (sel) => (sel.a1 && sel.a1.id === 'mann' ? 'hair_zone_m' : 'hair_zone_f')], resolve: resolveHair },
    relax: { q: ['relax_type', 'relax_time'], resolve: resolveRelax }
  };

  // Frage 1 wählt den Bereich, Frage 2 das konkrete Anliegen (bestimmt den Flow). Fragen 3 und 4
  // hängen vom Anliegen ab und legen die konkrete Leistung fest, Frage 5 den Zeitrahmen.
  const AREAS = [
    {
      id: 'haut', label: 'Meine Gesichtshaut',
      concerns: [
        { id: 'fahl', label: 'Wirkt fahl, müde und ohne Frische', flow: 'face' },
        { id: 'trocken', label: 'Spannt, ist trocken oder empfindlich', flow: 'face' },
        { id: 'unrein', label: 'Unreinheiten, Mitesser oder große Poren', flow: 'face' },
        { id: 'pigment', label: 'Pigmentflecken oder ein ungleichmäßiger Teint', flow: 'face' },
        { id: 'narben', label: 'Narben, Pickelmale oder Unebenheiten', flow: 'face' },
        { id: 'linien', label: 'Erste Linien, weniger Spannkraft', flow: 'forma' },
        { id: 'kontur', label: 'Konturen an Jawline oder Hals', flow: 'forma' }
      ]
    },
    {
      id: 'augen', label: 'Augen & Brauen',
      concerns: [
        { id: 'kurz', label: 'Meine Wimpern wirken kurz und gerade', flow: 'lash' },
        { id: 'mascara', label: 'Ich möchte ohne Mascara auskommen', flow: 'lash' },
        { id: 'brauen', label: 'Meine Brauen sollen in Form gebracht werden', flow: 'brow' }
      ]
    },
    {
      id: 'haende', label: 'Hände & Nägel',
      concerns: [
        { id: 'brueckig', label: 'Brüchige oder unregelmäßige Nägel', flow: 'hands' },
        { id: 'rau', label: 'Trockene, raue Hände', flow: 'hands' },
        { id: 'anlass-naegel', label: 'Schöne Nägel für einen besonderen Anlass', flow: 'hands' }
      ]
    },
    {
      id: 'fuesse', label: 'Füße',
      concerns: [
        { id: 'hornhaut', label: 'Hornhaut und raue Stellen', flow: 'feet' },
        { id: 'muede-fuesse', label: 'Müde, schwere Füße', flow: 'feet' },
        { id: 'sandale', label: 'Ich möchte sandalenbereit sein', flow: 'feet' }
      ]
    },
    {
      id: 'haarentfernung', label: 'Dauerhafte Haarentfernung',
      concerns: [
        { id: 'rasur-leid', label: 'Ich bin das ständige Rasieren leid', flow: 'hair' },
        { id: 'reizung', label: 'Rasur reizt meine Haut oder verursacht Pickelchen', flow: 'hair' },
        { id: 'zeit', label: 'Ich möchte langfristig Zeit sparen', flow: 'hair' }
      ]
    },
    {
      id: 'entspannen', label: 'Einfach mal Zeit für mich',
      concerns: [
        { id: 'auszeit', label: 'Ich hatte lange keine richtige Auszeit', flow: 'relax' },
        { id: 'verwoehnen', label: 'Ich möchte mich rundum verwöhnen lassen', flow: 'relax' },
        { id: 'geschenk', label: 'Als Geschenk für mich selbst', flow: 'relax' }
      ]
    }
  ];

  // Je nach Angabe (Frau / Mann) zeigt der Behandlungsfinder nur passende Bereiche und Anliegen.
  // Ohne Angabe ("alle") bleibt die gemeinsame Liste, dort wird beim Thema Haarentfernung nachgefragt.
  const AREAS_F = AREAS.map((a) => a.id !== 'haarentfernung' ? a : Object.assign({}, a, {
    concerns: a.concerns.map((c) => Object.assign({}, c, { flow: 'hair_f' }))
  }));
  const AREAS_M = [
    {
      id: 'haarentfernung', label: 'Dauerhafte Haarentfernung',
      concerns: [
        { id: 'koerper', label: 'Haare an Brust, Rücken oder Schultern stören mich', flow: 'hair_m' },
        { id: 'reizung', label: 'Rasur reizt meine Haut oder Haare wachsen ein', flow: 'hair_m' },
        { id: 'zeit', label: 'Ich möchte langfristig Zeit sparen', flow: 'hair_m' }
      ]
    },
    {
      id: 'haut', label: 'Meine Gesichtshaut',
      concerns: [
        { id: 'rasur', label: 'Rasurbrand, Rötungen oder Pickelchen nach dem Rasieren', flow: 'face' },
        { id: 'fahl', label: 'Wirkt müde, fahl und ohne Frische', flow: 'face' },
        { id: 'trocken', label: 'Spannt, ist trocken oder empfindlich', flow: 'face' },
        { id: 'unrein', label: 'Unreinheiten, Mitesser oder große Poren', flow: 'face' }
      ]
    },
    {
      id: 'haende', label: 'Hände & Nägel',
      concerns: [
        { id: 'gepflegt', label: 'Gepflegte Hände für Alltag und Beruf', flow: 'hands_m' },
        { id: 'rau', label: 'Trockene, raue Hände', flow: 'hands_m' }
      ]
    },
    {
      id: 'fuesse', label: 'Füße',
      concerns: [
        { id: 'hornhaut', label: 'Hornhaut und raue Stellen', flow: 'feet_m' },
        { id: 'muede-fuesse', label: 'Müde, schwere Füße', flow: 'feet_m' },
        { id: 'gepflegt-fuss', label: 'Einfach gepflegte Füße', flow: 'feet_m' }
      ]
    },
    AREAS.find((a) => a.id === 'entspannen')
  ];
  const GENDERS = [
    { id: 'frau', label: 'Frau', areas: AREAS_F },
    { id: 'mann', label: 'Mann', areas: AREAS_M },
    { id: 'alle', label: 'Ich möchte alle Bereiche sehen', areas: AREAS }
  ];

  const OCCASIONS = [
    { id: 'zeitnah', label: 'So bald wie möglich' },
    { id: 'wochen', label: 'In den nächsten Wochen' },
    { id: 'anlass', label: 'Vor einem besonderen Anlass' },
    { id: 'info', label: 'Erstmal nur informieren' }
  ];

  const overlay = document.getElementById('finderOverlay');
  if (!overlay) return;
  const modal = overlay.querySelector('.finder-modal');
  const finderBody = document.getElementById('finderBody');
  const progressFill = document.getElementById('finderProgressFill');
  const backBtn = document.getElementById('finderBack');
  const closeBtn = document.getElementById('finderClose');
  const openTriggers = document.querySelectorAll('.js-open-finder');

  const STEP_ORDER = ['gender', 'area', 'concern', 'q1', 'q2', 'occasion', 'result'];
  const TOTAL_STEPS = 6;
  let stepIdx = 0;
  const emptySelection = () => ({ gender: null, area: null, concern: null, a1: null, a2: null, occasion: null });
  let selection = emptySelection();
  let lastFocused = null;

  const leafIcon = () => '<svg class="leaf-ico" viewBox="0 0 40 100"><use href="#leaf"></use></svg>';
  const chevronIcon = () => '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>';

  function buildOptions(items, selectedId, onPick) {
    const wrap = document.createElement('div');
    wrap.className = 'finder-options';
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'finder-option' + (item.id === selectedId ? ' selected' : '');
      btn.innerHTML = '<span>' + item.label + '</span>' + chevronIcon();
      btn.addEventListener('click', () => onPick(item));
      wrap.appendChild(btn);
    });
    return wrap;
  }

  function stepLabel(n) {
    return '<p class="finder-step-label">' + leafIcon() + 'Schritt ' + n + ' von ' + TOTAL_STEPS + '</p>';
  }

  function renderGenderStep() {
    finderBody.innerHTML = stepLabel(1) + '<h3>Für wen ist die Behandlung?</h3>' +
      '<p class="finder-step-hint">Damit zeigen wir Ihnen gleich nur die Behandlungen, die zu Ihnen passen.</p>';
    finderBody.appendChild(buildOptions(GENDERS, selection.gender && selection.gender.id, (g) => {
      if (!selection.gender || selection.gender.id !== g.id) {
        selection.area = null; selection.concern = null; selection.a1 = null; selection.a2 = null;
      }
      selection.gender = g;
      stepIdx = 1;
      renderCurrentStep();
    }));
  }

  function renderAreaStep() {
    finderBody.innerHTML = stepLabel(2) + '<h3>Worum geht es Ihnen heute?</h3>';
    finderBody.appendChild(buildOptions(selection.gender.areas, selection.area && selection.area.id, (area) => {
      if (!selection.area || selection.area.id !== area.id) {
        selection.concern = null; selection.a1 = null; selection.a2 = null;
      }
      selection.area = area;
      stepIdx = 2;
      renderCurrentStep();
    }));
  }

  function renderConcernStep() {
    finderBody.innerHTML = stepLabel(3) + '<h3>Was beschreibt Ihr Anliegen am besten?</h3>';
    finderBody.appendChild(buildOptions(selection.area.concerns, selection.concern && selection.concern.id, (concern) => {
      if (!selection.concern || selection.concern.id !== concern.id) {
        selection.a1 = null; selection.a2 = null;
      }
      selection.concern = concern;
      stepIdx = 3;
      renderCurrentStep();
    }));
  }

  function questionId(qIndex) {
    const spec = FLOWS[selection.concern.flow].q[qIndex];
    return typeof spec === 'function' ? spec(selection) : spec;
  }

  function renderQuestionStep(qIndex) {
    const q = QUESTIONS[questionId(qIndex)];
    const chosen = qIndex === 0 ? selection.a1 : selection.a2;
    finderBody.innerHTML = stepLabel(qIndex + 4) + '<h3>' + q.text + '</h3>';
    finderBody.appendChild(buildOptions(q.options, chosen && chosen.id, (opt) => {
      if (qIndex === 0) {
        if (!selection.a1 || selection.a1.id !== opt.id) selection.a2 = null;
        selection.a1 = opt;
        stepIdx = 4;
      } else {
        selection.a2 = opt;
        stepIdx = 5;
      }
      renderCurrentStep();
    }));
  }

  function renderOccasionStep() {
    finderBody.innerHTML = stepLabel(6) + '<h3>Wann möchten Sie starten?</h3>';
    finderBody.appendChild(buildOptions(OCCASIONS, selection.occasion && selection.occasion.id, (occasion) => {
      selection.occasion = occasion;
      stepIdx = 6;
      renderCurrentStep();
    }));
  }

  function occasionSentence(id) {
    if (id === 'zeitnah') return 'Wir schauen nach einem Termin, der zeitnah passt.';
    if (id === 'anlass') return 'Wir planen so, dass Sie rechtzeitig vor Ihrem Anlass fertig sind.';
    if (id === 'info') return 'Sie können sich in Ruhe informieren — ganz unverbindlich.';
    return 'Wir finden gemeinsam einen Termin in den nächsten Wochen.';
  }

  function computeResult() {
    const r = FLOWS[selection.concern.flow].resolve(selection);
    r.summary = [selection.a1, selection.a2].map((o) => o.short || o.label).join(' · ');
    if (!r.secondary && TREATMENTS[r.treatment].secondary) r.secondary = TREATMENTS[r.treatment].secondary;
    return r;
  }

  function totals(lines) {
    const visit = lines.filter((l) => !l.later);
    if (visit.filter((l) => SVC[l.id].price > 0).length < 2) return null;
    return {
      price: visit.reduce((s, l) => s + SVC[l.id].price, 0),
      min: visit.reduce((s, l) => s + SVC[l.id].min, 0)
    };
  }

  // Direktlink von Studiolution: öffnet die Online-Buchung mit genau dieser Leistung.
  // Zusätze (+) gibt es nur zusammen mit einer Hauptbehandlung, sie bekommen keinen eigenen Link.
  const bookable = (s) => !!(s.online && s.book && s.name.charAt(0) !== '+');
  const bookUrl = (s) => 'https://www.studiobookr.com/beauty-lounge-66137#/services?service=' + s.book;
  const mainService = (r) => r.lines.filter((l) => !l.later).map((l) => SVC[l.id]).find(bookable);

  function serviceRowHtml(line) {
    const s = SVC[line.id];
    return '<li><span class="fs-name">' + (line.tag ? '<span class="fs-tag">' + line.tag + '</span>' : '') + s.name + '</span>' +
      '<span class="fs-meta">' + (s.meta || fmtMin(s.min)) + '</span>' +
      '<span class="fs-price">' + fmtPrice(s.price) + '</span>' +
      (bookable(s) ? '<a class="fs-book" href="' + bookUrl(s) + '" target="_blank" rel="noopener" aria-label="' + s.name + ' online buchen">Buchen</a>' : '') +
      '</li>';
  }

  function servicesHtml(r) {
    const total = totals(r.lines);
    let html = '<div class="finder-services">' +
      '<p class="finder-services-title">Konkret empfehlen wir Ihnen</p>' +
      '<ul class="fs-list">' + r.lines.map(serviceRowHtml).join('') + '</ul>';
    if (total) html += '<p class="fs-total">Zusammen: <strong>' + fmtPrice(total.price) + '</strong> · ca. ' + fmtMin(total.min) + '</p>';
    if (r.alts.length) {
      html += '<details class="fs-more"><summary>Auch möglich (' + r.alts.length + ')</summary>' +
        '<ul class="fs-list fs-alt">' + r.alts.map((a) => serviceRowHtml({ id: a.id, tag: a.text })).join('') + '</ul></details>';
    }
    html += '<p class="fs-foot">Preise laut aktueller Preisliste (Stand ' + PRICE_STAND + '). <a href="' + ROOT_PREFIX + 'preise.html">Alle Preise ansehen</a></p></div>';
    return html;
  }

  function bookingHint(r) {
    const first = r.lines.filter((l) => !l.later).map((l) => SVC[l.id]);
    const quote = (s) => '„' + s.name + '“';
    const main = mainService(r);
    const more = first.filter((s) => s.online && s !== main).map(quote);
    const offline = first.filter((s) => !s.online).map(quote);
    const parts = [];
    if (main) parts.push('Die Online-Buchung öffnet sich mit ' + quote(main) + '.');
    if (more.length) parts.push((main ? 'Dort wählen Sie ' + joinList(more) + ' dazu.' : 'In der Online-Buchung finden Sie ' + joinList(more) + '.'));
    if (offline.length) parts.push('Bitte buchen Sie ' + joinList(offline) + ' telefonisch oder per E-Mail.');
    return parts.join(' ');
  }

  function buildBookingMailto(r) {
    const list = r.lines.filter((l) => !l.later).map((l) => {
      const s = SVC[l.id];
      return '- ' + s.name + ' (' + plain(s.meta || fmtMin(s.min)) + ', ' + plain(fmtPrice(s.price)) + ')';
    }).join('\n');
    const subject = 'Terminanfrage: ' + TREATMENTS[r.treatment].name;
    const body =
      'Hallo liebes Beauty-Lounge-Team,\n\n' +
      'über „Passende Behandlung finden“ auf eurer Webseite interessiere ich mich für:\n' + list + '\n\n' +
      'Mein Anliegen: ' + selection.concern.label + '\n' +
      'Meine Angaben: ' + r.summary + '\n' +
      'Zeitrahmen: ' + selection.occasion.label + '\n\n' +
      'Bitte um einen Terminvorschlag.\n\n' +
      'Vielen Dank!';
    return 'mailto:info@beautylounge-neuss.de?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }

  function renderResult() {
    const r = computeResult();
    const treatment = TREATMENTS[r.treatment];
    const secondary = r.secondary ? TREATMENTS[r.secondary] : null;
    const occasion = selection.occasion;
    const timing = occasionSentence(occasion.id) + (occasion.id === 'anlass' && r.anlass ? ' ' + r.anlass : '');
    const notesHtml = r.notes.slice(0, 4).map((n) => '<span class="finder-note">' + n + '</span>').join('');
    const hint = bookingHint(r);
    const main = mainService(r);
    // Männer sehen Männerbilder und landen auf den Seiten der Männer-Sparte
    const isMan = !!(selection.gender && selection.gender.id === 'mann');
    const MEN_IMG = { diolaze: 'diolaze-herren', forma: 'maenner-forma', gesicht: 'herren-gesicht', fuesse: 'herren-fuesse' };
    const MEN_PAGE = { diolaze: 'maenner/haarentfernung.html', forma: 'maenner/forma.html', gesicht: 'maenner/gesicht.html', fuesse: 'maenner/fusspflege.html' };
    const imgFor = (key) => (isMan && MEN_IMG[key]) || key;
    const mainImg = imgFor(r.treatment);

    // Reihenfolge nach Wichtigkeit: Empfehlung mit Preis, dann Buchen, dann die Begründung.
    finderBody.innerHTML =
      '<div class="finder-result">' +
      '<p class="finder-eyebrow">Ihre Empfehlung</p>' +
      '<h3>Das passt zu Ihnen</h3>' +
      '<p class="finder-result-sub">' + treatment.name + ' &middot; ' + selection.concern.label + '</p>' +
      servicesHtml(r) +
      '<div class="finder-result-actions">' +
      '<a href="' + (main ? bookUrl(main) : 'https://www.studiobookr.com/beauty-lounge-66137') + '" target="_blank" rel="noopener" class="btn btn-primary">Jetzt online buchen</a>' +
      '<a href="tel:+4921314506806" class="btn btn-ghost">Anrufen</a>' +
      '<a href="' + buildBookingMailto(r) + '" class="btn btn-ghost">E-Mail</a>' +
      '</div>' +
      (hint ? '<p class="finder-booking-hint">' + hint + '</p>' : '') +
      '<section class="finder-why"><h4>Warum diese Empfehlung</h4>' + notesHtml +
      '<span class="finder-note">' + timing + '</span></section>' +
      '<div class="finder-treatment-card">' +
      treatmentPictureHtml(mainImg, treatment.name) +
      '<div class="finder-treatment-body">' +
      '<p class="finder-treatment-label">Hauptempfehlung</p>' +
      '<h4>' + treatment.name + '</h4>' +
      '<p>' + treatment.desc + '</p>' +
      '</div></div>' +
      (secondary ? '<div class="finder-treatment-card">' + treatmentPictureHtml(imgFor(r.secondary), secondary.name) + '<div class="finder-treatment-body"><p class="finder-treatment-label">Sinnvolle Ergänzung</p><h4>' + secondary.name + '</h4><p>' + secondary.desc + '</p></div></div>' : '') +
      '<p class="finder-recap">Ihre Angaben: ' + r.summary + ' &middot; Zeitrahmen: ' + occasion.label + '</p>' +
      '<button type="button" class="finder-secondary-link" id="finderGoToTreatment">Mehr über diese Behandlung erfahren</button>' +
      '<button type="button" class="finder-restart" id="finderRestart">Noch einmal starten</button>' +
      '</div>';

    document.getElementById('finderGoToTreatment').addEventListener('click', () => {
      window.location.href = ROOT_PREFIX + (isMan ? (MEN_PAGE[r.treatment] || 'maenner.html#weitere') : treatment.page);
    });
    document.getElementById('finderRestart').addEventListener('click', () => {
      selection = emptySelection();
      stepIdx = 0;
      renderCurrentStep();
    });
  }

  function setProgress() {
    const pct = (Math.min(stepIdx, TOTAL_STEPS) / TOTAL_STEPS) * 100;
    progressFill.style.width = pct + '%';
    backBtn.hidden = stepIdx === 0;
  }

  let shownStep = 0;

  function slideStep() {
    const direction = stepIdx >= shownStep ? 1 : -1;
    const changed = stepIdx !== shownStep;
    shownStep = stepIdx;
    if (!changed || overlay.hidden || !finderBody.animate) return;
    const from = reducedMotion.matches ? { opacity: 0 } : { opacity: 0, transform: 'translateX(' + direction * 28 + 'px)' };
    finderBody.animate([from, { opacity: 1, transform: 'translateX(0)' }], { duration: 260, easing: 'cubic-bezier(.22,.61,.36,1)' });
  }

  function renderCurrentStep() {
    setProgress();
    const name = STEP_ORDER[stepIdx];
    if (name === 'gender') renderGenderStep();
    else if (name === 'area') renderAreaStep();
    else if (name === 'concern') renderConcernStep();
    else if (name === 'q1') renderQuestionStep(0);
    else if (name === 'q2') renderQuestionStep(1);
    else if (name === 'occasion') renderOccasionStep();
    else renderResult();
    modal.scrollTop = 0;
    slideStep();
  }

  function onKeydown(e) {
    if (e.key === 'Escape') { closeFinder(); return; }
    if (e.key === 'Tab') {
      const focusable = Array.from(modal.querySelectorAll('button, a[href], input, summary, [tabindex]:not([tabindex="-1"])'))
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }
  }

  function openFinder(e) {
    lastFocused = document.activeElement;
    selection = emptySelection();
    stepIdx = 0;
    // Startkarte: Frau/Mann ist dort schon angetippt, also gleich bei Schritt 2 weiter
    const trigger = e && e.currentTarget;
    const preset = trigger && GENDERS.find((g) => g.id === trigger.dataset.gender);
    if (preset) { selection.gender = preset; stepIdx = 1; }
    shownStep = stepIdx;
    renderCurrentStep();
    finderSheet.open(e && e.currentTarget);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeydown);
    window.setTimeout(() => {
      const firstOption = finderBody.querySelector('.finder-option');
      if (firstOption) firstOption.focus();
    }, 50);
  }

  function closeFinder() {
    finderSheet.close();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKeydown);
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  openTriggers.forEach((btn) => btn.addEventListener('click', openFinder));
  closeBtn.addEventListener('click', closeFinder);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeFinder(); });
  backBtn.addEventListener('click', () => {
    if (stepIdx > 0) { stepIdx -= 1; renderCurrentStep(); }
  });
})();

// eignungscheck — behandlungsspezifischer "Passt das zu mir?"-Kurzfragebogen.
// Rein informativ: ersetzt kein Beratungsgespräch, sondern bereitet es vor.
// Bei jeder "Ja"-Antwort wird auf das kostenlose Beratungsgespräch verwiesen statt
// automatisch eine medizinische Einschätzung abzugeben.
(function () {
  const SUITABILITY_DATA = {
    forma: {
      name: 'FORMA Hautstraffung',
      questions: [
        'Sind Sie aktuell schwanger?',
        'Tragen Sie einen Herzschrittmacher oder andere elektronische Implantate?',
        'Haben Sie Metallimplantate im zu behandelnden Bereich (z. B. feste Zahnspange)?',
        'Liegen aktuell Hautinfektionen, offene Wunden oder Entzündungen im Behandlungsbereich vor?',
        'Besteht bei Ihnen aktuell eine Krebserkrankung oder wurde eine solche im Behandlungsbereich behandelt?'
      ]
    },
    diolaze: {
      name: 'DIOLAZE Haarentfernung',
      questions: [
        'Sind Sie aktuell schwanger?',
        'Waren Sie in den letzten 2–3 Wochen intensiv in der Sonne oder im Solarium (aktuell gebräunte Haut)?',
        'Nehmen Sie photosensibilisierende Medikamente ein (z. B. bestimmte Antibiotika oder Isotretinoin)?',
        'Haben Sie Tattoos oder Permanent Make-up im zu behandelnden Bereich?',
        'Neigen Sie zu Keloiden (stark wuchernder Narbenbildung) oder Pigmentstörungen?'
      ]
    },
    gesicht: {
      name: 'Gesichtsbehandlungen',
      questions: [
        'Haben Sie aktuell einen Sonnenbrand, akute Hautreizungen oder offene Wunden im Gesicht?',
        'Sind Ihnen Allergien gegen Kosmetikinhaltsstoffe bekannt?',
        'Verwenden Sie aktuell hochdosiertes Retinol/Vitamin A oder hatten Sie kürzlich ein chemisches Peeling?',
        'Neigen Sie zu Herpes im Gesichtsbereich?'
      ]
    },
    wimpern: {
      name: 'Wimpernlifting',
      questions: [
        'Haben Sie aktuell eine Augenreizung oder -infektion (z. B. Bindehautentzündung)?',
        'Sind Ihnen Allergien gegen Wimpern- oder Kosmetikprodukte bekannt?',
        'Hatten Sie kürzlich eine Augen-OP oder -behandlung?',
        'Sind Ihre Wimpern aktuell stark geschwächt oder sehr dünn?'
      ]
    },
    haende: {
      name: 'Hand & Nagelpflege',
      questions: [
        'Haben Sie akute Hautinfektionen, Nagelpilz oder offene Wunden an Händen oder Nägeln?',
        'Sind Ihnen Allergien gegen Nagellack- oder Gel-Inhaltsstoffe bekannt?',
        'Ist Ihre Nagelhaut aktuell verletzt oder frisch behandelt?'
      ]
    },
    fuesse: {
      name: 'Fußpflege',
      questions: [
        'Haben Sie Diabetes mellitus?',
        'Liegen offene Wunden oder akute Pilzinfektionen an den Füßen vor?',
        'Sind Ihnen Durchblutungsstörungen in Beinen oder Füßen bekannt?'
      ]
    }
  };

  const overlay = document.getElementById('finderOverlay');
  if (!overlay) return;
  const modal = overlay.querySelector('.finder-modal');
  const body = document.getElementById('finderBody');
  const progressFill = document.getElementById('finderProgressFill');
  const backBtn = document.getElementById('finderBack');
  const closeBtn = document.getElementById('finderClose');
  const triggers = document.querySelectorAll('.js-open-suitability');
  if (!triggers.length) return;

  let current = null;
  let answers = {};
  let lastFocused = null;

  function renderQuestions() {
    backBtn.hidden = true;
    progressFill.style.width = '35%';
    const allAnswered = current.questions.every((_, i) => answers[i] !== undefined);
    body.innerHTML =
      '<p class="finder-step-label">Eignungscheck</p>' +
      '<h3>Passt ' + current.name + ' zu Ihnen?</h3>' +
      '<p class="sub" style="margin:0 0 1.3rem;font-size:0.92rem;">Beantworten Sie kurz diese Fragen — so können wir uns optimal auf Ihren Termin vorbereiten. Das ersetzt kein Beratungsgespräch, hilft uns aber, Sie gezielt zu beraten.</p>' +
      '<div class="suitability-list">' +
      current.questions.map((q, i) =>
        '<div class="suitability-item">' +
          '<p>' + q + '</p>' +
          '<div class="suitability-toggle" data-idx="' + i + '">' +
            '<button type="button" class="' + (answers[i] === true ? 'active' : '') + '" data-val="yes">Ja</button>' +
            '<button type="button" class="' + (answers[i] === false ? 'active' : '') + '" data-val="no">Nein</button>' +
          '</div>' +
        '</div>'
      ).join('') +
      '</div>' +
      '<button type="button" class="btn btn-primary" id="suitabilitySubmit" style="margin-top:1.5rem;width:100%;justify-content:center;"' + (allAnswered ? '' : ' disabled') + '>Auswertung ansehen</button>';

    body.querySelectorAll('.suitability-toggle').forEach((toggle) => {
      const idx = Number(toggle.getAttribute('data-idx'));
      toggle.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          answers[idx] = btn.getAttribute('data-val') === 'yes';
          renderQuestions();
        });
      });
    });
    const submitBtn = document.getElementById('suitabilitySubmit');
    if (submitBtn) submitBtn.addEventListener('click', renderResult);
  }

  function renderResult() {
    progressFill.style.width = '100%';
    const flagged = current.questions.filter((_, i) => answers[i] === true);
    const positive = flagged.length === 0;
    body.innerHTML =
      '<div class="finder-result">' +
      '<p class="finder-eyebrow">Ihr Eignungscheck</p>' +
      '<h3>' + (positive ? 'Nach Ihren Angaben spricht nichts dagegen' : 'Das besprechen wir am besten persönlich') + '</h3>' +
      '<p class="finder-result-sub">' + (positive
        ? 'Schön — nach Ihren Angaben steht ' + current.name + ' nichts im Wege. Wir freuen uns, Sie bald bei uns begrüßen zu dürfen.'
        : 'Bei ' + flagged.length + ' ' + (flagged.length === 1 ? 'Ihrer Angaben' : 'Ihrer Angaben') + ' schauen wir am besten gemeinsam genauer hin, damit ' + current.name + ' sicher und passend für Sie ist.') + '</p>' +
      (positive ? '' :
        '<dl class="finder-strategy">' +
          flagged.map((q) => '<dt>Bitte ansprechen</dt><dd>' + q + '</dd>').join('') +
        '</dl>'
      ) +
      '<p class="finder-booking-label">' + (positive ? 'So können Sie direkt buchen' : 'So geht es weiter') + '</p>' +
      '<div class="finder-result-actions">' +
      (positive
        ? (document.getElementById('preise')
            ? '<a href="#preise" class="btn btn-primary" id="suitabilityChoose">Behandlung wählen &amp; buchen</a>'
            : '<a href="https://www.studiobookr.com/beauty-lounge-66137" target="_blank" rel="noopener" class="btn btn-primary">Jetzt online buchen</a>') +
          '<a href="tel:+4921314506806" class="btn btn-ghost">Jetzt anrufen</a>'
        : '<a href="tel:+4921314506806" class="btn btn-primary">Kostenloses Beratungsgespräch anrufen</a>' +
          '<a href="https://www.studiobookr.com/beauty-lounge-66137" target="_blank" rel="noopener" class="btn btn-ghost">Trotzdem online buchen</a>'
      ) +
      '</div>' +
      '<button type="button" class="finder-restart" id="suitabilityRestart">Nochmal ausfüllen</button>' +
      '</div>';
    const choose = document.getElementById('suitabilityChoose');
    if (choose) choose.addEventListener('click', () => finderSheet.close());
    document.getElementById('suitabilityRestart').addEventListener('click', () => {
      answers = {};
      renderQuestions();
    });
  }

  function onKeydown(e) {
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Tab') {
      const focusable = Array.from(modal.querySelectorAll('button, a[href], input, summary, [tabindex]:not([tabindex="-1"])'))
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }
  }

  function open(treatmentKey, trigger) {
    current = SUITABILITY_DATA[treatmentKey];
    if (!current) return;
    answers = {};
    lastFocused = document.activeElement;
    renderQuestions();
    finderSheet.open(trigger);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeydown);
  }

  function close() {
    finderSheet.close();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKeydown);
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  triggers.forEach((btn) => {
    btn.addEventListener('click', () => open(btn.getAttribute('data-treatment'), btn));
  });
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
})();

// "Ihr Besuch" am Handy als laufendes Banner: die drei Schritte wechseln automatisch (alle ~4 s),
// der aktive Schritt ist hervorgehoben, darunter zeigen Punkte den Fortschritt. Wischen bleibt
// möglich und stoppt den Automatik-Lauf; bei "reduzierter Bewegung" gibt es keinen Autolauf.
(function () {
  const steps = document.querySelector('.steps');
  if (!steps) return;
  const cards = Array.from(steps.querySelectorAll('.step'));
  if (cards.length < 2) return;
  const mq = window.matchMedia('(max-width: 760px)');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const INTERVAL = 4200;

  const dots = document.createElement('div');
  dots.className = 'steps-dots';
  dots.setAttribute('aria-hidden', 'true');
  cards.forEach(() => { dots.appendChild(document.createElement('span')); });
  steps.insertAdjacentElement('afterend', dots);

  let active = 0, timer = null, inView = false, userTouched = false;

  function setActive(i) {
    active = i;
    cards.forEach((c, k) => c.classList.toggle('is-active', k === i));
    Array.from(dots.children).forEach((d, k) => d.classList.toggle('on', k === i));
  }
  function goTo(i) {
    const c = cards[i];
    steps.scrollTo({ left: c.offsetLeft - (steps.clientWidth - c.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
    setActive(i);
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  function start() {
    stop();
    if (reduce || userTouched || !mq.matches || !inView) return;
    timer = setInterval(() => goTo((active + 1) % cards.length), INTERVAL);
  }

  // aktiven Schritt beim Wischen nachführen
  let raf = 0;
  steps.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const mid = steps.scrollLeft + steps.clientWidth / 2;
      let best = 0, bestD = Infinity;
      cards.forEach((c, k) => {
        const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
        if (d < bestD) { bestD = d; best = k; }
      });
      if (best !== active) setActive(best);
    });
  }, { passive: true });
  ['touchstart', 'pointerdown', 'wheel'].forEach((ev) => {
    steps.addEventListener(ev, () => { userTouched = true; stop(); }, { passive: true });
  });

  new IntersectionObserver((entries) => {
    inView = entries[0].isIntersecting;
    inView ? start() : stop();
  }, { threshold: 0.4 }).observe(steps);
  mq.addEventListener('change', () => { setActive(0); steps.scrollLeft = 0; start(); });
  setActive(0);
})();
