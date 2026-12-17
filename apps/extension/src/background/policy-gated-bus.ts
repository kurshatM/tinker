import {
  ContentActions,
  JobStep,
  checkAborted,
  type IJobStore,
  type IMessageBus,
  type Job,
  type MessageHandler,
  type MessageMap,
  type ModRecord,
  type PolicyConsentRequest,
  type Request,
  type Response,
} from "@tinker/core";

export interface PolicyReviewInput {
  job: Job;
  pageUrl: string;
  pageHtml: string;
  css: string;
  js: string;
  approvedDestinations: string[];
}

export interface PolicyGatedMessageBusDeps {
  inner: IMessageBus;
  jobStore: IJobStore;
  review: (
    input: PolicyReviewInput,
  ) => Promise<{
    allowed: boolean;
    reason: string;
    consentRequest?: { destinations: string[] };
  }>;
  hashCode: (css: string, js: string) => Promise<string>;
  approvedDestinations: (codeHash: string, pageOrigin: string) => Promise<string[]>;
  saveConsent: (
    codeHash: string,
    pageOrigin: string,
    destinations: string[],
  ) => Promise<void>;
  persistJob: () => void | Promise<void>;
}

interface PageSnapshot {
  pageUrl?: string;
  pageHtml?: string;
  pageHtmlTruncated?: boolean;
}

export class PolicyGatedMessageBus implements IMessageBus {
  private readonly approvals = new WeakMap<Job, Set<string>>();
  private readonly pendingConsents = new Map<
    string,
    { job: Job; request: PolicyConsentRequest; resolve: (approved: boolean) => void }
  >();

  constructor(private readonly deps: PolicyGatedMessageBusDeps) {}

  async reviewBeforeMode(
    job: Job,
    pageUrl: string,
    pageHtml: string,
    css: string,
    js: string,
  ): Promise<{ allowed: boolean; reason: string }> {
    const result = await this.runReview(job, pageUrl, pageHtml, css, js);
    if (result.allowed) this.remember(job, pageUrl, pageHtml, css, js);
    if (!result.consentRequest) return result;

    const request: PolicyConsentRequest = {
      codeHash: await this.deps.hashCode(css, js),
      pageOrigin: this.pageOrigin(pageUrl),
      destinations: [...new Set(result.consentRequest.destinations)].sort(),
      request: job.prompt,
    };
    if (request.destinations.length === 0) return result;

    job.policyConsentRequest = request;
    job.step = JobStep.AwaitingPolicyConsent;
    const decision = this.waitForConsent(job, request);
    try {
      await this.deps.persistJob();
    } catch (err) {
      this.cancelPolicyConsent(job);
      throw err;
    }
    const approved = await decision;
    job.policyConsentRequest = undefined;
    if (!approved || this.deps.jobStore.get() !== job || job.aborted) {
      await this.deps.persistJob();
      return {
        allowed: false,
        reason: "Injection blocked: required destination consent was not approved.",
      };
    }

    job.step = JobStep.Reviewing;
    await this.deps.persistJob();
    const reviewed = await this.runReview(job, pageUrl, pageHtml, css, js);
    if (reviewed.allowed) this.remember(job, pageUrl, pageHtml, css, js);
    return reviewed;
  }

