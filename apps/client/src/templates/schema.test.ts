import { describe, expect, it } from 'vitest';
import { parseTemplate } from './engine';
import { parseTemplateSchema, type TemplateSchemaResult } from './schema';

function schemaOf(body: string): TemplateSchemaResult {
  const parsed = parseTemplate(body);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parseTemplateSchema(parsed.value);
}

function withSchema(schema: unknown, rest = ''): TemplateSchemaResult {
  return schemaOf(`{% schema %}${JSON.stringify(schema, null, 2)}{% endschema %}${rest}`);
}

const custom = (fields: unknown[], title?: string) => ({ source: 'custom', title, fields });
const vehicle = (fields: unknown[]) => ({ source: 'vehicle', title: 'Дані авто', fields });

const messages = (result: TemplateSchemaResult) => result.errors.map((e) => e.message);

describe('parseTemplateSchema', () => {
  it('returns an empty schema for a template without a schema block', () => {
    expect(schemaOf('<p>{{ custom.a }}</p>')).toEqual({
      schema: { sections: [] },
      errors: [],
      warnings: [],
    });
  });

  it('normalizes the documented example', () => {
    const result = withSchema([
      vehicle([
        { key: 'brand', type: 'string', title: 'Марка' },
        { key: 'vin', type: 'string', title: 'VIN' },
      ]),
      custom(
        [
          { key: 'act_number', type: 'string', title: 'Номер акта' },
          { key: 'act_date', type: 'string', format: 'date', title: 'Дата', default: 'today' },
          { key: 'notes', type: 'string', 'x-widget': 'textarea' },
          { key: 'unit', type: 'string', enum: ['ЗСУ', 'НГУ'], default: 'ЗСУ' },
          { key: 'signed', type: 'boolean', default: false },
          { key: 'price', type: 'number', default: 1.5 },
        ],
        'Реквізити акта',
      ),
      custom(
        [
          {
            key: 'items',
            type: 'array',
            title: 'Позиції',
            items: [
              { key: 'name', type: 'string', title: 'Найменування' },
              { key: 'qty', type: 'integer', title: 'К-сть', default: 1 },
            ],
          },
        ],
        'Комплектація',
      ),
    ]);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.schema.sections.map((s) => [s.source, s.title])).toEqual([
      ['vehicle', 'Дані авто'],
      ['custom', 'Реквізити акта'],
      ['custom', 'Комплектація'],
    ]);
    expect(result.schema.sections[1]!.fields).toEqual([
      { key: 'act_number', type: 'string', title: 'Номер акта' },
      { key: 'act_date', type: 'string', format: 'date', title: 'Дата', default: 'today' },
      { key: 'notes', type: 'string', widget: 'textarea' },
      { key: 'unit', type: 'string', enum: ['ЗСУ', 'НГУ'], default: 'ЗСУ' },
      { key: 'signed', type: 'boolean', default: false },
      { key: 'price', type: 'number', default: 1.5 },
    ]);
    expect(result.schema.sections[2]!.fields[0]!.items).toEqual([
      { key: 'name', type: 'string', title: 'Найменування' },
      { key: 'qty', type: 'integer', title: 'К-сть', default: 1 },
    ]);
  });

  describe('key uniqueness', () => {
    it('rejects a duplicate key within a section', () => {
      const result = withSchema([
        custom(
          [
            { key: 'a', type: 'string' },
            { key: 'a', type: 'integer' },
          ],
          'Реквізити',
        ),
      ]);
      expect(messages(result)).toEqual([
        'Секція 1 («Реквізити»), поле «a»: key вже оголошено в іншому полі джерела «custom»',
      ]);
      expect(result.errors[0]).toMatchObject({ sectionIndex: 0, fieldKey: 'a' });
      expect(result.schema.sections[0]!.fields).toEqual([{ key: 'a', type: 'string' }]);
    });

    it('rejects a duplicate key across sections of the same source', () => {
      const result = withSchema([
        custom([{ key: 'a', type: 'string' }]),
        custom([{ key: 'a', type: 'string' }]),
      ]);
      expect(messages(result)).toEqual([
        'Секція 2, поле «a»: key вже оголошено в іншому полі джерела «custom»',
      ]);
    });

    it('allows the same key in different sources and inside a repeater', () => {
      const result = withSchema([
        vehicle([{ key: 'name', type: 'string' }]),
        custom([
          { key: 'name', type: 'string' },
          { key: 'items', type: 'array', items: [{ key: 'name', type: 'string' }] },
        ]),
      ]);
      expect(result.errors).toEqual([]);
    });

    it('rejects a duplicate key within a repeater', () => {
      const result = withSchema([
        custom([
          {
            key: 'items',
            type: 'array',
            items: [
              { key: 'name', type: 'string' },
              { key: 'name', type: 'string' },
            ],
          },
        ]),
      ]);
      expect(messages(result)).toEqual([
        'Секція 1, поле «items», поле рядка «name»: key повторюється в цьому репітері',
      ]);
      expect(result.errors[0]).toMatchObject({ fieldKey: 'items', itemKey: 'name' });
    });

    it('rejects keys outside [a-z][a-z0-9_]*', () => {
      for (const key of ['Name', '1a', 'act-number', 'акт']) {
        expect(withSchema([custom([{ key, type: 'string' }])]).errors).toHaveLength(1);
      }
    });
  });

  describe('repeaters', () => {
    it('rejects a nested repeater', () => {
      const result = withSchema([
        custom([
          {
            key: 'items',
            type: 'array',
            items: [{ key: 'parts', type: 'array', items: [{ key: 'name', type: 'string' }] }],
          },
        ]),
      ]);
      expect(messages(result)).toEqual([
        'Секція 1, поле «items», поле рядка «parts»: вкладені репітери (array всередині array) не підтримуються',
      ]);
      expect(result.schema.sections[0]!.fields[0]!.items).toEqual([]);
    });

    it('rejects array in a vehicle section', () => {
      const result = withSchema([
        vehicle([{ key: 'items', type: 'array', items: [{ key: 'name', type: 'string' }] }]),
      ]);
      expect(messages(result)).toEqual([
        'Секція 1 («Дані авто»), поле «items»: type: array дозволений лише в секціях custom',
      ]);
      expect(result.schema.sections[0]!.fields).toEqual([]);
    });

    it('requires non-empty items for array and forbids items elsewhere', () => {
      expect(messages(withSchema([custom([{ key: 'items', type: 'array' }])]))).toEqual([
        'Секція 1, поле «items»: array має містити items — непорожній масив полів рядка',
      ]);
      expect(messages(withSchema([custom([{ key: 'a', type: 'string', items: [] }])]))).toEqual([
        'Секція 1, поле «a»: items дозволений лише для type: array',
      ]);
    });
  });

  describe('types and keywords', () => {
    it('rejects an unknown type', () => {
      expect(messages(withSchema([custom([{ key: 'a', type: 'date' }])]))).toEqual([
        'Секція 1, поле «a»: невідомий type "date"; дозволені: string, integer, number, boolean, array',
      ]);
    });

    it('warns about unknown keywords but keeps the field', () => {
      const result = withSchema([
        { source: 'custom', fields: [{ key: 'a', type: 'string', required: true }], hidden: true },
      ]);
      expect(result.errors).toEqual([]);
      expect(result.warnings.map((w) => w.message)).toEqual([
        'Секція 1: невідоме ключове слово «hidden» ігнорується',
        'Секція 1, поле «a»: невідоме ключове слово «required» ігнорується',
      ]);
      expect(result.schema.sections[0]!.fields).toEqual([{ key: 'a', type: 'string' }]);
    });

    it('allows format, x-widget and enum only for strings and one at a time', () => {
      expect(
        withSchema([custom([{ key: 'a', type: 'integer', format: 'date' }])]).errors,
      ).toHaveLength(1);
      expect(
        withSchema([custom([{ key: 'a', type: 'string', format: 'time' }])]).errors,
      ).toHaveLength(1);
      expect(
        withSchema([custom([{ key: 'a', type: 'string', 'x-widget': 'select' }])]).errors,
      ).toHaveLength(1);
      expect(withSchema([custom([{ key: 'a', type: 'string', enum: [] }])]).errors).toHaveLength(1);
      expect(
        messages(withSchema([custom([{ key: 'a', type: 'string', format: 'date', enum: ['x'] }])])),
      ).toEqual(['Секція 1, поле «a»: format, x-widget і enum не поєднуються в одному полі']);
    });

    it('rejects an unknown source', () => {
      expect(messages(withSchema([{ source: 'org', fields: [] }]))).toEqual([
        'Секція 1: source має бути «vehicle» або «custom», а не "org"',
      ]);
    });

    it('requires the schema to be an array of sections', () => {
      expect(messages(withSchema({ custom: {} }))).toEqual([
        'Схема має бути масивом секцій: [ { "source": …, "fields": [ … ] } ]',
      ]);
    });
  });

  describe('defaults', () => {
    it('allows "today" only for date fields', () => {
      expect(
        messages(withSchema([custom([{ key: 'a', type: 'string', default: 'today' }])])),
      ).toEqual(['Секція 1, поле «a»: default: "today" дозволений лише для format: date']);
    });

    it('checks the default against the type, date format and enum', () => {
      const bad = [
        { key: 'a', type: 'integer', default: 1.5 },
        { key: 'b', type: 'number', default: '1' },
        { key: 'c', type: 'boolean', default: 'yes' },
        { key: 'd', type: 'string', format: 'date', default: '29.11.2026' },
        { key: 'e', type: 'string', enum: ['x'], default: 'y' },
        { key: 'f', type: 'array', items: [{ key: 'g', type: 'string' }], default: [] },
      ];
      const result = withSchema([custom(bad)]);
      expect(result.errors.map((e) => e.fieldKey)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
      expect(result.schema.sections[0]!.fields).toEqual([]);
      expect(
        withSchema([custom([{ key: 'd', type: 'string', format: 'date', default: '2026-11-29' }])])
          .errors,
      ).toEqual([]);
    });

    it('ignores defaults in vehicle sections with a warning', () => {
      const result = withSchema([vehicle([{ key: 'vin', type: 'string', default: 'X' }])]);
      expect(result.errors).toEqual([]);
      expect(result.warnings.map((w) => w.message)).toEqual([
        'Секція 1 («Дані авто»), поле «vin»: default ігнорується: значення береться з даних авто',
      ]);
      expect(result.schema.sections[0]!.fields).toEqual([{ key: 'vin', type: 'string' }]);
    });
  });

  describe('schema block', () => {
    it('reports broken JSON with its position in the template', () => {
      const result = schemaOf(
        '<h1>Акт</h1>\n{% schema %}\n[\n  { "source": "custom", }\n]\n{% endschema %}',
      );
      expect(result.schema).toEqual({ sections: [] });
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]!.message).toMatch(/^Схема — некоректний JSON у рядку 4, колонці 25/);
      expect(result.errors[0]).toMatchObject({ line: 4, col: 25 });
    });

    it('rejects two schema blocks', () => {
      const result = schemaOf('{% schema %}[]{% endschema %}\n{% schema %}[]{% endschema %}');
      expect(messages(result)).toEqual(['У шаблоні може бути лише один блок {% schema %}']);
      expect(result.errors[0]).toMatchObject({ line: 2 });
    });

    it('rejects a schema block inside another tag', () => {
      const result = schemaOf('{% if x %}{% schema %}[]{% endschema %}{% endif %}');
      expect(messages(result)).toEqual([
        'Блок {% schema %} має стояти на верхньому рівні шаблону, а не всередині if / for',
      ]);
    });
  });
});
