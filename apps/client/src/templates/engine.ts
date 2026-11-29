import {
  Liquid,
  LiquidError,
  Tag,
  TypeGuards,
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

// {% schema %}…{% endschema %}: the content is kept raw for the schema parser and renders as nothing.
export class SchemaTag extends Tag {
  readonly source: string;

  constructor(tagToken: TagToken, remainTokens: TopLevelToken[], liquid: Liquid) {
    super(tagToken, remainTokens, liquid);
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

// Raw contents of every top-level {% schema %} block, in document order.
export function findSchemaSources(parsed: ParsedTemplate): string[] {
  return parsed
    .filter((node): node is SchemaTag => node instanceof SchemaTag)
    .map((node) => node.source);
}
