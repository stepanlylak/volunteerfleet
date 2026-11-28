import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, createPool, type Database } from '../../db/client.js';
import {
  documents,
  documentTemplates,
  organizations,
  users,
  vehicles,
} from '../../db/schema/index.js';
import { ORG_ROLES_KEY } from '../../common/decorators/org-roles.decorator.js';
import { DocumentTemplatesController } from './document-templates.controller.js';
import { DocumentTemplatesService, kyivDateNumber } from './document-templates.service.js';

describe('kyivDateNumber', () => {
  it('uses the Europe/Kyiv calendar date', () => {
    expect(kyivDateNumber(new Date('2026-11-29T12:00:00Z'))).toBe(20261129);
    // 22:30 UTC is already the next day in Kyiv (UTC+2 in winter, UTC+3 in summer).
    expect(kyivDateNumber(new Date('2026-11-29T22:30:00Z'))).toBe(20261130);
    expect(kyivDateNumber(new Date('2026-06-30T21:30:00Z'))).toBe(20260701);
  });
});

describe('DocumentTemplatesController roles', () => {
  const rolesOf = (method: keyof DocumentTemplatesController) =>
    Reflect.getMetadata(ORG_ROLES_KEY, DocumentTemplatesController.prototype[method]) as string[];

  it('allows all org roles to read and only coordinator to mutate', () => {
    for (const method of ['list', 'get', 'getVersion'] as const) {
      expect(rolesOf(method)).toEqual(['coordinator', 'volunteer', 'viewer']);
    }
    for (const method of [
      'create',
      'update',
      'remove',
      'createVersion',
      'updateVersion',
    ] as const) {
      expect(rolesOf(method)).toEqual(['coordinator']);
    }
  });
});

// Integration tests against the real Postgres (DATABASE_URL) inside a transaction that is
// always rolled back. Skipped when DATABASE_URL is not configured.
const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

class Rollback extends Error {}

