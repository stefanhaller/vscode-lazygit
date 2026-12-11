/** A position in a document, counted from 0 like VS Code's positions. */
export interface Position {
  line: number;
  character: number;
}

/**
 * The value of lazygit's --line-range option for a selection: the numbers of
 * its first and last line, counted from 1. If the selection ends at the start
 * of a later line, that line doesn't count. VS Code's line commands, such as
 * Move Line Down, do the same, and selecting lines with Shift+Down ends the
 * selection there.
 */
export function lineRange(selection: {
  start: Position;
  end: Position;
}): string {
  const { start, end } = selection;
  const lastLine =
    end.line > start.line && end.character === 0 ? end.line - 1 : end.line;
  // VS Code counts lines from 0, lazygit from 1.
  return `${start.line + 1},${lastLine + 1}`;
}
