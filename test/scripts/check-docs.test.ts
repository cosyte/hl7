/**
 * Gate self-test for `scripts/check-docs.ts` (`pnpm check:docs`).
 *
 * Every acceptance rule of that script is a REFUSAL, and a refusal nobody exercises is a comment.
 * So each case here copies the real `docs-content/` into a temp tree, breaks exactly one thing,
 * runs the real check, and asserts BOTH a non-zero exit AND the identifying token the contract says
 * it must print (the path, the id, the code, or the line number). The clean copy is asserted to
 * pass first, so a case that reds for an unrelated reason is visible.
 *
 * Most cases call `checkDocs`, the function the command prints and exits with, in this process:
 * that saves starting Node and compiling the script for each case, which was the smaller part of this
 * suite's time (the larger was the script reading one reference page again for every link into it).
 * "The command" below spawns the script for what only a process shows: the exit code, which stream a line goes
 * to, the default paths, and that the script runs at all when Node is pointed at it. The two cases
 * that put a FIFO in the tree are spawned too, because a regression there hangs whoever opens it.
 *
 * SECURITY: every subprocess call here uses spawnSync with array args. No shell.
 *
 * PHI: `test/**` is a `pnpm phi-scan` walk root, so the violator sample values below are
 * ASSEMBLED from fragments rather than written as literal runs, the discipline
 * `test/scripts/phi-scan.test.ts` already uses. The bytes that reach the temp file are the full
 * violator (that is the point: the gate has to catch them); the bytes in this file are not.
 */

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { checkDocs } from "../../scripts/check-docs.js";
import { requireBinScript } from "../_helpers/bin-script.js";

const REPO_ROOT = process.cwd();
const CHECKER_PATH = join(REPO_ROOT, "scripts", "check-docs.ts");
// Spawned with the running Node rather than through `node_modules/.bin`, whose entry Node cannot
// start on Windows.
const TSX_CLI = requireBinScript(REPO_ROOT, "tsx");
const REAL_DOCS = join(REPO_ROOT, "docs-content");

/** A violator identity, assembled so this file's own bytes carry no PHI-shaped run. */
const V = {
  ssn: ["123", "45", "6789"].join("-"),
  phone: ["617", "867", "5309"].join("-"),
  longDistancePhone: ["1", "617", "867", "5309"].join("-"),
  plusOnePhone: `+${["1", "617", "867", "5309"].join("-")}`,
  safePhone: ["617", "555", "0100"].join("-"),
  safeLongDistancePhone: ["1", "617", "555", "0100"].join("-"),
  email: ["records", "@", "clinic", "-example", ".", "invalid"].join(""),
  safeEmail: ["records", "@", "example", ".", "com"].join(""),
  /** An HL7 DTM to hour precision: ten unbroken digits, and not a telephone number. */
  dtm: "2026010112",
} as const;

interface RunResult {
  code: number;
  output: string;
}

const scratch: string[] = [];

function newTree(): string {
  const dir = mkdtempSync(join(tmpdir(), "hl7-check-docs-"));
  scratch.push(dir);
  const docs = join(dir, "docs-content");
  cpSync(REAL_DOCS, docs, { recursive: true });
  return docs;
}

/** A fresh copy of an already-prepared tree, so one prepared tree serves several runs. */
function newTreeFrom(prepared: string): string {
  const dir = mkdtempSync(join(tmpdir(), "hl7-check-docs-"));
  scratch.push(dir);
  const docs = join(dir, "docs-content");
  cpSync(prepared, docs, { recursive: true });
  return docs;
}

/** Check one docs tree in this process: the exit code and every line the command would print. */
function run(docs: string): RunResult {
  const r = checkDocs(["--docs", docs]);
  return { code: r.exitCode, output: [...r.stdout, ...r.stderr].join("\n") };
}

interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Run the script itself, the way `pnpm check:docs` does. */
function command(...args: string[]): CommandResult {
  return commandAt(CHECKER_PATH, ...args);
}

