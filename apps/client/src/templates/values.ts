import type { TemplateDocumentFieldValues } from '@volunteerfleet/shared';
import { TODAY_DEFAULT, type SchemaField, type TemplateSchema } from './schema';

export type FieldValues = TemplateDocumentFieldValues;
export type VehicleData = Readonly<Record<string, unknown>>;
export type RowValues = Record<string, unknown>;

export interface VehicleValueDiff {
  key: string;
  snapshot: unknown;
  current: unknown;
}

// Local calendar date, not UTC: "today" is the day the user sees.
function localIsoDate(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function initialValue(field: SchemaField, now: Date): unknown {
  if (field.type === 'array') return [];
  if (field.default === undefined) return null;
  return field.default === TODAY_DEFAULT && field.format === 'date'
    ? localIsoDate(now)
    : field.default;
}

function vehicleKeys(schema: TemplateSchema): string[] {
  const keys = schema.sections
    .filter((section) => section.source === 'vehicle')
    .flatMap((section) => section.fields.map((field) => field.key));
  return [...new Set(keys)];
}

function customFields(schema: TemplateSchema): SchemaField[] {
  return schema.sections
    .filter((section) => section.source === 'custom')
    .flatMap((section) => section.fields);
}

function vehicleValue(vehicle: VehicleData, key: string): unknown {
  return vehicle[key] ?? null;
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === '';

function sameValue(a: unknown, b: unknown): boolean {
  return (isEmpty(a) && isEmpty(b)) || Object.is(a, b);
}

// Values of a new repeater row: item defaults, otherwise empty.
export function initialRowValues(field: SchemaField, now = new Date()): RowValues {
  return Object.fromEntries((field.items ?? []).map((item) => [item.key, initialValue(item, now)]));
}

export function initialFieldValues(
  schema: TemplateSchema,
  vehicle: VehicleData,
  now = new Date(),
): FieldValues {
  return {
    vehicle: Object.fromEntries(
      vehicleKeys(schema).map((key) => [key, vehicleValue(vehicle, key)]),
    ),
    custom: Object.fromEntries(
      customFields(schema).map((field) => [field.key, initialValue(field, now)]),
    ),
  };
}

// The document renders only from its snapshot; the current vehicle is used for comparison only.
export function buildRenderContext(fieldValues: FieldValues): Record<string, unknown> {
  return { vehicle: { ...fieldValues.vehicle }, custom: { ...fieldValues.custom } };
}

// Keys of `vehicle` sections whose snapshot differs from the current vehicle.
// null, undefined, a missing key and '' all count as empty and are equal to each other.
export function diffVehicleValues(
  schema: TemplateSchema,
  fieldValues: FieldValues,
  currentVehicle: VehicleData,
): VehicleValueDiff[] {
  return vehicleKeys(schema).flatMap((key) => {
    const snapshot = fieldValues.vehicle[key] ?? null;
    const current = vehicleValue(currentVehicle, key);
    return sameValue(snapshot, current) ? [] : [{ key, snapshot, current }];
  });
}

export function applyVehicleUpdate(
  fieldValues: FieldValues,
  schema: TemplateSchema,
  currentVehicle: VehicleData,
  keys: readonly string[] | 'all',
): FieldValues {
  const selected = keys === 'all' ? vehicleKeys(schema) : keys;
  const vehicle = { ...fieldValues.vehicle };
  for (const key of selected) vehicle[key] = vehicleValue(currentVehicle, key);
  return { vehicle, custom: { ...fieldValues.custom } };
}

// New fields get their defaults (vehicle ones: the current vehicle value); existing values stay;
// values of fields the new schema no longer has are kept in the object but not shown.
export function switchVersion(
  fieldValues: FieldValues,
  newSchema: TemplateSchema,
  vehicle: VehicleData,
  now = new Date(),
): FieldValues {
  const nextVehicle = { ...fieldValues.vehicle };
  for (const key of vehicleKeys(newSchema)) {
    if (!(key in nextVehicle)) nextVehicle[key] = vehicleValue(vehicle, key);
  }

  const nextCustom = { ...fieldValues.custom };
  for (const field of customFields(newSchema)) {
    const existing = nextCustom[field.key];
    // A repeater needs an array and a scalar field must not receive one.
    const shapeMismatch =
      existing !== undefined && (field.type === 'array') !== Array.isArray(existing);
    if (existing === undefined || shapeMismatch) nextCustom[field.key] = initialValue(field, now);
  }

  return { vehicle: nextVehicle, custom: nextCustom };
}
