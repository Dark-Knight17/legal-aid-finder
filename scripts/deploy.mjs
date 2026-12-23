// Deploy the site to Cloudflare Pages. The first run also creates the Pages project.
// The assistant's free default model goes through Civic Library's Worker, so that Worker must
// list this site in ALLOWED_ORIGINS (civic-library/proxy/wrangler.toml).
//
// Usage, from any folder, with Wrangler installed and logged in:
//   node scripts/deploy.mjs          test, build and deploy
//   node scripts/deploy.mjs --push   push main to GitHub first
//
// It stops at the first step that fails. The output also goes to deploy.log, which git ignores.

import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT = "legal-aid-finder";
const LOG = path.join(ROOT, "deploy.log");

/**
 * Print a line and add it to the log.
 *
 * :param text: The line.
 */
function say(text) {
  console.log(text);
  appendFileSync(LOG, `${text}\n`);
}

/**
 * Run one step, and stop the deploy if it fails.
 *
 * :param name: What the step does.
 * :param command: The fixed command line. It runs in a shell, because npm installs Wrangler on
 *   Windows as a .cmd file, which only a shell can start.
 * :param folder: The folder to run it in, from the repository root.
 * :return: What the command printed.
 */
function step(name, command, folder = ".") {
  say(`\n=== ${name}: ${command}`);
  const run = spawnSync(command, { cwd: path.join(ROOT, folder), shell: true, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  say(`${run.stdout || ""}${run.stderr || ""}`.trim());
  if (run.status !== 0) {
    say(`\nSTOPPED: "${name}" failed (exit ${run.status}). Nothing after it ran.`);
    process.exit(1);
  }
  return run.stdout || "";
}

writeFileSync(LOG, `Deploy started ${new Date().toISOString()}\n`);
step("Test", 'node --test "tests/*.test.mjs"');
if (process.argv.includes("--push")) {
  step("Push", "git push origin main");
}
step("Build", "node scripts/build-dist.mjs");
// Creating a project that is already there fails, so look first.
const projects = spawnSync("wrangler pages project list", { cwd: ROOT, shell: true, encoding: "utf8" });
if (projects.status !== 0) {
  say(`${projects.stdout}${projects.stderr}\nSTOPPED: could not list the Pages projects. Run "wrangler login" and try again.`);
  process.exit(1);
}
if (!new RegExp(`(^|[^a-z0-9-])${PROJECT}([^a-z0-9-]|$)`).test(projects.stdout)) {
  step("Create", `wrangler pages project create ${PROJECT} --production-branch main`);
}
const output = step("Site", `wrangler pages deploy dist --project-name ${PROJECT} --branch main`);
if (!output.includes(`${PROJECT}.pages.dev`)) {
  // Cloudflare adds letters to the address when another account already has the name.
  say(`\nCHECK: the site is deployed, but not at https://${PROJECT}.pages.dev. Its real address is above, and Civic Library links to the expected one.`);
  process.exit(1);
}
say(`\nDEPLOYED: https://${PROJECT}.pages.dev is live.`);
