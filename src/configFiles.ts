import { cliVariable } from "./editClient";

/**
 * lazygit loads the config files in this environment variable before the
 * user's config files, so that these can override them. Versions of lazygit
 * that don't know the variable ignore it.
 */
export const baseConfigVariable = "LG_BASE_CONFIG_FILE";

/**
 * lazygit loads the config files in this environment variable after all other
 * config files. Versions of lazygit that don't know the variable ignore it.
 */
export const overrideConfigVariable = "LG_OVERRIDE_CONFIG_FILE";

/**
 * The content of the config file that lazygit loads before the user's config
 * files, so that users can change these settings. `uriScheme` is
 * `vscode.env.uriScheme`.
 *
 * lazygit's "vscode" edit preset opens files with the `code` command. This is
 * the command of VS Code itself. VS Code Insiders installs `code-insiders`
 * instead, and forks of VS Code have commands of their own. In these, `code`
 * would open files in VS Code, or not exist. Each of them has a URI scheme of
 * its own, so "vscode" means VS Code itself.
 */
export function baseConfig(uriScheme: string): string {
  const header = configFileHeader(baseConfigVariable);
  return uriScheme === "vscode"
    ? `${header}os:\n  editPreset: vscode\n`
    : header;
}

/**
 * Whether VS Code's terminal draws the git branch drawing symbols (U+F5D0 to
 * U+F60D). lazygit's detailed commit graph uses them. The terminal draws them
 * itself instead of taking them from the font, from VS Code 1.108 on. Only its
 * GPU renderer does this, and only if `terminal.integrated.customGlyphs` is
 * on. `gpuAcceleration` and `customGlyphs` are the values of these
 * `terminal.integrated` settings.
 *
 * With `gpuAcceleration` set to "auto", VS Code switches to its other renderer
 * if the GPU renderer fails. Extensions can't tell when it has done this.
 */
export function terminalDrawsBranchSymbols(
  vscodeVersion: string,
  gpuAcceleration: unknown,
  customGlyphs: unknown,
): boolean {
  const [major, minor] = vscodeVersion.split(".").map(Number);
  return (
    (major > 1 || (major === 1 && minor >= 108)) &&
    gpuAcceleration !== "off" &&
    customGlyphs !== false
  );
}

/**
 * The content of the config file that lazygit loads after all other config
 * files, so that not even a repo's config can change these settings.
 *
 * Many users copy lazygit's whole default config, and this sets
 * `gui.commitGraphStyle` to "auto". lazygit doesn't count VS Code's terminal
 * among those that draw the git branch drawing symbols, so "auto" draws the
 * classic graph there.
 *
 * `editWrapper` is the path of the script that editWrapperScript() returns.
 * With it, lazygit opens files and worktrees in the VS Code that it runs in,
 * even if the user's config sets up another editor.
 */
export function overrideConfig({
  detailedCommitGraph,
  editWrapper,
}: {
  detailedCommitGraph: boolean;
  editWrapper?: string;
}): string {
  let config = configFileHeader(overrideConfigVariable);
  if (detailedCommitGraph) {
    config += "gui:\n  commitGraphStyle: detailed\n";
  }
  if (editWrapper !== undefined) {
    // lazygit runs these commands with the user's shell, which may also be fish
    // or nushell, or with cmd on Windows. All of them take this quoting.
    const command = `"${editWrapper}"`;
    config +=
      "os:\n" +
      `  edit: ${yamlString(`${command} edit {{filename}}`)}\n` +
      `  editAtLine: ${yamlString(`${command} edit-at-line {{line}} {{filename}}`)}\n` +
      `  editAtLineAndWait: ${yamlString(`${command} edit-at-line-and-wait {{line}} {{filename}}`)}\n` +
      `  openDirInEditor: ${yamlString(`${command} open-dir {{dir}}`)}\n` +
      // Without this, lazygit takes the value from the edit preset, which it
      // guesses from $EDITOR if the user's config has none, for example vim's.
      // It then hands its terminal to the script, and afterwards asks the user
      // to press Enter to return to lazygit.
      "  editInTerminal: false\n";
  }
  return config;
}

/**
 * The name of the script that lazygit runs to open files and worktrees in VS
 * Code, on the platform `platform`.
 */
export function editWrapperName(platform: NodeJS.Platform): string {
  return platform === "win32" ? "edit.cmd" : "edit";
}

/**
 * The content of the script that lazygit runs to open files and worktrees in
 * VS Code, on the platform `platform`; see overrideConfig(). It runs the script
 * `client` (editClient.js) with VS Code's own runtime `runtime`, so that it
 * doesn't need Node, and passes the path of VS Code's CLI `cli` to it.
 */
export function editWrapperScript({
  platform,
  runtime,
  client,
  cli,
}: {
  platform: NodeJS.Platform;
  runtime: string;
  client: string;
  cli: string;
}): string {
  if (platform === "win32") {
    return [
      "@echo off",
      "rem The Lazygit extension for VS Code writes this file, and lazygit runs",
      "rem it to open files in VS Code.",
      "set ELECTRON_RUN_AS_NODE=1",
      `set "${cliVariable}=${cli}"`,
      `"${runtime}" "${client}" %*`,
      "",
    ].join("\r\n");
  }
  return [
    "#!/bin/sh",
    "# The Lazygit extension for VS Code writes this file, and lazygit runs it",
    "# to open files in VS Code.",
    "export ELECTRON_RUN_AS_NODE=1",
    `export ${cliVariable}=${shellString(cli)}`,
    `exec ${shellString(runtime)} ${shellString(client)} "$@"`,
    "",
  ].join("\n");
}

/**
 * Quotes `value` for YAML. In single quotes, the backslashes of Windows paths
 * need no escaping.
 */
function yamlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Quotes `value` for a POSIX shell. */
function shellString(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * The first lines of a config file that the extension points the environment
 * variable `variable` at.
 */
function configFileHeader(variable: string): string {
  return (
    "# The Lazygit extension for VS Code writes this file, and points\n" +
    `# ${variable} at it in VS Code's terminals.\n`
  );
}
