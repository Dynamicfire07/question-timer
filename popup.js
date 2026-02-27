"use strict";

const STORAGE_KEY = "questionTimerState";
const TICK_INTERVAL_MS = 200;

let state = createDefaultState();
let commandShortcuts = {};
let toastTimeout = null;
let lastListToken = "";

const elements = {};

document.addEventListener("DOMContentLoaded", init);

function createDefaultState() {
  return {
    version: 1,
    sessionStartedAt: null,
    nextQuestionNumber: 1,
    currentQuestionId: null,
    questions: [],
    updatedAt: Date.now()
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") {
    return createDefaultState();
  }
  const questions = Array.isArray(raw.questions)
    ? raw.questions.map((q, index) => ({
        id: typeof q?.id === "string" ? q.id : `q-${index + 1}`,
        order: Number.isFinite(q?.order) ? q.order : index + 1,
        label:
          typeof q?.label === "string" && q.label.trim() ? q.label : `Question ${index + 1}`,
        elapsedMs: Number.isFinite(q?.elapsedMs) ? Math.max(0, q.elapsedMs) : 0,
        startedAt: Number.isFinite(q?.startedAt) ? q.startedAt : null,
        createdAt: Number.isFinite(q?.createdAt) ? q.createdAt : null,
        stoppedAt: Number.isFinite(q?.stoppedAt) ? q.stoppedAt : null,
        status: ["running", "paused", "stopped"].includes(q?.status) ? q.status : "stopped"
      }))
    : [];

  return {
    version: 1,
    sessionStartedAt: Number.isFinite(raw.sessionStartedAt) ? raw.sessionStartedAt : null,
    nextQuestionNumber: Number.isFinite(raw.nextQuestionNumber)
      ? Math.max(1, Math.floor(raw.nextQuestionNumber))
      : questions.length + 1,
    currentQuestionId:
      typeof raw.currentQuestionId === "string" && questions.some((q) => q.id === raw.currentQuestionId)
        ? raw.currentQuestionId
        : null,
    questions,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now()
  };
}

async function init() {
  cacheElements();
  bindEvents();
  await Promise.all([refreshState(), loadShortcuts()]);
  render();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes[STORAGE_KEY]) {
      return;
    }
    state = normalizeState(changes[STORAGE_KEY].newValue);
    render();
  });

  window.setInterval(() => {
    render();
  }, TICK_INTERVAL_MS);
}

function cacheElements() {
  elements.sessionStatus = document.getElementById("sessionStatus");
  elements.totalTime = document.getElementById("totalTime");
  elements.questionCount = document.getElementById("questionCount");
  elements.currentLabel = document.getElementById("currentLabel");
  elements.currentTimer = document.getElementById("currentTimer");
  elements.currentStateLine = document.getElementById("currentStateLine");
  elements.startNextBtn = document.getElementById("startNextBtn");
  elements.stopBtn = document.getElementById("stopBtn");
  elements.pauseResumeBtn = document.getElementById("pauseResumeBtn");
  elements.resetBtn = document.getElementById("resetBtn");
  elements.exportPdfBtn = document.getElementById("exportPdfBtn");
  elements.clearSessionBtn = document.getElementById("clearSessionBtn");
  elements.questionsEmpty = document.getElementById("questionsEmpty");
  elements.questionsList = document.getElementById("questionsList");
  elements.shortcutList = document.getElementById("shortcutList");
  elements.toast = document.getElementById("toast");
}

function bindEvents() {
  elements.startNextBtn.addEventListener("click", () => mutateState("START_NEXT"));
  elements.stopBtn.addEventListener("click", () => mutateState("STOP_CURRENT"));
  elements.pauseResumeBtn.addEventListener("click", () => {
    const current = getCurrentQuestion(state);
    if (!current) {
      return;
    }
    if (current.status === "running") {
      mutateState("PAUSE_CURRENT");
      return;
    }
    if (current.status === "paused") {
      mutateState("RESUME_CURRENT");
    }
  });
  elements.resetBtn.addEventListener("click", () => mutateState("RESET_CURRENT"));
  elements.clearSessionBtn.addEventListener("click", async () => {
    if (!state.questions.length) {
      return;
    }
    const confirmed = window.confirm("Clear the entire session and all question times?");
    if (!confirmed) {
      return;
    }
    await mutateState("CLEAR_SESSION");
  });
  elements.exportPdfBtn.addEventListener("click", exportPdfReport);
}

async function refreshState() {
  const response = await sendMessage({ type: "GET_STATE" });
  state = normalizeState(response.state);
}

async function mutateState(type, extra = {}) {
  try {
    const response = await sendMessage({ type, ...extra });
    state = normalizeState(response.state);
    render();
  } catch (error) {
    showToast(error.message || "Action failed.", true);
  }
}

function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error || "Unknown extension error"));
        return;
      }
      resolve(response);
    });
  });
}

function getCurrentQuestion(currentState) {
  if (!currentState.currentQuestionId) {
    return null;
  }
  return currentState.questions.find((q) => q.id === currentState.currentQuestionId) || null;
}

