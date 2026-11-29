import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, SQL, sql } from 'drizzle-orm';
import type {
  DocumentResponse,
  DocumentUserInfo,
  ExpenseResponse,
  ExpenseUserInfo,
  VehicleExpenseBreakdown,
  VehicleReportResponse,
  VehicleResponse,
  VehicleStatusHistory,
  VehicleUserInfo,
} from '@volunteerfleet/shared';
import type { Database } from '../../db/client.js';
import { DB } from '../../db/db.module.js';
import {
  documentGroups,
  documents,
  donations,
  expenses,
  financialCategories,
  users,
  vehicles,
  vehicleStatusHistory,
} from '../../db/schema/index.js';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service.js';
import { VehicleAlertService } from '../vehicles/vehicle-alert.service.js';
import {
  templateVersionRelation,
  toTemplateDocumentFields,
  type TemplateVersionRelationRow,
} from '../documents/template-document-fields.js';

type VehicleRow = typeof vehicles.$inferSelect & {
  createdByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
  updatedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
  deletedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'> | null;
};

type ExpenseRow = typeof expenses.$inferSelect & {
  vehicle?: Pick<typeof vehicles.$inferSelect, 'id' | 'identifier' | 'brand' | 'model'> | null;
  category?: typeof financialCategories.$inferSelect;
  createdByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
  updatedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
  deletedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'> | null;
};

type DocumentRow = typeof documents.$inferSelect & {
  vehicle?: Pick<typeof vehicles.$inferSelect, 'id' | 'identifier' | 'brand' | 'model'> | null;
  templateVersion?: TemplateVersionRelationRow | null;
  group?:
    | (Pick<typeof documentGroups.$inferSelect, 'id' | 'name'> & {
        expenses?: { id: string }[];
        donations?: { id: string }[];
      })
    | null;
  createdByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
  updatedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
  deletedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'> | null;
};

type StatusHistoryRow = typeof vehicleStatusHistory.$inferSelect & {
  changedByUser?: Pick<typeof users.$inferSelect, 'id' | 'fullName'>;
};

type AggregationExpense = {
  amountMinor: number;
  currency: 'UAH' | 'USD' | 'EUR';
  rate: string | number;
  expenseDate?: string | Date;
  deletedAt?: Date | null;
  category?: { name: string } | null;
  vehicle?: {
    id: string;
    identifier: string;
    brand: string;
    model: string;
  } | null;
};

type ReportRateResolver = (row: AggregationExpense) => number;

