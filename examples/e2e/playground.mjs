// End-to-end check of the playground, in real Chromium.
//
// Starts its own dev server, then drives the page like a person would:
// drags the test button around, uploads images, uses the keyboard. At every
// stop it also compares the brightness the page reports with the brightness
// of the real pixels under the button (a screenshot with the content hidden).
//
// Run:  npm run test:playground   (needs: npm i -D playwright, npx playwright install chromium)

import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOLERANCE = 0.05;
const shots = os.tmpdir(); // screenshots of the drag tests land here

const server = await createServer({
    root: path.join(here, '..'),
    logLevel: 'error',
    server: { port: 5188, strictPort: false },
});
await server.listen();
const url = server.resolvedUrls.local[0];

const browser = await chromium.launch();
const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok: !!ok, detail });
};

// Runs in the page: mean relative luminance of a PNG given as base64.
async function luminanceOfPng(base64) {
    const img = new Image();
    img.src = 'data:image/png;base64,' + base64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    const lin = (v) => {
        const n = v / 255;
        return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
    };
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
        total += 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]);
    }
    return total / (data.length / 4);
}

async function newPage(viewport, options = {}) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...options });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(url);
    await page.waitForSelector('#live');
    await page.waitForTimeout(400);
    return { page, context, errors };
}

// What the readout says about the test button right now.
async function readout(page) {
    return page.evaluate(() => {
        const live = document.getElementById('live');
        const text = document.getElementById('status-text').textContent ?? '';
        const brightness = /brightness ([0-9.]+)/.exec(text);
        return {
            textColor: live.style.getPropertyValue('--glass-text-color'),
            brightness: brightness ? Number(brightness[1]) : null,
            text,
        };
    });
}

// Drag the test button so its centre ends up at (x, y), in one smooth motion.
async function dragTo(page, x, y) {
    const box = await page.locator('#live').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(220);
}

// Brightness of the real pixels under the test button, with the content hidden.
async function truthUnderButton(page) {
    const box = await page.locator('#live').boundingBox();
    await page.evaluate(() => { document.getElementById('main').style.visibility = 'hidden'; });
    const png = await page.screenshot({
        clip: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) },
    });
    await page.evaluate(() => { document.getElementById('main').style.visibility = 'visible'; });
    return page.evaluate(`(${luminanceOfPng.toString()})("${png.toString('base64')}")`);
}

async function compareToPixels(page, label) {
    const r = await readout(page);
    const truth = await truthUnderButton(page);
    const diff = r.brightness === null ? 1 : Math.abs(r.brightness - truth);
    check(`${label}: reported brightness matches the real pixels`, diff <= TOLERANCE, `page ${r.brightness}, pixels ${truth.toFixed(3)}`);
    return r;
}

const LIGHT = 'rgb(245, 245, 245)';
const toMode = (color) => (color === '#f5f5f5' ? 'light' : 'dark');

