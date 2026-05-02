// Per-action handler registrations for the typed bus. Each handler is a
// pure-ish function over the wired graph. No global state; the graph is
// captured by closure over `wireBackground`'s return value.

import {
  BackgroundActions,
  QueueActions,
  type IInspector,
  type IJobQueue,
  type IJobStore,
  type IMessageBus,
} from "@tinker/core";

export interface RegisterBackgroundHandlersDeps {
  bus: IMessageBus;
  jobStore: IJobStore;
  queue: IJobQueue;
  aiInspector: IInspector;
}

export function registerBackgroundHandlers(_deps: RegisterBackgroundHandlersDeps): void {
  // TODO: bus.on(BackgroundActions.StartJob, ...);
  //       bus.on(BackgroundActions.GetJobStatus, ...);
  //       bus.on(BackgroundActions.UserConfirm, ...);
  //       bus.on(BackgroundActions.RetryWithFeedback, ...);
  //       bus.on(BackgroundActions.CancelJob, ...);
  //       bus.on(BackgroundActions.TestApiKey, ...);
  //       bus.on(QueueActions.QueueJob, ...);
  //       bus.on(QueueActions.GetQueue, ...);
  //       bus.on(QueueActions.EditQueueItem, ...);
  //       bus.on(QueueActions.RemoveQueueItem, ...);
  void BackgroundActions;
  void QueueActions;
}
