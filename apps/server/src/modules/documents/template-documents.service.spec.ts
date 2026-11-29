import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JwtPayload } from '@volunteerfleet/shared';
import { createDb, createPool, type Database } from '../../db/client.js';
import {
  documentGroups,
  documents,
  organizations,
  users,
  vehicles,
} from '../../db/schema/index.js';
import { ORG_ROLES_KEY } from '../../common/decorators/org-roles.decorator.js';
import { DashboardService } from '../dashboard/dashboard.service.js';
import { DocumentGroupsService } from '../document-groups/document-groups.service.js';
import { DocumentTemplatesService } from '../document-templates/document-templates.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

describe('DocumentsController template routes roles', () => {
  const rolesOf = (method: keyof DocumentsController) =>
    Reflect.getMetadata(ORG_ROLES_KEY, DocumentsController.prototype[method]) as string[];

  it('allows coordinator and volunteer to create and update template documents', () => {
    expect(rolesOf('createFromTemplate')).toEqual(['coordinator', 'volunteer']);
    expect(rolesOf('updateTemplate')).toEqual(['coordinator', 'volunteer']);
  });
});

// Integration tests against the real Postgres (DATABASE_URL) inside a transaction that is
// always rolled back. Skipped when DATABASE_URL is not configured.
const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

class Rollback extends Error {}

const values = { vehicle: { vin: 'VIN1' }, custom: { act_number: '7' } };

