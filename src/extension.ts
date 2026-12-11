import { execFile } from "child_process";
import { createHash, randomBytes } from "crypto";
import * as fs from "fs";
import * as os from "os";
import { dirname, join } from "path";
import { promisify } from "util";
import * as vscode from "vscode";
import { LayoutCommands, Part, PartHider, parseVisibility } from "./layout";
import { lineRange } from "./lineRange";
import { GroupMaximizer } from "./maximize";
import {
  editWrapperName,
  editWrapperScript,
  overrideConfig,
  overrideConfigVariable,
  terminalDrawsBranchSymbols,
} from "./configFiles";
import { socketVariable } from "./editClient";
import { handleEditRequest } from "./editRequests";
import { editSocketPath, listenForEditRequests } from "./editServer";

const toggleCommand = "lazygit.toggle";
const blameLineCommand = "lazygit.blameLine";
const showFileHistoryCommand = "lazygit.showFileHistory";
const showLineHistoryCommand = "lazygit.showLineHistory";

/** The commands that activate an editor group, indexed by `viewColumn - 1`. */
const focusGroupCommands = [
  "workbench.action.focusFirstEditorGroup",
  "workbench.action.focusSecondEditorGroup",
  "workbench.action.focusThirdEditorGroup",
  "workbench.action.focusFourthEditorGroup",
  "workbench.action.focusFifthEditorGroup",
  "workbench.action.focusSixthEditorGroup",
  "workbench.action.focusSeventhEditorGroup",
  "workbench.action.focusEighthEditorGroup",
];

class Lazygit {
  private tab: vscode.Tab | undefined;
  private processStarted = false;

  /**
   * `socket` is the path of the socket at which lazygit listens for requests,
   * or undefined if it doesn't listen. `focusStateFile` is the path of the
   * file in which lazygit writes whether its terminal has the focus.
   */
  constructor(
    readonly terminal: vscode.Terminal,
    readonly socket: string | undefined,
    private readonly focusStateFile: string,
  ) {
    void terminal.processId.then(() => {
      this.processStarted = true;
    });
  }

  /** Whether lazygit's tab is the active tab of the active editor group. */
  isActive(): boolean {
    const tab = this.findTab();
    return (
      tab !== undefined &&
      tab === vscode.window.tabGroups.activeTabGroup.activeTab
    );
  }

  /** Whether lazygit's tab is the selected tab in its editor group. */
  isVisible(): boolean {
    return this.findTab()?.isActive ?? false;
  }

  /**
   * Whether lazygit's terminal has the focus. VS Code doesn't tell extensions
   * which part of the window has the focus, but lazygit knows, and writes it
   * to a file. If the file doesn't exist, for example because the lazygit is
   * too old to write it, this returns true.
   */
  hasFocus(): boolean {
    try {
      return fs.readFileSync(this.focusStateFile, "utf8") !== "unfocused";
    } catch {
      return true;
    }
  }

  async show(): Promise<void> {
    // If lazygit's tab is in an editor group that doesn't have focus, showing
    // the terminal only selects the tab in that group, so activate the group
    // first. VS Code has commands for this for the first eight groups.
    const group = this.findTab()?.group;
    const focusGroupCommand =
      group && !group.isActive
        ? focusGroupCommands[group.viewColumn - 1]
        : undefined;
    if (focusGroupCommand) {
      await vscode.commands.executeCommand(focusGroupCommand);
    }
    this.terminal.show();
    if (!this.processStarted) {
      void this.showAgainWhenProcessStarted();
    }
  }

  /**
   * VS Code can focus a terminal only after it has created the terminal's
   * view, and if the terminal is shown before that, it doesn't focus it later.
   * In a new window, the view of the first terminal takes a moment, because VS
   * Code loads the code for it only then. VS Code starts the process after
   * creating the view, so show the terminal again when the process has
   * started. If the user has switched to another tab in the meantime, leave
   * the focus there.
   */
  private async showAgainWhenProcessStarted(): Promise<void> {
    await this.terminal.processId;
    if (this.isActive()) {
      this.terminal.show();
    }
  }

