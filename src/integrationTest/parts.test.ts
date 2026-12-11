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
  reportFocus,
  setVisibleParts,
  showLazygit,
  Size,
  sleep,
  stableSize,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
  waitForFocus,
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

/**
 * A file system whose files are empty, and which delivers their content only
 * once `reading` has resolved.
 */
function slowFileSystem(reading: Promise<void>): vscode.FileSystemProvider {
  return {
    onDidChangeFile: new vscode.EventEmitter<vscode.FileChangeEvent[]>().event,
    watch: () => new vscode.Disposable(() => {}),
    stat: () => ({ type: vscode.FileType.File, ctime: 0, mtime: 0, size: 0 }),
    readDirectory: () => [],
    createDirectory: () => {},
    readFile: async () => {
      await reading;
      return new Uint8Array();
    },
    writeFile: () => {},
    delete: () => {},
    rename: () => {},
  };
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

  it("focuses a file that finishes loading after the parts are shown again", async () => {
    let finishReading = () => {};
    const reading = new Promise<void>((resolve) => (finishReading = resolve));
    const fileSystem = vscode.workspace.registerFileSystemProvider(
      "lazygit-test",
      slowFileSystem(reading),
    );
    try {
      // When the side bar is shown, the Search view moves the focus into its
      // search field.
      await vscode.commands.executeCommand("workbench.view.search");
      const sideBarVisible = { ...noneVisible, sideBar: true };
      await setVisibleParts(sideBarVisible);
      await showLazygit(sideBarVisible);
      await waitForSize(lazygitTerminal(), sizeWithNoneVisible);

      const opening = vscode.commands.executeCommand(
        "vscode.open",
        vscode.Uri.parse("lazygit-test:/file.txt"),
      );
      await waitForFocus("workbench.parts.sidebar");
      // The extension tries to focus the editor right after it has shown the
      // side bar. Let the file load only after that.
      await sleep(500);
      finishReading();
      await opening;
      await waitForFocus("workbench.parts.editor");
    } finally {
      finishReading();
      fileSystem.dispose();
      // The window keeps the view of the side bar for later tests and runs.
      await vscode.commands.executeCommand("workbench.view.explorer");
    }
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

  it("leaves a part visible that was shown while another editor group had focus", async () => {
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
    await vscode.commands.executeCommand("workbench.panel.markers.view.focus");

    await showLazygit({ ...noneVisible, panel: true });
    assert.deepEqual(await stableSize(lazygitTerminal()), {
      rows: sizeWithAllVisible.rows,
      cols: size.cols,
    });
  });

  it("leaves a part visible that was shown while lazygit didn't have the focus", async () => {
    await showLazygit(allVisible);
    await waitForSize(lazygitTerminal(), sizeWithNoneVisible);
    await vscode.commands.executeCommand("workbench.panel.markers.view.focus");
    await reportFocus(lazygitTerminal(), false);

    await toggle({ ...noneVisible, panel: true });
    await waitForFocus("workbench.parts.editor");
    assert.ok(isLazygitActive());
    assert.deepEqual(await stableSize(lazygitTerminal()), {
      rows: sizeWithAllVisible.rows,
      cols: sizeWithNoneVisible.cols,
    });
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
