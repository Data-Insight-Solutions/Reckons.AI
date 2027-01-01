import { describe, it, expect } from 'vitest';
import { svgImageSrc, isSvgObject, MAX_SVG_OBJECT_CHARS } from '../svg-object';

const RAW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" fill="#2E7D32"/></svg>';

describe('svgImageSrc', () => {
  it('returns an image/svg+xml data URL unchanged', () => {
    const url = 'data:image/svg+xml;base64,PHN2Zy8+';
    expect(svgImageSrc(url)).toBe(url);
  });

  it('accepts the utf8 (non-base64) svg data URL form too', () => {
    const url = 'data:image/svg+xml;utf8,<svg/>';
    expect(svgImageSrc(url)).toBe(url);
  });

  it('returns a same-origin .svg path unchanged', () => {
    expect(svgImageSrc('/svg/alpha.svg')).toBe('/svg/alpha.svg');
    expect(svgImageSrc('/svg/alpha.svg?v=2')).toBe('/svg/alpha.svg?v=2');
  });

  it('returns an https .svg url unchanged', () => {
    expect(svgImageSrc('https://cdn.test/a.svg')).toBe('https://cdn.test/a.svg');
  });

  it('wraps raw <svg>…</svg> markup into a base64 data URL that decodes back', () => {
    const src = svgImageSrc(RAW);
    expect(src).toMatch(/^data:image\/svg\+xml;base64,/);
    const decoded = decodeURIComponent(escape(atob(src!.split(',')[1])));
    expect(decoded).toBe(RAW);
  });

  it('returns null for an emoji, plain text, and a non-svg url', () => {
    expect(svgImageSrc('👤')).toBeNull();
    expect(svgImageSrc('a green circle')).toBeNull();
    expect(svgImageSrc('https://test/a.png')).toBeNull();
    expect(svgImageSrc('data:image/png;base64,AAAA')).toBeNull();
  });

  it('returns null for empty/nullish input', () => {
    expect(svgImageSrc('')).toBeNull();
    expect(svgImageSrc('   ')).toBeNull();
    expect(svgImageSrc(null)).toBeNull();
    expect(svgImageSrc(undefined)).toBeNull();
  });

  it('declines an oversize object value', () => {
    const huge = '<svg viewBox="0 0 1 1" width="1" height="1">' + '<rect/>'.repeat(20_000) + '</svg>';
    expect(huge.length).toBeGreaterThan(MAX_SVG_OBJECT_CHARS);
    expect(svgImageSrc(huge)).toBeNull();
  });

  it('does not treat a bare http(s) link without .svg as an svg', () => {
    expect(svgImageSrc('http://svg.example')).toBeNull();
  });
});

describe('isSvgObject', () => {
  it('mirrors svgImageSrc as a boolean', () => {
    expect(isSvgObject('/svg/x.svg')).toBe(true);
    expect(isSvgObject('👤')).toBe(false);
  });
});
