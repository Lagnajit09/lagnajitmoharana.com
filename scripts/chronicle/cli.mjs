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
  pull [latest|<id>]     Download a release into a build folder
      -o, --out <dir>        default: src/content/chronicle
  releases [<id>]        List releases, or show one with its changes
      -l, --limit N | -a, --all | --files

${c.bold("Global")}
  --mode <mode>          env files to read, as in Vite (default: production)
  -h, --help

${c.bold("Settings")} (.env.local)
  CHRONICLE_DIR          the vault's chronicle folder — the only folder ever read
  CHRONICLE_STORE        local (default) · r2 from Phase 4
  CHRONICLE_STORE_DIR    local store folder (default: .chronicle-store)
`;

const GLOBAL = {
  mode: { type: "string" },
  help: { type: "boolean", short: "h" },
};

async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === "help" || name === "--help" || name === "-h") {
    console.log(HELP);
    return 0;
  }
  if (!COMMANDS[name]) throw new CliError(`Unknown command "${name}". Run with --help to see the commands.`, 2);

  const command = await COMMANDS[name]();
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
