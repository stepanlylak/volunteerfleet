import { findSchemaBlocks, type ParsedTemplate, type SchemaBlock } from './engine';

export type SchemaSource = 'vehicle' | 'custom';
export type SchemaFieldType = 'string' | 'integer' | 'number' | 'boolean' | 'array';

export interface SchemaField {
  key: string;
  type: SchemaFieldType;
  title?: string;
  description?: string;
  default?: unknown;
  format?: 'date';
  enum?: string[];
  widget?: 'textarea';
  // Repeater row fields; only for `array`.
  items?: SchemaField[];
}

export interface SchemaSection {
  source: SchemaSource;
  title?: string;
  fields: SchemaField[];
}

export interface TemplateSchema {
  sections: SchemaSection[];
}

export interface SchemaIssue {
  message: string;
  sectionIndex?: number;
  fieldKey?: string;
  itemKey?: string;
  line?: number;
  col?: number;
}

export interface TemplateSchemaResult {
  schema: TemplateSchema;
  errors: SchemaIssue[];
  warnings: SchemaIssue[];
}

export const TODAY_DEFAULT = 'today';

const SOURCES: readonly SchemaSource[] = ['vehicle', 'custom'];
const TYPES: readonly SchemaFieldType[] = ['string', 'integer', 'number', 'boolean', 'array'];
const KEY_PATTERN = /^[a-z][a-z0-9_]*$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SECTION_KEYWORDS = new Set(['source', 'title', 'fields']);
const FIELD_KEYWORDS = new Set([
  'key',
  'type',
  'title',
  'description',
  'default',
  'format',
  'enum',
  'x-widget',
  'items',
]);

interface FieldLocation {
  sectionIndex: number;
  sectionTitle?: string;
  fieldKey?: string;
  itemKey?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeLocation(location: FieldLocation): string {
  const section = location.sectionTitle
    ? `Секція ${location.sectionIndex + 1} («${location.sectionTitle}»)`
    : `Секція ${location.sectionIndex + 1}`;
  if (location.fieldKey === undefined) return section;
  const field = `${section}, поле «${location.fieldKey}»`;
  return location.itemKey === undefined ? field : `${field}, поле рядка «${location.itemKey}»`;
}

class SchemaChecker {
  readonly errors: SchemaIssue[] = [];
  readonly warnings: SchemaIssue[] = [];

  error(location: FieldLocation, text: string): void {
    this.errors.push(this.issue(location, text));
  }

  warn(location: FieldLocation, text: string): void {
    this.warnings.push(this.issue(location, text));
  }

  private issue(location: FieldLocation, text: string): SchemaIssue {
    return {
      message: `${describeLocation(location)}: ${text}`,
      sectionIndex: location.sectionIndex,
      ...(location.fieldKey !== undefined ? { fieldKey: location.fieldKey } : {}),
      ...(location.itemKey !== undefined ? { itemKey: location.itemKey } : {}),
    };
  }

  sections(raw: unknown): SchemaSection[] {
    if (!Array.isArray(raw)) {
      this.errors.push({
        message: 'Схема має бути масивом секцій: [ { "source": …, "fields": [ … ] } ]',
      });
      return [];
    }
    const keysBySource = new Map<SchemaSource, Set<string>>(SOURCES.map((s) => [s, new Set()]));
    const sections: SchemaSection[] = [];
    raw.forEach((rawSection, sectionIndex) => {
      const section = this.section(rawSection, sectionIndex, keysBySource);
      if (section) sections.push(section);
    });
    return sections;
  }

