// These tests run in VS Code; see .vscode-test.mjs. They need macOS or Linux,
// because they use a shell script as lazygit and measure its terminal with ps
// and stty.

import * as mocha from "mocha";
import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { Part, parts, Visibility } from "../layout";

export const allVisible: Visibility = {
  sideBar: true,
  panel: true,
  auxiliaryBar: true,
};

export const noneVisible: Visibility = {
  sideBar: false,
  panel: false,
  auxiliaryBar: false,
};

let tempDir: string;
let fakeLazygitPath: string;
let filePath: string;

/**
 * Makes the extension start a shell script instead of lazygit. Like lazygit,
 * it quits when it gets "q", and it prints its options for --help. These are
 * `options`; tests leave out newer ones to act like older versions of lazygit.
 * When the extension sends a request with --server, the script saves its
 * arguments for sentRequest, and answers as answerRequests says. When it
 * starts in a terminal, it saves its environment for environmentVariable.
 */
export async function useFakeLazygit({
  options = ["--blame", "--filter", "--line-range", "--listen", "--server"],
} = {}): Promise<void> {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-lazygit-test-"));
  fakeLazygitPath = path.join(tempDir, "lazygit");
  fs.writeFileSync(
    fakeLazygitPath,
    `#!/bin/sh
case "$1" in
--help)
  printf '%s\\n' ${options.join(" ")} >&2
  exit
  ;;
--server=*)
  printf '%s\\n' "$@" >"${requestPath()}"
  { read -r code; cat >&2; exit "$code"; } <"${answerPath()}"
  ;;
esac
env -0 >"${environmentPath("$$")}.tmp"
mv "${environmentPath("$$")}.tmp" "${environmentPath("$$")}"
read -r _
`,
    { mode: 0o755 },
  );
  answerRequests(0);
  filePath = path.join(tempDir, "file.txt");
  fs.writeFileSync(filePath, "line 1\nline 2\nline 3\n");
  await lazygitConfig().update(
    "path",
    fakeLazygitPath,
    vscode.ConfigurationTarget.Global,
  );
}

export async function stopUsingFakeLazygit(): Promise<void> {
  await lazygitConfig().update(
    "path",
    undefined,
    vscode.ConfigurationTarget.Global,
  );
  fs.rmSync(tempDir, { recursive: true, force: true });
}

/**
 * Sets how the fake lazygit answers the requests that the extension sends with
 * --server: with the exit code, and with the message on stderr.
 */
export function answerRequests(exitCode: number, message = ""): void {
  fs.writeFileSync(answerPath(), `${exitCode}\n${message}`);
}

/** The arguments of the last request that the extension sent with --server. */
export function sentRequest(): string[] {
  return fs.readFileSync(requestPath(), "utf8").trimEnd().split("\n");
}

/**
 * The value of the environment variable `name` of the fake lazygit that runs in
 * a terminal, or "" if the variable isn't set.
 */
export async function environmentVariable(
  terminal: vscode.Terminal | undefined,
  name: string,
): Promise<string> {
  assert.ok(terminal, "the terminal is running");
  const file = environmentPath(String(await terminal.processId));
  await waitFor(() => fs.existsSync(file), "the fake lazygit has started");
  const prefix = `${name}=`;
  const entry = fs
    .readFileSync(file, "utf8")
    .split("\0")
    .find((line) => line.startsWith(prefix));
  return entry?.slice(prefix.length) ?? "";
}

/**
 * Writes whether lazygit's terminal has the focus to the file in which lazygit
 * reports it. The fake lazygit doesn't write this file itself, so until a test
 * calls this, it acts like a version of lazygit that doesn't report its focus.
 */
export async function reportFocus(
  terminal: vscode.Terminal | undefined,
  focused: boolean,
): Promise<void> {
  const file = await environmentVariable(terminal, "LAZYGIT_FOCUS_STATE_FILE");
  assert.ok(file, "lazygit is told where to report its focus");
  fs.writeFileSync(file, focused ? "focused" : "unfocused");
}

