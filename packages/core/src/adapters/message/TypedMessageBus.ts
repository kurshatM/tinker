// TypedMessageBus — IMessageBus impl over IBrowserAdapter.
// Replaces v1's stringly-typed switch statement in background/main.js. Each
// handler is registered once; double-registration throws at startup.
//
// Wire format: every request is a plain object with `{ action, ...payload }`.
// `Request<A>` enforces this shape statically via a discriminated union; at
// runtime we read `msg.action` to look up the right handler.

import type { Action } from "../../messages/actions.js";
import type { MessageMap, Request, Response } from "../../messages/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IMessageBus, MessageHandler } from "../../ports/IMessageBus.js";

export interface TypedMessageBusDeps {
  browserAdapter: IBrowserAdapter;
  /** Tag every log line so dev/prod can be told apart. */
  logTag?: string;
}

interface IncomingMessage {
  action: Action;
  [key: string]: unknown;
}

function isIncomingMessage(value: unknown): value is IncomingMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { action?: unknown }).action === "string"
  );
}

export class TypedMessageBus implements IMessageBus {
  private readonly handlers = new Map<keyof MessageMap, MessageHandler<keyof MessageMap>>();
  private started = false;

  constructor(protected readonly _deps: TypedMessageBusDeps) {}

  sendToBackground<A extends keyof MessageMap>(request: Request<A>): Promise<Response<A>> {
    return this._deps.browserAdapter.sendMessage<Response<A>>(request);
  }

  sendToTab<A extends keyof MessageMap>(
    tabId: number,
    request: Request<A>,
  ): Promise<Response<A> | null> {
    return this._deps.browserAdapter.sendToTab<Response<A>>(tabId, request);
  }

  on<A extends keyof MessageMap>(action: A, handler: MessageHandler<A>): void {
    if (this.handlers.has(action)) {
      throw new Error(`TypedMessageBus: duplicate handler for "${String(action)}"`);
    }
    // Handler types are invariant in their generic; store widened via
    // unknown-cast. We re-narrow at dispatch by reading `msg.action`.
    this.handlers.set(action, handler as unknown as MessageHandler<keyof MessageMap>);
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    this._deps.browserAdapter.onMessage((message, sender, sendResponse) => {
      if (!isIncomingMessage(message)) return;
      const handler = this.handlers.get(message.action as keyof MessageMap);
      if (!handler) return;

      // Run handler. If sync, sendResponse immediately. If async (Promise),
      // return `true` so the browser keeps the message channel open until
      // sendResponse fires.
      const senderShim: { tabId?: number } =
        sender.tab?.id !== undefined ? { tabId: sender.tab.id } : {};
      let result: unknown;
      try {
        result = handler(
          message as Request<keyof MessageMap>,
          senderShim,
        );
      } catch (err) {
        console.error(
          `[Tinker${this._deps.logTag ? "/" + this._deps.logTag : ""}] handler "${
            message.action
          }" threw:`,
          err,
        );
        return;
      }

      if (result instanceof Promise) {
        result
          .then((value) => sendResponse(value))
          .catch((err: unknown) => {
            console.error(
              `[Tinker${this._deps.logTag ? "/" + this._deps.logTag : ""}] handler "${
                message.action
              }" rejected:`,
              err,
            );
          });
        return true;
      }

      sendResponse(result);
      return;
    });
  }
}
