import * as assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { after, afterEach, describe } from "mocha";
import * as vscode from "vscode";
import {
  activeTab,
  before,
  closeEverything,
  createOtherTerminal,
  isFileActive,
  isLazygitActive,
  it,
  lazygitTerminal,
  openFile,
  reportFocus,
  showLazygit,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
  waitForFocus,
} from "./helpers";

function terminalConfig(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("terminal.integrated");
}

describe("Toggling lazygit", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("switches between lazygit and the previous editor", async () => {
    await openFile();
    await showLazygit();
    const terminal = lazygitTerminal();

    await toggle();
    await waitFor(isFileActive, "the file is the active editor");
    assert.equal(lazygitTerminal(), terminal, "lazygit keeps running");

    await showLazygit();
    assert.equal(lazygitTerminal(), terminal, "the same lazygit is shown");
    assert.equal(vscode.window.terminals.length, 1);
  });

  it("focuses lazygit if it is visible, but another part has the focus", async () => {
    await openFile();
    await showLazygit();
    await vscode.commands.executeCommand("workbench.panel.markers.view.focus");
    await waitForFocus("workbench.parts.panel");
    await reportFocus(lazygitTerminal(), false);

    await toggle();
    await waitForFocus("workbench.parts.editor");
    assert.ok(isLazygitActive());
  });

  it("switches back if lazygit reports that it has the focus", async () => {
    await openFile();
    await showLazygit();
    await reportFocus(lazygitTerminal(), true);

    await toggle();
    await waitFor(isFileActive, "the file is the active editor");
  });

  it("switches back if lazygit doesn't report its focus", async () => {
    await openFile();
    await showLazygit();
    await vscode.commands.executeCommand("workbench.panel.markers.view.focus");
    await waitForFocus("workbench.parts.panel");

    await toggle();
    await waitFor(isFileActive, "the file is the active editor");
  });

  it("shows lazygit when another terminal editor is active", async () => {
    await openFile();
    await showLazygit();
    const other = createOtherTerminal(vscode.TerminalLocation.Editor);
    other.show();
    await waitFor(
      () =>
        activeTab()?.label === "other" &&
        vscode.window.activeTerminal === other,
      "the other terminal is the active editor",
    );

    await showLazygit();
  });

  it("shows lazygit when it is in an editor group that doesn't have focus", async () => {
    await openFile();
    await showLazygit();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");
    await openFile(vscode.ViewColumn.Two);

    await toggle();
    await waitFor(isLazygitActive, "lazygit is the active editor");
  });

  it("quits lazygit when it is the only editor in its group", async () => {
    await showLazygit();

    await toggle();
    await waitFor(() => lazygitTerminal() === undefined, "lazygit has quit");
  });

  it("recognizes lazygit after it was moved to another group", async () => {
    await openFile();
    await showLazygit();
    await vscode.commands.executeCommand(
      "workbench.action.moveEditorToRightGroup",
    );
    await waitFor(
      () =>
        isLazygitActive() &&
        activeTab()?.group.viewColumn === vscode.ViewColumn.Two,
      "lazygit is the active editor in the second group",
    );

    // lazygit is the only editor in its new group, so hiding it quits it.
    await toggle();
    await waitFor(() => lazygitTerminal() === undefined, "lazygit has quit");
  });

  it("adds itself to commandsToSkipShell if the user has set it", async () => {
    await terminalConfig().update(
      "commandsToSkipShell",
      ["-workbench.action.quickOpen"],
      vscode.ConfigurationTarget.Global,
    );
    try {
      await showLazygit();
      let value: unknown;
      await waitFor(
        () => {
          value = terminalConfig().inspect("commandsToSkipShell")?.globalValue;
          return isDeepStrictEqual(value, [
            "-workbench.action.quickOpen",
            "lazygit.toggle",
          ]);
        },
        () =>
          `lazygit.toggle is added to commandsToSkipShell (it is ${JSON.stringify(value)})`,
      );
    } finally {
      await terminalConfig().update(
        "commandsToSkipShell",
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
  });
});
