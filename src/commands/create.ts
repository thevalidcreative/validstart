import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { defaultAddons, resolveAddons } from "../addons/index.js";
import {
  loadConfig,
  type Preset,
  readConfigFile,
  saveUserConfig,
  userConfigPath,
} from "../core/config.js";
import { CancelledError, CliError, usageError } from "../core/errors.js";
import { type Command, formatCommand, run, which } from "../core/exec.js";
import { createManifest, MANIFEST } from "../core/manifest.js";
import { resolveTarget, slugify, type Target } from "../core/names.js";
import {
  addPackagesCommand,
  defaultPm,
  installCommands,
  NODE_PMS,
  type PackageManager,
  PYTHON_PMS,
  pmsFor,
} from "../core/pm.js";
import {
  copyTemplate,
  detectPm,
  detectRuntime,
  fetchTemplate,
  listFiles,
  parseSource,
  renameProject,
} from "../core/remote.js";
import { envFile, hasDotEnv, type Plan, renderProject } from "../core/render.js";
import { checkTool, findTool, requiredTools } from "../core/tools.js";
import { Transaction } from "../core/transaction.js";
import type { License, ProjectSpec, Runtime, Template } from "../core/types.js";
import { color, createUi, fileTree, type Ui } from "../core/ui.js";
import { version } from "../core/version.js";
import { type Answers, type Prompter, runWizard, terminalPrompter } from "../core/wizard.js";
import { findTemplate, languageLabels, parseLanguage } from "../templates/index.js";

export interface CreateOptions {
  template?: string;
  language?: string;
  addons?: string[];
  pm?: string;
  with?: string[];
  from?: string;
  preset?: string;
  savePreset?: string;
  license?: string;
  author?: string;
  install?: boolean;
  git?: boolean;
  yes?: boolean;
  dryRun?: boolean;
  force?: boolean;
  keepOnError?: boolean;
  json?: boolean;
  verbose?: boolean;
}

interface Result {
  dir: string;
  files: string[];
  ran: string[];
  nextSteps: string[];
}

/** Files that don't count as somebody's work when deciding whether a folder is empty. */
const IGNORABLE = new Set([".git", ".DS_Store", "Thumbs.db", ".idea", ".vscode"]);

