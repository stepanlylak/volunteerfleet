import { describe, expect, it } from 'vitest';
import type { SchemaField, TemplateSchema } from './schema';
import {
  applyVehicleUpdate,
  buildRenderContext,
  diffVehicleValues,
  initialFieldValues,
  initialRowValues,
  switchVersion,
} from './values';

const NOW = new Date(2026, 10, 29, 23, 30);

const items: SchemaField = {
  key: 'items',
  type: 'array',
  items: [
    { key: 'name', type: 'string' },
    { key: 'qty', type: 'integer', default: 1 },
  ],
};

const schema: TemplateSchema = {
  sections: [
    {
      source: 'vehicle',
      fields: [
        { key: 'brand', type: 'string' },
        { key: 'vin', type: 'string' },
      ],
    },
    { source: 'vehicle', fields: [{ key: 'year', type: 'integer' }] },
    {
      source: 'custom',
      fields: [
        { key: 'act_number', type: 'string' },
        { key: 'act_date', type: 'string', format: 'date', default: 'today' },
        { key: 'signed', type: 'boolean', default: false },
        items,
      ],
    },
  ],
};

const vehicle = {
  id: 'v1',
  brand: 'Ford',
  model: 'Ranger',
  vin: 'VIN1',
  year: null,
  status: 'in_repair',
};

describe('initialFieldValues', () => {
  it('takes declared vehicle keys from the vehicle and custom defaults, resolving today', () => {
    expect(initialFieldValues(schema, vehicle, NOW)).toEqual({
      vehicle: { brand: 'Ford', vin: 'VIN1', year: null },
      custom: { act_number: null, act_date: '2026-11-29', signed: false, items: [] },
    });
  });

  it('uses null for vehicle keys the vehicle does not have', () => {
    const withMissing: TemplateSchema = {
      sections: [{ source: 'vehicle', fields: [{ key: 'description', type: 'string' }] }],
    };
    expect(initialFieldValues(withMissing, vehicle, NOW).vehicle).toEqual({ description: null });
  });

  it('builds a repeater row from item defaults', () => {
    expect(initialRowValues(items, NOW)).toEqual({ name: null, qty: 1 });
  });
});

describe('buildRenderContext', () => {
  it('exposes the snapshot as vehicle and custom', () => {
    const values = initialFieldValues(schema, vehicle, NOW);
    expect(buildRenderContext(values)).toEqual({ vehicle: values.vehicle, custom: values.custom });
  });
});

describe('diffVehicleValues', () => {
  it('lists vehicle keys whose snapshot differs from the current vehicle', () => {
    const values = initialFieldValues(schema, vehicle, NOW);
    const current = { ...vehicle, brand: 'Toyota', year: 2019 };
    expect(diffVehicleValues(schema, values, current)).toEqual([
      { key: 'brand', snapshot: 'Ford', current: 'Toyota' },
      { key: 'year', snapshot: null, current: 2019 },
    ]);
  });

  it('treats null, undefined, a missing key and an empty string as the same empty value', () => {
    const values = { vehicle: { brand: '', vin: null }, custom: {} };
    expect(diffVehicleValues(schema, values, { brand: null, vin: '', year: undefined })).toEqual(
      [],
    );
  });

  it('reports a key missing from an older snapshot once the vehicle has a value', () => {
    const values = { vehicle: { brand: 'Ford', vin: 'VIN1' }, custom: {} };
    expect(diffVehicleValues(schema, values, { ...vehicle, year: 2019 })).toEqual([
      { key: 'year', snapshot: null, current: 2019 },
    ]);
  });

  it('ignores custom fields and undeclared vehicle keys', () => {
    const values = initialFieldValues(schema, vehicle, NOW);
    expect(diffVehicleValues(schema, values, { ...vehicle, model: 'Hilux' })).toEqual([]);
  });
});

describe('applyVehicleUpdate', () => {
  const stale = { vehicle: { brand: 'Ford', vin: 'OLD' }, custom: { act_number: '7' } };
  const current = { ...vehicle, vin: 'VIN2', year: 2019 };

  it('updates only the selected keys', () => {
    expect(applyVehicleUpdate(stale, schema, current, ['vin'])).toEqual({
      vehicle: { brand: 'Ford', vin: 'VIN2' },
      custom: { act_number: '7' },
    });
  });

  it('updates every declared vehicle key, including ones missing from the snapshot', () => {
    expect(applyVehicleUpdate(stale, schema, current, 'all')).toEqual({
      vehicle: { brand: 'Ford', vin: 'VIN2', year: 2019 },
      custom: { act_number: '7' },
    });
  });

  it('does not mutate the input', () => {
    applyVehicleUpdate(stale, schema, current, 'all');
    expect(stale.vehicle.vin).toBe('OLD');
  });
});

describe('switchVersion', () => {
  const saved = {
    vehicle: { brand: 'Ford', vin: 'OLD' },
    custom: { act_number: '7', act_date: '2026-01-01', unit: 'ЗСУ', items: [{ name: 'Аптечка' }] },
  };

  it('fills new fields, keeps existing values and keeps values of removed fields hidden', () => {
    // `unit` is renamed to `recipient`, `vin` and `items` are removed, `model` and `note` are new.
    const next: TemplateSchema = {
      sections: [
        {
          source: 'vehicle',
          fields: [
            { key: 'brand', type: 'string' },
            { key: 'model', type: 'string' },
          ],
        },
        {
          source: 'custom',
          fields: [
            { key: 'act_number', type: 'string' },
            { key: 'act_date', type: 'string', format: 'date', default: 'today' },
            { key: 'recipient', type: 'string', default: 'в/ч А0000' },
            { key: 'note', type: 'string' },
          ],
        },
      ],
    };
    expect(switchVersion(saved, next, { ...vehicle, brand: 'Toyota' }, NOW)).toEqual({
      vehicle: { brand: 'Ford', vin: 'OLD', model: 'Ranger' },
      custom: {
        act_number: '7',
        act_date: '2026-01-01',
        unit: 'ЗСУ',
        items: [{ name: 'Аптечка' }],
        recipient: 'в/ч А0000',
        note: null,
      },
    });
  });

  it('resets a value whose shape no longer matches the field type', () => {
    const next: TemplateSchema = {
      sections: [
        {
          source: 'custom',
          fields: [
            { key: 'act_number', type: 'array', items: [{ key: 'n', type: 'string' }] },
            { key: 'items', type: 'string' },
          ],
        },
      ],
    };
    expect(switchVersion(saved, next, vehicle, NOW).custom).toMatchObject({
      act_number: [],
      items: null,
    });
  });
});
