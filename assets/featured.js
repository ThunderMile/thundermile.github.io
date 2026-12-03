(() => {
  const card = document.querySelector(".featured-card");
  const controls = card.querySelector(".feature-controls");
  const selectors = [...controls.querySelectorAll("[data-project]")];
  const toggle = controls.querySelector("#rotate-work");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let index = 0;
  let rotating = !reducedMotion.matches;
  let inView = false;
  let hovered = false;
  let timer;

  function show(next) {
    index = next;
    selectors.forEach((button, i) => {
      document.getElementById(button.dataset.project).hidden = i !== index;
      button.setAttribute("aria-pressed", String(i === index));
    });
  }

  function schedule() {
    clearTimeout(timer);
    const label = rotating ? "Pause project rotation" : "Play project rotation";
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    toggle.firstElementChild.textContent = rotating ? "Ⅱ" : "▶";
    if (!rotating || !inView || hovered || document.hidden) return;
    timer = setTimeout(() => {
      show((index + 1) % selectors.length);
      schedule();
    }, 8000);
  }

  selectors.forEach((button, i) => button.addEventListener("click", () => {
    rotating = false;
    show(i);
    schedule();
  }));
  toggle.addEventListener("click", () => { rotating = !rotating; schedule(); });
  card.addEventListener("focusin", event => {
    if (event.target === toggle) return;
    rotating = false;
    schedule();
  });
  card.addEventListener("pointerenter", event => {
    hovered = event.pointerType === "mouse";
    schedule();
  });
  card.addEventListener("pointerleave", () => { hovered = false; schedule(); });
  document.addEventListener("visibilitychange", schedule);
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) rotating = false;
    schedule();
  });
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    schedule();
  }, {threshold: 0.15}).observe(card);
  controls.hidden = false;
  schedule();
})();
