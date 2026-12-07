/** Drag-and-drop plumbing for the Class Builder, Mastery Builder and Weapon designer (@dnd-kit). */
import { useState, type ReactNode } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDndContext, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { X } from 'lucide-react';
import type { Ability, Passive } from '@/domain/types';
import { EntityIcon } from '@/ui/icons';

export type LibItem = { kind: 'ability'; id: string } | { kind: 'passive'; id: string } | { kind: 'research'; id: string };

/** Data attached to every draggable. `from` is set when dragging an occupied slot. */
export interface DragData {
  item?: LibItem;
  from?: string; // slot key
  label: string;
  defKind: 'ability' | 'passive';
}
/** Data attached to every drop target. */
export interface DropData {
  slot: string; // slot key (context-specific)
  accepts: 'ability' | 'passive';
}

export function BuilderDnd({ children, onDrop }: { children: ReactNode; onDrop: (drag: DragData, drop: DropData) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor));
  const [active, setActive] = useState<DragData | null>(null);
  const start = (e: DragStartEvent) => setActive((e.active.data.current as DragData | undefined) ?? null);
  const end = (e: DragEndEvent) => {
    setActive(null);
    const d = e.active.data.current as DragData | undefined;
    const o = e.over?.data.current as DropData | undefined;
    if (d && o) onDrop(d, o);
  };
  return (
    <DndContext sensors={sensors} onDragStart={start} onDragEnd={end} onDragCancel={() => setActive(null)} accessibility={{ screenReaderInstructions: { draggable: 'Press space to pick up, arrow keys to move, space to drop on a slot.' } }}>
      {children}
      <DragOverlay dropAnimation={null}>{active ? <div className="drag-overlay">{active.label}</div> : null}</DragOverlay>
    </DndContext>
  );
}

/** A slot that accepts drops and (when filled) can be dragged to another slot. */
export function SlotView({ slot, accepts, def, missing, label, num, selected, disabled, onSelect, onClear, onOpen, compact }: {
  slot: string;
  accepts: 'ability' | 'passive';
  def: Ability | Passive | undefined;
  /** Id set but definition not found. */
  missing?: boolean;
  label: string;
  num?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  onClear?: () => void;
  onOpen?: () => void;
  compact?: boolean;
}) {
  const drop = useDroppable({ id: `drop:${slot}`, data: { slot, accepts } satisfies DropData, disabled });
  const drag = useDraggable({ id: `slot:${slot}`, data: { from: slot, label: def?.name ?? label, defKind: accepts } satisfies DragData, disabled: disabled || !def });
  const { active } = useDndContext();
  const activeKind = (active?.data.current as DragData | undefined)?.defKind;
  const reject = drop.isOver && activeKind && activeKind !== accepts;
  const filled = !!def || missing;
  return (
    <div
      ref={(el) => {
        drop.setNodeRef(el);
        drag.setNodeRef(el);
      }}
      {...drag.listeners}
      {...drag.attributes}
      role="group"
      aria-roledescription="slot"
      tabIndex={0}
      aria-disabled={disabled || undefined}
      aria-label={`${label}: ${def ? def.name : missing ? 'missing definition' : 'empty'}`}
      aria-pressed={undefined}
      aria-current={selected ? 'true' : undefined}
      data-slot={slot}
      className={`slot droppable ${filled ? 'filled' : ''} ${selected ? 'selected' : ''} ${drop.isOver ? (reject ? 'reject' : 'over') : ''} ${drag.isDragging ? 'dragging' : ''}`}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSelect();
        if ((e.key === 'Delete' || e.key === 'Backspace') && onClear && def) {
          e.preventDefault();
          onClear();
        }
        drag.listeners?.onKeyDown?.(e);
      }}
      title={def ? `${def.name} — ${label}` : label}
    >
      {num !== undefined && <span className="slot-num">{num}</span>}
      {def ? <EntityIcon entity={def} size={compact ? 20 : 24} /> : <span className={`aicon ${accepts === 'passive' ? 'passive' : ''}`} style={{ width: compact ? 20 : 24, height: compact ? 20 : 24, opacity: 0.35 }} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className={`ellipsis ${def ? '' : missing ? 'warn-text' : 'faint'}`}>{def ? def.name : missing ? 'Missing definition' : accepts === 'passive' ? 'Empty passive' : 'Empty active'}</div>
        {!compact && def && <div className="tiny faint ellipsis">{def.shortDescription || def.category.replace(/_/g, ' ')}</div>}
      </div>
      {def?.archived && <span className="tiny warn-text">archived</span>}
      {onClear && filled && !disabled && (
        <button
          className="ghost icon small"
          aria-label={`Clear ${label}`}
          title="Remove from slot"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}
