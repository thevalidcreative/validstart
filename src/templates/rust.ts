import type { Context, Draft, Template } from "../core/types.js";

function cargo(
  ctx: Context,
  draft: Draft,
  dependencies: string[],
  devDependencies: string[] = [],
): void {
  const dev = ctx.has("testing") && devDependencies.length > 0;
  draft.files["Cargo.toml"] = `[package]
name = "${ctx.names.slug}"
version = "0.1.0"
edition = "2024"
${ctx.license === "none" ? "publish = false\n" : `license = "${ctx.license.toUpperCase()}"\n`}
[dependencies]
${dependencies.map((d) => `${d}\n`).join("")}${dev ? `\n[dev-dependencies]\n${devDependencies.map((d) => `${d}\n`).join("")}` : ""}`;
  draft.gitignore.push("target/");
  draft.commands.build = "cargo build --release";
  draft.commands.lint = "cargo clippy --all-targets -- -D warnings";
  draft.commands.format = "cargo fmt";
  if (ctx.has("testing")) draft.commands.test = "cargo test";
}

function server(ctx: Context, draft: Draft, source: string, test: string): void {
  draft.commands.dev = "cargo run";
  draft.commands.start = `./target/release/${ctx.names.slug}`;
  draft.url = "http://localhost:3000";
  draft.env.push({
    key: "PORT",
    value: "3000",
    comment: "Read from the environment, not this file",
  });
  draft.files["src/main.rs"] = ctx.has("testing") ? `${source}\n${test}` : source;
  draft.layout["src/main.rs"] = "routes and server start";
}

const axum: Template = {
  id: "axum",
  label: "Axum",
  hint: "from the Tokio team",
  type: "backend",
  runtime: "rust",
  languages: ["rust"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    cargo(
      ctx,
      draft,
      [
        'axum = "0.8"',
        'serde_json = "1"',
        'tokio = { version = "1", features = ["macros", "net", "rt-multi-thread"] }',
      ],
      ['tower = { version = "0.5", features = ["util"] }'],
    );
    server(
      ctx,
      draft,
      `use axum::{Json, Router, routing::get};
use serde_json::{Value, json};

fn app() -> Router {
    Router::new()
        .route("/", get(index))
        .route("/health", get(health))
}

async fn index() -> Json<Value> {
    Json(json!({ "message": "Hello from Axum" }))
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let port = std::env::var("PORT").unwrap_or_else(|_| "3000".into());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await?;
    println!("Listening on http://localhost:{port}");
    axum::serve(listener, app()).await
}
`,
      `#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    #[tokio::test]
    async fn health_reports_ok() {
        let request = Request::get("/health").body(Body::empty()).unwrap();
        let response = app().oneshot(request).await.unwrap();
        assert_eq!(response.status(), 200);
    }
}
`,
    );
  },
};

const actix: Template = {
  id: "actix",
  label: "Actix Web",
  hint: "mature and very fast",
  type: "backend",
  runtime: "rust",
  languages: ["rust"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    cargo(ctx, draft, ['actix-web = "4"', 'serde_json = "1"']);
    server(
      ctx,
      draft,
      `use actix_web::{App, HttpServer, Responder, get, web};
use serde_json::json;

#[get("/")]
async fn index() -> impl Responder {
    web::Json(json!({ "message": "Hello from Actix Web" }))
}

#[get("/health")]
async fn health() -> impl Responder {
    web::Json(json!({ "status": "ok" }))
}

fn routes(config: &mut web::ServiceConfig) {
    config.service(index).service(health);
}

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    let port = std::env::var("PORT").unwrap_or_else(|_| "3000".into());
    println!("Listening on http://localhost:{port}");
    HttpServer::new(|| App::new().configure(routes))
        .bind(format!("0.0.0.0:{port}"))?
        .run()
        .await
}
`,
      `#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::test;

    #[actix_web::test]
    async fn health_reports_ok() {
        let app = test::init_service(App::new().configure(routes)).await;
        let request = test::TestRequest::get().uri("/health").to_request();
        let response = test::call_service(&app, request).await;
        assert!(response.status().is_success());
    }
}
`,
    );
  },
};

