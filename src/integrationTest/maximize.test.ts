import * as assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe } from "mocha";
import * as vscode from "vscode";
import {
  before,
  closeEverything,
  isFileActive,
  isLazygitActive,
  it,
  lazygitConfig,
  lazygitTerminal,
  noneVisible,
  openFile,
  reportFocus,
  setVisibleParts,
  showLazygit,
  Size,
  stableSize,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
  waitForFocus,
  waitForSize,
  withProbe,
} from "./helpers";

async function splitEditorArea(): Promise<void> {
  await openFile(vscode.ViewColumn.One);
  await openFile(vscode.ViewColumn.Two);
  await vscode.commands.executeCommand(
    "workbench.action.focusFirstEditorGroup",
  );
}

async function setMaximizeSetting(value: boolean | undefined): Promise<void> {
  await lazygitConfig().update(
    "maximizeEditorGroup",
    value,
    vscode.ConfigurationTarget.Global,
  );
}

// The tests show lazygit as if with the key, and pass the parts as hidden, so
// that the extension doesn't change them.
describe("Maximizing lazygit's editor group", () => {
  // The size of a terminal in the only editor group, which is also its size
  // in a maximized group.
  let sizeAlone: Size;
  // The size of a terminal in one of two groups side by side.
  let sizeSplit: Size;

  before(async () => {
    await useFakeLazygit();
    await setVisibleParts(noneVisible);
    sizeAlone = await withProbe(stableSize);
    await splitEditorArea();
    sizeSplit = await withProbe(stableSize);
    await closeEverything();
    assert.equal(sizeSplit.rows, sizeAlone.rows);
    assert.ok(sizeSplit.cols < sizeAlone.cols);
  });
  after(stopUsingFakeLazygit);

  beforeEach(async () => {
    // closeEverything shows the panel.
    await setVisibleParts(noneVisible);
    await splitEditorArea();
  });
  afterEach(closeEverything);

  it("maximizes lazygit's group while lazygit is shown", async () => {
    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);

    await toggle(noneVisible);
    await waitFor(isFileActive, "the file is the active editor");
    await withProbe((probe) => waitForSize(probe, sizeSplit));
  });

  it("restores the sizes when lazygit quits", async () => {
    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);

    lazygitTerminal()?.sendText("q");
    await waitFor(() => lazygitTerminal() === undefined, "lazygit has quit");
    await withProbe((probe) => waitForSize(probe, sizeSplit));
  });

  it("leaves the sizes alone when lazygit quits as the last tab of its group", async () => {
    await vscode.commands.executeCommand("workbench.action.newGroupRight");
    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);

    lazygitTerminal()?.sendText("q");
    await waitFor(
      () => vscode.window.tabGroups.all.length === 2,
      "lazygit's group has closed",
    );
    const size = await withProbe(stableSize);
    assert.ok(
      size.cols < sizeAlone.cols,
      `the active group isn't maximized (it is ${size.cols} columns wide)`,
    );
  });

  it("leaves the sizes alone when lazygit gets focus from another group", async () => {
    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);
    // VS Code restores the sizes when another group becomes active.
    await vscode.commands.executeCommand(
      "workbench.action.focusSecondEditorGroup",
    );
    await waitForSize(lazygitTerminal(), sizeSplit);

    await vscode.commands.executeCommand(
      "workbench.action.focusFirstEditorGroup",
    );
    await waitFor(isLazygitActive, "lazygit is the active editor");
    assert.deepEqual(await stableSize(lazygitTerminal()), sizeSplit);
  });

  it("leaves the sizes alone when lazygit gets focus from another group after the key focused it", async () => {
    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);
    await vscode.commands.executeCommand("workbench.panel.markers.view.focus");
    await reportFocus(lazygitTerminal(), false);
    await toggle(noneVisible);
    await waitForFocus("workbench.parts.editor");
    await vscode.commands.executeCommand("workbench.action.closePanel");
    await waitForSize(lazygitTerminal(), sizeAlone);
    // VS Code restores the sizes when another group becomes active.
    await vscode.commands.executeCommand(
      "workbench.action.focusSecondEditorGroup",
    );
    await waitForSize(lazygitTerminal(), sizeSplit);

    await vscode.commands.executeCommand(
      "workbench.action.focusFirstEditorGroup",
    );
    await waitFor(isLazygitActive, "lazygit is the active editor");
    assert.deepEqual(await stableSize(lazygitTerminal()), sizeSplit);
  });

  it("maximizes lazygit's group again when lazygit is shown from another group", async () => {
    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);
    await vscode.commands.executeCommand(
      "workbench.action.focusSecondEditorGroup",
    );
    await waitForSize(lazygitTerminal(), sizeSplit);

    await showLazygit(noneVisible);
    await waitForSize(lazygitTerminal(), sizeAlone);
  });

  it("leaves the sizes alone if the setting is off", async () => {
    await setMaximizeSetting(false);
    try {
      await showLazygit(noneVisible);
      assert.deepEqual(await stableSize(lazygitTerminal()), sizeSplit);
    } finally {
      await setMaximizeSetting(undefined);
    }
  });
});
