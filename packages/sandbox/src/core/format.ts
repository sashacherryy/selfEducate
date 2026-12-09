/** Компактне читабельне представлення значення для повідомлень про помилки і console.log. */
export function show(value: unknown, depth = 0, seen = new WeakSet<object>()): string {
  if (typeof value === 'string') return depth === 0 ? JSON.stringify(value) : JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'symbol') return value.toString();
  if (typeof value === 'function') return value.name ? `[Function ${value.name}]` : '[Function]';
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (value instanceof Date) return `Date(${Number.isNaN(value.getTime()) ? 'Invalid' : value.toISOString()})`;
  if (value instanceof RegExp) return value.toString();
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[Circular]';
  if (depth > 4) return Array.isArray(value) ? '[…]' : '{…}';
  seen.add(value);
  try {
    if (isDomNode(value)) return describeNode(value);
    if (Array.isArray(value)) {
      const items = value.slice(0, 30).map((v) => show(v, depth + 1, seen));
      if (value.length > 30) items.push(`… ще ${value.length - 30}`);
      return `[${items.join(', ')}]`;
    }
    if (value instanceof Map) {
      return `Map(${value.size}) {${[...value].slice(0, 20).map(([k, v]) => `${show(k, depth + 1, seen)} => ${show(v, depth + 1, seen)}`).join(', ')}}`;
    }
    if (value instanceof Set) return `Set(${value.size}) {${[...value].slice(0, 20).map((v) => show(v, depth + 1, seen)).join(', ')}}`;
    if (value instanceof Promise) return 'Promise {…}';
    const ctor = (value as object).constructor;
    const prefix = ctor && ctor !== Object && ctor.name ? `${ctor.name} ` : '';
    const entries = Object.entries(value as Record<string, unknown>);
    const body = entries.slice(0, 30).map(([k, v]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${show(v, depth + 1, seen)}`);
    if (entries.length > 30) body.push(`… ще ${entries.length - 30}`);
    return `${prefix}{${body.length ? ` ${body.join(', ')} ` : ''}}`;
  } finally {
    seen.delete(value);
  }
}

function isDomNode(value: object): value is { nodeType: number; nodeName: string; textContent: string | null } {
  return typeof (value as { nodeType?: unknown }).nodeType === 'number' && typeof (value as { nodeName?: unknown }).nodeName === 'string';
}

function describeNode(node: { nodeType: number; nodeName: string; textContent: string | null }): string {
  const html = (node as { outerHTML?: string }).outerHTML;
  if (html) return html.length > 200 ? `${html.slice(0, 200)}…` : html;
  return `<${node.nodeName.toLowerCase()}>`;
}

export function formatLog(args: unknown[]): string {
  return args.map((a) => (typeof a === 'string' ? a : show(a))).join(' ');
}
