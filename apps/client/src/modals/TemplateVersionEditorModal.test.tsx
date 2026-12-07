import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DocumentTemplateVersionResponse } from '@volunteerfleet/shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  useDocumentTemplateVersion: vi.fn(),
  useUpdateDocumentTemplateVersion: vi.fn(),
  useCreateDocumentTemplateVersion: vi.fn(),
}));
vi.mock('../hooks/useDocumentTemplates', () => hooks);
const formatter = vi.hoisted(() => ({ formatTemplateBody: vi.fn() }));
vi.mock('../templates/format', () => formatter);
// The modal's logic is tested here; CodeMirror itself is covered in TemplateCodeEditor.test.tsx.
vi.mock('../components/templates/TemplateCodeEditor', () => ({
  default: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    ariaLabel: string;
  }) => (
    <textarea aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../hooks/useVehicles', () => ({
  useVehicles: vi.fn(() => ({
    data: {
      items: [{ id: 'veh-1', identifier: 'AA0001', brand: 'Ford', model: 'Ranger', vin: 'VIN1' }],
    },
  })),
}));

import { checkTemplateBody, TemplateVersionEditorModal } from './TemplateVersionEditorModal';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

const BODY =
  '{% schema %}[{"source":"vehicle","fields":[{"key":"vin","type":"string"}]}]{% endschema %}<p>{{ vehicle.vin }}</p>';

const user = { id: 'u1', fullName: 'Координатор' };
function version(
  overrides: Partial<DocumentTemplateVersionResponse> = {},
): DocumentTemplateVersionResponse {
  return {
    id: 'ver-1',
    templateId: 'tpl-1',
    version: 2026112901,
    body: BODY,
    documentsCount: 0,
    createdBy: user,
    updatedBy: user,
    createdAt: '2026-11-29T09:00:00Z',
    updatedAt: '2026-11-29T09:00:00Z',
    ...overrides,
  };
}

const update = { mutateAsync: vi.fn(), isPending: false };
const create = { mutateAsync: vi.fn(), isPending: false };

async function renderEditor(versionData = version()) {
  hooks.useDocumentTemplateVersion.mockReturnValue({ data: versionData, isLoading: false });
  const onClose = vi.fn();
  const onOpenVersion = vi.fn();
  render(
    <TemplateVersionEditorModal
      templateId="tpl-1"
      templateName="Акт"
      versionId="ver-1"
      onClose={onClose}
      onOpenVersion={onOpenVersion}
    />,
  );
  // The code editor is loaded lazily.
  await screen.findByLabelText('Тіло шаблону');
  return { onClose, onOpenVersion };
}

const textarea = () => screen.getByLabelText('Тіло шаблону') as HTMLTextAreaElement;
const button = (name: RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  update.mutateAsync.mockReset().mockResolvedValue(version());
  create.mutateAsync.mockReset().mockResolvedValue(version({ id: 'ver-2', version: 2026112902 }));
  hooks.useUpdateDocumentTemplateVersion.mockReturnValue(update);
  hooks.useCreateDocumentTemplateVersion.mockReturnValue(create);
});

describe('checkTemplateBody', () => {
  it('returns the schema and no issues for a consistent template', async () => {
    const result = checkTemplateBody(BODY);
    expect(result.issues).toEqual([]);
    expect(result.schema.sections).toHaveLength(1);
  });

  it('lists the syntax error alone', async () => {
    expect(checkTemplateBody('<p>{% if %}</p>').issues).toEqual([
      expect.objectContaining({ level: 'error', line: 1 }),
    ]);
  });

  it('reports a second file name block as an error', async () => {
    const body = `${BODY}{% filename %}А{% endfilename %}\n{% filename %}Б{% endfilename %}`;
    expect(checkTemplateBody(body).issues).toEqual([
      {
        level: 'error',
        message: 'У шаблоні може бути лише один блок {% filename %}',
        line: 2,
        col: 1,
      },
    ]);
  });

  it('puts errors before warnings', async () => {
    const body =
      '{% schema %}[{"source":"custom","fields":[{"key":"a","type":"string","hint":1}]}]{% endschema %}{{ custom.b }}';
    expect(checkTemplateBody(body).issues.map((i) => i.level)).toEqual([
      'error',
      'warning',
      'warning',
    ]);
  });
});

