import { readFile } from 'node:fs/promises';
import ts from 'typescript';

export const browserModules = new Map([
  ['app.js', 'application.ts'],
  ['content.js', 'content.ts'],
  ['reactions.js', 'reactions.ts'],
]);

export async function readBrowserModule(fileName: string) {
  const source = await readFile(new URL('../shared/' + fileName, import.meta.url), 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      rewriteRelativeImportExtensions: true,
      removeComments: true,
    },
  });
  if (diagnostics?.length)
    throw new Error(ts.flattenDiagnosticMessageText(diagnostics[0].messageText, '\n'));
  return outputText;
}