describeIfDb('DocumentTemplatesService', () => {
  let pool: ReturnType<typeof createPool>;
  let db: Database;

  beforeAll(() => {
    pool = createPool(databaseUrl as string);
    db = createDb(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

  interface SeedContext {
    orgId: string;
    otherOrgId: string;
    userId: string;
    vehicleId: string;
    service: DocumentTemplatesService;
  }

  async function withRollback(fn: (tx: Tx, ctx: SeedContext) => Promise<void>): Promise<void> {
    try {
      await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            email: `${randomUUID()}@test.local`,
            passwordHash: 'x',
            fullName: 'Test User',
            role: 'user',
          })
          .returning();
        const [org] = await tx
          .insert(organizations)
          .values({ name: `org-${randomUUID()}`, createdBy: user!.id })
          .returning();
        const [otherOrg] = await tx
          .insert(organizations)
          .values({ name: `org-${randomUUID()}`, createdBy: user!.id })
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
            createdBy: user!.id,
            updatedBy: user!.id,
          })
          .returning();
        await fn(tx, {
          orgId: org!.id,
          otherOrgId: otherOrg!.id,
          userId: user!.id,
          vehicleId: vehicle!.id,
          service: new DocumentTemplatesService(tx as unknown as Database),
        });
        throw new Rollback();
      });
    } catch (err) {
      if (!(err instanceof Rollback)) throw err;
    }
  }

  function setNow(iso: string): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
  }

  async function insertTemplateDocument(
    tx: Tx,
    ctx: SeedContext,
    versionId: string,
    deleted = false,
  ): Promise<void> {
    await tx.insert(documents).values({
      organizationId: ctx.orgId,
      vehicleId: ctx.vehicleId,
      name: 'Акт',
      kind: 'template',
      templateVersionId: versionId,
      fieldValues: { vehicle: {}, custom: {} },
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
      ...(deleted ? { deletedAt: new Date(), deletedBy: ctx.userId } : {}),
    });
  }

  it('creates a template with an empty first version', async () => {
    await withRollback(async (_tx, ctx) => {
      setNow('2026-11-29T10:00:00Z');
      const created = await ctx.service.create(
        { name: 'Акт', description: null },
        ctx.userId,
        ctx.orgId,
      );
      expect(created.name).toBe('Акт');
      expect(created.versions).toHaveLength(1);
      expect(created.versions[0]!.version).toBe(2026112901);
      expect(created.latestVersion?.version).toBe(2026112901);

      const version = await ctx.service.getVersion(created.id, created.versions[0]!.id, ctx.orgId);
      expect(version.body).toBe('');
    });
  });

  it('numbers versions per Kyiv day: next in the same day, restart on a new day', async () => {
    await withRollback(async (_tx, ctx) => {
      setNow('2026-11-29T10:00:00Z');
      const { id } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      const second = await ctx.service.createVersion(
        id,
        { body: '<p>2</p>' },
        ctx.userId,
        ctx.orgId,
      );
      expect(second.version).toBe(2026112902);
      expect(second.body).toBe('<p>2</p>');

      setNow('2026-11-29T22:30:00Z');
      const nextDay = await ctx.service.createVersion(
        id,
        { body: '<p>3</p>' },
        ctx.userId,
        ctx.orgId,
      );
      expect(nextDay.version).toBe(2026113001);

      const details = await ctx.service.get(id, ctx.orgId);
      expect(details.versions.map((v) => v.version)).toEqual([2026113001, 2026112902, 2026112901]);
      expect(details.latestVersion?.version).toBe(2026113001);
    });
  });

  it('keeps version numbers independent between templates', async () => {
    await withRollback(async (_tx, ctx) => {
      setNow('2026-11-29T10:00:00Z');
      const first = await ctx.service.create({ name: 'A' }, ctx.userId, ctx.orgId);
      const second = await ctx.service.create({ name: 'B' }, ctx.userId, ctx.orgId);
      expect(first.versions[0]!.version).toBe(2026112901);
      expect(second.versions[0]!.version).toBe(2026112901);
    });
  });

  it('updates the body of any version', async () => {
    await withRollback(async (_tx, ctx) => {
      const { id, versions } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      const body = '<style>@page { size: A4 landscape; }</style><h1>Акт</h1>';
      const updated = await ctx.service.updateVersion(
        id,
        versions[0]!.id,
        { body },
        ctx.userId,
        ctx.orgId,
      );
      expect(updated.body).toBe(body);
    });
  });

  it('counts only non-deleted documents per version', async () => {
    await withRollback(async (tx, ctx) => {
      const { id, versions } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      const versionId = versions[0]!.id;
      await insertTemplateDocument(tx, ctx, versionId);
      await insertTemplateDocument(tx, ctx, versionId);
      await insertTemplateDocument(tx, ctx, versionId, true);

      expect((await ctx.service.get(id, ctx.orgId)).versions[0]!.documentsCount).toBe(2);
      expect((await ctx.service.getVersion(id, versionId, ctx.orgId)).documentsCount).toBe(2);
    });
  });

  it('isolates templates by organization', async () => {
    await withRollback(async (_tx, ctx) => {
      const { id, versions } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      const versionId = versions[0]!.id;
      const other = ctx.otherOrgId;

      expect((await ctx.service.list({ page: 1, pageSize: 20 }, other)).total).toBe(0);
      await expect(ctx.service.get(id, other)).rejects.toMatchObject({ status: 404 });
      await expect(ctx.service.getVersion(id, versionId, other)).rejects.toMatchObject({
        status: 404,
      });
      await expect(ctx.service.update(id, { name: 'X' }, ctx.userId, other)).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        ctx.service.createVersion(id, { body: '' }, ctx.userId, other),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        ctx.service.updateVersion(id, versionId, { body: 'x' }, ctx.userId, other),
      ).rejects.toMatchObject({ status: 404 });
      await expect(ctx.service.remove(id, ctx.userId, other)).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  it('lists active templates with search and the latest version', async () => {
    await withRollback(async (_tx, ctx) => {
      setNow('2026-11-29T10:00:00Z');
      await ctx.service.create({ name: 'Акт приймання' }, ctx.userId, ctx.orgId);
      const removed = await ctx.service.create({ name: 'Акт старий' }, ctx.userId, ctx.orgId);
      await ctx.service.create({ name: 'Довіреність' }, ctx.userId, ctx.orgId);
      await ctx.service.remove(removed.id, ctx.userId, ctx.orgId);

      const all = await ctx.service.list({ page: 1, pageSize: 20 }, ctx.orgId);
      expect(all.items.map((t) => t.name)).toEqual(['Акт приймання', 'Довіреність']);
      expect(all.items[0]!.latestVersion?.version).toBe(2026112901);

      const found = await ctx.service.list({ page: 1, pageSize: 20, search: 'акт' }, ctx.orgId);
      expect(found.items.map((t) => t.name)).toEqual(['Акт приймання']);
    });
  });

  it('soft-deletes a template: hidden and not editable, versions stay readable', async () => {
    await withRollback(async (tx, ctx) => {
      const { id, versions } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      const versionId = versions[0]!.id;
      await ctx.service.remove(id, ctx.userId, ctx.orgId);

      const [row] = await tx.select().from(documentTemplates).where(eq(documentTemplates.id, id));
      expect(row!.deletedAt).not.toBeNull();
      expect(row!.deletedBy).toBe(ctx.userId);

      await expect(ctx.service.get(id, ctx.orgId)).rejects.toMatchObject({ status: 404 });
      await expect(
        ctx.service.update(id, { name: 'X' }, ctx.userId, ctx.orgId),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        ctx.service.createVersion(id, { body: '' }, ctx.userId, ctx.orgId),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        ctx.service.updateVersion(id, versionId, { body: 'x' }, ctx.userId, ctx.orgId),
      ).rejects.toMatchObject({ status: 404 });
      await expect(ctx.service.remove(id, ctx.userId, ctx.orgId)).rejects.toMatchObject({
        status: 404,
      });
      expect((await ctx.service.getVersion(id, versionId, ctx.orgId)).id).toBe(versionId);
    });
  });

  it('refuses to delete a template used by active documents', async () => {
    await withRollback(async (tx, ctx) => {
      const { id, versions } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      await insertTemplateDocument(tx, ctx, versions[0]!.id);
      await insertTemplateDocument(tx, ctx, versions[0]!.id, true);

      await expect(ctx.service.remove(id, ctx.userId, ctx.orgId)).rejects.toMatchObject({
        status: 409,
        response: { code: 'DOCUMENT_TEMPLATE_IN_USE', documentsCount: 1 },
      });
    });
  });

  it('allows deleting a template whose documents are all deleted', async () => {
    await withRollback(async (tx, ctx) => {
      const { id, versions } = await ctx.service.create({ name: 'Акт' }, ctx.userId, ctx.orgId);
      await insertTemplateDocument(tx, ctx, versions[0]!.id, true);
      await ctx.service.remove(id, ctx.userId, ctx.orgId);
      await expect(ctx.service.get(id, ctx.orgId)).rejects.toMatchObject({ status: 404 });
    });
  });

  it('returns 404 for a version of another template', async () => {
    await withRollback(async (_tx, ctx) => {
      const a = await ctx.service.create({ name: 'A' }, ctx.userId, ctx.orgId);
      const b = await ctx.service.create({ name: 'B' }, ctx.userId, ctx.orgId);
      await expect(
        ctx.service.getVersion(a.id, b.versions[0]!.id, ctx.orgId),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        ctx.service.updateVersion(a.id, b.versions[0]!.id, { body: 'x' }, ctx.userId, ctx.orgId),
      ).rejects.toMatchObject({ status: 404 });
    });
  });
});
