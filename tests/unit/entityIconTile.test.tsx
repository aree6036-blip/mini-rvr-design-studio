import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EntityIconTile } from '@/ui/EntityIconTile';

describe('EntityIconTile', () => {
  it('renders registry glyphs as inline SVG with an accessible name, in every supported size', () => {
    for (const size of [16, 20, 24, 32, 40]) {
      const html = renderToStaticMarkup(<EntityIconTile iconId="mastery:soldier.guardian" kind="mastery" name="Guardian" size={size} />);
      expect(html).toContain('role="img"');
      expect(html).toContain('aria-label="Guardian mastery icon"');
      expect(html).toContain('stroke="currentColor"');
      expect(html).toContain(`width:${size}px`);
      expect(html).not.toContain('<img');
    }
  });
  it('decorative variant is hidden from assistive technology; unknown ids render the fallback', () => {
    const d = renderToStaticMarkup(<EntityIconTile iconId="class:nope" kind="class" name="X" decorative source="unknown_assigned" />);
    expect(d).toContain('aria-hidden="true"');
    expect(d).not.toContain('role="img"');
    expect(d).toContain('fallback');
  });
  it('marks suggested icons in editors only', () => {
    expect(renderToStaticMarkup(<EntityIconTile iconId="class:soldier" kind="class" name="Soldier" source="suggested" showSuggested />)).toContain('suggested');
    expect(renderToStaticMarkup(<EntityIconTile iconId="class:soldier" kind="class" name="Soldier" source="suggested" />)).not.toContain('eicon-in" suggested');
    expect(renderToStaticMarkup(<EntityIconTile iconId="class:soldier" kind="class" name="Soldier" source="suggested" />)).not.toMatch(/class="eicon[^"]*suggested/);
  });
});
