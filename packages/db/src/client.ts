import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

export function createDb(databaseUrl?: string) {
  const url = databaseUrl ?? process.env.DATABASE_URL
  if (!url) {
    throw new Error('DATABASE_URL is required to initialize the database client.')
  }
  const client = postgres(url, { max: 10 })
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
