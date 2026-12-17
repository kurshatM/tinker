// Single source of truth for cross-context message action strings.
// Direct port of v1's `src/shared/constants.js` Actions object, organized into
// destination-grouped namespaces so call sites read clearly:
//   ContentActions.GetSnapshot   (popup/background -> content)
//   BackgroundActions.StartJob   (popup/content    -> background)
//   QueueActions.QueueJob        (popup            -> background)
//
// The Action union below is what IMessageBus uses for typing. Adding a new
// action requires also adding its payload to `MessageMap` in `./types.ts`.

export const ContentActions = {
  GetSnapshot: "getSnapshot",
  GetDiagnostics: "getDiagnostics",
  GetModStatus: "getModStatus",
  Inject: "inject",
  RemoveMod: "removeMod",
  GetModifiedElements: "getModifiedElements",
  CropElement: "cropElement",
  ShowConfirmToast: "showConfirmToast",
  ShowFixingSpinner: "showFixingSpinner",
  RemoveConfirmToast: "removeConfirmToast",
  ExecuteJs: "executeJs",
  OpenKeepalive: "openKeepalive",
  CloseKeepalive: "closeKeepalive",
  ActivateSmartInspect: "activateSmartInspect",
  DeactivateSmartInspect: "deactivateSmartInspect",
} as const;

export const BackgroundActions = {
  Generate: "generate",
  StartJob: "startJob",
  GetJobStatus: "getJobStatus",
  UserConfirm: "userConfirm",
  ApprovePolicyConsent: "approvePolicyConsent",
  RetryWithFeedback: "retryWithFeedback",
  CancelJob: "cancelJob",
  TestApiKey: "testApiKey",
  CaptureVisibleTab: "captureVisibleTab",
  OpenSmartEditor: "openSmartEditor",
  ReviewStoredMod: "reviewStoredMod",
} as const;

export const QueueActions = {
  QueueJob: "queueJob",
  GetQueue: "getQueue",
  EditQueueItem: "editQueueItem",
  RemoveQueueItem: "removeQueueItem",
} as const;

export type ContentAction = (typeof ContentActions)[keyof typeof ContentActions];
export type BackgroundAction = (typeof BackgroundActions)[keyof typeof BackgroundActions];
export type QueueAction = (typeof QueueActions)[keyof typeof QueueActions];

export type Action = ContentAction | BackgroundAction | QueueAction;
