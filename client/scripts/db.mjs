// Local PostgreSQL for development with no system install.
//   npm run db        start (leave it running; Ctrl+C stops it)
//   npm run db:stop   stop a server left running (e.g. after the terminal was closed)
// Data lives outside the repo (OneDrive must not sync a live database): %LOCALAPPDATA%\workouttracker\pgdata,
// or ~/.workouttracker/pgdata elsewhere; override with PGDATA_DIR. Matches DATABASE_URL in .env.example.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const databaseDir =
  process.env.PGDATA_DIR ??
  (process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "workouttracker", "pgdata")
    : join(homedir(), ".workouttracker", "pgdata"));

function stopServer() {
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const exe = process.platform === "win32" ? ".exe" : "";
  const pgCtl = fileURLToPath(new URL(`../node_modules/@embedded-postgres/${platform}-x64/native/bin/pg_ctl${exe}`, import.meta.url));
  try {
    execFileSync(pgCtl, ["stop", "-D", databaseDir, "-m", "fast"], { stdio: "inherit" });
  } catch {
    console.log("No running database found.");
  }
}

async function startServer() {
  // Imported here so `stop` doesn't load the library's process-exit hooks.
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const pg = new EmbeddedPostgres({ databaseDir, user: "postgres", password: "postgres", port: 5432, persistent: true });
  const fresh = !existsSync(databaseDir);
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase("workouttracker");
  console.log(`PostgreSQL ready on localhost:5432 (database: workouttracker, data: ${databaseDir}). Ctrl+C to stop.`);
  if (fresh) console.log("New database: run `npm run db:setup` in another terminal to create tables and seed 30 days of history.");

  const shutdown = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[2] === "stop") stopServer();
else await startServer();
