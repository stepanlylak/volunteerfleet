import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, createPool, type Database } from '../../db/client.js';
import {
  documents,
  documentTemplates,
  documentTemplateVersions,
  organizations,
  users,
  vehicles,
} from '../../db/schema/index.js';

// Integration tests for the template-document constraints (CHECK documents_kind_payload,
// FK restrict on template_version_id). They run against the real Postgres (DATABASE_URL)
// inside a transaction that is always rolled back. Skipped when DATABASE_URL is not configured.
const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

class Rollback extends Error {}

const CHECK_VIOLATION = { code: '23514', constraint: 'documents_kind_payload' };
const FK_VIOLATION = { code: '23503' };

describeIfDb('documents: template kind constraints', () => {
  let pool: ReturnType<typeof createPool>;
  let db: Database;

  beforeAll(() => {
    pool = createPool(databaseUrl as string);
    db = createDb(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

  interface SeedContext {
    orgId: string;
    userId: string;
    vehicleId: string;
    versionId: string;
  }

  async function withRollback(fn: (tx: Tx, ctx: SeedContext) => Promise<void>): Promise<void> {
    try {
      await db.transaction(async (tx) => {
        await fn(tx, await seed(tx));
        throw new Rollback();
      });
    } catch (err) {
      if (!(err instanceof Rollback)) throw err;
    }
  }

  // A failing statement aborts the transaction, so each expected failure runs in a savepoint.
  function inSavepoint(tx: Tx, fn: (sp: Tx) => Promise<unknown>): Promise<unknown> {
    return tx.transaction(async (sp) => {
      await fn(sp);
    });
  }

  async function seed(tx: Tx): Promise<SeedContext> {
    const [user] = await tx
      .insert(users)
      .values({
        email: `${randomUUID()}@test.local`,
        passwordHash: 'x',
        fullName: 'Test User',
        role: 'user',
      })
      .returning();
    const userId = user!.id;
    const [org] = await tx
      .insert(organizations)
      .values({ name: `org-${randomUUID()}`, createdBy: userId })
      .returning();
    const orgId = org!.id;
    const [vehicle] = await tx
      .insert(vehicles)
      .values({
        organizationId: orgId,
        identifier: `v-${randomUUID().slice(0, 8)}`,
        brand: 'Ford',
        model: 'Ranger',
        startDate: '2026-01-01',
        status: 'new',
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    const [template] = await tx
      .insert(documentTemplates)
      .values({ organizationId: orgId, name: 'Акт', createdBy: userId, updatedBy: userId })
      .returning();
    const [version] = await tx
      .insert(documentTemplateVersions)
      .values({
        templateId: template!.id,
        version: 2026112901,
        body: '<p>{{ custom.act_number }}</p>',
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return { orgId, userId, vehicleId: vehicle!.id, versionId: version!.id };
  }

  function baseDoc(ctx: SeedContext) {
    return {
      organizationId: ctx.orgId,
      vehicleId: ctx.vehicleId,
      name: 'Акт приймання-передачі',
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    };
  }

  const fieldValues = { vehicle: { vin: 'VIN1' }, custom: { act_number: '1' } };

  it('accepts a template document with version and field values', async () => {
    await withRollback(async (tx, ctx) => {
      const [doc] = await tx
        .insert(documents)
        .values({
          ...baseDoc(ctx),
          kind: 'template',
          templateVersionId: ctx.versionId,
          fieldValues,
        })
        .returning();
      expect(doc!.kind).toBe('template');
      expect(doc!.fieldValues).toEqual(fieldValues);
    });
  });

  it('rejects a template document without template_version_id or field_values', async () => {
    await withRollback(async (tx, ctx) => {
      await expect(
        inSavepoint(tx, (sp) =>
          sp.insert(documents).values({ ...baseDoc(ctx), kind: 'template', fieldValues }),
        ),
      ).rejects.toMatchObject(CHECK_VIOLATION);
      await expect(
        inSavepoint(tx, (sp) =>
          sp
            .insert(documents)
            .values({ ...baseDoc(ctx), kind: 'template', templateVersionId: ctx.versionId }),
        ),
      ).rejects.toMatchObject(CHECK_VIOLATION);
    });
  });

  it('rejects a template document with file_key or url', async () => {
    await withRollback(async (tx, ctx) => {
      const template = {
        ...baseDoc(ctx),
        kind: 'template' as const,
        templateVersionId: ctx.versionId,
        fieldValues,
      };
      await expect(
        inSavepoint(tx, (sp) => sp.insert(documents).values({ ...template, fileKey: 'k' })),
      ).rejects.toMatchObject(CHECK_VIOLATION);
      await expect(
        inSavepoint(tx, (sp) =>
          sp.insert(documents).values({ ...template, url: 'https://example.com' }),
        ),
      ).rejects.toMatchObject(CHECK_VIOLATION);
    });
  });

  it('rejects upload and link documents with template_version_id or field_values', async () => {
    await withRollback(async (tx, ctx) => {
      const upload = { ...baseDoc(ctx), kind: 'upload' as const, fileKey: 'k' };
      const link = { ...baseDoc(ctx), kind: 'link' as const, url: 'https://example.com' };
      for (const doc of [upload, link]) {
        await expect(
          inSavepoint(tx, (sp) =>
            sp.insert(documents).values({ ...doc, templateVersionId: ctx.versionId }),
          ),
        ).rejects.toMatchObject(CHECK_VIOLATION);
        await expect(
          inSavepoint(tx, (sp) => sp.insert(documents).values({ ...doc, fieldValues })),
        ).rejects.toMatchObject(CHECK_VIOLATION);
      }
      await tx.insert(documents).values(upload);
      await tx.insert(documents).values(link);
    });
  });

  it('does not delete a version referenced by a document', async () => {
    await withRollback(async (tx, ctx) => {
      await tx.insert(documents).values({
        ...baseDoc(ctx),
        kind: 'template',
        templateVersionId: ctx.versionId,
        fieldValues,
      });
      await expect(
        inSavepoint(tx, (sp) =>
          sp.delete(documentTemplateVersions).where(eq(documentTemplateVersions.id, ctx.versionId)),
        ),
      ).rejects.toMatchObject(FK_VIOLATION);
    });
  });

  it('rejects a duplicate version number within a template', async () => {
    await withRollback(async (tx, ctx) => {
      const [existing] = await tx
        .select()
        .from(documentTemplateVersions)
        .where(eq(documentTemplateVersions.id, ctx.versionId));
      const copy = {
        templateId: existing!.templateId,
        version: existing!.version,
        body: existing!.body,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      };
      await expect(
        inSavepoint(tx, (sp) => sp.insert(documentTemplateVersions).values(copy)),
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'document_template_versions_template_version_unique',
      });
    });
  });
});