/** Run the script by another path that leads to it. */
function commandAt(script: string, ...args: string[]): CommandResult {
  const r = spawnSync(process.execPath, [TSX_CLI, script, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: false,
  });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** Whether the suite runs under Deno, as one CI job does. */
const ON_DENO = "Deno" in globalThis;

/**
 * Link `link` to the script, or skip the calling case where Windows refuses this account a symbolic
 * link (EPERM). Any other failure is a failure.
 */
function linkOrSkip(link: string, skip: (note: string) => never): void {
  try {
    symlinkSync(CHECKER_PATH, link);
  } catch (err) {
    const refused = err instanceof Error && "code" in err && err.code === "EPERM";
    if (process.platform !== "win32" || !refused) throw err;
    skip("this Windows account may not create symbolic links");
  }
}

/** What `checkDocs` says the command prints and exits with, as a process shows it. */
function predicted(...args: string[]): CommandResult {
  const r = checkDocs(args);
  const text = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join("");
  return { code: r.exitCode, stdout: text(r.stdout), stderr: text(r.stderr) };
}

function page(docs: string, name: string): string {
  return readFileSync(join(docs, name), "utf8");
}

function rewrite(docs: string, name: string, from: string, to: string): void {
  const text = page(docs, name);
  expect(text).toContain(from);
  writeFileSync(join(docs, name), text.replace(from, to));
}

afterEach(() => {
  for (const dir of scratch.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("check:docs on the delivered tree", () => {
  it("passes over the real docs-content/", () => {
    const r = run(newTree());
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });
});

// Each start below names no file in `process.argv[1]`, so the script has to run: not running would
// exit 0 with nothing printed. Standard input is not here, since the script finds its repository from
// its own path and fails at once without one.
describe("the command, started without naming the script's file", () => {
  /** Start tsx with `args` in `cwd`. */
  function start(cwd: string, ...args: string[]): CommandResult {
    const r = spawnSync(process.execPath, [TSX_CLI, ...args], { cwd, encoding: "utf8" });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }

  // Skipped on Deno, which does not load the module: it ignores `--import` beside `-e`, and it has no
  // `import()` in the inline script it runs for tsx.
  it.skipIf(ON_DENO)("runs by --import, ahead of an inline script", () => {
    const r = start(REPO_ROOT, "--import", "./scripts/check-docs.ts", "-e", "0");
    expect(r).toEqual(predicted());
  });

  it.skipIf(ON_DENO)("runs by an import() in an inline script", () => {
    const r = start(REPO_ROOT, "-e", 'import("./scripts/check-docs.ts")');
    expect(r).toEqual(predicted());
  });

  // Skipped on Deno, which will not start a folder's name.
  it.skipIf(ON_DENO)("runs by its name without the extension, beside a folder of that name", () => {
    const root = join(newTree(), "..");
    mkdirSync(join(root, "scripts", "check-docs"), { recursive: true });
    cpSync(CHECKER_PATH, join(root, "scripts", "check-docs.ts"));
    writeFileSync(join(root, "package.json"), '{ "type": "module" }\n');
    const r = start(root, "scripts/check-docs");
    // This tree has no `src/`, so a run says it cannot read the registries there.
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("check-docs: cannot read");
  });

  it("does not run when another script file imports it", () => {
    const importer = join(newTree(), "..", "importer.mts");
    writeFileSync(importer, `await import(${JSON.stringify(pathToFileURL(CHECKER_PATH).href)});\n`);
    expect(start(REPO_ROOT, importer)).toEqual({ code: 0, stdout: "", stderr: "" });
  });
});

describe("the command", () => {
  it("exits 0 over the default paths, with the one OK line on stdout", () => {
    const r = command();
    expect(r).toEqual({ code: 0, stdout: `check-docs: OK (${REAL_DOCS})\n`, stderr: "" });
    expect(r).toEqual(predicted());
  });

  it("exits 1 on violations, every line on stderr and nothing on stdout", () => {
    const docs = newTree();
    rewrite(docs, "quickstart.md", "sidebar_label: Quickstart\n", "");
    rewrite(docs, "intro.md", "id: intro", "id: introduction");
    const r = command("--docs", docs);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain('frontmatter omits "sidebar_label"');
    expect(r.stderr).toContain("check-docs: FAILED with 2 violation(s)\n");
    expect(r).toEqual(predicted("--docs", docs));
  });

  it("exits 1 on a docs directory that does not exist", () => {
    const dir = mkdtempSync(join(tmpdir(), "hl7-check-docs-"));
    scratch.push(dir);
    const r = command("--docs", join(dir, "absent"));
    expect(r.code).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("cannot be enumerated");
    expect(r).toEqual(predicted("--docs", join(dir, "absent")));
  });

  it("exits 1 with one line, not a stack, when a source registry cannot be read", () => {
    const missing = join(REPO_ROOT, "no-such-registry.ts");
    const r = command("--errors", missing);
    expect(r).toEqual({ code: 1, stdout: "", stderr: `check-docs: cannot read ${missing}\n` });
    expect(r).toEqual(predicted("--errors", missing));
  });

  it("exits 1 on an unknown option", () => {
    const r = command("--doc", REAL_DOCS);
    expect(r).toEqual({ code: 1, stdout: "", stderr: "check-docs: unknown option --doc\n" });
    expect(r).toEqual(predicted("--doc", REAL_DOCS));
  });

  // The script decides whether it is the command by comparing paths. If it decided wrongly it would
  // check nothing and exit 0, so each other way to name it runs over a tree with a violation.
  //
  // Skipped on Deno, where neither way reaches the comparison these cases are for: Deno names a linked
  // script by the link on both sides of it, and will not start a file named without its extension.
  it.skipIf(ON_DENO)(
    "still checks when it is started through a symbolic link (skipped where Windows refuses one)",
    ({ skip }) => {
      const docs = newTree();
      rewrite(docs, "intro.md", "id: intro", "id: introduction");
      const link = join(docs, "..", "linked-check-docs.ts");
      linkOrSkip(link, skip);
      const r = commandAt(link, "--docs", docs);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain('id is "introduction" but the basename is "intro"');
      expect(r).toEqual(predicted("--docs", docs));
    },
  );

  it.skipIf(ON_DENO)("still checks when it is started by its path without the extension", () => {
    const docs = newTree();
    rewrite(docs, "intro.md", "id: intro", "id: introduction");
    const r = commandAt(CHECKER_PATH.replace(/\.ts$/, ""), "--docs", docs);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('id is "introduction" but the basename is "intro"');
    expect(r).toEqual(predicted("--docs", docs));
  });
});

describe("two checks in one process", () => {
  it("carries no violation from one tree into the next", () => {
    const broken = newTree();
    rewrite(broken, "intro.md", "id: intro", "id: introduction");
    const first = run(broken);
    expect(first.code).toBe(1);
    expect(run(newTree())).toMatchObject({ code: 0 });
    expect(run(broken)).toEqual(first);
  });

  it("refuses an option with no path after it", () => {
    expect(checkDocs(["--docs"])).toEqual({
      exitCode: 1,
      stdout: [],
      stderr: ["check-docs: --docs requires a path argument"],
    });
  });
});

describe("frontmatter refusals", () => {
  it("refuses a page whose block omits a required key, naming the file", () => {
    const docs = newTree();
    rewrite(docs, "quickstart.md", "sidebar_label: Quickstart\n", "");
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("sidebar_label");
  });

  it("refuses a page with no frontmatter block at all, naming the file", () => {
    const docs = newTree();
    const text = page(docs, "installation.md");
    writeFileSync(join(docs, "installation.md"), text.slice(text.indexOf("\n---\n") + 5));
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("installation.md");
    expect(r.output).toContain("no YAML frontmatter block");
  });

  it("refuses an id that differs from the basename, naming the file", () => {
    const docs = newTree();
    rewrite(docs, "intro.md", "id: intro", "id: introduction");
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("intro.md");
    expect(r.output).toContain("introduction");
  });

  it("refuses an empty description, naming the file", () => {
    const docs = newTree();
    rewrite(
      docs,
      "performance.md",
      /description: "[^"]*"/.exec(page(docs, "performance.md"))?.[0] ?? "",
      'description: ""',
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("performance.md");
    expect(r.output).toContain("description is empty");
  });

  it("refuses a description over 160 characters, naming the file", () => {
    const docs = newTree();
    const current = /description: "[^"]*"/.exec(page(docs, "troubleshooting.md"))?.[0] ?? "";
    rewrite(docs, "troubleshooting.md", current, `description: "${"a".repeat(161)}"`);
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("troubleshooting.md");
    expect(r.output).toContain("161 characters");
  });

  it("refuses an unparseable block as unparseable, not as a missing one", () => {
    const docs = newTree();
    rewrite(docs, "quickstart.md", "title: Quickstart", "title Quickstart");
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("not parseable YAML");
    expect(r.output).not.toContain("no YAML frontmatter block");
  });

  /**
   * The reader is an allow-list, so the cases that matter are blocks a real YAML parser REJECTS.
   * Each of these is a shape js-yaml refuses; accepting one would ship a bundle the site cannot
   * render while this gate called it clean. `title` is quoted on every spec-notes page here for
   * exactly the first reason.
   */
  const UNPARSEABLE: readonly (readonly [string, string, string, string])[] = [
    [
      "an unquoted plain scalar carrying a colon and a space",
      "intro.md",
      "title: Getting started",
      "title: Getting started: a tour",
    ],
    ["an unterminated flow sequence", "quickstart.md", "title: Quickstart", "title: [Quickstart"],
    ["an unterminated flow mapping", "installation.md", "title: Installation", "title: {a: b"],
    [
      "a reserved indicator opening a plain scalar",
      "performance.md",
      "title: Performance",
      "title: @Performance",
    ],
    [
      "an alias to an anchor nothing defines",
      "troubleshooting.md",
      "title: Troubleshooting",
      "title: *nowhere",
    ],
    [
      "a double-quoted value that is never closed",
      "quickstart.md",
      "title: Quickstart",
      'title: "Quickstart',
    ],
    [
      "a single-quoted value that is never closed",
      "quickstart.md",
      "title: Quickstart",
      "title: 'Quickstart",
    ],
  ];

  for (const [label, file, from, to] of UNPARSEABLE) {
    it(`refuses ${label}, naming the file`, () => {
      const docs = newTree();
      rewrite(docs, file, from, to);
      const r = run(docs);
      expect(r.code).not.toBe(0);
      expect(r.output).toContain(file);
      expect(r.output).toContain("not parseable YAML");
      expect(r.output).not.toContain("no YAML frontmatter block");
    });
  }

  /**
   * A dropped space is the most ordinary frontmatter typo there is, and it is not a mapping entry:
   * YAML reads `id:intro` as the plain scalar "id:intro", and a document that opens with a scalar
   * and continues with a mapping is a parse error. The value reader cannot see it, because the
   * split that feeds the reader happens first. Every required key gets its own case.
   */
  for (const key of ["id", "title", "sidebar_label", "description"]) {
    it(`refuses "${key}:" written with no space after its colon, naming the file`, () => {
      const docs = newTree();
      const line = new RegExp(`^${key}: (.*)$`, "m").exec(page(docs, "quickstart.md"))?.[0] ?? "";
      expect(line).not.toBe("");
      rewrite(docs, "quickstart.md", line, line.replace(`${key}: `, `${key}:`));
      const r = run(docs);
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("quickstart.md");
      expect(r.output).toContain("not parseable YAML");
      expect(r.output).not.toContain("no YAML frontmatter block");
    });
  }

  it("refuses a forbidden key hidden behind a spaceless colon on the line above", () => {
    const docs = newTree();
    rewrite(docs, "intro.md", "id: intro", "id:intro\nsidebar_position: 1");
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("intro.md");
    expect(r.output).toContain("not parseable YAML");
  });

  it("still accepts the quoted and plain values the delivered pages use", () => {
    const docs = newTree();
    rewrite(docs, "intro.md", "title: Getting started", 'title: "Getting started: a tour"');
    rewrite(docs, "quickstart.md", "title: Quickstart", "title: Quickstart (v2.x)");
    const r = run(docs);
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  /** The rule is about the colon that ENDS THE KEY, not about every colon on the line. */
  it("still accepts a value whose own colon carries no space, which YAML allows", () => {
    const docs = newTree();
    rewrite(docs, "quickstart.md", "title: Quickstart", "title: Quickstart v2:5");
    const r = run(docs);
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("refuses a stray sidebar_position, naming the file", () => {
    const docs = newTree();
    rewrite(
      docs,
      "intro.md",
      "title: Getting started",
      "title: Getting started\nsidebar_position: 1",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("intro.md");
    expect(r.output).toContain("sidebar_position");
  });
});

describe("sidebar refusals", () => {
  it("refuses an id with no matching page, printing the id", () => {
    const docs = newTree();
    rewrite(docs, "sidebars.json", '"intro",', '"intro",\n    "no-such-page",');
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("no-such-page");
  });

  it("refuses a page no sidebar entry reaches, printing the path", () => {
    const docs = newTree();
    rewrite(docs, "sidebars.json", '"spec-notes-differential"\n', '"spec-notes-nte"\n');
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("spec-notes-differential.md");
    expect(r.output).toContain("not reachable from sidebars.json");
  });
});

describe("link refusals", () => {
  it("refuses an extensionless internal link, printing the file and the link text", () => {
    const docs = newTree();
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[Guides](./troubleshooting)",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("[Guides](./troubleshooting)");
  });

  it("refuses a dangling internal link, printing the file and the link text", () => {
    const docs = newTree();
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[Guides](./guides-gone.md)",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("resolves to no page");
  });

  /**
   * Prose here wraps at the column limit, so a link's TEXT routinely straddles a line break:
   * several pages carry one. A per-line scan sees no link on either half, which
   * would hide an extensionless or dangling target from every rule above.
   */
  it("refuses an extensionless link whose text wraps across a line break", () => {
    const docs = newTree();
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[The\nGuides](./troubleshooting)",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("[The Guides](./troubleshooting)");
  });

  it("refuses a dangling link whose text wraps across a line break", () => {
    const docs = newTree();
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[The\nGuides](./guides-gone.md)",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("resolves to no page");
  });

  it("reports the line the wrapped link opens on, not the line its target sits on", () => {
    const docs = newTree();
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[Wrapped\nGuides](./troubleshooting)",
    );
    const opensOn =
      page(docs, "quickstart.md")
        .split("\n")
        .findIndex((l) => l.includes("[Wrapped")) + 1;
    expect(opensOn).toBeGreaterThan(0);
    const r = run(docs);
    expect(r.output).toContain(`quickstart.md:${String(opensOn)}:`);
  });

  /**
   * CommonMark's other link form. `[text][label]`, `[text][]` and a bare `[text]` all take their
   * target from a link reference definition written elsewhere in the file, render as exactly the
   * same anchor as the inline form, and are invisible to a pattern that only knows `](`. A form
   * the scan cannot see is a form no rule below reaches, so each spelling gets its own case.
   */
  describe("reference-style links", () => {
    function withReference(docs: string, usage: string, definition: string): RunResult {
      rewrite(docs, "quickstart.md", "[Troubleshooting](./troubleshooting.md)", usage);
      const path = join(docs, "quickstart.md");
      writeFileSync(path, `${page(docs, "quickstart.md")}\n${definition}\n`);
      return run(docs);
    }

    it("refuses a full reference whose definition omits .md, printing the file and text", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides][gv]", "[gv]: ./troubleshooting");
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("quickstart.md");
      expect(r.output).toContain("[Guides][gv]");
      expect(r.output).toContain("./troubleshooting");
    });

    it("refuses a full reference whose definition resolves to no page", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides][gv]", "[gv]: ./guides-gone.md");
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("quickstart.md");
      expect(r.output).toContain("resolves to no page");
    });

    it("refuses a collapsed reference that omits .md", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides][]", "[Guides]: ./troubleshooting");
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("./troubleshooting");
    });

    it("refuses a shortcut reference that resolves to no page", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides]", "[Guides]: ./guides-gone.md");
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("resolves to no page");
    });

    /** Labels match case-insensitively with internal whitespace collapsed. */
    it("resolves a label whose case and spacing differ from its definition", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides][The\nGuide]", "[the guide]: ./troubleshooting");
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("./troubleshooting");
    });

    /** The refusing direction must not swallow the form's legitimate use. */
    it("accepts a reference link whose definition is well formed", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides][gv]", "[gv]: ./troubleshooting.md");
      expect(r.output).toContain("check-docs: OK");
      expect(r.code).toBe(0);
    });

    it("accepts a reference definition that leaves the bundle", () => {
      const docs = newTree();
      const r = withReference(docs, "[Guides][gv]", "[gv]: https://example.com/guides");
      expect(r.output).toContain("check-docs: OK");
      expect(r.code).toBe(0);
    });

    /** Brackets nothing defines are literal text in CommonMark, not a dangling link. */
    it("does not read brackets with no definition as a link", () => {
      const docs = newTree();
      rewrite(
        docs,
        "quickstart.md",
        "[Troubleshooting](./troubleshooting.md)",
        "[Guides][nowhere]",
      );
      const r = run(docs);
      expect(r.output).toContain("check-docs: OK");
      expect(r.code).toBe(0);
    });

    /** `[a][b]` with `b` undefined is literal, and its inner `[b](...)` is still a real link. */
    it("still sees an inline link that follows an unresolved reference bracket", () => {
      const docs = newTree();
      rewrite(
        docs,
        "quickstart.md",
        "[Troubleshooting](./troubleshooting.md)",
        "[see][Guides](./troubleshooting)",
      );
      const r = run(docs);
      expect(r.code).not.toBe(0);
      expect(r.output).toContain("[Guides](./troubleshooting)");
    });

    /** An unreferenced definition renders nothing, but it is still a target in a shipped page. */
    it("refuses a definition nothing references, naming its line", () => {
      const docs = newTree();
      const path = join(docs, "quickstart.md");
      writeFileSync(path, `${page(docs, "quickstart.md")}\n[unused]: ./guides-gone.md\n`);
      const definedOn =
        page(docs, "quickstart.md")
          .split("\n")
          .findIndex((l) => l.startsWith("[unused]:")) + 1;
      const r = run(docs);
      expect(r.code).not.toBe(0);
      expect(r.output).toContain(`quickstart.md:${String(definedOn)}:`);
      expect(r.output).toContain("unreferenced definition");
    });

    it("leaves a reference-style image alone but refuses a real link to the same asset", () => {
      const asImage = newTree();
      const image = withReference(asImage, "![A diagram][d]", "[d]: ./diagram.png");
      expect(image.output).toContain("check-docs: OK");
      expect(image.code).toBe(0);

      const asLink = newTree();
      const link = withReference(asLink, "[A diagram][d]", "[d]: ./diagram.png");
      expect(link.code).not.toBe(0);
      expect(link.output).toContain("./diagram.png");
    });
  });

  it("leaves an image alone but still refuses a real link to the same asset", () => {
    const withImage = newTree();
    rewrite(
      withImage,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "![A diagram](./diagram.png)",
    );
    const image = run(withImage);
    expect(image.output).toContain("check-docs: OK");
    expect(image.code).toBe(0);

    const withLink = newTree();
    rewrite(
      withLink,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[A diagram](./diagram.png)",
    );
    const link = run(withLink);
    expect(link.code).not.toBe(0);
    expect(link.output).toContain("./diagram.png");
  });
});

