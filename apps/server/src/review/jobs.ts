// Background runs. POST /v1/cases/:id/run creates a job and returns at once;
// the job runs here, in the server process, at most `maxConcurrent` at a
// time, and its state lives in the store (run_jobs). Jobs don't survive a
// restart: on boot, recoverInterrupted() marks them failed.

import type { IPrecedentStore } from "@tinker/checker";
import type { CaseInput, EvaluationRecord, EvaluationResult, Job } from "@tinker/checker/api";
import { RESTART_JOB_ERROR, type ReviewStore } from "./store.js";

/** Part 1's run_case: one case in, one evaluation out (docs/fp4/api-contract.md). */
export type RunCase = (
  input: CaseInput,
  deps: { precedents: IPrecedentStore },
) => Promise<EvaluationResult>;

/** Called with every saved evaluation (Part 2 saves it as a precedent). Errors are logged. */
export type OnEvaluationSaved = (record: EvaluationRecord) => Promise<unknown>;

export type SubmitResult =
  | { ok: true; job: Job }
  | { ok: false; reason: "busy"; jobId: string | null }
  | { ok: false; reason: "awaiting_review"; evaluationId: string };

const MAX_ERROR = 500;

export class JobRunner {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  private readonly inflight = new Set<Promise<void>>();
  /** Cases between "checked it's free" and "job row written" (closes a double-click race). */
  private readonly claiming = new Set<string>();
  /** Jobs this process created and hasn't finished. Any other queued/running job is an orphan. */
  private readonly owned = new Set<string>();

  constructor(
    private readonly store: ReviewStore,
    private readonly runCase: RunCase,
    private readonly precedents: IPrecedentStore,
    private readonly maxConcurrent = 2,
    private readonly log: Pick<Console, "error"> = console,
    private readonly onEvaluationSaved?: OnEvaluationSaved,
  ) {}

  /** Refuses when the case already has a queued/running job or a pending review. */
  async submit(input: CaseInput): Promise<SubmitResult> {
    const caseId = input.caseId;
    if (this.claiming.has(caseId)) return { ok: false, reason: "busy", jobId: null };
    this.claiming.add(caseId);
    try {
      const a = await this.store.caseActivityFor(caseId);
      const job = a.latestJob;
      if (job && (job.status === "queued" || job.status === "running")) {
        if (this.owned.has(job.id)) return { ok: false, reason: "busy", jobId: job.id };
        // Left by an earlier process (boot recovery was skipped, e.g. the
        // database was unreachable at boot). Runs live in-process and there is
        // one server instance, so nothing will ever finish it.
        await this.store.failJob(job.id, RESTART_JOB_ERROR);
      }
      const ev = a.latestEvaluation;
      if (ev && ev.status === "proposed") {
        return { ok: false, reason: "awaiting_review", evaluationId: ev.id };
      }
      const created = await this.store.createJob(caseId);
      this.owned.add(created.id);
      const p: Promise<void> = this.process(created.id, input).finally(() => {
        this.inflight.delete(p);
        this.owned.delete(created.id);
      });
      this.inflight.add(p);
      return { ok: true, job: created };
    } finally {
      this.claiming.delete(caseId);
    }
  }

  /** Resolves when every submitted job has finished (tests, graceful shutdown). */
  async idle(): Promise<void> {
    while (this.inflight.size) await Promise.allSettled([...this.inflight]);
  }

  private async process(jobId: string, input: CaseInput): Promise<void> {
    await this.acquire();
    try {
      if (!(await this.store.startJob(jobId))) return;
      try {
        const result = await this.runCase(input, { precedents: this.precedents });
        const record = await this.store.insertEvaluation(result);
        await this.store.finishJob(jobId, record.id);
        if (this.onEvaluationSaved) {
          try {
            await this.onEvaluationSaved(record);
          } catch (err) {
            this.log.error(`[jobs] onEvaluationSaved for job ${jobId}:`, err);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.store.failJob(jobId, (message || "Run failed").slice(0, MAX_ERROR));
      }
    } catch (err) {
      // The store itself failed (e.g. the database went away). Boot recovery
      // will mark the job failed if it was left running.
      this.log.error(`[jobs] job ${jobId}:`, err);
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }
}
