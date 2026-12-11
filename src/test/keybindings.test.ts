import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { parseVisibility, parts, Visibility } from "../layout";

interface Keybinding {
  command: string;
  key: string;
  mac: string;
  linux?: string;
  win?: string;
  when: string;
  args: unknown;
}

const packageJson = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf8"),
) as { contributes: { keybindings: Keybinding[] } };

/** The commands whose keybindings pass the visibility of the parts. */
const commands = [
  "lazygit.toggle",
  "lazygit.blameLine",
  "lazygit.showFileHistory",
  "lazygit.showLineHistory",
];

/**
 * Splits a when clause into the visibility of the parts, which come last, and
 * the condition before them.
 */
function parseWhenClause(when: string): {
  condition: string;
  visibility: Visibility;
} {
  const terms = when.split(" && ");
  assert.ok(terms.length >= parts.length, when);
  const visibilityTerms = terms.slice(terms.length - parts.length);
  const visibility: Partial<Visibility> = {};
  parts.forEach((part, i) => {
    const match = new RegExp(`^(!?)${part}Visible$`).exec(visibilityTerms[i]);
    assert.ok(match, `unexpected term "${visibilityTerms[i]}" in "${when}"`);
    visibility[part] = match[1] === "";
  });
  return {
    condition: terms.slice(0, terms.length - parts.length).join(" && "),
    visibility: visibility as Visibility,
  };
}

for (const command of commands) {
  describe(command, () => {
    const keybindings = packageJson.contributes.keybindings.filter(
      (keybinding) => keybinding.command === command,
    );

    it("has a keybinding for every combination of visible parts", () => {
      const combinations = keybindings.map((keybinding) =>
        JSON.stringify(parseWhenClause(keybinding.when).visibility),
      );
      assert.equal(new Set(combinations).size, 2 ** parts.length);
      assert.equal(combinations.length, 2 ** parts.length);
    });

    it("passes the visibility from the when clause as args", () => {
      for (const keybinding of keybindings) {
        assert.deepEqual(
          parseVisibility(keybinding.args),
          parseWhenClause(keybinding.when).visibility,
          keybinding.when,
        );
      }
    });

    it("uses the same keys and condition for all keybindings", () => {
      const keysAndConditions = new Set(
        keybindings.map(
          ({ key, mac, linux, win, when }) =>
            `${key} ${mac} ${linux} ${win} ${parseWhenClause(when).condition}`,
        ),
      );
      assert.equal(keysAndConditions.size, 1);
    });
  });
}
