import { z } from 'zod';
import { nonEmptyString, uuidSchema } from './common.js';
import { documentUserInfoSchema } from './document.js';
import { pageQuerySchema, pageResultSchema } from './pagination.js';

// Base64 images are allowed inside the template body, hence the generous limit.
export const DOCUMENT_TEMPLATE_BODY_MAX_LENGTH = 1_000_000;

const emptyToNull = (value: string): string | null => (value === '' ? null : value);

const templateNameSchema = nonEmptyString.max(255);
const templateDescriptionSchema = z
  .string()
  .trim()
  .max(2000)
  .transform(emptyToNull)
  .nullable()
  .optional();
const templateBodySchema = z.string().max(DOCUMENT_TEMPLATE_BODY_MAX_LENGTH);

// --- Templates --------------------------------------------------------------

export const documentTemplateCreateSchema = z
  .object({
    name: templateNameSchema,
    description: templateDescriptionSchema,
  })
  .strict();
export type DocumentTemplateCreate = z.infer<typeof documentTemplateCreateSchema>;

export const documentTemplateUpdateSchema = z
  .object({
    name: templateNameSchema.optional(),
    description: templateDescriptionSchema,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type DocumentTemplateUpdate = z.infer<typeof documentTemplateUpdateSchema>;

// --- Versions ---------------------------------------------------------------

export const documentTemplateVersionParamsSchema = z
  .object({
    id: uuidSchema,
    versionId: uuidSchema,
  })
  .strict();
export type DocumentTemplateVersionParams = z.infer<typeof documentTemplateVersionParamsSchema>;

// Page size, orientation and margins live in the template body (CSS @page).
// The client always sends the full body; copyFromVersionId only records the source.
export const documentTemplateVersionCreateSchema = z
  .object({
    body: templateBodySchema,
    copyFromVersionId: uuidSchema.optional(),
  })
  .strict();
export type DocumentTemplateVersionCreate = z.infer<typeof documentTemplateVersionCreateSchema>;

export const documentTemplateVersionUpdateSchema = z
  .object({
    body: templateBodySchema,
  })
  .strict();
export type DocumentTemplateVersionUpdate = z.infer<typeof documentTemplateVersionUpdateSchema>;

export const documentTemplateVersionSummarySchema = z.object({
  id: uuidSchema,
  templateId: uuidSchema,
  version: z.number().int(),
  documentsCount: z.number().int().min(0),
  createdBy: documentUserInfoSchema,
  updatedBy: documentUserInfoSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentTemplateVersionSummary = z.infer<typeof documentTemplateVersionSummarySchema>;

export const documentTemplateVersionResponseSchema = documentTemplateVersionSummarySchema.extend({
  body: z.string(),
});
export type DocumentTemplateVersionResponse = z.infer<typeof documentTemplateVersionResponseSchema>;

// --- Template responses -----------------------------------------------------

export const documentTemplateLatestVersionSchema = z.object({
  id: uuidSchema,
  version: z.number().int(),
  updatedAt: z.string(),
});
export type DocumentTemplateLatestVersion = z.infer<typeof documentTemplateLatestVersionSchema>;

export const documentTemplateResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  latestVersion: documentTemplateLatestVersionSchema.nullable(),
  createdBy: documentUserInfoSchema,
  updatedBy: documentUserInfoSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentTemplateResponse = z.infer<typeof documentTemplateResponseSchema>;

export const documentTemplateDetailsResponseSchema = documentTemplateResponseSchema.extend({
  versions: z.array(documentTemplateVersionSummarySchema),
});
export type DocumentTemplateDetailsResponse = z.infer<typeof documentTemplateDetailsResponseSchema>;

export const documentTemplateListQuerySchema = pageQuerySchema;
export type DocumentTemplateListQuery = z.infer<typeof documentTemplateListQuerySchema>;

export const documentTemplateListResponseSchema = pageResultSchema(documentTemplateResponseSchema);
export type DocumentTemplateListResponse = z.infer<typeof documentTemplateListResponseSchema>;
