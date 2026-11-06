import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * One rule for tab titles: the root layout's template adds " | KOS Yachts",
 * so a page's title names only the page. A title that carries the brand
 * itself shows it twice ("Contact | KOS Yachts | KOS Yachts"). A layout's
 * { default, template }, and a title written in full ({ absolute }: a blog
 * post's own SEO title), are left as their authors wrote them.
 */
const APP = join(process.cwd(), "app");
const BRAND = /KOS ?Yachts|\| KOS/i;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/**
 * The titles a file's metadata sets, as written: in `metadata`, and in what
 * generateMetadata returns. openGraph and twitter titles aren't templated,
 * so they're not tab titles.
 */
function metadataTitles(path: string): string[] {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const titles: string[] = [];
  const collect = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
      if (node.name.text === "openGraph" || node.name.text === "twitter") return;
      if (node.name.text === "title") {
        if (!ts.isObjectLiteralExpression(node.initializer)) {
          titles.push(node.initializer.getText(source));
        }
        return;
      }
    }
    ts.forEachChild(node, collect);
  };
  const isMetadata = (name: ts.Node | undefined) =>
    !!name && ts.isIdentifier(name) && ["metadata", "generateMetadata"].includes(name.text);
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && isMetadata(node.name) && node.initializer) {
      collect(node.initializer);
    } else if (ts.isFunctionDeclaration(node) && isMetadata(node.name) && node.body) {
      collect(node.body);
    } else {
      ts.forEachChild(node, visit);
    }
  };
  visit(source);
  return titles;
}

describe("page titles", () => {
  const titles = sourceFiles(APP).flatMap((path) =>
    metadataTitles(path).map((title) => ({ file: relative(APP, path), title }))
  );

  it("finds the titles to check", () => {
    expect(titles.length).toBeGreaterThan(40);
    expect(titles).toContainEqual({
      file: join("(root)", "(misc)", "contact", "page.tsx"),
      title: '"Contact"',
    });
  });

  it("name only the page: the root layout's template adds the brand", () => {
    expect(readFileSync(join(APP, "layout.tsx"), "utf8")).toContain('template: "%s | KOS Yachts"');
    expect(titles.filter(({ title }) => BRAND.test(title))).toEqual([]);
  });
});
