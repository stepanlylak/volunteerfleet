import { Grid } from 'antd';

/**
 * Mobile = viewport below antd's `md` breakpoint (768px).
 * Returns false during the first render (before the breakpoint subscription
 * fires), so SSR-less initial paint defaults to the desktop layout.
 */
export function useIsMobile(): boolean {
  const screens = Grid.useBreakpoint();
  return screens.md === false;
}
