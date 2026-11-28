import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_TEMPLATE_BODY_MAX_LENGTH,
  TEMPLATE_DOCUMENT_FIELD_VALUES_MAX_LENGTH,
  documentKindSchema,
  documentResponseSchema,
  documentTemplateCreateSchema,
  documentTemplateUpdateSchema,
  documentTemplateVersionCreateSchema,
  documentTemplateVersionUpdateSchema,
  templateDocumentCreateSchema,
  templateDocumentUpdateSchema,
} from '@volunteerfleet/shared';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const emptyValues = { vehicle: {}, custom: {} };

describe('document template contracts', () => {
  describe('template', () => {
    it('requires a name and normalizes empty description to null', () => {
      expect(documentTemplateCreateSchema.safeParse({}).success).toBe(false);
      expect(documentTemplateCreateSchema.parse({ name: ' Акт ', description: ' ' })).toEqual({
        name: 'Акт',
        description: null,
      });
    });

    it('rejects an empty update', () => {
      expect(documentTemplateUpdateSchema.safeParse({}).success).toBe(false);
      expect(documentTemplateUpdateSchema.parse({ name: 'Акт' })).toEqual({ name: 'Акт' });
    });
  });

  describe('version', () => {
    it('accepts an empty body and rejects page parameters', () => {
      expect(documentTemplateVersionCreateSchema.parse({ body: '' })).toEqual({ body: '' });
      expect(
        documentTemplateVersionCreateSchema.safeParse({ body: '', page: { size: 'A4' } }).success,
      ).toBe(false);
    });

    it('keeps copyFromVersionId as an optional reference', () => {
      const parsed = documentTemplateVersionCreateSchema.parse({
        body: '<p></p>',
        copyFromVersionId: uuid(1),
      });
      expect(parsed.copyFromVersionId).toBe(uuid(1));
      expect(
        documentTemplateVersionCreateSchema.safeParse({ copyFromVersionId: uuid(1) }).success,
      ).toBe(false);
    });

    it('limits the body length', () => {
      const body = 'x'.repeat(DOCUMENT_TEMPLATE_BODY_MAX_LENGTH);
      expect(documentTemplateVersionCreateSchema.safeParse({ body }).success).toBe(true);
      expect(documentTemplateVersionCreateSchema.safeParse({ body: `${body}x` }).success).toBe(
        false,
      );
    });

    it('rejects an empty update', () => {
      expect(documentTemplateVersionUpdateSchema.safeParse({}).success).toBe(false);
      expect(documentTemplateVersionUpdateSchema.parse({ body: '' })).toEqual({ body: '' });
    });
  });

  describe('template document', () => {
    const base = { name: 'Акт приймання-передачі', vehicleId: uuid(2) };

    it('accepts empty field values', () => {
      const parsed = templateDocumentCreateSchema.parse({
        ...base,
        templateVersionId: uuid(1),
        fieldValues: emptyValues,
      });
      expect(parsed.fieldValues).toEqual(emptyValues);
    });

    it('requires templateVersionId and fieldValues', () => {
      expect(
        templateDocumentCreateSchema.safeParse({ ...base, fieldValues: emptyValues }).success,
      ).toBe(false);
      expect(
        templateDocumentCreateSchema.safeParse({ ...base, templateVersionId: uuid(1) }).success,
      ).toBe(false);
    });

    it('requires a vehicle or a group', () => {
      expect(
        templateDocumentCreateSchema.safeParse({
          name: 'Акт',
          templateVersionId: uuid(1),
          fieldValues: emptyValues,
        }).success,
      ).toBe(false);
    });

    it('requires both vehicle and custom sections and limits their size', () => {
      expect(
        templateDocumentCreateSchema.safeParse({
          ...base,
          templateVersionId: uuid(1),
          fieldValues: { custom: {} },
        }).success,
      ).toBe(false);
      const tooLarge = {
        vehicle: {},
        custom: { notes: 'x'.repeat(TEMPLATE_DOCUMENT_FIELD_VALUES_MAX_LENGTH) },
      };
      expect(
        templateDocumentCreateSchema.safeParse({
          ...base,
          templateVersionId: uuid(1),
          fieldValues: tooLarge,
        }).success,
      ).toBe(false);
    });

    it('does not validate the values themselves', () => {
      const fieldValues = {
        vehicle: { vin: 'VIN1', year: 2019 },
        custom: { items: [{ name: 'Аптечка', qty: 2 }], signed: true, note: null },
      };
      expect(
        templateDocumentCreateSchema.parse({ ...base, templateVersionId: uuid(1), fieldValues })
          .fieldValues,
      ).toEqual(fieldValues);
    });

    it('rejects an empty update', () => {
      expect(templateDocumentUpdateSchema.safeParse({}).success).toBe(false);
      expect(templateDocumentUpdateSchema.parse({ templateVersionId: uuid(3) })).toEqual({
        templateVersionId: uuid(3),
      });
    });
  });

  describe('document response', () => {
    const response = {
      id: uuid(1),
      name: 'Паспорт',
      kind: 'upload',
      fileKey: 'k',
      url: null,
      mimeType: 'application/pdf',
      sizeBytes: 1,
      vehicleId: uuid(2),
      groupId: null,
      createdBy: { id: uuid(3), fullName: 'A' },
      updatedBy: { id: uuid(3), fullName: 'A' },
      createdAt: '2026-11-29T00:00:00.000Z',
      updatedAt: '2026-11-29T00:00:00.000Z',
      deletedAt: null,
      deletedBy: null,
    };

    it('knows the template kind', () => {
      expect(documentKindSchema.parse('template')).toBe('template');
    });

    it('keeps template fields optional for existing documents', () => {
      expect(documentResponseSchema.safeParse(response).success).toBe(true);
    });

    it('carries template version info and field values', () => {
      const parsed = documentResponseSchema.parse({
        ...response,
        kind: 'template',
        fileKey: null,
        mimeType: null,
        sizeBytes: null,
        templateVersionId: uuid(4),
        templateVersion: {
          id: uuid(4),
          version: 2026112901,
          templateId: uuid(5),
          templateName: 'Акт',
        },
        fieldValues: emptyValues,
      });
      expect(parsed.templateVersion?.version).toBe(2026112901);
      expect(parsed.fieldValues).toEqual(emptyValues);
    });
  });
});
