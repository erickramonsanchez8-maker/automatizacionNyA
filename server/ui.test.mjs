import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

test("REAS multimodel page has syntactically valid inline JavaScript", () => {
  const html = fs.readFileSync(new URL("../reas-multimodelo.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, "expected one inline application script");
  assert.doesNotThrow(() => new vm.Script(scripts[0][1]), "inline script must parse");
});
