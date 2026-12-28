const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const manifest = require("../package.json");

test("the integration shares the app's Mobile 4, client, UI and SDK versions", () => {
  const semver = require("semver");
  const expected = {
    "@sincpro/mobile": "4.0.0",
    "@sincpro/mobile-ui": "3.6.0",
    "@sincpro/client-framework": "3.12.1",
    expo: "58.1.5",
    react: "19.3.0",
    "react-native": "0.88.2",
  };
  for (const [name, version] of Object.entries(expected)) {
    const range = manifest.peerDependencies[name];
    assert.ok(
      semver.satisfies(version, range),
      name + " must accept " + version,
    );
    assert.ok(
      !semver.intersects(range, ">=" + (semver.major(version) + 1) + ".0.0"),
      name + " must bound majors",
    );
  }
  for (const [name, range] of Object.entries(manifest.peerDependencies)) {
    const installed = require(
      "../node_modules/" + name + "/package.json",
    ).version;
    assert.ok(semver.satisfies(installed, range), name);
  }
});

test("the library leaves routing to its host", () => {
  const root = path.resolve(
    path.dirname(module.filename),
    "../sincpro_mobile_odoo",
  );
  for (const name of Object.keys({
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
  }))
    assert.doesNotMatch(name, /^@react-navigation|^expo-router/);
  for (const file of fs
    .readdirSync(root, { recursive: true })
    .filter((name) => /\.tsx?$/.test(name)))
    assert.doesNotMatch(
      fs.readFileSync(path.join(root, file), "utf8"),
      /@react-navigation\/|expo-router|OdooScreen\.|useNavigation\(/,
      file,
    );
});

test("the registration modules are protected from tree shaking", () => {
  const declared = manifest.sideEffects ?? [];
  for (const path of [
    "./dist/services/index.js",
    "./dist/services/**/*.feature.js",
    "./dist/entrypoints/queue/index.js",
    "./dist/entrypoints/queue/*.handler.js",
  ])
    assert.ok(declared.includes(path), path);
});
