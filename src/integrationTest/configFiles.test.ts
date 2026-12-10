import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, afterEach, describe } from "mocha";
import * as vscode from "vscode";
import { baseConfig, editWrapperName, overrideConfig } from "../configFiles";
import {
  before,
  closeEverything,
  createOtherTerminal,
  environmentVariable,
  it,
  lazygitTerminal,
  showLazygit,
  stopUsingFakeLazygit,
  useFakeLazygit,
  waitFor,
} from "./helpers";

/** Shows lazygit, and returns the override config file that it gets. */
async function showLazygitAndGetOverrideConfigFile(): Promise<string> {
  await showLazygit();
  return environmentVariable(lazygitTerminal(), "LG_OVERRIDE_CONFIG_FILE");
}

/**
 * Waits until the file says what overrideConfig() says for
 * `detailedCommitGraph`, with the edit wrapper next to the file.
 */
async function expectOverrideConfig(
  file: string,
  detailedCommitGraph: boolean,
): Promise<void> {
  const expected = overrideConfig({
    detailedCommitGraph,
    editWrapper: path.join(
      path.dirname(file),
      editWrapperName(process.platform),
    ),
  });
  await waitFor(
    () => fs.existsSync(file) && fs.readFileSync(file, "utf8") === expected,
    `the file "${file}" ${detailedCommitGraph ? "asks" : "doesn't ask"} for the detailed commit graph`,
  );
}

/** Changes a `terminal.integrated` setting while `fn` runs. */
async function withTerminalSetting(
  name: string,
  value: unknown,
  fn: () => Promise<void>,
): Promise<void> {
  const config = vscode.workspace.getConfiguration("terminal.integrated");
  await config.update(name, value, vscode.ConfigurationTarget.Global);
  try {
    await fn();
  } finally {
    await config.update(name, undefined, vscode.ConfigurationTarget.Global);
  }
}

describe("The base config file", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("asks lazygit to open files in VS Code", async () => {
    await showLazygit();
    const file = await environmentVariable(
      lazygitTerminal(),
      "LG_BASE_CONFIG_FILE",
    );
    assert.equal(fs.readFileSync(file, "utf8"), baseConfig("vscode"));
  });
});

describe("The override config file", () => {
  before(useFakeLazygit);
  after(stopUsingFakeLazygit);
  afterEach(closeEverything);

  it("asks lazygit for the detailed commit graph", async () => {
    const file = await showLazygitAndGetOverrideConfigFile();
    await expectOverrideConfig(file, true);
  });

  it("applies to lazygit in other terminals too", async () => {
    await vscode.extensions.getExtension("stefanhaller.lazygit")?.activate();

    const other = createOtherTerminal(vscode.TerminalLocation.Editor);
    await expectOverrideConfig(
      await environmentVariable(other, "LG_OVERRIDE_CONFIG_FILE"),
      true,
    );
  });

  it("doesn't ask for the detailed commit graph while GPU acceleration is off", async () => {
    const file = await showLazygitAndGetOverrideConfigFile();

    await withTerminalSetting("gpuAcceleration", "off", () =>
      expectOverrideConfig(file, false),
    );
    await expectOverrideConfig(file, true);
  });

  it("doesn't ask for the detailed commit graph while custom glyphs are off", async () => {
    const file = await showLazygitAndGetOverrideConfigFile();

    await withTerminalSetting("customGlyphs", false, () =>
      expectOverrideConfig(file, false),
    );
    await expectOverrideConfig(file, true);
  });
});
