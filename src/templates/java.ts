import type { Context, Draft, Template } from "../core/types.js";
import { escapeHtml } from "./shared.js";
import { baseCss } from "./vite.js";

const javaPackage = (ctx: Context) => `com.example.${ctx.names.flat}`;
const javaDir = (ctx: Context) => `com/example/${ctx.names.flat}`;

const project = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
${body}</project>
`;

const dependency = (group: string, artifact: string, scope?: string) => `    <dependency>
      <groupId>${group}</groupId>
      <artifactId>${artifact}</artifactId>
${scope ? `      <scope>${scope}</scope>\n` : ""}    </dependency>
`;

function spring(ctx: Context, draft: Draft, thymeleaf: boolean): void {
  const boot = "org.springframework.boot";
  const testing = ctx.has("testing");
  draft.files["pom.xml"] = project(`
  <parent>
    <groupId>${boot}</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.2.1</version>
    <relativePath/>
  </parent>

  <groupId>com.example</groupId>
  <artifactId>${ctx.names.slug}</artifactId>
  <version>0.1.0</version>

  <properties>
    <java.version>17</java.version>
  </properties>

  <dependencies>
${dependency(boot, "spring-boot-starter-webmvc")}${thymeleaf ? dependency(boot, "spring-boot-starter-thymeleaf") : ""}${testing ? dependency(boot, "spring-boot-starter-webmvc-test", "test") : ""}  </dependencies>

  <build>
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <groupId>${boot}</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
`);
  const src = `src/main/java/${javaDir(ctx)}`;
  draft.files[`${src}/Application.java`] = `package ${javaPackage(ctx)};

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class Application {
  public static void main(String[] args) {
    SpringApplication.run(Application.class, args);
  }
}
`;
  draft.files[`${src}/HealthController.java`] = `package ${javaPackage(ctx)};

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  @GetMapping("/health")
  public Map<String, String> health() {
    return Map.of("status", "ok");
  }
}
`;
  if (thymeleaf) {
    draft.files[`${src}/HomeController.java`] = `package ${javaPackage(ctx)};

import java.time.Instant;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class HomeController {
  @GetMapping("/")
  public String index(Model model) {
    model.addAttribute("renderedAt", Instant.now());
    return "index";
  }
}
`;
    draft.files["src/main/resources/templates/index.html"] = `<!doctype html>
<html lang="en" xmlns:th="http://www.thymeleaf.org">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" th:href="@{/styles.css}" />
    <title>${escapeHtml(ctx.names.display)}</title>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(ctx.names.display)}</h1>
      <p>Rendered on the server at <span th:text="\${renderedAt}">now</span>.</p>
    </main>
  </body>
</html>
`;
    draft.files["src/main/resources/static/styles.css"] = baseCss;
    draft.layout["src/main/resources/templates/"] = "pages";
  } else {
    draft.files[`${src}/HomeController.java`] = `package ${javaPackage(ctx)};

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HomeController {
  @GetMapping("/")
  public Map<String, String> index() {
    return Map.of("message", "Hello from Spring Boot");
  }
}
`;
  }
  draft.files["src/main/resources/application.properties"] =
    `spring.application.name=${ctx.names.slug}
server.port=\${PORT:8080}
`;
  if (testing) {
    draft.files[`src/test/java/${javaDir(ctx)}/ApplicationTests.java`] =
      `package ${javaPackage(ctx)};

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse.BodyHandlers;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;

@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
class ApplicationTests {
  @Value("\${local.server.port}")
  int port;

  @Test
  void serverAnswers() throws Exception {
    assertThat(get("/health")).isEqualTo(200);
    assertThat(get("/")).isEqualTo(200);
  }

