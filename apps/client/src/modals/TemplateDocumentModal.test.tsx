import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  DocumentResponse,
  DocumentTemplateDetailsResponse,
  DocumentTemplateVersionResponse,
  VehicleResponse,
} from '@volunteerfleet/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let orgRole = 'coordinator';
vi.mock('../stores/auth.store', () => ({ useOrgRole: vi.fn(() => orgRole) }));

const hooks = vi.hoisted(() => ({
  useDocumentTemplates: vi.fn(),
  useDocumentTemplate: vi.fn(),
  useDocumentTemplateVersion: vi.fn(),
}));
vi.mock('../hooks/useDocumentTemplates', () => hooks);
const create = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
const update = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
vi.mock('../hooks/useDocuments', () => ({
  useCreateTemplateDocument: () => create,
  useUpdateTemplateDocument: () => update,
}));

import { TemplateDocumentModal } from './TemplateDocumentModal';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

const user = { id: 'u1', fullName: 'Координатор' };
const vehicle = {
  id: 'veh-1',
  identifier: 'AA0001',
  brand: 'Ford',
  model: 'Ranger',
  vin: 'VIN1',
} as unknown as VehicleResponse;

const schemaBlock = (customFields: string) =>
  `{% schema %}[{"source":"vehicle","fields":[{"key":"vin","type":"string","title":"VIN"}]},` +
  `{"source":"custom","fields":[${customFields}]}]{% endschema %}`;

function version(id: string, number: number, body: string): DocumentTemplateVersionResponse {
  return {
    id,
    templateId: 'tpl-1',
    version: number,
    body,
    documentsCount: 0,
    createdBy: user,
    updatedBy: user,
    createdAt: '2026-11-29T09:00:00Z',
    updatedAt: '2026-11-29T09:00:00Z',
  };
}

const versions: Record<string, DocumentTemplateVersionResponse> = {
  'ver-2': version(
    'ver-2',
    2026112902,
    schemaBlock(
      '{"key":"act_number","type":"string","title":"Номер акта"},{"key":"unit","type":"string","title":"Отримувач","default":"ЗСУ"}',
    ) + '<p>{{ vehicle.vin }} №{{ custom.act_number }} {{ custom.unit }}</p>',
  ),
  'ver-1': version(
    'ver-1',
    2026112901,
    schemaBlock('{"key":"act_number","type":"string","title":"Номер акта"}') +
      '<p>{{ vehicle.vin }} №{{ custom.act_number }}</p>',
  ),
};

const details: DocumentTemplateDetailsResponse = {
  id: 'tpl-1',
  name: 'Акт приймання-передачі',
  description: null,
  latestVersion: { id: 'ver-2', version: 2026112902, updatedAt: '2026-11-29T10:00:00Z' },
  createdBy: user,
  updatedBy: user,
  createdAt: '2026-11-29T09:00:00Z',
  updatedAt: '2026-11-29T10:00:00Z',
  versions: [versions['ver-2']!, versions['ver-1']!],
};

function renderModal() {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <TemplateDocumentModal open vehicle={vehicle} onClose={onClose} />
    </MemoryRouter>,
  );
  return { onClose };
}

async function pick(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  const options = await screen.findAllByTitle(option);
  fireEvent.click(options[options.length - 1]!);
}

const previewText = () =>
  (screen.getByTitle('Перегляд документа') as HTMLIFrameElement).contentDocument?.body.textContent;

beforeEach(() => {
  orgRole = 'coordinator';
  create.mutateAsync.mockReset().mockResolvedValue({});
  update.mutateAsync.mockReset().mockResolvedValue({});
  hooks.useDocumentTemplates.mockReturnValue({ data: { items: [details] }, isLoading: false });
  hooks.useDocumentTemplate.mockImplementation((id?: string) => ({
    data: id === 'tpl-1' ? details : undefined,
    isError: false,
  }));
  hooks.useDocumentTemplateVersion.mockImplementation((_id?: string, versionId?: string) => ({
    data: versionId ? versions[versionId] : undefined,
  }));
});

