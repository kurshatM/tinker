// IMessageBus — typed wrapper around the runtime.sendMessage / tabs.sendMessage
// pair. Replaces v1's stringly-typed switch in background/main.js with a
// discriminated-union dispatcher. Compile errors flag missing handlers.

import type { MessageMap, Request, Response } from "../messages/types.js";

export type MessageHandler<A extends keyof MessageMap> = (
  request: Request<A>,
  sender: { tabId?: number },
) => Promise<Response<A>> | Response<A>;

export interface IMessageBus {
  /** Send a message to the background (popup/content -> background). */
  sendToBackground<A extends keyof MessageMap>(
    request: Request<A>,
  ): Promise<Response<A>>;

  /** Send a message to a content script tab (background/popup -> content). */
  sendToTab<A extends keyof MessageMap>(
    tabId: number,
    request: Request<A>,
  ): Promise<Response<A> | null>;

  /** Register a handler. Calling twice for the same action throws. */
  on<A extends keyof MessageMap>(action: A, handler: MessageHandler<A>): void;

  /** Wire up the underlying browser.runtime.onMessage listener. Idempotent. */
  start(): void;
}
