import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, afterEach, beforeEach, describe } from "mocha";
import * as vscode from "vscode";
import {
  activeTab,
  answerRequests,
  before,
  blameLine,
  closeEverything,
  isFileActive,
  isLazygitActive,
  it,
  lazygitTerminal,
  openFile,
  sentRequest,
  showLazygit,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
} from "./helpers";

function shellArgs(
  terminal: vscode.Terminal | undefined,
): string[] | string | undefined {
  const options = terminal?.creationOptions;
  return options && "shellArgs" in options ? options.shellArgs : undefined;
}

/** The socket that lazygit's --listen option names. */
function listenSocket(terminal: vscode.Terminal | undefined): string {
  const args = shellArgs(terminal);
  const listenArg = Array.isArray(args)
    ? args.find((arg) => arg.startsWith("--listen="))
    : undefined;
  assert.ok(listenArg, "lazygit has the --listen option");
  return listenArg.slice("--listen=".length);
}

describe("Blaming a line", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  beforeEach(() => answerRequests(0));
  afterEach(closeEverything);

  it("starts lazygit with the first selected line", async () => {
    const editor = await openFile();
    // From the end of the third line up to the start of the second.
    editor.selection = new vscode.Selection(2, 6, 1, 0);

    await blameLine();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    const terminal = lazygitTerminal();
    assert.deepEqual(shellArgs(terminal), [
      `--blame=${editor.document.uri.fsPath}:2`,
      `--listen=${listenSocket(terminal)}`,
    ]);
  });

  it("asks a running lazygit to blame the line", async () => {
    const editor = await openFile();
    editor.selection = new vscode.Selection(2, 0, 2, 0);
    await showLazygit();
    const running = lazygitTerminal();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");

    await blameLine();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    assert.deepEqual(vscode.window.terminals, [running]);
    assert.deepEqual(sentRequest(), [
      `--server=${listenSocket(running)}`,
      `--blame=${editor.document.uri.fsPath}:3`,
    ]);
  });

  it("stays in the editor if the running lazygit rejects the request", async () => {
    const editor = await openFile();
    editor.selection = new vscode.Selection(2, 0, 2, 0);
    await showLazygit();
    const running = lazygitTerminal();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");

    answerRequests(1, "Can't show the origin of the line");
    await blameLine();
    assert.deepEqual(sentRequest(), [
      `--server=${listenSocket(running)}`,
      `--blame=${editor.document.uri.fsPath}:3`,
    ]);
    assert.deepEqual(vscode.window.terminals, [running]);
    assert.ok(isFileActive(), "the file is still the active editor");
  });

  it("replaces a running lazygit that doesn't listen any more", async () => {
    await openFile();
    await showLazygit();
    const running = lazygitTerminal();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");

    answerRequests(3);
    await blameLine();
    await waitFor(
      () =>
        vscode.window.terminals.length === 1 &&
        lazygitTerminal() !== running &&
        isLazygitActive(),
      "the running lazygit has quit, and a new one is the active editor",
    );
  });

  it("removes the socket of the previous lazygit when it starts a new one", async () => {
    await showLazygit();
    const firstSocketDir = path.dirname(listenSocket(lazygitTerminal()));
    assert.ok(fs.existsSync(firstSocketDir));
    await toggle();
    await waitFor(() => lazygitTerminal() === undefined, "lazygit has quit");

    await showLazygit();
    assert.ok(!fs.existsSync(firstSocketDir));
    assert.notEqual(
      path.dirname(listenSocket(lazygitTerminal())),
      firstSocketDir,
    );
  });
});

describe("Blaming a line with a lazygit that doesn't have --listen", () => {
  before(() => useFakeLazygit({ options: ["--blame"] }));
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("starts lazygit without --listen", async () => {
    await showLazygit();
    assert.deepEqual(shellArgs(lazygitTerminal()), []);
  });

  it("replaces a running lazygit in its editor group", async () => {
    await openFile();
    await showLazygit();
    const running = lazygitTerminal();
    await vscode.commands.executeCommand(
      "workbench.action.moveEditorToRightGroup",
    );
    await waitFor(
      () =>
        isLazygitActive() &&
        activeTab()?.group.viewColumn === vscode.ViewColumn.Two,
      "lazygit is the active editor in the second group",
    );
    await vscode.commands.executeCommand(
      "workbench.action.focusFirstEditorGroup",
    );
    await waitFor(isFileActive, "the file is the active editor");

    await blameLine();
    await waitFor(
      () =>
        vscode.window.terminals.length === 1 &&
        lazygitTerminal() !== running &&
        isLazygitActive(),
      "the running lazygit has quit, and a new one is the active editor",
    );
    assert.equal(activeTab()?.group.viewColumn, vscode.ViewColumn.Two);
  });
});

describe("Blaming a line with a lazygit that doesn't have --blame", () => {
  before(() => useFakeLazygit({ options: [] }));
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("keeps the running lazygit", async () => {
    await openFile();
    await showLazygit();
    const running = lazygitTerminal();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");

    await blameLine();
    assert.deepEqual(vscode.window.terminals, [running]);
    assert.ok(isFileActive(), "the file is still the active editor");
  });
});
