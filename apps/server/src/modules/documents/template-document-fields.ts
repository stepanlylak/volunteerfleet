import type { DocumentResponse, TemplateDocumentFieldValues } from '@volunteerfleet/shared';

// Relation for db.query.documents `with`, shared by every DocumentResponse mapper.
export const templateVersionRelation = {
  columns: { id: true, version: true, templateId: true },
  with: { template: { columns: { name: true } } },
} as const;

export interface TemplateVersionRelationRow {
  id: string;
  version: number;
  templateId: string;
  template: { name: string };
}

export function toTemplateDocumentFields(row: {
  templateVersionId: string | null;
  fieldValues: unknown;
  templateVersion?: TemplateVersionRelationRow | null;
}): Pick<DocumentResponse, 'templateVersionId' | 'templateVersion' | 'fieldValues'> {
  return {
    templateVersionId: row.templateVersionId,
    templateVersion: row.templateVersion
      ? {
          id: row.templateVersion.id,
          version: row.templateVersion.version,
          templateId: row.templateVersion.templateId,
          templateName: row.templateVersion.template.name,
        }
      : null,
    fieldValues: (row.fieldValues as TemplateDocumentFieldValues | null) ?? null,
  };
}
