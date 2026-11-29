import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  DoubleRightOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  Tooltip,
  Typography,
} from 'antd';
import type { FormItemProps } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile';
import type { SchemaField, SchemaSection, TemplateSchema } from '../../templates/schema';
import { initialRowValues, type FieldValues, type VehicleValueDiff } from '../../templates/values';

interface TemplateSchemaFormProps {
  schema: TemplateSchema;
  value: FieldValues;
  onChange: (next: FieldValues) => void;
  vehicleDiff: VehicleValueDiff[];
  onUpdateVehicle: (keys: string[]) => void;
}

type CustomValues = Record<string, unknown>;

const DATE_VALUE_FORMAT = 'YYYY-MM-DD';
const DATE_DISPLAY_FORMAT = 'DD.MM.YYYY';

const emptyToNull = (value: unknown) => (value === '' || value === undefined ? null : value);

function fieldLabel(field: SchemaField): string {
  return field.title ?? field.key;
}

function dateItemProps(): Pick<FormItemProps, 'getValueProps' | 'normalize'> {
  return {
    getValueProps: (value: unknown) => ({
      value: typeof value === 'string' && value ? dayjs(value, DATE_VALUE_FORMAT) : null,
    }),
    normalize: (value: Dayjs | null) => (value ? value.format(DATE_VALUE_FORMAT) : null),
  };
}

function scalarItemProps(
  field: SchemaField,
): Pick<FormItemProps, 'getValueProps' | 'normalize' | 'valuePropName'> {
  if (field.format === 'date') return dateItemProps();
  if (field.type === 'boolean') return { valuePropName: 'checked', normalize: (v) => v === true };
  return { normalize: emptyToNull };
}

function scalarWidget(field: SchemaField): ReactNode {
  const label = fieldLabel(field);
  if (field.format === 'date') {
    return <DatePicker format={DATE_DISPLAY_FORMAT} style={{ width: '100%' }} aria-label={label} />;
  }
  if (field.enum) {
    return (
      <Select
        allowClear
        aria-label={label}
        options={field.enum.map((option) => ({ value: option, label: option }))}
      />
    );
  }
  if (field.widget === 'textarea')
    return <Input.TextArea autoSize={{ minRows: 2 }} aria-label={label} />;
  if (field.type === 'integer') {
    return <InputNumber precision={0} style={{ width: '100%' }} aria-label={label} />;
  }
  if (field.type === 'number') return <InputNumber style={{ width: '100%' }} aria-label={label} />;
  if (field.type === 'boolean') return <Switch aria-label={label} />;
  return <Input aria-label={label} />;
}

function formatVehicleValue(field: SchemaField, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Так' : 'Ні';
  if (field.format === 'date' && typeof value === 'string' && dayjs(value).isValid()) {
    return dayjs(value).format(DATE_DISPLAY_FORMAT);
  }
  return String(value);
}

function RepeaterField({ field, isMobile }: { field: SchemaField; isMobile: boolean }) {
  const items = field.items ?? [];
  return (
    <Form.Item label={fieldLabel(field)} extra={field.description}>
      <Form.List name={field.key}>
        {(rows, { add, remove, move }) => (
          <Flex vertical gap={8}>
            {rows.map((row, index) => (
              <Card key={row.key} size="small" data-testid={`${field.key}-row`}>
                <Flex vertical={isMobile} gap={8} align={isMobile ? 'stretch' : 'flex-start'}>
                  {items.map((item) => (
                    <Form.Item
                      key={item.key}
                      name={[row.name, item.key]}
                      label={fieldLabel(item)}
                      extra={item.description}
                      style={{ flex: 1, minWidth: 0, marginBottom: 0 }}
                      {...scalarItemProps(item)}
                    >
                      {scalarWidget(item)}
                    </Form.Item>
                  ))}
                  <Flex
                    gap={0}
                    justify="flex-end"
                    style={{
                      flexDirection: isMobile ? 'row' : 'column',
                      margin: isMobile ? '0' : '-8px -8px -8px 0',
                    }}
                  >
                    <Button
                      size="small"
                      icon={<ArrowUpOutlined />}
                      aria-label="Перемістити вгору"
                      disabled={index === 0}
                      onClick={() => move(index, index - 1)}
                    />
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Видалити рядок"
                      onClick={() => remove(row.name)}
                    />
                    <Button
                      size="small"
                      icon={<ArrowDownOutlined />}
                      aria-label="Перемістити вниз"
                      disabled={index === rows.length - 1}
                      onClick={() => move(index, index + 1)}
                    />
                  </Flex>
                </Flex>
              </Card>
            ))}
            <Button
              type="dashed"
              icon={<PlusOutlined />}
              onClick={() => add(initialRowValues(field))}
              style={{ alignSelf: 'flex-start' }}
            >
              Додати рядок
            </Button>
          </Flex>
        )}
      </Form.List>
    </Form.Item>
  );
}

