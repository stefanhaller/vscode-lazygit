import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { it } from "node:test";
import { parseVisibility, parts, Visibility } from "../layout";

interface Keybinding {
  command: string;
  key: string;
  mac: string;
  when: string;
  args: unknown;
}

const packageJson = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf8"),
) as { contributes: { keybindings: Keybinding[] } };

const toggleKeybindings = packageJson.contributes.keybindings.filter(
  (keybinding) => keybinding.command === "lazygit.toggle",
);

function visibilityFromWhenClause(when: string): Visibility {
  const terms = when.split(" && ");
  assert.equal(terms.length, parts.length, when);
  const visibility: Partial<Visibility> = {};
  parts.forEach((part, i) => {
    const match = new RegExp(`^(!?)${part}Visible$`).exec(terms[i]);
    assert.ok(match, `unexpected term "${terms[i]}" in "${when}"`);
    visibility[part] = match[1] === "";
  });
  return visibility as Visibility;
}

it("has a toggle keybinding for every combination of visible parts", () => {
  const combinations = toggleKeybindings.map((keybinding) =>
    JSON.stringify(visibilityFromWhenClause(keybinding.when)),
  );
  assert.equal(new Set(combinations).size, 2 ** parts.length);
  assert.equal(combinations.length, 2 ** parts.length);
});

it("passes the visibility from the when clause as args", () => {
  for (const keybinding of toggleKeybindings) {
    assert.deepEqual(
      parseVisibility(keybinding.args),
      visibilityFromWhenClause(keybinding.when),
      keybinding.when,
    );
  }
});

it("uses the same keys for all toggle keybindings", () => {
  const keys = new Set(
    toggleKeybindings.map(({ key, mac }) => `${key} ${mac}`),
  );
  assert.equal(keys.size, 1);
});
