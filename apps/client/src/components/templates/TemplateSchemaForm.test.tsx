import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TemplateSchema } from '../../templates/schema';
import type { FieldValues, VehicleValueDiff } from '../../templates/values';
import { TemplateSchemaForm } from './TemplateSchemaForm';

const schema: TemplateSchema = {
  sections: [
    {
      source: 'vehicle',
      title: 'Дані авто',
      fields: [
        { key: 'brand', type: 'string', title: 'Марка' },
        { key: 'vin', type: 'string', title: 'VIN' },
        { key: 'year', type: 'integer', title: 'Рік' },
      ],
    },
    {
      source: 'custom',
      title: 'Реквізити акта',
      fields: [
        { key: 'act_number', type: 'string', title: 'Номер акта', description: 'Як у журналі' },
        { key: 'act_date', type: 'string', format: 'date', title: 'Дата' },
        { key: 'notes', type: 'string', widget: 'textarea', title: 'Примітки' },
        { key: 'unit', type: 'string', enum: ['ЗСУ', 'НГУ'], title: 'Отримувач' },
        { key: 'count', type: 'integer', title: 'Кількість' },
        { key: 'price', type: 'number', title: 'Ціна' },
        { key: 'signed', type: 'boolean', title: 'Підписано' },
        { key: 'untitled', type: 'string' },
      ],
    },
    {
      source: 'custom',
      title: 'Комплектація',
      fields: [
        {
          key: 'items',
          type: 'array',
          title: 'Позиції',
          items: [
            { key: 'name', type: 'string', title: 'Найменування' },
            { key: 'qty', type: 'integer', title: 'К-сть', default: 1 },
          ],
        },
      ],
    },
  ],
};

const initial: FieldValues = {
  vehicle: { brand: 'Ford', vin: 'VIN1', year: null },
  custom: {
    act_number: null,
    act_date: '2026-11-29',
    notes: null,
    unit: null,
    count: null,
    price: null,
    signed: false,
    untitled: null,
    items: [],
    removed_field: 'лишається',
  },
};

function Harness({
  diff = [],
  onUpdateVehicle = () => {},
  onValue,
}: {
  diff?: VehicleValueDiff[];
  onUpdateVehicle?: (keys: string[]) => void;
  onValue: (value: FieldValues) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <TemplateSchemaForm
      schema={schema}
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
      vehicleDiff={diff}
      onUpdateVehicle={onUpdateVehicle}
    />
  );
}

function setup(props: Partial<Parameters<typeof Harness>[0]> = {}) {
  const values: FieldValues[] = [];
  render(<Harness onValue={(v) => values.push(v)} {...props} />);
  return { last: () => values[values.length - 1]! };
}

