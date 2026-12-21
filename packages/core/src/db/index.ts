import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.js";

export type CoreDatabase = PostgresJsDatabase<typeof schema>;

export function createDb(databaseUrl: string): CoreDatabase {
  const client = postgres(databaseUrl, { max: 10 });
  return drizzle(client, { schema });
}

let cachedDb: CoreDatabase | null = null;

export function getDb(): CoreDatabase {
  if (cachedDb) return cachedDb;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to initialize the database connection");
  }
  cachedDb = createDb(databaseUrl);
  return cachedDb;
}
