import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { liquid } from '@codemirror/lang-liquid';
import {
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { EditorState, type Text } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';

export interface CodeEditorIssue {
  level: 'error' | 'warning';
  message: string;
  line?: number;
  col?: number;
}

interface TemplateCodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  issues: CodeEditorIssue[];
  ariaLabel: string;
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', border: '1px solid #d9d9d9', borderRadius: '8px' },
  '&.cm-focused': { outline: 'none', borderColor: '#2563eb' },
  '.cm-scroller': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: '1.5',
  },
  '.cm-gutters': { background: '#f7f8fa', borderRight: '1px solid #eceef1', color: '#8c95a6' },
  '.cm-activeLine, .cm-activeLineGutter': { background: '#f2f6fd' },
});

// Issues without a line (such as unused fields) stay in the list under the editor only.
function toDiagnostics(doc: Text, issues: CodeEditorIssue[]): Diagnostic[] {
  return issues.flatMap((issue) => {
    if (issue.line === undefined || issue.line < 1 || issue.line > doc.lines) return [];
    const line = doc.line(issue.line);
    const from = Math.min(line.from + Math.max(0, (issue.col ?? 1) - 1), line.to);
    return [{ from, to: line.to, severity: issue.level, message: issue.message }];
  });
}

// CodeMirror 6 with Liquid inside HTML. Loaded lazily by the version editor only.
export default function TemplateCodeEditor({
  value,
  onChange,
  issues,
  ariaLabel,
}: TemplateCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(defaultHighlightStyle),
          liquid(),
          lintGutter(),
          EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel, spellcheck: 'false' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
          theme,
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The view is created once; later value changes are applied below.
  }, []);

  // A value from outside (another version loaded) replaces the document; our own edits already match.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === value) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(setDiagnostics(view.state, toDiagnostics(view.state.doc, issues)));
  }, [issues, value]);

  return <div ref={hostRef} style={{ height: '100%', minHeight: 0 }} />;
}
