import { pythonCommand, pythonRun } from "../core/pm.js";
import type { Context, Draft, Template } from "../core/types.js";
import { escapeHtml } from "./shared.js";
import { baseCss, favicon } from "./vite.js";

const hasDb = (ctx: Context) => ctx.has("sqlite") || ctx.has("postgres");

function pythonCommands(ctx: Context, draft: Draft): void {
  if (ctx.has("testing")) {
    draft.py.devDependencies.push("pytest>=9.0");
    draft.py.extraToml.push(
      `[tool.pytest.ini_options]\ntestpaths = ["tests"]${draft.py.packaged ? "" : '\npythonpath = ["."]'}`,
    );
    draft.commands.test = pythonRun(ctx.pm, "pytest");
  }
  draft.gitignore.push(".venv/", "__pycache__/", "*.py[cod]", ".pytest_cache/", ".ruff_cache/");
}

function web(ctx: Context, draft: Draft): void {
  draft.env.push({ key: "PORT", value: "8000" });
  draft.url = "http://localhost:8000";
  draft.layout["app/main.py"] = "the app and its routes";
  draft.files["app/__init__.py"] = "";
  pythonCommands(ctx, draft);
}

const notesModels = `from pydantic import BaseModel, ConfigDict, Field


class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class NoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
`;

const fastapi: Template = {
  id: "fastapi",
  label: "FastAPI",
  hint: "typed JSON APIs with automatic docs",
  type: "backend",
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint", "sqlite", "postgres", "docker"],
  build(ctx, draft) {
    web(ctx, draft);
    draft.py.dependencies.push("fastapi>=0.170", "uvicorn[standard]>=0.58");
    if (ctx.has("testing")) draft.py.devDependencies.push("httpx2>=2.0");
    draft.commands.dev = pythonRun(ctx.pm, "uvicorn app.main:app --reload --port 8000");
    draft.commands.start = pythonRun(ctx.pm, "uvicorn app.main:app --host 0.0.0.0 --port 8000");

    if (hasDb(ctx)) {
      draft.files["app/schemas.py"] = notesModels;
      draft.files["app/main.py"] = `from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy.orm import Session

from app.db import Note, add_note, create_tables, get_session, list_notes
from app.schemas import NoteIn, NoteOut


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    create_tables()
    yield


app = FastAPI(title=${JSON.stringify(ctx.names.display)}, lifespan=lifespan)
SessionDep = Annotated[Session, Depends(get_session)]


@app.get("/")
def index() -> dict[str, str]:
    return {"message": "Hello from FastAPI"}


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/notes", response_model=list[NoteOut])
def read_notes(session: SessionDep) -> list[Note]:
    return list_notes(session)


@app.post("/notes", response_model=NoteOut, status_code=201)
def create_note(note: NoteIn, session: SessionDep) -> Note:
    return add_note(session, note.title)
`;
    } else {
      draft.files["app/main.py"] = `from fastapi import FastAPI

app = FastAPI(title=${JSON.stringify(ctx.names.display)})


@app.get("/")
def index() -> dict[str, str]:
    return {"message": "Hello from FastAPI"}


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
`;
    }
    if (ctx.has("testing")) {
      draft.files["tests/test_app.py"] = `from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
`;
    }
  },
};

const flask: Template = {
  id: "flask",
  label: "Flask",
  hint: "small and flexible",
  type: "backend",
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint", "sqlite", "postgres", "docker"],
  build(ctx, draft) {
    web(ctx, draft);
    draft.py.dependencies.push("flask>=3.1", "gunicorn>=23.0; sys_platform != 'win32'");
    draft.commands.dev = pythonRun(ctx.pm, "flask --app app.main run --debug --port 8000");
    draft.commands.start = pythonRun(ctx.pm, "gunicorn app.main:app --bind 0.0.0.0:8000");
    const db = hasDb(ctx);
    draft.files["app/main.py"] = `from flask import Flask, jsonify${db ? ", request" : ""}
${db ? "\nfrom app.db import SessionLocal, add_note, create_tables, list_notes\n" : ""}

def create_app() -> Flask:
    app = Flask(__name__)
${db ? "    create_tables()\n" : ""}
    @app.get("/")
    def index():
        return jsonify(message="Hello from Flask")

    @app.get("/health")
    def health():
        return jsonify(status="ok")
${
  db
    ? `
    @app.get("/notes")
    def read_notes():
        with SessionLocal() as session:
            return jsonify([{"id": n.id, "title": n.title} for n in list_notes(session)])

    @app.post("/notes")
    def create_note():
        body = request.get_json(silent=True)
        title = body.get("title") if isinstance(body, dict) else None
        if not isinstance(title, str) or not title.strip():
            return jsonify(error="title is required"), 400
        with SessionLocal() as session:
            note = add_note(session, title.strip())
            return jsonify(id=note.id, title=note.title), 201
`
    : ""
}
    return app


app = create_app()
`;
    if (ctx.has("testing")) {
      draft.files["tests/test_app.py"] = `from app.main import app


def test_health() -> None:
    response = app.test_client().get("/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok"}
`;
    }
  },
};