describe('TemplateSchemaForm', () => {
  it('shows sections in schema order with titles, labels and descriptions', () => {
    setup();
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings).toEqual(['Дані авто', 'Реквізити акта', 'Комплектація']);
    expect(screen.getByText('Номер акта')).toBeInTheDocument();
    expect(screen.getByText('Як у журналі')).toBeInTheDocument();
    // A field without a title is labelled with its key.
    expect(screen.getByLabelText('untitled')).toBeInTheDocument();
  });

  it('edits text, textarea and number fields', () => {
    const { last } = setup();
    fireEvent.change(screen.getByLabelText('Номер акта'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Примітки'), { target: { value: 'без зауважень' } });
    fireEvent.change(screen.getByLabelText('Кількість'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Ціна'), { target: { value: '1.5' } });
    expect(last().custom).toMatchObject({
      act_number: '7',
      notes: 'без зауважень',
      count: 3,
      price: 1.5,
      removed_field: 'лишається',
    });

    fireEvent.change(screen.getByLabelText('Номер акта'), { target: { value: '' } });
    expect(last().custom.act_number).toBeNull();
  });

  it('shows the date as DD.MM.YYYY and stores YYYY-MM-DD', async () => {
    const { last } = setup();
    const input = screen.getByLabelText('Дата') as HTMLInputElement;
    expect(input.value).toBe('29.11.2026');

    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: '01.12.2026' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
    await waitFor(() => expect(last().custom.act_date).toBe('2026-12-01'));
  });

  it('picks an enum value and toggles a boolean', async () => {
    const { last } = setup();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Отримувач' }));
    fireEvent.click(await screen.findByTitle('НГУ'));
    expect(last().custom.unit).toBe('НГУ');

    fireEvent.click(screen.getByLabelText('Підписано'));
    expect(last().custom.signed).toBe(true);
  });

  it('adds, removes and reorders repeater rows', () => {
    const { last } = setup();
    const add = screen.getByRole('button', { name: /Додати рядок/ });
    fireEvent.click(add);
    expect(last().custom.items).toEqual([{ name: null, qty: 1 }]);
    fireEvent.click(add);

    const names = screen.getAllByLabelText('Найменування');
    fireEvent.change(names[0]!, { target: { value: 'Аптечка' } });
    fireEvent.change(names[1]!, { target: { value: 'Турнікет' } });
    expect(last().custom.items).toEqual([
      { name: 'Аптечка', qty: 1 },
      { name: 'Турнікет', qty: 1 },
    ]);

    const secondRow = screen.getAllByTestId('items-row')[1]!;
    fireEvent.click(within(secondRow).getByLabelText('Перемістити вгору'));
    expect((last().custom.items as { name: string }[]).map((row) => row.name)).toEqual([
      'Турнікет',
      'Аптечка',
    ]);

    fireEvent.click(
      within(screen.getAllByTestId('items-row')[0]!).getByLabelText('Видалити рядок'),
    );
    expect(last().custom.items).toEqual([{ name: 'Аптечка', qty: 1 }]);
  });

  it('shows vehicle values read-only', () => {
    setup();
    expect(screen.getByTestId('vehicle-brand')).toHaveTextContent('Ford');
    expect(screen.getByTestId('vehicle-year')).toHaveTextContent('—');
    expect(within(screen.getByTestId('vehicle-brand')).queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Оновити всі' })).toBeNull();
  });

  it('highlights vehicle differences and updates one or all of them', () => {
    const onUpdateVehicle = vi.fn();
    setup({
      onUpdateVehicle,
      diff: [
        { key: 'vin', snapshot: 'VIN1', current: 'VIN2' },
        { key: 'year', snapshot: null, current: 2019 },
      ],
    });
    const vin = screen.getByTestId('vehicle-vin');
    expect(vin).toHaveAttribute('data-changed', 'true');
    expect(vin).toHaveTextContent('Зараз в авто: VIN2');
    expect(screen.getByTestId('vehicle-brand')).not.toHaveAttribute('data-changed');

    fireEvent.click(within(vin).getByRole('button', { name: 'Оновити до актуального' }));
    expect(onUpdateVehicle).toHaveBeenLastCalledWith(['vin']);

    fireEvent.click(screen.getByRole('button', { name: 'Оновити всі' }));
    expect(onUpdateVehicle).toHaveBeenLastCalledWith(['vin', 'year']);
  });

  it('takes external value changes such as a version switch', () => {
    function External() {
      const [value, setValue] = useState(initial);
      return (
        <>
          <button
            onClick={() => setValue({ ...value, custom: { ...value.custom, act_number: '42' } })}
          >
            switch
          </button>
          <TemplateSchemaForm
            schema={schema}
            value={value}
            onChange={setValue}
            vehicleDiff={[]}
            onUpdateVehicle={() => {}}
          />
        </>
      );
    }
    render(<External />);
    act(() => fireEvent.click(screen.getByText('switch')));
    expect(screen.getByLabelText('Номер акта')).toHaveValue('42');
  });

  it('says that an empty schema has no fields', () => {
    render(
      <TemplateSchemaForm
        schema={{ sections: [] }}
        value={{ vehicle: {}, custom: {} }}
        onChange={() => {}}
        vehicleDiff={[]}
        onUpdateVehicle={() => {}}
      />,
    );
    expect(screen.getByText('У шаблоні немає полів')).toBeInTheDocument();
  });
});