export function buildExpenseAggregations(
  rows: AggregationExpense[],
  resolveRate?: ReportRateResolver,
): {
  totalUahMinor: number;
  byCurrency: {
    currency: 'UAH' | 'USD' | 'EUR';
    totalInCurrencyMinor: number;
    totalUahMinor: number;
  }[];
  byCategory: { category: string; totalUahMinor: number }[];
  byVehicle: VehicleExpenseBreakdown[];
} {
  const activeRows = rows.filter((row) => !row.deletedAt);
  const byCurrency = new Map<
    'UAH' | 'USD' | 'EUR',
    {
      currency: 'UAH' | 'USD' | 'EUR';
      totalInCurrencyMinor: number;
      totalUahMinor: number;
    }
  >();
  const byCategory = new Map<string, number>();
  const byVehicle = new Map<
    string,
    { vehicle: VehicleExpenseBreakdown['vehicle']; totalUahMinor: number }
  >();
  let totalUahMinor = 0;

  for (const row of activeRows) {
    const rate = resolveRate?.(row) ?? Number(row.rate);
    const rowTotalUahMinor = Math.round(row.amountMinor * rate);
    totalUahMinor += rowTotalUahMinor;

    const currencyGroup = byCurrency.get(row.currency) ?? {
      currency: row.currency,
      totalInCurrencyMinor: 0,
      totalUahMinor: 0,
    };
    currencyGroup.totalInCurrencyMinor += row.amountMinor;
    currencyGroup.totalUahMinor += rowTotalUahMinor;
    byCurrency.set(row.currency, currencyGroup);

    const categoryName = row.category?.name ?? 'Без категорії';
    byCategory.set(categoryName, (byCategory.get(categoryName) ?? 0) + rowTotalUahMinor);

    const vehicleKey = row.vehicle?.id ?? 'none';
    const vehicleGroup = byVehicle.get(vehicleKey) ?? {
      vehicle: row.vehicle
        ? {
            id: row.vehicle.id,
            identifier: row.vehicle.identifier,
            brand: row.vehicle.brand,
            model: row.vehicle.model,
          }
        : null,
      totalUahMinor: 0,
    };
    vehicleGroup.totalUahMinor += rowTotalUahMinor;
    byVehicle.set(vehicleKey, vehicleGroup);
  }

  return {
    totalUahMinor,
    byCurrency: [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    byCategory: [...byCategory.entries()]
      .map(([category, total]) => ({ category, totalUahMinor: total }))
      .sort((a, b) => b.totalUahMinor - a.totalUahMinor),
    byVehicle: [...byVehicle.values()].sort((a, b) => b.totalUahMinor - a.totalUahMinor),
  };
}

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly alertService: VehicleAlertService,
  ) {}

  async getVehicleReport(
    vehicleId: string,
    organizationId: string,
  ): Promise<VehicleReportResponse> {
    const vehicle = await this.db.query.vehicles.findFirst({
      where: and(
        eq(vehicles.id, vehicleId),
        eq(vehicles.organizationId, organizationId),
        isNull(vehicles.deletedAt),
      ),
      with: {
        createdByUser: { columns: { id: true, fullName: true } },
        updatedByUser: { columns: { id: true, fullName: true } },
        deletedByUser: { columns: { id: true, fullName: true } },
      },
    });
    if (!vehicle) throw new NotFoundException(`Vehicle ${vehicleId} not found`);

    const expenseRows = await this.db.query.expenses.findMany({
      where: and(
        eq(expenses.vehicleId, vehicleId),
        eq(expenses.organizationId, organizationId),
        isNull(expenses.deletedAt),
      ),
      orderBy: [desc(expenses.expenseDate), desc(expenses.createdAt)],
      with: this.expenseRelations(),
    });

    const documentIdRows = await this.db
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          this.documentBelongsToVehicleScope(vehicleId),
          eq(documents.organizationId, organizationId),
          isNull(documents.deletedAt),
          this.documentHasActiveExpense(),
        ),
      )
      .orderBy(desc(documents.createdAt));
    const documentIds = documentIdRows.map((row) => row.id);
    const documentRows =
      documentIds.length > 0
        ? await this.db.query.documents.findMany({
            where: inArray(documents.id, documentIds),
            with: this.documentRelations(),
          })
        : [];
    const documentsById = new Map(documentRows.map((row) => [row.id, row]));

    const statusRows = await this.db.query.vehicleStatusHistory.findMany({
      where: eq(vehicleStatusHistory.vehicleId, vehicleId),
      orderBy: [desc(vehicleStatusHistory.changedAt)],
      with: {
        changedByUser: { columns: { id: true, fullName: true } },
      },
    });

    const aggregations = buildExpenseAggregations(expenseRows, (row) =>
      this.resolveReportRate(row),
    );

    const alerts = await this.alertService.getAlertsForVehicle(vehicleId);

    return {
      vehicle: this.toVehicleResponse(vehicle, alerts),
      totalUahMinor: aggregations.totalUahMinor,
      byCurrency: aggregations.byCurrency,
      byCategory: aggregations.byCategory,
      statusHistory: statusRows.map((row) => this.toStatusHistoryResponse(row)),
      expenses: expenseRows.map((row) => this.toExpenseResponse(row)),
      documents: documentIds.flatMap((id) => {
        const row = documentsById.get(id);
        return row ? [this.toDocumentResponse(row)] : [];
      }),
    };
  }

  private expenseRelations() {
    return {
      vehicle: {
        columns: {
          id: true,
          identifier: true,
          brand: true,
          model: true,
        },
      },
      category: true,
      createdByUser: { columns: { id: true, fullName: true } },
      updatedByUser: { columns: { id: true, fullName: true } },
      deletedByUser: { columns: { id: true, fullName: true } },
    } as const;
  }

  private documentRelations() {
    return {
      vehicle: { columns: { id: true, identifier: true, brand: true, model: true } },
      templateVersion: templateVersionRelation,
      group: {
        columns: { id: true, name: true },
        with: {
          expenses: {
            columns: { id: true },
            where: isNull(expenses.deletedAt),
          },
          donations: {
            columns: { id: true },
            where: isNull(donations.deletedAt),
          },
        },
      },
      createdByUser: { columns: { id: true, fullName: true } },
      updatedByUser: { columns: { id: true, fullName: true } },
      deletedByUser: { columns: { id: true, fullName: true } },
    } as const;
  }

  private documentBelongsToVehicleScope(vehicleId: string): SQL<unknown> {
    return or(
      eq(documents.vehicleId, vehicleId),
      and(
        isNull(documents.vehicleId),
        sql`EXISTS (
          SELECT 1 FROM ${documentGroups}
          WHERE ${documentGroups.id} = ${documents.groupId}
            AND ${documentGroups.vehicleId} = ${vehicleId}
        )`,
      ),
    )!;
  }

  private documentHasActiveExpense(): SQL<unknown> {
    return sql`(
      NOT EXISTS (
        SELECT 1 FROM ${expenses}
        WHERE ${expenses.documentGroupId} = ${documents.groupId}
      )
      OR EXISTS (
        SELECT 1 FROM ${expenses}
        WHERE ${expenses.documentGroupId} = ${documents.groupId}
          AND ${expenses.deletedAt} IS NULL
      )
    )`;
  }

  private resolveReportRate(row: AggregationExpense): number {
    const storedRate = Number(row.rate);
    if (row.currency === 'UAH') return 1;
    if (storedRate > 1) return storedRate;
    if (!row.expenseDate) return storedRate;
    return this.exchangeRates.getRate(new Date(row.expenseDate), row.currency);
  }

  private toVehicleResponse(row: VehicleRow, alerts: VehicleResponse['alerts']): VehicleResponse {
    return {
      id: row.id,
      identifier: row.identifier,
      brand: row.brand,
      model: row.model,
      year: row.year,
      vin: row.vin,
      startDate: row.startDate,
      status: row.status,
      description: row.description,
      isPublic: row.isPublic,
      publicSummary: row.publicSummary,
      publicCollectedAmountUahMinor: row.publicCollectedAmountUahMinor,
      publicGoalAmountUahMinor: row.publicGoalAmountUahMinor,
      createdBy: this.toVehicleUserInfo(row.createdByUser),
      updatedBy: this.toVehicleUserInfo(row.updatedByUser),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt?.toISOString() ?? null,
      deletedBy: row.deletedByUser ? this.toVehicleUserInfo(row.deletedByUser) : null,
      alerts,
      // Populated from the main gallery effective cover in GAL-7
      mainGalleryCover: null,
    };
  }

  private toStatusHistoryResponse(row: StatusHistoryRow): VehicleStatusHistory {
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      oldStatus: row.oldStatus,
      newStatus: row.newStatus,
      changedBy: this.toVehicleUserInfo(row.changedByUser),
      note: row.note,
      changedAt: row.changedAt.toISOString(),
      transitionDate: row.transitionDate,
      borderCrossingDate: row.borderCrossingDate,
      isLocalPurchase: row.isLocalPurchase,

      isRegisteredAtServiceCenter: row.isRegisteredAtServiceCenter,
      registrationGroupId: row.registrationGroupId,
      stampedRegistrationGroupId: row.stampedRegistrationGroupId,
      customsDeclarationGroupId: row.customsDeclarationGroupId,
      stampedCustomsDeclarationGroupId: row.stampedCustomsDeclarationGroupId,
      transferActDraftGroupId: row.transferActDraftGroupId,
      transferActSignedGroupId: row.transferActSignedGroupId,
      returnActGroupId: row.returnActGroupId,
    };
  }

  private toExpenseResponse(row: ExpenseRow): ExpenseResponse {
    if (!row.vehicleId || !row.vehicle) {
      throw new Error(`Expense ${row.id} is missing its required vehicle`);
    }

    const rate = this.resolveReportRate(row);
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      documentGroupId: row.documentGroupId,
      vehicle: {
        id: row.vehicle.id,
        identifier: row.vehicle.identifier,
        brand: row.vehicle.brand,
        model: row.vehicle.model,
      },
      expenseDate: row.expenseDate,
      amountMinor: row.amountMinor,
      currency: row.currency,
      rate,
      rateSource: row.rateSource,
      categoryId: row.categoryId,
      category: {
        id: row.category?.id ?? '',
        name: row.category?.name ?? '',
        sortOrder: row.category?.sortOrder ?? 0,
        createdAt: row.category?.createdAt.toISOString() ?? '',
        updatedAt: row.category?.updatedAt.toISOString() ?? '',
      },
      description: row.description,
      createdBy: this.toExpenseUserInfo(row.createdByUser),
      updatedBy: this.toExpenseUserInfo(row.updatedByUser),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt?.toISOString() ?? null,
      deletedBy: row.deletedByUser ? this.toExpenseUserInfo(row.deletedByUser) : null,
    };
  }

  private toDocumentResponse(row: DocumentRow): DocumentResponse {
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      fileKey: row.fileKey,
      url: row.url,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      vehicleId: row.vehicleId,
      vehicle: row.vehicle
        ? {
            id: row.vehicle.id,
            identifier: row.vehicle.identifier,
            brand: row.vehicle.brand,
            model: row.vehicle.model,
          }
        : null,
      groupId: row.groupId,
      group: row.group
        ? {
            id: row.group.id,
            name: row.group.name,
            expenseIds: row.group.expenses?.map((expense) => expense.id) ?? [],
            donationIds: row.group.donations?.map((donation) => donation.id) ?? [],
          }
        : null,
      ...toTemplateDocumentFields(row),
      createdBy: this.toDocumentUserInfo(row.createdByUser),
      updatedBy: this.toDocumentUserInfo(row.updatedByUser),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      deletedAt: row.deletedAt?.toISOString() ?? null,
      deletedBy: row.deletedByUser ? this.toDocumentUserInfo(row.deletedByUser) : null,
    };
  }

  private toVehicleUserInfo(row: { id: string; fullName: string } | undefined): VehicleUserInfo {
    return { id: row?.id ?? '', fullName: row?.fullName ?? '' };
  }

  private toExpenseUserInfo(row: { id: string; fullName: string } | undefined): ExpenseUserInfo {
    return { id: row?.id ?? '', fullName: row?.fullName ?? '' };
  }

  private toDocumentUserInfo(row: { id: string; fullName: string } | undefined): DocumentUserInfo {
    return { id: row?.id ?? '', fullName: row?.fullName ?? '' };
  }
}
