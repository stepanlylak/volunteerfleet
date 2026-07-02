import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Evaluates the (min|max)-width conditions used by antd's Grid breakpoints
// against window.innerWidth, so tests can switch layouts by resizing the
// jsdom viewport. Any other media feature stays unmatched.
function evaluateMediaQuery(query: string): boolean {
  const conditions = [...query.matchAll(/\((min|max)-width:\s*([\d.]+)px\)/g)];
  if (conditions.length === 0) return false;
  return conditions.every(([, kind, px]) =>
    kind === 'min' ? window.innerWidth >= parseFloat(px!) : window.innerWidth <= parseFloat(px!),
  );
}

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: evaluateMediaQuery(query),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
