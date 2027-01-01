import type { Context, Draft, Template } from "../core/types.js";
import { json } from "./shared.js";
import { viteTemplates } from "./vite.js";

const modulePath = (ctx: Context) => `example.com/${ctx.names.slug}`;

function goBase(ctx: Context, draft: Draft, requires: string[]): void {
  draft.files["go.mod"] = `module ${modulePath(ctx)}

go 1.25.0
${requires.length ? `\nrequire (\n${requires.map((r) => `\t${r}\n`).join("")})\n` : ""}`;
  draft.gitignore.push("bin/", "*.exe", "*.test", "coverage.out");
  draft.commands.lint = "go vet ./...";
  draft.commands.format = "gofmt -w .";
  if (ctx.has("testing")) draft.commands.test = "go test ./...";
}

function server(
  ctx: Context,
  draft: Draft,
  options: { requires: string[]; app: string; listen: string; test: string; imports?: string },
): void {
  goBase(ctx, draft, options.requires);
  draft.commands.dev = "go run .";
  draft.commands.build = `go build -o bin/${ctx.names.slug} .`;
  draft.commands.start = `./bin/${ctx.names.slug}`;
  draft.env.push({
    key: "PORT",
    value: "3000",
    comment: "Read from the environment, not this file",
  });
  draft.url = "http://localhost:3000";
  draft.files["app.go"] = options.app;
  draft.files["main.go"] = `package main

import (
	"log"
${options.imports ?? ""}	"os"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}

	log.Printf("Listening on http://localhost:%s", port)
	log.Fatal(${options.listen})
}
`;
  if (ctx.has("testing")) draft.files["app_test.go"] = options.test;
  draft.layout["app.go"] = "the app and its routes";
  draft.layout["main.go"] = "starts the server";
}

const recorderTest = (handler: string) => `package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealth(t *testing.T) {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/health", nil)
	${handler}.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
	if !strings.Contains(recorder.Body.String(), \`"ok"\`) {
		t.Fatalf("unexpected body: %s", recorder.Body.String())
	}
}
`;

const goHttp: Template = {
  id: "go-http",
  label: "net/http",
  hint: "standard library only",
  type: "backend",
  runtime: "go",
  languages: ["go"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    server(ctx, draft, {
      requires: [],
      imports: '\t"net/http"\n',
      app: `package main

import (
	"encoding/json"
	"log"
	"net/http"
)

func newApp() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"message": "Hello from Go"})
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	return mux
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("writing response: %v", err)
	}
}
`,
      listen: 'http.ListenAndServe(":"+port, newApp())',
      test: recorderTest("newApp()"),
    });
  },
};

const gin: Template = {
  id: "gin",
  label: "Gin",
  hint: "popular router with middleware",
  type: "backend",
  runtime: "go",
  languages: ["go"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    server(ctx, draft, {
      requires: ["github.com/gin-gonic/gin v1.13.0"],
      app: `package main

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func newApp() *gin.Engine {
	app := gin.Default()
	app.GET("/", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"message": "Hello from Gin"})
	})
	app.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	return app
}
`,
      listen: 'newApp().Run(":" + port)',
      test: recorderTest("newApp()"),
    });
  },
};

const fiber: Template = {
  id: "fiber",
  label: "Fiber",
  hint: "Express-style API on fasthttp",
  type: "backend",
  runtime: "go",
  languages: ["go"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    server(ctx, draft, {
      requires: ["github.com/gofiber/fiber/v3 v3.8.0"],
      app: `package main

import "github.com/gofiber/fiber/v3"

func newApp() *fiber.App {
	app := fiber.New()
	app.Get("/", func(c fiber.Ctx) error {
		return c.JSON(fiber.Map{"message": "Hello from Fiber"})
	})
	app.Get("/health", func(c fiber.Ctx) error {
		return c.JSON(fiber.Map{"status": "ok"})
	})
	return app
}
`,
      listen: 'newApp().Listen(":" + port)',
      test: `package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHealth(t *testing.T) {
	response, err := newApp().Test(httptest.NewRequest(http.MethodGet, "/health", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()

	if response.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", response.StatusCode)
	}
}
`,
    });
  },
};

