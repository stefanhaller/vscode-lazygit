import * as os from "os";
import * as vscode from "vscode";

const toggleCommand = "lazygit.toggle";

class Lazygit {
  private tab: vscode.Tab | undefined;

  constructor(readonly terminal: vscode.Terminal) {}

  /** Whether lazygit's tab is the active tab of the active editor group. */
  isActive(): boolean {
    const tab = this.findTab();
    return (
      tab !== undefined &&
      tab === vscode.window.tabGroups.activeTabGroup.activeTab
    );
  }

  show(): void {
    this.terminal.show();
  }

  private findTab(): vscode.Tab | undefined {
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

let lazygit: Lazygit | undefined;

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(toggleCommand, toggle),
    vscode.window.onDidCloseTerminal((terminal) => {
      if (terminal === lazygit?.terminal) {
        lazygit = undefined;
      }
    }),
  );
}

export function deactivate(): void {}

async function toggle(): Promise<void> {
  if (lazygit?.isActive()) {
    await lazygit.hide();
  } else {
    void addToggleToCommandsToSkipShell();
    lazygit ??= start();
    lazygit.show();
  }
}

function start(): Lazygit {
  return new Lazygit(
    vscode.window.createTerminal({
      name: "lazygit",
      shellPath: lazygitPath(),
      cwd: workspaceFolder()?.uri,
      location: vscode.TerminalLocation.Editor,
      // A terminal that VS Code revives after a reload is not ours anymore, so
      // toggling would start a second lazygit.
      isTransient: true,
    }),
  );
}

function lazygitPath(): string {
  const path = vscode.workspace.getConfiguration("lazygit").get<string>("path");
  return path ? path.replace(/^~(?=$|[/\\])/, os.homedir()) : "lazygit";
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
