import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

/*
 * package.json says `"sideEffects": false`: a page leaves out the parts of this library it doesn't use. That is only
 * safe while no file here does anything beyond its own names when it's imported. One that registers something, or
 * changes something of another file's, would silently stop doing it on some pages.
 */

const SRC = join(__dirname, "../src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

/** Statements at the top of a file that do something: a call, a change to something, an import for its effect alone. */
function doings(path: string): string[] {
  const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const own = new Set(file.statements.flatMap((s) => (ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => d.name.getText(file)) : [])));
  /** Filling a list or a map of the file's own is part of making it. */
  const fillsOwn = (s: ts.Statement): boolean => {
    if (ts.isExpressionStatement(s)) {
      const target = ts.isCallExpression(s.expression) ? s.expression.expression : ts.isBinaryExpression(s.expression) ? s.expression.left : null;
      return target !== null && own.has(target.getText(file).split(/[.[(]/)[0]!);
    }
    if (ts.isForOfStatement(s) || ts.isForStatement(s)) return fillsOwn(s.statement);
    if (ts.isIfStatement(s)) return fillsOwn(s.thenStatement) && (!s.elseStatement || fillsOwn(s.elseStatement));
    if (ts.isBlock(s)) return s.statements.every((x) => ts.isVariableStatement(x) || fillsOwn(x));
    return ts.isContinueStatement(s) || ts.isBreakStatement(s);
  };
  const quiet = (s: ts.Statement) =>
    (ts.isImportDeclaration(s) && s.importClause !== undefined) ||
    ts.isExportDeclaration(s) ||
    ts.isExportAssignment(s) ||
    ts.isVariableStatement(s) ||
    ts.isFunctionDeclaration(s) ||
    ts.isClassDeclaration(s) ||
    ts.isEnumDeclaration(s) ||
    ts.isTypeAliasDeclaration(s) ||
    ts.isInterfaceDeclaration(s) ||
    ts.isEmptyStatement(s);
  return file.statements.filter((s) => !quiet(s) && !fillsOwn(s)).map((s) => `${path.slice(SRC.length + 1)}: ${s.getText(file).slice(0, 80)}`);
}

it("nothing here acts on being imported, so a page can leave out what it doesn't use", () => {
  expect(JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8"))).toHaveProperty("sideEffects", false);
  expect(files.length).toBeGreaterThan(100);
  expect(files.flatMap((f) => doings(join(SRC, f)))).toEqual([]);
});