// ---------------------------------------------------------------------------
// 1. Layout
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 });
    const m = await page.evaluate(() => {
        const r = document.querySelector('.panel').getBoundingClientRect();
        return { right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight };
    });
    check('panel is flush with the right edge', m.right === m.vw, `right ${m.right} of ${m.vw}`);
    check('panel runs the full window height', m.top === 0 && m.bottom === m.vh, `${m.top}..${m.bottom} of ${m.vh}`);

    // every background loads without errors
    const options = await page.$$eval('#bg option', (o) => o.map((x) => x.value));
    for (const value of options) {
        await page.selectOption('#bg', value);
        await page.waitForTimeout(250);
    }
    check('all backgrounds load without errors', errors.length === 0, errors.join(' | '));
    await context.close();
}
{
    const { page, context } = await newPage({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    check('no sideways scrolling on a phone', !overflow);
    await context.close();
}

// ---------------------------------------------------------------------------
// 2. Dragging over the animated blobs (still, so positions are repeatable)
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 }, { reducedMotion: 'reduce' });
    await page.selectOption('#bg', 'blobs');
    await page.waitForTimeout(300);

    const seen = { light: 0, dark: 0 };
    // (604, 476) is the bright cyan highlight; the rest are dim or in between.
    const stops = [[90, 560], [300, 600], [520, 420], [604, 476], [640, 300], [760, 560], [820, 150], [150, 140], [700, 700]];
    for (const [x, y] of stops) {
        await dragTo(page, x, y);
        const r = await compareToPixels(page, `blobs at ${x},${y}`);
        seen[toMode(r.textColor)]++;
        // the text follows the 0.19 equal-contrast cutoff, applied to the worst-case value
        // (anything within 0.03 of it may go either way)
        const contrast = await page.evaluate(() => Number(document.getElementById('status-text').dataset.contrast));
        const wrong = (contrast > 0.22 && toMode(r.textColor) !== 'dark') || (contrast < 0.16 && toMode(r.textColor) !== 'light');
        check(`blobs at ${x},${y}: text color matches contrast value ${contrast} (average ${r.brightness})`, !wrong, r.text);
    }
    check('dragging over the blobs uses both light and dark text', seen.light > 0 && seen.dark > 0, JSON.stringify(seen));
    await page.screenshot({ path: path.join(shots, 'glassware-blobs-drag.png') });

    // the text follows brightness: dark text only on bright spots
    await dragTo(page, 604, 476);
    const bright = await readout(page);
    await dragTo(page, 60, 700);
    const dim = await readout(page);
    check('text flips between a bright and a dim spot', toMode(bright.textColor) !== toMode(dim.textColor), `${bright.textColor} (${bright.brightness}) vs ${dim.textColor} (${dim.brightness})`);

    // the button cannot be dragged under the panel or out of the window
    await dragTo(page, 1270, 790);
    const edge = await page.evaluate(() => {
        const b = document.getElementById('live').getBoundingClientRect();
        const m = document.getElementById('main').getBoundingClientRect();
        return { right: b.right, bottom: b.bottom, mainRight: m.right, mainBottom: m.bottom };
    });
    check('the button stays inside the content area', edge.right <= edge.mainRight && edge.bottom <= edge.mainBottom, JSON.stringify(edge));

    // keyboard and double-click
    await page.focus('#live');
    const before = await page.evaluate(() => document.getElementById('live').style.translate);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const after = await page.evaluate(() => document.getElementById('live').style.translate);
    check('arrow keys move the button', before !== after, `${before} -> ${after}`);
    await page.dblclick('#live');
    const reset = await page.evaluate(() => document.getElementById('live').style.translate);
    check('double-click puts the button back', /^0px( 0px)?$/.test(reset), reset);

    check('no errors while dragging over blobs', errors.length === 0, errors.join(' | '));
    await context.close();
}

// ---------------------------------------------------------------------------
// 3. Uploading an image: left half black, right half white
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 }, { reducedMotion: 'reduce' });

    const dataUrl = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 300;
        const x = c.getContext('2d');
        x.fillStyle = '#000';
        x.fillRect(0, 0, 200, 300);
        x.fillStyle = '#fff';
        x.fillRect(200, 0, 200, 300);
        return c.toDataURL('image/png');
    });
    const buffer = Buffer.from(dataUrl.split(',')[1], 'base64');

    await page.setInputFiles('#file', { name: 'half.png', mimeType: 'image/png', buffer });
    await page.waitForFunction(() => document.getElementById('bg').value === 'upload');
    await page.waitForTimeout(400);

    const note = await page.textContent('#upload-note');
    check('the upload is acknowledged', /half\.png/.test(note ?? ''), note ?? '');
    const hasImage = await page.evaluate(() => getComputedStyle(document.getElementById('stage')).backgroundImage.startsWith('url('));
    check('the uploaded image becomes the background', hasImage);

    await dragTo(page, 150, 500);
    const onBlack = await compareToPixels(page, 'upload, black half');
    check('upload: light text on the black half', toMode(onBlack.textColor) === 'light', onBlack.text);

    await dragTo(page, 800, 500);
    const onWhite = await compareToPixels(page, 'upload, white half');
    check('upload: dark text on the white half', toMode(onWhite.textColor) === 'dark', onWhite.text);
    await page.screenshot({ path: path.join(shots, 'glassware-upload-drag.png') });

    // the page's own text picks a tone too: a half-and-half image averages near the middle, so only check it is set
    const tone = await page.evaluate(() => document.getElementById('stage').dataset.tone);
    check('page text tone is chosen for the upload', tone === 'light' || tone === 'dark', String(tone));

    // not an image: refused, and the current background stays
    await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await page.waitForTimeout(200);
    const refused = await page.evaluate(() => ({
        error: document.getElementById('upload-note').classList.contains('error'),
        bg: document.getElementById('bg').value,
    }));
    check('a non-image file is refused with a message', refused.error && refused.bg === 'upload', JSON.stringify(refused));

    // a file that claims to be an image but is not
    await page.setInputFiles('#file', { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') });
    await page.waitForTimeout(400);
    const broken = await page.evaluate(() => document.getElementById('upload-note').classList.contains('error'));
    check('a broken image is refused with a message', broken);

    check('no errors while uploading', errors.length === 0, errors.join(' | '));
    await context.close();
}

// ---------------------------------------------------------------------------
// 4. Sunset halo: bright everywhere, text stays dark, readout matches pixels
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 }, { reducedMotion: 'reduce' });
    await page.selectOption('#bg', 'sunset');
    await page.waitForTimeout(300);
    for (const [x, y] of [[120, 120], [470, 360], [700, 640]]) {
        await dragTo(page, x, y);
        const r = await compareToPixels(page, `sunset at ${x},${y}`);
        check(`sunset at ${x},${y}: dark text`, toMode(r.textColor) === 'dark', r.text);
    }
    check('no errors on the sunset background', errors.length === 0, errors.join(' | '));
    await context.close();
}