const fastapiHtmx: Template = {
  id: "fastapi-htmx",
  label: "FastAPI + HTMX",
  hint: "server-rendered pages with no JavaScript build",
  type: "fullstack",
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint", "docker"],
  build(ctx, draft) {
    web(ctx, draft);
    draft.py.dependencies.push("fastapi>=0.170", "uvicorn[standard]>=0.58", "jinja2>=3.1");
    if (ctx.has("testing")) draft.py.devDependencies.push("httpx2>=2.0");
    draft.commands.dev = pythonRun(ctx.pm, "uvicorn app.main:app --reload --port 8000");
    draft.commands.start = pythonRun(ctx.pm, "uvicorn app.main:app --host 0.0.0.0 --port 8000");
    draft.files["app/main.py"] = `from itertools import count
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

HERE = Path(__file__).parent

app = FastAPI(title=${JSON.stringify(ctx.names.display)})
app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")
templates = Jinja2Templates(directory=HERE / "templates")

# Kept in memory for the example. Each server process has its own counter.
clicks = count(1)


@app.get("/", response_class=HTMLResponse)
def index(request: Request) -> HTMLResponse:
    return templates.TemplateResponse(request, "index.html")


@app.post("/clicked", response_class=HTMLResponse)
def clicked(request: Request) -> HTMLResponse:
    return templates.TemplateResponse(request, "_count.html", {"count": next(clicks)})


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
`;
    draft.files["app/templates/base.html"] = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" type="image/svg+xml" href="{{ url_for('static', path='favicon.svg') }}" />
    <link rel="stylesheet" href="{{ url_for('static', path='styles.css') }}" />
    <script
      src="https://cdn.jsdelivr.net/npm/htmx.org@2.0.11/dist/htmx.min.js"
      integrity="sha384-2OatzQy1H+Zd/IIrjr1TcuDGqLXeHhbooAyJY1KdQMKnr4LZ22k31GBLdYKHmVjg"
      crossorigin="anonymous"
      defer
    ></script>
    <title>{% block title %}${escapeHtml(ctx.names.display)}{% endblock %}</title>
  </head>
  <body>
    {% block content %}{% endblock %}
  </body>
</html>
`;
    draft.files["app/templates/index.html"] = `{% extends "base.html" %}
{% block content %}
<main>
  <h1>${escapeHtml(ctx.names.display)}</h1>
  <p>Edit <code>app/templates/index.html</code> and reload to see your change.</p>
  <button type="button" hx-post="/clicked" hx-target="#count">Click me</button>
  <p id="count">Not clicked yet.</p>
</main>
{% endblock %}
`;
    draft.files["app/templates/_count.html"] =
      "Clicked {{ count }} time{{ '' if count == 1 else 's' }}.\n";
    draft.files["app/static/styles.css"] = baseCss;
    draft.files["app/static/favicon.svg"] = favicon;
    draft.layout["app/templates/"] = "pages and the fragments HTMX swaps in";
    if (ctx.has("testing")) {
      draft.files["tests/test_app.py"] = `from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_index_renders() -> None:
    response = client.get("/")
    assert response.status_code == 200
    assert "hx-post" in response.text


def test_click_returns_a_fragment() -> None:
    response = client.post("/clicked")
    assert response.status_code == 200
    assert "<html" not in response.text
    assert "Clicked" in response.text
`;
    }
  },
};

const django: Template = {
  id: "django",
  label: "Django",
  hint: "admin, ORM and templates included",
  type: "fullstack",
  alsoIn: ["backend"],
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint", "docker"],
  build(ctx, draft) {
    pythonCommands(ctx, draft);
    draft.py.dependencies.push(
      "django>=6.0,<7.0; python_version >= '3.12'",
      "django>=5.2,<6.0; python_version < '3.12'",
      "gunicorn>=23.0; sys_platform != 'win32'",
      "whitenoise>=6.9",
    );
    draft.env.push(
      { key: "DJANGO_SECRET_KEY", value: "", comment: "Any long random string", generate: true },
      { key: "DJANGO_DEBUG", value: "true", comment: "Set to false in production" },
      { key: "DJANGO_ALLOWED_HOSTS", value: "localhost,127.0.0.1", comment: "Comma separated" },
    );
    draft.gitignore.push("db.sqlite3", "staticfiles/");
    draft.url = "http://localhost:8000";
    draft.commands.dev = pythonRun(ctx.pm, "python manage.py runserver 8000");
    draft.commands.start = pythonRun(
      ctx.pm,
      "gunicorn config.wsgi:application --bind 0.0.0.0:8000",
    );
    draft.setup.push({
      command: pythonRun(ctx.pm, "python manage.py migrate"),
      why: "create the database tables",
    });
    draft.files["manage.py"] = `#!/usr/bin/env python
import os
import sys


def main() -> None:
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    from django.core.management import execute_from_command_line

    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
`;
    draft.files["config/__init__.py"] = "";
    draft.files["config/env.py"] = `import os
from pathlib import Path


def load_env(path: Path) -> None:
    """Read KEY=value lines from a file. Real environment variables win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip("\\"'"))
`;
    draft.files["config/settings.py"] = `import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from config.env import load_env

BASE_DIR = Path(__file__).resolve().parent.parent
load_env(BASE_DIR / ".env")

DEBUG = os.environ.get("DJANGO_DEBUG", "false").lower() == "true"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("Set DJANGO_SECRET_KEY. See .env.example.")
    SECRET_KEY = "insecure-development-key"

hosts = os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",")
ALLOWED_HOSTS = [host.strip() for host in hosts if host.strip()]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "pages",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    # Serves CSS and images in production. Run collectstatic when you deploy.
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
`;
    draft.files["config/urls.py"] = `from django.contrib import admin
from django.urls import path

from pages import views

urlpatterns = [
    path("admin/", admin.site.urls),
    path("", views.index, name="index"),
    path("health", views.health, name="health"),
]
`;
    for (const kind of ["wsgi", "asgi"]) {
      draft.files[`config/${kind}.py`] = `import os

from django.core.${kind} import get_${kind}_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

application = get_${kind}_application()
`;
    }
    draft.files["pages/__init__.py"] = "";
    draft.files["pages/apps.py"] = `from django.apps import AppConfig


class PagesConfig(AppConfig):
    name = "pages"
`;
    draft.files["pages/views.py"] = `from django.http import HttpRequest, HttpResponse, JsonResponse
from django.shortcuts import render


def index(request: HttpRequest) -> HttpResponse:
    return render(request, "pages/index.html")


def health(_: HttpRequest) -> JsonResponse:
    return JsonResponse({"status": "ok"})
`;
    draft.files["pages/migrations/__init__.py"] = "";
    draft.files["pages/static/pages/styles.css"] = baseCss;
    draft.files["pages/templates/pages/index.html"] = `{% load static %}
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="{% static 'pages/styles.css' %}" />
    <title>${escapeHtml(ctx.names.display)}</title>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(ctx.names.display)}</h1>
      <p>Edit <code>pages/templates/pages/index.html</code> and reload to see your change.</p>
    </main>
  </body>
</html>
`;
    if (ctx.has("testing")) {
      draft.py.devDependencies.push("pytest-django>=4.11");
      const last = draft.py.extraToml.length - 1;
      draft.py.extraToml[last] += '\nDJANGO_SETTINGS_MODULE = "config.settings"';
      draft.files["tests/conftest.py"] = `import os

# Tests never depend on the secret in .env.
os.environ.setdefault("DJANGO_SECRET_KEY", "test-only")
`;
      draft.files["tests/test_pages.py"] = `from django.test import Client


def test_health() -> None:
    response = Client().get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_index_renders() -> None:
    assert Client().get("/").status_code == 200
`;
    }
    draft.layout["config/"] = "settings and URLs";
    draft.layout["pages/"] = "an example app with one page";
  },
};

function packaged(ctx: Context, draft: Draft): string {
  draft.py.packaged = true;
  pythonCommands(ctx, draft);
  const pkg = `src/${ctx.names.snake}`;
  draft.gitignore.push("dist/", "*.egg-info/");
  draft.commands.build =
    ctx.pm === "uv" ? "uv build" : `${pythonCommand} -m pip wheel --no-deps -w dist .`;
  return pkg;
}

const greet = `def greet(name: str, shout: bool = False) -> str:
    """Return a friendly greeting."""
    text = f"Hello, {name}!"
    return text.upper() if shout else text
`;

const greetTest = (module: string) => `from ${module} import greet


def test_greet() -> None:
    assert greet("Ada") == "Hello, Ada!"


def test_shout() -> None:
    assert greet("Ada", shout=True) == "HELLO, ADA!"
`;

function pythonCli(ctx: Context, draft: Draft, dependency: string, source: string): void {
  const pkg = packaged(ctx, draft);
  draft.py.dependencies.push(dependency);
  draft.py.scripts[ctx.names.slug] = `${ctx.names.snake}.cli:main`;
  draft.files[`${pkg}/__init__.py`] = "";
  draft.files[`${pkg}/__main__.py`] = `from ${ctx.names.snake}.cli import main

main()
`;
  draft.files[`${pkg}/greet.py`] = greet;
  draft.files[`${pkg}/cli.py`] = source;
  if (ctx.has("testing")) {
    draft.files["tests/test_greet.py"] = greetTest(`${ctx.names.snake}.greet`);
  }
  draft.commands.dev = pythonRun(ctx.pm, `${ctx.names.slug} hello`);
  draft.layout[`${pkg}/cli.py`] = "the commands";
  draft.layout[`${pkg}/greet.py`] = "the logic, kept apart so it is easy to test";
}

const typer: Template = {
  id: "typer",
  label: "Typer",
  hint: "commands from type hints",
  type: "cli",
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint"],
  build(ctx, draft) {
    pythonCli(
      ctx,
      draft,
      "typer>=0.20",
      `from typing import Annotated

import typer

from ${ctx.names.snake}.greet import greet

app = typer.Typer(no_args_is_help=True, help="A command-line tool.")


@app.callback()
def root() -> None:
    """Keeps "hello" a subcommand while it is the only one."""


@app.command()
def hello(
    name: Annotated[str, typer.Argument(help="Who to greet.")] = "world",
    shout: Annotated[bool, typer.Option("--shout", "-s", help="Use capital letters.")] = False,
) -> None:
    """Say hello."""
    typer.echo(greet(name, shout))


def main() -> None:
    app()
`,
    );
  },
};

const click: Template = {
  id: "click",
  label: "Click",
  hint: "composable commands with decorators",
  type: "cli",
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint"],
  build(ctx, draft) {
    pythonCli(
      ctx,
      draft,
      "click>=8.3",
      `import click

from ${ctx.names.snake}.greet import greet


@click.group(help="A command-line tool.")
def main() -> None:
    pass


@main.command()
@click.argument("name", default="world")
@click.option("--shout", "-s", is_flag=True, help="Use capital letters.")
def hello(name: str, shout: bool) -> None:
    """Say hello."""
    click.echo(greet(name, shout))
`,
    );
  },
};

const pythonLib: Template = {
  id: "python-lib",
  label: "Python package",
  hint: "src layout, Hatchling build",
  type: "library",
  runtime: "python",
  languages: ["python"],
  addons: ["testing", "lint"],
  build(ctx, draft) {
    const pkg = packaged(ctx, draft);
    draft.files[`${pkg}/__init__.py`] = greet;
    draft.files[`${pkg}/py.typed`] = "";
    if (ctx.has("testing")) draft.files["tests/test_greet.py"] = greetTest(ctx.names.snake);
    draft.layout[`${pkg}/__init__.py`] = "the public API";
  },
};

export const pythonTemplates: Template[] = [
  fastapi,
  flask,
  django,
  fastapiHtmx,
  typer,
  click,
  pythonLib,
];
