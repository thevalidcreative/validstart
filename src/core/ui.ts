import pc from "picocolors";

export interface Ui {
  json: boolean;
  interactive: boolean;
  /** Progress and messages for people. Goes to stderr when stdout carries JSON. */
  log(message?: string): void;
  step(label: string): { done(message?: string): void; fail(message?: string): void };
}

const env = process.env;

/** NO_COLOR and FORCE_COLOR are handled by picocolors. TERM=dumb also has no animation. */
export const color = pc.createColors(
  pc.isColorSupported && !process.argv.includes("--no-color") && env.TERM !== "dumb",
);

export function createUi(options: { json?: boolean; yes?: boolean; verbose?: boolean }): Ui {
  const json = options.json ?? false;
  const stream = json ? process.stderr : process.stdout;
  const interactive =
    !json &&
    !options.yes &&
    !env.CI &&
    Boolean(process.stdin.isTTY && process.stdout.isTTY) &&
    env.TERM !== "dumb";
  const animate = Boolean(stream.isTTY) && !env.CI && env.TERM !== "dumb" && !options.verbose;
  const unicode = process.platform !== "win32" || Boolean(env.WT_SESSION || env.TERM_PROGRAM);
  const marks = unicode ? { ok: "✔", bad: "✖" } : { ok: "+", bad: "x" };

  const log = (message = "") => {
    stream.write(`${message}\n`);
  };

  return {
    json,
    interactive,
    log,
    step(label) {
      const started = performance.now();
      let timer: NodeJS.Timeout | undefined;
      if (animate) {
        const frames = unicode ? ["◐", "◓", "◑", "◒"] : ["-", "\\", "|", "/"];
        let frame = 0;
        const draw = () => {
          const seconds = Math.floor((performance.now() - started) / 1000);
          const time = seconds > 2 ? color.dim(` ${seconds}s`) : "";
          stream.write(
            `\r\x1b[2K${color.cyan(frames[frame++ % frames.length] ?? "")} ${label}${time}`,
          );
        };
        draw();
        timer = setInterval(draw, 120);
      }
      const end = (mark: string, message: string) => {
        if (timer) clearInterval(timer);
        if (animate) stream.write("\r\x1b[2K");
        const seconds = (performance.now() - started) / 1000;
        log(`${mark} ${message}${seconds >= 1 ? color.dim(` ${seconds.toFixed(1)}s`) : ""}`);
      };
      return {
        done: (message = label) => end(color.green(marks.ok), message),
        fail: (message = label) => end(color.red(marks.bad), message),
      };
    },
  };
}

/** Draws paths as a tree. */
export function fileTree(files: string[]): string {
  interface Node {
    [name: string]: Node;
  }
  const root: Node = {};
  for (const file of files) {
    let node = root;
    for (const part of file.split("/")) {
      node[part] ??= {};
      node = node[part];
    }
  }
  const lines: string[] = [];
  const walk = (node: Node, indent: string) => {
    const entries = Object.entries(node).sort(([a, x], [b, y]) => {
      const folders = Number(Object.keys(y).length > 0) - Number(Object.keys(x).length > 0);
      return folders || a.localeCompare(b);
    });
    for (const [name, child] of entries) {
      const folder = Object.keys(child).length > 0;
      lines.push(`${indent}${folder ? color.cyan(`${name}/`) : name}`);
      walk(child, `${indent}  `);
    }
  };
  walk(root, "  ");
  return lines.join("\n");
}