  private int get(String path) throws Exception {
    var uri = URI.create("http://localhost:" + port + path);
    var request = HttpRequest.newBuilder(uri).build();
    return HttpClient.newHttpClient().send(request, BodyHandlers.ofString()).statusCode();
  }
}
`;
    draft.commands.test = "mvn test";
  }
  draft.gitignore.push("target/", "*.class");
  draft.env.push({
    key: "PORT",
    value: "8080",
    comment: "Read from the environment, not this file",
  });
  draft.url = "http://localhost:8080";
  draft.commands.dev = "mvn spring-boot:run";
  draft.commands.build = "mvn package";
  draft.commands.start = "java -jar target/app.jar";
  draft.layout[`${src}/`] = "controllers and the application class";
}

const springBoot: Template = {
  id: "spring-boot",
  label: "Spring Boot",
  hint: "JSON API, built with Maven",
  type: "backend",
  runtime: "java",
  languages: ["java"],
  addons: ["testing", "docker"],
  build: (ctx, draft) => spring(ctx, draft, false),
};

const springThymeleaf: Template = {
  id: "spring-thymeleaf",
  label: "Spring Boot + Thymeleaf",
  hint: "server-rendered pages, built with Maven",
  type: "fullstack",
  runtime: "java",
  languages: ["java"],
  addons: ["testing", "docker"],
  build: (ctx, draft) => spring(ctx, draft, true),
};

function javaLibrary(ctx: Context, draft: Draft): void {
  draft.files[`src/main/java/${javaDir(ctx)}/Greeting.java`] = `package ${javaPackage(ctx)};

/** Friendly greetings. */
public final class Greeting {
  private Greeting() {}

  /** Returns a greeting for the given name. */
  public static String greet(String name) {
    return "Hello, " + name + "!";
  }
}
`;
  if (ctx.has("testing")) {
    draft.files[`src/test/java/${javaDir(ctx)}/GreetingTest.java`] = `package ${javaPackage(ctx)};

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class GreetingTest {
  @Test
  void greetsByName() {
    assertEquals("Hello, Ada!", Greeting.greet("Ada"));
  }
}
`;
  }
  draft.layout[`src/main/java/${javaDir(ctx)}/`] = "the public API";
}

const mavenLib: Template = {
  id: "java-lib",
  label: "Java library (Maven)",
  hint: "Java 17, JUnit 6",
  type: "library",
  runtime: "java",
  languages: ["java"],
  addons: ["testing"],
  build(ctx, draft) {
    javaLibrary(ctx, draft);
    const plugin = (name: string, version: string) => `      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>${name}</artifactId>
        <version>${version}</version>
      </plugin>
`;
    draft.files["pom.xml"] = project(`
  <groupId>com.example</groupId>
  <artifactId>${ctx.names.slug}</artifactId>
  <version>0.1.0</version>

  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
${
  ctx.has("testing")
    ? `
  <dependencies>
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>6.1.3</version>
      <scope>test</scope>
    </dependency>
  </dependencies>
`
    : ""
}
  <build>
    <plugins>
${plugin("maven-compiler-plugin", "3.16.0")}${plugin("maven-surefire-plugin", "3.7.0")}    </plugins>
  </build>
`);
    draft.gitignore.push("target/", "*.class");
    draft.commands.build = "mvn package";
    if (ctx.has("testing")) draft.commands.test = "mvn test";
  },
};

const gradleLib: Template = {
  id: "java-lib-gradle",
  label: "Java library (Gradle)",
  hint: "Java 17, JUnit 6, Kotlin DSL",
  type: "library",
  runtime: "java",
  languages: ["java"],
  addons: ["testing"],
  build(ctx, draft) {
    javaLibrary(ctx, draft);
    draft.files["settings.gradle.kts"] = `rootProject.name = "${ctx.names.slug}"\n`;
    draft.files["build.gradle.kts"] = `plugins {
    \`java-library\`
}

group = "com.example"
version = "0.1.0"

repositories {
    mavenCentral()
}

java {
    withSourcesJar()
}

tasks.withType<JavaCompile>().configureEach {
    options.release = 17
    options.encoding = "UTF-8"
}
${
  ctx.has("testing")
    ? `
dependencies {
    testImplementation(platform("org.junit:junit-bom:6.1.3"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
    useJUnitPlatform()
}
`
    : ""
}`;
    draft.gitignore.push("build/", ".gradle/", "*.class");
    draft.commands.build = "gradle build";
    if (ctx.has("testing")) draft.commands.test = "gradle test";
  },
};

export const javaTemplates: Template[] = [springBoot, springThymeleaf, mavenLib, gradleLib];
