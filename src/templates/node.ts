import type { Context, Draft, Template } from "../core/types.js";
import { json, nodeProgram } from "./shared.js";
import { TYPESCRIPT_6 } from "./versions.js";

const listen = `const port = Number(process.env.PORT ?? 3000);
`;

const healthTest = (body: string) => `import { expect, test } from "vitest";
import { createApp } from "../src/app.js";

${body}`;

const fetchTest = healthTest(`test("GET /health reports ok", async () => {
  const server = createApp().listen(0);
  try {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const response = await fetch(\`http://127.0.0.1:\${port}/health\`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  } finally {
    server.close();
  }
});
`);

function backend(
  ctx: Context,
  draft: Draft,
  parts: { app: string; index: string; test: string; dependencies: string[]; types?: string[] },
): void {
  nodeProgram(ctx, draft);
  draft.files[`src/app.${ctx.ext}`] = parts.app;
  draft.files[`src/index.${ctx.ext}`] = parts.index;
  if (ctx.has("testing")) draft.files[`test/app.test.${ctx.ext}`] = parts.test;
  draft.pkg.dependencies.push(...parts.dependencies);
  if (ctx.ts && parts.types) draft.pkg.devDependencies.push(...parts.types);
  draft.env.push({ key: "PORT", value: "3000" });
  draft.url = "http://localhost:3000";
  draft.layout[`src/app.${ctx.ext}`] = "the app and its routes";
  draft.layout[`src/index.${ctx.ext}`] = "starts the server";
}

const hasDb = (ctx: Context) => ctx.has("sqlite") || ctx.has("postgres");

const hono: Template = {
  id: "hono",
  label: "Hono",
  hint: "small, fast, runs on Node and edge runtimes",
  type: "backend",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint", "sqlite", "postgres", "auth", "docker"],
  build(ctx, draft) {
    const imports = [
      'import { Hono } from "hono";',
      ...(ctx.has("auth") ? ['import { auth } from "./auth.js";'] : []),
      ...(hasDb(ctx) ? ['import { addNote, listNotes, parseTitle } from "./db/notes.js";'] : []),
    ].join("\n");
    backend(ctx, draft, {
      dependencies: ["hono", "@hono/node-server"],
      app: `${imports}

export function createApp() {
  const app = new Hono();

  app.get("/", (c) => c.json({ message: "Hello from Hono" }));
  app.get("/health", (c) => c.json({ status: "ok" }));
${
  hasDb(ctx)
    ? `
  app.get("/notes", async (c) => c.json(await listNotes()));
  app.post("/notes", async (c) => {
    const title = parseTitle(await c.req.json().catch(() => null));
    if (!title) return c.json({ error: "title is required" }, 400);
    return c.json(await addNote(title), 201);
  });
`
    : ""
}${
  ctx.has("auth")
    ? `
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.get("/me", async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "not signed in" }, 401);
    return c.json(session.user);
  });
`
    : ""
}
  return app;
}
`,
      index: `import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

${listen}
serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(\`Listening on http://localhost:\${info.port}\`);
});
`,
      test: healthTest(`test("GET /health reports ok", async () => {
  const response = await createApp().request("/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});
`),
    });
  },
};

