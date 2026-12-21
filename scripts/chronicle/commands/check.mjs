/**
 * chronicle check [--quiet]
 *
 * Validate the Chronicle folder. Exit code 1 when there are errors.
 */
import { openVault } from "../lib/vault.mjs";
import { runCheck } from "../lib/check.mjs";
import { c, log, fmtBytes, plural, localToday, printIssues, issueCounts } from "../lib/ui.mjs";

export const options = {
  quiet: { type: "boolean", short: "q" },
};

export function summaryLine(s) {
  return [
    plural(s.months, "month"),
    `${plural(s.entries, "entry", "entries")}${s.drafts ? ` (+${plural(s.drafts, "draft")})` : ""}`,
    plural(s.notes, "write-up"),
    plural(s.assets, "asset"),
    fmtBytes(s.bytes),
  ].join(" · ");
}

export function countsLine({ errors, warnings, notes }) {
  return [
    errors ? c.red(plural(errors, "error")) : c.green("0 errors"),
    warnings ? c.yellow(plural(warnings, "warning")) : "0 warnings",
    c.dim(plural(notes, "note")),
  ].join(" · ");
}

export async function run({ config, values }) {
  const vault = openVault(config.chronicleDir, { vaultDir: config.vaultDir });
  const { issues, summary } = runCheck(vault, { today: localToday() });
  const counts = issueCounts(issues);

  log(`${c.bold("Chronicle check")} ${c.dim(vault.root)}`);
  log(`  ${summaryLine(summary)}`);
  printIssues(issues, { levels: values.quiet ? ["error", "warn"] : ["error", "warn", "info"] });
  log(`\n${countsLine(counts)}`);
  return counts.errors ? 1 : 0;
}
