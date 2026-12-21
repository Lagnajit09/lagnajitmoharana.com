#!/usr/bin/env node
/**
 * Chronicle CLI — write, check and publish the learning log.
 *
 *   npm run til -- "KV caching" -t ml,transformers
 *   npm run chronicle -- check
 *   npm run chronicle -- publish --dry-run
 *
 * Every vault access goes through lib/vault.mjs, which confines it to the
 * Chronicle folder (CHRONICLE_DIR). See docs/chronicle.md.
 */
import { parseArgs } from "node:util";
import { loadConfig } from "./lib/config.mjs";
import { VaultError } from "./lib/vault.mjs";
import { CliError, c } from "./lib/ui.mjs";

const COMMANDS = {
  til: () => import("./commands/til.mjs"),
  check: () => import("./commands/check.mjs"),
  publish: () => import("./commands/publish.mjs"),
  pull: () => import("./commands/pull.mjs"),
  releases: () => import("./commands/releases.mjs"),
  store: () => import("./commands/store.mjs"),
  deploy: () => import("./commands/deploy.mjs"),
  status: () => import("./commands/status.mjs"),
  rollback: () => import("./commands/rollback.mjs"),
  promote: () => import("./commands/promote.mjs"),
  gc: () => import("./commands/gc.mjs"),
  batch: () => import("./commands/batch.mjs"),
  schedule: () => import("./commands/schedule.mjs"),
};

const HELP = `${c.bold("chronicle")} — write, check and publish the Chronicle

${c.bold("Usage")}  npm run chronicle -- <command> [options]      (or: npm run til -- "Title")

${c.bold("Commands")}
  til "Title"            Add an entry to this month's file
      -t, --tag ml,nlp       tags (repeatable, comma or space separated)
      -m, --message "…"      body text ("-" reads it from stdin)
      -d, --date YYYY-MM-DD  another day (default: today)
      --draft                add #draft (kept off the site)
      --open                 open the month file in Obsidian
  check                  Validate the Chronicle folder (-q hides notes)
  publish                Snapshot the folder into a new release
      -n, --dry-run          show what would change, write nothing
      -m, --message "…"      note stored with the release
      -y, --yes              confirm removed files without asking
  pull [latest|live|<id>] Download a release into a build folder
                         (live = the release on the site; none live → empty)
      -o, --out <dir>        default: src/content/chronicle
  releases [<id>]        List releases, or show one with its changes
      -l, --limit N | -a, --all | --files
  store [verify]         Show the store; verify tests the token and create-only writes
      --read-only            expect a read-only token (the CI one)
  deploy [latest|<id>]   Put a release live: run the workflow, watch it, check the site
      --no-rollback          don't redeploy the previous release if the checks fail
      --preview              build to a 7-day preview channel instead, and print its URL
  promote [<id>]         Copy a checked preview to live (no rebuild), then check the site
      --no-rollback          as for deploy
  status                 Latest, live, previews, recent deploys, runs in progress
                         (resumes a deploy you stopped watching with Ctrl-C)
      --no-watch             just report, don't resume
  rollback [<id>]        Redeploy the release live before the current one (or <id>)
  gc                     Delete old releases and unused objects from the store — by hand only:
                         keeps the last year in full and the last release of every older month
      -n, --dry-run          show the plan, delete nothing
      --keep-days N          keep everything from the last N days (default 365)
      --no-month-final       don't keep one release per older month
  batch                  Publish what changed (the scheduled job; never deletes, never runs gc)
      --deploy               and put it live
      -n, --dry-run          show what it would publish
  schedule [install|remove] Show, add or remove the daily batch task (Windows Task Scheduler)
      --at HH:MM             time of day for install (default 21:30)
      --deploy               the task deploys too

${c.bold("Global")}
  --mode <mode>          env files to read, as in Vite (default: production)
  -h, --help

${c.bold("Settings")}
  CHRONICLE_DIR          (.env.local) the vault's chronicle folder
  CHRONICLE_VAULT_DIR    (.env.local, optional) the vault root — publishes notes marked publish: true
  CHRONICLE_STORE        local (default) or r2
  CHRONICLE_STORE_DIR    local store folder (default: .chronicle-store)
  CHRONICLE_R2_*         (.env.chronicle) R2 account, bucket and token — see .env.chronicle.example
  CHRONICLE_GITHUB_TOKEN (.env.chronicle) for deploy/status/rollback
`;

