import { describe, expect, it } from 'vitest';
import { findSchemaBlocks, parseTemplate, renderTemplate, type ParsedTemplate } from './engine';

function parsed(body: string): ParsedTemplate {
  const result = parseTemplate(body);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function render(body: string, context: Record<string, unknown> = {}): string {
  const result = renderTemplate(parsed(body), context);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const SCHEMA = `[
  { "source": "custom", "title": "Акт", "fields": [
    { "key": "items", "type": "array", "items": [{ "key": "name", "type": "string", "default": {"x":{"y":1}} }] }
  ] }
]`;

describe('template engine', () => {
  it('escapes output values', () => {
    expect(
      render('<p>{{ custom.note }}</p>', { custom: { note: '<script>alert(1)</script>' } }),
    ).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });

  it('keeps the template markup itself unescaped', () => {
    expect(render('<b>{{ vehicle.vin }}</b>', { vehicle: { vin: 'VIN1' } })).toBe('<b>VIN1</b>');
  });

  it('renders the schema block as nothing and keeps the rest of the template', () => {
    const body = `<h1>Акт</h1>{% schema %}${SCHEMA}{% endschema %}{% for row in custom.items %}<i>{{ row.name }}</i>{% endfor %}`;
    expect(render(body, { custom: { items: [{ name: 'Аптечка' }, { name: 'Турнікет' }] } })).toBe(
      '<h1>Акт</h1><i>Аптечка</i><i>Турнікет</i>',
    );
  });

  it('returns the raw schema source, including nested JSON braces', () => {
    const blocks = findSchemaBlocks(parsed(`<p></p>{% schema %}${SCHEMA}{% endschema %}`));
    expect(blocks.map((b) => b.source)).toEqual([SCHEMA]);
    expect(JSON.parse(blocks[0]!.source)).toHaveLength(1);
  });

  it('returns where the schema source starts in the template', () => {
    const [block] = findSchemaBlocks(parsed('<p>\n  {% schema %}[]{% endschema %}'));
    expect(block).toMatchObject({ line: 2, col: 15, nested: false });
  });

  it('finds every schema block, marking those inside other tags as nested', () => {
    const body =
      '{% schema %}[]{% endschema %}{% if a %}{% for r in b %}{% schema %}[1]{% endschema %}{% endfor %}{% endif %}';
    expect(findSchemaBlocks(parsed(body)).map((b) => [b.source, b.nested])).toEqual([
      ['[]', false],
      ['[1]', true],
    ]);
    expect(findSchemaBlocks(parsed('<p>no schema</p>'))).toEqual([]);
  });

  it('returns syntax errors with a position instead of throwing', () => {
    const result = parseTemplate('<p>\n{% if %}</p>');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toMatch(/invalid value expression/);
      expect(result.error.line).toBe(2);
    }
  });

  it('reports an unclosed schema block as an error', () => {
    const result = parseTemplate('{% schema %}[]');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(/not closed/);
  });

  it('rejects unknown filters', () => {
    expect(parseTemplate('{{ custom.a | nope }}').ok).toBe(false);
  });

  it('cannot include other templates', () => {
    const result = renderTemplate(parsed("{% include 'secret' %}"), {});
    expect(result.ok).toBe(false);
  });

  it('stops a runaway loop instead of freezing', () => {
    const result = renderTemplate(parsed('{% for i in (1..100000000) %}x{% endfor %}'), {});
    expect(result.ok).toBe(false);
  });
});
