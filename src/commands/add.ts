import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { ci } from "../addons/ci.js";
import { addons, addonsFor, resolveAddons } from "../addons/index.js";
import { CancelledError, CliError, usageError } from "../core/errors.js";
import { createManifest, hash, MANIFEST, readManifest } from "../core/manifest.js";
import { mergeEnv, mergeLines, mergePackageJson, mergePyproject } from "../core/merge.js";
import { deriveNames } from "../core/names.js";
import { defaultPm, pythonRun, runScript } from "../core/pm.js";
import { detectPm, detectRuntime } from "../core/remote.js";
import { agentsMd, emptyDraft, envFile, type Plan, renderProject } from "../core/render.js";
import type { Draft, Language, ProjectSpec, Runtime, Template } from "../core/types.js";
import { color, createUi, type Ui } from "../core/ui.js";
import { version } from "../core/version.js";
import { type Prompter, terminalPrompter } from "../core/wizard.js";
import { guarded, printJson, randomSecret, runAll } from "./create.js";

export interface AddOptions {
  install?: boolean;
  yes?: boolean;
  dryRun?: boolean;
  force?: boolean;
  json?: boolean;
  verbose?: boolean;
}

type Action = "create" | "update" | "merge" | "propose" | "leave";

interface Change {
  file: string;
  action: Action;
  content?: string;
}

const actionLabels: Record<Action, string> = {
  create: "create",
  update: "update",
  merge: "merge ",
  propose: "review",
  leave: "left  ",
};

export async function add(
  names: string[],
  options: AddOptions,
  prompter: Prompter = terminalPrompter,
): Promise<void> {
  const ui = createUi(options);
  const dir = process.cwd();
  const manifest = await readManifest(dir);
  if (!manifest) {
    await addToOtherProject(dir, names, options, ui, prompter);
    return;
  }

  const spec = manifest.project;
  const before = renderProject(spec);
  const missing = addonsFor(before.template).filter((a) => !spec.addons.includes(a.id));
  const requested = names.length ? names : await choose(missing, ui, prompter);
  const wanted = resolveAddons([...spec.addons, ...requested], before.template);
  const added = wanted.filter((id) => !spec.addons.includes(id));
  if (!added.length) {
    if (ui.json) printJson({ ok: true, added: [], changes: [], ran: [], nextSteps: [] });
    else ui.log("Nothing to do. This project already has that.");
    return;
  }

  const after = renderProject({ ...spec, addons: wanted });
  const changes = await diff(dir, before, after, manifest.files, options.force ?? false);
  const env = await envChange(dir, before, after);
  if (env) changes.push(env);

  const dependenciesChanged = changes.some(
    (c) =>
      c.action !== "leave" && /^(package\.json|pyproject\.toml|requirements.*\.txt)$/.test(c.file),
  );
  const install = dependenciesChanged && (options.install ?? true);
  const commands = install ? after.install : [];
  if (!options.dryRun) await confirm(added, changes, ui, prompter);

  const ran: string[] = [];
  if (!options.dryRun) {
    await guarded(dir, ui, false, async (tx, signal) => {
      for (const change of changes) {
        if (change.content === undefined) continue;
        const file = change.action === "propose" ? `${change.file}.validstart-new` : change.file;
        await tx.write(file, change.content);
      }
      await tx.write(MANIFEST, createManifest(version, after.spec, after.files));
      await runAll(commands, { dir, ui, signal, verbose: options.verbose ?? false, ran });
    });
  }

  const known = new Set(before.draft.setup.map((s) => s.command));
  const setup = after.draft.setup.filter((s) => !known.has(s.command));
  const nextSteps = [
    ...(dependenciesChanged && !install
      ? after.install.map((c) => [c.cmd, ...c.args].join(" "))
      : []),
    ...setup.map((s) => s.command),
  ];
  report(ui, { added, changes, ran, nextSteps, dryRun: options.dryRun ?? false });
}

async function choose(
  available: { id: string; label: string; hint: string }[],
  ui: Ui,
  prompter: Prompter,
): Promise<string[]> {
  if (!available.length) return [];
  if (!ui.interactive) {
    throw usageError(
      "Say what to add.",
      `Available here: ${available.map((a) => a.id).join(", ")}. Example: validstart add ${available[0]?.id}`,
    );
  }
  return prompter.multiselect({
    message: "What do you want to add? (space to toggle, enter to continue)",
    choices: available.map((a) => ({ value: a.id, label: a.label, hint: a.hint })),
    initial: [],
  });
}

async function confirm(
  added: string[],
  changes: Change[],
  ui: Ui,
  prompter: Prompter,
): Promise<void> {
  if (!ui.interactive) return;
  prompter.note(describeChanges(changes), `Add ${added.join(", ")}`);
  const go = await prompter.select<boolean>({
    message: "Make these changes?",
    choices: [
      { value: true, label: "Yes" },
      { value: false, label: "Cancel" },
    ],
  });
  if (!go) throw new CancelledError();
}

