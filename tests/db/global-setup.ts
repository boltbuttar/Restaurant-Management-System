/**
 * Vitest global setup for the `db` project: boots a throwaway PostgreSQL in a
 * temp directory, applies shim + migrations + seed, and hands the connection
 * string to tests via `inject("dbUrl")`. Stopped (and deleted) after the run.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";
import { applySchema } from "./harness";

declare module "vitest" {
  export interface ProvidedContext {
    dbUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "restaurant-os-pg-"));
  const port = 54_000 + Math.floor(Math.random() * 900);
  const password = "test-only-password";
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: "postgres",
    password,
    persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    onError: (e) => console.error("[postgres]", e),
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("app_test");
  const url = `postgresql://postgres:${password}@localhost:${port}/app_test`;
  await applySchema(url);
  project.provide("dbUrl", url);

  return async () => {
    await pg.stop().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  };
}