  findTab(): vscode.Tab | undefined {
    // A TabInputTerminal doesn't tell which terminal it shows. So when our
    // terminal is the active terminal and the active tab shows a terminal, we
    // take that tab to be ours, and rely on the Tab object keeping its identity
    // until the tab is closed or moved to another group. When the user switches
    // from our tab to another terminal tab, the active terminal changes a moment
    // after the active tab; this is why we only do this while we don't know our
    // tab.
    if (this.tab === undefined || !isOpen(this.tab)) {
      const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
      this.tab =
        activeTab?.input instanceof vscode.TabInputTerminal &&
        vscode.window.activeTerminal === this.terminal
          ? activeTab
          : undefined;
    }
    return this.tab;
  }

  async hide(): Promise<void> {
    if ((this.tab?.group.tabs.length ?? 0) > 1) {
      await vscode.commands.executeCommand(
        "workbench.action.openPreviousRecentlyUsedEditorInGroup",
      );
    } else {
      // There is no other editor in the group to switch to, so the only way to
      // get lazygit out of the way is to quit it.
      this.terminal.dispose();
    }
  }
}

const partCommands: Record<Part, { hide: string; show: string }> = {
  sideBar: {
    hide: "workbench.action.closeSidebar",
    show: "workbench.action.focusSideBar",
  },
  panel: {
    hide: "workbench.action.closePanel",
    show: "workbench.action.focusPanel",
  },
  auxiliaryBar: {
    hide: "workbench.action.closeAuxiliaryBar",
    show: "workbench.action.focusAuxiliaryBar",
  },
};

const layoutCommands: LayoutCommands = {
  hide: (part) => vscode.commands.executeCommand(partCommands[part].hide),
  // Unlike the toggle commands, these show the part only if it is hidden, so
  // they don't hide a part that the user has shown again in the meantime.
  show: (part) => vscode.commands.executeCommand(partCommands[part].show),
  focusEditor: focusActiveEditor,
};

/**
 * Focuses the active editor.
 *
 * VS Code can't focus a text editor before it has loaded its file. Once it
 * has, VS Code focuses the editor only if no input field has taken the focus
 * in the meantime. Showing a part can move the focus into one, for example
 * into the search field of the Search view. So if the active editor is a text
 * editor that hasn't loaded its file yet, focus it again once it has.
 */
async function focusActiveEditor(): Promise<void> {
  await vscode.commands.executeCommand(
    "workbench.action.focusActiveEditorGroup",
  );
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (
    tab?.input instanceof vscode.TabInputText &&
    !hasLoadedFile(tab, tab.input.uri)
  ) {
    focusWhenLoaded(tab, tab.input.uri);
  }
}

/**
 * Focuses the active editor group once the text editor of `tab` has loaded
 * `uri`, unless another tab has become active by then.
 */
function focusWhenLoaded(tab: vscode.Tab, uri: vscode.Uri): void {
  const check = () => {
    const active = vscode.window.tabGroups.activeTabGroup.activeTab === tab;
    if (active && !hasLoadedFile(tab, uri)) {
      return;
    }
    for (const listener of listeners) {
      listener.dispose();
    }
    if (active) {
      void vscode.commands.executeCommand(
        "workbench.action.focusActiveEditorGroup",
      );
    }
  };
  const listeners = [
    vscode.window.onDidChangeVisibleTextEditors(check),
    vscode.window.tabGroups.onDidChangeTabs(check),
    vscode.window.tabGroups.onDidChangeTabGroups(check),
  ];
}

/**
 * Whether the text editor of `tab` has loaded `uri`. VS Code tells extensions
 * about a text editor only once it has loaded its file.
 */
function hasLoadedFile(tab: vscode.Tab, uri: vscode.Uri): boolean {
  return vscode.window.visibleTextEditors.some(
    (editor) =>
      editor.viewColumn === tab.group.viewColumn &&
      editor.document.uri.toString() === uri.toString(),
  );
}

let lazygit: Lazygit | undefined;
const partHider = new PartHider(layoutCommands, hideWhileShown);
const groupMaximizer = new GroupMaximizer(
  {
    toggleMaximizedGroup: () =>
      vscode.commands.executeCommand(
        "workbench.action.toggleMaximizeEditorGroup",
      ),
    groupCount: () => vscode.window.tabGroups.all.length,
    closesEmptyGroups: () =>
      vscode.workspace
        .getConfiguration("workbench.editor")
        .get("closeEmptyGroups", true),
  },
  () =>
    vscode.workspace
      .getConfiguration("lazygit")
      .get("maximizeEditorGroup", true),
);

