import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import { join } from "path";
import { createInterface } from "readline";
import { EditAnswer, EditRequest, parseArgs } from "./editClient";

/**
 * The path of the socket at which the extension listens for the requests of
 * the edit client; see listenForEditRequests(). `id` identifies the window's
 * workspace.
 *
 * On Windows, Node implements sockets with paths as named pipes, whose paths
 * are in their own namespace. Elsewhere, the socket is in a directory that only
 * the user can access, so that other users can't send requests. The directory
 * is in the system's temp directory, because the path of a socket can't be
 * longer than about 100 bytes.
 */
export function editSocketPath(id: string): string {
  if (process.platform === "win32") {
    return `\\\\.\\pipe\\vscode-lazygit-${id}`;
  }
  const { uid } = os.userInfo();
  const dir = join(os.tmpdir(), `vscode-lazygit-edit-${uid}`);
  fs.mkdirSync(dir, { mode: 0o700, recursive: true });
  const stats = fs.lstatSync(dir);
  if (!stats.isDirectory() || stats.uid !== uid || (stats.mode & 0o077) !== 0) {
    throw new Error(`${dir} is not a directory that only the user can access`);
  }
  return join(dir, `${id}.sock`);
}

/** Handles a request of the edit client. */
export type EditHandler = (request: EditRequest) => Promise<EditAnswer>;

/**
 * Listens at `path` for the requests of the edit client, and answers them with
 * what `handle` returns. A socket file that no server listens at anymore, for
 * example after VS Code crashed, is replaced. Rejects if another server listens
 * at `path`.
 */
export async function listenForEditRequests(
  path: string,
  handle: EditHandler,
): Promise<net.Server> {
  const server = net.createServer((socket) => answer(socket, handle));
  try {
    await listen(server, path);
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "EADDRINUSE" ||
      process.platform === "win32" ||
      (await isListening(path))
    ) {
      throw error;
    }
    fs.rmSync(path, { force: true });
    await listen(server, path);
  }
  return server;
}

function listen(server: net.Server, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function isListening(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(path, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

/**
 * Reads the client's message from `socket`, a line with the client's arguments
 * and working directory in JSON, and writes the answer as a line of JSON.
 */
function answer(socket: net.Socket, handle: EditHandler): void {
  // The client may go away before it gets its answer.
  socket.on("error", () => {});
  const lines = createInterface({ input: socket });
  lines.once("line", (line) => {
    lines.close();
    void answerMessage(line, handle).then((answer) =>
      socket.end(`${JSON.stringify(answer)}\n`),
    );
  });
}

async function answerMessage(
  line: string,
  handle: EditHandler,
): Promise<EditAnswer> {
  try {
    const { args, cwd } = JSON.parse(line) as { args: unknown; cwd: unknown };
    const request =
      Array.isArray(args) &&
      args.every((arg) => typeof arg === "string") &&
      typeof cwd === "string"
        ? parseArgs(args, cwd)
        : undefined;
    if (!request) {
      return { result: "error", message: `Invalid request: ${line}` };
    }
    return await handle(request);
  } catch (error) {
    return {
      result: "error",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
