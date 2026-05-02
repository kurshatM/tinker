// TypedMessageBus — IMessageBus impl over IBrowserAdapter.
// Replaces v1's stringly-typed switch statement in background/main.js. Each
// handler is registered once; double-registration throws at startup.

import type { MessageMap, Request, Response } from "../../messages/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IMessageBus, MessageHandler } from "../../ports/IMessageBus.js";

export interface TypedMessageBusDeps {
  browserAdapter: IBrowserAdapter;
  /** Tag every log line so dev/prod can be told apart. */
  logTag?: string;
}

export class TypedMessageBus implements IMessageBus {
  private readonly handlers = new Map<keyof MessageMap, MessageHandler<keyof MessageMap>>();
  private started = false;

  constructor(protected readonly _deps: TypedMessageBusDeps) {}

  sendToBackground<A extends keyof MessageMap>(_request: Request<A>): Promise<Response<A>> {
    // TODO: deps.browserAdapter.sendMessage(request).
    return Promise.resolve(undefined as unknown as Response<A>);
  }

  sendToTab<A extends keyof MessageMap>(
    _tabId: number,
    _request: Request<A>,
  ): Promise<Response<A> | null> {
    // TODO: deps.browserAdapter.sendToTab(tabId, request).
    return Promise.resolve(null);
  }

  on<A extends keyof MessageMap>(action: A, handler: MessageHandler<A>): void {
    if (this.handlers.has(action)) {
      throw new Error(`TypedMessageBus: duplicate handler for "${String(action)}"`);
    }
    // Handler types are invariant in their generic; safely store as the
    // widened keyof MessageMap variant via unknown-cast. The runtime call
    // site re-narrows by reading message.action.
    this.handlers.set(action, handler as unknown as MessageHandler<keyof MessageMap>);
    void this._deps;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    // TODO: deps.browserAdapter.onMessage((msg, sender, sendResponse) => {
    //   const handler = this.handlers.get(msg.action);
    //   if (!handler) return;
    //   Promise.resolve(handler(msg, { tabId: sender.tab?.id })).then(sendResponse);
    //   return true; // keep channel open for async response
    // });
  }
}