export async function create(
  name: string | undefined,
  options: CreateOptions,
  prompter: Prompter = terminalPrompter,
): Promise<void> {
  const ui = createUi(options);
  if (options.savePreset) assertPresetName(options.savePreset);
  const config = loadConfig();
  const preset = options.preset ? findPreset(options.preset, config.presets) : {};
  const settings = { ...config.defaults, ...preset };

  const from = options.from ?? (options.template ? undefined : preset.from);
  if (from) {
    if (options.template) throw usageError("Use either --template or --from, not both.");
    if (options.addons?.length || options.with?.length) {
      throw usageError(
        "--addons and --with don't work together with --from.",
        "Create the project first, then run `validstart add` inside it.",
      );
    }
    await createFromGit(name, from, { ...options, ...pick(settings, options) }, ui, prompter);
    return;
  }

  const given = readGiven(name, options, preset);
  const defaultsFor = (template: Template) => ({
    addons: options.template ? defaultAddons(template) : (preset.addons ?? defaultAddons(template)),
    pm: configuredPm(template.runtime, settings) ?? defaultPm(template.runtime),
  });

  const incomplete = !given.name || !given.template || !given.addons;
  let answers: Answers = given;
  if (ui.interactive) {
    ui.log(`\n${color.bold("ValidStart")} ${color.dim(`v${version}`)}\n`);
    answers = await runWizard(prompter, given, {
      name: "my-app",
      addons: (template) => defaultsFor(template).addons,
      pm: (template) => defaultsFor(template).pm,
      describe: (a) => describe(a),
    });
  } else if (incomplete && !options.yes && !(given.name && given.template)) {
    const missing = [given.name ? "" : "a name", given.template ? "" : "--template"].filter(
      Boolean,
    );
    throw usageError(
      `Can't ask questions here, and ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} missing.`,
      "Example: validstart create my-app --template hono --yes\nRun `validstart list` to see the templates.",
    );
  }

  const template = answers.template ?? findTemplate("react");
  const language = answers.language ?? template.languages[0];
  if (!language || !template.languages.includes(language)) {
    throw usageError(
      `${template.label} isn't available in ${language ? languageLabels[language] : "that language"}.`,
      `It supports: ${template.languages.map((l) => languageLabels[l]).join(", ")}.`,
    );
  }
  const pm = answers.pm ?? defaultsFor(template).pm;
  if (pm && !pmsFor(template.runtime).includes(pm)) {
    const allowed = pmsFor(template.runtime);
    throw usageError(
      `${pm} can't be used with ${template.label}.`,
      allowed.length ? `Use one of: ${allowed.join(", ")}.` : "Leave out --pm for this template.",
    );
  }
  const addons = resolveAddons(answers.addons ?? defaultsFor(template).addons, template);
  const license = parseLicense(options.license ?? settings.license) ?? defaultLicense(template);

  let target = resolveTarget(answers.name ?? "my-app");
  target = await settleTarget(target, options, ui, prompter);

  const spec: ProjectSpec = {
    names: target.names,
    template: template.id,
    language,
    addons,
    pm: pmsFor(template.runtime).length ? pm : undefined,
    license,
    author: options.author ?? settings.author ?? (license === "none" ? "" : await gitUserName()),
  };
  const plan = renderProject(spec);
  const install = options.install ?? settings.install ?? true;
  const git = options.git ?? settings.git ?? true;
  const packages = packagesCommand(plan, options.with ?? [], install);

  if (options.savePreset && !options.dryRun) {
    await savePreset(options.savePreset, {
      template: template.id,
      language,
      addons,
      license,
      ...(spec.pm ? pmSetting(template.runtime, spec.pm) : {}),
      install,
      git,
    });
  }

  if (plan.external && !isEmptyDir(target.dir, true)) {
    throw usageError(
      `${template.label} can only be created in an empty folder.`,
      "Its official generator refuses folders that already have files.",
    );
  }

  const nextSteps = plannedNextSteps(plan, target.dir, install);
  if (options.dryRun) {
    const commands = [
      ...(plan.external ? [externalCommand(plan, install)] : []),
      ...(install ? plan.install : []),
      ...(packages ? [packages] : []),
      ...(git && !insideGitRepo(target.dir) ? [{ cmd: "git", args: ["init"] }] : []),
    ].map(formatCommand);
    reportDryRun(ui, target.dir, outputFiles(plan), commands, plan);
    return;
  }

  await preflight(plan, install, Boolean(plan.external));
  const result = await build(plan, target, { install, git, packages, options, ui });
  result.nextSteps = nextSteps;
  reportDone(ui, plan, result, install);
}

const pick = (settings: Preset, options: CreateOptions) => {
  const install = options.install ?? settings.install;
  const git = options.git ?? settings.git;
  return { ...(install === undefined ? {} : { install }), ...(git === undefined ? {} : { git }) };
};

function findPreset(name: string, presets: Record<string, Preset>): Preset {
  const preset = Object.hasOwn(presets, name) ? presets[name] : undefined;
  if (preset) return preset;
  const names = Object.keys(presets);
  throw usageError(
    `There is no preset called "${name}".`,
    names.length
      ? `Saved presets: ${names.join(", ")}.`
      : "Save one by adding --save-preset <name> to a create command.",
  );
}

function readGiven(name: string | undefined, options: CreateOptions, preset: Preset): Answers {
  const given: Answers = {};
  if (name !== undefined) given.name = resolveTarget(name) && name;
  const templateId = options.template ?? preset.template;
  if (templateId) given.template = findTemplate(templateId);
  const languageId = options.language ?? (options.template ? undefined : preset.language);
  if (languageId) given.language = parseLanguage(languageId);
  if (options.addons) {
    // Without a template these can't be checked yet, so the wizard would show nonsense.
    if (!given.template) throw usageError("--addons needs --template.");
    given.addons = resolveAddons(options.addons, given.template);
  }
  if (options.pm) {
    const known = [...NODE_PMS, ...PYTHON_PMS] as string[];
    if (!known.includes(options.pm)) {
      throw usageError(
        `Unknown package manager "${options.pm}".`,
        `Use one of: ${known.join(", ")}.`,
      );
    }
    given.pm = options.pm as PackageManager;
  }
  return given;
}

