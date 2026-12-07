import * as assert from "node:assert/strict";
import { after, afterEach, describe } from "mocha";
import * as vscode from "vscode";
import {
  activeTab,
  before,
  blameLine,
  closeEverything,
  isFileActive,
  isLazygitActive,
  it,
  lazygitTerminal,
  openFile,
  showLazygit,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
} from "./helpers";

function shellArgs(terminal: vscode.Terminal | undefined): unknown {
  const options = terminal?.creationOptions;
  return options && "shellArgs" in options ? options.shellArgs : undefined;
}

describe("Blaming a line", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("starts lazygit with the first selected line", async () => {
    const editor = await openFile();
    // From the end of the third line up to the start of the second.
    editor.selection = new vscode.Selection(2, 6, 1, 0);

    await blameLine();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    assert.deepEqual(shellArgs(lazygitTerminal()), [
      `--blame=${editor.document.uri.fsPath}:2`,
    ]);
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
  before(() => useFakeLazygit({ blame: false }));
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
