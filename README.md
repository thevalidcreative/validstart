# ValidStart

[![CI](https://github.com/thevalidcreative/validstart/actions/workflows/ci.yml/badge.svg)](https://github.com/thevalidcreative/validstart/actions/workflows/ci.yml)

Start a project in TypeScript, JavaScript, Python, Go, Rust, Java or PHP with one command.

```sh
npx validstart create
```

Answer a few questions, or none:

```sh
npx validstart create my-api --template hono --addons sqlite,auth,docker --yes
```

```text
✔ Write 18 files
✔ npm install 11.7s
✔ git init --quiet

my-api is ready.

Next:
  cd my-api
  npm run db:push  # create the database tables
  npm run dev
```

- **Every template is generated, built and tested in CI**, and again every week.
- **Your files are safe.** It never replaces files without asking, and undoes everything if a step
  fails or you press Ctrl+C.
- **It keeps helping after day one.** `validstart add docker` extends a project, even after you
  have edited it.
- **It works in scripts and with coding agents**: no questions, `--json`, `--dry-run`, and an
  AGENTS.md in each project.

You need [Node.js](https://nodejs.org) 22.12 or newer, plus the tools for the language you pick.
`validstart doctor` shows what you have. To keep the command around, run
`npm install -g validstart`.

## Templates

| Type | `--template` |
| --- | --- |
| Frontend | `react` `vue` `svelte` `preact` `solid` `astro` `static` |
| Backend, Node.js | `hono` `express` `fastify` `koa` `nest` |
| Backend, other | `fastapi` `flask` · `go-http` `gin` `fiber` `echo` · `axum` `actix` `rocket` · `spring-boot` · `laravel` `symfony` `slim` |
| Fullstack | `next` `react-router` `sveltekit` · `django` `fastapi-htmx` · `echo-react` · `spring-thymeleaf` |
| CLI tool | `commander` `yargs` · `typer` `click` · `cobra` `urfave-cli` · `clap` |
| Library | `node-lib` · `python-lib` · `go-lib` · `rust-lib` · `java-lib` `java-lib-gradle` · `php-lib` |

Where a template has both languages, TypeScript is the default. Use `--lang js` for JavaScript.
Laravel and Symfony are created with their official Composer packages.

## Add-ons

| Add-on | What you get | Works with |
| --- | --- | --- |
| `testing` | A test runner and a passing test. On by default | All but `static`, `laravel` (has its own) and `symfony` |
| `lint` | Biome for JavaScript, Ruff for Python. On by default | JavaScript, TypeScript, Python |
| `agents` | AGENTS.md and CLAUDE.md. On by default | All |
| `ci` | A GitHub Actions workflow that runs your checks | All |
| `docker` | A small production image | Apps and servers, except PHP and `echo-react` |
| `tailwind` | Tailwind CSS 4 | React, Vue, Svelte, Preact, Solid, Astro, Next.js, React Router, SvelteKit |
| `sqlite`, `postgres` | A database, a table and example routes, with Drizzle or SQLAlchemy | Hono, Express, Fastify, Next.js, FastAPI, Flask |
| `auth` | Email and password sign-in with Better Auth. Needs a database | Hono, Express, Next.js |

`validstart list` shows them all. If two things don't fit together, the error says what does.

## Commands

### `validstart create [name]`

`init` does the same. Without `--yes`, it asks for whatever the flags leave open. Lists have a
Back entry, and you can change any answer before anything is written.

```sh
validstart create shop -t next -a tailwind,postgres,auth -p pnpm
validstart create tools/report -t typer --yes
validstart create @acme/utils -t node-lib --license mit --yes
validstart create api -t express --with zod,pino --yes
validstart create api -t gin --dry-run
```

| Option | |
| --- | --- |
| `-t, --template <name>` | What to create |
| `-l, --lang <language>` | `ts` or `js`, where a template has both |
| `-a, --addons <names>` | Comma-separated, or `none`. Replaces the default add-ons |
| `-p, --pm <name>` | `npm`, `pnpm`, `yarn`, `bun`. `uv` or `pip` for Python |
| `-w, --with <packages>` | More packages to install |
| `--from <source>` | Start from a Git repository |
| `--preset <name>`, `--save-preset <name>` | Use or save a set of choices |
| `--license <name>`, `--author <name>` | `mit`, `isc` or `none`. Libraries and CLIs get MIT by default |
| `--no-install`, `--no-git` | Skip a step |
| `-y, --yes` | Don't ask anything |
| `--dry-run` | Show files and commands, write nothing |
| `--force` | Write into a folder that has files. Replaces files with the same name, except `.env` |
| `--keep-on-error` | Keep the files if a step fails |
| `--verbose` | Show the output of every command |
| `--json` | Print the result as JSON |

### `validstart add <addons>`

Run it inside a project.

```sh
validstart add docker ci
validstart add postgres auth --dry-run
```

Dependencies, ignore files and `.env` are merged with your changes. If you have edited another
file that needs a change, yours stays and the new version is saved next to it as
`<file>.validstart-new`. `ci` and `agents` also work in projects that ValidStart didn't create.

### `validstart create --from <source>`

```sh
validstart create my-app --from owner/repo
validstart create my-app --from owner/repo/templates/web#v2
validstart create my-app --from gitlab:owner/repo
validstart create my-app --from git@example.com:team/starter.git#main:web
```

You get the files with a fresh history and your project's name. Nothing from the template runs
unless you choose to install its dependencies.

### `validstart doctor [template]`

Checks which tools are installed, or only those a template needs.

### `validstart config` and `validstart preset`

```sh
validstart config set packageManager pnpm
validstart config list
validstart create a -t hono -a sqlite,docker --save-preset api
validstart create b --preset api --yes
validstart preset list
```

Settings are `packageManager`, `pythonManager`, `license`, `author`, `git` and `install`. To share
them with a team, commit a `validstart.config.json` and run ValidStart in that folder:

```json
{
  "defaults": { "packageManager": "pnpm" },
  "presets": { "api": { "template": "hono", "addons": ["testing", "lint", "docker"] } }
}
```

Flags win over presets, presets over the folder's file, and that over your own settings.

### `validstart completion <shell>`

```sh
echo 'source <(validstart completion bash)' >> ~/.bashrc
echo 'source <(validstart completion zsh)' >> ~/.zshrc
validstart completion fish > ~/.config/fish/completions/validstart.fish
```

For zsh, put the line after `compinit`.

### In scripts

With `--json`, stdout holds one JSON document and progress goes to stderr. Exit codes are 0 for
success, 1 for a failure, 2 for wrong input and 130 when cancelled. `NO_COLOR` and `--no-color`
turn off colour. Without a terminal it never waits for an answer.

## Coming from 1.x

`validstart init` still works, and so does `validstart hello`. These things changed:

- Node.js 22.12 or newer is required.
- The long list of extra tools is gone, because most entries did nothing. Use add-ons, or `--with`
  for any package.
- `install.sh` is no longer written. The README of each project lists its commands.
- These options were removed: Remix (now React Router), Rails, ASP.NET, Meteor, Blitz, tRPC,
  Buffalo, Yew, Oclif, Enquirer, StructOpt, Poetry, Setuptools, Rollup, esbuild and SWC. Asking
  for one prints what to use instead.
- Apps no longer get a license by default.

## Contributing

```sh
git clone https://github.com/thevalidcreative/validstart.git
cd validstart
npm install
npm run dev -- create my-app
```

| Command | |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm test` | The quick checks |
| `VALIDSTART_E2E=hono npm run test:e2e` | Generate, build and run projects. Takes a template or a group: `web`, `node`, `python`, `go`, `rust`, `java`, `php`, `docker` |
| `npm run check:versions` | Find templates that use an old major version |

Templates are in `src/templates` and add-ons in `src/addons`. A new template needs a case in
`test/e2e/cases.ts`, or the tests fail. Commits follow
[Conventional Commits](https://www.conventionalcommits.org). See the
[roadmap](docs/ROADMAP.md) for what comes next.

## License

ISC

## Author

Made by Ibeh Precious (The Valid Creative).

- This project: [validstart.thevalidcreative.com](https://validstart.thevalidcreative.com)
- Portfolio: [thevalidcreative.com](https://www.thevalidcreative.com)
- GitHub: [thevalidcreative](https://github.com/thevalidcreative)
- LinkedIn: [thevalidcreative](https://www.linkedin.com/in/thevalidcreative)
- X: [yovalidcreative](https://x.com/yovalidcreative)
