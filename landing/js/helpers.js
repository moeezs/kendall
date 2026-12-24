const find = (selector, parent = document) => parent.querySelector(selector);
const findAll = (selector, parent = document) => [...parent.querySelectorAll(selector)];

const prefersLessMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, prefersLessMotion ? 0 : ms));

function whenVisible(element, action, threshold = 0.4) {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      action();
    },
    { threshold },
  );
  observer.observe(element);
}

async function typeText(element, text, msPerLetter, shouldContinue = () => true) {
  if (prefersLessMotion) {
    element.textContent = text;
    return;
  }
  element.classList.add("caret");
  for (let length = 1; length <= text.length; length++) {
    if (!shouldContinue()) return;
    element.textContent = text.slice(0, length);
    await wait(msPerLetter);
  }
  element.classList.remove("caret");
}