const express: Template = {
  id: "express",
  label: "Express",
  hint: "the classic Node server",
  type: "backend",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint", "sqlite", "postgres", "auth", "docker"],
  build(ctx, draft) {
    const auth = ctx.has("auth");
    const imports = [
      ...(auth ? ['import { fromNodeHeaders, toNodeHandler } from "better-auth/node";'] : []),
      'import express from "express";',
      ...(auth ? ['import { auth } from "./auth.js";'] : []),
      ...(hasDb(ctx) ? ['import { addNote, listNotes, parseTitle } from "./db/notes.js";'] : []),
    ].join("\n");
    backend(ctx, draft, {
      dependencies: ["express"],
      types: ["@types/express"],
      app: `${imports}

export function createApp() {
  const app = express();
${
  auth
    ? `
  // Better Auth reads the raw request, so it has to come before express.json().
  app.all("/api/auth/*splat", toNodeHandler(auth));
`
    : ""
}
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.json({ message: "Hello from Express" });
  });
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
${
  hasDb(ctx)
    ? `
  app.get("/notes", async (_req, res) => {
    res.json(await listNotes());
  });
  app.post("/notes", async (req, res) => {
    const title = parseTitle(req.body);
    if (!title) {
      res.status(400).json({ error: "title is required" });
      return;
    }
    res.status(201).json(await addNote(title));
  });
`
    : ""
}${
  auth
    ? `
  app.get("/me", async (req, res) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      res.status(401).json({ error: "not signed in" });
      return;
    }
    res.json(session.user);
  });
`
    : ""
}
  return app;
}
`,
      index: `import { createApp } from "./app.js";

${listen}
createApp().listen(port, () => {
  console.log(\`Listening on http://localhost:\${port}\`);
});
`,
      test: fetchTest,
    });
  },
};

const fastify: Template = {
  id: "fastify",
  label: "Fastify",
  hint: "fast, with schemas and plugins",
  type: "backend",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint", "sqlite", "postgres", "docker"],
  build(ctx, draft) {
    backend(ctx, draft, {
      dependencies: ["fastify"],
      app: `import Fastify from "fastify";
${hasDb(ctx) ? 'import { addNote, listNotes, parseTitle } from "./db/notes.js";\n' : ""}
export function createApp(options = {}) {
  const app = Fastify(options);

  app.get("/", async () => ({ message: "Hello from Fastify" }));
  app.get("/health", async () => ({ status: "ok" }));
${
  hasDb(ctx)
    ? `
  app.get("/notes", async () => listNotes());
  app.post("/notes", async (request, reply) => {
    const title = parseTitle(request.body);
    if (!title) return reply.code(400).send({ error: "title is required" });
    return reply.code(201).send(await addNote(title));
  });
`
    : ""
}
  return app;
}
`,
      index: `import { createApp } from "./app.js";

${listen}
// Listening on 0.0.0.0 lets containers and other devices reach the server.
await createApp({ logger: true }).listen({ port, host: "0.0.0.0" });
`,
      test: healthTest(`test("GET /health reports ok", async () => {
  const response = await createApp().inject("/health");
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok" });
});
`),
    });
  },
};

const koa: Template = {
  id: "koa",
  label: "Koa",
  hint: "minimal middleware",
  type: "backend",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint", "docker"],
  build(ctx, draft) {
    backend(ctx, draft, {
      dependencies: ["koa", "@koa/router"],
      types: ["@types/koa"],
      app: `import Router from "@koa/router";
import Koa from "koa";

export function createApp() {
  const app = new Koa();
  const router = new Router();

  router.get("/", (ctx) => {
    ctx.body = { message: "Hello from Koa" };
  });
  router.get("/health", (ctx) => {
    ctx.body = { status: "ok" };
  });

  app.use(router.routes());
  app.use(router.allowedMethods());
  return app;
}
`,
      index: `import { createApp } from "./app.js";

${listen}
createApp().listen(port, () => {
  console.log(\`Listening on http://localhost:\${port}\`);
});
`,
      test: fetchTest,
    });
  },
};