export function activate(context: vscode.ExtensionContext): void {
  const updateLayout = () => {
    void partHider.update(lazygit?.isVisible() ?? false);
    void groupMaximizer.update(lazygit?.findTab());
  };
  // Earlier versions of the extension passed lazygit a base config file, and
  // VS Code keeps the variable for the workspace until the extension removes
  // it. The file stays, because lazygit exits with an error if a config file
  // doesn't exist, and terminals that are still open may point lazygit at it.
  context.environmentVariableCollection.delete("LG_BASE_CONFIG_FILE");
  const editWrapper = writeEditScripts(configDir(context));
  updateOverrideConfig(context, editWrapper);
  listenForEditRequestsOfTerminals(context);
  context.subscriptions.push(
    vscode.commands.registerCommand(toggleCommand, toggle),
    vscode.commands.registerCommand(blameLineCommand, blameLine),
    vscode.commands.registerCommand(showFileHistoryCommand, showFileHistory),
    vscode.commands.registerCommand(showLineHistoryCommand, showLineHistory),
    vscode.window.tabGroups.onDidChangeTabs(updateLayout),
    vscode.window.tabGroups.onDidChangeTabGroups(({ opened, closed }) => {
      if (opened.length > 0 || closed.length > 0) {
        groupMaximizer.groupsAddedOrRemoved();
      }
      updateLayout();
    }),
    vscode.window.onDidChangeActiveTerminal(updateLayout),
    vscode.window.onDidCloseTerminal((terminal) => {
      if (terminal === lazygit?.terminal) {
        lazygit = undefined;
        void partHider.restore();
        void groupMaximizer.restore();
      }
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration("terminal.integrated.gpuAcceleration") ||
        event.affectsConfiguration("terminal.integrated.customGlyphs")
      ) {
        updateOverrideConfig(context, editWrapper);
      }
    }),
  );
}

export function deactivate(): void {
  removeLazygitDir();
}

async function toggle(args: unknown): Promise<void> {
  if (lazygit?.isActive()) {
    if (lazygit.hasFocus()) {
      await lazygit.hide();
    } else {
      // The focus is in another part of the window, for example in the panel,
      // where the user has typed a command. Only give lazygit the focus back,
      // and leave the parts alone. lazygit's group has stayed active, so VS
      // Code hasn't restored the sizes of the groups. Don't request to
      // maximize the group: the request would stay pending until the tabs
      // change.
      void addToggleToCommandsToSkipShell();
      await lazygit.show();
    }
  } else {
    if (lazygit?.isVisible()) {
      // lazygit is visible in another editor group. Leave the parts alone:
      // the user may have shown one while working there, for example the
      // panel to type a command.
      void addToggleToCommandsToSkipShell();
    } else {
      await prepareToShow(args);
    }
    if (!lazygit) {
      // If lazygit can't run, its terminal shows why.
      const options = await helpOptions(lazygitPath()).catch(
        () => new Set<string>(),
      );
      // Another command may have started lazygit in the meantime.
      lazygit ??= start({ listen: options.has("--listen") });
    }
    groupMaximizer.requestMaximize();
    await lazygit.show();
  }
}

/**
 * Shows lazygit with the commit that last changed the selected line of the
 * active editor. Of several selected lines, it takes the first one.
 */
async function blameLine(args: unknown): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.uri.scheme !== "file") {
    void vscode.window.showErrorMessage(
      "Lazygit can only blame lines of files on disk.",
    );
    return;
  }
  // VS Code counts lines from 0, lazygit from 1.
  const line = editor.selection.start.line + 1;
  await showWithOptions(
    { "--blame": `${editor.document.uri.fsPath}:${line}` },
    args,
  );
}

/**
 * Shows lazygit with the commits that changed a file or folder. A context menu
 * passes the one that it was opened on; otherwise, this takes the file of the
 * active tab.
 */
