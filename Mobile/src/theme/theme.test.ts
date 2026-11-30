import { colors, contrastRatio, spacing, sizes, type } from '@/theme';

describe('theme', () => {
  it.each([
    ['text on page', colors.text, colors.page],
    ['text on surface', colors.text, colors.surface],
    ['secondary text on page', colors.textSecondary, colors.page],
    ['secondary text on surface', colors.textSecondary, colors.surface],
    ['placeholder on surface', colors.placeholder, colors.surface],
    ['on-primary on primary', colors.onPrimary, colors.primary],
    ['primary on surface', colors.primary, colors.surface],
    ['danger on surface', colors.danger, colors.surface],
    ['success text on success tint', colors.success, colors.successTint],
    ['warning text on warning tint', colors.warning, colors.warningTint],
    ['danger text on danger tint', colors.danger, colors.dangerTint],
    ['info text on info tint', colors.info, colors.infoTint],
  ])('%s meets WCAG AA for body text (4.5:1)', (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every spacing step on the 4-point grid', () => {
    for (const value of Object.values(spacing)) expect(value % 4).toBe(0);
  });

  it('never makes a touch target smaller than 44 points', () => {
    expect(sizes.touchTarget).toBeGreaterThanOrEqual(44);
    expect(sizes.controlHeight).toBeGreaterThanOrEqual(44);
  });

  it('sets text through the bundled brand font, never a synthesized weight', () => {
    for (const style of Object.values(type)) {
      expect(style.fontFamily).toMatch(/^GeneralSans-/);
      expect(style).not.toHaveProperty('fontWeight');
    }
  });
});