function VehicleSection({
  section,
  values,
  diff,
  onUpdateVehicle,
}: {
  section: SchemaSection;
  values: Record<string, unknown>;
  diff: Map<string, VehicleValueDiff>;
  onUpdateVehicle: (keys: string[]) => void;
}) {
  const changedKeys = section.fields.map((field) => field.key).filter((key) => diff.has(key));
  return (
    <Flex vertical gap={8}>
      {changedKeys.length > 0 && (
        <Button
          size="small"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => onUpdateVehicle(changedKeys)}
        >
          Оновити всі
        </Button>
      )}
      {section.fields.map((field) => {
        const changed = diff.get(field.key);
        return (
          <Form.Item
            layout="horizontal"
            key={field.key}
            label={fieldLabel(field)}
            extra={field.description}
            style={{ marginBottom: 8 }}
          >
            <div
              data-testid={`vehicle-${field.key}`}
              data-changed={changed ? 'true' : undefined}
              style={changed ? { padding: '4px 0' } : { padding: '4px 0' }}
            >
              <Typography.Text>
                {formatVehicleValue(field, values[field.key])}
                {changed ? (
                  <DoubleRightOutlined style={{ color: 'orangered', margin: '0 6px' }} />
                ) : (
                  ''
                )}
                {changed && (
                  <>
                    <Tooltip title="Оновлені дані">
                      {formatVehicleValue(field, changed.current)}
                    </Tooltip>{' '}
                    <Tooltip title="Оновити до актуального">
                      <Button
                        style={{ margin: '0 6px' }}
                        size="small"
                        icon={<ReloadOutlined />}
                        aria-label="Оновити до актуального"
                        onClick={() => onUpdateVehicle([field.key])}
                      />
                    </Tooltip>
                  </>
                )}
              </Typography.Text>
            </div>
          </Form.Item>
        );
      })}
    </Flex>
  );
}

// Values of fields the schema no longer declares stay in `value.custom`; the form just does not show them.
export function TemplateSchemaForm({
  schema,
  value,
  onChange,
  vehicleDiff,
  onUpdateVehicle,
}: TemplateSchemaFormProps) {
  const [form] = Form.useForm<CustomValues>();
  const isMobile = useIsMobile();
  const diff = useMemo(() => new Map(vehicleDiff.map((item) => [item.key, item])), [vehicleDiff]);

  // Push external changes (version switch, reset) into the form without echoing our own edits back.
  useEffect(() => {
    const current = form.getFieldsValue(true);
    const changed = Object.entries(value.custom).some(
      ([key, fieldValue]) => JSON.stringify(current[key]) !== JSON.stringify(fieldValue),
    );
    if (changed) form.setFieldsValue(value.custom as Parameters<typeof form.setFieldsValue>[0]);
  }, [form, value.custom]);

  if (schema.sections.length === 0) {
    return <Typography.Text type="secondary">У шаблоні немає полів</Typography.Text>;
  }

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={value.custom}
      onValuesChange={(_, all: CustomValues) =>
        onChange({ vehicle: value.vehicle, custom: { ...value.custom, ...all } })
      }
    >
      {schema.sections.map((section, index) => (
        <section key={index} style={{ marginBottom: 16 }}>
          {section.title && (
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              {section.title}
            </Typography.Title>
          )}
          {section.source === 'vehicle' ? (
            <VehicleSection
              section={section}
              values={value.vehicle}
              diff={diff}
              onUpdateVehicle={onUpdateVehicle}
            />
          ) : (
            section.fields.map((field) =>
              field.type === 'array' ? (
                <RepeaterField key={field.key} field={field} isMobile={isMobile} />
              ) : (
                <Form.Item
                  key={field.key}
                  name={field.key}
                  label={fieldLabel(field)}
                  extra={field.description}
                  {...scalarItemProps(field)}
                >
                  {scalarWidget(field)}
                </Form.Item>
              ),
            )
          )}
        </section>
      ))}
    </Form>
  );
}
