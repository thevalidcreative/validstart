import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { execa } from "execa";
import { describe, expect, it } from "vitest";
import { which } from "../../src/core/exec.js";
import { renderProject } from "../../src/core/render.js";
import { templates } from "../../src/templates/index.js";
import { cli, read, tempDir } from "../helpers.js";
import { type Case, cases } from "./cases.js";

/**
 * Creates each project with the real command, then runs every check the project offers.
 * Projects with a health route are also started and called.
 *
 *   npm run test:e2e                          everything
 *   VALIDSTART_E2E=node npm run test:e2e      one group
 *   VALIDSTART_E2E=hono,gin npm run test:e2e  some templates
 */
const wanted = (process.env.VALIDSTART_E2E ?? "").split(",").filter(Boolean);
const selected = cases.filter(
  (c) => !wanted.length || wanted.includes(c.group) || wanted.includes(c.template),
);

const name = (c: Case) => [c.template, c.lang, c.pm, c.addons].filter(Boolean).join(" ");
const env = { ...process.env, CI: "1", COMPOSER_ALLOW_SUPERUSER: "1" };

it("knows every name in VALIDSTART_E2E", () => {
  for (const item of wanted) {
    const known = cases.some((c) => c.group === item || c.template === item);
    expect(known || item === "docker", item).toBe(true);
  }
});

// Vitest treats an empty group as an error, which is what asking for only "docker" gives.
describe
  .runIf(selected.length > 0)
  .concurrent("generated projects build and pass their own checks", () => {
    for (const c of selected) {
      it(name(c), async ({ expect, onTestFinished }) => {
        const root = await tempDir(onTestFinished);
        const created = await cli(
          root,
          [
            ...["create", "demo", "--template", c.template, "--yes", "--json", "--no-git"],
            ...(c.lang ? ["--lang", c.lang] : []),
            ...(c.pm ? ["--pm", c.pm] : []),
            ...(c.addons ? ["--addons", c.addons] : []),
          ],
          { COMPOSER_ALLOW_SUPERUSER: "1" },
        );
        expect(created.code, created.out + created.err).toBe(0);

        const dir = path.join(root, "demo");
        const shell = (command: string) =>
          execa(command, { cwd: dir, shell: true, env, reject: false, all: true });
        const { project } = JSON.parse(await read(dir, ".validstart.json").catch(() => "{}"));
        const draft = project ? renderProject(project).draft : undefined;
        const { lint, typecheck, build, test } = draft?.commands ?? {};
        for (const command of c.checks ?? [lint, typecheck, build, test]) {
          if (!command) continue;
          const result = await shell(command);
          expect(result.exitCode, `${command}\n${result.all}`).toBe(0);
        }
        if (!c.http) return;

        for (const { command } of draft?.setup ?? []) {
          const result = await shell(command);
          expect(result.exitCode, `${command}\n${result.all}`).toBe(0);
        }
        const server = start(c.http.command, dir, c.http.port);
        try {
          for (const [url, status] of Object.entries(c.http.expect)) {
            expect(await request(`http://127.0.0.1:${c.http.port}${url}`), url).toBe(status);
          }
        } finally {
          stop(server);
        }
      });
    }
  });

it.runIf(!wanted.length || wanted.includes("docker"))(
  "builds and runs a Docker image",
  async () => {
    expect(which("docker"), "Docker is needed for this test").toBeTruthy();
    const root = await tempDir();
    const args = ["-t", "hono", "-a", "docker,sqlite", "--no-install", "-y"];
    expect((await cli(root, ["create", "demo", ...args])).code).toBe(0);
    const docker = (...words: string[]) => execa("docker", words, { cwd: path.join(root, "demo") });
    await docker("build", "--tag", "validstart-e2e", ".");
    const { stdout: id } = await docker(
      "run",
      "-d",
      "--env-file",
      ".env",
      "-p",
      "4990:3000",
      "validstart-e2e",
    );
    try {
      expect(await request("http://127.0.0.1:4990/health")).toBe(200);
    } finally {
      await docker("rm", "-f", id);
    }
  },
);

it("covers every template and language on offer", () => {
  for (const { id, languages } of templates) {
    const tested = cases.filter((c) => c.template === id);
    expect(tested.length, id).toBeGreaterThan(0);
    if (languages.length > 1) {
      expect(tested.map((c) => c.lang).sort(), id).toEqual(["js", "ts"]);
    }
  }
});

function start(command: string, cwd: string, port: number): ChildProcess {
  return spawn(command, {
    cwd,
    shell: true,
    detached: true,
    stdio: "ignore",
    env: { ...env, PORT: String(port) },
  });
}

/** The shell starts the server as a child, so the whole group has to stop. */
function stop(server: ChildProcess): void {
  if (server.pid) process.kill(-server.pid, "SIGKILL");
}

async function request(url: string): Promise<number> {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      return (await fetch(url)).status;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`No answer from ${url}`);
}