// ---------------------------------------------------------------------------
// 5. Animated blobs really animate, and the text keeps up
// ---------------------------------------------------------------------------
{
    const { page, context } = await newPage({ width: 1280, height: 800 });
    await page.selectOption('#bg', 'blobs');
    const pixel = () => page.evaluate(() => {
        const c = document.getElementById('blobs');
        return Array.from(c.getContext('2d', { willReadFrequently: true }).getImageData(400, 300, 1, 1).data).join(',');
    });
    const first = await pixel();
    await page.waitForTimeout(2500);
    const second = await pixel();
    check('the blobs move on their own', first !== second, `${first} -> ${second}`);
    await context.close();
}

// ---------------------------------------------------------------------------
// 6. Click sound controls
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 }, { reducedMotion: 'reduce' });
    // Count tones instead of making noise: each oscillator is one tone.
    await page.evaluate(() => {
        window.__tones = 0;
        const param = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
        window.AudioContext = class {
            currentTime = 0;
            state = 'running';
            destination = {};
            createOscillator() { window.__tones++; return { type: '', frequency: param(), connect() {}, start() {}, stop() {} }; }
            createGain() { return { gain: param(), connect() {} }; }
            resume() { return Promise.resolve(); }
            close() { return Promise.resolve(); }
        };
    });
    const tones = () => page.evaluate(() => window.__tones);
    const dragLive = async (dx) => {
        const box = await page.locator('#live').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 6 });
        await page.mouse.up();
    };

    check('sound is off at first: a click is silent', (await page.click('#live'), await tones()) === 0);
    check('the volume slider is disabled while the sound is off', await page.locator('#soundVolume').isDisabled());

    await page.selectOption('#sound', 'glass');
    check('choosing a sound plays it (glass is four tones)', (await tones()) === 4, `tones ${await tones()}`);
    check('the volume slider is enabled once a sound is chosen', await page.locator('#soundVolume').isEnabled());
    check('the code snippet includes the sound', (await page.textContent('#snippet')).includes("sound: 'glass'"));

    await page.click('#live');
    check('clicking the glass button plays the sound', (await tones()) === 8, `tones ${await tones()}`);

    await dragLive(120);
    check('dragging the button does not play it', (await tones()) === 8, `tones ${await tones()}`);
    await page.click('#live');
    check('a click after a drag plays again', (await tones()) === 12, `tones ${await tones()}`);

    await page.selectOption('#sound', 'tick');
    await page.fill('#soundVolume', '0.8');
    await page.locator('#soundVolume').dispatchEvent('input');
    await page.locator('#soundVolume').dispatchEvent('change');
    check('the volume appears in the snippet', (await page.textContent('#snippet')).includes('soundVolume: 0.8'), await page.textContent('#snippet'));

    await page.selectOption('#sound', '');
    const before = await tones();
    await page.click('#live');
    check('choosing Off silences it again', (await tones()) === before);
    check('the snippet drops the sound', !(await page.textContent('#snippet')).includes('sound'));

    await page.selectOption('#sound', 'pop');
    await page.click('#reset');
    check('Reset turns the sound off', (await page.inputValue('#sound')) === '');
    check('no errors with sound controls', errors.length === 0, errors.join(' | '));
    await context.close();
}

