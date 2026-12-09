/**
 * Компіляція TS/TSX/JS у CommonJS прямо в браузері офіційним компілятором TypeScript
 * (той самий, що й у проєктах; завантажується локально з /sandbox/typescript.js, без CDN).
 *
 * Чому TypeScript, а не швидший транспайлер: потрібні декоратори з emitDecoratorMetadata —
 * на них тримається DI у NestJS. Типи не перевіряються (лише транспіляція), як у Vitest/SWC.
 */
import type * as TS from 'typescript';
import { assetUrl } from './assets.js';

let tsPromise: Promise<typeof TS> | null = null;

export function loadTypeScript(): Promise<typeof TS> {
  tsPromise ??= (async () => {
    const res = await fetch(assetUrl('typescript.js'));
    if (!res.ok) throw new Error(`Не вдалося завантажити компілятор TypeScript (${res.status})`);
    const source = await res.text();
    // typescript.js оголошує глобальну змінну `ts`; повертаємо її з функції-обгортки.
    return new Function(`${source}\n;return ts;`)() as typeof TS;
  })();
  return tsPromise;
}

export interface CompileResult {
  code: string;
  imports: string[];
}

export class CompileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CompileError';
  }
}

export async function compile(source: string, fileName: string): Promise<CompileResult> {
  const ts = await loadTypeScript();
  const out = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      esModuleInterop: true,
      useDefineForClassFields: false,
      allowJs: true,
      sourceMap: false,
      inlineSourceMap: false,
    },
    transformers: { before: [loopProtect(ts)] },
  });
  const errors = (out.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) {
    throw new CompileError(errors.map((d) => formatDiagnostic(ts, d, fileName)).join('\n'));
  }
  // Залежності беремо зі скомпільованого коду: там є й неявні (react/jsx-runtime після JSX).
  const imports = [...out.outputText.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!);
  return { code: out.outputText, imports };
}

function formatDiagnostic(ts: typeof TS, d: TS.Diagnostic, fileName: string): string {
  const text = ts.flattenDiagnosticMessageText(d.messageText, '\n');
  if (d.file && d.start !== undefined) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    return `${fileName}:${line + 1}:${character + 1} — ${text}`;
  }
  return `${fileName}: ${text}`;
}

/**
 * Захист від нескінченних циклів: у тіло кожного циклу вставляється виклик __lp(),
 * який кидає помилку, коли вичерпано ліміт часу. Так навіть iframe (його не можна «вбити»)
 * не зависає від while(true).
 */
function loopProtect(ts: typeof TS): TS.TransformerFactory<TS.SourceFile> {
  return (ctx) => {
    const f = ctx.factory;
    const guard = () => f.createExpressionStatement(f.createCallExpression(f.createIdentifier('__lp'), undefined, []));
    const wrap = (body: TS.Statement): TS.Block =>
      ts.isBlock(body) ? f.updateBlock(body, [guard(), ...body.statements]) : f.createBlock([guard(), body], true);

    const visit = (node: TS.Node): TS.Node => {
      const n = ts.visitEachChild(node, visit, ctx);
      if (ts.isForStatement(n)) return f.updateForStatement(n, n.initializer, n.condition, n.incrementor, wrap(n.statement));
      if (ts.isWhileStatement(n)) return f.updateWhileStatement(n, n.expression, wrap(n.statement));
      if (ts.isDoStatement(n)) return f.updateDoStatement(n, wrap(n.statement), n.expression);
      if (ts.isForOfStatement(n)) return f.updateForOfStatement(n, n.awaitModifier, n.initializer, n.expression, wrap(n.statement));
      if (ts.isForInStatement(n)) return f.updateForInStatement(n, n.initializer, n.expression, wrap(n.statement));
      return n;
    };
    return (sf) => ts.visitNode(sf, visit) as TS.SourceFile;
  };
}
