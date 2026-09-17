import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('ios/App/App/NativeAdPlugin.swift', 'utf8');

describe('iOS native ad validator invariants', () => {
  it('keeps MediaView at least 120pt in both dimensions', () => {
    expect(source).toContain('media.widthAnchor.constraint(greaterThanOrEqualToConstant: 120)');
    expect(source).toContain('media.heightAnchor.constraint(greaterThanOrEqualToConstant: 120)');
    expect(source).toContain('media.setContentCompressionResistancePriority(.required, for: .vertical)');
  });

  it('contains the complete asset stack inside GADNativeAdView', () => {
    expect(source).toContain('adView.clipsToBounds = true');
    expect(source).toContain('stack.bottomAnchor.constraint(equalTo: adView.bottomAnchor, constant: -10)');
    expect(source).not.toContain('stack.bottomAnchor.constraint(lessThanOrEqualTo: adView.bottomAnchor');
  });

  it('clips the host view instead of compressing the native ad frame', () => {
    expect(source).toContain('var frame = CGRect(x: x, y: y, width: w, height: h)');
    expect(source).not.toContain('height: max(0, h - clipTop - clipBottom)');
    expect(source).toContain('func apply(fullFrame: CGRect, visible: CGRect, exclusions: [AlgoAdExclusion] = [])');
    expect(source).toContain('adHeight.constant = fullFrame.height');
    expect(source).toContain('let hidden = visible.height < 24 || visible.width < 24');
  });

  it('repositions without implicit animation so the overlay cannot jitter while scrolling', () => {
    for (const file of ['ios/App/App/NativeAdPlugin.swift', 'ios/App/App/AlgoAdClipHost.swift']) {
      const src = readFileSync(file, 'utf8');
      expect(src).toContain('CATransaction.setDisableActions(true)');
      expect(src).toContain('UIView.performWithoutAnimation');
      // A layout pass only when a constant really changed.
      expect(src).toContain('if needsLayout { layoutIfNeeded() }');
    }
  });
});

describe('web-side ad geometry', () => {
  const slot = readFileSync('src/components/ads/NativeAdSlot.tsx', 'utf8');

  it('sends sub-pixel geometry so the overlay never steps against smooth scrolling', () => {
    expect(slot).not.toContain('const top = Math.round(r.top);');
    expect(slot).toContain('const top = r.top;');
    expect(slot).toContain('Math.abs(a.y - b.y) < 0.02');
  });
});