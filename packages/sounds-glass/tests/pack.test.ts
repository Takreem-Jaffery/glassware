import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
// @ts-expect-error: a plain .mjs script, no types needed
import { buildAudioModule } from '../scripts/build-audio.mjs';
import { glass, credits } from '../src/index';
import { DRAG_LOOP, TAP_DEEP, TAP_GLASS } from '../src/audio';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function bytes(dataUrl: string): Buffer {
    const comma = dataUrl.indexOf(',');
    expect(dataUrl.slice(0, comma)).toMatch(/^data:audio\/(mpeg|wav);base64$/);
    return Buffer.from(dataUrl.slice(comma + 1), 'base64');
}

describe('generated audio module', () => {
    it('is up to date with the files in audio/ (run npm run build:audio if this fails)', () => {
                const eol = (s: string) => s.replace(/\r\n/g, '\n');
        const committed = readFileSync(path.join(root, 'src/audio.ts'), 'utf8');
        expect(eol(committed)).toBe(eol(buildAudioModule(root)));
    });

    it('holds real MP3 data for the two taps', () => {
        for (const url of [TAP_DEEP, TAP_GLASS]) {
            const data = bytes(url);
            const startsWithId3 = data.subarray(0, 3).toString('latin1') === 'ID3';
            const startsWithFrame = data[0] === 0xff && (data[1] & 0xe0) === 0xe0;
            expect(startsWithId3 || startsWithFrame).toBe(true);
            expect(data.length).toBeGreaterThan(1000);
        }
    });

    it('holds a mono 16-bit WAV for the drag loop, about 0.84 s long', () => {
        const data = bytes(DRAG_LOOP);
        expect(data.subarray(0, 4).toString('latin1')).toBe('RIFF');
        expect(data.subarray(8, 12).toString('latin1')).toBe('WAVE');
        const channels = data.readUInt16LE(22);
        const rate = data.readUInt32LE(24);
        const bits = data.readUInt16LE(34);
        expect(channels).toBe(1);
        expect(bits).toBe(16);
        const dataBytes = data.readUInt32LE(40);
        const seconds = dataBytes / (rate * channels * (bits / 8));
        expect(seconds).toBeGreaterThan(0.8);
        expect(seconds).toBeLessThan(0.9);
    });

    it('stays within the size budget', () => {
        const total = TAP_DEEP.length + TAP_GLASS.length + DRAG_LOOP.length;
        expect(total).toBeLessThan(130_000);
    });
});

describe('glass pack', () => {
    it('has a named tap with two layers and a slide sound', () => {
        expect(glass.name).toBe('glass');
        expect(glass.tap.layers).toHaveLength(2);
        expect(glass.slide.url).toBe(DRAG_LOOP);
    });

    it('layers the deep tap first, at full gain, and the glass tone after it, quieter and slightly later', () => {
        const [deep, tone] = glass.tap.layers;
        expect(deep.url).toBe(TAP_DEEP);
        expect(deep.gain).toBe(1);
        expect(tone.url).toBe(TAP_GLASS);
        expect(tone.gain!).toBeGreaterThan(0);
        expect(tone.gain!).toBeLessThan(deep.gain!);
        expect(tone.delay!).toBeGreaterThan(0);
        expect(tone.delay!).toBeLessThan(0.05);
    });

    it('varies repeated clicks a little, not a lot', () => {
        expect(glass.tap.pitchVariation!).toBeGreaterThan(0);
        expect(glass.tap.pitchVariation!).toBeLessThanOrEqual(0.06);
        expect(glass.tap.volumeVariation!).toBeGreaterThan(0);
        expect(glass.tap.volumeVariation!).toBeLessThanOrEqual(3);
    });
});

describe('credits', () => {
    it('names the three recordings and their authors', () => {
        expect(credits.map((c) => c.author).sort()).toEqual(['Cpfcfan10', 'FOSSarts', 'PrimeJunt']);
    });

    it('gives each a Freesound source, a license and a license link', () => {
        for (const c of credits) {
            expect(c.source).toMatch(/^https:\/\/freesound\.org\/s\/\d+\/$/);
            expect(c.license).toMatch(/^(CC BY 4\.0|CC0 1\.0)$/);
            expect(c.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
            expect(c.changes.length).toBeGreaterThan(10);
        }
    });

    it('is mirrored in CREDITS.md, so the file and the data cannot drift apart', () => {
        const file = readFileSync(path.join(root, 'CREDITS.md'), 'utf8');
        for (const c of credits) {
            expect(file).toContain(c.title);
            expect(file).toContain(c.author);
            expect(file).toContain(c.source.replace(/\/$/, ''));
        }
    });

    it('only credits recordings the pack can use commercially', () => {
        for (const c of credits) expect(c.license).not.toMatch(/NC|ND/);
    });
});