/**
 * Links into the generated API reference. The reference lives one level down, in
 * `docs-content/api/`, which the reference generator owns: a how-to guide links the entries it
 * uses as `./api/src/README.md#parsehl7`. Such a link names a FILE and an ANCHOR, and both break
 * silently when an export is renamed or removed and the reference is regenerated, so the gate
 * resolves both. The anchor is the heading's slug as the docs site computes it: lower case, the
 * punctuation dropped, spaces turned to hyphens, and a repeated heading numbered from `-1`.
 */
describe("links into the generated reference", () => {
  /** Point the quickstart's first onward link at `target` instead. */
  function linkTo(docs: string, target: string): RunResult {
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      `[the reference](${target})`,
    );
    return run(docs);
  }

  /** Add a generated page of our own, so a heading's exact text is under the test's control. */
  function withApiPage(docs: string, name: string, body: string): void {
    mkdirSync(join(docs, "api", "nested"), { recursive: true });
    writeFileSync(join(docs, "api", name), body);
  }

  it("accepts a link to a reference page and one of its headings", () => {
    const r = linkTo(newTree(), "./api/src/README.md#parsehl7");
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("accepts a link to a reference page with no anchor", () => {
    const r = linkTo(newTree(), "./api/README.md");
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("refuses a link to a reference page the generator did not write", () => {
    const r = linkTo(newTree(), "./api/functions/parseHL7.md");
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("quickstart.md");
    expect(r.output).toContain("[the reference](./api/functions/parseHL7.md)");
    expect(r.output).toContain("resolves to no page in docs-content/api/");
  });

  it("refuses an anchor no heading on the reference page carries", () => {
    const r = linkTo(newTree(), "./api/src/README.md#parsehl8");
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("[the reference](./api/src/README.md#parsehl8)");
    expect(r.output).toContain("names no heading on that reference page");
  });

  it.each([
    ["climbs out of the reference folder", "./api/../intro.md"],
    ["names the reference folder through a dot folder", "./api/./README.md"],
    ["starts one folder up", "../api/README.md"],
    ["leaves .md off a reference page", "./api/README"],
    ["ends in another extension", "./api/README.mdx"],
    ["ends in an empty anchor", "./api/README.md#"],
  ])("refuses a link that %s", (_, target) => {
    const r = linkTo(newTree(), target);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain(`[the reference](${target})`);
    expect(r.output).toContain("is not written as ./<basename>.md or ./api/<page>.md");
  });

  it("refuses a link to a reference folder rather than a page", () => {
    const docs = newTree();
    mkdirSync(join(docs, "api", "folder.md"), { recursive: true });
    const r = linkTo(docs, "./api/folder.md");
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("resolves to no page in docs-content/api/");
  });

  it("refuses a FIFO named like a reference page at once, rather than waiting on it", () => {
    if (process.platform === "win32") return; // no mkfifo
    const docs = newTree();
    if (spawnSync("mkfifo", [join(docs, "api", "pipe.md")]).status !== 0) return; // no mkfifo here
    rewrite(
      docs,
      "quickstart.md",
      "[Troubleshooting](./troubleshooting.md)",
      "[the reference](./api/pipe.md)",
    );
    const r = spawnSync(process.execPath, [TSX_CLI, CHECKER_PATH, "--docs", docs], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      shell: false,
      timeout: 30_000,
    });
    expect(r.error).toBeUndefined();
    expect(r.status).not.toBe(0);
    expect(`${r.stdout ?? ""}${r.stderr ?? ""}`).toContain(
      "resolves to no page in docs-content/api/",
    );
  });

  it("resolves a page in a subfolder of the reference", () => {
    const docs = newTree();
    withApiPage(docs, "nested/page.md", "# Page\n\n## Deep heading\n");
    const r = linkTo(docs, "./api/nested/page.md#deep-heading");
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("resolves a page two folders down, where the generator puts a namespace", () => {
    const r = linkTo(newTree(), "./api/src/namespaces/text.md#references");
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("slugs a heading as the site does: escapes, code, punctuation and case", () => {
    const docs = newTree();
    withApiPage(
      docs,
      "slugs.md",
      "# Slugs\n\n### ACK\\_CODES\n\n### `buildAck()`\n\n## Two words, here\n\n## Re-export 2\n",
    );
    for (const anchor of ["ack_codes", "buildack", "two-words-here", "re-export-2"]) {
      const r = linkTo(newTreeFrom(docs), `./api/slugs.md#${anchor}`);
      expect(r.output, anchor).toContain("check-docs: OK");
    }
  });

  it("numbers a repeated heading from -1, and refuses a number past the last", () => {
    const docs = newTree();
    withApiPage(docs, "repeats.md", "# Repeats\n\n## Example\n\n## Example\n");
    expect(linkTo(newTreeFrom(docs), "./api/repeats.md#example").code).toBe(0);
    expect(linkTo(newTreeFrom(docs), "./api/repeats.md#example-1").code).toBe(0);
    const past = linkTo(newTreeFrom(docs), "./api/repeats.md#example-2");
    expect(past.code).not.toBe(0);
    expect(past.output).toContain("names no heading on that reference page");
  });

  it.each([
    ["backtick", "```bash\n# not a heading\n```\n"],
    ["tilde", "~~~\n# not a heading\n~~~\n"],
  ])("does not read a line inside a %s code block as a heading", (_, block) => {
    const docs = newTree();
    withApiPage(docs, "fenced.md", `# Fenced\n\n${block}`);
    const r = linkTo(docs, "./api/fenced.md#not-a-heading");
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("names no heading on that reference page");
  });

  it("does not read a hash inside a line as a heading", () => {
    const docs = newTree();
    withApiPage(docs, "hash.md", "# Hash\n\nC # not a heading\n");
    const r = linkTo(docs, "./api/hash.md#not-a-heading");
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("names no heading on that reference page");
  });

  it("reads a heading again after a code block closes", () => {
    const docs = newTree();
    withApiPage(
      docs,
      "after.md",
      "# After\n\n```ts\nconst a = 1;\n```\n\nA line that mentions ``` in passing.\n\n## Later\n",
    );
    const r = linkTo(docs, "./api/after.md#later");
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });
});

describe("code contract refusals", () => {
  it("refuses a code the source defines but the reference page omits, printing the code", () => {
    const docs = newTree();
    // Every mention goes, so the page names the code nowhere.
    const text = page(docs, "warning-and-fatal-codes.md");
    expect(text).toContain("`HL7_SEGMENT_CASE`");
    writeFileSync(
      join(docs, "warning-and-fatal-codes.md"),
      text.replaceAll("`HL7_SEGMENT_CASE`", "`SEGMENT__CASE`"),
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("HL7_SEGMENT_CASE is defined in the source registries but absent");
  });

  it("refuses a code on the page that no source registry defines, printing the code", () => {
    const docs = newTree();
    rewrite(
      docs,
      "warning-and-fatal-codes.md",
      "## Fatals",
      "## Fatals\n\nSee also `INVENTED_CODE`.",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain(
      "INVENTED_CODE is written on this page but no source registry defines it",
    );
  });

  it("refuses a code listed with too little prose beside it, printing the code", () => {
    const docs = newTree();
    const text = page(docs, "warning-and-fatal-codes.md");
    const row = /\|\s*`HL7_SEGMENT_CASE`\s*\|[^\n]*\n/.exec(text)?.[0] ?? "";
    expect(row).not.toBe("");
    writeFileSync(
      join(docs, "warning-and-fatal-codes.md"),
      text.replace(row, "| `HL7_SEGMENT_CASE` | see above |\n"),
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("HL7_SEGMENT_CASE carries fewer than 40 characters of prose");
  });

  it("refuses troubleshooting.md when it drops the link to the reference", () => {
    const docs = newTree();
    rewrite(
      docs,
      "troubleshooting.md",
      "[Warning and fatal codes](./warning-and-fatal-codes.md)",
      "the reference page",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("no link to the code reference");
  });

  it("refuses troubleshooting.md when it sends per-code questions to another page", () => {
    const docs = newTree();
    rewrite(
      docs,
      "troubleshooting.md",
      "[Warning and fatal codes](./warning-and-fatal-codes.md) for what each one\nmeans.",
      "[Warning and fatal codes](./warning-and-fatal-codes.md).\n\nSee [Core Concepts](./spec-notes-primer.md) for what each one means.",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("per-code meanings");
    expect(r.output).toContain("./spec-notes-primer.md");
  });

  /**
   * The same defect written as a reference link, with the target defined at the FOOT of the page
   * rather than beside the sentence. The paragraph scan has to resolve labels against the whole
   * file or this pointer is invisible to it.
   */
  it("refuses a per-code pointer written as a reference link defined elsewhere", () => {
    const docs = newTree();
    rewrite(
      docs,
      "troubleshooting.md",
      "[Warning and fatal codes](./warning-and-fatal-codes.md) for what each one\nmeans.",
      "[Warning and fatal codes](./warning-and-fatal-codes.md).\n\nSee [Core Concepts][cc] for what each one means.",
    );
    const path = join(docs, "troubleshooting.md");
    writeFileSync(path, `${page(docs, "troubleshooting.md")}\n[cc]: ./spec-notes-primer.md\n`);
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("per-code meanings");
    expect(r.output).toContain("./spec-notes-primer.md");
  });

  /** And the required link itself may be written that way, so the rule cannot only see `](`. */
  it("accepts troubleshooting's link to the reference page written as a reference link", () => {
    const docs = newTree();
    rewrite(
      docs,
      "troubleshooting.md",
      "[Warning and fatal codes](./warning-and-fatal-codes.md)",
      "[Warning and fatal codes][wfc]",
    );
    const path = join(docs, "troubleshooting.md");
    writeFileSync(
      path,
      `${page(docs, "troubleshooting.md")}\n[wfc]: ./warning-and-fatal-codes.md\n`,
    );
    const r = run(docs);
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  /** The phrase list is an approximation; it has to admit the ordinary spellings of the ask. */
  it("reads 'the meaning of the codes' as a per-code pointer", () => {
    const docs = newTree();
    rewrite(
      docs,
      "troubleshooting.md",
      "[Warning and fatal codes](./warning-and-fatal-codes.md) for what each one\nmeans.",
      "[Warning and fatal codes](./warning-and-fatal-codes.md).\n\nFor the meaning of the codes see [Core Concepts](./spec-notes-primer.md).",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("per-code meanings");
    expect(r.output).toContain("./spec-notes-primer.md");
  });

  /** The original defect, reintroduced with the link text wrapped. It must still be caught. */
  it("refuses a per-code pointer to another page when the link text wraps", () => {
    const docs = newTree();
    rewrite(
      docs,
      "troubleshooting.md",
      "[Warning and fatal codes](./warning-and-fatal-codes.md) for what each one\nmeans.",
      "[Warning and fatal codes](./warning-and-fatal-codes.md).\n\nSee [Core\nConcepts](./spec-notes-primer.md) for what each one means.",
    );
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("per-code meanings");
    expect(r.output).toContain("./spec-notes-primer.md");
  });
});

describe("sample-data floor", () => {
  const MSH = "MSH|^~\\&|LAB|MAIN|EHR|REF|20260419143000||ADT^A01|EX1|P|2.5";

  function withSample(docs: string, sample: string): RunResult {
    const text = page(docs, "quickstart.md");
    writeFileSync(
      join(docs, "quickstart.md"),
      `${text}\n\n\`\`\`text\n${MSH}\n${sample}\n\`\`\`\n`,
    );
    return run(docs);
  }

  it("refuses a nine-digit dashed identifier on an HL7-shaped line, printing file and line", () => {
    const docs = newTree();
    const r = withSample(docs, `PID|1||${V.ssn}^^^HOSP^SS||Doe^John`);
    expect(r.code).not.toBe(0);
    expect(r.output).toMatch(/quickstart\.md:\d+:/);
    expect(r.output).toContain("nine-digit dashed identifier");
  });

  it("refuses a telephone number whose exchange is not 555, printing file and line", () => {
    const docs = newTree();
    const r = withSample(docs, `PID|1||MRN12345^^^HOSP^MR||Doe^John|||||||${V.phone}`);
    expect(r.code).not.toBe(0);
    expect(r.output).toMatch(/quickstart\.md:\d+:/);
    expect(r.output).toContain("exchange is not 555");
  });

  it("refuses an email address outside the example domains, printing file and line", () => {
    const docs = newTree();
    const r = withSample(
      docs,
      `PID|1||MRN12345^^^HOSP^MR||Doe^John|||||||^NET^Internet^${V.email}`,
    );
    expect(r.code).not.toBe(0);
    expect(r.output).toMatch(/quickstart\.md:\d+:/);
    expect(r.output).toContain("email address outside");
  });

  /**
   * `1-NPA-NXX-XXXX` is the ordinary way a ten-digit US number is written with its long-distance
   * prefix. A lookaround that excluded a neighbouring hyphen would see the number without the `1-`
   * and miss it with, which is the whole number published rather than half of it. This bundle is
   * shipped in the release tarball and rendered on a public site, and `pnpm phi-scan` does not read
   * markdown, so this floor is the only gate in front of it.
   */
  it("refuses a telephone number written with its leading 1, printing file and line", () => {
    const docs = newTree();
    const r = withSample(docs, `PID|1||MRN12345^^^HOSP^MR||Doe^John|||||||${V.longDistancePhone}`);
    expect(r.code).not.toBe(0);
    expect(r.output).toMatch(/quickstart\.md:\d+:/);
    expect(r.output).toContain("exchange is not 555");
  });

  it("refuses a telephone number written +1, printing file and line", () => {
    const docs = newTree();
    const r = withSample(docs, `PID|1||MRN12345^^^HOSP^MR||Doe^John|||||||${V.plusOnePhone}`);
    expect(r.code).not.toBe(0);
    expect(r.output).toMatch(/quickstart\.md:\d+:/);
    expect(r.output).toContain("exchange is not 555");
  });

  it("still accepts the reserved exchange when it carries a leading 1", () => {
    const docs = newTree();
    const r = withSample(
      docs,
      `PID|1||MRN12345^^^HOSP^MR||Doe^John|||||||${V.safeLongDistancePhone}`,
    );
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  /** Ten unbroken digits are a DTM to hour precision, not a phone number. */
  it("does not read a separator-free DTM as a telephone number", () => {
    const docs = newTree();
    const r = withSample(docs, `OBR|1|||||${V.dtm}|${V.dtm}0000`);
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("accepts the reserved 555 exchange and the example domains", () => {
    const docs = newTree();
    const r = withSample(
      docs,
      `PID|1||MRN12345^^^HOSP^MR||Doe^John|||||||${V.safePhone}~^NET^Internet^${V.safeEmail}`,
    );
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });

  it("ignores a violator on a line that is not HL7-shaped", () => {
    const docs = newTree();
    const text = page(docs, "quickstart.md");
    writeFileSync(join(docs, "quickstart.md"), `${text}\n\nContact ${V.email} about ${V.phone}.\n`);
    const r = run(docs);
    expect(r.output).toContain("check-docs: OK");
    expect(r.code).toBe(0);
  });
});

describe("enumeration and empty-scan refusals", () => {
  it("refuses a file it enumerated but cannot read, naming the path", () => {
    if (process.getuid?.() === 0) return; // root reads a 000 file; the case cannot be staged
    const docs = newTree();
    const victim = join(docs, "spec-notes-nte.md");
    // A file this process may not read. Mode 000 does that on Linux and macOS. Windows ignores the
    // mode bits, so there an access-control entry denies reading to everyone (SID S-1-1-0), and it
    // is removed again so the scratch tree can be deleted.
    const win = process.platform === "win32";
    const deny = (on: boolean): void => {
      const args = on ? [victim, "/deny", "*S-1-1-0:(R)"] : [victim, "/remove:d", "*S-1-1-0"];
      const res = spawnSync("icacls", args, { encoding: "utf8", shell: false });
      expect(res.status, res.stderr).toBe(0);
    };
    if (win) deny(true);
    else chmodSync(victim, 0o000);
    let r: ReturnType<typeof run>;
    try {
      r = run(docs);
    } finally {
      if (win) deny(false);
      else chmodSync(victim, 0o644);
    }
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("spec-notes-nte.md");
    expect(r.output).toContain("could not be read");
  });

  it("refuses an enumerated *.md path that is not a regular file, naming the path", () => {
    const docs = newTree();
    mkdirSync(join(docs, "not-a-page.md"));
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("not-a-page.md");
    expect(r.output).toContain("not a regular file");
  });

  it("refuses a FIFO named like a page at once, rather than waiting on it for a writer", () => {
    if (process.platform === "win32") return; // no mkfifo
    const docs = newTree();
    const fifo = join(docs, "pipe-page.md");
    if (spawnSync("mkfifo", [fifo]).status !== 0) return; // no mkfifo on this host
    // The checker opens each page once and checks that descriptor. Opened without O_NONBLOCK, a
    // FIFO blocks until something writes to it, so this run carries its own bound: a hang ends
    // in ETIMEDOUT here instead of stalling the suite.
    const r = spawnSync(process.execPath, [TSX_CLI, CHECKER_PATH, "--docs", docs], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      shell: false,
      timeout: 30_000,
    });
    expect(r.error).toBeUndefined();
    expect(r.status).not.toBe(0);
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    expect(output).toContain("pipe-page.md");
    expect(output).toContain("not a regular file");
  });

  it("refuses a docs directory with no pages rather than reporting a clean scan", () => {
    const dir = mkdtempSync(join(tmpdir(), "hl7-check-docs-"));
    scratch.push(dir);
    const docs = join(dir, "docs-content");
    mkdirSync(docs);
    writeFileSync(join(docs, "sidebars.json"), '{"docs":[]}');
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("no *.md pages found");
  });

  it("refuses a missing sidebars.json rather than reporting a clean scan", () => {
    const docs = newTree();
    rmSync(join(docs, "sidebars.json"));
    const r = run(docs);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("sidebars.json is missing or unreadable");
  });

  it("refuses a docs directory that does not exist at all", () => {
    const dir = mkdtempSync(join(tmpdir(), "hl7-check-docs-"));
    scratch.push(dir);
    const r = run(join(dir, "absent"));
    expect(r.code).not.toBe(0);
    expect(r.output).toContain("cannot be enumerated");
  });
});