describe('TemplateVersionEditorModal', () => {
  it('loads the version body and shows the version number', async () => {
    await renderEditor();
    expect(textarea().value).toBe(BODY);
    expect(screen.getByText(/v2026112901/)).toBeInTheDocument();
    expect(screen.getByLabelText('Помилок і попереджень немає')).toBeInTheDocument();
  });

  it('updates checks while typing and blocks saving on errors', async () => {
    await renderEditor();
    expect(button(/Зберегти/)).toBeDisabled();

    fireEvent.change(textarea(), { target: { value: `${BODY}{{ custom.x }}` } });
    const status = await screen.findByLabelText('Перевірка шаблону — помилок: 1');
    fireEvent.mouseEnter(status);
    expect(await screen.findByText(/Рядок 1: custom\.x не оголошено в схемі/)).toBeInTheDocument();
    expect(button(/Зберегти/)).toBeDisabled();
    expect(button(/Нова версія/)).toBeDisabled();
    expect(button(/Друк/)).toBeDisabled();

    fireEvent.change(textarea(), { target: { value: `${BODY}<p>ok</p>` } });
    await waitFor(() => expect(button(/Зберегти/)).toBeEnabled());
    expect(button(/Друк/)).toBeEnabled();
  });

  it('saves without confirmation when the version has no documents', async () => {
    await renderEditor();
    fireEvent.change(textarea(), { target: { value: `${BODY}<p>ok</p>` } });
    await waitFor(() => expect(button(/Зберегти/)).toBeEnabled());
    fireEvent.click(button(/Зберегти/));
    expect(update.mutateAsync).toHaveBeenCalledWith({
      id: 'tpl-1',
      versionId: 'ver-1',
      dto: { body: `${BODY}<p>ok</p>` },
    });
  });

  it('warns about existing documents before saving', async () => {
    await renderEditor(version({ documentsCount: 3 }));
    fireEvent.change(textarea(), { target: { value: `${BODY}<p>ok</p>` } });
    await waitFor(() => expect(button(/Зберегти/)).toBeEnabled());
    fireEvent.click(button(/Зберегти/));

    expect(
      await screen.findByText(
        'На цій версії 3 документ(ів) — після збереження вони виглядатимуть інакше.',
      ),
    ).toBeInTheDocument();
    expect(update.mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Зберегти' }).at(-1)!);
    await waitFor(() => expect(update.mutateAsync).toHaveBeenCalled());
  });

  it('creates a new version from the current text and opens it', async () => {
    const { onOpenVersion } = await renderEditor();
    fireEvent.change(textarea(), { target: { value: `${BODY}<p>v2</p>` } });
    await waitFor(() => expect(button(/Нова версія/)).toBeEnabled());
    await act(async () => fireEvent.click(button(/Нова версія/)));
    expect(create.mutateAsync).toHaveBeenCalledWith({
      id: 'tpl-1',
      dto: { body: `${BODY}<p>v2</p>`, copyFromVersionId: 'ver-1' },
    });
    expect(onOpenVersion).toHaveBeenCalledWith('ver-2');
  });

  it('asks before closing with unsaved changes', async () => {
    const { onClose } = await renderEditor();
    fireEvent.change(textarea(), { target: { value: `${BODY}<p>draft</p>` } });
    fireEvent.click(screen.getByLabelText('Закрити редактор'));
    expect((await screen.findAllByText('Закрити без збереження?')).length).toBeGreaterThan(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes right away without changes', async () => {
    const { onClose } = await renderEditor();
    fireEvent.click(screen.getByLabelText('Закрити редактор'));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the document name for the preview vehicle and prints with it', async () => {
    await renderEditor(
      version({ body: `${BODY}{% filename %}Акт - {{ vehicle.vin }}{% endfilename %}` }),
    );
    expect(await screen.findByText('Назва документа: Акт - VIN1')).toBeInTheDocument();
    const frame = screen.getByTitle('Перегляд документа') as HTMLIFrameElement;
    await waitFor(() => expect(frame.contentDocument?.body.textContent).toBe('VIN1'));
    let printedTitle = '';
    vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {
      printedTitle = document.title;
    });
    fireEvent.click(button(/Друк/));
    expect(printedTitle).toBe('Акт - VIN1');
  });

  it('shows an amber status for warnings only', async () => {
    await renderEditor();
    // Declared but unused: a warning that does not block saving.
    fireEvent.change(textarea(), {
      target: {
        value: BODY.replace(
          '[{"key":"vin","type":"string"}]',
          '[{"key":"vin","type":"string"},{"key":"year","type":"integer"}]',
        ),
      },
    });
    const status = await screen.findByLabelText('Перевірка шаблону — попереджень: 1');
    fireEvent.mouseEnter(status);
    expect(await screen.findByText(/vehicle\.year оголошено в схемі/)).toBeInTheDocument();
    await waitFor(() => expect(button(/Зберегти/)).toBeEnabled());
  });

  it('replaces the text with the formatted code', async () => {
    formatter.formatTemplateBody.mockResolvedValue(`${BODY}\n`);
    await renderEditor();
    fireEvent.click(button(/Форматувати/));
    await waitFor(() => expect(textarea().value).toBe(`${BODY}\n`));
    expect(formatter.formatTemplateBody).toHaveBeenCalledWith(BODY);
    expect(screen.getByText('· не збережено')).toBeInTheDocument();
  });

  it('does not format a template with errors', async () => {
    await renderEditor();
    fireEvent.change(textarea(), { target: { value: `${BODY}{% if x %}` } });
    await waitFor(() => expect(button(/Форматувати/)).toBeDisabled());
  });

  it('keeps the text and reports why formatting failed', async () => {
    formatter.formatTemplateBody.mockRejectedValue(new Error('Unexpected token\n> 1 | <p'));
    await renderEditor();
    fireEvent.click(button(/Форматувати/));
    expect(
      await screen.findByText('Не вдалося відформатувати код: Unexpected token'),
    ).toBeInTheDocument();
    expect(textarea().value).toBe(BODY);
  });
});
