import { describe, expect, it } from 'vitest';
import { parseTemplate, renderTemplate, type ParsedTemplate } from './engine';
import { checkFileName, renderFileName } from './file-name';

function parsed(body: string): ParsedTemplate {
  const result = parseTemplate(body);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const vehicle = { brand: 'BMW', model: '530d', identifier: 'SZY2KT1' };
const ACT_NAME =
  '{% filename %}Акт ФВ - {{ vehicle.brand }} {{ vehicle.model }} ({{ vehicle.identifier }}){% endfilename %}';

describe('document file name', () => {
  it('renders the name from the template context', () => {
    expect(renderFileName(parsed(`<p>Акт</p>${ACT_NAME}`), { vehicle })).toBe(
      'Акт ФВ - BMW 530d (SZY2KT1)',
    );
  });

  it('renders as nothing in the document body', () => {
    const result = renderTemplate(parsed(`<p>{{ vehicle.brand }}</p>${ACT_NAME}`), { vehicle });
    expect(result).toEqual({ ok: true, value: '<p>BMW</p>' });
  });

  it('keeps special characters as text instead of HTML entities', () => {
    const body = '{% filename %}{{ custom.unit }} "{{ custom.note }}"{% endfilename %}';
    expect(renderFileName(parsed(body), { custom: { unit: 'R&D <1>', note: "О'Брайен" } })).toBe(
      'R&D <1> "О\'Брайен"',
    );
  });

  it('supports Liquid logic and collapses line breaks and spaces', () => {
    const body = `{% filename %}
      Акт №{{ custom.number }}
      {% if custom.unit %} — {{ custom.unit | upcase }}{% endif %}
    {% endfilename %}`;
    expect(renderFileName(parsed(body), { custom: { number: 7, unit: 'зсу' } })).toBe(
      'Акт №7 — ЗСУ',
    );
    expect(renderFileName(parsed(body), { custom: { number: 7 } })).toBe('Акт №7');
  });

  it('limits the name to 255 characters', () => {
    const name = renderFileName(parsed('{% filename %}{{ custom.long }}{% endfilename %}'), {
      custom: { long: 'а'.repeat(300) },
    });
    expect(name).toHaveLength(255);
  });

  it('returns null without a block, for an empty result or an invalid block', () => {
    expect(renderFileName(parsed('<p>Акт</p>'), { vehicle })).toBeNull();
    expect(
      renderFileName(parsed('{% filename %} {{ custom.x }} {% endfilename %}'), {}),
    ).toBeNull();
    expect(
      renderFileName(parsed(`${ACT_NAME}{% filename %}Інша{% endfilename %}`), { vehicle }),
    ).toBeNull();
    expect(renderFileName(parsed(`{% if true %}${ACT_NAME}{% endif %}`), { vehicle })).toBeNull();
  });

  it('reports a second block and a block nested in another tag', () => {
    expect(checkFileName(parsed(ACT_NAME))).toEqual([]);
    expect(checkFileName(parsed(`${ACT_NAME}\n{% filename %}Інша{% endfilename %}`))).toEqual([
      { message: 'У шаблоні може бути лише один блок {% filename %}', line: 2, col: 1 },
    ]);
    expect(checkFileName(parsed(`{% if a %}\n  ${ACT_NAME}{% endif %}`))).toEqual([
      {
        message:
          'Блок {% filename %} має стояти на верхньому рівні шаблону, а не всередині if / for',
        line: 2,
        col: 3,
      },
    ]);
  });

  it('fails to parse an unclosed block', () => {
    expect(parseTemplate('{% filename %}Акт').ok).toBe(false);
  });
});
