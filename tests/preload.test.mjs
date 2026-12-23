// The page asks for its scripts and data at once, so a slow connection does not wait for each in turn.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { test } from "node:test";

const site = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, site), "utf8");
const page = read("index.html");
const listed = (rel) => [...page.matchAll(new RegExp(`<link rel="${rel}" href="([^"]+)"`, "g"))].map((m) => m[1]);

test("index.html preloads every script the page imports, and no other", () => {
  const entries = ["js/app.js", "site.js", "runtime/index.js", "site-actions.js"];
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    for (const [, path] of read(file).matchAll(/^\s*(?:import|export)\b(?:[^;"'()]*?\bfrom)?\s*["'](\.[^"']+)["']/gm)) {
      queue.push(posix.join(posix.dirname(file), path));
    }
  }
  assert.deepEqual(listed("modulepreload").sort(), [...seen].filter((f) => f !== "js/app.js" && f !== "site.js").sort());
});

test("every preloaded file exists", () => {
  for (const file of listed("preload")) {
    assert.ok(existsSync(new URL(file, site)), file);
  }
});
