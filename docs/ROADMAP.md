# Roadmap

What was wrong with ValidStart 1.2.0, what other tools do, and what was built because of it.
Written in January 2027.

## Where 1.2.0 stood

All 68 menu options were generated and built before any code changed. They ran without a
terminal, so generators that only ask questions got no answers.

| Result | Options |
| --- | --- |
| Worked | Next.js, React, Express/Fastify/Koa in JavaScript, FastAPI, Flask, Gin, Fiber, Go, Rust and Java libraries, JavaScript and TypeScript libraries, Commander |
| Printed a message and made nothing | Vue, Svelte, Preact, Solid, Rails, ASP.NET |
| Crashed while generating | Express/Fastify/Koa/NestJS in TypeScript, Django + React, Buffalo, Yew + Actix |
| Made a project that didn't build | Actix, Rocket, Clap, StructOpt, Cobra, urfave/cli, Spring Boot |
| Ran the wrong or a retired package | Remix, Meteor, Blitz |
| Made something other than its label | Yargs (gave Commander), FastAPI + HTMX (no HTMX), Django (no Django project), Rollup, esbuild, Jest (all the same output) |

Other problems:

- An existing folder's files were replaced with no warning.
- The Tailwind option always failed. It called `tailwindcss init`, which no longer exists.
- Failed steps were mostly ignored, and half-made projects stayed behind.
- Nothing could run without questions, so it didn't work in scripts, CI or coding agents.
- There were no tests. `npm audit` reported 10 vulnerable dependencies, 2 of them critical.
- `--version` always printed 1.0.0, and generated licenses were cut short.

## Other tools

| Tool | What people get from it | What ValidStart took from it |
| --- | --- | --- |
| [create-vite](https://vite.dev/guide/) | Small, fast, many frameworks. [Works without questions](https://dev.to/bhuynhdev/3-cool-things-about-the-create-vite-cli-you-might-not-have-known-13ij) | Plain templates, no questions needed |
| [create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app) | `--yes`, saved choices, [AGENTS.md by default](https://nextjs.org/blog/next-16-2-ai) | All three |
| [create-t3-app](https://create.t3.gg/en/why) | Only adds a part when it solves a problem | A short list of add-ons that work together |
| [Better-T-Stack](https://www.better-t-stack.dev/docs/cli/options) | Many options, `--dry-run`, [`add` for existing projects](https://better-t-stack.dev/docs/cli-commands), a choice when the folder exists | Dry run, `add`, folder safety |
| [Copier](https://copier.readthedocs.io/en/latest/comparisons/) | Records answers and can [update a project later](https://copier.readthedocs.io/en/latest/updating/). By its own comparison, Cookiecutter and Yeoman can't | `.validstart.json`, which makes `add` safe |
| [tiged](https://github.com/tiged/tiged), [giget](https://github.com/unjs/giget) | Start from any Git repository, folder or tag | `--from` |

[The command line guidelines](https://clig.dev/) set the rest: check for a terminal, respect
`NO_COLOR`, offer `--json` and `--dry-run`, and say what to do after an error.

Most of these tools are deeper in one ecosystem. ValidStart's place is one command with the same
behaviour across seven languages. That only helps if every option works, which is why testing
comes first below.

## Done, in order of importance

1. **Every template is built in CI.** Nothing matters more than a project that runs. This also
   runs weekly, because templates break when their dependencies change.
2. **No questions needed.** `--yes` and a flag for every choice, for scripts, CI and agents.
3. **Safe by default.** Never replaces files without consent. Failures and Ctrl+C undo everything.
4. **Dry run**, to see files and commands first.
5. **Current frameworks.** Hono, SvelteKit, Astro, React Router and NestJS join working versions
   of the old list.
6. **Add-ons that fit together.** Tests, linting, Tailwind, SQLite, PostgreSQL, sign-in, Docker,
   GitHub Actions.
7. **`validstart add`.** Needs rarely stop at day one. It merges with edited files.
8. **npm, pnpm, Yarn, Bun, uv and pip.**
9. **AGENTS.md**, with the real commands of the project.
10. **Templates from Git**, for teams with their own starter.
11. **`validstart doctor`**, because seven languages means many tools.
12. **Presets and a config file.**
13. **JSON output and shell completion.**

## Left out

- **Hosting settings** for Vercel, Cloudflare, Fly and similar. They can't be tested without
  accounts. The Docker images run on any host that takes containers.
- **Rails, ASP.NET, Meteor, Buffalo, Yew, Blitz and tRPC.** They never worked or have a clear
  successor. Asking for one prints what to use instead.
- **Plugins.** `--from` covers most of that need with no API to maintain.

## Next

1. Updating a project to newer templates, as Copier does. `.validstart.json` already stores what
   that needs.
2. Sign-in for SvelteKit, React Router and the Python frameworks.
3. Linting for PHP and Java.
4. Testing generated projects on Windows. CI runs ValidStart's own tests there, but builds the
   projects on Linux only.
