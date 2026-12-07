/** Vertical, Warhammer-style mastery columns: ranks 10 (top) to 1, nodes at ranks 2/4/6/8/10. */
import type { ReactNode } from 'react';
import type { ClassDesign, MasteryNode } from '@/domain/types';
import { MASTERY_MAX_RANK } from '@/domain/types';

export function MasteryColumns({ cls, points, header, renderNode, footer }: {
  cls: ClassDesign;
  /** Allocated rank per path (preview). Undefined in design mode. */
  points?: number[];
  header: (pathIndex: number) => ReactNode;
  renderNode: (pathIndex: number, nodeIndex: number, node: MasteryNode, unlocked: boolean | undefined) => ReactNode;
  footer?: (pathIndex: number) => ReactNode;
}) {
  const ranks = Array.from({ length: MASTERY_MAX_RANK }, (_, i) => MASTERY_MAX_RANK - i);
  return (
    <div className="mastery-cols" role="group" aria-label="Mastery paths">
      {cls.masteryPaths.map((p, pi) => {
        const rank = points?.[pi];
        return (
          <div key={p.id} className="mastery-col" aria-label={`Mastery path ${pi + 1}: ${p.name}`} data-path={pi}>
            {header(pi)}
            {ranks.map((r) => {
              const ni = p.nodes.findIndex((n) => n.rank === r);
              const node = ni >= 0 ? p.nodes[ni] : undefined;
              const reached = rank !== undefined && rank >= r;
              return (
                <div key={r} className={`mastery-rank ${reached ? 'reached' : ''}`} data-rank={r}>
                  <span className="rk">{r}</span>
                  {node ? renderNode(pi, ni, node, rank === undefined ? undefined : reached) : <div className="line" />}
                </div>
              );
            })}
            {footer?.(pi)}
          </div>
        );
      })}
    </div>
  );
}