  private section(
    raw: unknown,
    sectionIndex: number,
    keysBySource: Map<SchemaSource, Set<string>>,
  ): SchemaSection | null {
    const base: FieldLocation = { sectionIndex };
    if (!isRecord(raw)) {
      this.error(base, 'секція має бути об’єктом');
      return null;
    }
    const title = typeof raw.title === 'string' ? raw.title : undefined;
    const location: FieldLocation = { sectionIndex, sectionTitle: title };
    if (raw.title !== undefined && title === undefined)
      this.error(location, 'title має бути рядком');
    for (const keyword of Object.keys(raw)) {
      if (!SECTION_KEYWORDS.has(keyword)) {
        this.warn(location, `невідоме ключове слово «${keyword}» ігнорується`);
      }
    }
    if (!SOURCES.includes(raw.source as SchemaSource)) {
      this.error(
        location,
        `source має бути «vehicle» або «custom», а не ${JSON.stringify(raw.source)}`,
      );
      return null;
    }
    const source = raw.source as SchemaSource;
    if (!Array.isArray(raw.fields)) {
      this.error(location, 'fields має бути масивом полів');
      return null;
    }
    const keys = keysBySource.get(source)!;
    const fields = this.fieldList(raw.fields, location, source, keys, false);
    return { source, ...(title !== undefined ? { title } : {}), fields };
  }

  private fieldList(
    raw: unknown[],
    location: FieldLocation,
    source: SchemaSource,
    keys: Set<string>,
    inRepeater: boolean,
  ): SchemaField[] {
    const fields: SchemaField[] = [];
    for (const rawField of raw) {
      const field = this.field(rawField, location, source, keys, inRepeater);
      if (field) fields.push(field);
    }
    return fields;
  }

  private field(
    raw: unknown,
    parent: FieldLocation,
    source: SchemaSource,
    keys: Set<string>,
    inRepeater: boolean,
  ): SchemaField | null {
    if (!isRecord(raw)) {
      this.error(parent, 'поле має бути об’єктом');
      return null;
    }
    const rawKey = typeof raw.key === 'string' ? raw.key : undefined;
    const location: FieldLocation = inRepeater
      ? { ...parent, itemKey: rawKey ?? '?' }
      : { ...parent, fieldKey: rawKey ?? '?' };

    if (rawKey === undefined) {
      this.error(location, 'немає key');
      return null;
    }
    if (!KEY_PATTERN.test(rawKey)) {
      this.error(
        location,
        'key має починатися з малої латинської літери й містити лише a–z, 0–9 і _',
      );
      return null;
    }
    if (keys.has(rawKey)) {
      this.error(
        location,
        inRepeater
          ? 'key повторюється в цьому репітері'
          : `key вже оголошено в іншому полі джерела «${source}»`,
      );
      return null;
    }
    keys.add(rawKey);

    for (const keyword of Object.keys(raw)) {
      if (!FIELD_KEYWORDS.has(keyword)) {
        this.warn(location, `невідоме ключове слово «${keyword}» ігнорується`);
      }
    }

    if (!TYPES.includes(raw.type as SchemaFieldType)) {
      this.error(
        location,
        `невідомий type ${JSON.stringify(raw.type)}; дозволені: ${TYPES.join(', ')}`,
      );
      return null;
    }
    const type = raw.type as SchemaFieldType;
    const field: SchemaField = { key: rawKey, type };
    let valid = true;
    const fail = (text: string) => {
      this.error(location, text);
      valid = false;
    };

    for (const textKeyword of ['title', 'description'] as const) {
      const value = raw[textKeyword];
      if (value === undefined) continue;
      if (typeof value === 'string') field[textKeyword] = value;
      else fail(`${textKeyword} має бути рядком`);
    }

    if (raw.format !== undefined) {
      if (type !== 'string') fail('format дозволений лише для type: string');
      else if (raw.format !== 'date')
        fail(`невідомий format ${JSON.stringify(raw.format)}; дозволений: date`);
      else field.format = 'date';
    }
    if (raw['x-widget'] !== undefined) {
      if (type !== 'string') fail('x-widget дозволений лише для type: string');
      else if (raw['x-widget'] !== 'textarea') {
        fail(`невідомий x-widget ${JSON.stringify(raw['x-widget'])}; дозволений: textarea`);
      } else field.widget = 'textarea';
    }
    if (raw.enum !== undefined) {
      const values = raw.enum;
      if (type !== 'string') fail('enum дозволений лише для type: string');
      else if (
        !Array.isArray(values) ||
        values.length === 0 ||
        !values.every((v) => typeof v === 'string')
      ) {
        fail('enum має бути непорожнім масивом рядків');
      } else if (new Set(values).size !== values.length) {
        fail('значення enum повторюються');
      } else field.enum = values as string[];
    }
    if ([field.format, field.widget, field.enum].filter((v) => v !== undefined).length > 1) {
      fail('format, x-widget і enum не поєднуються в одному полі');
    }

    if (type === 'array') {
      if (source === 'vehicle') fail('type: array дозволений лише в секціях custom');
      else if (inRepeater) fail('вкладені репітери (array всередині array) не підтримуються');
      else if (!Array.isArray(raw.items) || raw.items.length === 0) {
        fail('array має містити items — непорожній масив полів рядка');
      } else {
        const itemKeys = new Set<string>();
        field.items = this.fieldList(raw.items, location, source, itemKeys, true);
      }
    } else if (raw.items !== undefined) {
      fail('items дозволений лише для type: array');
    }

    if (raw.default !== undefined) {
      if (source === 'vehicle') {
        this.warn(location, 'default ігнорується: значення береться з даних авто');
      } else {
        const problem = this.defaultProblem(raw.default, field);
        if (problem) fail(problem);
        else field.default = raw.default;
      }
    }

    return valid ? field : null;
  }

