// Animations du site : apparition au défilement et barres de poids.
// Sans JavaScript, ou si le système demande moins d'animations, tout reste visible tel quel.
(() => {
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Groupes animés ensemble ; chaque élément d'un groupe arrive un peu après le précédent.
  const groups = [
    '.section-head > *',
    '.split-text > *',
    '.split figure',
    '.features > .feature',
    '.downloads > .download',
    '.download-note',
    '.faq > details',
    '.compare',
    '.release',
    '.prose > *',
  ];
  const targets = [];
  for (const selector of groups) {
    const parents = new Map();
    for (const el of document.querySelectorAll(selector)) {
      if (el.closest('.hero')) continue;
      const i = parents.get(el.parentElement) ?? 0;
      parents.set(el.parentElement, i + 1);
      el.style.setProperty('--d', `${Math.min(i, 6) * 70}ms`);
      targets.push(el);
    }
  }

  const weight = document.querySelector('.weight');
  const show = (el) => {
    el.classList.add('in');
    if (el === weight) countUp(el.querySelector('.bar:not(.new) b'));
  };

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        show(e.target);
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
  );

  for (const el of [...targets, weight].filter(Boolean)) {
    el.classList.add('reveal');
    io.observe(el);
  }

  // 0 → 199 Mo pendant que la barre d'Explore 1.6 se remplit.
  function countUp(label) {
    if (!label) return;
    const end = parseInt(label.textContent, 10);
    const unit = label.textContent.replace(/^[\d\s]+/, '');
    const start = performance.now();
    const duration = 1600;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      label.textContent = `${Math.round(end * eased)} ${unit}`;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
})();
