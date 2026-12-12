# Lazygit for VS Code

Shows [lazygit](https://github.com/jesseduffield/lazygit) in an editor tab.

Press <kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>G</kbd> on macOS, or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> on Linux and Windows, to show lazygit, and the same key again to switch back to the editor you were in. lazygit keeps running in the background, so it appears instantly the next time.

The extension works best with lazygit v0.68.0 or later. If your lazygit is older, updating is strongly recommended.

## Blaming a line

To see which commit last changed a line, put the cursor on it and press <kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>A</kbd> on macOS, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> on Linux, or <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd> on Windows. lazygit opens the repo that the file is in, selects the commit, and shows its diff with the line selected. If several lines are selected, the first one counts.

If that didn't take you to the commit you wanted to see (because this one merely renamed a symbol, for example), go up to the corresponding `-` line of that change and press `<enter>` on it to hop further back into history. Use `<alt+left>` and `<alt+right>` to jump back and forward between the places you landed at.

lazygit reads the file from disk; in an editor with unsaved changes, it may blame the wrong line.

## Showing the history of a file

To see the commits that changed a file, press <kbd>Ctrl</kbd>+<kbd>Option</kbd>+<kbd>Cmd</kbd>+<kbd>F</kbd> on macOS, or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> on Linux and Windows, in its editor. You can also choose **Lazygit: Show File History** from the context menu of the file's tab, or of the file in the Explorer. In the Explorer, this works for folders too. lazygit opens the repo that the file is in, and shows only the commits that changed it. Press <kbd>Esc</kbd> in lazygit to see all commits again.

## Showing the history of lines

To see the commits that changed some lines, select them and press <kbd>Ctrl</kbd>+<kbd>Option</kbd>+<kbd>Cmd</kbd>+<kbd>L</kbd> on macOS, or <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> on Linux and Windows. Without a selection, this shows the history of the line at the cursor. lazygit shows only the commits that changed these lines, as `git log -L` does, and the diff of each commit shows only the changes of these lines. Press <kbd>Esc</kbd> in lazygit to see all commits again.

lazygit reads the file from disk; in an editor with unsaved changes, it may show the history of the wrong lines.

## More room for lazygit

When lazygit is shown, the extension hides the Primary Side Bar and the Panel. It shows them again as soon as lazygit's tab is hidden again. To keep one of them visible, turn off `lazygit.hidePrimarySideBar` or `lazygit.hidePanel`. To hide the Secondary Side Bar as well, turn on `lazygit.hideSecondarySideBar`. It stays visible by default, because it usually shows the chat and agent sessions.

If the editor area is split into several editor groups, the extension also maximizes lazygit's group, and restores the sizes of the groups when lazygit's tab is no longer visible. This can be disabled by turning off `lazygit.maximizeEditorGroup`.

## Using a different key

For technical reasons, the extension binds each of its keys eight times instead of once. To use a different key, change all eight keybindings of **Lazygit: Toggle**, **Lazygit: Blame Line**, **Lazygit: Show File History** or **Lazygit: Show Line History** in the Keyboard Shortcuts editor.

## Settings

- `lazygit.hidePrimarySideBar`, `lazygit.hidePanel`, `lazygit.hideSecondarySideBar`: whether to hide these parts while lazygit is shown. The first two are on by default.
- `lazygit.maximizeEditorGroup`: whether to maximize lazygit's editor group while lazygit is shown. On by default.
- `lazygit.path`: the path to the lazygit executable. If empty, lazygit is looked up on `PATH`.