// ---------------------------------------------------------------------------
// 7. Recorded sounds: the glass tap and the drag sound
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 }, { reducedMotion: 'reduce' });
    // A stand-in for Web Audio that counts what would be played, so the test is silent.
    await page.evaluate(() => {
        const a = (window.__audio = { sources: 0, loops: 0, stopped: 0, targets: [], decoded: 0 });
        const param = () => ({ value: 0, setTargetAtTime(v) { a.targets.push(v); } });
        window.AudioContext = class {
            currentTime = 0;
            state = 'running';
            destination = {};
            decodeAudioData() { a.decoded++; return Promise.resolve({ duration: 0.8 }); }
            createBufferSource() {
                a.sources++;
                return {
                    buffer: null, loop: false, playbackRate: { value: 1 }, connect() {}, disconnect() {},
                    start() { if (this.loop) a.loops++; }, stop() { a.stopped++; },
                };
            }
            createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
            createDynamicsCompressor() {
                return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} };
            }
            resume() { return Promise.resolve(); }
            close() { return Promise.resolve(); }
        };
    });
    const audio = () => page.evaluate(() => ({ ...window.__audio, targets: [...window.__audio.targets] }));
    const waitFor = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 3000 }).then(() => true, () => false);
    const dragLiveFast = async (dx) => {
        const box = await page.locator('#live').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 12 });
    };

    check('the recorded click and drag sounds are offered',
        (await page.locator('#sound option[value="pack"]').count()) === 1 &&
        (await page.locator('#slideSound option[value="pack"]').count()) === 1);

    await page.selectOption('#sound', 'pack');
    check('choosing the recorded tap plays both of its layers', await waitFor(() => window.__audio.sources === 2), `sources ${(await audio()).sources}`);
    check('the snippet uses the sound pack', (await page.textContent('#snippet')).includes('sound: glass.tap') &&
        (await page.textContent('#snippet')).includes("from '@glassware/sounds-glass'"));
    check('the volume slider is enabled by the recorded sound', await page.locator('#soundVolume').isEnabled());

    await page.click('#live');
    check('clicking plays the recorded tap again', await waitFor(() => window.__audio.sources === 4), `sources ${(await audio()).sources}`);

    check('the drag sound is silent until chosen', (await audio()).loops === 0);
    await page.selectOption('#slideSound', 'pack');
    check('the snippet includes the drag sound', (await page.textContent('#snippet')).includes('slideSound: glass.slide'));

    await dragLiveFast(260);
    check('dragging starts the looping drag sound', await waitFor(() => window.__audio.loops === 1), JSON.stringify(await audio()));
    check('the drag sound has volume while the button moves', (await audio()).targets.some((v) => v > 0));
    await page.mouse.up();
    await page.waitForTimeout(100);
    const after = await audio();
    check('releasing fades the drag sound out and stops it', after.targets[after.targets.length - 1] === 0 && after.stopped >= 1, JSON.stringify(after));
    check('dragging did not also play the click', after.sources === 5, `sources ${after.sources}`);

    await page.click('#live');
    check('a click after a drag plays the tap again', await waitFor(() => window.__audio.sources === 7), `sources ${(await audio()).sources}`);

    await page.selectOption('#slideSound', '');
    await dragLiveFast(-200);
    await page.mouse.up();
    check('turning the drag sound off silences dragging', (await audio()).loops === 1);

    await page.click('#reset');
    check('Reset turns both sounds off', (await page.inputValue('#sound')) === '' && (await page.inputValue('#slideSound')) === '');
    check('no errors with recorded sounds', errors.length === 0, errors.join(' | '));
    await context.close();
}