describeIfDb('DocumentsService: template documents', () => {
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
    otherOrgId: string;
    userId: string;
    vehicleId: string;
    coordinator: JwtPayload;
    documents: DocumentsService;
    templates: DocumentTemplatesService;
    groups: DocumentGroupsService;
    txDb: Database;
  }

  async function insertUser(tx: Tx): Promise<string> {
    const [user] = await tx
      .insert(users)
      .values({
        email: `${randomUUID()}@test.local`,
        passwordHash: 'x',
        fullName: 'Test User',
        role: 'user',
      })
      .returning();
    return user!.id;
  }

  async function withRollback(fn: (tx: Tx, ctx: SeedContext) => Promise<void>): Promise<void> {
    try {
      await db.transaction(async (tx) => {
        const userId = await insertUser(tx);
        const [org] = await tx
          .insert(organizations)
          .values({ name: `org-${randomUUID()}`, createdBy: userId })
          .returning();
        const [otherOrg] = await tx
          .insert(organizations)
          .values({ name: `org-${randomUUID()}`, createdBy: userId })
          .returning();
        const [vehicle] = await tx
          .insert(vehicles)
          .values({
            organizationId: org!.id,
            identifier: `v-${randomUUID().slice(0, 8)}`,
            brand: 'Ford',
            model: 'Ranger',
            startDate: '2026-01-01',
            status: 'new',
            createdBy: userId,
            updatedBy: userId,
          })
          .returning();
        const txDb = tx as unknown as Database;
        const documentsService = new DocumentsService(txDb, {} as never);
        await fn(tx, {
          orgId: org!.id,
          otherOrgId: otherOrg!.id,
          userId,
          vehicleId: vehicle!.id,
          coordinator: { sub: userId, orgRole: 'coordinator', activeOrgId: org!.id } as JwtPayload,
          documents: documentsService,
          templates: new DocumentTemplatesService(txDb),
          groups: new DocumentGroupsService(txDb, documentsService),
          txDb,
        });
        throw new Rollback();
      });
    } catch (err) {
      if (!(err instanceof Rollback)) throw err;
    }
  }

  async function createTemplate(ctx: SeedContext, orgId = ctx.orgId, name = 'Акт') {
    const template = await ctx.templates.create({ name }, ctx.userId, orgId);
    return { templateId: template.id, versionId: template.versions[0]!.id };
  }

  async function createDoc(ctx: SeedContext, versionId: string, extra = {}) {
    return ctx.documents.createFromTemplate(
      {
        name: 'Акт приймання-передачі',
        templateVersionId: versionId,
        fieldValues: values,
        vehicleId: ctx.vehicleId,
        ...extra,
      },
      ctx.userId,
      ctx.orgId,
    );
  }

  it('creates and reads a template document with version info and field values', async () => {
    await withRollback(async (_tx, ctx) => {
      const { templateId, versionId } = await createTemplate(ctx);
      const created = await createDoc(ctx, versionId);

      expect(created.kind).toBe('template');
      expect(created.fileKey).toBeNull();
      expect(created.url).toBeNull();
      expect(created.templateVersionId).toBe(versionId);
      expect(created.templateVersion).toMatchObject({
        id: versionId,
        templateId,
        templateName: 'Акт',
      });
      expect(created.fieldValues).toEqual(values);

      const list = await ctx.documents.list(
        {
          page: 1,
          pageSize: 20,
          vehicleId: ctx.vehicleId,
          excludeStatusBound: false,
          includeDeleted: false,
        },
        'coordinator',
        ctx.orgId,
      );
      expect(list.items.map((d) => d.id)).toEqual([created.id]);
      expect(list.items[0]!.templateVersion?.templateName).toBe('Акт');

      const templateDetails = await ctx.templates.get(templateId, ctx.orgId);
      expect(templateDetails.versions[0]!.documentsCount).toBe(1);
    });
  });

  it('leaves template fields empty for upload and link documents', async () => {
    await withRollback(async (_tx, ctx) => {
      const link = await ctx.documents.createLink(
        { name: 'Сайт', url: 'https://example.com', vehicleId: ctx.vehicleId },
        ctx.userId,
        ctx.orgId,
      );
      expect(link.templateVersionId).toBeNull();
      expect(link.templateVersion).toBeNull();
      expect(link.fieldValues).toBeNull();
    });
  });

  it('rejects a version of another organization or of a deleted template', async () => {
    await withRollback(async (_tx, ctx) => {
      const foreign = await createTemplate(ctx, ctx.otherOrgId);
      await expect(createDoc(ctx, foreign.versionId)).rejects.toMatchObject({ status: 404 });

      const removed = await createTemplate(ctx);
      await ctx.templates.remove(removed.templateId, ctx.userId, ctx.orgId);
      await expect(createDoc(ctx, removed.versionId)).rejects.toMatchObject({ status: 404 });
    });
  });

  it('creates a template document inside a group and moves it to another group', async () => {
    await withRollback(async (tx, ctx) => {
      const { versionId } = await createTemplate(ctx);
      const [first] = await tx
        .insert(documentGroups)
        .values({
          organizationId: ctx.orgId,
          vehicleId: ctx.vehicleId,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();
      const [second] = await tx
        .insert(documentGroups)
        .values({
          organizationId: ctx.orgId,
          vehicleId: ctx.vehicleId,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();

      const doc = await createDoc(ctx, versionId, { vehicleId: null, groupId: first!.id });
      expect(doc.groupId).toBe(first!.id);

      const moved = await ctx.groups.moveDocument(second!.id, doc.id, ctx.orgId);
      expect(moved.documents.map((d) => d.id)).toContain(doc.id);
      expect(moved.documents.find((d) => d.id === doc.id)?.kind).toBe('template');
    });
  });

  it('updates name, field values and version within the same template', async () => {
    await withRollback(async (_tx, ctx) => {
      const { templateId, versionId } = await createTemplate(ctx);
      const next = await ctx.templates.createVersion(
        templateId,
        { body: '<p>v2</p>' },
        ctx.userId,
        ctx.orgId,
      );
      const doc = await createDoc(ctx, versionId);

      const newValues = { vehicle: { vin: 'VIN2' }, custom: {} };
      const updated = await ctx.documents.updateTemplate(
        doc.id,
        { name: 'Акт №8', fieldValues: newValues, templateVersionId: next.id },
        ctx.coordinator,
        ctx.orgId,
      );
      expect(updated.name).toBe('Акт №8');
      expect(updated.fieldValues).toEqual(newValues);
      expect(updated.templateVersionId).toBe(next.id);
      expect(updated.templateVersion?.version).toBe(next.version);
    });
  });

  it('rejects a version of another template (400) or another organization (404)', async () => {
    await withRollback(async (_tx, ctx) => {
      const { versionId } = await createTemplate(ctx);
      const other = await createTemplate(ctx, ctx.orgId, 'Довіреність');
      const foreign = await createTemplate(ctx, ctx.otherOrgId);
      const doc = await createDoc(ctx, versionId);

      await expect(
        ctx.documents.updateTemplate(
          doc.id,
          { templateVersionId: other.versionId },
          ctx.coordinator,
          ctx.orgId,
        ),
      ).rejects.toMatchObject({
        status: 400,
        response: { code: 'TEMPLATE_VERSION_FROM_ANOTHER_TEMPLATE' },
      });
      await expect(
        ctx.documents.updateTemplate(
          doc.id,
          { templateVersionId: foreign.versionId },
          ctx.coordinator,
          ctx.orgId,
        ),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  it('refuses template updates for upload and link documents', async () => {
    await withRollback(async (_tx, ctx) => {
      const link = await ctx.documents.createLink(
        { name: 'Сайт', url: 'https://example.com', vehicleId: ctx.vehicleId },
        ctx.userId,
        ctx.orgId,
      );
      await expect(
        ctx.documents.updateTemplate(link.id, { name: 'X' }, ctx.coordinator, ctx.orgId),
      ).rejects.toMatchObject({ status: 409, response: { code: 'NOT_A_TEMPLATE_DOCUMENT' } });
    });
  });

  it('lets a volunteer update only their own template documents', async () => {
    await withRollback(async (tx, ctx) => {
      const { versionId } = await createTemplate(ctx);
      const doc = await createDoc(ctx, versionId);
      const volunteer = {
        sub: await insertUser(tx),
        orgRole: 'volunteer',
        activeOrgId: ctx.orgId,
      } as JwtPayload;
      await expect(
        ctx.documents.updateTemplate(doc.id, { name: 'X' }, volunteer, ctx.orgId),
      ).rejects.toMatchObject({ status: 403 });
    });
  });

  it('does not let the generic and upload updates turn a template document into a file or link', async () => {
    await withRollback(async (_tx, ctx) => {
      const { versionId } = await createTemplate(ctx);
      const doc = await createDoc(ctx, versionId);
      await expect(
        ctx.documents.update(doc.id, { url: 'https://example.com' }, ctx.coordinator, ctx.orgId),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        ctx.documents.replaceUpload(
          doc.id,
          undefined,
          { name: 'X' },
          ctx.coordinator,
          1024,
          ctx.orgId,
        ),
      ).rejects.toMatchObject({
        status: 400,
        response: { message: 'TEMPLATE_DOCUMENT_FILE_CANNOT_BE_UPDATED' },
      });

      const renamed = await ctx.documents.update(
        doc.id,
        { name: 'Новий акт' },
        ctx.coordinator,
        ctx.orgId,
      );
      expect(renamed.kind).toBe('template');
      expect(renamed.name).toBe('Новий акт');
      expect(renamed.templateVersionId).toBe(versionId);
    });
  });

  it('answers download with 409 for template documents and keeps links working', async () => {
    await withRollback(async (_tx, ctx) => {
      const { versionId } = await createTemplate(ctx);
      const doc = await createDoc(ctx, versionId);
      await expect(ctx.documents.getDownload(doc.id, ctx.orgId)).rejects.toMatchObject({
        status: 409,
        response: { code: 'TEMPLATE_DOCUMENT_HAS_NO_FILE' },
      });

      const link = await ctx.documents.createLink(
        { name: 'Сайт', url: 'https://example.com', vehicleId: ctx.vehicleId },
        ctx.userId,
        ctx.orgId,
      );
      expect(await ctx.documents.getDownload(link.id, ctx.orgId)).toEqual({
        kind: 'link',
        url: 'https://example.com',
      });
    });
  });

  it('soft-deletes and restores a template document', async () => {
    await withRollback(async (_tx, ctx) => {
      const { templateId, versionId } = await createTemplate(ctx);
      const doc = await createDoc(ctx, versionId);

      await ctx.documents.softDelete(doc.id, ctx.coordinator, ctx.orgId);
      await expect(ctx.documents.findById(doc.id, ctx.orgId)).rejects.toMatchObject({
        status: 404,
      });
      expect((await ctx.templates.get(templateId, ctx.orgId)).versions[0]!.documentsCount).toBe(0);

      const restored = await ctx.documents.restore(doc.id, ctx.userId, ctx.orgId);
      expect(restored.kind).toBe('template');
      expect(restored.fieldValues).toEqual(values);
      expect(restored.deletedAt).toBeNull();
    });
  });

  it('includes template documents in the vehicle report and dashboard counters', async () => {
    await withRollback(async (tx, ctx) => {
      const { versionId } = await createTemplate(ctx);
      const doc = await createDoc(ctx, versionId);
      await tx.insert(documents).values({
        organizationId: ctx.orgId,
        vehicleId: ctx.vehicleId,
        name: 'Паспорт',
        kind: 'link',
        url: 'https://example.com',
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      });

      const reports = new ReportsService(
        ctx.txDb,
        { getRate: () => 1 } as never,
        { getAlertsForVehicle: async () => [] } as never,
      );
      const report = await reports.getVehicleReport(ctx.vehicleId, ctx.orgId);
      const reported = report.documents.find((d) => d.id === doc.id);
      expect(reported?.kind).toBe('template');
      expect(reported?.templateVersion?.templateName).toBe('Акт');
      expect(reported?.fieldValues).toEqual(values);

      const stats = await new DashboardService(ctx.txDb).getStats(ctx.orgId);
      expect(stats.documentsTotal).toBe(2);
    });
  });
});