async function showFileHistory(arg: unknown): Promise<void> {
  // Keybindings pass the visibility of the parts instead.
  const [uri, args] =
    arg instanceof vscode.Uri ? [arg, undefined] : [activeTabUri(), arg];
  if (uri?.scheme !== "file") {
    void vscode.window.showErrorMessage(
      "Lazygit can only show the history of files on disk.",
    );
    return;
  }
  await showWithOptions({ "--filter": uri.fsPath }, args);
}

/**
 * The file that the active tab shows. For a diff, this is the file on the
 * modified side.
 */
function activeTabUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (
    input instanceof vscode.TabInputText ||
    input instanceof vscode.TabInputCustom ||
    input instanceof vscode.TabInputNotebook
  ) {
    return input.uri;
  }
  if (
    input instanceof vscode.TabInputTextDiff ||
    input instanceof vscode.TabInputNotebookDiff
  ) {
    return input.modified;
  }
  return undefined;
}

/**
 * Shows lazygit with the commits that changed the selected lines of the active
 * editor. Of several selections, it takes the primary one.
 */
async function showLineHistory(args: unknown): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.uri.scheme !== "file") {
    void vscode.window.showErrorMessage(
      "Lazygit can only show the history of lines of files on disk.",
    );
    return;
  }
  await showWithOptions(
    {
      "--filter": editor.document.uri.fsPath,
      "--line-range": lineRange(editor.selection),
    },
    args,
  );
}

/**
 * Shows lazygit with what options of lazygit, such as --blame, ask for.
 * `optionValues` has their values by name. A running lazygit is asked to do
 * it, if it can be; otherwise a new lazygit starts with the options.
 */
