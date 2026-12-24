const QUESTIONS = [
  {
    question: "When is my next assignment due?",
    answer: "Assignment 3 for CS 240 is due Friday, January 15 at 11:59 pm.",
    file: "assignment-3.pdf",
    location: "School, page 1",
    context: "Hash tables and collision handling.",
    highlight: "Due Friday, January 15 at 11:59 pm.",
    card: 2,
  },
  {
    question: "Can I get a llama?",
    answer: "No. Your lease rules out farm animals, and names llamas.",
    file: "lease.pdf",
    location: "Home, page 9",
    context: "Pets are limited to two cats or one dog.",
    highlight: "No farm animals, including llamas.",
    card: 6,
  },
  {
    question: "How much was the hydro bill?",
    answer: "$84.20, and it is due January 4.",
    file: "hydro-bill.pdf",
    location: "Finance, page 1",
    context: "Billing period: November 1 to 30.",
    highlight: "Total due: $84.20 by January 4.",
    card: 4,
  },
];

const PRIVACY_FACTS = {
  key: [
    "Works with a key from your own account.",
    "File names and short excerpts go to your AI provider. Drafts send longer ones.",
    "Fast, even on an older Mac.",
  ],
  local: [
    "Needs Ollama and a downloaded model.",
    "File text is not sent to an AI service.",
    "Slower, and depends on your Mac's memory.",
  ],
};

const CARD_COUNT = 9;

function setUpQuestions() {
  const questionText = find("#q");
  const answerText = find("#a");
  const source = find("#src");
  const cardRow = find("#flick");
  cardRow.innerHTML = "<i></i>".repeat(CARD_COUNT);
  const cards = findAll("i", cardRow);
  let currentRun = 0;

  function showResult(item) {
    questionText.textContent = item.question;
    answerText.textContent = item.answer;
    find("#sn").textContent = item.file;
    find("#sf").textContent = item.location;
    find("#s0").textContent = item.context;
    find("#sm").textContent = item.highlight;
  }

  function markCard(index, className) {
    cards.forEach((card, i) => (card.className = i === index ? className : ""));
  }

  async function ask(item) {
    const run = ++currentRun;
    const isCurrent = () => run === currentRun;
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", QUESTIONS[i] === item));

    if (prefersLessMotion) {
      showResult(item);
      markCard(item.card, "hit");
      return;
    }

    source.classList.add("off");
    questionText.textContent = "";
    answerText.textContent = "";
    answerText.classList.remove("caret");
    markCard(-1, "");

    await typeText(questionText, item.question, 28, isCurrent);
    if (!isCurrent()) return;
    await wait(250);

    for (let step = 0; step <= CARD_COUNT + item.card; step++) {
      if (!isCurrent()) return;
      markCard(step % CARD_COUNT, "on");
      await wait(70);
    }
    if (!isCurrent()) return;
    markCard(item.card, "hit");
    await wait(250);

    await typeText(answerText, item.answer, 16, isCurrent);
    if (!isCurrent()) return;
    showResult(item);
    source.classList.remove("off");
  }

  const buttons = QUESTIONS.map((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.question;
    button.addEventListener("click", () => ask(item));
    return button;
  });
  find(".qs").append(...buttons);

  showResult(QUESTIONS[0]);
  buttons[0].setAttribute("aria-pressed", "true");
  whenVisible(find(".window"), () => ask(QUESTIONS[0]));
}

function setUpUndo() {
  const button = find("#undo");
  let isUndone = false;

  button.addEventListener("click", () => {
    isUndone = !isUndone;
    find("#big").classList.toggle("out", isUndone);
    button.textContent = isUndone ? "Redo" : "Undo";
    find("#ustate").textContent = isUndone ? "roadmap.docx is back in Dump" : "roadmap.docx is in Finance";
  });
}

function setUpDraft() {
  if (prefersLessMotion) return;

  const section = find("#draft");
  const page = find(".doc");
  const sources = findAll(".srcs div");
  const parts = [
    { element: find("#dt"), source: 2, speed: 24 },
    { element: find("#d1"), source: 0, speed: 13 },
    { element: find("#dh"), source: 1, speed: 24 },
    { element: find("#d2"), source: 1, speed: 13 },
  ].map((part) => ({ ...part, text: part.element.textContent }));

  page.style.minHeight = `${page.offsetHeight}px`;
  section.classList.add("wait");
  parts.forEach(({ element }) => (element.textContent = "\u00a0"));

  async function writeDraft() {
    section.classList.remove("wait");
    await wait(600);
    for (const part of parts) {
      sources.forEach((source, i) => source.classList.toggle("used", i === part.source));
      await typeText(part.element, part.text, part.speed);
      await wait(200);
    }
    sources.forEach((source) => source.classList.remove("used"));
  }
  whenVisible(page, writeDraft, 0.25);
}

function setUpPrivacySwitch() {
  const buttons = findAll(".seg button");

  function choose(mode) {
    find("#route").dataset.m = mode;
    buttons.forEach((button) => button.setAttribute("aria-pressed", button.dataset.m === mode));
    const items = PRIVACY_FACTS[mode].map((fact) => {
      const item = document.createElement("li");
      item.textContent = fact;
      return item;
    });
    find("#facts").replaceChildren(...items);
  }

  buttons.forEach((button) => button.addEventListener("click", () => choose(button.dataset.m)));
  choose("key");
}

setUpQuestions();
setUpUndo();
setUpDraft();
setUpPrivacySwitch();
