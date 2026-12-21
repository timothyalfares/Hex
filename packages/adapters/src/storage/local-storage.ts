import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PutObjectInput, StoragePort, StoredObject } from "@hex/core/ports";

export class PathTraversalError extends Error {
  constructor(key: string) {
    super(`Invalid storage key "${key}": path escapes storage root directory.`);
    this.name = "PathTraversalError";
  }
}

export class LocalStorageAdapter implements StoragePort {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    if (!key || path.isAbsolute(key) || key.includes("\0")) {
      throw new PathTraversalError(key);
    }
    const resolved = path.resolve(this.baseDir, key);
    const relative = path.relative(this.baseDir, resolved);
    if (relative.startsWith("..") || path.isAbsolute(relative) || relative.length === 0) {
      throw new PathTraversalError(key);
    }
    return resolved;
  }

  async putObject(input: PutObjectInput): Promise<{ key: string }> {
    const filePath = this.resolveSafePath(input.key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, input.body);
    return { key: input.key };
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const filePath = this.resolveSafePath(key);
    try {
      const body = await readFile(filePath);
      return { key, body: new Uint8Array(body) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = this.resolveSafePath(key);
    await rm(filePath, { force: true });
  }

  async exists(key: string): Promise<boolean> {
    const filePath = this.resolveSafePath(key);
    try {
      await stat(filePath);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return false;
      }
      throw error;
    }
  }
}
