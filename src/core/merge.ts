/** Merges that keep a person's edits. Each returns undefined when it can't be done safely. */

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Adds what is new between `before` and `after`. Keys you already have keep your value. */
export function mergePackageJson(disk: string, before: string, after: string): string | undefined {
  let mine: unknown;
  try {
    mine = JSON.parse(disk);
  } catch {
    return undefined;
  }
  if (!isObject(mine)) return undefined;
  const result = applyDifference(mine, JSON.parse(before), JSON.parse(after));
  for (const key of ["dependencies", "devDependencies"]) {
    const group = result[key];
    if (isObject(group)) {
      result[key] = Object.fromEntries(Object.entries(group).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
  }
  const indent = /^[ \t]+/m.exec(disk)?.[0] ?? "  ";
  return `${JSON.stringify(result, null, indent)}\n`;
}

function applyDifference(mine: Json, before: Json, after: Json): Json {
  const result: Json = { ...mine };
  for (const [key, value] of Object.entries(after)) {
    const old = before[key];
    const current = result[key];
    if (isObject(value)) {
      if (current === undefined) {
        const difference = applyDifference({}, isObject(old) ? old : {}, value);
        if (Object.keys(difference).length) result[key] = difference;
      } else if (isObject(current)) {
        result[key] = applyDifference(current, isObject(old) ? old : {}, value);
      }
      continue;
    }
    if (JSON.stringify(old) === JSON.stringify(value)) continue;
    if (current === undefined || JSON.stringify(current) === JSON.stringify(old))
      result[key] = value;
  }
  for (const key of Object.keys(before)) {
    if (!(key in after) && JSON.stringify(result[key]) === JSON.stringify(before[key])) {
      delete result[key];
    }
  }
  return result;
}

/** Appends lines that are new in `after`, for ignore files and requirements. */
export function mergeLines(disk: string, before: string, after: string): string {
  const mine = new Set(disk.split(/\r?\n/).map((line) => line.trim()));
  const old = new Set(before.split("\n"));
  const fresh = after.split("\n").filter((line) => line && !old.has(line) && !mine.has(line));
  return fresh.length ? `${withNewline(disk)}${fresh.join("\n")}\n` : disk;
}

/** Appends variables that aren't set yet, together with the comment above them. */
export function mergeEnv(disk: string, after: string): string {
  const keyOf = (line: string) => /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/.exec(line)?.[1];
  const mine = new Set(disk.split(/\r?\n/).map(keyOf));
  const fresh: string[] = [];
  let comments: string[] = [];
  for (const line of after.split("\n")) {
    const key = keyOf(line);
    if (key) {
      if (!mine.has(key)) fresh.push(...comments, line);
      comments = [];
    } else if (line) {
      comments.push(line);
    }
  }
  return fresh.length ? `${withNewline(disk)}${fresh.join("\n")}\n` : disk;
}

const withNewline = (text: string) => (text && !text.endsWith("\n") ? `${text}\n` : text);

const sections = (toml: string): Map<string, string> => {
  const result = new Map<string, string>();
  for (const block of toml.split(/^(?=\[[^\n]+\]\s*$)/m)) {
    result.set(/^\[[^\n]+\]/.exec(block)?.[0] ?? "", block);
  }
  return result;
};

const arrayItems = (section: string, key: string): string[] => {
  const body = new RegExp(`^${key} = \\[([^]*?)\\]$`, "m").exec(section)?.[1] ?? "";
  return [...body.matchAll(/^\s*("(?:[^"\\]|\\.)*")/gm)].map((match) => match[1] ?? "");
};

/** Handles the two changes add-ons make: more dependencies, and whole new sections. */
export function mergePyproject(disk: string, before: string, after: string): string | undefined {
  const mine = sections(withNewline(disk.replaceAll("\r\n", "\n")));
  const old = sections(before);
  for (const [header, block] of sections(after)) {
    const previous = old.get(header);
    if (previous?.trim() === block.trim()) continue;
    const current = mine.get(header);
    if (current === undefined) {
      if (previous === undefined) mine.set(header, `\n${block.trim()}\n`);
      continue;
    }
    if (current.trim() === block.trim()) continue;
    const key =
      header === "[project]" ? "dependencies" : header === "[dependency-groups]" ? "dev" : "";
    if (!key) return undefined;
    const known = new Set([...arrayItems(previous ?? "", key), ...arrayItems(current, key)]);
    const fresh = arrayItems(block, key).filter((item) => !known.has(item));
    if (!fresh.length) continue;
    const lines = fresh.map((item) => `    ${item},\n`).join("");
    const open = new RegExp(`^${key} = \\[\\n`, "m");
    const empty = new RegExp(`^${key} = \\[\\]$`, "m");
    if (open.test(current))
      mine.set(
        header,
        current.replace(open, (match) => match + lines),
      );
    else if (empty.test(current))
      mine.set(
        header,
        current.replace(empty, () => `${key} = [\n${lines}]`),
      );
    else return undefined;
  }
  return [...mine.values()].join("");
}