function computeElapsedMs(question, now) {
  if (!question) {
    return 0;
  }
  if (question.status !== "running" || !Number.isFinite(question.startedAt)) {
    return question.elapsedMs;
  }
  return question.elapsedMs + Math.max(0, now - question.startedAt);
}

function formatDuration(ms, { tenths = false } = {}) {
  const safeMs = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);

  if (!tenths) {
    return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
  }

  const tenthsDigit = Math.floor((safeMs % 1000) / 100);
  return `${String(minutes + hours * 60).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenthsDigit}`;
}

function formatStatus(status) {
  switch (status) {
    case "running":
      return "Running";
    case "paused":
      return "Paused";
    case "stopped":
      return "Stopped";
    default:
      return "Idle";
  }
}

function render() {
  const now = Date.now();
  const questions = state.questions || [];
  const current = getCurrentQuestion(state);
  const totalMs = questions.reduce((sum, question) => sum + computeElapsedMs(question, now), 0);

  elements.totalTime.textContent = formatDuration(totalMs);
  elements.questionCount.textContent = String(questions.length);

  renderSessionStatus(current, questions.length);
  renderCurrentSection(current, now);
  renderQuestionList(questions);
  updateQuestionTimeCells(questions, now);
  renderButtons(current, questions.length);
}

function renderSessionStatus(current, questionCount) {
  const el = elements.sessionStatus;
  el.className = "status-pill";

  if (!questionCount) {
    el.textContent = "Idle";
    el.classList.add("idle");
    return;
  }

  if (!current) {
    el.textContent = "Stopped";
    el.classList.add("stopped");
    return;
  }

  el.textContent = formatStatus(current.status);
  el.classList.add(current.status === "running" ? "running" : current.status === "paused" ? "paused" : "stopped");
}

function renderCurrentSection(current, now) {
  if (!current) {
    const nextLabel = `Question ${Math.max(1, state.nextQuestionNumber || 1)}`;
    elements.currentLabel.textContent = "No active question";
    elements.currentTimer.textContent = "00:00.0";
    elements.currentStateLine.textContent = `Next start will create ${nextLabel}.`;
    return;
  }

  elements.currentLabel.textContent = current.label;
  elements.currentTimer.textContent = formatDuration(computeElapsedMs(current, now), { tenths: true });

  if (current.status === "running") {
    elements.currentStateLine.textContent = "Timing is live. Use Pause for breaks or Stop to finish this question.";
  } else if (current.status === "paused") {
    elements.currentStateLine.textContent = "Paused. Resume when you continue this question, or Stop to finalize it.";
  } else {
    elements.currentStateLine.textContent = "Stopped.";
  }
}

function renderButtons(current, questionCount) {
  elements.stopBtn.disabled = !current;
  elements.pauseResumeBtn.disabled = !current || !["running", "paused"].includes(current.status);
  elements.pauseResumeBtn.textContent = current?.status === "paused" ? "Resume" : "Pause";
  elements.resetBtn.disabled = !questionCount;
  elements.exportPdfBtn.disabled = !questionCount;
  elements.clearSessionBtn.disabled = !questionCount;
}

function renderQuestionList(questions) {
  if (!questions.length) {
    elements.questionsEmpty.classList.remove("hidden");
    elements.questionsList.textContent = "";
    lastListToken = "";
    return;
  }

  elements.questionsEmpty.classList.add("hidden");

  const nextToken = questions
    .map((q) => `${q.id}|${q.order}|${q.label}|${q.status}`)
    .join("||");

  if (nextToken === lastListToken) {
    return;
  }

  lastListToken = nextToken;
  elements.questionsList.textContent = "";

  for (const question of questions) {
    const row = document.createElement("div");
    row.className = "question-row";
    row.setAttribute("role", "listitem");

    const indexEl = document.createElement("div");
    indexEl.className = "question-index";
    indexEl.textContent = `Q${question.order}`;

    const main = document.createElement("div");
    main.className = "question-main";

    const label = document.createElement("input");
    label.className = "question-label-input";
    label.type = "text";
    label.value = question.label;
    label.maxLength = 80;
    label.setAttribute("aria-label", `Label for question ${question.order}`);
    label.dataset.questionId = question.id;
    label.addEventListener("change", onQuestionLabelChange);
    label.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        label.blur();
      }
    });

    const meta = document.createElement("p");
    meta.className = "question-meta";
    meta.textContent = formatStatus(question.status);

    main.appendChild(label);
    main.appendChild(meta);

    const time = document.createElement("div");
    time.className = "question-time";
    time.dataset.questionId = question.id;
    time.textContent = formatDuration(question.elapsedMs);

    row.appendChild(indexEl);
    row.appendChild(main);
    row.appendChild(time);
    elements.questionsList.appendChild(row);
  }
}

function updateQuestionTimeCells(questions, now) {
  const elapsedById = new Map();
  for (const question of questions) {
    elapsedById.set(question.id, computeElapsedMs(question, now));
  }

  const nodes = elements.questionsList.querySelectorAll(".question-time");
  for (const node of nodes) {
    const questionId = node.dataset.questionId;
    if (!questionId || !elapsedById.has(questionId)) {
      continue;
    }
    node.textContent = formatDuration(elapsedById.get(questionId));
  }
}

