import { describe, expect, it } from 'vitest';
import { formatTemplateBody } from './format';

const BODY = `<style>.a{color:red}</style>
{% schema %}
[{"source":"custom","fields":[{"key":"items","type":"array","items":{"type":"string"}}]}]
{% endschema %}
<ul>{% for item in custom.items %}<li>{{ item | default: "—" }}</li>{% endfor %}</ul>`;

describe('formatTemplateBody', () => {
  it('indents markup, CSS and the schema JSON', async () => {
    expect(await formatTemplateBody(BODY)).toBe(`<style>
  .a {
    color: red;
  }
</style>
{% schema %}
[
  {
    "source": "custom",
    "fields": [{ "key": "items", "type": "array", "items": { "type": "string" } }]
  }
]
{% endschema %}
<ul>
  {% for item in custom.items %}
    <li>{{ item | default: '—' }}</li>
  {% endfor %}
</ul>
`);
  });

  it('is stable on formatted code', async () => {
    const formatted = await formatTemplateBody(BODY);
    expect(await formatTemplateBody(formatted)).toBe(formatted);
  });
});
