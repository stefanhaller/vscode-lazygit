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
 */
export function overrideConfig({
  detailedCommitGraph,
}: {
  detailedCommitGraph: boolean;
}): string {
  const header = configFileHeader(overrideConfigVariable);
  return detailedCommitGraph
    ? `${header}gui:\n  commitGraphStyle: detailed\n`
    : header;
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