async function onQuestionLabelChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) {
    return;
  }

  const questionId = input.dataset.questionId;
  if (!questionId) {
    return;
  }

  const nextLabel = input.value.trim();
  await mutateState("UPDATE_QUESTION_LABEL", { questionId, label: nextLabel });
}

async function loadShortcuts() {
  if (!chrome.commands?.getAll) {
    renderShortcutList();
    return;
  }

  const commands = await new Promise((resolve) => {
    chrome.commands.getAll((list) => resolve(list || []));
  });

  commandShortcuts = {};
  for (const command of commands) {
    if (!command?.name || command.name.startsWith("_")) {
      continue;
    }
    commandShortcuts[command.name] = command.shortcut || "Unassigned";
  }

  renderShortcutList();
}

function renderShortcutList() {
  const rows = [
    ["Start next question", commandShortcuts["start-next-question"] || "Ctrl+Shift+1"],
    ["Stop current question", commandShortcuts["stop-current-question"] || "Ctrl+Shift+2"],
    ["Reset current / recent", commandShortcuts["reset-current-question"] || "Ctrl+Shift+3"]
  ];

  elements.shortcutList.textContent = "";
  for (const [labelText, valueText] of rows) {
    const row = document.createElement("div");
    row.className = "shortcut-row";

    const label = document.createElement("span");
    label.className = "label";
    label.textContent = labelText;

    const value = document.createElement("span");
    value.className = "value";
    value.textContent = valueText;

    row.appendChild(label);
    row.appendChild(value);
    elements.shortcutList.appendChild(row);
  }
}

function showToast(message, isError = false) {
  if (!elements.toast) {
    return;
  }

  elements.toast.textContent = message;
  elements.toast.className = isError ? "toast error" : "toast";

  if (toastTimeout) {
    window.clearTimeout(toastTimeout);
  }
  toastTimeout = window.setTimeout(() => {
    elements.toast.textContent = "";
    elements.toast.className = "toast";
  }, 2200);
}

async function exportPdfReport() {
  try {
    const questions = state.questions || [];
    if (!questions.length) {
      showToast("No questions to export.", true);
      return;
    }

    if (!window.jspdf?.jsPDF) {
      throw new Error("PDF library not loaded.");
    }

    const now = Date.now();
    const totalMs = questions.reduce((sum, question) => sum + computeElapsedMs(question, now), 0);
    const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });

    const page = { width: 595.28, height: 841.89, left: 42, right: 42, top: 42, bottom: 42 };
    let y = page.top;

    const drawHeader = (pageIndex) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("Question Timing Report", page.left, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(90, 90, 90);
      doc.text(
        `Exported: ${new Date(now).toLocaleString()}${pageIndex > 1 ? `  |  Page ${pageIndex}` : ""}`,
        page.left,
        y + 16
      );

      doc.setTextColor(20, 20, 20);
      doc.setFontSize(11);
      doc.text(`Questions: ${questions.length}`, page.left, y + 34);
      doc.text(`Total Time: ${formatDuration(totalMs)}`, page.left + 180, y + 34);

      y += 52;
      drawTableHeader();
    };

    const drawTableHeader = () => {
      doc.setFillColor(240, 240, 240);
      doc.roundedRect(page.left, y, page.width - page.left - page.right, 22, 4, 4, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("#", page.left + 10, y + 14);
      doc.text("Question", page.left + 34, y + 14);
      doc.text("Status", page.left + 335, y + 14);
      doc.text("Time", page.left + 430, y + 14);
      y += 30;
    };

    let pageIndex = 1;
    drawHeader(pageIndex);

    const usableWidth = page.width - page.left - page.right;
    const labelWidth = 290;

    for (const question of questions) {
      const labelLines = doc.splitTextToSize(question.label, labelWidth);
      const rowHeight = Math.max(24, labelLines.length * 12 + 10);

      if (y + rowHeight > page.height - page.bottom) {
        doc.addPage();
        pageIndex += 1;
        y = page.top;
        drawHeader(pageIndex);
      }

      doc.setDrawColor(232, 232, 232);
      doc.roundedRect(page.left, y - 2, usableWidth, rowHeight, 4, 4, "S");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(String(question.order), page.left + 10, y + 12);

      doc.setFont("helvetica", "normal");
      doc.text(labelLines, page.left + 34, y + 12);
      doc.text(formatStatus(question.status), page.left + 335, y + 12);
      doc.setFont("helvetica", "bold");
      doc.text(formatDuration(computeElapsedMs(question, now)), page.left + 430, y + 12);

      y += rowHeight + 6;
    }

    const fileStamp = new Date(now).toISOString().replace(/[:.]/g, "-");
    doc.save(`question-timer-report-${fileStamp}.pdf`);
    showToast("PDF exported.");
  } catch (error) {
    showToast(error.message || "Failed to export PDF.", true);
  }
}
