import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { documentKindEnum } from './enums.js';
import { documentGroups } from './document-groups.js';
import { documentTemplateVersions } from './document-template-versions.js';
import { organizations } from './organizations.js';
import { users } from './users.js';
import { vehicles } from './vehicles.js';

export const documents = pgTable(
  'documents',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 255 }).notNull(),
    kind: documentKindEnum('kind').notNull(),
    fileKey: varchar('file_key', { length: 512 }),
    url: varchar('url', { length: 2048 }),
    mimeType: varchar('mime_type', { length: 128 }),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    vehicleId: uuid('vehicle_id').references(() => vehicles.id, {
      onDelete: 'restrict',
    }),
    groupId: uuid('group_id').references(() => documentGroups.id, {
      onDelete: 'restrict',
    }),
    templateVersionId: uuid('template_version_id').references(() => documentTemplateVersions.id, {
      onDelete: 'restrict',
    }),
    fieldValues: jsonb('field_values'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by').references(() => users.id, {
      onDelete: 'restrict',
    }),
  },
  (table) => ({
    // kind is compared as text: Postgres rejects an enum value added in the same transaction,
    // and the migrator applies all pending migrations in one transaction.
    kindPayload: check(
      'documents_kind_payload',
      sql`(${table.kind}::text = 'upload' AND ${table.fileKey} IS NOT NULL AND ${table.url} IS NULL AND ${table.templateVersionId} IS NULL AND ${table.fieldValues} IS NULL) OR (${table.kind}::text = 'link' AND ${table.url} IS NOT NULL AND ${table.fileKey} IS NULL AND ${table.templateVersionId} IS NULL AND ${table.fieldValues} IS NULL) OR (${table.kind}::text = 'template' AND ${table.templateVersionId} IS NOT NULL AND ${table.fieldValues} IS NOT NULL AND ${table.fileKey} IS NULL AND ${table.url} IS NULL)`,
    ),
    attachedToSomething: check(
      'documents_attached_to_something',
      sql`${table.vehicleId} IS NOT NULL OR ${table.groupId} IS NOT NULL`,
    ),
    organizationIdx: index('documents_organization_id_idx').on(table.organizationId),
    vehicleIdx: index('documents_vehicle_id_idx').on(table.vehicleId),
    groupIdx: index('documents_group_id_idx').on(table.groupId),
    templateVersionIdx: index('documents_template_version_id_idx').on(table.templateVersionId),
  }),
);
