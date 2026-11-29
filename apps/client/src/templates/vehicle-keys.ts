import { vehicleResponseSchema, type VehicleResponse } from '@volunteerfleet/shared';

// Service, audit and public-page fields are not vehicle data a document would print.
const NON_TEMPLATE_KEYS = new Set<keyof VehicleResponse>([
  'id',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'deletedBy',
  'alerts',
  'mainGalleryCover',
  'isPublic',
  'publicSummary',
  'publicCollectedAmountUahMinor',
  'publicGoalAmountUahMinor',
]);

// Vehicle keys a template may declare in a `vehicle` section.
export const TEMPLATE_VEHICLE_KEYS: readonly string[] = vehicleResponseSchema
  .keyof()
  .options.filter((key) => !NON_TEMPLATE_KEYS.has(key));