const read = (dir: string, file: string) =>
  readFile(path.join(dir, ...file.split("/")), "utf8").catch(() => undefined);

/**
 * Compares what ValidStart would have generated before and after, and applies only that
 * difference. A file you edited is merged when its format allows it. Otherwise your version
 * stays and the new one is written next to it for you to compare.
 */
async function diff(
  dir: string,
  before: Plan,
  after: Plan,
  hashes: Record<string, string>,
  force: boolean,
): Promise<Change[]> {
  const changes: Change[] = [];
  for (const [file, content] of after.files) {
    const old = before.files.get(file);
    if (old === content) continue;
    const disk = await read(dir, file);

    if (disk === undefined) {
      // Missing although we generated it: it was deleted on purpose.
      changes.push(
        old === undefined ? { file, action: "create", content } : { file, action: "leave" },
      );
      continue;
    }
    if (disk === content) continue;

    if (old !== undefined) {
      // package.json is always merged, so versions you already updated stay as they are.
      const merged = merge(file, disk, old, content);
      if (file.endsWith("package.json") && merged !== undefined) {
        changes.push({ file, action: "merge", content: merged });
        continue;
      }
      if (hashes[file] === hash(disk)) {
        changes.push({ file, action: "update", content });
        continue;
      }
      if (merged !== undefined) {
        if (merged !== disk) changes.push({ file, action: "merge", content: merged });
        continue;
      }
      if (file === "README.md" || file === "AGENTS.md") {
        changes.push({ file, action: "leave" });
        continue;
      }
    }
    changes.push({ file, action: force ? "update" : "propose", content });
  }
  return changes;
}

function merge(file: string, disk: string, before: string, after: string): string | undefined {
  const name = file.split("/").pop() ?? "";
  if (name === "package.json") return mergePackageJson(disk, before, after);
  if (name === "pyproject.toml") return mergePyproject(disk, before, after);
  if (name === ".env.example") return mergeEnv(disk, after);
  if ([".gitignore", ".dockerignore"].includes(name) || /^requirements.*\.txt$/.test(name)) {
    return mergeLines(disk, before, after);
  }
  return undefined;
}

async function envChange(dir: string, before: Plan, after: Plan): Promise<Change | undefined> {
  const known = new Set(before.draft.env.map((e) => e.key));
  const fresh = after.draft.env.filter(
    (e) => !known.has(e.key) && !e.comment?.startsWith("Read from"),
  );
  if (!fresh.length) return undefined;
  const text = envFile({ ...after.draft, env: fresh }, randomSecret);
  const disk = await read(dir, ".env");
  if (disk === undefined) return { file: ".env", action: "create", content: text };
  const merged = mergeEnv(disk, text);
  return merged === disk ? undefined : { file: ".env", action: "merge", content: merged };
}

const describeChanges = (changes: Change[]) =>
  changes.map((c) => `${actionLabels[c.action]}  ${c.file}`).join("\n");

function report(
  ui: Ui,
  result: {
    added: string[];
    changes: Change[];
    ran: string[];
    nextSteps: string[];
    dryRun: boolean;
  },
): void {
  const { added, changes, ran, nextSteps, dryRun } = result;
  if (ui.json) {
    printJson({
      ok: true,
      dryRun,
      added,
      changes: changes.map(({ file, action }) => ({ file, action })),
      ran,
      nextSteps,
    });
    return;
  }
  ui.log(
    dryRun
      ? `\n${color.bold("Dry run.")} Would add ${added.join(", ")}:\n`
      : `\n${color.green(color.bold(`Added ${added.join(", ")}.`))}\n`,
  );
  ui.log(describeChanges(changes).replace(/^/gm, "  "));
  const review = changes.filter((c) => c.action === "propose");
  if (review.length) {
    ui.log(
      color.yellow(
        `\nYou had already changed ${review.length === 1 ? "this file, so it was" : "these files, so they were"} left alone. Compare with the new version:`,
      ),
    );
    for (const { file } of review) ui.log(`  ${file}  ${color.dim(`${file}.validstart-new`)}`);
  }
  if (nextSteps.length) ui.log(`\nNext:\n${nextSteps.map((s) => `  ${color.cyan(s)}`).join("\n")}`);
  ui.log();
}

