import { existsSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { describe, expect, it } from "vitest";
import { parseSource } from "../../src/core/remote.js";
import { cli, read, tempDir, tree } from "../helpers.js";

describe("template sources", () => {
  it.each([
    ["a/b", { url: "https://github.com/a/b.git" }],
    ["a/b#v1", { url: "https://github.com/a/b.git", ref: "v1" }],
    ["gitlab:a/b/x/y#main", { url: "https://gitlab.com/a/b.git", ref: "main", subdir: "x/y" }],
    ["https://h.io/r.git#v2:sub", { url: "https://h.io/r.git", ref: "v2", subdir: "sub" }],
    ["git@h.io:a/r.git", { url: "git@h.io:a/r.git" }],
  ])("%s", (input, expected) => expect(parseSource(input)).toEqual(expected));

  it.each(["", "nope", "--upload-pack=x/y", "a/b#--evil", "ext::sh -c x", "x:a/b", "a/b/../../c"])(
    "refuses %j",
    (input) => expect(() => parseSource(input)).toThrow(),
  );
});

describe.skipIf(process.platform === "win32")("create --from", () => {
  async function repo() {
    const dir = await tempDir();
    const git = (...args: string[]) =>
      execa("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
    await mkdir(path.join(dir, "starter"));
    await writeFile(path.join(dir, "package.json"), '{"name":"template","version":"0.0.0"}');
    await writeFile(path.join(dir, "starter", "go.mod"), "module starter\n");
    await symlink("/etc/passwd", path.join(dir, "link"));
    await git("init", "-q", "-b", "main");
    await git("add", ".");
    await git("commit", "-qm", "one");
    await git("tag", "v1");
    await writeFile(path.join(dir, "second.txt"), "2");
    await git("add", ".");
    await git("commit", "-qm", "two");
    return `file://${dir}`;
  }
  const create = (dir: string, from: string, ...extra: string[]) =>
    cli(dir, ["create", "shop", "--from", from, "-y", "--json", ...extra]);

  it("copies the repository, renames it and starts a new history", async () => {
    const dir = await tempDir();
    const result = await create(dir, await repo());
    expect(result.json()).toMatchObject({ ok: true, installed: false });
    expect(JSON.parse(await read(dir, "shop", "package.json")).name).toBe("shop");
    expect(existsSync(path.join(dir, "shop", "second.txt"))).toBe(true);
    const log = await execa("git", ["log"], { cwd: path.join(dir, "shop"), reject: false });
    expect(log.exitCode).not.toBe(0);
  });

  it("takes a tag and a folder", async () => {
    const dir = await tempDir();
    const from = await repo();
    await create(dir, `${from}#v1`, "--no-git");
    expect(existsSync(path.join(dir, "shop", "second.txt"))).toBe(false);
    await cli(dir, ["create", "go", "--from", `${from}#v1:starter`, "-y", "--no-git"]);
    expect(Object.keys(await tree(path.join(dir, "go")))).toEqual(["go.mod"]);
  });

  it("writes nothing when the tag or folder doesn't exist", async () => {
    const dir = await tempDir();
    const from = await repo();
    for (const source of [`${from}#v9`, `${from}#main:nope`, `file://${dir}/none`]) {
      expect((await create(dir, source)).json().error.code).toBe("TEMPLATE_FETCH_FAILED");
    }
    expect(existsSync(path.join(dir, "shop"))).toBe(false);
  });

  it("doesn't rename a package.json that was already there", async () => {
    const dir = await tempDir();
    await mkdir(path.join(dir, "shop"));
    await writeFile(path.join(dir, "shop", "package.json"), '{"name":"mine"}');
    await create(dir, `${await repo()}#main:starter`, "--force", "--no-git");
    expect(await read(dir, "shop", "package.json")).toBe('{"name":"mine"}');
    expect(existsSync(path.join(dir, "shop", "go.mod"))).toBe(true);
  });
});
