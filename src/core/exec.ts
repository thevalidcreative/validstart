import { accessSync, constants } from "node:fs";
import path from "node:path";
import { execa } from "execa";
import { CancelledError, CliError } from "./errors.js";

export interface Command {
  cmd: string;
  args: string[];
  /** Relative to the project folder. */
  cwd?: string;
}

export function formatCommand({ cmd, args }: Command): string {
  return [cmd, ...args]
    .map((part) => (/^[\w@%+=:,./^~-]+$/.test(part) ? part : JSON.stringify(part)))
    .join(" ");
}

/** Runs a command quietly. The end of its output is shown only if it fails. */
export async function run(
  command: Command,
  options: { cwd: string; signal?: AbortSignal; verbose?: boolean; label?: string },
): Promise<string> {
  const cwd = path.resolve(options.cwd, command.cwd ?? ".");
  const result = await execa(command.cmd, command.args, {
    cwd,
    reject: false,
    all: true,
    stdin: "ignore",
    stdout: options.verbose ? ["pipe", process.stderr] : "pipe",
    stderr: options.verbose ? ["pipe", process.stderr] : "pipe",
    ...(options.signal ? { cancelSignal: options.signal } : {}),
    env: { COMPOSER_NO_INTERACTION: "1", npm_config_fund: "false", npm_config_audit: "false" },
  });
  if (!result.failed) return result.stdout;
  // Ctrl+C reaches the child directly, sometimes before our own handler has run.
  if (options.signal?.aborted || result.isCanceled || result.signal === "SIGINT") {
    throw new CancelledError();
  }

  const text = formatCommand(command);
  if (result.code === "ENOENT") {
    throw new CliError(`${command.cmd} isn't installed or isn't on your PATH.`, {
      code: "TOOL_MISSING",
      hint: "Run `validstart doctor` to see what is missing and where to get it.",
    });
  }
  const tail = (result.all ?? "").trim().split("\n").slice(-15).join("\n");
  throw new CliError(`\`${text}\` failed${tail ? `:\n\n${tail}` : "."}`, {
    code: "COMMAND_FAILED",
  });
}

export function which(cmd: string): string | undefined {
  const extensions =
    process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    for (const extension of extensions) {
      const file = path.join(dir, cmd + extension);
      try {
        accessSync(file, constants.X_OK);
        return file;
      } catch {
        // keep looking
      }
    }
  }
  return undefined;
}