const nest: Template = {
  id: "nest",
  label: "NestJS",
  hint: "structured, decorator based",
  type: "backend",
  runtime: "node",
  languages: ["typescript"],
  addons: ["testing", "lint", "docker"],
  build(ctx, draft) {
    const { files, pkg } = draft;
    pkg.dependencies.push(
      "@nestjs/common",
      "@nestjs/core",
      "@nestjs/platform-express",
      "reflect-metadata",
      "rxjs",
    );
    pkg.devDependencies.push("@nestjs/cli@^12.1.0", TYPESCRIPT_6, "@types/node", "@types/express");
    Object.assign(pkg.scripts, {
      dev: "nest start --watch",
      build: "nest build",
      start: "node --env-file-if-exists=.env dist/main.js",
      typecheck: "tsc --noEmit",
    });
    draft.gitignore.push("dist/", "*.tsbuildinfo");
    draft.env.push({ key: "PORT", value: "3000" });
    draft.url = "http://localhost:3000";
    files["nest-cli.json"] = json({
      $schema: "https://json.schemastore.org/nest-cli",
      sourceRoot: "src",
      compilerOptions: { deleteOutDir: true, tsConfigPath: "tsconfig.build.json" },
    });
    files["tsconfig.json"] = json({
      compilerOptions: {
        target: "ES2023",
        lib: ["ES2023"],
        module: "NodeNext",
        moduleResolution: "NodeNext",
        types: ["node"],
        strict: true,
        skipLibCheck: true,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        rootDir: ".",
        outDir: "dist",
      },
      include: ["src", "test"],
    });
    files["tsconfig.build.json"] = json({
      extends: "./tsconfig.json",
      compilerOptions: { rootDir: "src" },
      include: ["src"],
    });
    files["src/main.ts"] = `import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

const app = await NestFactory.create(AppModule);
await app.listen(process.env.PORT ?? 3000);
`;
    files["src/app.module.ts"] = `import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";

@Module({
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
`;
    files["src/app.controller.ts"] = `import { Controller, Get } from "@nestjs/common";
import { AppService } from "./app.service.js";

@Controller()
export class AppController {
  constructor(private readonly service: AppService) {}

  @Get()
  index() {
    return this.service.hello();
  }

  @Get("health")
  health() {
    return { status: "ok" };
  }
}
`;
    files["src/app.service.ts"] = `import { Injectable } from "@nestjs/common";

@Injectable()
export class AppService {
  hello() {
    return { message: "Hello from NestJS" };
  }
}
`;
    if (ctx.has("testing")) {
      files["test/app.controller.test.ts"] = `import "reflect-metadata";
import { expect, test } from "vitest";
import { AppController } from "../src/app.controller.js";
import { AppService } from "../src/app.service.js";

test("the controller answers", () => {
  const controller = new AppController(new AppService());
  expect(controller.index()).toEqual({ message: "Hello from NestJS" });
  expect(controller.health()).toEqual({ status: "ok" });
});
`;
    }
    draft.layout["src/app.module.ts"] = "wires controllers and services together";
    draft.layout["src/app.controller.ts"] = "routes";
    draft.layout["src/app.service.ts"] = "logic";
  },
};

function cliCommon(ctx: Context, draft: Draft): void {
  nodeProgram(ctx, draft);
  const { pkg } = draft;
  pkg.fields.bin = { [ctx.names.slug]: ctx.ts ? "dist/index.js" : "src/index.js" };
  pkg.fields.files = [ctx.ts ? "dist" : "src"];
  pkg.fields.private = undefined;
  if (ctx.ts) {
    pkg.scripts.dev = "tsx src/index.ts";
    pkg.scripts.start = "node dist/index.js";
    pkg.scripts.prepack = "npm run build";
  } else {
    pkg.scripts.dev = "node src/index.js";
    pkg.scripts.start = "node src/index.js";
  }
  draft.files[`src/greet.${ctx.ext}`] =
    `export function greet(name${ctx.t(": string")}, shout = false)${ctx.t(": string")} {
  const text = \`Hello, \${name}!\`;
  return shout ? text.toUpperCase() : text;
}
`;
  if (ctx.has("testing")) {
    draft.files[`test/greet.test.${ctx.ext}`] = `import { expect, test } from "vitest";
import { greet } from "../src/greet.js";

test("greets by name", () => {
  expect(greet("Ada")).toBe("Hello, Ada!");
});

test("shouts on request", () => {
  expect(greet("Ada", true)).toBe("HELLO, ADA!");
});
`;
  }
  draft.layout[`src/index.${ctx.ext}`] = "the commands";
  draft.layout[`src/greet.${ctx.ext}`] = "the logic, kept apart so it is easy to test";
}

