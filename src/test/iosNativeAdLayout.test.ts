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

  it('does not crop or compress the native ad frame while scrolling', () => {
    expect(source).toContain('var frame = CGRect(x: x, y: y, width: w, height: h)');
    expect(source).toContain('w >= 144 && h >= 280');
    expect(source).not.toContain('height: max(0, h - clipTop - clipBottom)');
    expect(source).toContain('view.isHidden = !layout.isFullyVisible');
    expect(source).toContain('view.layoutIfNeeded()');
  });
});