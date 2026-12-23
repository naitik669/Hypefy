import { readFileSync } from "node:fs";
import ts from "typescript";

/**
 * Every sentence, label and title a screen's source writes, for comparing the
 * phone's screens with the web's. Read off the syntax tree, so a comment or an
 * import can never stand in for words on screen.
 *
 * React Native cannot hold a bare apostrophe in JSX, so `isn{"'"}t` is joined
 * back into one piece of text before it is compared.
 */
export function screenWords(...paths: string[]): Set<string> {
  const words = new Set<string>();
  const add = (raw: string) => {
    const text = raw.replace(/&apos;|&rsquo;|’/g, "'").replace(/\s+/g, " ").trim();
    if (/^[A-Z].*[a-z]/.test(text) || / .*[.?…]$/.test(text)) words.add(text);
  };
  for (const path of paths) {
    const joined = readFileSync(path, "utf8").replace(/\{"['’]"\}/g, "’");
    const file = ts.createSourceFile(path, joined, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node)) return;
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text);
      if (ts.isTemplateExpression(node)) add(node.getText().slice(1, -1));
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return words;
}

/** What each side says that the other does not. */
export function wordDifferences(web: string[], phone: string[]) {
  const a = screenWords(...web);
  const b = screenWords(...phone);
  return {
    web: [...a].filter((w) => !b.has(w)).sort(),
    phone: [...b].filter((w) => !a.has(w)).sort(),
    shared: [...a].filter((w) => b.has(w)).length,
  };
}