const commander: Template = {
  id: "commander",
  label: "Commander",
  hint: "subcommands, options and help",
  type: "cli",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint"],
  build(ctx, draft) {
    cliCommon(ctx, draft);
    draft.pkg.dependencies.push("commander");
    draft.files[`src/index.${ctx.ext}`] = `#!/usr/bin/env node
import { Command } from "commander";
import { greet } from "./greet.js";

const program = new Command();

program.name("${ctx.names.slug}").description("A command-line tool").version("0.1.0");

program
  .command("hello")
  .description("Say hello")
  .argument("[name]", "who to greet", "world")
  .option("-s, --shout", "use capital letters")
  .action((name${ctx.t(": string")}, options${ctx.t(": { shout?: boolean }")}) => {
    console.log(greet(name, options.shout));
  });

await program.parseAsync();
`;
  },
};

const yargs: Template = {
  id: "yargs",
  label: "Yargs",
  hint: "subcommands and option parsing",
  type: "cli",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint"],
  build(ctx, draft) {
    cliCommon(ctx, draft);
    draft.pkg.dependencies.push("yargs");
    if (ctx.ts) draft.pkg.devDependencies.push("@types/yargs");
    draft.files[`src/index.${ctx.ext}`] = `#!/usr/bin/env node
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { greet } from "./greet.js";

await yargs(hideBin(process.argv))
  .scriptName("${ctx.names.slug}")
  .command(
    "hello [name]",
    "Say hello",
    (command) =>
      command
        .positional("name", { type: "string", default: "world", describe: "who to greet" })
        .option("shout", { alias: "s", type: "boolean", describe: "use capital letters" }),
    (args) => {
      console.log(greet(args.name, args.shout));
    },
  )
  .demandCommand(1, "Choose a command.")
  .strict()
  .version("0.1.0")
  .help()
  .parseAsync();
`;
  },
};

const library: Template = {
  id: "node-lib",
  label: "npm package",
  hint: "tsdown for TypeScript, plain ESM for JavaScript",
  type: "library",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint"],
  build(ctx, draft) {
    const { pkg, files } = draft;
    pkg.fields.private = undefined;
    pkg.fields.sideEffects = false;
    if (ctx.ts) {
      pkg.fields.exports = { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } };
      pkg.fields.files = ["dist"];
      Object.assign(pkg.scripts, {
        dev: "tsdown --watch",
        build: "tsdown",
        typecheck: "tsc --noEmit",
        prepack: "npm run build",
      });
      pkg.devDependencies.push("tsdown", "typescript", "@types/node");
      draft.gitignore.push("dist/");
      files["tsdown.config.ts"] = `import { defineConfig, type UserConfig } from "tsdown";

const config: UserConfig = defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  dts: true,
  fixedExtension: false,
});

export default config;
`;
      files["tsconfig.json"] = json({
        compilerOptions: {
          target: "ES2022",
          lib: ["ES2022"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          types: ["node"],
          strict: true,
          noUncheckedIndexedAccess: true,
          declaration: true,
          isolatedDeclarations: true,
          skipLibCheck: true,
          noEmit: true,
        },
        include: ["src", "test", "tsdown.config.ts"],
      });
    } else {
      pkg.fields.exports = { ".": "./src/index.js" };
      pkg.fields.files = ["src"];
    }
    files[`src/index.${ctx.ext}`] = `/** Returns a friendly greeting. */
export function greet(name${ctx.t(": string")})${ctx.t(": string")} {
  return \`Hello, \${name}!\`;
}
`;
    if (ctx.has("testing")) {
      files[`test/index.test.${ctx.ext}`] = `import { expect, test } from "vitest";
import { greet } from "../src/index.js";

test("greets by name", () => {
  expect(greet("Ada")).toBe("Hello, Ada!");
});
`;
    }
    draft.layout[`src/index.${ctx.ext}`] = "the public API";
  },
};

export const nodeTemplates: Template[] = [
  hono,
  express,
  fastify,
  koa,
  nest,
  commander,
  yargs,
  library,
];
