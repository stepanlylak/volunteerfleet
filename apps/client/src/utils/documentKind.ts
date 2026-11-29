import type { DocumentKind } from '@volunteerfleet/shared';

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  upload: 'Файл',
  link: 'Посилання',
  template: 'Шаблон',
};

export const DOCUMENT_KIND_TAG_COLORS: Record<DocumentKind, string> = {
  upload: 'blue',
  link: 'green',
  template: 'gold',
};