function configuredPm(runtime: Runtime, settings: Preset): PackageManager | undefined {
  if (runtime === "node") return settings.packageManager;
  if (runtime === "python") return settings.pythonManager;
  return undefined;
}

const pmSetting = (runtime: Runtime, pm: PackageManager): Preset =>
  runtime === "python" ? { pythonManager: pm } : { packageManager: pm };

function parseLicense(input: string | undefined): License | undefined {
  if (input === undefined) return undefined;
  const value = input.toLowerCase();
  if (value === "mit" || value === "isc" || value === "none") return value;
  throw usageError(`Unknown license "${input}".`, "Use mit, isc or none.");
}

/** Libraries and CLIs are usually shared. Apps are usually not, so nothing is licensed by surprise. */
const defaultLicense = (template: Template): License =>
  template.type === "library" || template.type === "cli" ? "mit" : "none";

async function gitUserName(): Promise<string> {
  const result = await execa("git", ["config", "user.name"], { reject: false });
  return typeof result.stdout === "string" ? result.stdout.trim() : "";
}

function describe(answers: Answers): string {
  const { template, language, addons, pm } = answers;
  const rows: [string, string][] = [
    ["Name", answers.name ?? ""],
    ["Framework", template?.label ?? ""],
    ["Language", language ? languageLabels[language] : ""],
    ["Add-ons", addons?.length ? addons.join(", ") : "none"],
    ...(pm ? ([["Packages", pm]] as [string, string][]) : []),
    ["Folder", answers.name ? resolveTarget(answers.name).dir : ""],
  ];
  return rows.map(([label, value]) => `${label.padEnd(10)} ${value}`).join("\n");
}

function isEmptyDir(dir: string, strict = false): boolean {
  if (!existsSync(dir)) return true;
  if (!statSync(dir).isDirectory()) return false;
  return readdirSync(dir).every((entry) => !strict && IGNORABLE.has(entry));
}

/** Makes sure nobody's files are replaced without a clear yes. */
async function settleTarget(
  first: Target,
  options: CreateOptions,
  ui: Ui,
  prompter: Prompter,
): Promise<Target> {
  let target = first;
  for (;;) {
    if (existsSync(target.dir) && !statSync(target.dir).isDirectory()) {
      throw usageError(`${target.dir} is a file, so it can't be used as a folder.`);
    }
    if (isEmptyDir(target.dir) || options.force) return target;
    if (!ui.interactive) {
      throw new CliError(`The folder ${target.dir} already has files in it.`, {
        code: "TARGET_NOT_EMPTY",
        hint: "Choose another name, or add --force to write into it. --force replaces files with the same name and leaves the rest alone.",
      });
    }
    const dir = target.dir;
    const choice = await prompter.select<"rename" | "merge" | "cancel">({
      message: `${path.basename(dir)} already has files in it. What now?`,
      choices: [
        { value: "rename", label: "Choose another name" },
        {
          value: "merge",
          label: "Write into it anyway",
          hint: "replaces files with the same name, keeps the rest",
        },
        { value: "cancel", label: "Cancel" },
      ],
    });
    if (choice === "cancel") throw new CancelledError();
    if (choice === "merge") return target;
    const name = await prompter.text({
      message: "Project name",
      initial: freeName(dir),
      validate: (value) => {
        try {
          resolveTarget(value);
          return undefined;
        } catch (error) {
          return (error as Error).message;
        }
      },
    });
    target = resolveTarget(name);
  }
}

function freeName(dir: string): string {
  for (let i = 2; ; i++) if (!existsSync(`${dir}-${i}`)) return `${path.basename(dir)}-${i}`;
}

function packagesCommand(plan: Plan, packages: string[], install: boolean): Command | undefined {
  const names = packages.map((p) => p.trim()).filter(Boolean);
  if (!names.length) return undefined;
  for (const name of names) {
    if (!/^[@\w][\w./@^~:+[\]=<>,!-]*$/.test(name)) {
      throw usageError(`"${name}" isn't a package name.`);
    }
  }
  if (!install)
    throw usageError("--with needs the install step, so it can't be used with --no-install.");
  const command = plan.external
    ? undefined
    : addPackagesCommand(plan.template.runtime, plan.spec.pm, names);
  if (!command) {
    throw usageError(
      `--with doesn't work with ${plan.template.label}${plan.spec.pm === "pip" ? " and pip" : ""}.`,
      plan.spec.pm === "pip" ? "Use --pm uv, which records the packages it adds." : undefined,
    );
  }
  return command;
}