const GLOBAL = {
  mode: { type: "string" },
  help: { type: "boolean", short: "h" },
};

/**
 * Under `npm run`, options only reach this script after a `--`. PowerShell
 * (npm.ps1) silently drops that `--`, so npm keeps the options for itself and
 * exports them as npm_config_<name> — `publish --dry-run` would become a real
 * publish, and `til --date …` would land in the wrong month. Refuse instead.
 */
/**
 * Some one-letter flags are npm shorthands, exported under another name
 * (measured with `npm run env -<letter>`): -d → loglevel=info, -q → loglevel=warn,
 * -n → yes="" (--no-yes), -l → long=true.
 */
const NPM_SHORTHANDS = { d: ["loglevel", "info"], q: ["loglevel", "warn"], n: ["yes", ""], l: ["long", "true"] };

function refuseSwallowedFlags(name, optionDefs) {
  if (!process.env.npm_lifecycle_event) return;
  const flags = [];
  for (const [long, def] of Object.entries(optionDefs)) {
    // npm reads --no-x as "x = false" and exports npm_config_x, so check both names.
    const names = [long, def.short, long.startsWith("no-") && long.slice(3)].filter(Boolean);
    const shorthand = def.short && NPM_SHORTHANDS[def.short];
    if (
      names.some((n) => process.env[`npm_config_${n.replace(/-/g, "_")}`] !== undefined) ||
      (shorthand && process.env[`npm_config_${shorthand[0]}`] === shorthand[1])
    ) {
      flags.push(`--${long}`);
    }
  }
  if (!flags.length) return;
  const script = name === "til" && process.env.npm_lifecycle_event === "til" ? "til" : `chronicle ${name}`;
  const [npmScript, ...rest] = script.split(" ");
  const tail = [...rest, "…"].join(" ");
  throw new CliError(
    `npm kept ${flags.join(", ")} for itself, so ${flags.length === 1 ? "it" : "they"} never reached the Chronicle CLI. Nothing was run.\n` +
      "PowerShell drops the `--` in `npm run … -- <options>`. Use one of:\n" +
      `  npm.cmd run ${npmScript} -- ${tail}\n` +
      `  npm run ${npmScript} '--' ${tail}`,
    2
  );
}

async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === "help" || name === "--help" || name === "-h") {
    console.log(HELP);
    return 0;
  }
  if (!COMMANDS[name]) throw new CliError(`Unknown command "${name}". Run with --help to see the commands.`, 2);

  const command = await COMMANDS[name]();
  refuseSwallowedFlags(name, { ...GLOBAL, ...command.options });
  let parsed;
  try {
    parsed = parseArgs({ args: rest, options: { ...GLOBAL, ...command.options }, allowPositionals: true, strict: true });
  } catch (err) {
    throw new CliError(`${err.message}\nRun with --help to see the options.`, 2);
  }
  if (parsed.values.help) {
    console.log(HELP);
    return 0;
  }
  const config = loadConfig({ mode: parsed.values.mode });
  return (await command.run({ config, values: parsed.values, positionals: parsed.positionals })) ?? 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    if (err instanceof CliError || err instanceof VaultError) {
      console.error(`${c.red("✗")} ${err.message}`);
      process.exitCode = err.exitCode ?? 1;
    } else {
      console.error(err);
      process.exitCode = 1;
    }
  }
);
