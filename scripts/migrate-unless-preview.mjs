#!/usr/bin/env node
/**
 * Run the migrations, unless this is a Vercel deploy that is not production.
 *
 * The build used to be `prisma migrate deploy` flat, which meant EVERY
 * deploy migrated — and on this project every environment points at the
 * same database. So a preview build of an unreleased branch would have
 * applied seven pending migrations to the live database, including one
 * that restructures StoreSettings. Nobody would have decided it; it would
 * simply have happened on a push.
 *
 * It never did, and only by luck: the Hobby plan refused the every-minute
 * cron in vercel.json, so all six preview builds died during config
 * validation before a single step ran. Upgrading to Pro removed that
 * accident. The Ignored Build Step in the Vercel dashboard now stops
 * preview builds, and this is the second lock on the same door — because
 * that setting is one dropdown away from being undone by somebody who does
 * not know what it is protecting, and this mistake cannot be undone
 * afterwards.
 *
 * Local builds still migrate. VERCEL_ENV is undefined off Vercel, and a
 * developer running `npm run build` against their own Postgres wants their
 * own schema up to date.
 */

import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV;

if (env && env !== "production") {
  console.log(
    `[migrate] VERCEL_ENV=${env} — skipping migrations. ` +
      `Only a production deploy may change the database.`,
  );
  process.exit(0);
}

console.log(`[migrate] ${env ? "production deploy" : "local build"} — applying migrations.`);

const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  // npx is a shell script on Windows; this keeps the build portable.
  shell: process.platform === "win32",
});

if (result.error) {
  console.error("[migrate] could not run prisma:", result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
