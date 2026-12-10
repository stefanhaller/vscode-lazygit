import * as fs from "fs";
import { dirname, isAbsolute, join, relative, sep } from "path";
import * as vscode from "vscode";
import { EditAnswer, EditRequest } from "./editClient";

/**
 * Does what lazygit asks for with an edit command, if VS Code's CLI would do it
 * in this window, or would only open a folder. Otherwise the client leaves it
 * to the CLI.
 */
export async function handleEditRequest(
  request: EditRequest,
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
    case "editAtLine":
      if (request.wait || !opensInThisWindow(request.file)) {
        return { result: "useCli" };
      }
      await open(request.file, request.line);
      return { result: "done" };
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