const echoApp = (extra = "", imports = "") => `package main

import (
${imports}	"net/http"

	"github.com/labstack/echo/v5"
)

func newApp() *echo.Echo {
	app := echo.New()
	app.GET("/api/hello", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]string{"message": "Hello from Echo"})
	})
	app.GET("/health", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})
${extra}	return app
}
`;

const echo: Template = {
  id: "echo",
  label: "Echo",
  hint: "minimal, with good middleware",
  type: "backend",
  runtime: "go",
  languages: ["go"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    server(ctx, draft, {
      requires: ["github.com/labstack/echo/v5 v5.5.0"],
      app: echoApp().replace('"/api/hello"', '"/"'),
      listen: 'newApp().Start(":" + port)',
      test: recorderTest("newApp()"),
    });
  },
};

const echoReact: Template = {
  id: "echo-react",
  label: "Echo + React",
  hint: "Go API that serves a Vite React app from one binary",
  type: "fullstack",
  runtime: "go",
  languages: ["go"],
  addons: ["testing"],
  build(ctx, draft) {
    server(ctx, draft, {
      requires: ["github.com/labstack/echo/v5 v5.5.0"],
      app: echoApp(
        `
	// The built frontend is embedded, so the binary is all you deploy.
	dist, err := fs.Sub(webFiles, "web/dist")
	if err != nil {
		panic(err)
	}
	app.GET("/*", echo.WrapHandler(http.FileServerFS(dist)))
`,
        '\t"embed"\n\t"io/fs"\n',
      ).replace("func newApp", "//go:embed all:web/dist\nvar webFiles embed.FS\n\nfunc newApp"),
      listen: 'newApp().Start(":" + port)',
      test: recorderTest("newApp()"),
    });

    const react = viteTemplates.find((template) => template.id === "react");
    if (!react) throw new Error("The React template is missing.");
    const web: Draft = {
      ...draft,
      files: {},
      pkg: { fields: {}, scripts: {}, dependencies: [], devDependencies: [] },
      layout: {},
      gitignore: [],
    };
    const webCtx: Context = {
      ...ctx,
      ts: true,
      ext: "ts",
      extx: "tsx",
      t: (text) => text,
      has: () => false,
    };
    react.build(webCtx, web);
    web.pkg.fields.private = true;
    web.files["src/App.tsx"] = `import { useEffect, useState } from "react";

export default function App() {
  const [message, setMessage] = useState("Loading...");

  useEffect(() => {
    fetch("/api/hello")
      .then((response) => response.json())
      .then((data: { message: string }) => setMessage(data.message))
      .catch(() => setMessage("The API isn't running. Start it with: go run ."));
  }, []);

  return (
    <main>
      <h1>{message}</h1>
      <p>
        Edit <code>web/src/App.tsx</code> and save to see your change.
      </p>
    </main>
  );
}
`;
    web.files["vite.config.ts"] = `import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:3000" } },
});
`;
    // Vite copies public/ into dist/, which keeps the folder there for go:embed.
    web.files["public/.gitkeep"] = "";
    for (const [file, content] of Object.entries(web.files)) draft.files[`web/${file}`] = content;
    draft.files["web/dist/.gitkeep"] = "";
    draft.nested = { dir: "web", pkg: web.pkg, name: `${ctx.names.slug}-web` };
    draft.gitignore.push("node_modules/", "web/dist/*", "!web/dist/.gitkeep");
    draft.extraInstall.push({ cmd: "npm", args: ["install"], cwd: "web" });
    draft.commands.build = `npm --prefix web run build && go build -o bin/${ctx.names.slug} .`;
    draft.setup.push({
      command: "npm --prefix web run dev",
      why: "run the frontend with hot reload, in a second terminal",
    });
    draft.layout["web/"] = "the React frontend (npm)";
  },
};

