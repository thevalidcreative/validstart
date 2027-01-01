import { existsSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import { Transaction } from "../../src/core/transaction.js";
import { read, tempDir, tree } from "../helpers.js";

it("removes every folder it created, including parents", async () => {
  const root = await tempDir();
  const tx = await Transaction.begin(path.join(root, "a", "b", "c"));
  await tx.write("src/x.ts", "x");
  await tx.rollback();
  expect(existsSync(path.join(root, "a"))).toBe(false);
});

it("restores replaced files and leaves others alone", async () => {
  const root = await tempDir();
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "README.md"), "mine");
  await writeFile(path.join(root, "src", "keep.ts"), "keep");
  const before = await tree(root);
  const tx = await Transaction.begin(root);
  await tx.write("README.md", "theirs");
  await tx.write("README.md", "theirs again");
  await tx.write("src/new/deep.ts", "new");
  await mkdir(path.join(root, "node_modules"));
  await tx.rollback();
  expect(await tree(root)).toEqual(before);
  expect(existsSync(path.join(root, "node_modules"))).toBe(false);
  expect(existsSync(path.join(root, "src", "new"))).toBe(false);
});

it.skipIf(process.platform === "win32")("doesn't write outside the project", async () => {
  const root = await tempDir();
  const outside = await tempDir();
  await writeFile(path.join(outside, "file"), "safe");
  await symlink(outside, path.join(root, "link"));
  const tx = await Transaction.begin(root);
  await expect(tx.write("link/file", "bad")).rejects.toThrow(/symbolic link/);
  await expect(tx.write("../escape", "bad")).rejects.toThrow(/outside/);
  expect(await read(outside, "file")).toBe("safe");
});
