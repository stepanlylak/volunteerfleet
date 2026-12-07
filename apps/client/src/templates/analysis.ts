import { IncludeTag, LayoutTag, RenderTag, type Template, type Variable } from 'liquidjs';
import { liquid, type ParsedTemplate } from './engine';
import type { SchemaField, SchemaSource, TemplateSchema } from './schema';

export interface BodyIssue {
  level: 'error' | 'warning';
  message: string;
  // e.g. `custom.items[].name`
  path: string;
  line?: number;
  col?: number;
}

type Segment = string | number;

interface Occurrence {
  segments: (Segment | Variable)[];
  offset: number;
  line: number;
  col: number;
}

interface LoopScope {
  variable: string;
  // Offset of the collection expression; null for ranges such as (1..3).
  collectionOffset: number | null;
  bodyBegin: number;
  bodyEnd: number;
}

interface LoopNode {
  variable: string;
  collection: { begin: number; props?: unknown };
  templates: Template[];
}

const SOURCES: readonly SchemaSource[] = ['vehicle', 'custom'];
const ROW = '[]';
const ROW_ACCESSORS = new Set(['first', 'last']);
const SIZE = 'size';

function isLoopNode(node: Template): node is Template & LoopNode {
  const candidate = node as Partial<LoopNode> & { name?: string };
  return (
    (candidate.name === 'for' || candidate.name === 'tablerow') &&
    typeof candidate.variable === 'string' &&
    Array.isArray(candidate.templates)
  );
}

