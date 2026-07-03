import { DeleteOutlined, EditOutlined, MoreOutlined, PaperClipOutlined } from '@ant-design/icons';
import { Badge, Button, Dropdown, Empty, Modal, Skeleton, Space, Tag, Typography } from 'antd';
import type { MenuProps } from 'antd';
import { Link } from 'react-router-dom';
import type { ExpenseFinancialEntry, FinancialEntry } from '@volunteerfleet/shared';
import { formatCurrency, formatDate } from '../utils/format';

interface FinancialEntriesMobileListProps {
  items: FinancialEntry[];
  loading: boolean;
  canMutate: boolean;
  showVehicle?: boolean;
  onEdit: (row: FinancialEntry) => void;
  onDelete: (row: FinancialEntry) => void;
  onShowDocuments: (row: ExpenseFinancialEntry) => void;
}

function FinancialEntryCard({
  row,
  canMutate,
  showVehicle,
  onEdit,
  onDelete,
  onShowDocuments,
}: Omit<FinancialEntriesMobileListProps, 'items' | 'loading'> & { row: FinancialEntry }) {
  const isExpense = row.type === 'expense';
  const amountColor = isExpense ? '#cf1322' : '#389e0d';
  const description = row.description?.trim();

  const actionItems: MenuProps['items'] = canMutate
    ? [
        {
          key: 'edit',
          icon: <EditOutlined />,
          label: 'Редагувати',
          onClick: () => onEdit(row),
        },
        { type: 'divider' as const },
        {
          key: 'delete',
          icon: <DeleteOutlined />,
          label: 'Видалити',
          danger: true,
          onClick: () => {
            Modal.confirm({
              title: 'Видалити запис?',
              okText: 'Так',
              okButtonProps: { danger: true },
              cancelText: 'Ні',
              onOk: () => onDelete(row),
            });
          },
        },
      ]
    : [];

  return (
    <div className="fin-card">
      <div className="fin-card__head">
        <Space size="small">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {formatDate(row.entryDate)}
          </Typography.Text>
          {isExpense ? <Tag color="red">Витрата</Tag> : <Tag color="green">Донат</Tag>}
        </Space>
        <Space align="center">
          <div className="fin-card__amount">
            <span style={{ color: amountColor, fontWeight: 600 }}>
              {formatCurrency(row.amountMinor, row.currency)}
            </span>
            {row.currency !== 'UAH' && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                ≈ {formatCurrency(row.amountUahMinor, 'UAH')}
              </Typography.Text>
            )}
          </div>
          {canMutate && (
            <Dropdown trigger={['click']} menu={{ items: actionItems }} placement="bottomRight">
              <Button type="text" icon={<MoreOutlined />} aria-label="Дії" />
            </Dropdown>
          )}
        </Space>
      </div>
      <div className="fin-card__meta">
        {showVehicle && <Link to={`/vehicles/${row.vehicle.id}`}>{row.vehicle.identifier}</Link>}
        {isExpense ? (
          <Tag style={{ marginInlineEnd: 0 }}>{row.category.name}</Tag>
        ) : (
          <Typography.Text>{row.donor.name}</Typography.Text>
        )}
        {isExpense && (
          <span className="fin-card__meta-doc">
            <Badge count={row.documentCount} size="small">
              <Button
                type="text"
                icon={<PaperClipOutlined />}
                disabled={row.documentCount === 0}
                onClick={() => onShowDocuments(row)}
                aria-label="Документи"
              />
            </Badge>
          </span>
        )}
      </div>
      {description ? (
        <Typography.Paragraph
          type="secondary"
          ellipsis={{ rows: 2 }}
          style={{ margin: 0, fontSize: 13 }}
        >
          {description}
        </Typography.Paragraph>
      ) : null}
    </div>
  );
}

/**
 * Card list used instead of the financial entries table on mobile viewports —
 * shared by FinancesPage and the vehicle card "Finances" tab.
 */
export function FinancialEntriesMobileList({
  items,
  loading,
  canMutate,
  showVehicle,
  onEdit,
  onDelete,
  onShowDocuments,
}: FinancialEntriesMobileListProps) {
  if (loading && items.length === 0) return <Skeleton active />;
  if (items.length === 0) return <Empty description="Фінансових записів ще немає" />;

  return (
    <div className="fin-cards">
      {items.map((row) => (
        <FinancialEntryCard
          key={row.id}
          row={row}
          canMutate={canMutate}
          showVehicle={showVehicle}
          onEdit={onEdit}
          onDelete={onDelete}
          onShowDocuments={onShowDocuments}
        />
      ))}
    </div>
  );
}
