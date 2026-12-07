import { act, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { DocumentRenderer, toPrintTitle, type DocumentRendererHandle } from './DocumentRenderer';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

function frame(): HTMLIFrameElement {
  return screen.getByTitle('Перегляд документа') as HTMLIFrameElement;
}

async function renderedBody(): Promise<HTMLElement> {
  const iframe = frame();
  await waitFor(() => expect(iframe.contentDocument?.body.innerHTML).not.toBe(''));
  return iframe.contentDocument!.body;
}

describe('DocumentRenderer', () => {
  it('renders the template into a sandboxed iframe without scripts', async () => {
    render(
      <DocumentRenderer
        body="<p>VIN {{ vehicle.vin }}</p>"
        context={{ vehicle: { vin: 'VIN1' } }}
      />,
    );
    const iframe = frame();
    expect(iframe.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
    expect((await renderedBody()).innerHTML).toBe('<p>VIN VIN1</p>');
  });

  it('escapes values and keeps the template script inert', async () => {
    render(
      <DocumentRenderer
        body={'<script>window.parent.hacked = true</script><p onclick="x()">{{ custom.note }}</p>'}
        context={{ custom: { note: '<img src=x onerror=alert(1)>' } }}
      />,
    );
    const body = await renderedBody();
    expect(body.querySelector('p')!.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(body.querySelector('img')).toBeNull();
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });

  it('makes the document editable on request and keeps that across re-renders', async () => {
    const { rerender } = render(
      <DocumentRenderer body="<p>{{ custom.note }}</p>" context={{ custom: { note: 'А' } }} />,
    );
    const body = await renderedBody();
    expect(body).not.toHaveAttribute('contenteditable');

    rerender(
      <DocumentRenderer
        body="<p>{{ custom.note }}</p>"
        context={{ custom: { note: 'А' } }}
        editable
      />,
    );
    await waitFor(() => expect(body).toHaveAttribute('contenteditable', 'true'));
    expect(body.spellcheck).toBe(false);

    rerender(
      <DocumentRenderer
        body="<p>{{ custom.note }}</p>"
        context={{ custom: { note: 'Б' } }}
        debounceMs={0}
        editable
      />,
    );
    await waitFor(() => expect(body.innerHTML).toBe('<p>Б</p>'));
    expect(body).toHaveAttribute('contenteditable', 'true');

    rerender(
      <DocumentRenderer body="<p>{{ custom.note }}</p>" context={{ custom: { note: 'Б' } }} />,
    );
    await waitFor(() => expect(body).not.toHaveAttribute('contenteditable'));
  });

  it('moves template styles into the shell head', async () => {
    render(
      <DocumentRenderer
        body="<style>@page { size: A4 landscape; }</style><h1>Акт</h1>"
        context={{}}
      />,
    );
    const body = await renderedBody();
    const doc = frame().contentDocument!;
    expect(body.innerHTML).toBe('<h1>Акт</h1>');
    expect(doc.head.querySelector('style[data-template-styles]')!.textContent).toBe(
      '@page { size: A4 landscape; }',
    );
  });

  it('debounces updates after the first render', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { rerender } = render(
        <DocumentRenderer body="<p>{{ custom.a }}</p>" context={{ custom: { a: '1' } }} />,
      );
      const body = await renderedBody();
      expect(body.innerHTML).toBe('<p>1</p>');

      rerender(<DocumentRenderer body="<p>{{ custom.a }}</p>" context={{ custom: { a: '2' } }} />);
      act(() => vi.advanceTimersByTime(100));
      expect(body.innerHTML).toBe('<p>1</p>');
      act(() => vi.advanceTimersByTime(150));
      expect(body.innerHTML).toBe('<p>2</p>');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the template error instead of the canvas', async () => {
    render(<DocumentRenderer body="<p>{% if %}</p>" context={{}} />);
    expect(await screen.findByText('Не вдалося показати документ')).toBeInTheDocument();
    expect(screen.getByText(/invalid value expression/)).toBeInTheDocument();
  });

  it('prints the iframe document with the latest content', async () => {
    const ref = createRef<DocumentRendererHandle>();
    const { rerender } = render(<DocumentRenderer ref={ref} body="<p>старий</p>" context={{}} />);
    const body = await renderedBody();
    const print = vi.spyOn(frame().contentWindow!, 'print').mockImplementation(() => {});

    rerender(<DocumentRenderer ref={ref} body="<p>новий</p>" context={{}} />);
    act(() => ref.current!.print());
    expect(body.innerHTML).toBe('<p>новий</p>');
    expect(print).toHaveBeenCalledTimes(1);
  });

  it.each(['pending', 'shown'] as const)(
    'blocks printing when the current render error is %s and recovers with valid content',
    async (state) => {
      const ref = createRef<DocumentRendererHandle>();
      const { rerender } = render(<DocumentRenderer ref={ref} body="<p>старий</p>" context={{}} />);
      const body = await renderedBody();
      const print = vi.spyOn(frame().contentWindow!, 'print').mockImplementation(() => {});

      rerender(<DocumentRenderer ref={ref} body="<p>{% if %}</p>" context={{}} />);
      if (state === 'shown') await screen.findByText('Не вдалося показати документ');
      act(() => ref.current!.print('Поточний акт'));
      expect(print).not.toHaveBeenCalled();
      expect(body).toBeEmptyDOMElement();

      rerender(<DocumentRenderer ref={ref} body="<p>новий</p>" context={{}} />);
      act(() => ref.current!.print('Поточний акт'));
      expect(print).toHaveBeenCalledTimes(1);
      expect(body.innerHTML).toBe('<p>новий</p>');
    },
  );

  it('prints the manual preview edits when the render inputs have not changed', async () => {
    const ref = createRef<DocumentRendererHandle>();
    render(<DocumentRenderer ref={ref} body="<p>Акт</p>" context={{}} editable />);
    const body = await renderedBody();
    const print = vi.spyOn(frame().contentWindow!, 'print').mockImplementation(() => {});
    body.querySelector('p')!.textContent = 'Виправлений акт';

    act(() => ref.current!.print());

    expect(print).toHaveBeenCalledTimes(1);
    expect(body.textContent).toBe('Виправлений акт');
  });

  it('names the printed document so a saved PDF gets that file name', async () => {
    const ref = createRef<DocumentRendererHandle>();
    render(<DocumentRenderer ref={ref} body="<p>акт</p>" context={{}} />);
    await renderedBody();
    document.title = 'VolunteerFleet';
    const titlesDuringPrint: string[] = [];
    vi.spyOn(frame().contentWindow!, 'print').mockImplementation(() => {
      titlesDuringPrint.push(document.title, frame().contentDocument!.title);
    });

    act(() => ref.current!.print('Акт №7: BMW 530d / SZY2KT1'));
    expect(titlesDuringPrint).toEqual(['Акт №7 BMW 530d SZY2KT1', 'Акт №7 BMW 530d SZY2KT1']);
    expect(document.title).toBe('VolunteerFleet');
  });

  it('keeps the page title when printing without a name', async () => {
    const ref = createRef<DocumentRendererHandle>();
    render(<DocumentRenderer ref={ref} body="<p>акт</p>" context={{}} />);
    await renderedBody();
    document.title = 'VolunteerFleet';
    const print = vi.spyOn(frame().contentWindow!, 'print').mockImplementation(() => {});
    act(() => ref.current!.print('  '));
    expect(print).toHaveBeenCalled();
    expect(document.title).toBe('VolunteerFleet');
  });
});

describe('toPrintTitle', () => {
  it('drops characters that file names cannot contain and trims the result', () => {
    expect(toPrintTitle(' Акт  "ФВ" <BMW>\n530d?* ')).toBe('Акт ФВ BMW 530d');
    expect(toPrintTitle('x'.repeat(200))).toHaveLength(150);
  });
});