/**
 * The file in which the fake lazygit with process ID `pid` saves its
 * environment.
 */
function environmentPath(pid: string): string {
  return path.join(tempDir, `environment-${pid}`);
}

function requestPath(): string {
  return path.join(tempDir, "request");
}

function answerPath(): string {
  return path.join(tempDir, "answer");
}

export function lazygitConfig(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("lazygit");
}

/** Creates a terminal that runs the fake lazygit under another name. */
export function createOtherTerminal(
  location: vscode.TerminalLocation,
): vscode.Terminal {
  return vscode.window.createTerminal({
    name: "other",
    shellPath: fakeLazygitPath,
    location,
  });
}

/**
 * Runs the toggle command. With `visible`, it gets the argument that the
 * keybinding would pass; without, it runs as if from the command palette.
 */
export async function toggle(visible?: Visibility): Promise<void> {
  await vscode.commands.executeCommand(
    "lazygit.toggle",
    keybindingArgs(visible),
  );
}

/**
 * Runs the command that blames a line. With `visible`, it gets the argument
 * that the keybinding would pass; without, it runs as if from the command
 * palette.
 */
export async function blameLine(visible?: Visibility): Promise<void> {
  await vscode.commands.executeCommand(
    "lazygit.blameLine",
    keybindingArgs(visible),
  );
}

/**
 * Runs the command that shows the history of a file. With `visible`, it gets
 * the argument that the keybinding would pass; without, it runs as if from
 * the command palette.
 */
export async function showFileHistory(visible?: Visibility): Promise<void> {
  await vscode.commands.executeCommand(
    "lazygit.showFileHistory",
    keybindingArgs(visible),
  );
}

/**
 * Runs the command that shows the history of the selected lines. With
 * `visible`, it gets the argument that the keybinding would pass; without, it
 * runs as if from the command palette.
 */
export async function showLineHistory(visible?: Visibility): Promise<void> {
  await vscode.commands.executeCommand(
    "lazygit.showLineHistory",
    keybindingArgs(visible),
  );
}

/** The argument that a keybinding passes when the given parts are visible. */
function keybindingArgs(visible?: Visibility): unknown {
  return (
    visible && {
      sideBarVisible: visible.sideBar,
      panelVisible: visible.panel,
      auxiliaryBarVisible: visible.auxiliaryBar,
    }
  );
}

export function lazygitTerminal(): vscode.Terminal | undefined {
  return vscode.window.terminals.find(
    (terminal) => terminal.name === "lazygit",
  );
}

export function shellArgs(
  terminal: vscode.Terminal | undefined,
): string[] | string | undefined {
  const options = terminal?.creationOptions;
  return options && "shellArgs" in options ? options.shellArgs : undefined;
}

/** The socket that lazygit's --listen option names. */
export function listenSocket(terminal: vscode.Terminal | undefined): string {
  const args = shellArgs(terminal);
  const listenArg = Array.isArray(args)
    ? args.find((arg) => arg.startsWith("--listen="))
    : undefined;
  assert.ok(listenArg, "lazygit has the --listen option");
  return listenArg.slice("--listen=".length);
}

export function activeTab(): vscode.Tab | undefined {
  return vscode.window.tabGroups.activeTabGroup.activeTab;
}

export function isLazygitActive(): boolean {
  const tab = activeTab();
  return (
    tab?.input instanceof vscode.TabInputTerminal && tab.label === "lazygit"
  );
}

/**
 * Whether a file is the active editor. VS Code updates
 * `vscode.window.activeTextEditor` a moment after the active tab, and the
 * extension reads the former, so check both.
 */
export function isFileActive(): boolean {
  const input = activeTab()?.input;
  return (
    input instanceof vscode.TabInputText &&
    vscode.window.activeTextEditor?.document.uri.toString() ===
      input.uri.toString()
  );
}

