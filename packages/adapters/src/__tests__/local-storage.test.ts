import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalStorageAdapter, PathTraversalError } from "../storage/local-storage";

describe("LocalStorageAdapter", () => {
  let dir = "";
  let storage: LocalStorageAdapter;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "hex-storage-test-"));
    storage = new LocalStorageAdapter(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("stores, reads, checks existence, and deletes objects", async () => {
    const key = "invoices/org-1/INV-001.pdf";
    const body = new TextEncoder().encode("hello hex");

    expect(await storage.exists(key)).toBe(false);
    expect(await storage.getObject(key)).toBeNull();

    await storage.putObject({ key, body, contentType: "application/pdf" });
    expect(await storage.exists(key)).toBe(true);

    const loaded = await storage.getObject(key);
    expect(loaded).not.toBeNull();
    expect(new TextDecoder().decode(loaded?.body)).toBe("hello hex");

    await storage.deleteObject(key);
    expect(await storage.exists(key)).toBe(false);
  });

  it("rejects path traversal and absolute keys", async () => {
    const body = new TextEncoder().encode("bad");
    await expect(
      storage.putObject({ key: "../escape.txt", body, contentType: "text/plain" }),
    ).rejects.toThrow(PathTraversalError);
    await expect(storage.getObject("/etc/passwd")).rejects.toThrow(PathTraversalError);
    await expect(storage.exists("a/../../outside")).rejects.toThrow(PathTraversalError);
  });
});