  private defaultProblem(value: unknown, field: SchemaField): string | null {
    if (value === TODAY_DEFAULT) {
      return field.format === 'date' ? null : 'default: "today" дозволений лише для format: date';
    }
    switch (field.type) {
      case 'array':
        return 'default не підтримується для type: array';
      case 'boolean':
        return typeof value === 'boolean' ? null : 'default має бути true або false';
      case 'integer':
        return Number.isInteger(value) ? null : 'default має бути цілим числом';
      case 'number':
        return typeof value === 'number' && Number.isFinite(value)
          ? null
          : 'default має бути числом';
      case 'string':
        if (typeof value !== 'string') return 'default має бути рядком';
        if (field.format === 'date' && !ISO_DATE_PATTERN.test(value)) {
          return 'default для дати — "today" або дата у форматі РРРР-ММ-ДД';
        }
        if (field.enum && !field.enum.includes(value))
          return 'default має бути одним зі значень enum';
        return null;
    }
  }
}

function jsonErrorPosition(error: unknown, block: SchemaBlock): { line: number; col: number } {
  const message = error instanceof Error ? error.message : '';
  const lineCol = /line (\d+) column (\d+)/i.exec(message);
  let line: number;
  let col: number;
  if (lineCol) {
    line = Number(lineCol[1]);
    col = Number(lineCol[2]);
  } else {
    const position = /position (\d+)/i.exec(message);
    if (!position) return { line: block.line, col: block.col };
    const before = block.source.slice(0, Number(position[1]));
    const lines = before.split('\n');
    line = lines.length;
    col = lines[lines.length - 1]!.length + 1;
  }
  return line === 1
    ? { line: block.line, col: block.col + col - 1 }
    : { line: block.line + line - 1, col };
}

export function parseTemplateSchema(parsed: ParsedTemplate): TemplateSchemaResult {
  const empty: TemplateSchema = { sections: [] };
  const blocks = findSchemaBlocks(parsed);
  if (blocks.length === 0) return { schema: empty, errors: [], warnings: [] };

  const [block] = blocks as [SchemaBlock, ...SchemaBlock[]];
  if (blocks.length > 1) {
    return {
      schema: empty,
      errors: blocks.slice(1).map((extra) => ({
        message: 'У шаблоні може бути лише один блок {% schema %}',
        line: extra.line,
        col: extra.col,
      })),
      warnings: [],
    };
  }
  if (block.nested) {
    return {
      schema: empty,
      errors: [
        {
          message:
            'Блок {% schema %} має стояти на верхньому рівні шаблону, а не всередині if / for',
          line: block.line,
          col: block.col,
        },
      ],
      warnings: [],
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(block.source);
  } catch (error) {
    const position = jsonErrorPosition(error, block);
    const detail = error instanceof Error ? error.message : String(error);
    return {
      schema: empty,
      errors: [
        {
          message: `Схема — некоректний JSON у рядку ${position.line}, колонці ${position.col} (${detail})`,
          ...position,
        },
      ],
      warnings: [],
    };
  }

  const checker = new SchemaChecker();
  const sections = checker.sections(raw);
  return { schema: { sections }, errors: checker.errors, warnings: checker.warnings };
}