function externalCommand(plan: Plan, install: boolean): Command {
  const external = plan.external as Command;
  if (install) return external;
  return { ...external, args: [...external.args, "--no-install", "--no-scripts"] };
}

/** Finds missing tools before anything is written. */
async function preflight(plan: Plan, install: boolean, external: boolean): Promise<void> {
  if (!install && !external) return;
  const needed = requiredTools(plan.template, plan.spec.pm);
  // Java projects have nothing to install, so a JDK is only needed to build them later.
  if (plan.template.runtime === "java") return;
  for (const status of await Promise.all(needed.map((id) => checkTool(findTool(id))))) {
    if (status.ok) continue;
    throw new CliError(
      status.installed
        ? `${plan.template.label} needs ${status.id} ${status.minimum} or newer. You have ${status.version}.`
        : `${plan.template.label} needs ${status.id}, which isn't installed.`,
      {
        code: "TOOL_MISSING",
        hint: `Get it from ${status.url}${external ? "" : ", or add --no-install to create the files only"}.`,
      },
    );
  }
}

const outputFiles = (plan: Plan): string[] => [
  ...plan.files.keys(),
  ...(hasDotEnv(plan.draft) ? [".env"] : []),
  ...(plan.external ? [] : [MANIFEST]),
];

export const randomSecret = () => randomBytes(32).toString("base64url");

/** Turns Ctrl+C into a signal, so the work can clean up before the command ends. */
async function interruptible<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    return await work(controller.signal);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

