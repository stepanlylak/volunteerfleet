import type { DocumentResponse } from '@volunteerfleet/shared';
import { describe, expect, it } from 'vitest';
import { buildDocumentPickerItems } from './documentPickerItems';

function doc(overrides: Partial<DocumentResponse>): DocumentResponse {
  return {
    id: 'doc-1',
    name: 'Документ',
    kind: 'upload',
    fileKey: null,
    url: null,
    mimeType: 'application/pdf',
    sizeBytes: 10,
    vehicleId: 'veh-1',
    vehicle: null,
    groupId: null,
    group: null,
    createdBy: { id: 'u1', fullName: 'User' },
    updatedBy: { id: 'u1', fullName: 'User' },
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

describe('buildDocumentPickerItems', () => {
  const download = (id: string) => `/download/${id}`;

  it('offers a template document without a download link', () => {
    const { items, docIdsById } = buildDocumentPickerItems(
      [
        doc({ id: 'file', kind: 'upload' }),
        doc({ id: 'act', name: 'Акт', kind: 'template', mimeType: null, sizeBytes: null }),
      ],
      download,
    );
    expect(items.find((item) => item.id === 'file')?.downloadUrl).toBe('/download/file');
    expect(items.find((item) => item.id === 'act')).toMatchObject({
      name: 'Акт',
      kind: 'template',
      downloadUrl: undefined,
    });
    expect(docIdsById.act).toEqual(['act']);
  });
});