/** Projects ValidStart didn't create can still get CI and agent instructions. */
async function addToOtherProject(
  dir: string,
  names: string[],
  options: AddOptions,
  ui: Ui,
  prompter: Prompter,
): Promise<void> {
  const files = await readdir(dir);
  const runtime = detectRuntime(files);
  if (!runtime) {
    throw new CliError("This folder doesn't look like a project.", {
      code: "NOT_A_PROJECT",
      hint: "Run `validstart add` in the folder that has your package.json, pyproject.toml, go.mod, Cargo.toml, pom.xml or composer.json.",
    });
  }
  const available = addons.filter((a) => a.id === "ci" || a.id === "agents");
  const template = { ...genericTemplate, runtime, label: runtimeLabels[runtime] };
  const requested = names.length ? names : await choose(available, ui, prompter);
  let wanted: string[];
  try {
    wanted = resolveAddons(requested, template);
  } catch (error) {
    if (error instanceof CliError && error.message.includes("doesn't work with")) {
      throw usageError(
        "Only ci and agents can be added to a project that ValidStart didn't create.",
        `There is no ${MANIFEST} here, so it can't tell how the other add-ons would fit in.`,
      );
    }
    throw error;
  }

  const pm = detectPm(files) ?? defaultPm(runtime);
  const spec: ProjectSpec = {
    names: deriveNames(path.basename(dir)),
    template: template.id,
    language: detectLanguage(runtime, files),
    addons: wanted,
    pm,
    license: "none",
    author: "",
  };
  const draft = emptyDraft();
  draft.commands = await detectCommands(dir, runtime, files, pm);
  const context = {
    ...spec,
    ts: spec.language === "typescript",
    ext: "ts",
    extx: "tsx",
    has: (id: string) => wanted.includes(id),
    t: (text: string) => text,
  };
  if (wanted.includes("ci")) ci.apply(context, draft, template);
  if (wanted.includes("agents")) {
    draft.files["AGENTS.md"] = agentsMd(spec, template, draft);
    draft.files["CLAUDE.md"] = "@AGENTS.md\n";
  }

  const changes: Change[] = Object.entries(draft.files).map(([file, content]) => {
    const exists = existsSync(path.join(dir, file));
    return { file, content, action: !exists ? "create" : options.force ? "update" : "propose" };
  });
  if (!options.dryRun && changes.length) {
    await confirm(wanted, changes, ui, prompter);
    await guarded(dir, ui, false, async (tx) => {
      for (const { file, action, content } of changes) {
        await tx.write(action === "propose" ? `${file}.validstart-new` : file, content ?? "");
      }
    });
  }
  report(ui, { added: wanted, changes, ran: [], nextSteps: [], dryRun: options.dryRun ?? false });
}

const genericTemplate: Template = {
  id: "custom",
  label: "",
  hint: "",
  type: "backend",
  runtime: "node",
  languages: [],
  addons: [],
  build() {},
};

const runtimeLabels: Record<Runtime, string> = {
  node: "Node.js",
  python: "Python",
  go: "Go",
  rust: "Rust",
  java: "Java",
  php: "PHP",
  static: "static",
};

function detectLanguage(runtime: Runtime, files: string[]): Language {
  if (runtime === "node") return files.includes("tsconfig.json") ? "typescript" : "javascript";
  return runtime === "static" ? "html" : runtime;
}

async function detectCommands(
  dir: string,
  runtime: Runtime,
  files: string[],
  pm: ReturnType<typeof defaultPm>,
): Promise<Draft["commands"]> {
  const scriptsOf = async (file: string): Promise<Record<string, unknown>> => {
    try {
      return JSON.parse((await read(dir, file)) ?? "{}").scripts ?? {};
    } catch {
      return {};
    }
  };
  switch (runtime) {
    case "node": {
      const scripts = await scriptsOf("package.json");
      const commands: Draft["commands"] = {};
      for (const name of [
        "dev",
        "build",
        "start",
        "test",
        "lint",
        "format",
        "typecheck",
      ] as const) {
        const script = scripts[name];
        // npm init writes a test script that always fails.
        if (typeof script === "string" && !script.includes("no test specified")) {
          commands[name] = runScript(pm, name);
        }
      }
      return commands;
    }
    case "python": {
      const text = `${await read(dir, "pyproject.toml")}${await read(dir, "requirements-dev.txt")}${await read(dir, "requirements.txt")}`;
      return {
        ...(text.includes("ruff") ? { lint: pythonRun(pm, "ruff check .") } : {}),
        ...(text.includes("pytest") ? { test: pythonRun(pm, "pytest") } : {}),
      };
    }
    case "go":
      return { lint: "go vet ./...", build: "go build ./...", test: "go test ./..." };
    case "rust":
      return { lint: "cargo clippy --all-targets", build: "cargo build", test: "cargo test" };
    case "java": {
      if (files.includes("pom.xml")) {
        const maven = files.includes("mvnw") ? "./mvnw" : "mvn";
        return { build: `${maven} package`, test: `${maven} test` };
      }
      const gradle = files.includes("gradlew") ? "./gradlew" : "gradle";
      return { build: `${gradle} build`, test: `${gradle} test` };
    }
    case "php":
      return (await scriptsOf("composer.json")).test ? { test: "composer test" } : {};
    default:
      return {};
  }
}