export async function openFile(
  viewColumn?: vscode.ViewColumn,
): Promise<vscode.TextEditor> {
  return vscode.window.showTextDocument(vscode.Uri.file(filePath), {
    viewColumn,
  });
}

/**
 * Writes a file next to the one that openFile opens, and returns its URI.
 */
export function writeFile(
  name: string,
  content: string | Uint8Array,
): vscode.Uri {
  const file = path.join(tempDir, name);
  fs.writeFileSync(file, content);
  return vscode.Uri.file(file);
}

export async function showLazygit(visible?: Visibility): Promise<void> {
  await toggle(visible);
  await waitFor(isLazygitActive, "lazygit is the active editor");
}

/** Closes all terminals and editors. */
export async function closeEverything(): Promise<void> {
  // If the terminal view is shown in the panel when its last terminal closes,
  // it starts a shell.
  await vscode.commands.executeCommand("workbench.panel.markers.view.focus");
  for (const terminal of vscode.window.terminals) {
    terminal.dispose();
  }
  await waitFor(
    () => vscode.window.terminals.length === 0,
    "all terminals are closed",
  );
  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  // Closing lazygit makes the extension show the hidden parts again. It does
  // this asynchronously, so wait until the layout has settled before the next
  // test sets up the parts.
  await withProbe(stableSize);
}

export async function setVisibleParts(visible: Visibility): Promise<void> {
  const commands: Record<Part, { show: string; hide: string }> = {
    sideBar: {
      show: "workbench.action.focusSideBar",
      hide: "workbench.action.closeSidebar",
    },
    panel: {
      // Showing the Problems view keeps the panel from starting a shell in its
      // terminal view.
      show: "workbench.panel.markers.view.focus",
      hide: "workbench.action.closePanel",
    },
    auxiliaryBar: {
      show: "workbench.action.focusAuxiliaryBar",
      hide: "workbench.action.closeAuxiliaryBar",
    },
  };
  for (const part of parts) {
    await vscode.commands.executeCommand(
      visible[part] ? commands[part].show : commands[part].hide,
    );
  }
  await vscode.commands.executeCommand(
    "workbench.action.focusActiveEditorGroup",
  );
}

export interface Size {
  rows: number;
  cols: number;
}

/**
 * The size of a terminal in the editor area. Extensions can't ask VS Code which
 * parts are visible, but the terminal gets wider when a side bar is hidden and
 * taller when the panel is hidden.
 */
