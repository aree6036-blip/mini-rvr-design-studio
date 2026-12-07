/**
 * Resizable multi-panel layout whose sizes are remembered per workspace (react-resizable-panels v4).
 */
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Group, Panel, Separator, type Layout } from 'react-resizable-panels';
import { useViewState } from '@/state/prefs';

export interface SplitPaneProps {
  id: string;
  /** Percent of the group. */
  defaultSize: number;
  minSize?: number;
  children: ReactNode;
  className?: string;
}

/** Marker component; rendered by SplitLayout. */
export function SplitPane(_: SplitPaneProps): null {
  return null;
}

export function SplitLayout({ id, children, orientation = 'horizontal' }: { id: string; children: ReactNode; orientation?: 'horizontal' | 'vertical' }) {
  const [layout, setLayout] = useViewState<Layout | null>(`split.${id}`, null);
  const panes = Children.toArray(children).filter((c): c is ReactElement<SplitPaneProps> => isValidElement(c) && c.type === SplitPane);
  return (
    <Group id={id} orientation={orientation} defaultLayout={layout ?? undefined} onLayoutChanged={(l) => setLayout(l)} style={{ flex: 1, minHeight: 0 }}>
      {panes.flatMap((p, i) => {
        const pane = (
          <Panel key={p.props.id} id={p.props.id} defaultSize={`${p.props.defaultSize}`} minSize={`${p.props.minSize ?? 10}`} className={`split-pane ${p.props.className ?? ''}`}>
            {p.props.children}
          </Panel>
        );
        return i === 0 ? [pane] : [<Separator key={`${p.props.id}-sep`} className={`resize-handle ${orientation === 'vertical' ? 'horizontal' : ''}`} />, pane];
      })}
    </Group>
  );
}
