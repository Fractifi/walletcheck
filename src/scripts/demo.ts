// The example result's short loading view (src/pages/demo.astro). The steps are written in the page,
// so this script names no explorer and makes no request: it only moves from one step to the next,
// then shows the result. With reduced motion, the result shows at once.
const load = document.getElementById("kc-load");
const result = document.getElementById("kc-result");
const steps = document.getElementById("kc-steps");
const bar = document.getElementById("kc-bar");

const step = (n: number) => {
  if (!steps) return;
  Array.from(steps.children).forEach((li, i) => (li.className = i < n ? "done" : i === n ? "on" : ""));
  if (bar) bar.style.width = `${Math.round(((n + 1) / steps.children.length) * 100)}%`;
};
const show = () => {
  if (!load || !result) return;
  load.hidden = true;
  result.hidden = false;
  result.focus({ preventScroll: true });
};

if (load && result) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) show();
  else {
    step(1);
    setTimeout(() => step(2), 900);
    setTimeout(show, 1400);
  }
}
