import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("npm includes every public entry, declarations and resolved modules", () => {
  const [bundle] = JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
      encoding: "utf8",
    }),
  );
  const files = new Set(bundle.files.map((file) => file.path));
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  for (const target of Object.values(manifest.exports)) {
    if (target.includes("*")) continue;
    const name = target.slice(2);
    assert.ok(files.has(name), name);
    if (name.endsWith(".js"))
      assert.ok(files.has(name.replace(/\.js$/, ".d.ts")), name);
  }
  for (const name of files) {
    if (name.endsWith(".js") || name.endsWith(".d.ts"))
      assert.doesNotMatch(
        readFileSync(name, "utf8"),
        /["']@sincpro\/mobile-odoo\//,
        name,
      );
  }
});
