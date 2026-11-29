import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FileAttachmentField, type FileAttachmentExistingItem } from './FileAttachmentField';

const items: FileAttachmentExistingItem[] = [
  {
    id: 'file',
    name: 'scan.pdf',
    kind: 'upload',
    mimeType: 'application/pdf',
    downloadUrl: '/d/file',
  },
  { id: 'act', name: 'Акт №7', kind: 'template' },
];

describe('FileAttachmentField with a template document', () => {
  it('lists it as a document from a template without a download button', () => {
    render(<FileAttachmentField existingItems={items} newFiles={[]} onNewFilesChange={vi.fn()} />);
    expect(screen.getByText('Акт №7')).toBeInTheDocument();
    expect(screen.getByText('Документ із шаблону')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Завантажити' })).toHaveLength(1);
  });
});
