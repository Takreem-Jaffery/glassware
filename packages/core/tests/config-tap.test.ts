// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { resolveConfig, resolveTapSound, TAP_RANGES } from '../src/config';

describe('resolveTapSound', () => {
    it('keeps a valid tap', () => {
        const tap = { layers: [{ url: '/a.mp3', gain: 0.7, delay: 0.01 }], pitchVariation: 0.03, volumeVariation: 1.5 };
        expect(resolveTapSound(tap)).toEqual(tap);
    });

    it('does not invent defaults for keys that were not given', () => {
        expect(resolveTapSound({ layers: [{ url: '/a.mp3' }] })).toEqual({ layers: [{ url: '/a.mp3' }] });
    });

    it.each([null, undefined, 5, 'x', {}, { layers: 'a' }, { layers: [] }, { layers: [{}] }, { layers: [{ url: '  ' }] }])(
        'rejects %j',
        (value) => {
            expect(resolveTapSound(value)).toBeUndefined();
        }
    );

    it('drops layers without a url but keeps the others', () => {
        const tap = resolveTapSound({ layers: [{ url: '' }, null, { url: '/a.mp3' }, 7] });
        expect(tap?.layers).toEqual([{ url: '/a.mp3' }]);
    });

    it('trims urls', () => {
        expect(resolveTapSound({ layers: [{ url: ' /a.mp3 ' }] })?.layers[0].url).toBe('/a.mp3');
    });

    it('clamps numbers into range and drops non-numbers', () => {
        const tap = resolveTapSound({
            layers: [{ url: '/a.mp3', gain: 99, delay: -3 }, { url: '/b.mp3', gain: NaN, delay: '1' }],
            pitchVariation: 5,
            volumeVariation: -2,
        })!;
        expect(tap.layers[0]).toEqual({ url: '/a.mp3', gain: TAP_RANGES.gain[1], delay: TAP_RANGES.delay[0] });
        expect(tap.layers[1]).toEqual({ url: '/b.mp3' });
        expect(tap.pitchVariation).toBe(TAP_RANGES.pitchVariation[1]);
        expect(tap.volumeVariation).toBe(TAP_RANGES.volumeVariation[0]);
    });

    it('does not mutate its input', () => {
        const input = { layers: [{ url: ' /a.mp3 ', gain: 50 }], pitchVariation: 9 };
        resolveTapSound(input);
        expect(input).toEqual({ layers: [{ url: ' /a.mp3 ', gain: 50 }], pitchVariation: 9 });
    });
});

describe('resolveConfig: recorded sound', () => {
    it('keeps a valid tap object', () => {
        const result = resolveConfig({ sound: { layers: [{ url: '/a.mp3' }] } });
        expect(result.sound).toEqual({ layers: [{ url: '/a.mp3' }] });
    });

    it('ignores a tap with no usable layers', () => {
        expect('sound' in resolveConfig({ sound: { layers: [] } })).toBe(false);
        expect('sound' in resolveConfig({ sound: {} as never })).toBe(false);
    });

    it('still treats strings and null the same way', () => {
        expect(resolveConfig({ sound: 'pop' }).sound).toBe('pop');
        expect(resolveConfig({ sound: null }).sound).toBeNull();
    });
});