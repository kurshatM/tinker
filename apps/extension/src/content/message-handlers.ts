// Content-script message handler registrations. Mirrors the background's
// registerBackgroundHandlers pattern.

import {
  ContentActions,
  type IDiagnostics,
  type IInjector,
  type IInspector,
  type IMessageBus,
} from "@tinker/core";

export interface RegisterContentHandlersDeps {
  bus: IMessageBus;
  injector: IInjector;
  diagnostics: IDiagnostics;
  smartInspector: IInspector;
  /** Show/hide the in-page toast components (mounted into a shadow root). */
  toastHost: { showConfirm(modId: string): void; showSpinner(message: string): void; remove(): void };
  keepalive: { open(): void; close(): void };
}

export function registerContentHandlers(_deps: RegisterContentHandlersDeps): void {
  // TODO: bus.on(ContentActions.GetSnapshot, ...);
  //       bus.on(ContentActions.GetDiagnostics, ...);
  //       bus.on(ContentActions.Inject, ({ mod }) => deps.injector.inject(mod));
  //       bus.on(ContentActions.RemoveMod, ({ modId }) => deps.injector.remove(modId));
  //       bus.on(ContentActions.GetModifiedElements, ({ css }) => ...);
  //       bus.on(ContentActions.CropElement, ...);
  //       bus.on(ContentActions.ShowConfirmToast, ...);
  //       bus.on(ContentActions.ShowFixingSpinner, ...);
  //       bus.on(ContentActions.RemoveConfirmToast, ...);
  //       bus.on(ContentActions.OpenKeepalive, ...);
  //       bus.on(ContentActions.CloseKeepalive, ...);
  //       bus.on(ContentActions.ActivateSmartInspect, ...);
  //       bus.on(ContentActions.DeactivateSmartInspect, ...);
  void ContentActions;
}
