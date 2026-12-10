import * as assert from "node:assert/strict";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { after, afterEach, beforeEach, describe } from "mocha";
import * as vscode from "vscode";
import { editWrapperName } from "../configFiles";
import { cliVariable, socketVariable } from "../editClient";
import {
  before,
  closeEverything,
  environmentVariable,
  it,
  lazygitTerminal,
  showLazygit,
  stopUsingFakeLazygit,
  useFakeLazygit,
  waitFor,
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

  function workspaceFolder(): string {
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, "the window has a workspace folder");
    return folder.uri.fsPath;
  }

  /** Writes a file at `name` in the workspace folder, and returns its path. */
  function writeWorkspaceFile(name: string): string {
    const file = path.join(workspaceFolder(), name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "line 1\nline 2\nline 3\n");
    return file;
  }

  /**
   * Shows lazygit, and runs the client next to its override config file with
   * `args`, as the wrapper does, in the environment that lazygit gets. `env`
   * replaces variables of that environment.
   */
  async function runClientOfLazygit(
    args: string[],
    { env = {} }: { env?: Record<string, string> } = {},
  ): Promise<void> {
    const dir = await showLazygitAndGetScriptDir();
    const socket = await environmentVariable(lazygitTerminal(), socketVariable);
    await waitFor(() => fs.existsSync(socket), "the extension listens");
    await promisify(execFile)(
      process.execPath,
      [path.join(dir, "edit-client.js"), ...args],
      {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: "1",
          [cliVariable]: fakeCli(),
          [socketVariable]: socket,
          ...env,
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
  beforeEach(() => fs.rmSync(path.join(cliDir, "args"), { force: true }));
  afterEach(async () => {
    await closeEverything();
    for (const name of fs.readdirSync(workspaceFolder())) {
      fs.rmSync(path.join(workspaceFolder(), name), {
        recursive: true,
        force: true,
      });
    }
  });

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

  it("opens a file of the workspace folder in this window", async () => {
    const file = writeWorkspaceFile(path.join("dir", "file.txt"));

    await runClientOfLazygit(["edit-at-line", "2", file]);
    await waitFor(
      () => vscode.window.activeTextEditor?.document.uri.fsPath === file,
      "the file is the active editor",
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 1);
    assert.ok(!fs.existsSync(path.join(cliDir, "args")), "no CLI ran");
  });

  it("shows the window that has the worktree open", async () => {
    await runClientOfLazygit(["open-dir", workspaceFolder()]);
    assert.ok(!fs.existsSync(path.join(cliDir, "args")), "no CLI ran");
  });

  it("leaves files in a repo in the workspace folder to VS Code's CLI", async () => {
    // For example, a worktree that another window may have open
    fs.mkdirSync(path.join(workspaceFolder(), "worktree", ".git"), {
      recursive: true,
    });
    const file = writeWorkspaceFile(path.join("worktree", "dir", "file.txt"));

    await runClientOfLazygit(["edit", file]);
    assert.deepEqual(cliArgs(), ["--reuse-window", "--", file]);
  });

  it("leaves files outside the workspace folder to VS Code's CLI", async () => {
    const file = path.join(cliDir, "file.txt");
    fs.writeFileSync(file, "line 1\n");

    await runClientOfLazygit(["edit", file]);
    assert.deepEqual(cliArgs(), ["--reuse-window", "--", file]);
  });

  it("leaves files to VS Code's CLI if the extension doesn't listen", async () => {
    const file = writeWorkspaceFile("file.txt");

    await runClientOfLazygit(["edit", file], {
      env: { [socketVariable]: path.join(cliDir, "socket") },
    });
    assert.deepEqual(cliArgs(), ["--reuse-window", "--", file]);
  });
});
