import { forEachDiagnostic, type Diagnostic } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TemplateCodeEditor, { type CodeEditorIssue } from './TemplateCodeEditor';

function viewOf(container: HTMLElement): EditorView {
  const view = EditorView.findFromDOM(container.querySelector('.cm-editor') as HTMLElement);
  if (!view) throw new Error('editor not mounted');
  return view;
}

function diagnostics(view: EditorView): Diagnostic[] {
  const found: Diagnostic[] = [];
  forEachDiagnostic(view.state, (d) => found.push(d));
  return found;
}

const BODY = '<p>{{ custom.a }}</p>\n<p>{{ custom.b }}</p>';

describe('TemplateCodeEditor', () => {
  it('shows the template and labels the editable area', () => {
    const { container } = render(
      <TemplateCodeEditor value={BODY} onChange={vi.fn()} issues={[]} ariaLabel="Тіло шаблону" />,
    );
    expect(viewOf(container).state.doc.toString()).toBe(BODY);
    expect(container.querySelector('[aria-label="Тіло шаблону"]')).not.toBeNull();
  });

  it('reports edits through onChange', () => {
    const onChange = vi.fn();
    const { container } = render(
      <TemplateCodeEditor value={BODY} onChange={onChange} issues={[]} ariaLabel="Тіло шаблону" />,
    );
    viewOf(container).dispatch({ changes: { from: 0, insert: 'X' } });
    expect(onChange).toHaveBeenLastCalledWith(`X${BODY}`);
  });

  it('replaces the document when the value changes from outside', () => {
    const { container, rerender } = render(
      <TemplateCodeEditor value={BODY} onChange={vi.fn()} issues={[]} ariaLabel="Тіло шаблону" />,
    );
    rerender(
      <TemplateCodeEditor
        value="<h1>v2</h1>"
        onChange={vi.fn()}
        issues={[]}
        ariaLabel="Тіло шаблону"
      />,
    );
    expect(viewOf(container).state.doc.toString()).toBe('<h1>v2</h1>');
  });

  it('marks issues that have a line and skips those without one', () => {
    const issues: CodeEditorIssue[] = [
      { level: 'error', message: 'custom.b не оголошено', line: 2, col: 7 },
      { level: 'warning', message: 'custom.c не використано' },
    ];
    const { container } = render(
      <TemplateCodeEditor
        value={BODY}
        onChange={vi.fn()}
        issues={issues}
        ariaLabel="Тіло шаблону"
      />,
    );
    const view = viewOf(container);
    const [diagnostic, ...rest] = diagnostics(view);
    expect(rest).toEqual([]);
    expect(diagnostic).toMatchObject({ severity: 'error', message: 'custom.b не оголошено' });
    expect(view.state.doc.sliceString(diagnostic!.from, diagnostic!.to)).toBe('custom.b }}</p>');
  });
});
