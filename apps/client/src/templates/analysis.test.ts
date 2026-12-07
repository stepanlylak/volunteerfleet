import { describe, expect, it } from 'vitest';
import { analyzeTemplateBody, type BodyIssue } from './analysis';
import { parseTemplate } from './engine';
import { parseTemplateSchema } from './schema';
import { TEMPLATE_VEHICLE_KEYS } from './vehicle-keys';

const SCHEMA = [
  {
    source: 'vehicle',
    fields: [
      { key: 'brand', type: 'string' },
      { key: 'vin', type: 'string' },
    ],
  },
  {
    source: 'custom',
    fields: [
      { key: 'act_number', type: 'string' },
      {
        key: 'items',
        type: 'array',
        items: [
          { key: 'name', type: 'string' },
          { key: 'qty', type: 'integer' },
        ],
      },
    ],
  },
];

// Uses every declared field, so the only issues are those the test body adds.
const USE_ALL =
  '{{ vehicle.brand }}{{ vehicle.vin }}{{ custom.act_number }}{% for row in custom.items %}{{ row.name }}{{ row.qty }}{% endfor %}';

function analyze(body: string, schema: unknown = SCHEMA, vehicleKeys = TEMPLATE_VEHICLE_KEYS) {
  const template = `{% schema %}${JSON.stringify(schema)}{% endschema %}${body}`;
  const parsed = parseTemplate(template);
  if (!parsed.ok) throw new Error(parsed.error.message);
  const schemaResult = parseTemplateSchema(parsed.value);
  if (schemaResult.errors.length > 0) throw new Error(schemaResult.errors[0]!.message);
  return analyzeTemplateBody(parsed.value, schemaResult.schema, vehicleKeys);
}

const summary = (issues: BodyIssue[]) => issues.map((i) => [i.level, i.path]);

