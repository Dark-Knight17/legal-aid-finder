// Build the public static bundle in dist/ for Cloudflare Pages.
// Copies only the files visitors and other agentic sites should fetch, leaving out source
// tools, saved pages, editor folders and git metadata.
//
// Usage:
//   node scripts/build-dist.mjs

import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Copies the allow-listed public files and folders of Legal Aid Finder into dist/.
 */
export class DistBuilder {
  /**
   * Public top-level files to copy into dist/.
   */
  static PUBLIC_FILES = [
    "index.html",
    "styles.css",
    "favicon.svg",
    "social.png",
    "404.html",
    "_headers",
    "agent-manifest.json",
    "legal_aid_finder.network.json",
    "links.json",
    "agent-mcp.json",
    "site.js",
    "site-actions.js",
  ];

  /**
   * Public top-level directories to copy recursively into dist/.
   */
  static PUBLIC_DIRS = [
    "js",
    "data",
    "runtime",
    "bridge",
    "fonts",
    ".well-known",
  ];

  /**
   * Resolve the repository root from this script's location.
   *
   * :return: Absolute path to the repository root.
   */
  static repoRoot() {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  }

  /**
   * Clean dist/, and copy every allow-listed public file and folder into it.
   *
   * :param root: Absolute path to the repository root.
   * :return: The absolute path to the built dist/ folder and count of top-level entries copied.
   */
  static async build(root = DistBuilder.repoRoot()) {
    const outDir = path.join(root, "dist");
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });

    for (const file of DistBuilder.PUBLIC_FILES) {
      const src = path.join(root, file);
      const info = await stat(src);
      if (!info.isFile()) {
        throw new Error(`Expected public file, found non-file: ${file}`);
      }
      await cp(src, path.join(outDir, file));
    }

    for (const dir of DistBuilder.PUBLIC_DIRS) {
      const src = path.join(root, dir);
      const info = await stat(src);
      if (!info.isDirectory()) {
        throw new Error(`Expected public directory, found non-directory: ${dir}`);
      }
      await cp(src, path.join(outDir, dir), { recursive: true });
    }

    const entries = await readdir(outDir);
    return { outDir, entries };
  }

  /**
   * Run the build from the command line and report what was written.
   *
   * :return: Process exit code (0 on success, 1 on failure).
   */
  static async main() {
    try {
      const { outDir, entries } = await DistBuilder.build();
      console.log(`Built ${outDir} with ${entries.length} entries: ${entries.sort().join(", ")}`);
      return 0;
    } catch (error) {
      console.error(`dist build failed: ${error.message}`);
      return 1;
    }
  }
}

process.exitCode = await DistBuilder.main();