/** Runs work that can be undone. Ctrl+C and failures both end in a rollback. */
export async function guarded<T>(
  dir: string,
  ui: Ui,
  keepOnError: boolean,
  work: (tx: Transaction, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  return interruptible(async (signal) => {
    const tx = await Transaction.begin(dir);
    try {
      const result = await work(tx, signal);
      if (signal.aborted) throw new CancelledError();
      return result;
    } catch (error) {
      if (keepOnError && !(error instanceof CancelledError)) {
        ui.log(color.yellow(`\nKept what was written so far in ${dir}`));
      } else {
        await tx.rollback();
        ui.log(color.dim("\nUndid every change."));
      }
      throw error;
    }
  });
}

async function timed<T>(ui: Ui, label: string, work: () => Promise<T>): Promise<T> {
  const step = ui.step(label);
  try {
    const value = await work();
    step.done();
    return value;
  } catch (error) {
    step.fail();
    throw error;
  }
}

export async function runAll(
  commands: Command[],
  context: { dir: string; ui: Ui; signal: AbortSignal; verbose: boolean; ran: string[] },
): Promise<void> {
  for (const command of commands) {
    const text = formatCommand(command);
    await timed(context.ui, text, () =>
      run(command, { cwd: context.dir, signal: context.signal, verbose: context.verbose }),
    );
    context.ran.push(text);
  }
}

async function build(
  plan: Plan,
  target: Target,
  context: {
    install: boolean;
    git: boolean;
    packages: Command | undefined;
    options: CreateOptions;
    ui: Ui;
  },
): Promise<Result> {
  const { ui, options } = context;
  const ran: string[] = [];
  const files = outputFiles(plan);
  ui.log();
  await guarded(target.dir, ui, options.keepOnError ?? false, async (tx, signal) => {
    const shell = { dir: target.dir, ui, signal, verbose: options.verbose ?? false, ran };
    if (plan.external) await runAll([externalCommand(plan, context.install)], shell);

    await timed(ui, `Write ${files.length} files`, async () => {
      for (const [file, content] of plan.files) {
        if (signal.aborted) throw new CancelledError();
        await tx.write(file, content, { executable: plan.executable.has(file) });
      }
      // A .env that is already there may hold real secrets, so it is never replaced.
      if (hasDotEnv(plan.draft) && !existsSync(path.join(target.dir, ".env"))) {
        await tx.write(".env", envFile(plan.draft, randomSecret));
      }
      if (!plan.external) {
        await tx.write(MANIFEST, createManifest(version, plan.spec, plan.files));
      }
    });
    if (context.install) await runAll(plan.install, shell);
    if (context.packages) await runAll([context.packages], shell);
    if (context.git) await initGit(shell);
  });
  return { dir: target.dir, files, ran, nextSteps: [] };
}

function insideGitRepo(dir: string): boolean {
  for (let current = dir; ; current = path.dirname(current)) {
    if (existsSync(path.join(current, ".git"))) return true;
    if (path.dirname(current) === current) return false;
  }
}

async function initGit(shell: Parameters<typeof runAll>[1]): Promise<void> {
  if (insideGitRepo(shell.dir)) return;
  if (!which("git")) {
    shell.ui.log(color.yellow("! Git isn't installed, so no repository was created."));
    return;
  }
  await runAll([{ cmd: "git", args: ["init", "--quiet"] }], shell);
}

function plannedNextSteps(plan: Plan, dir: string, install: boolean): string[] {
  const { draft, template, spec } = plan;
  const cd = cdCommand(dir);
  const setup = install
    ? []
    : plan.external
      ? ["composer install"]
      : [
          ...installCommands(template.runtime, spec.pm).map(formatCommand),
          ...draft.extraInstall.map((c) => `${c.cmd} ${c.args.join(" ")} --prefix ${c.cwd}`),
        ];
  return [
    ...(cd ? [cd] : []),
    ...setup,
    ...draft.setup.map((s) => s.command),
    ...(draft.commands.dev
      ? [draft.commands.dev]
      : draft.commands.test
        ? [draft.commands.test]
        : []),
    ...(draft.alongside ? [draft.alongside.command] : []),
  ];
}

function cdCommand(dir: string): string | undefined {
  const relative = path.relative(process.cwd(), dir);
  if (!relative) return undefined;
  const shown = relative.startsWith("..") ? dir : relative;
  return `cd ${/^[\w./\\:-]+$/.test(shown) ? shown : JSON.stringify(shown)}`;
}

const projectJson = (plan: Plan, dir: string) => ({
  name: plan.spec.names.npm,
  dir,
  template: plan.spec.template,
  language: plan.spec.language,
  addons: plan.spec.addons,
  packageManager: plan.spec.pm ?? null,
});

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function reportDryRun(ui: Ui, dir: string, files: string[], commands: string[], plan: Plan): void {
  if (ui.json) {
    printJson({ ok: true, dryRun: true, project: projectJson(plan, dir), files, commands });
    return;
  }
  ui.log(`\n${color.bold("Dry run.")} Nothing was written.\n`);
  ui.log(`Would create ${color.cyan(dir)}\n`);
  if (plan.external) ui.log(`${color.dim("  Everything the official generator makes, plus:")}`);
  ui.log(fileTree(files));
  if (commands.length) ui.log(`\nWould run\n${commands.map((c) => `  ${c}`).join("\n")}`);
  ui.log();
}

function reportDone(ui: Ui, plan: Plan, result: Result, installed: boolean): void {
  if (ui.json) {
    printJson({ ok: true, project: projectJson(plan, result.dir), installed, ...result });
    return;
  }
  const { draft, spec } = plan;
  ui.log(
    `\n${color.green(color.bold(`${spec.names.display} is ready.`))} ${color.dim(result.dir)}\n`,
  );
  ui.log("Next:");
  const why = new Map(
    [...draft.setup, ...(draft.alongside ? [draft.alongside] : [])].map((s) => [s.command, s.why]),
  );
  for (const step of result.nextSteps) {
    const reason = why.get(step);
    ui.log(`  ${color.cyan(step)}${reason ? color.dim(`  # ${reason}`) : ""}`);
  }
  if (draft.commands.dev && draft.url) ui.log(`\nThen open ${color.underline(draft.url)}`);
  ui.log();
}

async function savePreset(name: string, preset: Preset): Promise<void> {
  const config = readConfigFile(userConfigPath());
  config.presets[name] = preset;
  await saveUserConfig(config);
}

export function assertPresetName(name: string): void {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || name === "__proto__") {
    throw usageError(
      `"${name}" can't be used as a preset name.`,
      "Use letters, digits, dots and dashes.",
    );
  }
}

async function createFromGit(
  name: string | undefined,
  from: string,
  options: CreateOptions,
  ui: Ui,
  prompter: Prompter,
): Promise<void> {
  const source = parseSource(from);
  if (!which("git")) {
    throw new CliError("Templates from Git need git, which isn't installed.", {
      code: "TOOL_MISSING",
      hint: `Get it from ${findTool("git").url}.`,
    });
  }
  const fallback =
    slugify(path.basename(source.subdir ?? source.url).replace(/\.git$/, "")) || "my-app";
  let projectName = name;
  if (!projectName && ui.interactive) {
    projectName = await prompter.text({
      message: "Project name",
      initial: fallback,
      validate: (value) => {
        try {
          resolveTarget(value);
          return undefined;
        } catch (error) {
          return (error as Error).message;
        }
      },
    });
  }
  const target = await settleTarget(resolveTarget(projectName ?? fallback), options, ui, prompter);

  const step = ui.step(`Download ${source.url}`);
  const template = await interruptible((signal) => fetchTemplate(source, signal)).catch(
    (error: unknown) => {
      step.fail();
      throw error;
    },
  );
  step.done();
  try {
    const files = await listFiles(template.dir);
    if (!files.length) throw new CliError("That template is empty.");
    const runtime = detectRuntime(files);
    const pm =
      (options.pm as PackageManager | undefined) ??
      detectPm(files) ??
      (runtime && defaultPm(runtime));
    const commands = runtime ? installCommands(runtime, pm) : [];
    const canInstall = commands.length > 0 && !(runtime === "python" && pm === "pip");

    if (options.dryRun) {
      if (ui.json) {
        printJson({ ok: true, dryRun: true, dir: target.dir, source, files, commands: [] });
      } else {
        ui.log(
          `\n${color.bold("Dry run.")} Would create ${color.cyan(target.dir)}\n\n${fileTree(files)}\n`,
        );
      }
      return;
    }

    // Installing runs code from the template, so somebody has to ask for it.
    let install = canInstall && (options.install ?? false);
    if (canInstall && options.install === undefined && ui.interactive) {
      install = await prompter.select<boolean>({
        message: "Install its dependencies? This can run scripts from the template.",
        choices: [
          { value: true, label: "Yes" },
          { value: false, label: "No, I want to look at it first" },
        ],
      });
    }

    const ran: string[] = [];
    await guarded(target.dir, ui, options.keepOnError ?? false, async (tx, signal) => {
      const shell = { dir: target.dir, ui, signal, verbose: options.verbose ?? false, ran };
      await timed(ui, `Write ${files.length} files`, async () => {
        if (isEmptyDir(target.dir)) {
          await copyTemplate(template.dir, target.dir);
        } else {
          await mergeTemplate(tx, template.dir, files);
        }
        // Without this check, a package.json that was already in the folder would be renamed.
        if (files.includes("package.json")) await renameProject(target.dir, target.names);
      });
      if (install) await runAll(commands, shell);
      if (options.git ?? true) await initGit(shell);
    });

    const cd = cdCommand(target.dir);
    const nextSteps = [...(cd ? [cd] : []), ...(install ? [] : commands.map(formatCommand))];
    if (ui.json) {
      printJson({
        ok: true,
        project: { name: target.names.npm, dir: target.dir, source },
        installed: install,
        files,
        ran,
        nextSteps,
      });
      return;
    }
    ui.log(
      `\n${color.green(color.bold(`${target.names.display} is ready.`))} ${color.dim(target.dir)}\n`,
    );
    if (nextSteps.length)
      ui.log(`Next:\n${nextSteps.map((s) => `  ${color.cyan(s)}`).join("\n")}\n`);
  } finally {
    await template.cleanup();
  }
}

async function mergeTemplate(tx: Transaction, from: string, files: string[]): Promise<void> {
  for (const file of files) {
    const source = path.join(from, ...file.split("/"));
    const executable = ((await stat(source)).mode & 0o111) !== 0;
    await tx.write(file, await readFile(source), { executable });
  }
}
