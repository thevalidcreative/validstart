import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { CliError } from "./errors.js";

/**
 * Writes files into a folder and can put everything back.
 *
 * It remembers which entries existed before, so rollback removes only what this run created
 * (including folders that tools made, such as node_modules) and restores files it replaced.
 */
export class Transaction {
  readonly root: string;
  readonly #backups = new Map<string, { content: Buffer; mode: number }>();
  readonly #created: string[] = [];
  #existing: Set<string> | undefined;
  #topCreatedDir: string | undefined;

  private constructor(root: string) {
    this.root = root;
  }

  static async begin(root: string): Promise<Transaction> {
    const tx = new Transaction(root);
    try {
      tx.#existing = new Set(await readdir(root));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // Returns the first folder it had to create, so parents we made are removed as well.
      tx.#topCreatedDir = await mkdir(root, { recursive: true });
    }
    return tx;
  }

  async write(
    file: string,
    content: string | Buffer,
    options: { executable?: boolean } = {},
  ): Promise<void> {
    const target = path.join(this.root, ...file.split("/"));
    await this.#assertInside(target, file);
    const before = await lstat(target).catch(() => undefined);
    if (before?.isDirectory()) {
      throw new CliError(`Can't write ${file}: a folder with that name already exists.`);
    }
    if (before) {
      if (!this.#backups.has(target) && !this.#created.includes(target)) {
        this.#backups.set(target, { content: await readFile(target), mode: before.mode });
      }
    } else {
      await this.#makeParents(path.dirname(target));
      this.#created.push(target);
    }
    await writeFile(target, content);
    if (options.executable) await chmod(target, 0o755);
  }

  /** Following a symlink could write outside the project, so refuse instead. */
  async #assertInside(target: string, file: string): Promise<void> {
    const relative = path.relative(this.root, target);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new CliError(`Refusing to write outside the project: ${file}`);
    }
    let current = this.root;
    for (const part of relative.split(path.sep)) {
      current = path.join(current, part);
      const stat = await lstat(current).catch(() => undefined);
      if (!stat) return;
      if (stat.isSymbolicLink()) {
        throw new CliError(
          `Refusing to write through the symbolic link ${path.relative(this.root, current)}.`,
        );
      }
    }
  }

  async #makeParents(dir: string): Promise<void> {
    const first = await mkdir(dir, { recursive: true });
    if (first) this.#created.push(first);
  }

  async rollback(): Promise<void> {
    if (this.#topCreatedDir) {
      await rm(this.#topCreatedDir, { recursive: true, force: true, maxRetries: 3 });
      return;
    }
    for (const target of this.#created.reverse()) {
      await rm(target, { recursive: true, force: true, maxRetries: 3 });
    }
    for (const entry of await readdir(this.root)) {
      if (!this.#existing?.has(entry)) {
        await rm(path.join(this.root, entry), { recursive: true, force: true, maxRetries: 3 });
      }
    }
    for (const [target, { content, mode }] of this.#backups) {
      // Write beside the file and swap, so an interrupted restore can't leave half a file.
      const temp = path.join(
        await mkdtemp(`${path.dirname(target)}${path.sep}.validstart-`),
        "file",
      );
      await writeFile(temp, content, { mode });
      await rename(temp, target);
      await rm(path.dirname(temp), { recursive: true, force: true });
    }
  }
}
