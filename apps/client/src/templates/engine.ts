import {
  Liquid,
  LiquidError,
  Tag,
  TypeGuards,
  type Parser,
  type TagToken,
  type Template,
  type TopLevelToken,
} from 'liquidjs';

export interface TemplateError {
  message: string;
  line?: number;
  col?: number;
}

export type TemplateResult<T> = { ok: true; value: T } | { ok: false; error: TemplateError };

export type ParsedTemplate = Template[];

const SCHEMA_TAG = 'schema';
const FILE_NAME_TAG = 'filename';

// {% schema %}…{% endschema %}: the content is kept raw for the schema parser and renders as nothing.
export class SchemaTag extends Tag {
  readonly source: string;
  // 1-based position in the template where `source` starts.
  readonly line: number;
  readonly col: number;

  constructor(tagToken: TagToken, remainTokens: TopLevelToken[], liquid: Liquid) {
    super(tagToken, remainTokens, liquid);
    let [line = 1, col = 1] = tagToken.getPosition();
    for (const char of tagToken.getText()) {
      if (char === '\n') {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
    this.line = line;
    this.col = col;
    const parts: string[] = [];
    while (remainTokens.length) {
      const token = remainTokens.shift()!;
      if (TypeGuards.isTagToken(token) && token.name === `end${SCHEMA_TAG}`) {
        this.source = parts.join('');
        return;
      }
      parts.push(token.getText());
    }
    throw new Error(`tag ${tagToken.getText()} not closed`);
  }

  render(): string {
    return '';
  }
}

// {% filename %}…{% endfilename %}: the document name, rendered on its own; renders as nothing in the body.
// The content is parsed as Liquid, so the body checks see the fields it uses.
export class FileNameTag extends Tag {
  readonly templates: Template[] = [];
  readonly line: number;
  readonly col: number;

  constructor(tagToken: TagToken, remainTokens: TopLevelToken[], liquid: Liquid, parser: Parser) {
    super(tagToken, remainTokens, liquid);
    [this.line = 1, this.col = 1] = tagToken.getPosition();
    while (remainTokens.length) {
      const token = remainTokens.shift()!;
      if (TypeGuards.isTagToken(token) && token.name === `end${FILE_NAME_TAG}`) return;
      this.templates.push(parser.parseToken(token, remainTokens));
    }
    throw new Error(`tag ${tagToken.getText()} not closed`);
  }

  render(): string {
    return '';
  }

  // LiquidJS walks children through a generator; there is nothing to load, so it never yields.
  // eslint-disable-next-line require-yield
  *children(): Generator<unknown, Template[]> {
    return this.templates;
  }
}

export const liquid = new Liquid({
  outputEscape: 'escape',
  strictFilters: true,
  // In-memory, always empty: include / render / layout cannot reach the file system or the network.
  templates: {},
  // Keeps a heavy template from freezing the live preview.
  renderLimit: 1000,
  memoryLimit: 64 * 1024 * 1024,
});
liquid.registerTag(SCHEMA_TAG, SchemaTag);
liquid.registerTag(FILE_NAME_TAG, FileNameTag);

function toTemplateError(error: unknown): TemplateError {
  if (error instanceof LiquidError) {
    const [line, col] = error.token?.getPosition() ?? [];
    return { message: error.message, line, col };
  }
  return { message: error instanceof Error ? error.message : String(error) };
}

export function parseTemplate(body: string): TemplateResult<ParsedTemplate> {
  try {
    return { ok: true, value: liquid.parse(body) };
  } catch (error) {
    return { ok: false, error: toTemplateError(error) };
  }
}

export function renderTemplate(
  parsed: ParsedTemplate,
  context: Record<string, unknown>,
): TemplateResult<string> {
  try {
    return { ok: true, value: liquid.renderSync(parsed, context) as string };
  } catch (error) {
    return { ok: false, error: toTemplateError(error) };
  }
}

export interface SchemaBlock {
  source: string;
  line: number;
  col: number;
  // Inside another tag ({% if %}, {% for %}, …) rather than at the top level.
  nested: boolean;
}

// Every {% schema %} block of the template, in document order, including nested ones.
export function findSchemaBlocks(parsed: ParsedTemplate): SchemaBlock[] {
  const blocks: SchemaBlock[] = [];
  const walk = (nodes: Template[], nested: boolean) => {
    for (const node of nodes) {
      if (node instanceof SchemaTag) {
        blocks.push({ source: node.source, line: node.line, col: node.col, nested });
        continue;
      }
      if (node.children) walk(childrenSync(node), true);
    }
  };
  walk(parsed, false);
  return blocks;
}

function childrenSync(node: Template): Template[] {
  const iterator = node.children!(false, true);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}
