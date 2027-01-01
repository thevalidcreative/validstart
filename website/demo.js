// The list comes from `validstart list --json`, so the page offers exactly what the tool does.
import { addons, templates } from "./templates.js";

const $ = (id) => document.getElementById(id);
const groups = {
  frontend: "Frontend",
  backend: "Backend",
  fullstack: "Fullstack",
  cli: "Command line",
  library: "Library",
};
const chosen = new Set(addons.filter((a) => a.default).map((a) => a.id));
let message = "";

for (const [type, label] of Object.entries(groups)) {
  const group = Object.assign(document.createElement("optgroup"), { label });
  group.append(
    ...templates
      .filter((t) => t.type === type)
      .map((t) => new Option(t.name, t.id, t.id === "hono", t.id === "hono")),
  );
  $("tpl").append(group);
}

function draw() {
  const template = templates.find((t) => t.id === $("tpl").value);
  const offered = addons.filter((a) => template.addons.includes(a.id));
  $("adds").replaceChildren(
    ...offered.map((a) => {
      const label = document.createElement("label");
      const box = Object.assign(document.createElement("input"), {
        type: "checkbox",
        value: a.id,
        checked: chosen.has(a.id),
        id: `add-${a.id}`,
      });
      label.append(box, a.name);
      return label;
    }),
  );
  const picked = offered.filter((a) => chosen.has(a.id)).map((a) => a.id);
  const name =
    $("pname")
      .value.trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-._]+|[-._]+$/g, "") || "my-app";
  $("cmd").textContent =
    `npx github:thevalidcreative/validstart create ${name} --template ${template.id} --addons ${picked.join(",") || "none"} --yes`;
  $("why").textContent = message;
}

$("build").addEventListener("submit", (event) => event.preventDefault());
$("pname").addEventListener("input", draw);
$("tpl").addEventListener("change", () => {
  message = "";
  const offered = templates.find((t) => t.id === $("tpl").value).addons;
  if (chosen.has("auth") && !offered.includes("auth")) chosen.delete("auth");
  draw();
});
$("adds").addEventListener("change", ({ target }) => {
  message = "";
  const addon = addons.find((a) => a.id === target.value);
  if (target.checked) {
    chosen.add(addon.id);
    for (const other of addon.conflicts) {
      if (chosen.delete(other))
        message = `Switched from ${addons.find((a) => a.id === other).name}. A project uses one database.`;
    }
    for (const any of addon.requires) {
      if (!any.some((id) => chosen.has(id))) {
        chosen.add(any[0]);
        message = `Added ${addons.find((a) => a.id === any[0]).name}, because ${addon.name.toLowerCase()} needs a database.`;
      }
    }
  } else {
    chosen.delete(addon.id);
    if (chosen.has("auth") && !chosen.has("sqlite") && !chosen.has("postgres")) {
      chosen.delete("auth");
      message = "Removed authentication too, because it needs a database.";
    }
  }
  draw();
  $(`add-${addon.id}`).focus();
});
draw();
