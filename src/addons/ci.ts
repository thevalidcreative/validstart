import type { Addon, Context, Draft, Template } from "../core/types.js";

/** Lines are indented for the "steps:" list of a job. */
function toolchain(ctx: Context, draft: Draft, template: Template): string[] {
  switch (template.runtime) {
    case "node":
      return nodeSteps(ctx);
    case "python":
      return ctx.pm === "uv"
        ? ["- uses: astral-sh/setup-uv@v7", "- run: uv sync"]
        : [
            "- uses: actions/setup-python@v7",
            "  with:",
            '    python-version: "3.13"',
            "- run: |",
            "    python -m venv .venv",
            "    .venv/bin/python -m pip install -r requirements-dev.txt",
          ];
    case "go":
      return [
        "- uses: actions/setup-go@v7",
        "  with:",
        "    go-version-file: go.mod",
        ...(draft.nested
          ? [
              "- uses: actions/setup-node@v7",
              "  with:",
              "    node-version: 24",
              `- run: npm install --prefix ${draft.nested.dir}`,
            ]
          : []),
      ];
    case "rust":
      return [
        "- run: rustup toolchain install stable --profile minimal --component clippy,rustfmt",
        "- uses: Swatinem/rust-cache@v2",
      ];
    case "java":
      return [
        "- uses: actions/setup-java@v6",
        "  with:",
        "    distribution: temurin",
        "    java-version: 21",
      ];
    case "php":
      return [
        "- uses: shivammathur/setup-php@v2",
        "  with:",
        '    php-version: "8.4"',
        "- run: composer install --no-interaction --no-progress",
      ];
    default:
      return [];
  }
}

function nodeSteps(ctx: Context): string[] {
  const setup = ["- uses: actions/setup-node@v7", "  with:", "    node-version: 24"];
  switch (ctx.pm) {
    case "pnpm":
      return [
        "- uses: pnpm/action-setup@v6",
        "  with:",
        "    version: 10",
        ...setup,
        "- run: pnpm install",
      ];
    case "yarn":
      return [...setup, "- run: yarn install"];
    case "bun":
      return [...setup, "- uses: oven-sh/setup-bun@v2", "- run: bun install"];
    default:
      return [...setup, "- run: npm install"];
  }
}

export const ci: Addon = {
  id: "ci",
  label: "GitHub Actions",
  hint: "runs your checks on every push and pull request",
  apply(ctx, draft, template) {
    const { commands } = draft;
    const steps = [
      "- uses: actions/checkout@v7",
      ...toolchain(ctx, draft, template),
      ...[commands.lint, commands.typecheck, commands.build, commands.test]
        .filter((command) => command !== undefined)
        .map((command) => `- run: ${command}`),
    ];
    if (template.runtime === "static") {
      steps.push("- run: test -s index.html");
    }
    draft.files[".github/workflows/ci.yml"] = `name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
${steps.map((line) => `      ${line}`).join("\n")}
`;
  },
};
