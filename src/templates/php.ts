import type { Context, Draft, Template } from "../core/types.js";

function composerProject(pkg: string): Draft["external"] {
  return {
    tool: "composer",
    cmd: "composer",
    // Scripts run as part of Laravel's and Symfony's own setup (key generation, recipes).
    args: ["create-project", "--prefer-dist", "--no-interaction", "--no-progress", pkg, "."],
  };
}

const laravel: Template = {
  id: "laravel",
  label: "Laravel",
  hint: "created with the official laravel/laravel package",
  type: "backend",
  alsoIn: ["fullstack"],
  runtime: "php",
  languages: ["php"],
  addons: [],
  build(_ctx, draft) {
    draft.external = composerProject("laravel/laravel");
    draft.commands.dev = "php artisan serve";
    draft.commands.test = "php artisan test";
    draft.url = "http://localhost:8000";
    draft.layout["routes/web.php"] = "routes";
    draft.layout["app/"] = "application code";
  },
};

const symfony: Template = {
  id: "symfony",
  label: "Symfony",
  hint: "created with the official symfony/skeleton package",
  type: "backend",
  runtime: "php",
  languages: ["php"],
  addons: [],
  build(_ctx, draft) {
    draft.external = composerProject("symfony/skeleton");
    draft.commands.dev = "php -S localhost:8000 -t public";
    draft.url = "http://localhost:8000";
    draft.layout["src/Controller/"] = "routes and controllers";
    draft.layout["config/"] = "configuration";
  },
};

const slim: Template = {
  id: "slim",
  label: "Slim",
  hint: "micro framework for small APIs",
  type: "backend",
  runtime: "php",
  languages: ["php"],
  addons: ["testing"],
  build(ctx, draft) {
    phpBase(ctx, draft, {
      type: "project",
      require: { php: ">=8.2", "slim/slim": "^4.16", "slim/psr7": "^1.9" },
    });
    draft.commands.dev = "php -S localhost:8000 -t public";
    draft.url = "http://localhost:8000";
    draft.files["public/index.php"] = `<?php

declare(strict_types=1);

use App\\AppFactory;

require __DIR__ . '/../vendor/autoload.php';

AppFactory::create()->run();
`;
    draft.files["src/AppFactory.php"] = `<?php

declare(strict_types=1);

namespace App;

use Psr\\Http\\Message\\ResponseInterface as Response;
use Psr\\Http\\Message\\ServerRequestInterface as Request;
use Slim\\App;
use Slim\\Factory\\AppFactory as SlimFactory;

final class AppFactory
{
    public static function create(): App
    {
        $app = SlimFactory::create();
        $app->addErrorMiddleware(false, true, true);

        $app->get('/', fn (Request $request, Response $response) =>
            self::json($response, ['message' => 'Hello from Slim']));
        $app->get('/health', fn (Request $request, Response $response) =>
            self::json($response, ['status' => 'ok']));

        return $app;
    }

    /** @param array<string, mixed> $data */
    private static function json(Response $response, array $data): Response
    {
        $response->getBody()->write(json_encode($data, JSON_THROW_ON_ERROR));

        return $response->withHeader('Content-Type', 'application/json');
    }
}
`;
    if (ctx.has("testing")) {
      draft.files["tests/AppTest.php"] = `<?php

declare(strict_types=1);

namespace App\\Tests;

use App\\AppFactory;
use PHPUnit\\Framework\\TestCase;
use Slim\\Psr7\\Factory\\ServerRequestFactory;

final class AppTest extends TestCase
{
    public function testHealth(): void
    {
        $request = (new ServerRequestFactory())->createServerRequest('GET', '/health');
        $response = AppFactory::create()->handle($request);

        self::assertSame(200, $response->getStatusCode());
        self::assertJsonStringEqualsJsonString('{"status":"ok"}', (string) $response->getBody());
    }
}
`;
    }
    draft.layout["src/AppFactory.php"] = "the app and its routes";
    draft.layout["public/index.php"] = "the web entry point";
  },
};

function phpBase(
  ctx: Context,
  draft: Draft,
  options: { type: string; require: Record<string, string>; namespace?: string },
): void {
  const namespace = options.namespace ?? "App";
  const testing = ctx.has("testing");
  draft.files["composer.json"] = `${JSON.stringify(
    {
      name: `acme/${ctx.names.slug}`,
      description: `${ctx.names.display}, created with ValidStart`,
      type: options.type,
      license: ctx.license === "none" ? "proprietary" : ctx.license.toUpperCase(),
      require: options.require,
      // 11.5 covers PHP 8.2, newer majors need newer PHP. Composer picks the right one.
      ...(testing ? { "require-dev": { "phpunit/phpunit": "^11.5 || ^12.0 || ^13.0" } } : {}),
      autoload: { "psr-4": { [`${namespace}\\`]: "src/" } },
      ...(testing
        ? {
            "autoload-dev": { "psr-4": { [`${namespace}\\Tests\\`]: "tests/" } },
            scripts: { test: "phpunit" },
          }
        : {}),
      config: { "sort-packages": true },
    },
    null,
    4,
  )}\n`;
  if (testing) {
    draft.files["phpunit.xml"] = `<?xml version="1.0" encoding="UTF-8"?>
<phpunit xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:noNamespaceSchemaLocation="vendor/phpunit/phpunit/phpunit.xsd"
         bootstrap="vendor/autoload.php"
         colors="true"
         cacheDirectory=".phpunit.cache">
  <testsuites>
    <testsuite name="default">
      <directory>tests</directory>
    </testsuite>
  </testsuites>
</phpunit>
`;
    draft.commands.test = "composer test";
  }
  draft.gitignore.push("vendor/", ".phpunit.cache/");
}

const phpLib: Template = {
  id: "php-lib",
  label: "Composer package",
  hint: "PSR-4 autoloading",
  type: "library",
  runtime: "php",
  languages: ["php"],
  addons: ["testing"],
  build(ctx, draft) {
    const namespace = `Acme\\${ctx.names.pascal}`;
    phpBase(ctx, draft, { type: "library", require: { php: ">=8.2" }, namespace });
    draft.gitignore.push("composer.lock");
    draft.files["src/Greeting.php"] = `<?php

declare(strict_types=1);

namespace ${namespace};

final class Greeting
{
    public static function greet(string $name): string
    {
        return "Hello, {$name}!";
    }
}
`;
    if (ctx.has("testing")) {
      draft.files["tests/GreetingTest.php"] = `<?php

declare(strict_types=1);

namespace ${namespace}\\Tests;

use ${namespace}\\Greeting;
use PHPUnit\\Framework\\TestCase;

final class GreetingTest extends TestCase
{
    public function testGreetsByName(): void
    {
        self::assertSame('Hello, Ada!', Greeting::greet('Ada'));
    }
}
`;
    }
    draft.layout["src/Greeting.php"] = "the public API";
  },
};

export const phpTemplates: Template[] = [laravel, symfony, slim, phpLib];
