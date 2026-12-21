/**
 * chronicle schedule                              show the scheduled batch job and its last output
 * chronicle schedule install [--at HH:MM] [--deploy]
 * chronicle schedule remove
 *
 * The optional batching timer: a Windows scheduled task on this laptop that runs
 * scripts/chronicle/batch.cmd once a day, so everything you wrote (on the laptop,
 * or on your phone through Obsidian Sync) goes out together. It never runs gc.
 *
 * The task runs as you, only while you're logged in, without a console window
 * (conhost --headless), and catches up after the laptop was off at the set time.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { REPO_ROOT } from "../lib/config.mjs";
import { CliError, c, log } from "../lib/ui.mjs";

export const options = {
  at: { type: "string" },
  deploy: { type: "boolean" },
};

const TASK = process.env.CHRONICLE_TASK_NAME || "Chronicle batch";
const SCRIPT = path.join(REPO_ROOT, "scripts", "chronicle", "batch.cmd");
export const LOG_FILE = path.join(REPO_ROOT, ".chronicle-batch.log");

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function schtasks(args) {
  const r = spawnSync("schtasks.exe", args, { encoding: "utf8", windowsHide: true });
  if (r.error) throw new CliError(`Couldn't run schtasks: ${r.error.message}`);
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

export function taskXml({ at, deploy, now = new Date() }) {
  const [h, m] = at.split(":");
  const p = (n) => String(n).padStart(2, "0");
  const start = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}T${p(h)}:${m}:00`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Chronicle: publish${deploy ? " and deploy" : ""} what changed in the vault. Created by "npm run chronicle -- schedule install"; remove with "schedule remove". Never runs gc.</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${start}</StartBoundary>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>conhost.exe</Command>
      <Arguments>--headless "${xml(SCRIPT)}"${deploy ? " --deploy" : ""}</Arguments>
      <WorkingDirectory>${xml(REPO_ROOT)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

function requireWindows() {
  if (process.platform === "win32") return;
  throw new CliError(
    "The scheduler is set up for Windows (Task Scheduler). Elsewhere, add a cron line instead, e.g.:\n" +
      `  30 21 * * *  cd ${REPO_ROOT} && node scripts/chronicle/cli.mjs batch --deploy >> .chronicle-batch.log 2>&1`
  );
}

function install({ at = "21:30", deploy = false }) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new CliError(`--at must be a 24-hour time like 21:30, got "${at}".`, 2);
  if (!fs.existsSync(SCRIPT)) throw new CliError(`Missing ${SCRIPT}.`);
  const file = path.join(os.tmpdir(), `chronicle-task-${process.pid}.xml`);
  // Task Scheduler expects the XML as UTF-16 with a byte-order mark.
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(taskXml({ at, deploy }), "utf16le")]));
  try {
    const r = schtasks(["/Create", "/TN", TASK, "/XML", file, "/F"]);
    if (!r.ok) throw new CliError(`Task Scheduler refused the task:\n  ${r.out}`);
  } finally {
    fs.rmSync(file, { force: true });
  }
  log(`${c.green("✓")} Scheduled "${TASK}": every day at ${at}, ${deploy ? "publish + deploy" : "publish only (add --deploy to put it live too)"}.`);
  log(c.dim("  Runs only while you're logged in; if the laptop was off at that time, it runs when it can."));
  log(c.dim(`  Output: ${path.relative(process.cwd(), LOG_FILE) || LOG_FILE} · check it with: npm.cmd run chronicle -- schedule`));
  log(c.dim("  Run it now: schtasks /Run /TN \"" + TASK + "\"  · stop it: npm.cmd run chronicle -- schedule remove"));
}

function remove() {
  const r = schtasks(["/Delete", "/TN", TASK, "/F"]);
  if (!r.ok) {
    if (/cannot find|does not exist/i.test(r.out)) {
      log(`No "${TASK}" task — nothing to remove.`);
      return;
    }
    throw new CliError(`Couldn't remove the task:\n  ${r.out}`);
  }
  log(`${c.green("✓")} Removed "${TASK}". Nothing is published automatically any more.`);
}

function status() {
  const r = schtasks(["/Query", "/TN", TASK, "/FO", "LIST", "/V"]);
  if (!r.ok) {
    log(`No "${TASK}" task. Set one up with: npm.cmd run chronicle -- schedule install --at 21:30 --deploy`);
  } else {
    const field = (name) => new RegExp(`^${name}:\\s*(.*)$`, "mi").exec(r.out)?.[1]?.trim() ?? "?";
    log(`${c.bold(TASK)}`);
    log(`  status     ${field("Status")}`);
    log(`  next run   ${field("Next Run Time")}`);
    // 267011 (0x41303) is Task Scheduler's "has not yet run".
    const result = field("Last Result");
    log(`  last run   ${result === "267011" ? "never" : `${field("Last Run Time")} ${c.dim(`(result ${result === "0" ? "ok" : result})`)}`}`);
    log(`  runs       ${field("Task To Run")}`);
  }
  let text = "";
  try {
    text = fs.readFileSync(LOG_FILE, "utf8");
  } catch {
    /* no runs yet */
  }
  const runs = text.split(/\r?\n(?=── Chronicle batch)/);
  const last = runs[runs.length - 1]?.trim();
  if (last) log(`\n${c.bold("Last batch output")} ${c.dim(path.basename(LOG_FILE))}\n${last.split(/\r?\n/).slice(-25).map((l) => `  ${l}`).join("\n")}`);
}

export async function run({ values, positionals }) {
  const action = positionals[0] ?? "status";
  if (!["status", "install", "remove"].includes(action)) throw new CliError(`Unknown schedule action "${action}" — use install, remove or status.`, 2);
  if (action !== "install" && (values.at || values.deploy)) throw new CliError("--at and --deploy only go with install.", 2);
  requireWindows();
  if (action === "install") install(values);
  else if (action === "remove") remove();
  else status();
  return 0;
}
