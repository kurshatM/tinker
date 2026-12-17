import type { StorageArea } from "@tinker/core";

const STORAGE_KEY = "policyConsentRecordsV1";

export interface PolicyConsentRecord {
  codeHash: string;
  pageOrigin: string;
  destination: string;
  approvedAt: number;
}

export async function hashModCode(css: string, js: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([css, js]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizedOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Policy consent requires an HTTP or HTTPS origin.");
  }
  return url.origin;
}

function normalizedDestination(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Policy consent requires an HTTP or HTTPS destination.");
  }
  if (url.username || url.password) {
    throw new Error("Policy consent does not support URL-embedded credentials.");
  }
  url.hash = "";
  return url.href;
}

function isConsentRecord(value: unknown): value is PolicyConsentRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<PolicyConsentRecord>;
  return (
    typeof record.codeHash === "string" &&
    /^[a-f0-9]{64}$/.test(record.codeHash) &&
    typeof record.pageOrigin === "string" &&
    typeof record.destination === "string" &&
    typeof record.approvedAt === "number" &&
    Number.isFinite(record.approvedAt)
  );
}

export class PolicyConsentStore {
  constructor(private readonly storage: StorageArea) {}

  async approvedDestinations(codeHash: string, pageOrigin: string): Promise<string[]> {
    this.assertCodeHash(codeHash);
    const origin = normalizedOrigin(pageOrigin);
    const records = await this.read();
    return [
      ...new Set(
        records
          .filter((record) => record.codeHash === codeHash && record.pageOrigin === origin)
          .map((record) => record.destination),
      ),
    ].sort();
  }

  async approve(
    codeHash: string,
    pageOrigin: string,
    destinations: string[],
  ): Promise<void> {
    this.assertCodeHash(codeHash);
    const origin = normalizedOrigin(pageOrigin);
    const normalizedDestinations = [...new Set(destinations.map(normalizedDestination))].sort();
    if (normalizedDestinations.length === 0) {
      throw new Error("At least one destination is required for policy consent.");
    }

    const records = await this.read();
    const now = Date.now();
    for (const destination of normalizedDestinations) {
      if (
        !records.some(
          (record) =>
            record.codeHash === codeHash &&
            record.pageOrigin === origin &&
            record.destination === destination,
        )
      ) {
        records.push({ codeHash, pageOrigin: origin, destination, approvedAt: now });
      }
    }
    await this.storage.set({ [STORAGE_KEY]: records });
  }

  private async read(): Promise<PolicyConsentRecord[]> {
    const stored = await this.storage.get<unknown>(STORAGE_KEY);
    const value = stored[STORAGE_KEY];
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isConsentRecord)) {
      throw new Error("Stored policy consent data is invalid; refusing to use it.");
    }
    return value;
  }

  private assertCodeHash(codeHash: string): void {
    if (!/^[a-f0-9]{64}$/.test(codeHash)) {
      throw new Error("Policy consent code hash is invalid.");
    }
  }
}
