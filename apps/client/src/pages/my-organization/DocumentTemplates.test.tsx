import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  DocumentTemplateDetailsResponse,
  DocumentTemplateResponse,
} from '@volunteerfleet/shared';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let orgRole = 'coordinator';
vi.mock('../../stores/auth.store', () => {
  const state = { user: { activeOrgId: 'org-1', orgRole: 'coordinator' } };
  return {
    useAuth: vi.fn((selector?: (s: typeof state) => unknown) =>
      selector ? selector(state) : state,
    ),
    useOrgRole: vi.fn(() => orgRole),
  };
});

const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
const hooks = vi.hoisted(() => ({
  useDocumentTemplates: vi.fn(),
  useDocumentTemplate: vi.fn(),
  useCreateDocumentTemplate: vi.fn(),
  useUpdateDocumentTemplate: vi.fn(),
  useDeleteDocumentTemplate: vi.fn(),
}));
vi.mock('../../hooks/useDocumentTemplates', () => hooks);
vi.mock('../../modals/TemplateVersionEditorModal', () => ({
  TemplateVersionEditorModal: ({ versionId }: { versionId: string | null }) =>
    versionId ? <div data-testid="editor">{versionId}</div> : null,
}));

import { DocumentTemplatePage } from './DocumentTemplatePage';
import { DocumentTemplatesSection } from './DocumentTemplatesSection';

const user = { id: 'u1', fullName: 'Координатор' };

function template(overrides: Partial<DocumentTemplateResponse> = {}): DocumentTemplateResponse {
  return {
    id: 'tpl-1',
    name: 'Акт приймання-передачі',
    description: 'Для ЗСУ',
    latestVersion: { id: 'ver-2', version: 2026112902, updatedAt: '2026-11-29T10:00:00Z' },
    createdBy: user,
    updatedBy: user,
    createdAt: '2026-11-29T09:00:00Z',
    updatedAt: '2026-11-29T10:00:00Z',
    ...overrides,
  };
}

const details: DocumentTemplateDetailsResponse = {
  ...template(),
  versions: [
    {
      id: 'ver-2',
      templateId: 'tpl-1',
      version: 2026112902,
      documentsCount: 3,
      createdBy: user,
      updatedBy: user,
      createdAt: '2026-11-29T10:00:00Z',
      updatedAt: '2026-11-29T10:00:00Z',
    },
    {
      id: 'ver-1',
      templateId: 'tpl-1',
      version: 2026112901,
      documentsCount: 0,
      createdBy: user,
      updatedBy: user,
      createdAt: '2026-11-29T09:00:00Z',
      updatedAt: '2026-11-29T09:00:00Z',
    },
  ],
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/my-organization" element={<DocumentTemplatesSection />} />
        <Route path="/my-organization/templates/:id" element={<DocumentTemplatePage />} />
        <Route path="/403" element={<div>forbidden</div>} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  orgRole = 'coordinator';
  hooks.useCreateDocumentTemplate.mockReturnValue(mutation());
  hooks.useUpdateDocumentTemplate.mockReturnValue(mutation());
  hooks.useDeleteDocumentTemplate.mockReturnValue(mutation());
});

describe('DocumentTemplatesSection', () => {
  it('shows the empty state with a create button', () => {
    hooks.useDocumentTemplates.mockReturnValue({ data: { items: [] }, isFetching: false });
    renderAt('/my-organization');
    expect(screen.getByText('Шаблонів ще немає')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Створити шаблон/ })).toBeInTheDocument();
  });

  it('lists templates with description, latest version and a link to the template', () => {
    hooks.useDocumentTemplates.mockReturnValue({
      data: {
        items: [
          template(),
          template({ id: 'tpl-2', name: 'Довіреність', description: null, latestVersion: null }),
        ],
      },
      isFetching: false,
    });
    renderAt('/my-organization');
    expect(screen.getByRole('link', { name: 'Акт приймання-передачі' })).toHaveAttribute(
      'href',
      '/my-organization/templates/tpl-1',
    );
    expect(screen.getByText('Для ЗСУ')).toBeInTheDocument();
    expect(screen.getByText('2026112902')).toBeInTheDocument();
    expect(screen.getByText('Довіреність')).toBeInTheDocument();
  });

  it('opens the editor of the first version after creating a template', async () => {
    hooks.useDocumentTemplates.mockReturnValue({ data: { items: [] }, isFetching: false });
    const create = mutation();
    create.mutateAsync.mockResolvedValue({
      ...details,
      id: 'tpl-9',
      versions: [{ ...details.versions[1]!, id: 'ver-9' }],
    });
    hooks.useCreateDocumentTemplate.mockReturnValue(create);
    hooks.useDocumentTemplate.mockReturnValue({ data: undefined, isLoading: true, isError: false });

    renderAt('/my-organization');
    fireEvent.click(screen.getByRole('button', { name: /Створити шаблон/ }));
    fireEvent.change(await screen.findByLabelText('Назва'), { target: { value: ' Акт ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Створити' }));

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/my-organization/templates/tpl-9?edit=ver-9',
      ),
    );
    expect(create.mutateAsync).toHaveBeenCalledWith({ name: 'Акт', description: null });
  });
});

describe('DocumentTemplatePage', () => {
  it('shows the template and its versions with document counts', () => {
    hooks.useDocumentTemplate.mockReturnValue({ data: details, isLoading: false, isError: false });
    renderAt('/my-organization/templates/tpl-1');
    expect(screen.getByRole('heading', { name: 'Акт приймання-передачі' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row').filter((row) => row.hasAttribute('data-row-key'));
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('2026112902'),
      expect.stringContaining('2026112901'),
    ]);
    expect(rows[0]).toHaveTextContent('3');
  });

  it('opens a version for editing through the edit search param', () => {
    hooks.useDocumentTemplate.mockReturnValue({ data: details, isLoading: false, isError: false });
    renderAt('/my-organization/templates/tpl-1');
    fireEvent.click(screen.getByRole('button', { name: 'Редагувати версію 2026112901' }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/my-organization/templates/tpl-1?edit=ver-1',
    );
    expect(screen.getByTestId('editor')).toHaveTextContent('ver-1');
  });

  it('shows not found for a missing template', () => {
    hooks.useDocumentTemplate.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    renderAt('/my-organization/templates/nope');
    expect(screen.getByText('Шаблон не знайдено')).toBeInTheDocument();
  });

  it('redirects non-coordinators to 403', () => {
    orgRole = 'volunteer';
    hooks.useDocumentTemplate.mockReturnValue({ data: details, isLoading: false, isError: false });
    renderAt('/my-organization/templates/tpl-1');
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });
});
