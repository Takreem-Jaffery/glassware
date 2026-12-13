// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { resolveConfig, resolveSlideSound } from '../src/config';

describe('resolveSlideSound', () => {
    it('keeps a valid slide sound', () => {
        expect(resolveSlideSound({ url: '/loop.wav', gain: 0.8 })).toEqual({ url: '/loop.wav', gain: 0.8 });
    });

    it('treats a string as the url, trimmed', () => {
        expect(resolveSlideSound('  /loop.wav ')).toEqual({ url: '/loop.wav' });
    });

    it.each([null, undefined, 5, '', '  ', {}, { url: '' }, { url: 7 }, []])('rejects %j', (value) => {
        expect(resolveSlideSound(value)).toBeUndefined();
    });

    it('clamps the gain and drops a non-number gain', () => {
        expect(resolveSlideSound({ url: '/a', gain: 99 })?.gain).toBe(4);
        expect(resolveSlideSound({ url: '/a', gain: -1 })?.gain).toBe(0);
        expect(resolveSlideSound({ url: '/a', gain: NaN })).toEqual({ url: '/a' });
    });
});

describe('resolveConfig: slideSound', () => {
    it('keeps a valid one, from an object or a string', () => {
        expect(resolveConfig({ slideSound: { url: '/a.wav' } }).slideSound).toEqual({ url: '/a.wav' });
        expect(resolveConfig({ slideSound: '/a.wav' }).slideSound).toEqual({ url: '/a.wav' });
    });

    it('keeps null, which means silent', () => {
        expect(resolveConfig({ slideSound: null }).slideSound).toBeNull();
    });

    it('ignores unusable values', () => {
        expect('slideSound' in resolveConfig({ slideSound: '' })).toBe(false);
        expect('slideSound' in resolveConfig({ slideSound: { url: '' } })).toBe(false);
        expect('slideSound' in resolveConfig({ slideSound: 4 as never })).toBe(false);
        expect('slideSound' in resolveConfig({ slideSound: undefined })).toBe(false);
    });
});