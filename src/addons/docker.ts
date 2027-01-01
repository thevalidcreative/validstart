import type { Addon, Context, Draft, Template } from "../core/types.js";

/** Copies the manifest and lock files, then installs. Works with or without a lock file. */
function nodeInstall(ctx: Context): {
  base: string;
  setup: string;
  install: string;
  run: string;
  prod: string;
} {
  const base = "node:24-alpine";
  switch (ctx.pm) {
    case "pnpm":
      return {
        base,
        setup: "RUN npm install --global pnpm@10\n",
        install:
          "if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi",
        run: "pnpm run",
        prod: "pnpm prune --prod --ignore-scripts",
      };
    case "yarn":
      return {
        base,
        setup: "",
        install: "if [ -f yarn.lock ]; then yarn install --frozen-lockfile; else yarn install; fi",
        run: "yarn run",
        prod: "yarn install --production --ignore-scripts --prefer-offline",
      };
    case "bun":
      return {
        base,
        setup: "RUN npm install --global bun\n",
        install: "if [ -f bun.lock ]; then bun install --frozen-lockfile; else bun install; fi",
        run: "bun run",
        prod: "rm -rf node_modules && bun install --production --ignore-scripts",
      };
    default:
      return {
        base,
        setup: "",
        install: "if [ -f package-lock.json ]; then npm ci; else npm install; fi",
        run: "npm run",
        prod: "npm prune --omit=dev --ignore-scripts",
      };
  }
}

const manifests = "package.json *lock* pnpm-workspace.yaml* .npmrc* ./";

const nginx = (from: string, source: string) => `FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY ${from}${source} /usr/share/nginx/html
EXPOSE 80
`;

const nginxConf = (spa: boolean) => `server {
  listen 80;
  root /usr/share/nginx/html;

  location / {
    try_files $uri $uri/${spa ? " /index.html" : " =404"};
  }
}
`;

function nodeDockerfile(ctx: Context, draft: Draft, template: Template): string {
  const pm = nodeInstall(ctx);
  const build = `FROM ${pm.base} AS build
WORKDIR /app
${pm.setup}COPY ${manifests}
RUN ${pm.install}
COPY . .
`;
  const runtime = `FROM ${pm.base}
WORKDIR /app
ENV NODE_ENV=production
`;
  if (template.id === "next") {
    return `${build}RUN mkdir -p public && ${pm.run} build

${runtime}ENV HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
`;
  }
  if (template.type === "frontend") {
    draft.files["nginx.conf"] = nginxConf(template.id !== "astro");
    return `${build}RUN ${pm.run} build

${nginx("--from=build ", "/app/dist")}`;
  }
  if (template.id === "react-router" || template.id === "sveltekit") {
    const start =
      template.id === "sveltekit"
        ? '["node", "build"]'
        : '["node_modules/.bin/react-router-serve", "./build/server/index.js"]';
    return `${build}RUN ${pm.run} build && ${pm.prod}

${runtime}COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
USER node
EXPOSE 3000
CMD ${start}
`;
  }
  const entry = template.id === "nest" ? "dist/main.js" : ctx.ts ? "dist/index.js" : "src/index.js";
  const folder = entry.split("/")[0];
  return `${build}RUN ${ctx.ts ? `${pm.run} build && ` : ""}${pm.prod}

${runtime}RUN chown node:node /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/${folder} ./${folder}
USER node
EXPOSE 3000
CMD ["node", "${entry}"]
`;
}

function pythonDockerfile(ctx: Context, template: Template): string {
  const django = template.id === "django";
  const command = django
    ? '["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000"]'
    : template.id === "flask"
      ? '["gunicorn", "app.main:app", "--bind", "0.0.0.0:8000"]'
      : '["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]';
  const install =
    ctx.pm === "uv"
      ? `COPY pyproject.toml uv.lock* ./
RUN pip install --no-cache-dir uv && uv sync --no-dev --no-cache
ENV PATH="/app/.venv/bin:$PATH"
`
      : `COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
`;
  return `FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
${install}COPY . .
${django ? "RUN DJANGO_SECRET_KEY=build-only python manage.py collectstatic --noinput\n" : ""}RUN useradd --create-home app && chown app /app
USER app
EXPOSE 8000
CMD ${command}
`;
}

const goDockerfile = `FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -mod=mod -o /app .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /app /app
EXPOSE 3000
ENTRYPOINT ["/app"]
`;

const rustDockerfile = (name: string) => `FROM rust:1-slim-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --release

FROM debian:bookworm-slim
RUN useradd --create-home app
USER app
COPY --from=build /src/target/release/${name} /usr/local/bin/app
EXPOSE 3000
CMD ["app"]
`;

const javaDockerfile = `FROM maven:3-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B package -DskipTests

FROM eclipse-temurin:21-jre-alpine
RUN adduser -D app
USER app
COPY --from=build /src/target/app.jar /app.jar
EXPOSE 8080
CMD ["java", "-jar", "/app.jar"]
`;

export const docker: Addon = {
  id: "docker",
  label: "Docker",
  hint: "a small production image",
  apply(ctx, draft, template) {
    const ignore = [".git", ".env", ".env.*", "!.env.example", "*.db", "*.log"];
    switch (template.runtime) {
      case "node":
        draft.files.Dockerfile = nodeDockerfile(ctx, draft, template);
        ignore.push("node_modules", "dist", "build", ".next", ".astro", ".svelte-kit");
        ignore.push(".react-router");
        break;
      case "python":
        draft.files.Dockerfile = pythonDockerfile(ctx, template);
        ignore.push(".venv", "**/__pycache__", ".pytest_cache", ".ruff_cache", "db.sqlite3");
        break;
      case "go":
        draft.files.Dockerfile = goDockerfile;
        ignore.push("bin");
        break;
      case "rust":
        draft.files.Dockerfile = rustDockerfile(ctx.names.slug);
        ignore.push("target");
        break;
      case "java":
        draft.files.Dockerfile = javaDockerfile;
        ignore.push("target");
        break;
      case "static":
        draft.files["nginx.conf"] = nginxConf(false);
        draft.files.Dockerfile = `${nginx("", ".")}RUN rm /usr/share/nginx/html/nginx.conf
`;
        ignore.push("Dockerfile", ".dockerignore", "README.md", "AGENTS.md", "CLAUDE.md");
        ignore.push("LICENSE", ".validstart.json", ".gitignore", ".github");
        break;
      default:
        throw new Error(`No Dockerfile for ${template.runtime}.`);
    }
    draft.files[".dockerignore"] = `${[...new Set(ignore)].join("\n")}\n`;
  },
};
