// lazygit runs this script in its terminal to open files and worktrees in VS
// Code, through the wrapper script that the extension writes; see
// editWrapperScript(). The extension copies this script next to the wrapper,
// so it must not import anything but Node's own modules.

import { spawn } from "child_process";
import * as net from "net";
import { resolve } from "path";

/**
 * The environment variable in which the wrapper passes the path of the CLI of
 * the VS Code that runs the extension.
 */
export const cliVariable = "VSCODE_LAZYGIT_CLI";

/**
 * The environment variable with the path of the socket at which the extension
 * listens for requests. The extension sets it for the terminals of its window.
 */
export const socketVariable = "VSCODE_LAZYGIT_EDIT_SOCKET";

/** What lazygit asks VS Code to open. */
export type EditRequest =
  | { command: "edit"; files: string[] }
  | { command: "editAtLine"; file: string; line: number; wait: boolean }
  | { command: "openDir"; dir: string };

/**
 * The extension's answer to a request: it has done what lazygit asked for, or
 * the client should leave it to VS Code's CLI, or it failed.
 */
export type EditAnswer =
  | { result: "done" }
  | { result: "useCli" }
  | { result: "error"; message: string };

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

/**
 * Sends `args` and `cwd`, from which the extension reads the request in the
 * same way as parseArgs(), to the extension that listens at `socket`, and
 * returns its answer. Returns undefined if nothing listens at `socket`, for
 * example because the extension hasn't been activated yet.
 */
export function askExtension(
  socket: string,
  args: string[],
  cwd: string,
): Promise<EditAnswer | undefined> {
  return new Promise((resolve) => {
    let connected = false;
    let data = "";
    const connection = net.connect(socket, () => {
      connected = true;
      connection.write(`${JSON.stringify({ args, cwd })}\n`);
    });
    connection.setEncoding("utf8");
    connection.on("data", (chunk: string) => (data += chunk));
    connection.on("end", () => resolve(parseAnswer(data)));
    connection.on("error", (error) =>
      resolve(
        connected ? { result: "error", message: error.message } : undefined,
      ),
    );
  });
}

function parseAnswer(data: string): EditAnswer {
  try {
    const answer = JSON.parse(data) as EditAnswer;
    if (
      answer.result === "done" ||
      answer.result === "useCli" ||
      (answer.result === "error" && typeof answer.message === "string")
    ) {
      return answer;
    }
  } catch {
    // Handled below
  }
  return {
    result: "error",
    message: `Invalid answer from VS Code: ${data}`,
  };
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
  const args = process.argv.slice(2);
  const request = parseArgs(args, process.cwd());
  if (!request) {
    console.error(
      "Usage: edit <file>... | edit-at-line <line> <file> | edit-at-line-and-wait <line> <file> | open-dir <dir>",
    );
    process.exitCode = 2;
    return;
  }
  const socket = process.env[socketVariable];
  const answer = socket
    ? await askExtension(socket, args, process.cwd())
    : undefined;
  if (answer?.result === "done") {
    return;
  }
  if (answer?.result === "error") {
    console.error(answer.message);
    process.exitCode = 1;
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
