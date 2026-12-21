import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import * as schema from "../db/schema/index.js";
import { describeActorAttribution } from "../services/attribution.scenarios.js";
import { DrizzleCmsRepository } from "./drizzle-cms-repository.js";

// Runs only when TEST_DATABASE_URL points at a throwaway Postgres database.
// Every table in its public schema is emptied before each test.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("DrizzleCmsRepository on Postgres", () => {
  const sql = postgres(databaseUrl ?? "postgres://unused@localhost/unused", {
    max: 1,
    onnotice: () => {},
  });
  const db = drizzle(sql, { schema });

  beforeAll(async () => {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
  });

  beforeEach(async () => {
    const tables = await sql<{ tablename: string }[]>`
      select tablename from pg_tables where schemaname = 'public'`;
    if (tables.length > 0) {
      const list = tables.map((t: { tablename: string }) => `public."${t.tablename}"`).join(", ");
      await sql.unsafe(`truncate table ${list} cascade`);
    }
  });

  afterAll(async () => {
    await sql.end();
  });

  describeActorAttribution("postgres", async () => ({
    repo: new DrizzleCmsRepository(db),
    seedUser: async (user) => {
      await sql`insert into "user" (id, name, email) values (${user.id}, ${user.name}, ${user.email})`;
    },
  }));
});