  async approvePolicyConsent(
    codeHash: string,
    destinations: string[],
  ): Promise<{ ok: boolean; error?: string }> {
    const job = this.deps.jobStore.get();
    const pending = job ? this.pendingConsents.get(job.modId) : undefined;
    if (
      !job ||
      job.aborted ||
      job.step !== JobStep.AwaitingPolicyConsent ||
      !pending ||
      pending.job !== job ||
      !job.policyConsentRequest
    ) {
      return { ok: false, error: "There is no active policy consent request." };
    }
    const requested = pending.request;
    const approved = [...new Set(destinations)].sort();
    if (
      codeHash !== requested.codeHash ||
      JSON.stringify(approved) !== JSON.stringify(requested.destinations) ||
      JSON.stringify(job.policyConsentRequest) !== JSON.stringify(requested)
    ) {
      return { ok: false, error: "The consent request changed; approval was not recorded." };
    }

    try {
      await this.deps.saveConsent(requested.codeHash, requested.pageOrigin, approved);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Could not save policy consent.",
      };
    }
    pending.resolve(true);
    return { ok: true };
  }

  cancelPolicyConsent(job: Job): void {
    const pending = this.pendingConsents.get(job.modId);
    if (pending?.job === job) pending.resolve(false);
  }

  sendToBackground<A extends keyof MessageMap>(request: Request<A>): Promise<Response<A>> {
    return this.deps.inner.sendToBackground(request);
  }

  async sendToTab<A extends keyof MessageMap>(
    tabId: number,
    request: Request<A>,
  ): Promise<Response<A> | null> {
    if (request.action === ContentActions.Inject && "mod" in request) {
      await this.authorizeInjection(tabId, request.mod);
      this.assertInjectableJob(tabId, request.mod.id);
    }
    return this.deps.inner.sendToTab(tabId, request);
  }

  on<A extends keyof MessageMap>(action: A, handler: MessageHandler<A>): void {
    this.deps.inner.on(action, handler);
  }

  start(): void {
    this.deps.inner.start();
  }

  private async authorizeInjection(
    tabId: number,
    mod: Pick<ModRecord, "id" | "css" | "js">,
  ): Promise<void> {
    const job = this.assertInjectableJob(tabId, mod.id);

    const live = await this.deps.inner.sendToTab(tabId, {
      action: ContentActions.GetSnapshot,
    });
    const snapshot = live as PageSnapshot | null;
    if (!snapshot?.pageUrl || !snapshot.pageHtml || snapshot.pageHtmlTruncated) {
      throw new Error(
        "Injection blocked: a complete live page snapshot is unavailable for the security review.",
      );
    }

    const approvals = this.approvals.get(job);
    const fingerprint = this.fingerprint(snapshot.pageUrl, snapshot.pageHtml, mod.css, mod.js);
    if (approvals?.has(fingerprint)) return;

    const result = await this.runReview(
      job,
      snapshot.pageUrl,
      snapshot.pageHtml,
      mod.css,
      mod.js,
    );
    this.assertInjectableJob(tabId, mod.id);
    if (!result.allowed) throw new Error(result.reason);

    const confirmed = await this.deps.inner.sendToTab(tabId, {
      action: ContentActions.GetSnapshot,
    });
    const confirmedSnapshot = confirmed as PageSnapshot | null;
    if (
      !confirmedSnapshot ||
      confirmedSnapshot.pageUrl !== snapshot.pageUrl ||
      confirmedSnapshot.pageHtml !== snapshot.pageHtml ||
      confirmedSnapshot.pageHtmlTruncated
    ) {
      throw new Error(
        "Injection blocked: the page changed while its security review was running. Retry on the current page.",
      );
    }
    this.assertInjectableJob(tabId, mod.id);
    this.remember(job, snapshot.pageUrl, snapshot.pageHtml, mod.css, mod.js);
  }

  private remember(job: Job, pageUrl: string, pageHtml: string, css: string, js: string): void {
    let approvals = this.approvals.get(job);
    if (!approvals) {
      approvals = new Set<string>();
      this.approvals.set(job, approvals);
    }
    approvals.add(this.fingerprint(pageUrl, pageHtml, css, js));
  }

  private fingerprint(pageUrl: string, pageHtml: string, css: string, js: string): string {
    return JSON.stringify([pageUrl, pageHtml, css, js]);
  }

  private async runReview(
    job: Job,
    pageUrl: string,
    pageHtml: string,
    css: string,
    js: string,
  ): Promise<{
    allowed: boolean;
    reason: string;
    consentRequest?: { destinations: string[] };
  }> {
    const codeHash = await this.deps.hashCode(css, js);
    return this.deps.review({
      job,
      pageUrl,
      pageHtml,
      css,
      js,
      approvedDestinations: await this.deps.approvedDestinations(
        codeHash,
        this.pageOrigin(pageUrl),
      ),
    });
  }

  private pageOrigin(pageUrl: string): string {
    const url = new URL(pageUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("Policy review requires an HTTP or HTTPS page.");
    }
    return url.origin;
  }

  private waitForConsent(job: Job, request: PolicyConsentRequest): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingConsents.delete(job.modId);
        resolve(false);
      }, 120_000);
      this.pendingConsents.set(job.modId, {
        job,
        request,
        resolve: (approved) => {
          clearTimeout(timer);
          this.pendingConsents.delete(job.modId);
          resolve(approved);
        },
      });
    });
  }

  private assertInjectableJob(tabId: number, modId: string): Job {
    const job = this.deps.jobStore.get();
    if (!job || job.tabId !== tabId || job.modId !== modId) {
      throw new Error("Injection blocked: there is no matching active job to review.");
    }
    checkAborted(job);
    if (job.step === JobStep.Error) {
      throw new Error("Injection blocked: the active job has already failed.");
    }
    return job;
  }
}
