import {
  Axe, Shield, ShieldPlus, ShieldHalf, Sword, Swords, Crosshair, Target, Flame, Snowflake, Zap, Droplet, Heart, HeartPulse, Sparkles, Wand2, Skull, Eye,
  Wind, Mountain, Footprints, Move, Anchor, Hand, Hammer, Flag, Castle, Tent, Bomb, Feather, Crown, Star, Sun, Moon, CircleDot, Hexagon, Link, Lock,
  Timer, Volume2, Ban, Magnet, ArrowUpRight, Repeat, Activity, BookOpen, Gem, Bug, Cross, Megaphone, Mic, Music, Waves, Trees, Cog,
  type LucideIcon,
} from 'lucide-react';
import type { Ability, Passive } from '@/domain/types';

export const ICON_CHOICES: Record<string, LucideIcon> = {
  sword: Sword, swords: Swords, axe: Axe, hammer: Hammer, shield: Shield, 'shield-plus': ShieldPlus, 'shield-half': ShieldHalf, crosshair: Crosshair, target: Target,
  flame: Flame, snowflake: Snowflake, zap: Zap, droplet: Droplet, heart: Heart, 'heart-pulse': HeartPulse, sparkles: Sparkles, wand: Wand2, skull: Skull, eye: Eye,
  wind: Wind, mountain: Mountain, footprints: Footprints, move: Move, anchor: Anchor, hand: Hand, flag: Flag, castle: Castle, tent: Tent, bomb: Bomb, feather: Feather,
  crown: Crown, star: Star, sun: Sun, moon: Moon, dot: CircleDot, hexagon: Hexagon, link: Link, lock: Lock, timer: Timer, sound: Volume2, ban: Ban, magnet: Magnet,
  arrow: ArrowUpRight, repeat: Repeat, pulse: Activity, book: BookOpen, gem: Gem, bug: Bug, cross: Cross, megaphone: Megaphone, mic: Mic, music: Music, waves: Waves,
  trees: Trees, cog: Cog,
};

export type IconKind = 'weapon' | 'class' | 'mastery' | 'passive' | 'modifier' | 'mechanic' | 'research';

export const KIND_LABEL: Record<IconKind, string> = {
  weapon: 'Weapon ability',
  class: 'Class ability',
  mastery: 'Mastery active',
  passive: 'Passive',
  modifier: 'Ability modifier',
  mechanic: 'Class mechanic',
  research: 'Research record',
};

export function kindOf(e: Ability | Passive | null | undefined): IconKind {
  if (!e) return 'research';
  if (e.kind === 'ability') return e.category === 'weapon' ? 'weapon' : e.category === 'mastery' ? 'mastery' : 'class';
  if (e.category === 'ability_modifier') return 'modifier';
  if (e.category === 'class_mechanic') return 'mechanic';
  return 'passive';
}

/**
 * Consistent ability icon: colour + shape encode the kind (square active, circle passive,
 * diamond modifier) so meaning never depends on colour alone.
 */
export function AbilityIcon({ glyph, kind, size = 24, title }: { glyph?: string; kind: IconKind; size?: number; title?: string }) {
  const Icon = ICON_CHOICES[glyph ?? ''] ?? (kind === 'passive' || kind === 'modifier' || kind === 'mechanic' ? CircleDot : kind === 'research' ? BookOpen : Sword);
  const shape = kind === 'passive' || kind === 'mechanic' ? 'passive' : kind === 'modifier' ? 'modifier' : '';
  const inner = Math.round(size * (shape === 'modifier' ? 0.5 : 0.62));
  return (
    <span className={`aicon ${shape} k-${kind}`} style={{ width: size, height: size }} title={title ?? KIND_LABEL[kind]} aria-label={title ?? KIND_LABEL[kind]} role="img">
      <Icon size={inner} />
    </span>
  );
}

export function EntityIcon({ entity, size }: { entity: Ability | Passive | null | undefined; size?: number }) {
  return <AbilityIcon glyph={entity?.icon.glyph} kind={kindOf(entity)} size={size} />;
}
