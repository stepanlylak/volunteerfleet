import { Alert } from 'antd';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { parseTemplate, renderTemplate, type TemplateError } from '../../templates/engine';

export interface DocumentRendererHandle {
  // `title` becomes the file name the browser suggests when the print is saved as PDF.
  print(title?: string): void;
}

interface DocumentRendererProps {
  body: string;
  context: Record<string, unknown>;
  debounceMs?: number;
  // One-off text edits right in the preview before printing; a re-render replaces them.
  editable?: boolean;
}

// Characters that are not allowed in file names on common systems.
const FILE_NAME_UNSAFE = /[\\/:*?"<>|]+/g;

export function toPrintTitle(title: string): string {
  return title.replace(FILE_NAME_UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
}

// A4 width (210mm ≈ 794px) plus the 16px screen margins around the body.
const DEFAULT_WIDTH = 826;

// Page size and margins come from the template's own @page rule (decision 21), so the shell has none.
const SHELL_CSS = `
html { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
body { font-family: 'Times New Roman', Times, serif; font-size: 12pt; line-height: 1.3; color: #000; }
h1, h2, h3 { margin: 0.6em 0 0.4em; break-after: avoid; }
h1 { font-size: 16pt; } h2 { font-size: 14pt; } h3 { font-size: 12pt; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #000; padding: 2pt 4pt; vertical-align: top; }
table tr { break-inside: avoid; }
img { max-width: 100%; }
@media screen {
  html { background: #f0f2f5; }
  body { box-sizing: border-box; width: fit-content; min-width: 210mm; margin: 16px;
    background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15); }
}
@media print { body { margin: 0; } }
@media screen { body[contenteditable], body[contenteditable]:focus { outline: 2px dashed #1677ff; } }
`;

const SHELL = `<!doctype html><html><head><meta charset="utf-8"><style>${SHELL_CSS}</style><style data-template-styles></style></head><body></body></html>`;

interface Size {
  width: number;
  height: number;
}

// Passive canvas: the sandbox has no allow-scripts, so neither our code nor the template's scripts
// run inside; allow-same-origin lets this component write the DOM and call print().
export const DocumentRenderer = forwardRef<DocumentRendererHandle, DocumentRendererProps>(
  function DocumentRenderer({ body, context, debounceMs = 200, editable = false }, ref) {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const latest = useRef({ body, context });
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const rendered = useRef<{
      body: string;
      context: Record<string, unknown>;
      doc: Document;
    } | null>(null);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState<TemplateError | null>(null);
    const [size, setSize] = useState<Size>({ width: DEFAULT_WIDTH, height: 0 });
    const [containerWidth, setContainerWidth] = useState(DEFAULT_WIDTH);

    latest.current = { body, context };

    // scrollWidth / scrollHeight never drop below the iframe's own size, so the content is measured
    // directly: min-content width (a wide sheet widens the canvas, text does not) and the body bottom.
    const measure = useCallback(() => {
      const doc = iframeRef.current?.contentDocument;
      const contentBody = doc?.body;
      if (!doc?.defaultView || !contentBody) return;
      const computed = doc.defaultView.getComputedStyle(contentBody);
      const marginX = parseFloat(computed.marginLeft) + parseFloat(computed.marginRight);
      contentBody.style.width = 'min-content';
      const minContentWidth = contentBody.getBoundingClientRect().width;
      contentBody.style.width = '';
      const width = Math.max(DEFAULT_WIDTH, Math.ceil(minContentWidth + marginX));
      const height = Math.ceil(
        contentBody.getBoundingClientRect().bottom + parseFloat(computed.marginBottom),
      );
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    }, []);

    const renderNow = useCallback(() => {
      timer.current = null;
      const doc = iframeRef.current?.contentDocument;
      if (!doc?.body) return false;
      const input = latest.current;
      const parsed = parseTemplate(input.body);
      const result = parsed.ok ? renderTemplate(parsed.value, input.context) : parsed;
      if (!result.ok) {
        rendered.current = null;
        doc.body.replaceChildren();
        setError(result.error);
        return false;
      }
      setError(null);

      const fragment = doc.createElement('template');
      fragment.innerHTML = result.value;
      const styles = [...fragment.content.querySelectorAll('style')];
      let styleHost = doc.head.querySelector('style[data-template-styles]');
      if (!styleHost) {
        styleHost = doc.createElement('style');
        styleHost.setAttribute('data-template-styles', '');
        doc.head.append(styleHost);
      }
      styleHost.textContent = styles.map((style) => style.textContent).join('\n');
      for (const style of styles) style.remove();
      doc.body.replaceChildren(fragment.content);
      for (const image of doc.images) {
        if (!image.complete) image.addEventListener('load', measure, { once: true });
      }
      rendered.current = { ...input, doc };
      measure();
      return true;
    }, [measure]);

    useEffect(() => {
      if (!ready) return;
      if (timer.current) clearTimeout(timer.current);
      // The first render is immediate; later ones wait for typing to pause.
      timer.current = setTimeout(renderNow, rendered.current ? debounceMs : 0);
      return () => {
        if (timer.current) clearTimeout(timer.current);
      };
    }, [ready, body, context, debounceMs, renderNow]);

    useEffect(() => {
      const doc = iframeRef.current?.contentDocument;
      if (!ready || !doc?.body) return;
      if (!editable) {
        doc.body.removeAttribute('contenteditable');
        return;
      }
      doc.body.setAttribute('contenteditable', 'true');
      doc.body.spellcheck = false;
      // Typed text can change the document height.
      doc.addEventListener('input', measure);
      return () => doc.removeEventListener('input', measure);
    }, [ready, editable, measure]);

    // A wider canvas re-wraps the text, so height is measured again after a width change.
    useLayoutEffect(() => {
      measure();
    }, [size.width, measure]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      // Also re-measures the content: a renderer inside a hidden tab measures as zero until shown.
      const observer = new ResizeObserver(([entry]) => {
        if (entry) setContainerWidth(entry.contentRect.width);
        measure();
      });
      observer.observe(container);
      return () => observer.disconnect();
    }, [measure]);

    useImperativeHandle(
      ref,
      () => ({
        print(title) {
          const frame = iframeRef.current;
          const doc = frame?.contentDocument;
          const printWindow = frame?.contentWindow;
          if (!ready || !doc || !printWindow) return;
          const previous = rendered.current;
          const input = latest.current;
          if (
            previous?.doc !== doc ||
            previous.body !== input.body ||
            previous.context !== input.context
          ) {
            if (timer.current !== null) clearTimeout(timer.current);
            if (!renderNow()) return;
          }
          const printTitle = title ? toPrintTitle(title) : '';
          if (!printTitle) {
            printWindow.print();
            return;
          }
          // Browsers name the PDF after the document title; Chrome takes it from the top page even
          // when an iframe is printed, so both titles are set and the page title is restored after.
          doc.title = printTitle;
          const pageTitle = document.title;
          document.title = printTitle;
          try {
            printWindow.print();
          } finally {
            document.title = pageTitle;
          }
        },
      }),
      [ready, renderNow],
    );

    const scale = containerWidth > 0 ? Math.min(1, containerWidth / size.width) : 1;

    return (
      <div ref={containerRef} style={{ width: '100%' }}>
        {error && (
          <Alert
            type="error"
            showIcon
            message="Не вдалося показати документ"
            description={error.message}
          />
        )}
        <div
          style={{
            height: error ? 0 : size.height * scale,
            overflow: 'hidden',
            visibility: error ? 'hidden' : 'visible',
          }}
        >
          <iframe
            ref={iframeRef}
            title="Перегляд документа"
            sandbox="allow-same-origin allow-modals"
            srcDoc={SHELL}
            onLoad={() => setReady(true)}
            style={{
              display: 'block',
              border: 0,
              width: size.width,
              height: size.height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              margin: '0 auto',
            }}
          />
        </div>
      </div>
    );
  },
);
