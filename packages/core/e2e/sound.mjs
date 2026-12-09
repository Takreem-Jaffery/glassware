// Sound test: do the built-in sounds actually produce audio in a real browser?
//
// A click on a real attached button plays a preset through Web Audio. Here the
// audio context is swapped for an OfflineAudioContext, which renders the sound
// to a buffer instead of a speaker, so the samples can be measured: is there
// sound, does it stay below clipping, does it end, is the pitch right, does the
// volume option scale it.
//
// Run:  npm run test:sound     (needs: npm i -D playwright, npx playwright install chromium)

import { build } from 'esbuild';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const RATE = 44100;

const bundle = await build({
    entryPoints: [path.join(here, '../src/index.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'Glassware',
    write: false,
    logLevel: 'error',
});
const libraryCode = bundle.outputFiles[0].text;

const browser = await chromium.launch();
let failures = 0;
let total = 0;

function check(name, ok, detail = '') {
    total++;
    if (!ok) failures++;
    console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${detail ? '  ' + detail : ''}`);
}

// Click a button set up with `config`, render what it played, and measure it.
async function render(config) {
    const page = await browser.newPage();
    await page.setContent('<button id="b">Click me</button>');
    await page.evaluate((rate) => {
        window.__contexts = [];
        window.AudioContext = class extends OfflineAudioContext {
            constructor() {
                super(1, rate, rate); // one second, mono
                window.__contexts.push(this);
            }
        };
    }, RATE);
    await page.addScriptTag({ content: libraryCode });
    await page.evaluate((cfg) => {
        Glassware.attach(document.getElementById('b'), cfg);
    }, config);
    await page.click('#b');
    const result = await page.evaluate(async (rate) => {
        if (window.__contexts.length === 0) return { contexts: 0 };
        const buffer = await window.__contexts[0].startRendering();
        const x = buffer.getChannelData(0);
        let peak = 0;
        let lastAudible = 0;
        for (let i = 0; i < x.length; i++) {
            const a = Math.abs(x[i]);
            if (a > peak) peak = a;
            if (a > 0.002) lastAudible = i;
        }
        const rms = (from, to) => {
            let sum = 0;
            for (let i = from; i < to; i++) sum += x[i] * x[i];
            return Math.sqrt(sum / (to - from));
        };
        // sign changes in the first 10 ms: twice the frequency
        let crossings = 0;
        const tenMs = Math.floor(rate * 0.01);
        for (let i = 1; i < tenMs; i++) if (x[i - 1] < 0 !== x[i] < 0) crossings++;
        return {
            contexts: window.__contexts.length,
            peak,
            lastAudibleSeconds: lastAudible / rate,
            tailRms: rms(Math.floor(rate * 0.6), rate),
            crossingsIn10ms: crossings,
        };
    }, RATE);
    await page.close();
    return result;
}

// Longest the sound may last (its ring-out plus a little) and the pitch of its
// first tone, from the recipes in src/sound.ts.
const PRESETS = {
    click: { maxSeconds: 0.12, minSeconds: 0.01 },
    tick: { maxSeconds: 0.09, minSeconds: 0.005, hz: 2600 },
    pop: { maxSeconds: 0.15, minSeconds: 0.02 },
    glass: { maxSeconds: 0.55, minSeconds: 0.2 },
};

for (const [name, spec] of Object.entries(PRESETS)) {
    const r = await render({ sound: name, soundVolume: 1 });
    check(`${name}: plays through one audio context`, r.contexts === 1, `contexts ${r.contexts}`);
    check(`${name}: is audible`, r.peak > 0.05, `peak ${r.peak?.toFixed(3)}`);
    check(`${name}: does not clip`, r.peak < 0.95, `peak ${r.peak?.toFixed(3)}`);
    check(
        `${name}: ends within its length`,
        r.lastAudibleSeconds >= spec.minSeconds && r.lastAudibleSeconds <= spec.maxSeconds,
        `last audible ${r.lastAudibleSeconds?.toFixed(3)}s, allowed ${spec.minSeconds} to ${spec.maxSeconds}s`
    );
    check(`${name}: is silent after 0.6s`, r.tailRms < 0.0001, `tail rms ${r.tailRms?.toExponential(2)}`);
    if (spec.hz) {
        const expected = spec.hz * 2 * 0.01;
        check(
            `${name}: pitch is about ${spec.hz} Hz`,
            Math.abs(r.crossingsIn10ms - expected) <= 6,
            `${r.crossingsIn10ms} crossings in 10 ms, expected about ${expected}`
        );
    }
}

const loud = await render({ sound: 'glass', soundVolume: 1 });
const quiet = await render({ sound: 'glass', soundVolume: 0.2 });
check(
    'soundVolume scales the loudness',
    Math.abs(quiet.peak / loud.peak - 0.2) < 0.03,
    `ratio ${(quiet.peak / loud.peak).toFixed(3)}, expected 0.2`
);

const dflt = await render({ sound: 'glass' });
const half = await render({ sound: 'glass', soundVolume: 0.5 });
check('default volume is 0.5', Math.abs(dflt.peak - half.peak) < 1e-6, `${dflt.peak?.toFixed(3)} vs ${half.peak?.toFixed(3)}`);

const silent = await render({});
check('no sound option: nothing is played', silent.contexts === 0, `contexts ${silent.contexts}`);

const muted = await render({ sound: 'glass', soundVolume: 0 });
check('volume 0: nothing is played', muted.contexts === 0, `contexts ${muted.contexts}`);

await browser.close();
console.log(`\n${total - failures}/${total} checks passed`);
process.exit(failures ? 1 : 0);