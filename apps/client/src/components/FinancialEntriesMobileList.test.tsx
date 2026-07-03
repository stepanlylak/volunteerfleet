import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type {
  DonationFinancialEntry,
  ExpenseFinancialEntry,
  FinancialEntry,
} from '@volunteerfleet/shared';
import { FinancialEntriesMobileList } from './FinancialEntriesMobileList';

const vehicle = { id: 'veh-1', identifier: 'CAR-001', brand: 'Toyota', model: 'Hilux' };

const expenseEntry: ExpenseFinancialEntry = {
  id: 'exp-1',
  type: 'expense',
  entryDate: '2026-06-15',
  amountMinor: 250000,
  currency: 'USD',
  rate: 41.5,
  amountUahMinor: 10375000,
  signedAmountMinor: -250000,
  signedAmountUahMinor: -10375000,
  vehicle,
  category: { id: 'cat-1', name: 'Ремонт' },
  donor: null,
  documentCount: 2,
  description: 'Заміна гальмівних колодок',
  createdAt: '2026-06-15T10:00:00Z',
};

const donationEntry: DonationFinancialEntry = {
  id: 'don-1',
  type: 'donation',
  entryDate: '2026-06-16',
  amountMinor: 500000,
  currency: 'UAH',
  rate: 1,
  amountUahMinor: 500000,
  signedAmountMinor: 500000,
  signedAmountUahMinor: 500000,
  vehicle,
  category: null,
  donor: { id: 'donor-1', name: 'Фонд Добра' },
  documentCount: 1,
  description: null,
  createdAt: '2026-06-16T10:00:00Z',
};

function renderList(props: Partial<Parameters<typeof FinancialEntriesMobileList>[0]> = {}) {
  const handlers = {
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onShowDocuments: vi.fn(),
  };
  render(
    <MemoryRouter>
      <FinancialEntriesMobileList
        items={[expenseEntry, donationEntry] as FinancialEntry[]}
        loading={false}
        canMutate
        showVehicle
        {...handlers}
        {...props}
      />
    </MemoryRouter>,
  );
  return handlers;
}

describe('FinancialEntriesMobileList', () => {
  it('renders expense and donation cards with details', () => {
    renderList();

    expect(screen.getByText('Витрата')).toBeInTheDocument();
    expect(screen.getByText('Донат')).toBeInTheDocument();
    expect(screen.getByText('Ремонт')).toBeInTheDocument();
    expect(screen.getByText('Фонд Добра')).toBeInTheDocument();
    expect(screen.getByText('Заміна гальмівних колодок')).toBeInTheDocument();
    // Vehicle links shown when showVehicle is set
    expect(screen.getAllByRole('link', { name: 'CAR-001' })).toHaveLength(2);
    // Non-UAH amount shows the UAH equivalent
    expect(screen.getByText(/≈/)).toBeInTheDocument();
  });

  it('invokes edit and documents callbacks', async () => {
    const handlers = renderList();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Дії' })[0]!);
      await new Promise((r) => setTimeout(r, 100));
    });
    await waitFor(() => {
      expect(document.querySelector('.ant-dropdown-menu')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /Редагувати/ }));
    expect(handlers.onEdit).toHaveBeenCalledWith(expenseEntry);

    const documentButtons = screen.getAllByRole('button', { name: 'Документи' });
    fireEvent.click(documentButtons[0]!);
    expect(handlers.onShowDocuments).toHaveBeenCalledWith(expenseEntry);

    fireEvent.click(documentButtons[1]!);
    expect(handlers.onShowDocuments).toHaveBeenCalledWith(donationEntry);
  });

  it('invokes delete callback from the dropdown menu', async () => {
    const handlers = renderList();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Дії' })[0]!);
      await new Promise((r) => setTimeout(r, 100));
    });
    await waitFor(() => {
      expect(document.querySelector('.ant-dropdown-menu')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /Видалити/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Так' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Так' }));
    expect(handlers.onDelete).toHaveBeenCalledWith(expenseEntry);
  });

  it('hides mutation actions for viewers', () => {
    renderList({ canMutate: false });

    expect(screen.queryByRole('button', { name: 'Дії' })).not.toBeInTheDocument();
    // Documents buttons remain available for viewers on both entry types
    expect(screen.getAllByRole('button', { name: 'Документи' })).toHaveLength(2);
  });

  it('shows an empty state when there are no entries', () => {
    renderList({ items: [] });
    expect(screen.getByText('Фінансових записів ще немає')).toBeInTheDocument();
  });
});
