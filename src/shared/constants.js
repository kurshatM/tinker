/**
 * Message action strings — single source of truth across all extension files.
 */
export const Actions = {
  // Content script actions
  GET_SNAPSHOT: "getSnapshot",
  GET_DIAGNOSTICS: "getDiagnostics",
  INJECT: "inject",
  REMOVE_MOD: "removeMod",
  GET_MODIFIED_ELEMENTS: "getModifiedElements",
  CROP_ELEMENT: "cropElement",
  SHOW_CONFIRM_TOAST: "showConfirmToast",
  SHOW_FIXING_SPINNER: "showFixingSpinner",
  REMOVE_CONFIRM_TOAST: "removeConfirmToast",
  EXECUTE_JS: "executeJs",
  OPEN_KEEPALIVE: "openKeepalive",
  CLOSE_KEEPALIVE: "closeKeepalive",

  // Background actions
  GENERATE: "generate",
  START_JOB: "startJob",
  GET_JOB_STATUS: "getJobStatus",
  USER_CONFIRM: "userConfirm",
  RETRY_WITH_FEEDBACK: "retryWithFeedback",
  CANCEL_JOB: "cancelJob",
  TEST_API_KEY: "testApiKey",

  // Queue actions
  QUEUE_JOB: "queueJob",
  GET_QUEUE: "getQueue",
  EDIT_QUEUE_ITEM: "editQueueItem",
  REMOVE_QUEUE_ITEM: "removeQueueItem",
};

/**
 * Claude model identifiers.
 */
export const Models = {
  OPUS: "claude-opus-4-6",
  SONNET: "claude-sonnet-4-20250514",
};

/**
 * Job processing step names.
 */
export const Steps = {
  CLASSIFYING: "classifying",
  GENERATING: "generating",
  INJECTING: "injecting",
  SCREENSHOTTING: "screenshotting",
  REVIEWING: "reviewing",
  CORRECTING: "correcting",
  SHARPENING: "sharpening",
  SHARPENING_DONE: "sharpening_done",
  AWAITING_CONFIRM: "awaiting_confirm",
  DONE: "done",
  ERROR: "error",
};
