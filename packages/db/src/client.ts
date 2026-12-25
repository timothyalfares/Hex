import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

export interface CreateDbOptions {
  max?: number
  idleTimeoutSeconds?: number
  connectTimeoutSeconds?: number
  maxLifetimeSeconds?: number
  prepare?: boolean
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

export function createDb(databaseUrl?: string, options?: CreateDbOptions) {
  const url = databaseUrl ?? process.env.DATABASE_URL
  if (!url) {
    throw new Error('DATABASE_URL is required to initialize the database client.')
  }
  const client = postgres(url, {
    max: options?.max ?? parsePositiveInt(process.env.DB_POOL_MAX, 5),
    idle_timeout: options?.idleTimeoutSeconds ?? 20,
    connect_timeout: options?.connectTimeoutSeconds ?? 10,
    max_lifetime: options?.maxLifetimeSeconds ?? 1800,
    prepare: options?.prepare ?? process.env.DB_PREPARE !== 'false',
  })
  return drizzle(client, { schema })
}

export type Database = ReturnType<typeof createDb>

export async function pingDb(db: Database): Promise<boolean> {
  try {
    await db.execute(sql`select 1`)
    return true
  } catch {
    return false
  }
}
