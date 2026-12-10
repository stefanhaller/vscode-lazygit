import * as fs from "fs";
import { dirname, isAbsolute, join, relative, sep } from "path";
import * as vscode from "vscode";
import { EditAnswer, EditRequest } from "./editClient";

/**
 * Does what lazygit asks for with an edit command, if VS Code's CLI would do it
 * in this window, or would only open a folder. Otherwise the client leaves it
 * to the CLI. `whenLayoutSettled` resolves when the extension has shown the
 * parts of the workbench that it hid for lazygit, and has restored the sizes of
 * the editor groups.
 */
export async function handleEditRequest(
  request: EditRequest,
  whenLayoutSettled: () => Promise<void>,
): Promise<EditAnswer> {
  switch (request.command) {
    case "edit":
      if (!request.files.every(opensInThisWindow)) {
        return { result: "useCli" };
      }
      for (const file of request.files) {
        await open(file);
      }
      return { result: "done" };
    case "editAtLine": {
      if (request.wait || !opensInThisWindow(request.file)) {
        return { result: "useCli" };
      }
      const keeper = keepCursorInView(request.file);
      try {
        await open(request.file, request.line);
      } finally {
        void disposeAfterLayoutSettled(keeper, whenLayoutSettled);
      }
      return { result: "done" };
    }
    case "openDir":
      if (!fs.existsSync(request.dir)) {
        return { result: "useCli" };
      }
      // Like the CLI, VS Code focuses a window that has the folder open, and
      // opens it in a new window otherwise.
      await vscode.commands.executeCommand(
        "vscode.openFolder",
        vscode.Uri.file(request.dir),
        { forceNewWindow: true },
      );
      return { result: "done" };
  }
}

/**
 * Whether VS Code's CLI would open `file` in this window.
 *
 * The CLI opens a file in the window whose workspace folder contains it, and of
 * several such windows, in the one with the innermost folder. Another window
 * may have a repo open that is nested in this window's folder, for example a
 * worktree of this window's repo, or a submodule. So this leaves files in
 * nested repos to the CLI. It also leaves files that don't exist to it; it
 * opens them as new files.
 *
 * In a remote window, the CLI opens all files in the window itself.
 */
function opensInThisWindow(file: string): boolean {
  if (!fs.existsSync(file)) {
    return false;
  }
  if (vscode.env.remoteName !== undefined) {
    return true;
  }
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file));
  if (!folder) {
    return false;
  }
  // The folder may differ from the file's path in case, for example on macOS.
  const path = relative(folder.uri.fsPath, dirname(file));
  if (path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) {
    return false;
  }
  let dir = folder.uri.fsPath;
  for (const name of path ? path.split(sep) : []) {
    dir = join(dir, name);
    if (fs.existsSync(join(dir, ".git"))) {
      return false;
    }
  }
  return true;
}

/** Opens `file` in the active editor group, with the cursor at `line`. */
async function open(file: string, line?: number): Promise<void> {
  const position =
    line !== undefined ? new vscode.Position(line - 1, 0) : undefined;
  const options: vscode.TextDocumentShowOptions = {
    preview: false,
    selection: position && new vscode.Range(position, position),
  };
  await vscode.commands.executeCommand(
    "vscode.open",
    vscode.Uri.file(file),
    options,
  );
}

/**
 * Reveals the cursor of the editor that is about to show `file` in the active
 * editor group whenever the editor gets smaller and the cursor ends up out of
 * view, until the returned listener is disposed.
 *
 * VS Code reveals the line that lazygit opens while the parts of the workbench
 * that the extension hid for lazygit are still hidden. The extension shows them
 * again when lazygit's tab is no longer visible, and the editor gets smaller,
 * sometimes in several steps. Its last lines go out of view then, and the line
 * with them if it is near the end of the file and editor.scrollBeyondLastLine
 * is off. Only getting smaller counts, so that this doesn't scroll back when
 * the user scrolls.
 */
function keepCursorInView(file: string): vscode.Disposable {
  const uri = vscode.Uri.file(file).toString();
  const viewColumn = vscode.window.tabGroups.activeTabGroup.viewColumn;
  let lineCount: number | undefined;
  return vscode.window.onDidChangeTextEditorVisibleRanges(
    ({ textEditor, visibleRanges }) => {
      if (
        textEditor.document.uri.toString() !== uri ||
        textEditor.viewColumn !== viewColumn
      ) {
        return;
      }
      const newLineCount = visibleRanges.reduce(
        (count, range) => count + range.end.line - range.start.line + 1,
        0,
      );
      if (
        lineCount !== undefined &&
        newLineCount < lineCount &&
        !visibleRanges.some((range) =>
          range.contains(textEditor.selection.active),
        )
      ) {
        textEditor.revealRange(
          textEditor.selection,
          vscode.TextEditorRevealType.InCenterIfOutsideViewport,
        );
      }
      lineCount = newLineCount;
    },
  );
}

/**
 * Disposes `disposable` a second after `whenLayoutSettled` has resolved. VS
 * Code lays out the editors again a moment after the extension's commands
 * have shown the parts of the workbench.
 */
async function disposeAfterLayoutSettled(
  disposable: vscode.Disposable,
  whenLayoutSettled: () => Promise<void>,
): Promise<void> {
  try {
    await whenLayoutSettled();
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } finally {
    disposable.dispose();
  }
}