async function showWithOptions(
  optionValues: Record<string, string>,
  args: unknown,
): Promise<void> {
  const optionArgs = Object.entries(optionValues).map(
    ([name, value]) => `${name}=${value}`,
  );
  const path = lazygitPath();
  let options: Set<string>;
  try {
    options = await helpOptions(path);
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Couldn't run lazygit: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  const missing = Object.keys(optionValues).find((name) => !options.has(name));
  if (missing !== undefined) {
    void vscode.window.showErrorMessage(
      `${path} doesn't have the ${missing} option. Please update lazygit.`,
    );
    return;
  }

  // If lazygit.path names another lazygit than the running one, it may not
  // have --server.
  if (
    options.has("--server") &&
    (await requestFromRunningLazygit(path, optionArgs, args))
  ) {
    return;
  }

  await prepareToShow(args);
  // If lazygit runs, but can't be asked to do this, replace it with a new one
  // in the same editor group.
  const running = lazygit;
  if (running) {
    partHider.lazygitReplaced();
  }
  lazygit = start({
    args: optionArgs,
    listen: options.has("--listen"),
    viewColumn: running?.findTab()?.group.viewColumn,
  });
  running?.terminal.dispose();
  groupMaximizer.requestMaximize();
  await lazygit.show();
}

/**
 * Asks the running lazygit to do what `optionArgs`, options such as --blame
 * with their values, ask for, and shows lazygit if it does. If it rejects the
 * request, for example because a popup is open in it, this shows why. Returns
 * false if no lazygit listens for requests.
 */
async function requestFromRunningLazygit(
  path: string,
  optionArgs: string[],
  args: unknown,
): Promise<boolean> {
  const running = lazygit;
  if (running?.socket === undefined) {
    return false;
  }
  const answer = await sendRequest(path, running.socket, optionArgs);
  switch (answer.kind) {
    case "accepted":
      await prepareToShow(args);
      groupMaximizer.requestMaximize();
      await running.show();
      return true;
    case "rejected":
      void vscode.window.showErrorMessage(answer.reason);
      return true;
    case "notListening":
      // For example, lazygit waits for a key after an error.
      return false;
  }
}

/** The exit code of `lazygit --server` if no lazygit listens at the socket. */
const notListeningExitCode = 3;

type Answer =
  | { kind: "accepted" }
  | { kind: "rejected"; reason: string }
  | { kind: "notListening" };

/**
 * Sends a request to the lazygit that listens at `socket`, by running lazygit
 * with --server and `args`, which say what to do.
 */
async function sendRequest(
  path: string,
  socket: string,
  args: string[],
): Promise<Answer> {
  try {
    await promisify(execFile)(path, [`--server=${socket}`, ...args]);
    return { kind: "accepted" };
  } catch (error) {
    const { code, stderr } = error as { code?: unknown; stderr?: string };
    if (code === notListeningExitCode) {
      return { kind: "notListening" };
    }
    // lazygit prints why it rejected the request.
    return {
      kind: "rejected",
      reason: stderr?.trim() || (error as Error).message,
    };
  }
}

/**
 * Call this right before showing lazygit, with the argument that the
 * command's keybinding passes.
 */
async function prepareToShow(args: unknown): Promise<void> {
  void addToggleToCommandsToSkipShell();
  // Without the keybinding's argument, the parts are hidden when lazygit's
  // tab has become visible, using the parts that PartHider remembers.
  const visibility = parseVisibility(args);
  if (visibility) {
    await partHider.rememberAndHide(visibility);
  }
}

/**
 * Starts lazygit in a new tab of the given editor group, or of the active one.
 * With `listen`, lazygit listens for requests from other lazygit processes.
 */
function start({
  args = [],
  listen,
  viewColumn,
}: {
  args?: string[];
  listen: boolean;
  viewColumn?: vscode.ViewColumn;
}): Lazygit {
  const dir = newLazygitDir();
  const socket = listen ? join(dir, "socket") : undefined;
  const focusStateFile = join(dir, "focus-state");
  return new Lazygit(
    vscode.window.createTerminal({
      name: "lazygit",
      shellPath: lazygitPath(),
      shellArgs: socket !== undefined ? [...args, `--listen=${socket}`] : args,
      cwd: workspaceFolder()?.uri,
      env: {
        // With this variable, lazygit waits for a key before it quits with an
        // error, so that the tab stays open until the user has read the
        // message. Versions of lazygit that don't know the variable ignore it.
        LAZYGIT_PAUSE_ON_ERROR: "1",
        // See Lazygit.hasFocus()
        LAZYGIT_FOCUS_STATE_FILE: focusStateFile,
      },
      location:
        viewColumn !== undefined
          ? { viewColumn }
          : vscode.TerminalLocation.Editor,
      // A terminal that VS Code revives after a reload is not ours anymore, so
      // toggling would start a second lazygit.
      isTransient: true,
    }),
    socket,
    focusStateFile,
  );
}

/**
 * The directory with the files of the lazygit that was started last, such as
 * its socket. lazygit removes its socket when it quits, but not when VS Code
 * closes its terminal. So the extension removes the directory when it starts
 * the next lazygit, and when it is deactivated.
 */
let lazygitDir: string | undefined;

/**
 * Creates a directory for the files of a new lazygit, such as the socket at
 * which it listens for requests, and returns its path. Each lazygit gets a new
 * directory, so that a lazygit that the new one replaces doesn't remove the
 * new one's socket when it quits. Only the user can access the directory, so
 * other users can't send requests. It is in the system's temp directory,
 * because the path of a socket can't be longer than about 100 bytes; the paths
 * of the extension's storage directories are longer.
 */
function newLazygitDir(): string {
  removeLazygitDir();
  lazygitDir = fs.mkdtempSync(join(os.tmpdir(), "vscode-lazygit-"));
  return lazygitDir;
}

function removeLazygitDir(): void {
  if (lazygitDir !== undefined) {
    fs.rmSync(lazygitDir, { recursive: true, force: true });
    lazygitDir = undefined;
  }
}

/**
 * Writes the config file that lazygit loads after all other config files. Its
 * content depends on the terminal settings, so call this again when they
 * change. `editWrapper` is the path that writeEditScripts() returns.
 */
function updateOverrideConfig(
  context: vscode.ExtensionContext,
  editWrapper: string | undefined,
): void {
  const config = vscode.workspace.getConfiguration("terminal.integrated");
  passConfigFile(
    context,
    overrideConfigVariable,
    "override-config.yml",
    overrideConfig({
      detailedCommitGraph: terminalDrawsBranchSymbols(
        vscode.version,
        config.get("gpuAcceleration"),
        config.get("customGlyphs"),
      ),
      editWrapper,
    }),
  );
}

/**
 * Writes a config file for lazygit with the name `name` and the content
 * `content`, and points the environment variable `variable` at it in VS
 * Code's terminals. This way, the file also applies to a lazygit that the user
 * starts in a terminal. When the file changes, a running lazygit reads it again
 * as soon as its terminal gets the focus.
 */
function passConfigFile(
  context: vscode.ExtensionContext,
  variable: string,
  name: string,
  content: string,
): void {
  const collection = context.environmentVariableCollection;
  const file = join(configDir(context), name);
  try {
    writeIfChanged(file, content);
  } catch {
    // lazygit exits with an error if the file doesn't exist.
    collection.delete(variable);
    return;
  }
  // This replaces a list of files that the variable may hold already, but it
  // is hardly ever set in VS Code's environment. Appending to it would need a
  // comma before our file, and if the variable isn't set, lazygit fails on the
  // empty entry before the comma.
  collection.replace(variable, file);
}

/**
 * The directory of the config files that the extension passes to lazygit.
 *
 * VS Code keeps the variables that point at them for each workspace, and the
 * settings that decide their content can differ between workspaces. So each
 * workspace has files of its own. Windows without a workspace share them; they
 * have no workspace settings that could make them differ.
 */
function configDir(context: vscode.ExtensionContext): string {
  return (context.storageUri ?? context.globalStorageUri).fsPath;
}

/**
 * Writes the scripts that lazygit runs to open files and worktrees in VS Code
 * into `dir`, and returns the path of the one that lazygit runs. Returns
 * undefined if VS Code's CLI doesn't exist, or if a script can't be written.
 *
 * VS Code passes the override config file to new terminals even before the
 * extension is activated, possibly after an update has removed the directory
 * of the extension's previous version. So the client goes next to the wrapper.
 */
function writeEditScripts(dir: string): string | undefined {
  const cli = vscodeCli();
  if (cli === undefined) {
    return undefined;
  }
  const client = join(dir, "edit-client.js");
  const wrapper = join(dir, editWrapperName(process.platform));
  try {
    writeIfChanged(
      client,
      fs.readFileSync(join(__dirname, "editClient.js"), "utf8"),
    );
    writeIfChanged(
      wrapper,
      editWrapperScript({
        platform: process.platform,
        runtime: process.execPath,
        client,
        cli,
      }),
      0o755,
    );
  } catch {
    return undefined;
  }
  return wrapper;
}

/**
 * Listens for the requests of the edit client, and points the client at the
 * socket in VS Code's terminals.
 *
 * VS Code keeps the variable with the socket's path for the workspace, and
 * asks the user to relaunch the terminals of the window if the extension
 * changes it. So a workspace keeps its path. Each window without a workspace
 * gets a new path, because they would share one otherwise.
 */
function listenForEditRequestsOfTerminals(
  context: vscode.ExtensionContext,
): void {
  const collection = context.environmentVariableCollection;
  const newId = () => randomBytes(8).toString("hex");
  const ids = context.storageUri
    ? [
        createHash("sha256")
          .update(context.storageUri.toString())
          .digest("hex")
          .slice(0, 16),
        // If something else listens at the workspace's path
        newId(),
      ]
    : [newId()];
  void (async () => {
    for (const id of ids) {
      try {
        const path = editSocketPath(id);
        // Before the extension listens, so that a lazygit that starts in the
        // meantime gets the path. Until the extension listens, the client
        // leaves requests to VS Code's CLI.
        collection.replace(socketVariable, path);
        const server = await listenForEditRequests(path, (request) =>
          handleEditRequest(request, whenLayoutSettled),
        );
        context.subscriptions.push({ dispose: () => server.close() });
        return;
      } catch {
        // Try the next path
      }
    }
    collection.delete(socketVariable);
  })();
}

/**
 * Resolves when the parts and the editor groups that the extension has
 * started to hide, show, maximize or restore have settled.
 */
async function whenLayoutSettled(): Promise<void> {
  await Promise.all([partHider.whenSettled(), groupMaximizer.whenSettled()]);
}

/**
 * The path of the CLI of the VS Code that runs the extension, or undefined if
 * it doesn't exist. Its name is `code` in VS Code itself, `code-insiders` in VS
 * Code Insiders, and a fork's own in a fork. In a remote window, this is the
 * CLI that VS Code puts on the PATH of its terminals there; the extension runs
 * on the remote machine too.
 */
function vscodeCli(): string | undefined {
  const appRoot = vscode.env.appRoot;
  try {
    const windows = process.platform === "win32";
    const { applicationName } = JSON.parse(
      fs.readFileSync(join(appRoot, "product.json"), "utf8"),
    ) as { applicationName: string };
    const name = windows ? `${applicationName}.cmd` : applicationName;
    const cli =
      vscode.env.remoteName !== undefined
        ? join(appRoot, "bin", "remote-cli", name)
        : process.platform === "darwin"
          ? join(appRoot, "bin", "code")
          : join(dirname(process.execPath), "bin", name);
    return fs.existsSync(cli) ? cli : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Writes `content` to `file`, unless the file has it already: lazygit reloads
 * its config whenever a config file changes. The new content replaces the file
 * in one step, so that a lazygit that reads the file meanwhile doesn't get
 * only part of it.
 */
function writeIfChanged(file: string, content: string, mode?: number): void {
  try {
    if (fs.readFileSync(file, "utf8") === content) {
      return;
    }
  } catch {
    // The file doesn't exist yet.
  }
  fs.mkdirSync(dirname(file), { recursive: true });
  const tempFile = `${file}.tmp`;
  fs.writeFileSync(tempFile, content);
  if (mode !== undefined) {
    fs.chmodSync(tempFile, mode);
  }
  fs.renameSync(tempFile, file);
}

function hideWhileShown(): Record<Part, boolean> {
  const config = vscode.workspace.getConfiguration("lazygit");
  return {
    sideBar: config.get("hidePrimarySideBar", true),
    panel: config.get("hidePanel", true),
    auxiliaryBar: config.get("hideSecondarySideBar", false),
  };
}

function lazygitPath(): string {
  const path = vscode.workspace.getConfiguration("lazygit").get<string>("path");
  return path ? path.replace(/^~(?=$|[/\\])/, os.homedir()) : "lazygit";
}

/** The options that `lazygit --help` lists, such as `--blame`. */
async function helpOptions(path: string): Promise<Set<string>> {
  const { stdout, stderr } = await promisify(execFile)(path, ["--help"]);
  return new Set((stdout + stderr).match(/--[\w-]+/g));
}

/** The workspace folder of the active editor, or the first one. */
function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  return (
    (activeUri && vscode.workspace.getWorkspaceFolder(activeUri)) ??
    vscode.workspace.workspaceFolders?.[0]
  );
}

function isOpen(tab: vscode.Tab): boolean {
  return vscode.window.tabGroups.all.some((group) => group.tabs.includes(tab));
}

/**
 * While lazygit has focus, VS Code handles the toggle key only if the key
 * contains Cmd, or if the toggle command is listed in
 * `terminal.integrated.commandsToSkipShell`. The extension adds the command to
 * the default value of that setting, but a value that users set themselves
 * replaces the default. So add the command to their value as well.
 */
async function addToggleToCommandsToSkipShell(): Promise<void> {
  const config = vscode.workspace.getConfiguration("terminal.integrated");
  if (config.get("sendKeybindingsToShell")) {
    // VS Code ignores commandsToSkipShell then.
    return;
  }
  const setting = config.inspect<string[]>("commandsToSkipShell");
  // A value in the workspace settings replaces the one in the user settings.
  const [value, target] =
    setting?.workspaceValue !== undefined
      ? [setting.workspaceValue, vscode.ConfigurationTarget.Workspace]
      : [setting?.globalValue, vscode.ConfigurationTarget.Global];
  if (
    !Array.isArray(value) ||
    value.includes(toggleCommand) ||
    // Users remove a command from the list by putting a "-" in front of it.
    value.includes(`-${toggleCommand}`)
  ) {
    return;
  }
  try {
    await config.update(
      "commandsToSkipShell",
      [...value, toggleCommand],
      target,
    );
  } catch {
    // For example, the settings file has unsaved changes. The next time
    // lazygit is shown, this runs again.
  }
}
