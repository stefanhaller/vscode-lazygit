# Lazygit for VS Code

Shows [lazygit](https://github.com/jesseduffield/lazygit) in an editor tab.

Press <kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>G</kbd> on macOS, or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> on Linux and Windows, to show lazygit, and the same key again to switch back to the editor you were in. lazygit keeps running in the background, so it appears instantly the next time. lazygit starts in the workspace folder of the active editor.

If lazygit is visible, but another part of the window has the focus, for example the terminal in the Panel where you typed a command, the key gives lazygit the focus instead. This needs a version of lazygit that tells the extension whether it has the focus; with older versions, the key always switches back.

## Blaming a line

To see which commit last changed a line, put the cursor on it and press <kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>A</kbd> on macOS, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> on Linux, or <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd> on Windows. lazygit opens the repo that the file is in, selects the commit, and shows its diff with the line selected. If several lines are selected, the first one counts.

This needs a version of lazygit that has the `--blame` option. A running lazygit shows the commit itself. It can't do this while a popup is open in it, for example while you type a commit message; a notification then says why. Versions of lazygit without the `--listen` option can't be told to blame a line while they run. With them, the extension quits lazygit and starts a new one in its place.

lazygit reads the file from disk; if you haven't saved your changes above the line, it may blame another line.

## Showing the history of a file

To see the commits that changed a file, press <kbd>Ctrl</kbd>+<kbd>Option</kbd>+<kbd>Cmd</kbd>+<kbd>F</kbd> on macOS, or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> on Linux and Windows, in its editor. You can also choose **Lazygit: Show File History** from the context menu of the file's tab, or of the file in the Explorer. In the Explorer, this works for folders too. lazygit opens the repo that the file is in, and shows only the commits that changed it. Press <kbd>Esc</kbd> in lazygit to see all commits again.

## Showing the history of lines

To see the commits that changed some lines, select them and press <kbd>Ctrl</kbd>+<kbd>Option</kbd>+<kbd>Cmd</kbd>+<kbd>L</kbd> on macOS, or <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> on Linux and Windows. Without a selection, this shows the history of the line at the cursor. lazygit shows only the commits that changed these lines, as `git log -L` does, and the diff of each commit shows only the changes of these lines. Press <kbd>Esc</kbd> in lazygit to see all commits again.

This needs a version of lazygit that has the `--line-range` option. lazygit reads the file from disk; if you haven't saved your changes above the lines, it may show the history of other lines.

## More room for lazygit

While lazygit is shown, the extension hides the Primary Side Bar and the Panel. It shows them again as soon as lazygit's tab is no longer visible: when you toggle lazygit away, switch to another tab in its editor group, open a file from lazygit, or quit lazygit. Working in another editor group doesn't count, because lazygit stays visible next to it. If you show one of the parts while lazygit is visible, for example the Panel to type a command, the key leaves it visible when it takes you back to lazygit. Parts that were hidden before you showed lazygit stay hidden.

To keep one of them visible, turn off `lazygit.hidePrimarySideBar` or `lazygit.hidePanel`. To hide the Secondary Side Bar as well, turn on `lazygit.hideSecondarySideBar`. It stays visible by default, because it usually shows the chat and agent sessions.

If you show lazygit without the key, for example by clicking its tab or running **Lazygit: Toggle** from the command palette, the extension hides the parts that were visible the last time you used the key. When you leave lazygit, it shows these parts again, even if you have hidden one of them since.

If the editor area is split into several editor groups, the extension also maximizes lazygit's group, and restores the sizes of the groups when lazygit's tab is no longer visible. If you switch to another group while lazygit is shown, VS Code restores the sizes by itself, and they stay that way when you click back into lazygit. Press the key to maximize lazygit's group again. To keep the groups as they are, turn off `lazygit.maximizeEditorGroup`.

VS Code doesn't let extensions see whether a group is maximized. So if lazygit's group is already maximized when lazygit appears, or if you restore the sizes yourself while lazygit is shown, the extension can do the opposite of what it should. **View: Toggle Maximize Editor Group** fixes it.

## Using a different key

For technical reasons, the extension binds each of its keys eight times instead of once. To use a different key, change all eight keybindings of **Lazygit: Toggle**, **Lazygit: Blame Line**, **Lazygit: Show File History** or **Lazygit: Show Line History** in the Keyboard Shortcuts editor.

## Settings

- `lazygit.hidePrimarySideBar`, `lazygit.hidePanel`, `lazygit.hideSecondarySideBar`: whether to hide these parts while lazygit is shown. The first two are on by default.
- `lazygit.maximizeEditorGroup`: whether to maximize lazygit's editor group while lazygit is shown. On by default.
- `lazygit.path`: the path to the lazygit executable. If empty, lazygit is looked up on `PATH`.
