/**
 * 'learn:shell' — симульований термінал: розбір введених команд (docker, git, psql…) для перевірки
 * за правилами. Нічого не виконується — перевіряється, чи команда правильна і з потрібними прапорцями.
 */
import { source } from './text.js';

export interface Command {
  raw: string;
  /** Аргументи після розбору лапок: ['docker', 'run', '-d', '-p', '8080:80', 'nginx']. */
  argv: string[];
  /** Програма (перший аргумент). */
  program: string;
  /** Підкоманди без прапорців: для `docker compose up -d` → ['compose', 'up']. */
  positional: string[];
  /** Прапорці: '-p' → ['8080:80'], '--name' → ['web'], '-d' → ['true']. */
  flags: Record<string, string[]>;
  has(flag: string): boolean;
  flag(flag: string): string | undefined;
}

/** Прапорці, які не мають значення (щоб не «зʼїсти» наступний аргумент). */
const BOOLEAN_FLAGS = new Set([
  '-d', '--detach', '-it', '-i', '-t', '--rm', '-a', '--all', '-f', '--follow', '-q', '--quiet', '--build', '-v', '--volumes',
  '--no-cache', '--force', '--oneline', '--graph', '--amend', '--no-edit', '--staged', '-u', '--set-upstream', '--hard', '--soft',
  '-b', '--prune', '--remove-orphans', '--abort', '--continue', '--cached', '-x', '--interactive', '-p', '--patch',
]);
/** Прапорці, що мають значення навіть якщо вони короткі. */
const VALUE_FLAGS = new Set(['-p', '-e', '-v', '-m', '-t', '-f', '-w', '-u', '--name', '--network', '--env-file', '--publish', '--volume', '--tag', '--file', '--target', '-c', '--message']);

export function tokenize(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let has = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < line.length) cur += line[++i];
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (quote) throw new Error(`Незакрита лапка в команді: ${line}`);
  if (cur || has) out.push(cur);
  return out;
}

/**
 * Розбирає команду. `valueFlags` — додаткові прапорці зі значенням, специфічні для задачі.
 * Контекст має значення: у `docker run -p 80:80` -p має значення, а в `git add -p` — ні.
 */
export function parseCommand(raw: string, valueFlags: string[] = []): Command {
  const argv = tokenize(raw.replace(/^\$\s*/, ''));
  const flags: Record<string, string[]> = {};
  const positional: string[] = [];
  const program = argv[0] ?? '';
  const sub = argv.slice(1).find((a) => !a.startsWith('-')) ?? '';
  const valued = new Set([...VALUE_FLAGS, ...valueFlags]);
  const contextBoolean = (f: string) =>
    (program === 'git' && ['-p', '-u', '-b', '-a', '-f'].includes(f)) || (program === 'docker' && sub === 'compose' && ['-v', '-d'].includes(f));
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--') && a.includes('=')) {
      const [k, ...v] = a.split('=');
      (flags[k!] ??= []).push(v.join('='));
    } else if (a.startsWith('-') && a.length > 1) {
      const takesValue = valued.has(a) && !contextBoolean(a) && i + 1 < argv.length;
      if (takesValue) {
        (flags[a] ??= []).push(argv[++i]!);
      } else {
        (flags[a] ??= []).push('true');
      }
    } else {
      positional.push(a);
    }
  }
  return {
    raw,
    argv,
    program,
    positional,
    flags,
    has: (f) => f in flags,
    flag: (f) => flags[f]?.[0],
  };
}

/** Усі непорожні команди з рішення (рядки з # — коментарі, `$ ` на початку ігнорується). */
export function commands(text: string = source(), valueFlags: string[] = []): Command[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .flatMap((l) => l.split(/\s*&&\s*/))
    .map((l) => parseCommand(l, valueFlags));
}

/** Перша команда, що починається з заданих слів: find(cmds, 'docker', 'compose', 'up'). */
export function find(cmds: Command[], ...words: string[]): Command | undefined {
  return cmds.find((c) => words.every((w, i) => (i === 0 ? c.program === w : c.positional[i - 1] === w)));
}