function goCli(ctx: Context, draft: Draft, requires: string[], main: string): void {
  goBase(ctx, draft, requires);
  draft.commands.dev = "go run . hello";
  draft.commands.build = `go build -o bin/${ctx.names.slug} .`;
  draft.files["main.go"] = main;
  draft.files["greet.go"] = `package main

import "strings"

func greet(name string, shout bool) string {
	text := "Hello, " + name + "!"
	if shout {
		return strings.ToUpper(text)
	}
	return text
}
`;
  if (ctx.has("testing")) {
    draft.files["greet_test.go"] = `package main

import "testing"

func TestGreet(t *testing.T) {
	if got := greet("Ada", false); got != "Hello, Ada!" {
		t.Errorf("greet() = %q", got)
	}
	if got := greet("Ada", true); got != "HELLO, ADA!" {
		t.Errorf("greet() = %q", got)
	}
}
`;
  }
  draft.layout["main.go"] = "the commands";
  draft.layout["greet.go"] = "the logic, kept apart so it is easy to test";
}

const cobra: Template = {
  id: "cobra",
  label: "Cobra",
  hint: "used by kubectl, gh and Hugo",
  type: "cli",
  runtime: "go",
  languages: ["go"],
  addons: ["testing"],
  build(ctx, draft) {
    goCli(
      ctx,
      draft,
      ["github.com/spf13/cobra v1.10.2"],
      `package main

import (
	"fmt"
	"os"

	"github.com/spf13/cobra"
)

func main() {
	root := &cobra.Command{
		Use:     ${json(ctx.names.slug).trim()},
		Short:   "A command-line tool",
		Version: "0.1.0",
	}

	var shout bool
	hello := &cobra.Command{
		Use:   "hello [name]",
		Short: "Say hello",
		Args:  cobra.MaximumNArgs(1),
		Run: func(cmd *cobra.Command, args []string) {
			name := "world"
			if len(args) > 0 {
				name = args[0]
			}
			fmt.Fprintln(cmd.OutOrStdout(), greet(name, shout))
		},
	}
	hello.Flags().BoolVarP(&shout, "shout", "s", false, "use capital letters")
	root.AddCommand(hello)

	if err := root.Execute(); err != nil {
		os.Exit(1)
	}
}
`,
    );
  },
};

const urfave: Template = {
  id: "urfave-cli",
  label: "urfave/cli",
  hint: "small and declarative",
  type: "cli",
  runtime: "go",
  languages: ["go"],
  addons: ["testing"],
  build(ctx, draft) {
    goCli(
      ctx,
      draft,
      ["github.com/urfave/cli/v3 v3.17.1"],
      `package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"github.com/urfave/cli/v3"
)

func main() {
	app := &cli.Command{
		Name:    ${json(ctx.names.slug).trim()},
		Usage:   "a command-line tool",
		Version: "0.1.0",
		Commands: []*cli.Command{
			{
				Name:      "hello",
				Usage:     "say hello",
				ArgsUsage: "[name]",
				Flags: []cli.Flag{
					&cli.BoolFlag{Name: "shout", Aliases: []string{"s"}, Usage: "use capital letters"},
				},
				Action: func(_ context.Context, cmd *cli.Command) error {
					name := "world"
					if cmd.Args().Present() {
						name = cmd.Args().First()
					}
					fmt.Println(greet(name, cmd.Bool("shout")))
					return nil
				},
			},
		},
	}

	if err := app.Run(context.Background(), os.Args); err != nil {
		log.Fatal(err)
	}
}
`,
    );
  },
};

const goLib: Template = {
  id: "go-lib",
  label: "Go module",
  hint: "an importable package",
  type: "library",
  runtime: "go",
  languages: ["go"],
  addons: ["testing"],
  build(ctx, draft) {
    goBase(ctx, draft, []);
    draft.commands.build = "go build ./...";
    const file = ctx.names.flat;
    draft.files[`${file}.go`] = `// Package ${file} is ready for your code.
package ${file}

// Greet returns a friendly greeting.
func Greet(name string) string {
	return "Hello, " + name + "!"
}
`;
    if (ctx.has("testing")) {
      draft.files[`${file}_test.go`] = `package ${file}

import "testing"

func TestGreet(t *testing.T) {
	if got := Greet("Ada"); got != "Hello, Ada!" {
		t.Errorf("Greet() = %q", got)
	}
}
`;
    }
    draft.layout[`${file}.go`] = "the public API";
  },
};

export const goTemplates: Template[] = [goHttp, gin, fiber, echo, echoReact, cobra, urfave, goLib];