describe('analyzeTemplateBody', () => {
  it('reports nothing for a body that matches the schema', () => {
    expect(analyze(USE_ALL)).toEqual([]);
  });

  it.each(['include', 'render', 'layout'])('reports an unsupported %s with its location', (tag) => {
    const reference = `\n  {% ${tag} 'letterhead' %}`;
    const body = tag === 'layout' ? reference : `{% if true %}${reference}{% endif %}`;
    const issues = analyze(USE_ALL + body);
    expect(issues).toEqual([
      {
        level: 'error',
        path: tag,
        message: `Тег «${tag}» підключає окремий шаблон. Такі підключення не підтримуються.`,
        line: 2,
        col: 3,
      },
    ]);
  });

  it('allows layout none and still checks the body', () => {
    expect(analyze(`{% layout none %}${USE_ALL}`)).toEqual([]);
    expect(summary(analyze(`{% layout none %}${USE_ALL}{{ custom.missing }}`))).toEqual([
      ['error', 'custom.missing'],
    ]);
  });

  it('reports an undeclared custom or vehicle path as an error with its position', () => {
    const issues = analyze(`${USE_ALL}\n{{ custom.act_date }} {{ vehicle.year }}`);
    expect(summary(issues)).toEqual([
      ['error', 'custom.act_date'],
      ['error', 'vehicle.year'],
    ]);
    expect(issues[0]).toMatchObject({
      message: 'custom.act_date не оголошено в схемі (секція custom)',
      line: 2,
      col: 4,
    });
  });

  it('maps loop variables to repeater rows, including inside a nested if', () => {
    const body =
      '{{ vehicle.brand }}{{ vehicle.vin }}{{ custom.act_number }}' +
      '{% for row in custom.items %}{% if row.qty > 1 %}{{ row.name }}{% endif %}{% endfor %}';
    expect(analyze(body)).toEqual([]);
  });

  it('reports a repeater field that does not exist', () => {
    const issues = analyze(`${USE_ALL}{% for r in custom.items %}{{ r.price }}{% endfor %}`);
    expect(issues).toEqual([
      expect.objectContaining({
        level: 'error',
        path: 'custom.items[].price',
        message:
          'custom.items[].price не оголошено в схемі: у рядку репітера custom.items немає такого поля',
      }),
    ]);
  });

  it('keeps loop variables in their scope', () => {
    const body = `${USE_ALL}{% for row in custom.items %}{% endfor %}{{ row.name }}`;
    expect(summary(analyze(body))).toEqual([['warning', 'row']]);
  });

  it('resolves the innermost loop when names are reused', () => {
    const schema = [
      ...SCHEMA,
      {
        source: 'custom',
        fields: [{ key: 'parts', type: 'array', items: [{ key: 'title', type: 'string' }] }],
      },
    ];
    const body = `${USE_ALL}{% for row in custom.parts %}{{ row.title }}{% endfor %}`;
    expect(analyze(body, schema)).toEqual([]);
    expect(
      summary(analyze(`${USE_ALL}{% for row in custom.parts %}{{ row.name }}{% endfor %}`, schema)),
    ).toEqual([
      ['error', 'custom.parts[].name'],
      ['warning', 'custom.parts[].title'],
    ]);
  });

  it('accepts index, first, last and size on repeaters and size on scalars', () => {
    const body = `${USE_ALL}{{ custom.items[0].name }}{{ custom.items.first.qty }}{{ custom.items.last.name }}{{ custom.items.size }}{{ vehicle.vin.size }}`;
    expect(analyze(body)).toEqual([]);
  });

  it('rejects properties that a field does not have', () => {
    const body = `${USE_ALL}{{ vehicle.vin.code }}{{ custom.items.total }}{% for c in custom.act_number %}{% endfor %}`;
    expect(summary(analyze(body))).toEqual([
      ['error', 'vehicle.vin.code'],
      ['error', 'custom.items.total'],
      ['error', 'custom.act_number[]'],
    ]);
  });

  it('counts tags, filters and conditions as uses', () => {
    const body =
      '{% if vehicle.brand %}{{ vehicle.vin | upcase }}{% endif %}{% assign n = custom.act_number %}{{ n }}' +
      '{% for row in custom.items %}{% unless row.qty %}{{ row.name }}{% endunless %}{% endfor %}';
    expect(analyze(body)).toEqual([]);
  });

  it('checks the fields of the file name block like the rest of the body', () => {
    const body =
      '{% filename %}Акт №{{ custom.act_number }} {{ vehicle.vin }} {{ custom.unit }}{% endfilename %}' +
      '{{ vehicle.brand }}{% for row in custom.items %}{{ row.name }}{{ row.qty }}{% endfor %}';
    expect(summary(analyze(body))).toEqual([['error', 'custom.unit']]);
  });

  it('warns about declared but unused fields, including repeater fields', () => {
    expect(
      summary(analyze('{{ vehicle.brand }}{% for r in custom.items %}{{ r.name }}{% endfor %}')),
    ).toEqual([
      ['warning', 'vehicle.vin'],
      ['warning', 'custom.act_number'],
      ['warning', 'custom.items[].qty'],
    ]);
  });

  it('reports a declared vehicle key that the vehicle model does not have', () => {
    const schema = [{ source: 'vehicle', fields: [{ key: 'color', type: 'string' }] }];
    expect(analyze('{{ vehicle.color }}', schema)).toEqual([
      {
        level: 'error',
        message: 'vehicle.color: такого поля немає в даних авто',
        path: 'vehicle.color',
      },
    ]);
  });

  it('warns that dynamic access cannot be checked and skips unused warnings for that source', () => {
    const issues = analyze('{% assign k = "vin" %}{{ vehicle[k] }}{{ custom.act_number }}');
    expect(summary(issues)).toEqual([
      ['warning', 'vehicle'],
      ['warning', 'custom.items'],
    ]);
    expect(issues[0]!.message).toMatch(/^Неможливо перевірити vehicle/);
  });

  it('warns about unknown global variables once per name', () => {
    const issues = analyze(`${USE_ALL}{{ org.name }}{{ org.code }}{{ today }}`);
    expect(summary(issues)).toEqual([
      ['warning', 'org'],
      ['warning', 'today'],
    ]);
    expect(issues[0]!.message).toBe(
      'Невідома змінна «org»: у шаблоні доступні лише vehicle і custom',
    );
  });

  it('ignores range loops and forloop helpers', () => {
    expect(
      analyze(`${USE_ALL}{% for i in (1..3) %}{{ i }}{{ forloop.index }}{% endfor %}`),
    ).toEqual([]);
  });

  it('analyzes a multi-page template in milliseconds', () => {
    const row =
      '<tr><td>{{ vehicle.brand }}</td><td>{{ vehicle.vin }}</td><td>{{ custom.act_number }}</td></tr>';
    const loop =
      '{% for row in custom.items %}<tr><td>{{ forloop.index }}</td><td>{{ row.name }}</td><td>{{ row.qty }}</td></tr>{% endfor %}';
    const body = `<table>${`${row}${loop}`.repeat(150)}</table>`;
    expect(body.length).toBeGreaterThan(30_000);
    const started = performance.now();
    expect(analyze(body)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
