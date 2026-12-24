const stage = find("#stage");
const cabinet = find("#cab");
const face = find(".face", cabinet);
const bubble = find("#bubble");
const pokeButton = find("#poke");
const pauseButton = find("#pause");
const papers = findAll(".paper", stage);

const FILED_SIZE = 0.46;
const DRAG_THRESHOLD = 6;

const waitingPapers = [];
let isWorking = false;
let isAutomatic = !prefersLessMotion;
let isOnScreen = true;
let hasShownDragHint = false;

function centerOf(element) {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function say(text) {
  bubble.textContent = text;
  bubble.classList.remove("pop");
  void bubble.offsetWidth; // Restarts the pop animation.
  bubble.classList.add("pop");
}

function lookAt({ x, y }) {
  for (const eye of findAll(".eye", cabinet)) {
    const center = centerOf(eye);
    const angle = Math.atan2(y - center.y, x - center.x);
    eye.firstChild.style.transform = `translate(${Math.cos(angle) * 9}px, ${Math.sin(angle) * 11}px)`;
  }
}

function papersLeft() {
  return papers.filter((paper) => !paper.dataset.done && getComputedStyle(paper).display !== "none");
}

function updateControls() {
  const hasPapers = papersLeft().length > 0;
  stage.classList.toggle("done", !hasPapers);
  pauseButton.classList.toggle("off", !isAutomatic);
  pauseButton.setAttribute("aria-label", isAutomatic ? "Pause animation" : "Play animation");
  pokeButton.setAttribute("aria-label", hasPapers ? "Poke Kendall" : "Throw the papers back out");
}

async function flyIntoDrawer(paper, drawer) {
  const paperCenter = centerOf(paper);
  const drawerBox = drawer.getBoundingClientRect();
  const distanceX = drawerBox.left + drawerBox.width / 2 - paperCenter.x;
  const distanceY = drawerBox.top - paperCenter.y;

  const start = getComputedStyle(paper).transform;
  const paperScale = parseFloat(getComputedStyle(paper).scale) || 1;
  paper.style.transformOrigin = "50% 50%";

  // Phones show smaller papers, so changing the origin moves them. This moves them back.
  if (paperScale !== 1) {
    const shifted = centerOf(paper);
    paper.style.translate = `${paperCenter.x - shifted.x}px ${paperCenter.y - shifted.y}px`;
  }

  const move = (x, y, rotation, scale) =>
    `translate(${x / paperScale}px, ${y / paperScale}px) rotate(${rotation}deg) scale(${scale})`;
  const halfway = move(distanceX * 0.45, distanceY * 0.45 - 90, distanceX > 0 ? 18 : -18, 1);
  const aboveDrawer = move(distanceX, distanceY - 46, 0, FILED_SIZE / paperScale);
  const insideDrawer = move(distanceX, distanceY + 66, 0, FILED_SIZE / paperScale);

  await paper.animate([{ transform: start }, { transform: halfway, offset: 0.5 }, { transform: aboveDrawer }], {
    duration: 760,
    easing: "cubic-bezier(.45,.05,.3,1)",
    fill: "forwards",
  }).finished;
  paper.style.zIndex = 3;
  await paper.animate([{ transform: aboveDrawer }, { transform: insideDrawer }], {
    duration: 260,
    easing: "ease-in",
    fill: "forwards",
  }).finished;
}

async function filePaper(paper) {
  const drawer = find(`.dr[data-f="${paper.dataset.f}"]`, cabinet);
  paper.dataset.done = "1";
  paper.classList.add("fly");
  lookAt(centerOf(paper));
  say(paper.dataset.say);
  await wait(420);

  drawer.classList.add("open");
  lookAt(centerOf(drawer));
  if (!prefersLessMotion) await flyIntoDrawer(paper, drawer);

  paper.classList.add("gone");
  drawer.classList.remove("open");
  face.classList.add("happy");
  await wait(460);
  face.classList.remove("happy");
}

function nextPaper() {
  if (waitingPapers.length > 0) return waitingPapers.shift();
  return isAutomatic && isOnScreen ? papersLeft()[0] : undefined;
}

async function showDragHint() {
  const filedCount = papers.length - papersLeft().length;
  if (hasShownDragHint || !isAutomatic || waitingPapers.length > 0 || filedCount !== 2) return;
  hasShownDragHint = true;
  say("Or drag me one.");
  await wait(1300);
}

async function filePapers() {
  if (isWorking) return;
  isWorking = true;
  for (let paper = nextPaper(); paper; paper = nextPaper()) {
    if (paper.dataset.done) continue;
    await filePaper(paper);
    updateControls();
    if (papersLeft().length === 0) {
      say("Done. Poke me for more.");
    } else {
      await wait(380);
      await showDragHint();
    }
  }
  isWorking = false;
  updateControls();
}

function requestFiling(paper) {
  waitingPapers.push(paper);
  filePapers();
}

function throwPapersBack() {
  papers.forEach((paper, i) => {
    paper.getAnimations().forEach((animation) => animation.cancel());
    delete paper.dataset.done;
    paper.classList.remove("gone", "fly");
    paper.style.cssText = paper.dataset.home;
    if (prefersLessMotion) return;
    paper.animate(
      [
        { translate: "0 -700px", rotate: "40deg" },
        { translate: "0 0", rotate: "0deg" },
      ],
      { duration: 620, delay: i * 70, easing: "cubic-bezier(.3,1.3,.5,1)", fill: "backwards" },
    );
  });
  say("Oh, come on.");
}

function isOverCabinet({ clientX, clientY }) {
  const box = cabinet.getBoundingClientRect();
  return clientX > box.left - 30 && clientX < box.right + 30 && clientY > box.top - 50 && clientY < box.bottom + 20;
}

function makeDraggable(paper) {
  let drag = null;

  paper.addEventListener("pointerdown", (event) => {
    if (paper.dataset.done) return;
    drag = {
      startX: event.clientX,
      startY: event.clientY,
      left: paper.offsetLeft,
      top: paper.offsetTop,
      hasMoved: false,
    };
    paper.setPointerCapture(event.pointerId);
    paper.classList.add("held");
  });

  paper.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const x = event.clientX - drag.startX;
    const y = event.clientY - drag.startY;
    if (Math.hypot(x, y) > DRAG_THRESHOLD) drag.hasMoved = true;
    if (!drag.hasMoved || paper.dataset.done) return;
    paper.style.left = `${drag.left + x}px`;
    paper.style.top = `${drag.top + y}px`;
    lookAt({ x: event.clientX, y: event.clientY });
    face.classList.add("happy");
  });

  function drop(event) {
    if (!drag) return;
    const { hasMoved } = drag;
    drag = null;
    paper.classList.remove("held");
    face.classList.remove("happy");
    paper.dataset.dragged = hasMoved ? "1" : "";
    if (!hasMoved || paper.dataset.done) return;
    if (isOverCabinet(event)) requestFiling(paper);
    else say("Bit closer.");
  }
  paper.addEventListener("pointerup", drop);
  paper.addEventListener("pointercancel", drop);

  // Browsers also send a click after a drag, which must not file the paper.
  paper.addEventListener("click", () => {
    const wasDragged = Boolean(paper.dataset.dragged);
    paper.dataset.dragged = "";
    if (!wasDragged && !paper.dataset.done) requestFiling(paper);
  });
}

function blink() {
  if (!isOnScreen) return;
  face.classList.add("blink");
  setTimeout(() => face.classList.remove("blink"), 130);
}

for (const paper of papers) {
  paper.type = "button";
  paper.dataset.home = paper.getAttribute("style");
  paper.setAttribute("aria-label", `File ${find("em", paper).textContent}`);
  makeDraggable(paper);
}

pokeButton.addEventListener("click", async () => {
  if (isWorking) return say("I'm working here.");
  if (papersLeft().length > 0) return say("Hey.");

  isWorking = true;
  throwPapersBack();
  isAutomatic = !prefersLessMotion;
  updateControls();
  await wait(1500);
  isWorking = false;
  filePapers();
});

pauseButton.addEventListener("click", () => {
  isAutomatic = !isAutomatic;
  updateControls();
  filePapers();
});

stage.closest(".hero").addEventListener("pointermove", (event) => {
  if (!isWorking && event.pointerType === "mouse") lookAt({ x: event.clientX, y: event.clientY });
});

new IntersectionObserver(([entry]) => {
  isOnScreen = entry.isIntersecting;
  if (isOnScreen && isAutomatic) filePapers();
}).observe(stage);

if (!prefersLessMotion) setInterval(blink, 3700);
updateControls();
