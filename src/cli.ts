import { Command, CommanderError, Option } from "commander";
import { type AddOptions, add } from "./commands/add.js";
import { complete, completion } from "./commands/completion.js";
import { type CreateOptions, create, printJson } from "./commands/create.js";
import { config, doctor, list, presetList, presetRemove } from "./commands/info.js";
import { CliError, closest } from "./core/errors.js";
import { color } from "./core/ui.js";
import { version } from "./core/version.js";

const commaList = (value: string, previous: string[] = []) => [
  ...previous,
  ...value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean),
];

const jsonOption = () => new Option("--json", "print the result as JSON and never ask questions");

export function buildProgram(): Command {
  const program = new Command()
    .name("validstart")
    .description("Start a project in TypeScript, JavaScript, Python, Go, Rust, Java or PHP.")
    .version(version, "-v, --version", "print the version")
    .option("--no-color", "turn off colour")
    .helpOption("-h, --help", "show help")
    .showSuggestionAfterError()
    .exitOverride()
    .addHelpText(
      "after",
      `
Examples:
  validstart create                                       answer a few questions
  validstart create my-api --template hono --yes          no questions
  validstart create my-api -t hono --addons sqlite,auth,docker
  validstart create my-app --from owner/repo              use a Git repository
  validstart add docker ci                                extend this project
`,
    );

  program
    .command("create")
    .alias("init")
    .description("create a project")
    .argument("[name]", "project name or folder")
    .option("-t, --template <name>", "what to create, see `validstart list`")
    .option("-l, --lang <language>", "typescript or javascript, where a template has both")
    .option("-a, --addons <names>", "comma-separated add-ons, or none", commaList)
    .option("-p, --pm <name>", "npm, pnpm, yarn or bun. uv or pip for Python")
    .option("-w, --with <packages>", "extra packages to install, comma-separated", commaList)
    .option("--from <source>", "use a Git repository: owner/repo[/folder][#tag] or a URL")
    .option("--preset <name>", "use a saved preset")
    .option("--save-preset <name>", "save these choices for next time")
    .option("--license <name>", "mit, isc or none (default: mit for libraries and CLIs)")
    .option("--author <name>", "name for the license (default: your Git name)")
    .option("--install", "install dependencies (default, except with --from)")
    .option("--no-install", "only write the files")
    .option("--git", "create a Git repository (default)")
    .option("--no-git", "don't create a Git repository")
    .option("-y, --yes", "don't ask anything, use the defaults")
    .option("--dry-run", "show what would happen and write nothing")
    .option("--force", "write into a folder that has files, replacing those with the same name")
    .option("--keep-on-error", "keep the files if a step fails")
    .option("--verbose", "show the output of every command")
    .addOption(jsonOption())
    .action((name: string | undefined, options: CreateOptions & { lang?: string }) => {
      const { lang, ...rest } = options;
      return create(name, { ...rest, ...(lang ? { language: lang } : {}) });
    });

  program
    .command("add")
    .description("add something to the project in this folder")
    .argument("[addons...]", "what to add, see `validstart list`")
    .option("--no-install", "don't install new dependencies")
    .option("-y, --yes", "don't ask for confirmation")
    .option("--dry-run", "show what would change and write nothing")
    .option("--force", "replace files you have changed")
    .option("--verbose", "show the output of every command")
    .addOption(jsonOption())
    .action((names: string[], options: AddOptions) =>
      add(
        names.flatMap((name) => commaList(name)),
        options,
      ),
    );

  program
    .command("list")
    .alias("ls")
    .description("list templates and add-ons")
    .addOption(jsonOption())
    .action(list);

  program
    .command("doctor")
    .description("check which tools are installed")
    .argument("[template]", "check only what this template needs")
    .option("-p, --pm <name>", "package manager you plan to use")
    .addOption(jsonOption())
    .action(doctor);

  const preset = program.command("preset").description("manage saved presets");
  preset.command("list").description("list presets").addOption(jsonOption()).action(presetList);
  preset
    .command("remove")
    .description("delete a preset")
    .argument("<name>")
    .addOption(jsonOption())
    .action(presetRemove);

  program
    .command("config")
    .description("read or change your defaults")
    .argument("[action]", "list, set, unset or path", "list")
    .argument("[setting]")
    .argument("[value]")
    .addOption(jsonOption())
    .action(config);

  program
    .command("completion")
    .description("print a completion script for your shell")
    .argument("<shell>", "bash, zsh or fish")
    .action(completion);

  program
    .command("hello", { hidden: true })
    .description("check that the command works")
    .action(() => console.log("Hello from ValidStart!"));

  program
    .command("__complete", { hidden: true })
    .argument("[words...]")
    .action((words: string[]) => {
      for (const suggestion of complete(program, words)) console.log(suggestion);
    });

  for (const command of [...program.commands, ...preset.commands]) command.exitOverride();
  return program;
}

export async function main(argv: string[]): Promise<number> {
  const program = buildProgram();
  const json = argv.includes("--json");
  if (json) {
    // Commander writes its own messages. In JSON mode the error below carries them instead.
    const quiet = { writeErr: () => {} };
    for (const command of [program, ...program.commands]) command.configureOutput(quiet);
  }
  try {
    if (argv.length <= 2) {
      program.outputHelp();
      return 0;
    }
    await program.parseAsync(argv);
    return Number(process.exitCode ?? 0);
  } catch (error) {
    return reportError(error, json, program);
  }
}

function reportError(error: unknown, json: boolean, program: Command): number {
  if (error instanceof CommanderError) {
    if (error.exitCode === 0) return 0;
    const unknown = /unknown command '(.+?)'/.exec(error.message)?.[1];
    const near =
      unknown &&
      closest(
        unknown,
        program.commands.map((c) => c.name()),
      );
    if (json) {
      const message = error.message.replace(/^error: /, "");
      printJson({
        ok: false,
        error: { code: "USAGE", message, ...(near ? { hint: `Did you mean "${near}"?` } : {}) },
      });
    }
    return 2;
  }
  if (error instanceof CliError) {
    if (json) {
      const { code, message, hint } = error;
      printJson({ ok: false, error: { code, message, ...(hint ? { hint } : {}) } });
    } else {
      const label = error.code === "CANCELLED" ? "" : `${color.red("Error:")} `;
      console.error(`\n${label}${error.message}`);
      if (error.hint) console.error(`\n${error.hint}`);
    }
    return error.exitCode;
  }
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  if (json) {
    printJson({ ok: false, error: { code: "UNEXPECTED", message: String(error) } });
  } else {
    console.error(`\n${color.red("Something went wrong inside ValidStart.")}\n\n${text}`);
    console.error("\nPlease report it: https://github.com/thevalidcreative/validstart/issues");
  }
  return 1;
}
