import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, between, desc, eq, ilike, inArray, isNull, max, sql } from 'drizzle-orm';
import {
  type DocumentTemplateCreate,
  type DocumentTemplateDetailsResponse,
  type DocumentTemplateLatestVersion,
  type DocumentTemplateListQuery,
  type DocumentTemplateListResponse,
  type DocumentTemplateResponse,
  type DocumentTemplateUpdate,
  type DocumentTemplateVersionCreate,
  type DocumentTemplateVersionResponse,
  type DocumentTemplateVersionSummary,
  type DocumentTemplateVersionUpdate,
  type DocumentUserInfo,
} from '@volunteerfleet/shared';
import type { Database } from '../../db/client.js';
import { DB } from '../../db/db.module.js';
import { documents, documentTemplates, documentTemplateVersions } from '../../db/schema/index.js';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type DbOrTx = Database | Tx;

type TemplateRow = typeof documentTemplates.$inferSelect;
type VersionRow = typeof documentTemplateVersions.$inferSelect;
type UserRef = { id: string; fullName: string };
type WithUsers<T> = T & { createdByUser: UserRef; updatedByUser: UserRef };

const VERSION_UNIQUE_CONSTRAINT = 'document_template_versions_template_version_unique';
const VERSION_INSERT_ATTEMPTS = 3;
const VERSIONS_PER_DAY = 99;

const userColumns = { columns: { id: true, fullName: true } } as const;

const kyivDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

// YYYYMMDD of the given moment in Europe/Kyiv.
export function kyivDateNumber(now: Date): number {
  return Number(kyivDateFormat.format(now).replaceAll('-', ''));
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; constraint?: unknown };
  return candidate.code === '23505' && candidate.constraint === constraint;
}

function activeTemplateWhere(id: string, organizationId: string) {
  return and(
    eq(documentTemplates.id, id),
    eq(documentTemplates.organizationId, organizationId),
    isNull(documentTemplates.deletedAt),
  );
}

