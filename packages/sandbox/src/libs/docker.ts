/**
 * 'learn:docker' — розбір Dockerfile і docker-compose.yaml для перевірки завдань за правилами.
 * Docker у браузері не запускається, тож перевіряємо те, що й рев'юер: структуру й best practices.
 */
import { parse as parseYaml } from 'yaml';
import { source as solutionSource } from './text.js';

export interface Instruction {
  /** Ключове слово у верхньому регістрі: FROM, RUN, COPY… */
  cmd: string;
  /** Аргументи як рядок (після злиття продовжень рядка). */
  args: string;
  /** Для JSON-форми (["node", "server.js"]) — масив, інакше null. */
  json: string[] | null;
  /** Прапорці на кшталт --from=build, --chown=node:node. */
  flags: Record<string, string>;
  line: number;
}

export interface Stage {
  index: number;
  name: string | null;
  /** Базовий образ (FROM). */
  from: string;
  instructions: Instruction[];
}

export interface Dockerfile {
  instructions: Instruction[];
  stages: Stage[];
  /** Усі інструкції певного типу. */
  all(cmd: string): Instruction[];
  /** Остання інструкція певного типу (наприклад, CMD діє остання). */
  last(cmd: string): Instruction | undefined;
  /** Останній етап — саме він стає фінальним образом. */
  final: Stage;
  stage(name: string): Stage | undefined;
}

export function parseDockerfile(text: string = solutionSource()): Dockerfile {
  const logical: { text: string; line: number }[] = [];
  let buffer = '';
  let startLine = 0;
  text.split(/\r?\n/).forEach((raw, i) => {
    const trimmed = raw.trim();
    if (!buffer && (trimmed === '' || trimmed.startsWith('#'))) return;
    if (buffer && trimmed.startsWith('#')) return;
    if (!buffer) startLine = i + 1;
    if (trimmed.endsWith('\\')) {
      buffer += `${trimmed.slice(0, -1).trim()} `;
    } else {
      buffer += trimmed;
      logical.push({ text: buffer.trim(), line: startLine });
      buffer = '';
    }
  });
  if (buffer.trim()) logical.push({ text: buffer.trim(), line: startLine });

  const instructions: Instruction[] = logical.map(({ text: t, line }) => {
    const m = /^(\S+)\s*(.*)$/s.exec(t)!;
    const cmd = m[1]!.toUpperCase();
    let rest = m[2] ?? '';
    const flags: Record<string, string> = {};
    while (/^--[\w-]+(=\S+)?\s*/.test(rest)) {
      const fm = /^--([\w-]+)(?:=(\S+))?\s*/.exec(rest)!;
      flags[fm[1]!] = fm[2] ?? 'true';
      rest = rest.slice(fm[0].length);
    }
    let json: string[] | null = null;
    if (rest.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(rest.trim());
        if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string')) json = parsed;
      } catch {
        json = null;
      }
    }
    return { cmd, args: rest.trim(), json, flags, line };
  });

  const stages: Stage[] = [];
  for (const ins of instructions) {
    if (ins.cmd === 'FROM') {
      const fm = /^(\S+)(?:\s+AS\s+(\S+))?/i.exec(ins.args);
      stages.push({ index: stages.length, name: fm?.[2] ?? null, from: fm?.[1] ?? ins.args, instructions: [ins] });
    } else if (stages.length) {
      stages.at(-1)!.instructions.push(ins);
    }
  }
  if (!stages.length) throw new Error('У Dockerfile немає інструкції FROM — з неї має починатися кожен образ');

  return {
    instructions,
    stages,
    all: (cmd) => instructions.filter((i) => i.cmd === cmd.toUpperCase()),
    last: (cmd) => instructions.filter((i) => i.cmd === cmd.toUpperCase()).at(-1),
    final: stages.at(-1)!,
    stage: (name) => stages.find((s) => s.name === name),
  };
}

export interface ComposeService {
  image?: string;
  build?: string | { context?: string; dockerfile?: string; target?: string };
  ports?: (string | number)[];
  environment?: Record<string, string> | string[];
  env_file?: string | string[];
  depends_on?: string[] | Record<string, { condition?: string }>;
  volumes?: (string | Record<string, unknown>)[];
  networks?: string[] | Record<string, unknown>;
  healthcheck?: { test?: string | string[]; interval?: string; timeout?: string; retries?: number; start_period?: string };
  restart?: string;
  command?: string | string[];
  [key: string]: unknown;
}

export interface Compose {
  services: Record<string, ComposeService>;
  volumes?: Record<string, unknown>;
  networks?: Record<string, unknown>;
  [key: string]: unknown;
}

export function parseCompose(text: string = solutionSource()): Compose {
  const doc = parseYaml(text) as Compose | null;
  if (!doc || typeof doc !== 'object') throw new Error('compose-файл порожній або це не YAML-обʼєкт');
  if (!doc.services || typeof doc.services !== 'object') throw new Error('У compose-файлі немає секції services');
  return doc;
}

/** Змінні оточення сервісу як обʼєкт, незалежно від форми запису (map чи список KEY=VALUE). */
export function envOf(service: ComposeService): Record<string, string> {
  const env = service.environment;
  if (!env) return {};
  if (Array.isArray(env)) {
    return Object.fromEntries(env.map((e) => {
      const i = e.indexOf('=');
      return i === -1 ? [e, ''] : [e.slice(0, i), e.slice(i + 1)];
    }));
  }
  return Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)]));
}

/** Залежності сервісу (depends_on) як мапа імені → умова. */
export function dependsOn(service: ComposeService): Record<string, string> {
  const d = service.depends_on;
  if (!d) return {};
  if (Array.isArray(d)) return Object.fromEntries(d.map((n) => [n, 'service_started']));
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v?.condition ?? 'service_started']));
}
