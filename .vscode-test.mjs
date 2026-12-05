import { defineConfig } from "@vscode/test-cli";

export default defineConfig({
  files: "out/integrationTest/**/*.test.js",
  launchArgs: [
    "--disable-extensions",
    // The remote debugging port lets the tests take screenshots of the window,
    // and check whether it is visible.
    "--remote-debugging-port=0",
    // Chromium doesn't render a window while other windows cover it, and the
    // terminals in the editor area then get a few rows more. This makes it
    // render a covered window.
    "--disable-backgrounding-occluded-windows",
  ],
  mocha: { timeout: 20000 },
});