// ---------------------------------------------------------------------------
// 8. Crackable glass
// ---------------------------------------------------------------------------
{
    // Normal motion, so the pieces really are made and flown.
    const { page, context, errors } = await newPage({ width: 1280, height: 800 });
    const attr = () => page.getAttribute('#live', 'data-glass-crack');
    const layers = () => page.evaluate(() => document.querySelectorAll('#live .glass-crack, #live .glass-shards, #live .glass-pane').length);
    const waitFor = (fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
    const clickFast = async (n) => { for (let i = 0; i < n; i++) await page.click('#live'); };
    const setSelect = (id, value) => page.selectOption(id, value);
    const setRange = async (id, value) => {
        await page.fill(id, String(value));
        await page.locator(id).dispatchEvent('input');
    };

    check('cracking is off at first: many fast clicks change nothing', (await clickFast(8), await attr()) === null);
    check('the crack controls are disabled while it is off',
        (await page.locator('#crackEffect').isDisabled()) && (await page.locator('#crackNow').isDisabled()));

    // Rapid trigger
    await setSelect('#crackMode', 'rapid');
    check('the crack controls are enabled once it is on', await page.locator('#crackEffect').isEnabled());
    check('the clicks-before-crack slider is only for the count trigger', await page.locator('#crackUntil').isDisabled());
    check('the snippet shows crack: true for the defaults', (await page.textContent('#snippet')).includes('crack: true'), await page.textContent('#snippet'));
    await clickFast(4);
    check('four fast clicks do not crack it', (await attr()) === null);
    await clickFast(1);
    check('the fifth fast click cracks it', (await attr()) === '1', String(await attr()));
    check('the cracks are drawn', (await page.locator('#live .glass-crack svg path').count()) > 5);
    check('the note says which stage', /stage 1 of 3/.test((await page.textContent('#crack-note')) ?? ''), await page.textContent('#crack-note'));
    await clickFast(1);
    check('each click after that cracks it more', (await attr()) === '2', String(await attr()));

    // Shatter, then the glass is whole again
    await clickFast(2);
    check('the last click shatters it', await waitFor(() => document.getElementById('live').getAttribute('data-glass-crack') === 'shatter', null, 1500), String(await attr()));
    check('the pieces are made', await waitFor(() => document.querySelectorAll('#live .glass-shard').length > 5, null, 1500));
    check('the note says it shattered', /Shattered/.test((await page.textContent('#crack-note')) ?? ''));
    check('the glass comes back on its own', await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack')), String(await attr()));
    check('no cracks, pieces or extra glass are left behind', (await layers()) === 0, `${await layers()} left`);

    // Manual control: Crack once: with 4 stages, three cracks and then the shatter
    await page.click('#crackNow');
    check('Crack once cracks the glass', (await attr()) === '1', String(await attr()));
    await page.click('#crackNow');
    check('a second Crack once adds a stage', (await attr()) === '2', String(await attr()));
    await page.click('#crackNow');
    await page.click('#crackNow');
    check('Crack once shatters it at the end', (await attr()) === 'shatter' || (await attr()) === null, String(await attr()));
    await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack'));

    // Healing
    await page.click('#crackNow');
    check('Crack once cracks the glass', (await attr()) === '1');
    await page.click('#healNow');
    check('Heal puts it back', (await attr()) === null);
    await setRange('#crackHeal', 1);
    await page.click('#crackNow');
    check('it heals by itself after the chosen time', await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack'), null, 3500));
    check('the healed cracks fade away and are removed', await waitFor(() => document.querySelectorAll('#live .glass-crack').length === 0, null, 3000));

    // Count trigger
    await setSelect('#crackMode', 'count');
    check('the clicks-before-crack slider is enabled for the count trigger', await page.locator('#crackUntil').isEnabled());
    await setRange('#crackUntil', 2);
    await clickFast(2);
    check('the first clicks do nothing', (await attr()) === null);
    await clickFast(1);
    check('the next click cracks it', (await attr()) === '1', String(await attr()));
    check('the snippet shows the count settings',
        /trigger: 'count'/.test(await page.textContent('#snippet')) && /clicksUntilCrack: 2/.test(await page.textContent('#snippet')), await page.textContent('#snippet'));

    // Stages and effects
    await setSelect('#crackMode', 'count');
    await setRange('#crackUntil', 0);
    await setRange('#crackStages', 3);
    await clickFast(2);
    check('with 3 stages the second click only cracks it', (await attr()) === '2', String(await attr()));
    await clickFast(1);
    check('with 3 stages it shatters on the third click', (await attr()) === 'shatter', String(await attr()));
    await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack'));

    for (const effect of ['dissolve', 'crumble']) {
        await setSelect('#crackEffect', effect);
        // Changing a setting restarts the cracking, and the page applies it a moment later:
        // let that happen before clicking, or the clicks can land on the glass that is being reset.
        await page.waitForTimeout(300);
        await clickFast(3);
        const pieces = await waitFor(() => document.querySelectorAll('#live .glass-shard').length > 5, null, 1500);
        const back = await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack'));
        const clean = await waitFor(() => document.querySelectorAll('#live .glass-crack, #live .glass-shards, #live .glass-pane').length === 0, null, 3000);
        check(`${effect}: pieces appear and the glass comes back`, pieces && back && clean,
            `pieces ${pieces}, back ${back}, clean ${clean}, attr ${await attr()}`);
        check(`${effect}: the snippet names it`, (await page.textContent('#snippet')).includes(`effect: '${effect}'`));
    }

    // Watery glass
    await setSelect('#type', 'watery');
    await setSelect('#crackEffect', 'fall');
    await clickFast(3);
    check('watery glass shatters and comes back', (await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack'))) && (await layers()) === 0);
    await setSelect('#type', 'frosted');

    // A drag is not a click
    await setSelect('#crackMode', 'count');
    await setRange('#crackUntil', 0);
    await setRange('#crackStages', 4);
    const box = await page.locator('#live').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    check('dragging the button does not crack it', (await attr()) === null, String(await attr()));
    await page.click('#live');
    check('a click after a drag does', (await attr()) === '1', String(await attr()));

    await page.click('#reset');
    check('Reset turns cracking off', (await page.inputValue('#crackMode')) === '' && (await attr()) === null);
    check('no errors with crackable glass', errors.length === 0, errors.join(' | '));
    await context.close();
}

// ---------------------------------------------------------------------------
// 9. Crack sounds
// ---------------------------------------------------------------------------
{
    const { page, context, errors } = await newPage({ width: 1280, height: 800 });
    // A stand-in for Web Audio that counts what would be played, so the test is silent.
    await page.evaluate(() => {
        const a = (window.__audio = { started: 0, stopped: 0 });
        const param = () => ({
            value: 0,
            setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setValueCurveAtTime() {},
        });
        window.AudioContext = class {
            currentTime = 0;
            state = 'running';
            destination = {};
            decodeAudioData() { return Promise.resolve({ duration: 0.8 }); }
            createBufferSource() {
                return {
                    buffer: null, loop: false, playbackRate: { value: 1 }, connect() {}, disconnect() {},
                    start() { a.started++; }, stop() { a.stopped++; },
                };
            }
            createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
            createBiquadFilter() { return { frequency: param(), connect() {}, disconnect() {} }; }
            createDynamicsCompressor() {
                return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} };
            }
            resume() { return Promise.resolve(); }
            close() { return Promise.resolve(); }
        };
    });
    const started = () => page.evaluate(() => window.__audio.started);
    const waitFor = (fn, arg, timeout = 3000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
    const waitStarted = (n) => waitFor((count) => window.__audio.started === count, n);
    const attr = () => page.getAttribute('#live', 'data-glass-crack');
    const setRange = async (id, value) => {
        await page.fill(id, String(value));
        await page.locator(id).dispatchEvent('input');
    };
    const snippet = () => page.textContent('#snippet');

    check('the crack sound sets are offered',
        (await page.locator('#crackSound option').count()) === 5 &&
        (await page.locator('#crackSound option[value="glassCrack"]').count()) === 1);
    check('the crack sounds are disabled while cracking is off',
        (await page.locator('#crackSound').isDisabled()) && (await page.locator('#crackLength').isDisabled()));

    await page.selectOption('#crackMode', 'count');
    await setRange('#crackUntil', 0);
    check('the crack sound menu is enabled once cracking is on', await page.locator('#crackSound').isEnabled());
    check('the length slider waits for a sound set', await page.locator('#crackLength').isDisabled());
    check('the volume slider is still disabled without any sound', await page.locator('#soundVolume').isDisabled());

    await page.selectOption('#crackSound', 'glassCrack');
    check('choosing a set plays one of its cracks', await waitStarted(1), `started ${await started()}`);
    check('the length and volume sliders are enabled by a crack sound',
        (await page.locator('#crackLength').isEnabled()) && (await page.locator('#soundVolume').isEnabled()));
    check('the snippet uses the crack sound set',
        (await snippet()).includes('crackSound: glassCrack.crack') &&
        (await snippet()).includes("from '@glassware/sounds-glass'"), await snippet());

    // Three cracks and the shatter: one recording each (the click sound is off).
    await page.click('#live');
    check('the first click cracks it and plays a crack', (await attr()) === '1' && (await waitStarted(2)), `started ${await started()}`);
    await page.click('#live');
    await page.click('#live');
    check('every crack plays its sound', await waitStarted(4), `started ${await started()}`);
    await page.click('#live');
    check('the shatter plays its sound', (await waitFor(() => document.getElementById('live').getAttribute('data-glass-crack') === 'shatter', null, 1500)) && (await waitStarted(5)), `started ${await started()}`);
    await waitFor(() => !document.getElementById('live').hasAttribute('data-glass-crack'), null, 6000);

    // The length setting
    await setRange('#crackLength', 50);
    check('the length shows in the snippet', (await snippet()).includes('shatterSoundLength: 0.5'), await snippet());
    check('the length is shown beside the slider', /50%/.test((await page.textContent('#crackLength-out')) ?? ''));
    await setRange('#crackLength', 100);
    check('the whole animation is the default and is not written out', !(await snippet()).includes('shatterSoundLength'), await snippet());

    // Other sets
    for (const set of ['glassCrackBlend', 'glassCrackSynth', 'glassCrackLogant']) {
        const before = await started();
        await page.selectOption('#crackSound', set);
        check(`${set}: choosing it plays a crack`, await waitStarted(before + 1), `started ${await started()}`);
        check(`${set}: the snippet names it`, (await snippet()).includes(`crackSound: ${set}.crack`), await snippet());
    }

    // The crack sets' own click sounds: plain clicks that lead into the cracks
    check('the crack click sounds are offered', (await page.locator('#sound option[value^="tap:"]').count()) === 4);
    const tapBase = await started();
    await page.selectOption('#sound', 'tap:glassCrackSynth');
    check('choosing a crack click sound plays it (one recording)', await waitStarted(tapBase + 1), `started ${await started()}`);
    check('the snippet uses the crack click sound',
        (await snippet()).includes('sound: glassCrackSynth.tap') && (await snippet()).includes('glassCrackSynth'), await snippet());
    await page.selectOption('#crackSound', 'glassCrackSynth');
    check('the same set can be both the click and the crack sound',
        /import \{[^}]*glassCrackSynth[^}]*\} from/.test(await snippet()) &&
        (await snippet()).includes('crackSound: glassCrackSynth.crack'), await snippet());
    await page.selectOption('#sound', 'pack');

    // A cracking click plays the crack instead of the click sound
    await page.selectOption('#sound', 'pack');
    await waitFor(() => true);
    const base = await started();
    await page.click('#live');
    check('with a click sound too, a cracking click plays only the crack sound', await waitStarted(base + 1), `started ${await started()} (expected ${base + 1})`);
    await page.click('#healNow');

    await page.selectOption('#crackSound', '');
    check('choosing Off drops it from the snippet', !(await snippet()).includes('crackSound'));
    await page.selectOption('#crackSound', 'glassCrack');
    await page.click('#reset');
    check('Reset turns the crack sound off', (await page.inputValue('#crackSound')) === '' && (await page.inputValue('#crackMode')) === '');
    check('no errors with crack sounds', errors.length === 0, errors.join(' | '));
    await context.close();
}

await browser.close();
await server.close();

// ---------------------------------------------------------------------------
let failed = 0;
for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${!r.ok || r.detail.length > 0 && !r.ok ? `  [${r.detail}]` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} checks passed (screenshots in ${shots})`);
process.exit(failed === 0 ? 0 : 1);