import * as assert from "node:assert/strict";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { after, afterEach, describe } from "mocha";
import * as vscode from "vscode";
import { editWrapperName } from "../configFiles";
import {
  before,
  closeEverything,
  environmentVariable,
  it,
  lazygitTerminal,
  showLazygit,
  stopUsingFakeLazygit,
  useFakeLazygit,
} from "./helpers";

/**
 * Shows lazygit, and returns the directory with the scripts that lazygit runs
 * to open files in VS Code.
 */
async function showLazygitAndGetScriptDir(): Promise<string> {
  await showLazygit();
  return path.dirname(
    await environmentVariable(lazygitTerminal(), "LG_OVERRIDE_CONFIG_FILE"),
  );
}

describe("Opening files from lazygit", () => {
  let cliDir: string;

  /**
   * A script that saves its arguments for cliArgs, so that the tests don't run
   * VS Code's CLI. It would talk to the VS Code that the user works in, not to
   * the one that runs the tests.
   */
  function fakeCli(): string {
    return path.join(cliDir, "code");
  }

  function cliArgs(): string[] {
    return fs
      .readFileSync(path.join(cliDir, "args"), "utf8")
      .trimEnd()
      .split("\n");
  }

  /** Runs the client in `dir` with `args`, as the wrapper does. */
  async function runClient(dir: string, args: string[]): Promise<void> {
    await promisify(execFile)(
      process.execPath,
      [path.join(dir, "edit-client.js"), ...args],
      {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: "1",
          VSCODE_LAZYGIT_CLI: fakeCli(),
        },
      },
    );
  }

  before(async () => {
    await useFakeLazygit();
    cliDir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-lazygit-test-"));
    fs.writeFileSync(
      fakeCli(),
      `#!/bin/sh\nprintf '%s\\n' "$@" >"${path.join(cliDir, "args")}"\n`,
      { mode: 0o755 },
    );
  });
  after(async () => {
    await stopUsingFakeLazygit();
    fs.rmSync(cliDir, { recursive: true, force: true });
  });
  afterEach(closeEverything);

  it("runs the client with VS Code's runtime", async () => {
    const dir = await showLazygitAndGetScriptDir();

    // Without arguments, the client only says how to use it.
    await assert.rejects(
      promisify(execFile)(path.join(dir, editWrapperName(process.platform))),
      (error: { code?: unknown; stderr?: string }) =>
        error.code === 2 && /^Usage:/.test(error.stderr ?? ""),
    );
  });

  it("gives the client the CLI of the VS Code that runs the tests", async () => {
    const dir = await showLazygitAndGetScriptDir();

    const wrapper = fs.readFileSync(
      path.join(dir, editWrapperName(process.platform)),
      "utf8",
    );
    const cli = /^export VSCODE_LAZYGIT_CLI='(.*)'$/m.exec(wrapper)?.[1];
    assert.ok(cli !== undefined && fs.existsSync(cli), `${cli} exists`);
    const installation = path.resolve(vscode.env.appRoot, "..", "..");
    assert.ok(
      cli.startsWith(installation + path.sep),
      `${cli} is in ${installation}`,
    );
  });

  it("asks VS Code's CLI to open the file", async () => {
    const dir = await showLazygitAndGetScriptDir();

    await runClient(dir, ["edit-at-line", "3", "/repo/file.txt"]);
    assert.deepEqual(cliArgs(), [
      "--reuse-window",
      "--goto",
      "--",
      "/repo/file.txt:3",
    ]);
  });
});
