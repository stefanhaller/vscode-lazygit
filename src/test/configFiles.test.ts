import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { baseConfig, terminalDrawsBranchSymbols } from "../configFiles";

describe("baseConfig", () => {
  it("sets the edit preset for VS Code in VS Code", () => {
    assert.match(baseConfig("vscode"), /^os:\n {2}editPreset: vscode$/m);
  });

  it("leaves the editor alone in VS Code Insiders and in forks", () => {
    for (const uriScheme of ["vscode-insiders", "code-oss", "cursor"]) {
      assert.doesNotMatch(baseConfig(uriScheme), /editPreset/);
    }
  });
});

describe("terminalDrawsBranchSymbols", () => {
  it("is true from VS Code 1.108 on", () => {
    assert.equal(terminalDrawsBranchSymbols("1.107.1", "auto", true), false);
    assert.equal(terminalDrawsBranchSymbols("1.108.0", "auto", true), true);
    assert.equal(terminalDrawsBranchSymbols("1.150.0", "auto", true), true);
    assert.equal(terminalDrawsBranchSymbols("2.0.0", "auto", true), true);
  });

  it("accepts the version of VS Code Insiders", () => {
    assert.equal(
      terminalDrawsBranchSymbols("1.107.0-insider", "auto", true),
      false,
    );
    assert.equal(
      terminalDrawsBranchSymbols("1.108.0-insider", "auto", true),
      true,
    );
  });

  it("is false if GPU acceleration is off", () => {
    assert.equal(terminalDrawsBranchSymbols("1.150.0", "on", true), true);
    assert.equal(terminalDrawsBranchSymbols("1.150.0", "off", true), false);
  });

  it("is false if custom glyphs are off", () => {
    assert.equal(terminalDrawsBranchSymbols("1.150.0", "auto", false), false);
  });
});