@Injectable()
export class DocumentTemplatesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(
    query: DocumentTemplateListQuery,
    organizationId: string,
  ): Promise<DocumentTemplateListResponse> {
    const { page, pageSize, search } = query;
    const where = and(
      eq(documentTemplates.organizationId, organizationId),
      isNull(documentTemplates.deletedAt),
      search ? ilike(documentTemplates.name, `%${search}%`) : undefined,
    );

    const [countRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(documentTemplates)
      .where(where);
    const total = countRow?.count ?? 0;

    const rows = await this.db.query.documentTemplates.findMany({
      where,
      with: { createdByUser: userColumns, updatedByUser: userColumns },
      orderBy: [asc(documentTemplates.name), asc(documentTemplates.createdAt)],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    const latest = await this.latestVersions(rows.map((row) => row.id));

    return {
      items: rows.map((row) => this.toTemplateResponse(row, latest.get(row.id) ?? null)),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async get(id: string, organizationId: string): Promise<DocumentTemplateDetailsResponse> {
    const template = await this.findActiveTemplate(this.db, id, organizationId);
    const versions = await this.db.query.documentTemplateVersions.findMany({
      where: eq(documentTemplateVersions.templateId, id),
      columns: { body: false },
      with: { createdByUser: userColumns, updatedByUser: userColumns },
      orderBy: [desc(documentTemplateVersions.version)],
    });
    const counts = await this.documentsCounts(versions.map((version) => version.id));
    const summaries = versions.map((version) =>
      this.toVersionSummary(version, counts.get(version.id) ?? 0),
    );
    const latest = versions[0];

    return {
      ...this.toTemplateResponse(
        template,
        latest
          ? { id: latest.id, version: latest.version, updatedAt: latest.updatedAt.toISOString() }
          : null,
      ),
      versions: summaries,
    };
  }

  async create(
    input: DocumentTemplateCreate,
    userId: string,
    organizationId: string,
  ): Promise<DocumentTemplateDetailsResponse> {
    const templateId = await this.db.transaction(async (tx) => {
      const [template] = await tx
        .insert(documentTemplates)
        .values({
          organizationId,
          name: input.name,
          description: input.description ?? null,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning({ id: documentTemplates.id });
      await this.insertVersion(tx, template!.id, '', userId);
      return template!.id;
    });
    return this.get(templateId, organizationId);
  }

  async update(
    id: string,
    input: DocumentTemplateUpdate,
    userId: string,
    organizationId: string,
  ): Promise<DocumentTemplateDetailsResponse> {
    await this.findActiveTemplate(this.db, id, organizationId);
    await this.db
      .update(documentTemplates)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedBy: userId,
      })
      .where(eq(documentTemplates.id, id));
    return this.get(id, organizationId);
  }

  // Blocked while active documents use any version: they must be moved to another version first.
  async remove(id: string, userId: string, organizationId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Serialize the usage check with document writes referencing this template.
      const [template] = await tx
        .select({ id: documentTemplates.id })
        .from(documentTemplates)
        .where(activeTemplateWhere(id, organizationId))
        .for('update');
      if (!template) throw new NotFoundException(`Document template ${id} not found`);

      const [usage] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(documents)
        .innerJoin(
          documentTemplateVersions,
          eq(documentTemplateVersions.id, documents.templateVersionId),
        )
        .where(and(eq(documentTemplateVersions.templateId, id), isNull(documents.deletedAt)));
      const documentsCount = usage?.count ?? 0;
      if (documentsCount > 0) {
        throw new ConflictException({
          code: 'DOCUMENT_TEMPLATE_IN_USE',
          message: 'Template is used by documents',
          documentsCount,
        });
      }
      await tx
        .update(documentTemplates)
        .set({ deletedAt: new Date(), deletedBy: userId, updatedBy: userId })
        .where(eq(documentTemplates.id, id));
    });
  }

  // Readable for a deleted template too: restored documents still render from their version.
  async getVersion(
    id: string,
    versionId: string,
    organizationId: string,
  ): Promise<DocumentTemplateVersionResponse> {
    const version = await this.db.query.documentTemplateVersions.findFirst({
      where: and(
        eq(documentTemplateVersions.id, versionId),
        eq(documentTemplateVersions.templateId, id),
      ),
      with: {
        template: { columns: { organizationId: true } },
        createdByUser: userColumns,
        updatedByUser: userColumns,
      },
    });
    if (!version || version.template.organizationId !== organizationId) {
      throw new NotFoundException(`Document template version ${versionId} not found`);
    }
    const counts = await this.documentsCounts([version.id]);
    return {
      ...this.toVersionSummary(version, counts.get(version.id) ?? 0),
      body: version.body,
    };
  }

  // copyFromVersionId only tells where the client copied the body from; it is not stored.
  async createVersion(
    id: string,
    input: DocumentTemplateVersionCreate,
    userId: string,
    organizationId: string,
  ): Promise<DocumentTemplateVersionResponse> {
    await this.findActiveTemplate(this.db, id, organizationId);
    for (let attempt = 1; ; attempt++) {
      try {
        const versionId = await this.db.transaction((tx) =>
          this.insertVersion(tx, id, input.body, userId),
        );
        return this.getVersion(id, versionId, organizationId);
      } catch (error) {
        if (
          attempt < VERSION_INSERT_ATTEMPTS &&
          isUniqueViolation(error, VERSION_UNIQUE_CONSTRAINT)
        ) {
          continue;
        }
        throw error;
      }
    }
  }

  async updateVersion(
    id: string,
    versionId: string,
    input: DocumentTemplateVersionUpdate,
    userId: string,
    organizationId: string,
  ): Promise<DocumentTemplateVersionResponse> {
    await this.findActiveTemplate(this.db, id, organizationId);
    const updated = await this.db
      .update(documentTemplateVersions)
      .set({ body: input.body, updatedBy: userId })
      .where(
        and(
          eq(documentTemplateVersions.id, versionId),
          eq(documentTemplateVersions.templateId, id),
        ),
      )
      .returning({ id: documentTemplateVersions.id });
    if (updated.length === 0) {
      throw new NotFoundException(`Document template version ${versionId} not found`);
    }
    return this.getVersion(id, versionId, organizationId);
  }

  private async insertVersion(
    tx: DbOrTx,
    templateId: string,
    body: string,
    userId: string,
  ): Promise<string> {
    const dayBase = kyivDateNumber(new Date()) * 100;
    const [lastToday] = await tx
      .select({ version: max(documentTemplateVersions.version) })
      .from(documentTemplateVersions)
      .where(
        and(
          eq(documentTemplateVersions.templateId, templateId),
          between(documentTemplateVersions.version, dayBase + 1, dayBase + VERSIONS_PER_DAY),
        ),
      );
    const version = (lastToday?.version ?? dayBase) + 1;
    if (version > dayBase + VERSIONS_PER_DAY) {
      throw new ConflictException({
        code: 'DOCUMENT_TEMPLATE_VERSION_LIMIT',
        message: `No more than ${VERSIONS_PER_DAY} versions per day`,
      });
    }
    const [row] = await tx
      .insert(documentTemplateVersions)
      .values({
        templateId,
        version,
        body,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning({ id: documentTemplateVersions.id });
    return row!.id;
  }

  private async findActiveTemplate(
    db: DbOrTx,
    id: string,
    organizationId: string,
  ): Promise<WithUsers<TemplateRow>> {
    const template = await db.query.documentTemplates.findFirst({
      where: activeTemplateWhere(id, organizationId),
      with: { createdByUser: userColumns, updatedByUser: userColumns },
    });
    if (!template) throw new NotFoundException(`Document template ${id} not found`);
    return template;
  }

  private async latestVersions(
    templateIds: string[],
  ): Promise<Map<string, DocumentTemplateLatestVersion>> {
    const result = new Map<string, DocumentTemplateLatestVersion>();
    if (templateIds.length === 0) return result;
    const rows = await this.db
      .selectDistinctOn([documentTemplateVersions.templateId], {
        templateId: documentTemplateVersions.templateId,
        id: documentTemplateVersions.id,
        version: documentTemplateVersions.version,
        updatedAt: documentTemplateVersions.updatedAt,
      })
      .from(documentTemplateVersions)
      .where(inArray(documentTemplateVersions.templateId, templateIds))
      .orderBy(documentTemplateVersions.templateId, desc(documentTemplateVersions.version));
    for (const row of rows) {
      result.set(row.templateId, {
        id: row.id,
        version: row.version,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
    return result;
  }

  private async documentsCounts(versionIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (versionIds.length === 0) return result;
    const rows = await this.db
      .select({
        versionId: documents.templateVersionId,
        count: sql<number>`count(*)::int`,
      })
      .from(documents)
      .where(and(inArray(documents.templateVersionId, versionIds), isNull(documents.deletedAt)))
      .groupBy(documents.templateVersionId);
    for (const row of rows) {
      if (row.versionId) result.set(row.versionId, row.count);
    }
    return result;
  }

  private toUserInfo(user: UserRef): DocumentUserInfo {
    return { id: user.id, fullName: user.fullName };
  }

  private toTemplateResponse(
    row: WithUsers<TemplateRow>,
    latestVersion: DocumentTemplateLatestVersion | null,
  ): DocumentTemplateResponse {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      latestVersion,
      createdBy: this.toUserInfo(row.createdByUser),
      updatedBy: this.toUserInfo(row.updatedByUser),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toVersionSummary(
    row: WithUsers<Omit<VersionRow, 'body'>>,
    documentsCount: number,
  ): DocumentTemplateVersionSummary {
    return {
      id: row.id,
      templateId: row.templateId,
      version: row.version,
      documentsCount,
      createdBy: this.toUserInfo(row.createdByUser),
      updatedBy: this.toUserInfo(row.updatedByUser),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
