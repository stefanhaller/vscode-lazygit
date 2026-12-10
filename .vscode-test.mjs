import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "@vscode/test-cli";

// The window that runs the tests has this folder open, so that the tests can
// create files in a workspace folder.
const workspaceFolder = join(import.meta.dirname, ".vscode-test", "workspace");
mkdirSync(workspaceFolder, { recursive: true });

export default defineConfig({
  files: "out/integrationTest/**/*.test.js",
  workspaceFolder,
  launchArgs: [
    "--disable-extensions",
    // The remote debugging port lets the tests take screenshots of the window,
    // and check whether it is visible.
    "--remote-debugging-port=0",
    // Chromium doesn't render a window while other windows cover it, and the
    // terminals in the editor area then get a few rows more. This makes it
    // render a covered window. VS Code takes the argument after a switch that
    // it doesn't know as the switch's value, and the test runner passes the
    // workspace folder after these arguments, so the switch gets a value.
    "--disable-backgrounding-occluded-windows=true",
  ],
  mocha: { timeout: 20000 },
});
