export interface Case {
  /** CI runs one job per group. */
  group: "node" | "web" | "python" | "go" | "rust" | "java" | "php";
  template: string;
  lang?: "ts" | "js";
  pm?: string;
  addons?: string;
  /** Checks for projects that an official generator creates. */
  checks?: string[];
  http?: { command: string; port: number; expect: Record<string, number> };
}

let port = 4300;
const serve = (command: string, paths: Record<string, number>, fixed?: number) => ({
  command,
  port: fixed ?? port++,
  expect: paths,
});
const health = { "/health": 200 };
const notes = { "/health": 200, "/notes": 200 };
const withAuth = { ...notes, "/me": 401 };

const full = "testing,lint,sqlite,auth";
const styled = "testing,lint,tailwind";

const web: Omit<Case, "group">[] = [
  { template: "react", lang: "ts", addons: styled },
  { template: "react", lang: "js", pm: "pnpm" },
  { template: "vue", lang: "ts", addons: styled },
  { template: "vue", lang: "js", pm: "yarn" },
  { template: "svelte", lang: "ts", addons: styled },
  { template: "svelte", lang: "js", pm: "bun" },
  { template: "preact", lang: "ts", addons: styled },
  { template: "preact", lang: "js" },
  { template: "solid", lang: "ts", addons: styled },
  { template: "solid", lang: "js" },
  { template: "astro", addons: styled },
  { template: "static" },
  {
    template: "next",
    lang: "ts",
    addons: `${styled},sqlite,auth`,
    http: serve("npm start", { "/": 200, "/api/health": 200, "/api/notes": 200, "/api/me": 401 }),
  },
  { template: "next", lang: "js", pm: "pnpm", addons: styled },
  { template: "react-router", addons: styled, http: serve("npm start", health) },
  {
    template: "sveltekit",
    addons: `${styled},docker`,
    http: serve("npm start", health),
  },
];

const node: Omit<Case, "group">[] = [
  { template: "hono", lang: "ts", addons: full, http: serve("npm start", withAuth) },
  { template: "hono", lang: "js", pm: "pnpm", addons: full, http: serve("pnpm start", withAuth) },
  { template: "express", lang: "ts", addons: full, http: serve("npm start", withAuth) },
  { template: "express", lang: "js", pm: "yarn", http: serve("yarn start", health) },
  {
    template: "fastify",
    lang: "ts",
    pm: "bun",
    addons: "testing,lint,sqlite",
    http: serve("bun run start", notes),
  },
  { template: "fastify", lang: "js" },
  { template: "koa", lang: "ts", http: serve("npm start", health) },
  { template: "koa", lang: "js" },
  { template: "nest", http: serve("npm start", health) },
  { template: "commander", lang: "ts" },
  { template: "commander", lang: "js" },
  { template: "yargs", lang: "ts" },
  { template: "yargs", lang: "js" },
  { template: "node-lib", lang: "ts" },
  { template: "node-lib", lang: "js" },
];

const uvicorn = (bin: string, app = "app.main:app") =>
  `${bin}uvicorn ${app} --port $PORT --host 127.0.0.1`;

const python: Omit<Case, "group">[] = [
  {
    template: "fastapi",
    pm: "uv",
    addons: "testing,lint,sqlite",
    http: serve(uvicorn("uv run "), notes),
  },
  { template: "fastapi", pm: "pip", http: serve(uvicorn(".venv/bin/"), health) },
  {
    template: "flask",
    addons: "testing,lint,sqlite",
    http: serve("uv run gunicorn app.main:app --bind 127.0.0.1:$PORT", notes),
  },
  {
    template: "django",
    http: serve("uv run python manage.py runserver $PORT --noreload", {
      ...health,
      "/admin/login/": 200,
    }),
  },
  { template: "fastapi-htmx", http: serve(uvicorn("uv run "), { ...health, "/": 200 }) },
  { template: "typer" },
  { template: "click", pm: "pip" },
  { template: "python-lib" },
];

const go: Omit<Case, "group">[] = [
  ...["go-http", "gin", "fiber", "echo", "echo-react"].map((template) => ({
    template,
    http: serve("./bin/demo", health),
  })),
  ...["cobra", "urfave-cli", "go-lib"].map((template) => ({ template })),
];

const rust: Omit<Case, "group">[] = [
  ...["axum", "actix", "rocket"].map((template) => ({
    template,
    http: serve("./target/release/demo", health),
  })),
  { template: "clap" },
  { template: "rust-lib" },
];

const java: Omit<Case, "group">[] = [
  ...["spring-boot", "spring-thymeleaf"].map((template) => ({
    template,
    http: serve("java -jar target/app.jar", health),
  })),
  { template: "java-lib" },
  { template: "java-lib-gradle" },
];

const php: Omit<Case, "group">[] = [
  {
    template: "laravel",
    checks: ["php artisan test"],
    http: serve("php artisan serve --port=$PORT", { "/up": 200 }),
  },
  {
    template: "symfony",
    checks: ["php bin/console about", "php bin/console lint:container"],
    // The skeleton has no pages. In development it answers with its welcome page and a 404.
    http: serve("php -S 127.0.0.1:$PORT -t public", { "/": 404 }),
  },
  { template: "slim", http: serve("php -S 127.0.0.1:$PORT -t public", health) },
  { template: "php-lib" },
];

export const cases: Case[] = Object.entries({ web, node, python, go, rust, java, php }).flatMap(
  ([group, list]) => list.map((c) => ({ ...c, group: group as Case["group"] })),
);
