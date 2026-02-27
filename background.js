"use strict";

const STORAGE_KEY = "questionTimerState";

let updateQueue = Promise.resolve();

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

function normalizeQuestion(question, index) {
  const status = ["running", "paused", "stopped"].includes(question?.status)
    ? question.status
    : "stopped";

  return {
    id: typeof question?.id === "string" ? question.id : `q-${index + 1}`,
    order: Number.isFinite(question?.order) ? question.order : index + 1,
    label:
      typeof question?.label === "string" && question.label.trim()
        ? question.label
        : `Question ${index + 1}`,
    elapsedMs: Number.isFinite(question?.elapsedMs) ? Math.max(0, question.elapsedMs) : 0,
    startedAt: Number.isFinite(question?.startedAt) ? question.startedAt : null,
    createdAt: Number.isFinite(question?.createdAt) ? question.createdAt : Date.now(),
    stoppedAt: Number.isFinite(question?.stoppedAt) ? question.stoppedAt : null,
    status
  };
}

function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== "object") {
    return base;
  }

  const questions = Array.isArray(raw.questions)
    ? raw.questions.map((q, idx) => normalizeQuestion(q, idx))
    : [];

  const currentExists = questions.some((q) => q.id === raw.currentQuestionId);

  return {
    version: 1,
    sessionStartedAt: Number.isFinite(raw.sessionStartedAt) ? raw.sessionStartedAt : null,
    nextQuestionNumber: Number.isFinite(raw.nextQuestionNumber)
      ? Math.max(1, Math.floor(raw.nextQuestionNumber))
      : questions.length + 1,
    currentQuestionId: currentExists ? raw.currentQuestionId : null,
    questions,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now()
  };
}

async function getStoredState() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeState(result[STORAGE_KEY]);
}

async function persistState(state) {
  state.updatedAt = Date.now();
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  await updateBadge(state);
  return state;
}

function queueStateMutation(mutator) {
  const task = updateQueue.then(async () => {
    const state = await getStoredState();
    const now = Date.now();
    const next = (await mutator(state, now)) || state;
    return persistState(next);
  });

  updateQueue = task.catch((error) => {
    console.error("Question Timer state update failed:", error);
  });

  return task;
}

function getCurrentQuestion(state) {
  if (!state.currentQuestionId) {
    return null;
  }
  return state.questions.find((q) => q.id === state.currentQuestionId) || null;
}

function getMostRecentQuestion(state) {
  return state.questions.length ? state.questions[state.questions.length - 1] : null;
}

function addRunningDelta(question, now) {
  if (question.status !== "running" || !Number.isFinite(question.startedAt)) {
    return;
  }
  question.elapsedMs = Math.max(0, question.elapsedMs + Math.max(0, now - question.startedAt));
  question.startedAt = null;
}

function stopQuestion(question, now) {
  if (!question) {
    return;
  }
  addRunningDelta(question, now);
  question.status = "stopped";
  question.startedAt = null;
  question.stoppedAt = now;
}

function ensureSessionStarted(state, now) {
  if (!Number.isFinite(state.sessionStartedAt)) {
    state.sessionStartedAt = now;
  }
}

function startNextQuestion(state, now) {
  ensureSessionStarted(state, now);

  const current = getCurrentQuestion(state);
  if (current && current.status !== "stopped") {
    stopQuestion(current, now);
  }

  const order = state.nextQuestionNumber;
  const id = `q-${now}-${Math.random().toString(36).slice(2, 8)}`;
  state.questions.push({
    id,
    order,
    label: `Question ${order}`,
    elapsedMs: 0,
    startedAt: now,
    createdAt: now,
    stoppedAt: null,
    status: "running"
  });
  state.currentQuestionId = id;
  state.nextQuestionNumber = order + 1;
}

function stopCurrentQuestion(state, now) {
  const current = getCurrentQuestion(state);
  if (!current) {
    return;
  }
  stopQuestion(current, now);
  state.currentQuestionId = null;
}

function pauseCurrentQuestion(state, now) {
  const current = getCurrentQuestion(state);
  if (!current || current.status !== "running") {
    return;
  }
  addRunningDelta(current, now);
  current.status = "paused";
  current.stoppedAt = null;
}

function resumeCurrentQuestion(state, now) {
  const current = getCurrentQuestion(state);
  if (!current || current.status !== "paused") {
    return;
  }
  current.startedAt = now;
  current.status = "running";
  current.stoppedAt = null;
}