export async function terminalSize(
  terminal: vscode.Terminal | undefined,
): Promise<Size> {
  assert.ok(terminal, "the terminal is running");
  const pid = await terminal.processId;
  const tty = execFileSync("ps", ["-o", "tty=", "-p", String(pid)], {
    encoding: "utf8",
  }).trim();
  const fd = fs.openSync(
    `/dev/${tty}`,
    fs.constants.O_RDONLY | fs.constants.O_NOCTTY,
  );
  try {
    const [rows, cols] = execFileSync("stty", ["size"], {
      stdio: [fd, "pipe", "pipe"],
      encoding: "utf8",
    })
      .trim()
      .split(" ")
      .map(Number);
    return { rows, cols };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Waits until the terminal has kept its size for a while, with the window
 * visible all the time.
 */
export async function stableSize(
  terminal: vscode.Terminal | undefined,
): Promise<Size> {
  let size = await terminalSize(terminal);
  let stableSince = Date.now();
  await waitFor(async () => {
    const newSize = await terminalSize(terminal);
    if (
      !(await isWindowVisible()) ||
      newSize.rows !== size.rows ||
      newSize.cols !== size.cols
    ) {
      size = newSize;
      stableSince = Date.now();
    }
    return Date.now() - stableSince >= 500;
  }, "the terminal keeps its size while the window is visible");
  return size;
}

/**
 * The lines that the active editor shows, once they have stayed the same for a
 * while, with the window visible all the time.
 */
export async function stableVisibleRanges(): Promise<readonly vscode.Range[]> {
  const describe = () =>
    (vscode.window.activeTextEditor?.visibleRanges ?? [])
      .map((range) => `${range.start.line}-${range.end.line}`)
      .join(",");
  let ranges = describe();
  let stableSince = Date.now();
  await waitFor(async () => {
    const newRanges = describe();
    if (!(await isWindowVisible()) || newRanges !== ranges) {
      ranges = newRanges;
      stableSince = Date.now();
    }
    return Date.now() - stableSince >= 500;
  }, "the editor keeps showing the same lines while the window is visible");
  return vscode.window.activeTextEditor?.visibleRanges ?? [];
}

export async function waitForSize(
  terminal: vscode.Terminal | undefined,
  expected: Size,
): Promise<void> {
  let size: Size | undefined;
  let visible = true;
  await waitFor(
    async () => {
      size = await terminalSize(terminal);
      visible = await isWindowVisible();
      return (
        visible && size.rows === expected.rows && size.cols === expected.cols
      );
    },
    () =>
      `the terminal is ${expected.rows}x${expected.cols} (it is ${size?.rows}x${size?.cols}${visible ? "" : ", and the window is hidden"})`,
  );
}

/**
 * Shows a terminal other than lazygit in a new tab of the active editor group,
 * so that its size can be measured without showing lazygit.
 */
export async function withProbe<T>(
  use: (probe: vscode.Terminal) => Promise<T>,
): Promise<T> {
  const probe = vscode.window.createTerminal({
    name: "probe",
    shellPath: fakeLazygitPath,
    location: vscode.TerminalLocation.Editor,
  });
  probe.show();
  await waitFor(
    () =>
      activeTab()?.label === "probe" && vscode.window.activeTerminal === probe,
    "the probe is the active editor",
  );
  try {
    return await use(probe);
  } finally {
    probe.dispose();
    await waitFor(
      () => !vscode.window.terminals.includes(probe),
      "the probe is closed",
    );
  }
}

export async function waitFor(
  condition: () => boolean | Promise<boolean>,
  description: string | (() => string),
): Promise<void> {
  const deadline = Date.now() + 10000;
  while (!(await condition())) {
    if (Date.now() > deadline) {
      assert.fail(
        `Timed out waiting until ${typeof description === "string" ? description : description()}`,
      );
    }
    await sleep(50);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Like mocha's `it`, but saves a screenshot of the window if the test fails. */
export function it(title: string, fn: () => Promise<void>): void {
  mocha.it(title, () => withScreenshotOnFailure(title, fn));
}

/**
 * Like mocha's `before`, but saves a screenshot of the window if the hook
 * fails.
 */
export function before(fn: () => Promise<void>): void {
  mocha.before(() => withScreenshotOnFailure("before", fn));
}

async function withScreenshotOnFailure(
  name: string,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (error) {
    const file = await saveScreenshot(name);
    if (file && error instanceof Error) {
      error.message += `\nScreenshot: ${file}`;
    }
    throw error;
  }
}

const testDir = path.join(__dirname, "..", "..", ".vscode-test");

/**
 * Saves a screenshot of the VS Code window that runs the tests, and returns
 * the path of the file. If it can't take one, it returns undefined.
 *
 * The screenshot comes from Chromium itself, with no need for a permission to
 * record the screen.
 */
async function saveScreenshot(name: string): Promise<string | undefined> {
  try {
    const devTools = await connectToDevTools();
    if (!devTools) {
      return undefined;
    }
    const { data } = await devTools.send<{ data: string }>(
      "Page.captureScreenshot",
    );
    const dir = path.join(testDir, "screenshots");
    fs.mkdirSync(dir, { recursive: true });
    const time = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(dir, `${time} ${name.replace(/[^\w -]/g, "")}.png`);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    return file;
  } catch {
    return undefined;
  }
}

/**
 * Whether the VS Code window that runs the tests is visible. While it is
 * hidden, for example because other windows cover it, Chromium doesn't render
 * it, and terminals in the editor area get a few rows more than they have
 * when it is visible. .vscode-test.mjs makes Chromium treat a covered window as
 * visible, but the window still counts as hidden for about a second after it
 * gets covered.
 *
 * If the tests can't connect to the window, they assume that it is visible.
 */
async function isWindowVisible(): Promise<boolean> {
  const devTools = await connectToDevTools();
  if (!devTools) {
    return true;
  }
  const { result } = await devTools.send<{ result: { value: unknown } }>(
    "Runtime.evaluate",
    { expression: "document.visibilityState", returnByValue: true },
  );
  return result.value === "visible";
}

/**
 * The ID of the part of the workbench that has focus, such as
 * "workbench.parts.editor" or "workbench.parts.panel", or "" if no part has
 * it.
 */
export async function focusedPart(): Promise<string> {
  const devTools = await connectToDevTools();
  assert.ok(devTools, "the tests can connect to the window");
  const { result } = await devTools.send<{ result: { value: unknown } }>(
    "Runtime.evaluate",
    {
      expression: `document.activeElement?.closest(".part")?.id ?? ""`,
      returnByValue: true,
    },
  );
  return String(result.value);
}

/** Waits until the part of the workbench with the ID `part` has focus. */
export async function waitForFocus(part: string): Promise<void> {
  let focused = "";
  await waitFor(
    async () => (focused = await focusedPart()) === part,
    () => `${part} has focus (${focused || "no part"} has)`,
  );
}

let devToolsConnection: Promise<DevTools | undefined> | undefined;

/**
 * Connects to the DevTools of the VS Code window that runs the tests, or
 * returns undefined if it can't. .vscode-test.mjs starts VS Code with a remote
 * debugging port, and Chromium writes the port to a file in the user data
 * directory.
 */
function connectToDevTools(): Promise<DevTools | undefined> {
  devToolsConnection ??= DevTools.connect().catch(() => {
    // Try again the next time.
    devToolsConnection = undefined;
    return undefined;
  });
  return devToolsConnection;
}

class DevTools {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (result: unknown) => void; reject: (error: Error) => void }
  >();

  private constructor(private readonly socket: DevToolsSocket) {
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: unknown;
        error?: { message: string };
      };
      if (message.id === undefined) {
        return;
      }
      const request = this.pending.get(message.id);
      if (!request) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error) {
        request.reject(new Error(message.error.message));
      } else {
        request.resolve(message.result);
      }
    };
    socket.onclose = () => {
      devToolsConnection = undefined;
      for (const request of this.pending.values()) {
        request.reject(new Error("The DevTools connection was closed"));
      }
      this.pending.clear();
    };
  }

  static async connect(): Promise<DevTools | undefined> {
    // Node has a WebSocket client only since version 22.
    const WebSocket = (
      globalThis as { WebSocket?: new (url: string) => DevToolsSocket }
    ).WebSocket;
    if (!WebSocket) {
      return undefined;
    }
    const [port] = fs
      .readFileSync(
        path.join(testDir, "user-data", "DevToolsActivePort"),
        "utf8",
      )
      .split("\n");
    const targets = JSON.parse(
      await httpGet(`http://127.0.0.1:${port}/json/list`),
    ) as { type: string; url: string; webSocketDebuggerUrl: string }[];
    const workbench = targets.find(
      (target) => target.type === "page" && target.url.includes("workbench"),
    );
    if (!workbench) {
      return undefined;
    }
    const socket = new WebSocket(workbench.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("WebSocket error"));
    });
    return new DevTools(socket);
  }

  send<T>(method: string, params?: object): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (result) => resolve(result as T),
        reject,
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

interface DevToolsSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
}

function httpGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}
