import * as assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe } from "mocha";
import * as vscode from "vscode";
import { Visibility } from "../layout";
import {
  allVisible,
  before,
  blameLine,
  closeEverything,
  createOtherTerminal,
  isFileActive,
  isLazygitActive,
  it,
  lazygitConfig,
  lazygitTerminal,
  noneVisible,
  openFile,
  setVisibleParts,
  showLazygit,
  Size,
  stableSize,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
  waitForSize,
  withProbe,
} from "./helpers";

const sideBarHidden: Visibility = { ...allVisible, sideBar: false };

const hideSettings = [
  "hidePrimarySideBar",
  "hidePanel",
  "hideSecondarySideBar",
] as const;

async function setHideSetting(
  name: (typeof hideSettings)[number],
  value: boolean | undefined,
): Promise<void> {
  await lazygitConfig().update(name, value, vscode.ConfigurationTarget.Global);
}

describe("Hiding parts of the workbench", () => {
  let sizeWithAllVisible: Size;
  let sizeWithNoneVisible: Size;
  let sizeWithSideBarHidden: Size;

  async function editorAreaSizeWith(visible: Visibility): Promise<Size> {
    await setVisibleParts(visible);
    return withProbe(stableSize);
  }

  before(async () => {
    await useFakeLazygit();
    for (const name of hideSettings) {
      await setHideSetting(name, true);
    }
    // Maximizing lazygit's editor group would change its size as well.
    await lazygitConfig().update(
      "maximizeEditorGroup",
      false,
      vscode.ConfigurationTarget.Global,
    );
    sizeWithAllVisible = await editorAreaSizeWith(allVisible);
    sizeWithNoneVisible = await editorAreaSizeWith(noneVisible);
    sizeWithSideBarHidden = await editorAreaSizeWith(sideBarHidden);
    assert.ok(sizeWithAllVisible.rows < sizeWithNoneVisible.rows);
    assert.equal(sizeWithSideBarHidden.rows, sizeWithAllVisible.rows);
    assert.ok(sizeWithAllVisible.cols < sizeWithSideBarHidden.cols);
    assert.ok(sizeWithSideBarHidden.cols < sizeWithNoneVisible.cols);
  });
  after(async () => {
    for (const name of hideSettings) {
      await setHideSetting(name, undefined);
    }
    await lazygitConfig().update(
      "maximizeEditorGroup",
      undefined,
      vscode.ConfigurationTarget.Global,
    );
    await stopUsingFakeLazygit();
  });

  beforeEach(async () => {
    await setVisibleParts(allVisible);
    await openFile();
  });
  afterEach(closeEverything);

  it("hides the visible parts while lazygit is shown", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
  });

  it("hides the visible parts when lazygit blames a line", async () => {
    await blameLine(allVisible);
    await waitFor(isLazygitActive, "lazygit is the active editor");
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
  });

  it("hides the visible parts when a running lazygit blames a line", async () => {
    await setVisibleParts(sideBarHidden);
    await showLazygit(sideBarHidden);
    await toggle(noneVisible);
    await waitFor(isFileActive, "the file is the active editor");
    // Without the key's argument, the extension would hide the parts that it
    // remembers from the last key press, and leave the side bar visible.
    await setVisibleParts(allVisible);

    await blameLine(allVisible);
    await waitFor(isLazygitActive, "lazygit is the active editor");
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
  });

  it("shows them again when switching to another editor", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    await openFile();
    await withProbe((probe) => waitForSize(probe, sizeWithAllVisible));
  });

  it("shows them again when toggling lazygit away", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    await toggle(noneVisible);
    await waitFor(isFileActive, "the file is the active editor");
    await withProbe((probe) => waitForSize(probe, sizeWithAllVisible));
  });

  it("shows them again when lazygit quits", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    lazygitTerminal()?.sendText("q");
    await waitFor(() => lazygitTerminal() === undefined, "lazygit has quit");
    await withProbe((probe) => waitForSize(probe, sizeWithAllVisible));
  });

  it("doesn't show a part that was hidden before", async () => {
    await setVisibleParts(sideBarHidden);
    await showLazygit(sideBarHidden);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    await toggle(noneVisible);
    await waitFor(isFileActive, "the file is the active editor");
    assert.deepEqual(await withProbe(stableSize), sizeWithSideBarHidden);
  });

  it("hides the remembered parts when lazygit's tab is selected", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
    await openFile();

    lazygitTerminal()?.show();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    await openFile();
    await withProbe((probe) => waitForSize(probe, sizeWithAllVisible));
  });

  it("hides the remembered parts when lazygit is shown from the command palette", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
    await toggle(noneVisible);
    await waitFor(isFileActive, "the file is the active editor");

    await showLazygit();
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
  });

  it("shows the parts from the last key press again, even if one was hidden since", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
    await openFile();
    await vscode.commands.executeCommand("workbench.action.closePanel");

    lazygitTerminal()?.show();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    await openFile();
    await withProbe((probe) => waitForSize(probe, sizeWithAllVisible));
  });

  it("keeps the side bars hidden while a terminal in the panel has focus", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

    const other = createOtherTerminal(vscode.TerminalLocation.Panel);
    other.show();
    await waitFor(
      () => vscode.window.activeTerminal === other,
      "the terminal in the panel is the active terminal",
    );
    assert.deepEqual(await stableSize(lazygitTerminal()), {
      rows: sizeWithAllVisible.rows,
      cols: sizeWithNoneVisible.cols,
    });
    assert.ok(isLazygitActive());
  });

  it("keeps the parts hidden while another editor group has focus", async () => {
    await openFile(vscode.ViewColumn.Two);
    await vscode.commands.executeCommand(
      "workbench.action.focusFirstEditorGroup",
    );
    await showLazygit(allVisible);
    const size = await stableSize(lazygitTerminal());

    await vscode.commands.executeCommand(
      "workbench.action.focusSecondEditorGroup",
    );
    await waitFor(
      () => !isLazygitActive(),
      "the second editor group has focus",
    );
    assert.deepEqual(await stableSize(lazygitTerminal()), size);
  });

  it("keeps a part visible if its setting says so", async () => {
    await setHideSetting("hidePanel", false);
    try {
      await showLazygit(allVisible);
      assert.deepEqual(await stableSize(lazygitTerminal()), {
        rows: sizeWithAllVisible.rows,
        cols: sizeWithNoneVisible.cols,
      });
    } finally {
      await setHideSetting("hidePanel", true);
    }
  });
});
