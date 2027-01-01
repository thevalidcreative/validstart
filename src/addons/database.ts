import { runScript } from "../core/pm.js";
import type { Addon, Context, Draft, Template } from "../core/types.js";

/** Next resolves extensionless imports. Plain Node needs the .js. */
export const importExt = (template: Template) => (template.id === "next" ? "" : ".js");

const compose = (slug: string) => `services:
  db:
    image: postgres:18-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: ${JSON.stringify(slug)}
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - db:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  db:
`;

function node(
  ctx: Context,
  draft: Draft,
  template: Template,
  dialect: "sqlite" | "postgres",
): void {
  const { files, pkg } = draft;
  const pg = dialect === "postgres";
  const url = pg
    ? `postgres://postgres:postgres@localhost:5432/${ctx.names.slug}`
    : "file:./local.db";
  const ext = importExt(template);

  pkg.dependencies.push("drizzle-orm", pg ? "postgres" : "@libsql/client");
  pkg.devDependencies.push("drizzle-kit");
  pkg.scripts["db:push"] = "drizzle-kit push";
  pkg.scripts["db:generate"] = "drizzle-kit generate";
  pkg.scripts["db:studio"] = "drizzle-kit studio";
  draft.env.push({ key: "DATABASE_URL", value: url });
  if (!pg) draft.gitignore.push("*.db", "*.db-shm", "*.db-wal");

  files[`src/db/schema.${ctx.ext}`] = pg
    ? `import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
`
    : `import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const notes = sqliteTable("notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});
`;
  const schemaImport = ctx.has("auth")
    ? `import * as authSchema from "./auth-schema${ext}";\nimport * as notesSchema from "./schema${ext}";\n`
    : `import * as schema from "./schema${ext}";\n`;
  const schemaValue = ctx.has("auth")
    ? "\nexport const schema = { ...authSchema, ...notesSchema };\n"
    : "";
  files[`src/db/index.${ctx.ext}`] = pg
    ? `import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
${schemaImport}
const url = process.env.DATABASE_URL ?? "${url}";
${schemaValue}
// Connects on the first query, not on import.
export const db = drizzle(postgres(url), { schema });
`
    : `import { drizzle } from "drizzle-orm/libsql";
${schemaImport}
const url = process.env.DATABASE_URL ?? "${url}";
${schemaValue}
export const db = drizzle(url, { schema });
`;
  files[`src/db/notes.${ctx.ext}`] = `import { desc } from "drizzle-orm";
import { db } from "./index${ext}";
import { notes } from "./schema${ext}";

export function listNotes() {
  return db.select().from(notes).orderBy(desc(notes.id)).limit(50);
}

export async function addNote(title${ctx.t(": string")}) {
  const [note] = await db.insert(notes).values({ title }).returning();
  return note;
}

/** Reads a usable title from a request body, or returns undefined. */
export function parseTitle(body${ctx.t(": unknown")})${ctx.t(": string | undefined")} {
  if (typeof body !== "object" || body === null || !("title" in body)) return undefined;
  return typeof body.title === "string" ? body.title.trim() || undefined : undefined;
}
`;
  files[`drizzle.config.${ctx.ext}`] = `import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

if (existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DATABASE_URL ?? "${url}";

export default defineConfig({
  dialect: "${pg ? "postgresql" : "turso"}",
  schema: ${ctx.has("auth") ? `["./src/db/schema.${ctx.ext}", "./src/db/auth-schema.${ctx.ext}"]` : `"./src/db/schema.${ctx.ext}"`},
  dbCredentials: { url },
});
`;
  if (pg) startDatabase(ctx, draft);
  draft.setup.push({ command: runScript(ctx.pm, "db:push"), why: "create the database tables" });
  draft.layout[`src/db/schema.${ctx.ext}`] = "database tables (Drizzle)";
}

function startDatabase(ctx: Context, draft: Draft): void {
  draft.files["compose.yaml"] = compose(ctx.names.slug);
  draft.setup.push({ command: "docker compose up -d --wait", why: "start PostgreSQL" });
}

function python(ctx: Context, draft: Draft, dialect: "sqlite" | "postgres"): void {
  const pg = dialect === "postgres";
  draft.py.dependencies.push("sqlalchemy>=2.0");
  if (pg) draft.py.dependencies.push("psycopg[binary]>=3.2");
  const url = pg
    ? `postgresql+psycopg://postgres:postgres@localhost:5432/${ctx.names.slug}`
    : "sqlite:///./local.db";
  draft.env.push({
    key: "DATABASE_URL",
    value: url,
    comment: "Read from the environment, not this file",
  });
  if (!pg) draft.gitignore.push("*.db");
  const oneLine = `DATABASE_URL = os.environ.get("DATABASE_URL", "${url}")`;
  const urlLine =
    oneLine.length <= 100
      ? oneLine
      : `DATABASE_URL = os.environ.get(\n    "DATABASE_URL", "${url}"\n)`;
  draft.files["app/db.py"] = `import os
from collections.abc import Iterator
from datetime import UTC, datetime

from sqlalchemy import DateTime, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

${urlLine}

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
${pg ? "" : '    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},\n'})
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class Note(Base):
    __tablename__ = "notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


def create_tables() -> None:
    """Enough to get started. Use Alembic once the schema has to change in production."""
    Base.metadata.create_all(engine)


def get_session() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session


def list_notes(session: Session) -> list[Note]:
    return list(session.scalars(select(Note).order_by(Note.id.desc()).limit(50)))


def add_note(session: Session, title: str) -> Note:
    note = Note(title=title)
    session.add(note)
    session.commit()
    return note
`;
  if (pg) startDatabase(ctx, draft);
  draft.layout["app/db.py"] = "database tables and queries (SQLAlchemy)";
  if (ctx.has("testing")) {
    // Tests use a throwaway SQLite database, so they need no server.
    draft.files["tests/conftest.py"] = `import os
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = f"sqlite:///{Path(tempfile.mkdtemp()) / 'test.db'}"
`;
    draft.files["tests/test_db.py"] =
      `from app.db import SessionLocal, add_note, create_tables, list_notes


def test_notes_are_saved() -> None:
    create_tables()
    with SessionLocal() as session:
        add_note(session, "first")
        assert [note.title for note in list_notes(session)] == ["first"]
`;
  }
}

function database(dialect: "sqlite" | "postgres"): Addon["apply"] {
  return (ctx, draft, template) => {
    if (template.runtime === "python") python(ctx, draft, dialect);
    else node(ctx, draft, template, dialect);
  };
}

export const sqlite: Addon = {
  id: "sqlite",
  label: "SQLite database",
  hint: "Drizzle or SQLAlchemy, a file on disk",
  conflicts: ["postgres"],
  apply: database("sqlite"),
};

export const postgres: Addon = {
  id: "postgres",
  label: "PostgreSQL database",
  hint: "Drizzle or SQLAlchemy, with a Docker Compose file",
  conflicts: ["sqlite"],
  apply: database("postgres"),
};
