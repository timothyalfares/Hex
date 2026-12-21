import { type Database, createDb } from '@hex/db'

const globalForDb = globalThis as typeof globalThis & {
  __hexDb?: Database
}

/**
 * Shared lazy database singleton so Better Auth, Hono API routes, and RSCs
 * share one connection pool and never connect eagerly at build/import time.
 */
export function getDb(): Database {
  if (!globalForDb.__hexDb) {
    globalForDb.__hexDb = createDb()
  }
  return globalForDb.__hexDb
}