const rocket: Template = {
  id: "rocket",
  label: "Rocket",
  hint: "batteries included, macro based",
  type: "backend",
  runtime: "rust",
  languages: ["rust"],
  addons: ["testing", "docker"],
  build(ctx, draft) {
    cargo(ctx, draft, ['rocket = { version = "0.5", features = ["json"] }']);
    server(
      ctx,
      draft,
      `use rocket::{
    get, launch, routes,
    serde::json::{Value, json},
};

#[get("/")]
fn index() -> Value {
    json!({ "message": "Hello from Rocket" })
}

#[get("/health")]
fn health() -> Value {
    json!({ "status": "ok" })
}

#[launch]
fn rocket() -> _ {
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(3000);
    let config = rocket::Config::figment()
        .merge(("port", port))
        .merge(("address", "0.0.0.0"));
    rocket::custom(config).mount("/", routes![index, health])
}
`,
      `#[cfg(test)]
mod tests {
    use rocket::{http::Status, local::blocking::Client};

    #[test]
    fn health_reports_ok() {
        let client = Client::tracked(super::rocket()).unwrap();
        assert_eq!(client.get("/health").dispatch().status(), Status::Ok);
    }
}
`,
    );
  },
};

const clap: Template = {
  id: "clap",
  label: "Clap",
  hint: "derive-based argument parsing",
  type: "cli",
  runtime: "rust",
  languages: ["rust"],
  addons: ["testing"],
  build(ctx, draft) {
    cargo(ctx, draft, ['clap = { version = "4", features = ["derive"] }']);
    draft.commands.dev = "cargo run -- hello";
    draft.files["src/main.rs"] = `mod greet;

use clap::{Parser, Subcommand};

/// A command-line tool
#[derive(Parser)]
#[command(version, arg_required_else_help = true)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Say hello
    Hello {
        /// Who to greet
        #[arg(default_value = "world")]
        name: String,
        /// Use capital letters
        #[arg(short, long)]
        shout: bool,
    },
}

fn main() {
    match Cli::parse().command {
        Command::Hello { name, shout } => println!("{}", greet::greet(&name, shout)),
    }
}
`;
    draft.files["src/greet.rs"] = `pub fn greet(name: &str, shout: bool) -> String {
    let text = format!("Hello, {name}!");
    if shout { text.to_uppercase() } else { text }
}
${
  ctx.has("testing")
    ? `
#[cfg(test)]
mod tests {
    use super::greet;

    #[test]
    fn greets_by_name() {
        assert_eq!(greet("Ada", false), "Hello, Ada!");
        assert_eq!(greet("Ada", true), "HELLO, ADA!");
    }
}
`
    : ""
}`;
    draft.layout["src/main.rs"] = "the commands";
    draft.layout["src/greet.rs"] = "the logic, kept apart so it is easy to test";
  },
};

const rustLib: Template = {
  id: "rust-lib",
  label: "Rust crate",
  hint: "a library crate",
  type: "library",
  runtime: "rust",
  languages: ["rust"],
  addons: ["testing"],
  build(ctx, draft) {
    cargo(ctx, draft, []);
    draft.gitignore.push("Cargo.lock");
    const example = `/// Returns a friendly greeting.
///
/// \`\`\`
/// assert_eq!(${ctx.names.snake}::greet("Ada"), "Hello, Ada!");
/// \`\`\`
pub fn greet(name: &str) -> String {
    format!("Hello, {name}!")
}
`;
    draft.files["src/lib.rs"] = ctx.has("testing")
      ? `${example}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn greets_by_name() {
        assert_eq!(greet("Ada"), "Hello, Ada!");
    }
}
`
      : example;
    draft.layout["src/lib.rs"] = "the public API";
  },
};

export const rustTemplates: Template[] = [axum, actix, rocket, clap, rustLib];
