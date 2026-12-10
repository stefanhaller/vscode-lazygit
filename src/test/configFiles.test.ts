import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import {
  baseConfig,
  editWrapperScript,
  overrideConfig,
  terminalDrawsBranchSymbols,
} from "../configFiles";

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

describe("overrideConfig", () => {
  it("lets lazygit open files and worktrees with the wrapper", () => {
    assert.equal(
      overrideConfig({
        detailedCommitGraph: false,
        editWrapper: "C:\\Users\\it's me\\edit.cmd",
      }),
      [
        "# The Lazygit extension for VS Code writes this file, and points",
        "# LG_OVERRIDE_CONFIG_FILE at it in VS Code's terminals.",
        "os:",
        `  edit: '"C:\\Users\\it''s me\\edit.cmd" edit {{filename}}'`,
        `  editAtLine: '"C:\\Users\\it''s me\\edit.cmd" edit-at-line {{line}} {{filename}}'`,
        `  editAtLineAndWait: '"C:\\Users\\it''s me\\edit.cmd" edit-at-line-and-wait {{line}} {{filename}}'`,
        `  openDirInEditor: '"C:\\Users\\it''s me\\edit.cmd" open-dir {{dir}}'`,
        "  editInTerminal: false",
        "",
      ].join("\n"),
    );
  });
});

describe("editWrapperScript", () => {
  it(
    "runs the client with the runtime, and passes the CLI to it",
    { skip: process.platform === "win32" },
    () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "it's a test "));
      try {
        const client = path.join(dir, "client.js");
        fs.writeFileSync(
          client,
          `console.log(JSON.stringify({
            args: process.argv.slice(2),
            cli: process.env.VSCODE_LAZYGIT_CLI,
            runAsNode: process.env.ELECTRON_RUN_AS_NODE,
          }));`,
        );
        const wrapper = path.join(dir, "edit");
        fs.writeFileSync(
          wrapper,
          editWrapperScript({
            platform: process.platform,
            runtime: process.execPath,
            client,
            cli: "/it's the CLI",
          }),
          { mode: 0o755 },
        );

        const output = execFileSync(wrapper, ["edit", "a b", "it's"], {
          encoding: "utf8",
        });
        assert.deepEqual(JSON.parse(output), {
          args: ["edit", "a b", "it's"],
          cli: "/it's the CLI",
          runAsNode: "1",
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
