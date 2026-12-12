import * as assert from "node:assert/strict";
import * as path from "node:path";
import { after, afterEach, beforeEach, describe } from "mocha";
import * as vscode from "vscode";
import {
  activeTab,
  answerRequests,
  before,
  closeEverything,
  isFileActive,
  isLazygitActive,
  it,
  lazygitTerminal,
  listenSocket,
  openFile,
  sentRequest,
  shellArgs,
  showFileHistory,
  showLineHistory,
  showLazygit,
  stopUsingFakeLazygit,
  toggle,
  useFakeLazygit,
  waitFor,
  writeFile,
} from "./helpers";

/** A PNG image of a single pixel. */
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Waits for lazygit to start, and checks the path that it filters by. */
async function expectFilter(uri: vscode.Uri): Promise<void> {
  await waitFor(isLazygitActive, "lazygit is the active editor");
  const terminal = lazygitTerminal();
  assert.deepEqual(shellArgs(terminal), [
    `--filter=${uri.fsPath}`,
    `--listen=${listenSocket(terminal)}`,
  ]);
}

describe("Showing the history of a file", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  beforeEach(() => answerRequests(0));
  afterEach(closeEverything);

  it("starts lazygit with the file of the active editor", async () => {
    const editor = await openFile();

    await showFileHistory();
    await expectFilter(editor.document.uri);
  });

  it("asks a running lazygit to show the history", async () => {
    const editor = await openFile();
    await showLazygit();
    const running = lazygitTerminal();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");

    await showFileHistory();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    assert.deepEqual(vscode.window.terminals, [running]);
    assert.deepEqual(sentRequest(), [
      `--server=${listenSocket(running)}`,
      `--filter=${editor.document.uri.fsPath}`,
    ]);
  });

  it("takes the file or folder that a context menu passes", async () => {
    const editor = await openFile();
    const folder = vscode.Uri.file(path.dirname(editor.document.uri.fsPath));

    // The Explorer also passes all selected files and folders.
    await vscode.commands.executeCommand("lazygit.showFileHistory", folder, [
      folder,
    ]);
    await expectFilter(folder);
  });

  it("takes the modified file of a diff", async () => {
    const original = writeFile("original.txt", "line 1\n");
    const modified = writeFile("modified.txt", "line 1\nline 2\n");
    await vscode.commands.executeCommand("vscode.diff", original, modified);
    await waitFor(
      () => activeTab()?.input instanceof vscode.TabInputTextDiff,
      "the diff is the active editor",
    );

    await showFileHistory();
    await expectFilter(modified);
  });

  it("takes the file of an editor that doesn't show text", async () => {
    const uri = writeFile("image.png", image);
    await vscode.commands.executeCommand("vscode.open", uri);
    await waitFor(
      () => activeTab()?.input instanceof vscode.TabInputCustom,
      "the image is the active editor",
    );

    await showFileHistory();
    await expectFilter(uri);
  });
});

describe("Showing the history of lines", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  beforeEach(() => answerRequests(0));
  afterEach(closeEverything);

  it("starts lazygit with the selected lines", async () => {
    const editor = await openFile();
    // From the middle of the first line up to the start of the third.
    editor.selection = new vscode.Selection(0, 3, 2, 0);

    await showLineHistory();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    const terminal = lazygitTerminal();
    assert.deepEqual(shellArgs(terminal), [
      `--filter=${editor.document.uri.fsPath}`,
      "--line-range=1,2",
      `--listen=${listenSocket(terminal)}`,
    ]);
  });

  it("shows the selected lines when the editor's context menu passes the file", async () => {
    const editor = await openFile();
    editor.selection = new vscode.Selection(1, 0, 2, 4);

    await vscode.commands.executeCommand(
      "lazygit.showLineHistory",
      editor.document.uri,
    );
    await waitFor(isLazygitActive, "lazygit is the active editor");
    const terminal = lazygitTerminal();
    assert.deepEqual(shellArgs(terminal), [
      `--filter=${editor.document.uri.fsPath}`,
      "--line-range=2,3",
      `--listen=${listenSocket(terminal)}`,
    ]);
  });

  it("asks a running lazygit to show the history of the lines", async () => {
    const editor = await openFile();
    editor.selection = new vscode.Selection(2, 0, 2, 0);
    await showLazygit();
    const running = lazygitTerminal();
    await toggle();
    await waitFor(isFileActive, "the file is the active editor");

    await showLineHistory();
    await waitFor(isLazygitActive, "lazygit is the active editor");
    assert.deepEqual(vscode.window.terminals, [running]);
    assert.deepEqual(sentRequest(), [
      `--server=${listenSocket(running)}`,
      `--filter=${editor.document.uri.fsPath}`,
      "--line-range=3,3",
    ]);
  });
});

describe("Showing the history of lines with a lazygit that doesn't have --line-range", () => {
  before(() =>
    useFakeLazygit({
      options: ["--blame", "--filter", "--listen", "--server"],
    }),
  );
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("doesn't start lazygit", async () => {
    await openFile();

    await showLineHistory();
    assert.deepEqual(vscode.window.terminals, []);
    assert.ok(isFileActive(), "the file is still the active editor");
  });
});
