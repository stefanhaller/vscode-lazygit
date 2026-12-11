import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lineRange } from "../lineRange";

function selection(
  startLine: number,
  startCharacter: number,
  endLine: number,
  endCharacter: number,
) {
  return {
    start: { line: startLine, character: startCharacter },
    end: { line: endLine, character: endCharacter },
  };
}

describe("lineRange", () => {
  it("takes the line of the cursor if nothing is selected", () => {
    assert.equal(lineRange(selection(6, 4, 6, 4)), "7,7");
    assert.equal(lineRange(selection(6, 0, 6, 0)), "7,7");
  });

  it("takes the line of a selection within one line", () => {
    assert.equal(lineRange(selection(6, 1, 6, 5)), "7,7");
  });

  it("takes all lines that the selection touches", () => {
    assert.equal(lineRange(selection(1, 3, 4, 2)), "2,5");
  });

  it("leaves out the line at whose start the selection ends", () => {
    assert.equal(lineRange(selection(1, 0, 4, 0)), "2,4");
    assert.equal(lineRange(selection(1, 3, 2, 0)), "2,2");
  });
});
