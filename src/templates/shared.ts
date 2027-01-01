import type { Context, Draft } from "../core/types.js";

/** JSON the way Biome and Prettier write it: short lists of plain values stay on one line. */
export function json(value: unknown): string {
  const text = JSON.stringify(value, null, 2).replace(
    /^( *)(.*)\[\n([^[\]{}]*?)\n *\](,?)$/gm,
    (whole, indent: string, key: string, body: string, comma: string) => {
      const items = body.split("\n").map((line) => line.trim());
      const line = `${indent}${key}[${items.join(" ")}]${comma}`;
      return line.length <= 100 ? line : whole;
    },
  );
  return `${text}\n`;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A project name that is safe inside JSX, Vue and Svelte markup. */
export function escapeMarkup(text: string): string {
  return escapeHtml(text).replaceAll("{", "&#123;").replaceAll("}", "&#125;");
}

/** tsconfig pair for Node projects that compile with tsc: one to check, one to emit. */
export function nodeTsconfig(draft: Draft, extra: Record<string, unknown> = {}): void {
  draft.files["tsconfig.json"] = json({
    compilerOptions: {
      target: "ES2023",
      lib: ["ES2023"],
      module: "NodeNext",
      moduleResolution: "NodeNext",
      types: ["node"],
      strict: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: true,
      noEmit: true,
      ...extra,
    },
    include: ["src", "test"],
  });
  draft.files["tsconfig.build.json"] = json({
    extends: "./tsconfig.json",
    compilerOptions: { noEmit: false, rootDir: "src", outDir: "dist" },
    include: ["src"],
  });
}

/** Scripts and dev dependencies for a Node program whose entry is src/index. */
export function nodeProgram(ctx: Context, draft: Draft): void {
  const { scripts, devDependencies } = draft.pkg;
  if (ctx.ts) {
    scripts.dev = "tsx watch --env-file-if-exists=.env src/index.ts";
    scripts.build = "tsc -p tsconfig.build.json";
    scripts.start = "node --env-file-if-exists=.env dist/index.js";
    scripts.typecheck = "tsc --noEmit";
    devDependencies.push("typescript", "tsx", "@types/node");
    draft.gitignore.push("dist/");
    nodeTsconfig(draft);
  } else {
    scripts.dev = "node --watch --env-file-if-exists=.env src/index.js";
    scripts.start = "node --env-file-if-exists=.env src/index.js";
  }
}
