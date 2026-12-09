import type { Extension } from '@codemirror/state';
import type { Language } from '@learn/sandbox/protocol';

/**
 * Підсвічування синтаксису для мови завдання. Кожна мова — окремий чанк:
 * задача з SQL не тягне парсер TypeScript, а задача з shell — парсер SQL.
 */
export async function loadEditorExtensions(language: Language): Promise<Extension[]> {
  switch (language) {
    case 'js':
    case 'ts':
    case 'dom':
    case 'tsx': {
      const { javascript } = await import('@codemirror/lang-javascript');
      return [javascript({ typescript: language !== 'js', jsx: language === 'tsx' })];
    }
    case 'sql': {
      const { PostgreSQL, sql } = await import('@codemirror/lang-sql');
      return [sql({ dialect: PostgreSQL })];
    }
    case 'dockerfile':
    case 'yaml':
    case 'shell': {
      const [{ StreamLanguage }, mode] = await Promise.all([
        import('@codemirror/language'),
        language === 'dockerfile'
          ? import('@codemirror/legacy-modes/mode/dockerfile').then((m) => m.dockerFile)
          : language === 'yaml'
            ? import('@codemirror/legacy-modes/mode/yaml').then((m) => m.yaml)
            : import('@codemirror/legacy-modes/mode/shell').then((m) => m.shell),
      ]);
      return [StreamLanguage.define(mode)];
    }
    case 'html':
    case 'css': {
      const [{ StreamLanguage }, mode] = await Promise.all([
        import('@codemirror/language'),
        language === 'html' ? import('@codemirror/legacy-modes/mode/xml').then((m) => m.html) : import('@codemirror/legacy-modes/mode/css').then((m) => m.css),
      ]);
      return [StreamLanguage.define(mode)];
    }
  }
}