function childrenSync(node: Template): Template[] {
  if (!node.children) return [];
  const iterator = node.children(false, true);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

// A tag token covers only its opening tag, so the end of a block is the end of its last descendant.
function subtreeEnd(node: Template): number {
  return childrenSync(node).reduce(
    (end, child) => Math.max(end, subtreeEnd(child)),
    node.token.end,
  );
}

function collectBodyDetails(nodes: Template[], scopes: LoopScope[], issues: BodyIssue[]): void {
  for (const node of nodes) {
    if (
      node instanceof IncludeTag ||
      node instanceof RenderTag ||
      (node instanceof LayoutTag && node.file !== undefined)
    ) {
      const [line, col] = node.token.getPosition();
      issues.push({
        level: 'error',
        message: `Тег «${node.name}» підключає окремий шаблон. Такі підключення не підтримуються.`,
        path: node.name,
        line,
        col,
      });
    }
    if (isLoopNode(node)) {
      const body = node.templates;
      scopes.push({
        variable: node.variable,
        collectionOffset: 'props' in node.collection ? node.collection.begin : null,
        bodyBegin: body[0]?.token.begin ?? node.token.end,
        bodyEnd: body.length > 0 ? Math.max(...body.map(subtreeEnd)) : node.token.end,
      });
    }
    collectBodyDetails(childrenSync(node), scopes, issues);
  }
}

function lineStarts(input: string): number[] {
  const starts = [0];
  for (let i = 0; i < input.length; i++) if (input[i] === '\n') starts.push(i + 1);
  return starts;
}

function formatPath(source: string, segments: Segment[]): string {
  return segments.reduce<string>(
    (path, segment) => (segment === ROW ? `${path}[]` : `${path}.${segment}`),
    source,
  );
}

class BodyAnalyzer {
  private readonly issues: BodyIssue[] = [];
  private readonly reported = new Set<string>();
  private readonly fields = new Map<SchemaSource, Map<string, SchemaField>>();
  private readonly used = new Set<string>();
  private readonly uncheckable = new Set<SchemaSource>();
  private readonly byOffset = new Map<number, Occurrence>();
  private readonly collectionOffsets: Set<number>;

  constructor(
    private readonly occurrences: Occurrence[],
    private readonly scopes: LoopScope[],
    private readonly globals: Set<string>,
    schema: TemplateSchema,
  ) {
    for (const source of SOURCES) this.fields.set(source, new Map());
    for (const section of schema.sections) {
      for (const field of section.fields) this.fields.get(section.source)!.set(field.key, field);
    }
    for (const occurrence of occurrences) this.byOffset.set(occurrence.offset, occurrence);
    this.collectionOffsets = new Set(
      scopes.flatMap((scope) => (scope.collectionOffset === null ? [] : [scope.collectionOffset])),
    );
  }

  run(knownVehicleKeys: readonly string[]): BodyIssue[] {
    for (const occurrence of this.occurrences) this.check(occurrence);
    this.checkVehicleKeys(knownVehicleKeys);
    this.checkUnused();
    return this.issues;
  }

  private report(issue: BodyIssue): void {
    const id = `${issue.level}|${issue.message}`;
    if (this.reported.has(id)) return;
    this.reported.add(id);
    this.issues.push(issue);
  }

  // Maps a variable occurrence to `[source, ...segments]`, following loop variables to their
  // collection. Returns null for locals that cannot be traced (assign, capture, ranges, forloop).
  private resolve(occurrence: Occurrence, depth = 0): (Segment | Variable)[] | null {
    const [root, ...rest] = occurrence.segments;
    if (root === 'vehicle' || root === 'custom') return occurrence.segments;
    if (typeof root !== 'string' || depth > 20) return null;

    const scope = this.innermostScope(root, occurrence.offset);
    if (!scope) {
      if (this.globals.has(root)) {
        this.report({
          level: 'warning',
          message: `Невідома змінна «${root}»: у шаблоні доступні лише vehicle і custom`,
          path: root,
          line: occurrence.line,
          col: occurrence.col,
        });
      }
      return null;
    }
    if (scope.collectionOffset === null) return null;
    const collection = this.byOffset.get(scope.collectionOffset);
    if (!collection) return null;
    const base = this.resolve(collection, depth + 1);
    return base ? [...base, ROW, ...rest] : null;
  }

  private innermostScope(variable: string, offset: number): LoopScope | undefined {
    let found: LoopScope | undefined;
    for (const scope of this.scopes) {
      if (scope.variable !== variable || offset < scope.bodyBegin || offset >= scope.bodyEnd) {
        continue;
      }
      if (!found || scope.bodyBegin >= found.bodyBegin) found = scope;
    }
    return found;
  }

  private check(occurrence: Occurrence): void {
    const base = this.resolve(occurrence);
    if (!base) return;
    // A loop collection is checked as its rows, so looping over a scalar is reported.
    const resolved = this.collectionOffsets.has(occurrence.offset) ? [...base, ROW] : base;
    const [source, ...segments] = resolved as [SchemaSource, ...(Segment | Variable)[]];
    const at = { line: occurrence.line, col: occurrence.col };

    const dynamicIndex = segments.findIndex((s) => typeof s !== 'string' && typeof s !== 'number');
    if (dynamicIndex !== -1 || segments.length === 0) {
      const known = segments.slice(0, dynamicIndex === -1 ? 0 : dynamicIndex) as Segment[];
      this.uncheckable.add(source);
      this.report({
        level: 'warning',
        message: `Неможливо перевірити ${formatPath(source, known)}${segments.length === 0 ? '' : '[…]'}: доступ не за іменем поля`,
        path: formatPath(source, known),
        ...at,
      });
      return;
    }

    const [key, ...rest] = segments as Segment[];
    const field = this.fields.get(source)!.get(String(key));
    if (!field) {
      this.report({
        level: 'error',
        message: `${formatPath(source, [key!])} не оголошено в схемі (секція ${source})`,
        path: formatPath(source, [key!]),
        ...at,
      });
      return;
    }
    this.used.add(formatPath(source, [field.key]));
    this.checkRest(source, field, rest, at);
  }

  private checkRest(
    source: SchemaSource,
    field: SchemaField,
    rest: Segment[],
    at: { line: number; col: number },
  ): void {
    const fieldPath = formatPath(source, [field.key]);
    const [next, ...tail] = rest;
    if (next === undefined || (next === SIZE && tail.length === 0)) return;

    if (field.type !== 'array') {
      this.report({
        level: 'error',
        message:
          next === ROW
            ? `${fieldPath} не є масивом: по ньому не можна пройти циклом`
            : `У поля ${fieldPath} немає властивості «${next}»`,
        path: formatPath(source, [field.key, next]),
        ...at,
      });
      return;
    }

    if (next !== ROW && typeof next !== 'number' && !ROW_ACCESSORS.has(next)) {
      this.report({
        level: 'error',
        message: `У репітера ${fieldPath} немає властивості «${next}»`,
        path: formatPath(source, [field.key, next]),
        ...at,
      });
      return;
    }

    const [itemKey, ...afterItem] = tail;
    if (itemKey === undefined) return;
    const itemPath = formatPath(source, [field.key, ROW, itemKey]);
    const item = field.items?.find((candidate) => candidate.key === String(itemKey));
    if (!item) {
      this.report({
        level: 'error',
        message: `${itemPath} не оголошено в схемі: у рядку репітера ${fieldPath} немає такого поля`,
        path: itemPath,
        ...at,
      });
      return;
    }
    this.used.add(itemPath);
    if (afterItem.length === 0 || (afterItem[0] === SIZE && afterItem.length === 1)) return;
    this.report({
      level: 'error',
      message: `У поля ${itemPath} немає властивості «${afterItem[0]}»`,
      path: `${itemPath}.${afterItem[0]}`,
      ...at,
    });
  }

  private checkVehicleKeys(knownVehicleKeys: readonly string[]): void {
    const known = new Set(knownVehicleKeys);
    for (const key of this.fields.get('vehicle')!.keys()) {
      if (known.has(key)) continue;
      this.report({
        level: 'error',
        message: `vehicle.${key}: такого поля немає в даних авто`,
        path: `vehicle.${key}`,
      });
    }
  }

  private checkUnused(): void {
    for (const [source, fields] of this.fields) {
      if (this.uncheckable.has(source)) continue;
      for (const field of fields.values()) {
        const path = formatPath(source, [field.key]);
        if (!this.used.has(path)) {
          this.report({
            level: 'warning',
            message: `${path} оголошено в схемі, але не використано в шаблоні`,
            path,
          });
          continue;
        }
        for (const item of field.items ?? []) {
          const itemPath = formatPath(source, [field.key, ROW, item.key]);
          if (this.used.has(itemPath)) continue;
          this.report({
            level: 'warning',
            message: `${itemPath} оголошено в схемі, але не використано в шаблоні`,
            path: itemPath,
          });
        }
      }
    }
  }
}

// Static check of the body against the schema: no render, works on the parsed tree.
export function analyzeTemplateBody(
  parsed: ParsedTemplate,
  schema: TemplateSchema,
  knownVehicleKeys: readonly string[],
): BodyIssue[] {
  const input = parsed[0]?.token.input ?? '';
  const starts = lineStarts(input);
  const analysis = liquid.analyzeSync(parsed, { partials: false });

  const occurrences: Occurrence[] = [];
  for (const variables of Object.values(analysis.variables)) {
    for (const variable of variables) {
      const { row, col } = variable.location;
      occurrences.push({
        segments: variable.segments,
        offset: (starts[row - 1] ?? 0) + col - 1,
        line: row,
        col,
      });
    }
  }
  occurrences.sort((a, b) => a.offset - b.offset);

  const scopes: LoopScope[] = [];
  const issues: BodyIssue[] = [];
  collectBodyDetails(parsed, scopes, issues);

  const fieldIssues = new BodyAnalyzer(
    occurrences,
    scopes,
    new Set(Object.keys(analysis.globals)),
    schema,
  ).run(knownVehicleKeys);
  return [...issues, ...fieldIssues];
}