function resetCurrentOrRecentQuestion(state, now) {
  const target = getCurrentQuestion(state) || getMostRecentQuestion(state);
  if (!target) {
    return;
  }
  target.elapsedMs = 0;
  if (target.status === "running") {
    target.startedAt = now;
  } else {
    target.startedAt = null;
  }
  if (target.status === "stopped") {
    target.stoppedAt = now;
  }
}

function updateQuestionLabel(state, questionId, label) {
  if (typeof questionId !== "string") {
    return;
  }
  const question = state.questions.find((q) => q.id === questionId);
  if (!question) {
    return;
  }
  const trimmed = typeof label === "string" ? label.trim() : "";
  if (!trimmed) {
    question.label = `Question ${question.order}`;
    return;
  }
  question.label = trimmed.slice(0, 80);
}

async function getCurrentStateSnapshot() {
  const state = await getStoredState();
  await updateBadge(state);
  return state;
}

function getBadgeText(state) {
  const current = getCurrentQuestion(state);
  if (!current) {
    return "";
  }

  const prefix = current.status === "paused" ? "P" : current.status === "running" ? "Q" : "";
  if (!prefix) {
    return "";
  }

  const orderLabel = current.order > 99 ? "99+" : String(current.order);
  return `${prefix}${orderLabel}`;
}

async function updateBadge(state) {
  const text = getBadgeText(state);
  await chrome.action.setBadgeText({ text });
  if (!text) {
    return;
  }

  const current = getCurrentQuestion(state);
  const color = current?.status === "paused" ? "#f59e0b" : "#15803d";
  await chrome.action.setBadgeBackgroundColor({ color });
}

async function handleCommand(command) {
  switch (command) {
    case "start-next-question":
      return queueStateMutation((state, now) => {
        startNextQuestion(state, now);
      });
    case "stop-current-question":
      return queueStateMutation((state, now) => {
        stopCurrentQuestion(state, now);
      });
    case "reset-current-question":
      return queueStateMutation((state, now) => {
        resetCurrentOrRecentQuestion(state, now);
      });
    default:
      return null;
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const state = await getStoredState();
  await persistState(state);
});

chrome.runtime.onStartup?.addListener(async () => {
  const state = await getStoredState();
  await updateBadge(state);
});

chrome.commands.onCommand.addListener((command) => {
  handleCommand(command).catch((error) => {
    console.error(`Failed to handle command "${command}"`, error);
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") {
    return;
  }

  (async () => {
    switch (message.type) {
      case "GET_STATE": {
        const state = await getCurrentStateSnapshot();
        sendResponse({ ok: true, state });
        return;
      }
      case "START_NEXT": {
        const state = await queueStateMutation((draft, now) => {
          startNextQuestion(draft, now);
        });
        sendResponse({ ok: true, state });
        return;
      }
      case "STOP_CURRENT": {
        const state = await queueStateMutation((draft, now) => {
          stopCurrentQuestion(draft, now);
        });
        sendResponse({ ok: true, state });
        return;
      }
      case "PAUSE_CURRENT": {
        const state = await queueStateMutation((draft, now) => {
          pauseCurrentQuestion(draft, now);
        });
        sendResponse({ ok: true, state });
        return;
      }
      case "RESUME_CURRENT": {
        const state = await queueStateMutation((draft, now) => {
          resumeCurrentQuestion(draft, now);
        });
        sendResponse({ ok: true, state });
        return;
      }
      case "RESET_CURRENT": {
        const state = await queueStateMutation((draft, now) => {
          resetCurrentOrRecentQuestion(draft, now);
        });
        sendResponse({ ok: true, state });
        return;
      }
      case "UPDATE_QUESTION_LABEL": {
        const state = await queueStateMutation((draft) => {
          updateQuestionLabel(draft, message.questionId, message.label);
        });
        sendResponse({ ok: true, state });
        return;
      }
      case "CLEAR_SESSION": {
        const state = await queueStateMutation(() => createDefaultState());
        sendResponse({ ok: true, state });
        return;
      }
      default:
        sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
    }
  })().catch((error) => {
    console.error("Question Timer message handler failed:", error);
    sendResponse({ ok: false, error: error.message || "Unknown error" });
  });

  return true;
});