describe('TemplateDocumentModal', () => {
  it('points a coordinator to the settings when there are no templates', () => {
    hooks.useDocumentTemplates.mockReturnValue({ data: { items: [] }, isLoading: false });
    renderModal();
    expect(screen.getByText('В організації ще немає шаблонів документів')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Створити шаблон/ })).toHaveAttribute(
      'href',
      '/my-organization',
    );
  });

  it('asks a volunteer to contact a coordinator when there are no templates', () => {
    orgRole = 'volunteer';
    hooks.useDocumentTemplates.mockReturnValue({ data: { items: [] }, isLoading: false });
    renderModal();
    expect(screen.getByText('Попросіть координатора створити шаблон.')).toBeInTheDocument();
  });

  it('defaults to the latest version and the template name and renders the preview', async () => {
    renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');

    expect(await screen.findByLabelText('Номер акта')).toBeInTheDocument();
    expect(screen.getByLabelText('Назва документа')).toHaveValue('Акт приймання-передачі');
    expect(
      within(screen.getByRole('combobox', { name: 'Версія' }).closest('.ant-select')!).getByText(
        '2026112902 (найсвіжіша)',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Отримувач')).toHaveValue('ЗСУ');
    await waitFor(() => expect(previewText()).toBe('VIN1 № ЗСУ'));
  });

  it('keeps entered values when switching the version', async () => {
    renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    fireEvent.change(await screen.findByLabelText('Номер акта'), { target: { value: '7' } });

    await pick('Версія', '2026112901');
    await waitFor(() => expect(screen.queryByLabelText('Отримувач')).toBeNull());
    expect(screen.getByLabelText('Номер акта')).toHaveValue('7');
    await waitFor(() => expect(previewText()).toBe('VIN1 №7'));
  });

  it('saves the document for the vehicle with the snapshot', async () => {
    const { onClose } = renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    fireEvent.change(await screen.findByLabelText('Номер акта'), { target: { value: '7' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Зберегти/ })));

    expect(create.mutateAsync).toHaveBeenCalledWith({
      name: 'Акт приймання-передачі',
      templateVersionId: 'ver-2',
      vehicleId: 'veh-1',
      fieldValues: { vehicle: { vin: 'VIN1' }, custom: { act_number: '7', unit: 'ЗСУ' } },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('does not save without a document name', async () => {
    renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    await screen.findByLabelText('Номер акта');
    fireEvent.change(screen.getByLabelText('Назва документа'), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: /Зберегти/ })).toBeDisabled();
  });

  it('prints without saving', async () => {
    renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    await waitFor(() => expect(previewText()).toContain('VIN1'));
    const print = vi
      .spyOn((screen.getByTitle('Перегляд документа') as HTMLIFrameElement).contentWindow!, 'print')
      .mockImplementation(() => {});
    let printedTitle = '';
    print.mockImplementation(() => {
      printedTitle = document.title;
    });
    fireEvent.click(screen.getByRole('button', { name: /Друк/ }));
    expect(print).toHaveBeenCalled();
    expect(printedTitle).toBe('Акт приймання-передачі');
    expect(create.mutateAsync).not.toHaveBeenCalled();
  });

  it('lets the document text be edited in the preview before printing', async () => {
    renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    await waitFor(() => expect(previewText()).toContain('VIN1'));
    const body = (screen.getByTitle('Перегляд документа') as HTMLIFrameElement).contentDocument!
      .body;
    expect(body).not.toHaveAttribute('contenteditable');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Правити текст перед друком' }));
    await waitFor(() => expect(body).toHaveAttribute('contenteditable', 'true'));
  });

  it('asks before closing once something was filled in', async () => {
    const { onClose } = renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    fireEvent.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect((await screen.findAllByText('Закрити без збереження?')).length).toBeGreaterThan(0);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('TemplateDocumentModal editing a saved document', () => {
  // Saved on version 1 with an older VIN; the vehicle has changed since.
  const saved = {
    id: 'doc-1',
    name: 'Акт №7',
    kind: 'template',
    templateVersionId: 'ver-1',
    templateVersion: {
      id: 'ver-1',
      version: 2026112901,
      templateId: 'tpl-1',
      templateName: 'Акт приймання-передачі',
    },
    fieldValues: { vehicle: { vin: 'OLDVIN' }, custom: { act_number: '7' } },
    createdBy: user,
  } as unknown as DocumentResponse;

  function renderEdit() {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <TemplateDocumentModal open vehicle={vehicle} document={saved} onClose={onClose} />
      </MemoryRouter>,
    );
    return { onClose };
  }

  it('starts from the snapshot and highlights what changed in the vehicle', async () => {
    renderEdit();
    expect(screen.getByText('Редагувати документ')).toBeInTheDocument();
    expect(screen.getByLabelText('Назва документа')).toHaveValue('Акт №7');
    expect(await screen.findByLabelText('Номер акта')).toHaveValue('7');
    expect(screen.getByRole('combobox', { name: 'Шаблон' })).toBeDisabled();
    const vin = screen.getByTestId('vehicle-vin');
    expect(vin).toHaveAttribute('data-changed', 'true');
    expect(vin).toHaveTextContent(/OLDVIN\s*VIN1/);
    await waitFor(() => expect(previewText()).toBe('OLDVIN №7'));
  });

  it('updates the vehicle data and saves through the template update', async () => {
    const { onClose } = renderEdit();
    await screen.findByLabelText('Номер акта');
    fireEvent.click(screen.getByRole('button', { name: 'Оновити всі' }));
    await waitFor(() => expect(previewText()).toBe('VIN1 №7'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Зберегти/ })));
    expect(update.mutateAsync).toHaveBeenCalledWith({
      id: 'doc-1',
      dto: {
        name: 'Акт №7',
        templateVersionId: 'ver-1',
        fieldValues: { vehicle: { vin: 'VIN1' }, custom: { act_number: '7' } },
      },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('switches to another version of the same template keeping the values', async () => {
    renderEdit();
    await screen.findByLabelText('Номер акта');
    await pick('Версія', '2026112902 (найсвіжіша)');
    expect(await screen.findByLabelText('Отримувач')).toHaveValue('ЗСУ');
    expect(screen.getByLabelText('Номер акта')).toHaveValue('7');
  });

  it('keeps editing possible but locks the version when the template was deleted', async () => {
    hooks.useDocumentTemplate.mockImplementation(() => ({ data: undefined, isError: true }));
    renderEdit();
    expect(
      screen.getByText(
        'Шаблон цього документа видалено: дані можна редагувати, але версію змінити не можна',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Версія' })).toBeDisabled();
    fireEvent.change(await screen.findByLabelText('Номер акта'), { target: { value: '8' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Зберегти/ })));
    expect(update.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ dto: expect.objectContaining({ templateVersionId: 'ver-1' }) }),
    );
  });
});

describe('TemplateDocumentModal with a file name block', () => {
  const named = version(
    'ver-3',
    2026112903,
    schemaBlock('{"key":"act_number","type":"string","title":"Номер акта"}') +
      '{% filename %}Акт №{{ custom.act_number }} - {{ vehicle.vin }}{% endfilename %}' +
      '<p>{{ vehicle.vin }} №{{ custom.act_number }}</p>',
  );
  const namedDetails = { ...details, versions: [named] };

  beforeEach(() => {
    hooks.useDocumentTemplate.mockImplementation((id?: string) => ({
      data: id === 'tpl-1' ? namedDetails : undefined,
      isError: false,
    }));
    hooks.useDocumentTemplateVersion.mockImplementation((_id?: string, versionId?: string) => ({
      data: versionId === 'ver-3' ? named : undefined,
    }));
  });

  const nameInput = () => screen.getByLabelText('Назва документа');
  const regenerate = () => screen.queryByRole('button', { name: 'Згенерувати назву за шаблоном' });

  it('generates the name from the form values until it is typed', async () => {
    renderModal();
    await pick('Шаблон', 'Акт приймання-передачі');
    fireEvent.change(await screen.findByLabelText('Номер акта'), { target: { value: '7' } });
    expect(nameInput()).toHaveValue('Акт №7 - VIN1');
    expect(regenerate()).toBeNull();

    fireEvent.change(nameInput(), { target: { value: 'Свій акт' } });
    fireEvent.change(screen.getByLabelText('Номер акта'), { target: { value: '8' } });
    expect(nameInput()).toHaveValue('Свій акт');

    fireEvent.click(regenerate()!);
    expect(nameInput()).toHaveValue('Акт №8 - VIN1');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Зберегти/ })));
    expect(create.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Акт №8 - VIN1' }),
    );
  });

  it('keeps the saved name and offers to regenerate it', async () => {
    const saved = {
      id: 'doc-2',
      name: 'Акт від руки',
      kind: 'template',
      templateVersionId: 'ver-3',
      templateVersion: {
        id: 'ver-3',
        version: 2026112903,
        templateId: 'tpl-1',
        templateName: 'Акт приймання-передачі',
      },
      fieldValues: { vehicle: { vin: 'VIN1' }, custom: { act_number: '9' } },
      createdBy: user,
    } as unknown as DocumentResponse;
    render(
      <MemoryRouter>
        <TemplateDocumentModal open vehicle={vehicle} document={saved} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    await screen.findByLabelText('Номер акта');
    expect(nameInput()).toHaveValue('Акт від руки');
    fireEvent.click(regenerate()!);
    expect(nameInput()).toHaveValue('Акт №9 - VIN1');
  });
});
