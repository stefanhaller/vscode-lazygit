// lazygit runs this script in its terminal to open files and worktrees in VS
// Code, through the wrapper script that the extension writes; see
// editWrapperScript(). The extension copies this script next to the wrapper,
// so it must not import anything but Node's own modules.

import { spawn } from "child_process";
import { resolve } from "path";

/**
 * The environment variable in which the wrapper passes the path of the CLI of
 * the VS Code that runs the extension.
 */
export const cliVariable = "VSCODE_LAZYGIT_CLI";

/** What lazygit asks VS Code to open. */
export type EditRequest =
  | { command: "edit"; files: string[] }
  | { command: "editAtLine"; file: string; line: number; wait: boolean }
  | { command: "openDir"; dir: string };

/**
 * Reads the request from the arguments that lazygit's edit commands pass; see
 * overrideConfig(). Relative paths are relative to `cwd`. Returns undefined if
 * the arguments are invalid.
 */
export function parseArgs(
  args: string[],
  cwd: string,
): EditRequest | undefined {
  const [command, ...rest] = args;
  switch (command) {
    case "edit":
      return rest.length > 0
        ? { command: "edit", files: rest.map((file) => resolve(cwd, file)) }
        : undefined;
    case "edit-at-line":
    case "edit-at-line-and-wait": {
      const [line, file, ...extra] = rest;
      const lineNumber = Number(line);
      return file !== undefined &&
        extra.length === 0 &&
        Number.isInteger(lineNumber) &&
        lineNumber >= 1
        ? {
            command: "editAtLine",
            file: resolve(cwd, file),
            line: lineNumber,
            wait: command === "edit-at-line-and-wait",
          }
        : undefined;
    }
    case "open-dir":
      return rest.length === 1
        ? { command: "openDir", dir: resolve(cwd, rest[0]) }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * The arguments with which VS Code's CLI does what `request` asks for. They are
 * the same as in lazygit's edit preset for VS Code.
 */
export function cliArgs(request: EditRequest): string[] {
  switch (request.command) {
    case "edit":
      return ["--reuse-window", "--", ...request.files];
    case "editAtLine":
      return [
        "--reuse-window",
        "--goto",
        ...(request.wait ? ["--wait"] : []),
        "--",
        `${request.file}:${request.line}`,
      ];
    case "openDir":
      return ["--", request.dir];
  }
}

/** Runs VS Code's CLI, and returns its exit code. */
function runCli(cli: string, args: string[]): Promise<number> {
  // On Windows, the CLI is a batch file, and Node runs these only in a shell.
  const child =
    process.platform === "win32"
      ? spawn(
          `"${cli}"`,
          args.map((arg) => `"${arg}"`),
          { shell: true, stdio: "inherit" },
        )
      : spawn(cli, args, { stdio: "inherit" });
  return new Promise((resolve) => {
    child.on("error", (error) => {
      console.error(`Couldn't run ${cli}: ${error.message}`);
      resolve(1);
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<void> {
  const request = parseArgs(process.argv.slice(2), process.cwd());
  if (!request) {
    console.error(
      "Usage: edit <file>... | edit-at-line <line> <file> | edit-at-line-and-wait <line> <file> | open-dir <dir>",
    );
    process.exitCode = 2;
    return;
  }
  const cli = process.env[cliVariable];
  if (!cli) {
    console.error(`${cliVariable} isn't set.`);
    process.exitCode = 1;
    return;
  }
  process.exitCode = await runCli(cli, cliArgs(request));
}

if (require.main === module) {
  void main();
}
