import {
    resolveConfig,
    resolveCrack,
    type CrackSound,
    type GlassConfig,
    type ResolvedConfig,
    type ShatterEffect,
} from './config';
import { createCrackTracker, type CrackResult, type CrackTracker } from './crack';
import { createCrackVisual, type CrackVisual } from './crack-visual';
import {
    resolveContrast as resolveBackgroundContrast,
    type BackgroundMeasure,
    type BackgroundSampler,
    type PixelReader,
} from './sampling';
import {
    DEFAULT_SOUND_VOLUME,
    createSlideVoice,
    playCrackStage,
    playShatterSound,
    playSound,
    preloadSound,
    warmSound,
    type SlideVoice,
} from './sound';
import { TEXT_COLORS, type TextMode } from './visual';
import {
    DEFAULT_DISTORTION_SCALE,
    DEFAULT_DISTORTION_SPEED,
    ensureDisplacementFilter,
    supportsWateryGlass,
} from './watery';

export { resolveConfig, resolveCrack, resolveCrackSound, RANGES, TAP_RANGES, CRACK_RANGES } from './config';
export { createCrackTracker } from './crack';
export type { CrackTracker, CrackResult, CrackAction } from './crack';
export type {
    CrackConfig,
    CrackSound,
    CrackTrigger,
    ResolvedCrack,
    ShatterEffect,
    GlassConfig,
    GlassType,
    ResolvedConfig,
    SlideSound,
    TapLayer,
    TapSound,
} from './config';
export { resolveContrastMode, resolveContrast, measureBackground } from './sampling';
export type {
    BackgroundMeasure,
    BackgroundSampler,
    ContrastResolution,
    ImagePixels,
    PixelReader,
} from './sampling';
export { clearImageCache } from './images';
export { supportsWateryGlass } from './watery';
export {
    playSound,
    preloadSound,
    warmSound,
    playCrackStage,
    playShatterSound,
    shatterSoundSeconds,
    createSlideVoice,
    slideLevel,
    SLIDE_FULL_SPEED,
    supportsSound,
    isSoundPreset,
    SOUND_PRESETS,
} from './sound';
export type { SoundPreset, SlideVoice } from './sound';

// What a crack, a shatter or a heal looks like to your callbacks.
export interface CrackInfo {
    // The crack level now showing (1 to stages - 1). For a shatter it is
    // `stages`; for a heal it is 0.
    stage: number;
    stages: number;
    // Where the glass was hit, in pixels from its top-left corner. The middle
    // for a keyboard click or a manual crack().
    x: number;
    y: number;
    effect: ShatterEffect;
}

export interface AttachOptions {
    // Crackable glass (config `crack`). Called each time the glass cracks one
    // more stage, when it shatters, and when it heals back to intact.
    onCrack?: (info: CrackInfo) => void;
    onShatter?: (info: CrackInfo) => void;
    onHeal?: (info: CrackInfo) => void;
    // Replaces the canvas image reader, e.g. to read through your own
    // CORS-enabled proxy. Must resolve RGBA pixel data, or null on failure.
    readPixels?: PixelReader;
    // Tells Glassware what is behind the element when CSS can't: an animated
    // canvas, a video, WebGL. Called with the element's rectangle each time
    // the contrast is measured; return the pixels under it, one color, or
    // null to fall back to measuring the CSS background.
    sampleBackground?: BackgroundSampler;
}

export interface GlassHandle {
    readonly element: HTMLElement;
    // The validated config currently applied (only keys you set).
    readonly config: ResolvedConfig;
    // Resolves once the text color for the latest config has been decided.
    // Everything else is applied synchronously, before attach() returns.
    readonly ready: Promise<void>;
    // What the latest measurement found behind the element (luminance, average
    // color, and where it came from). null before the first measurement, and
    // when the text mode was declared (contrastMode, data-glass-mode) or
    // nothing could be measured.
    readonly measurement: BackgroundMeasure | null;
    // Merge new settings over the current ones. Keys you leave out keep their
    // value; pass undefined for a key to go back to its default.
    update(config: GlassConfig): Promise<void>;
    // Re-measure the background and pick the text color again, e.g. after the
    // page behind the element changed.
    refresh(): Promise<void>;
    // Play the slide sound for a drag you track yourself. Call it as the drag
    // moves with its speed in pixels per second (0 for a pause), and endSlide()
    // when it is over. Only needed when slideSound is set and the built-in drag
    // tracking doesn't fit, for example when you move the element with your own
    // code. Does nothing when slideSound is not set.
    slide(speed: number): void;
    endSlide(): void;
    // Crackable glass. The crack level now showing: 0 is intact. Always 0 when
    // `crack` is not set.
    readonly crackStage: number;
    // Add one crack stage by hand (the last one shatters the glass), or heal
    // the glass right away. Both do nothing when `crack` is not set or while
    // the glass is shattering.
    crack(): void;
    heal(): void;
    // Remove everything attach() added and restore what was there before.
    // Also stops the click and slide sounds.
    detach(): void;
}

// Inline custom properties and attributes attach() may write. The values
// found on the element beforehand are saved so detach() can put them back.
const MANAGED_PROPS = [
    '--glass-blur',
    '--glass-transparency',
    '--glass-tint',
    '--glass-radius',
    '--glass-distortion-scale',
    '--glass-distortion-speed',
    '--glass-distortion-filter',
    '--glass-text-color',
] as const;

const MANAGED_ATTRS = ['data-glass-type', 'data-glass-edge', 'data-glass-crack'] as const;

const registry = new WeakMap<Element, GlassHandle>();

function assertElement(el: unknown): asserts el is HTMLElement {
    const node = el as Node | null;
    if (!node || typeof node !== 'object' || node.nodeType !== 1 || !('style' in node)) {
        throw new TypeError('glassware.attach: expected an HTMLElement');
    }
}

function prefersReducedMotion(doc: Document): boolean {
    try {
        const view = doc.defaultView;
        return !!view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

export function attach(
    element: HTMLElement,
    config: GlassConfig = {},
    options: AttachOptions = {}
): GlassHandle {
    assertElement(element);

    // Attaching twice is the same as updating.
    const existing = registry.get(element);
    if (existing) {
        void existing.update(config);
        return existing;
    }

    const el = element;
    const doc = el.ownerDocument;

    const hadClass = el.classList.contains('glass');
    const savedProps = new Map<string, string>(
        MANAGED_PROPS.map((name) => [name, el.style.getPropertyValue(name)])
    );
    const savedAttrs = new Map<string, string | null>(
        MANAGED_ATTRS.map((name) => [name, el.getAttribute(name)])
    );

    let current: GlassConfig = { ...resolveConfig(config) };
    let detached = false;
    let token = 0; // bumped for every contrast run so stale results are ignored
    let pending: Promise<void> = Promise.resolve();
    let lastMode: TextMode | undefined;
    let lastMeasurement: BackgroundMeasure | null = null;

    // Write a property, or put back what was there before attach() when null.
    function setProp(name: (typeof MANAGED_PROPS)[number], value: string | null): void {
        const fallback = savedProps.get(name) ?? '';
        if (value !== null) el.style.setProperty(name, value);
        else if (fallback) el.style.setProperty(name, fallback);
        else el.style.removeProperty(name);
    }

    function setAttr(name: (typeof MANAGED_ATTRS)[number], value: string | null): void {
        if (value !== null) el.setAttribute(name, value);
        else el.removeAttribute(name);
    }

    function restoreAttr(name: (typeof MANAGED_ATTRS)[number]): void {
        setAttr(name, savedAttrs.get(name) ?? null);
    }

    function applyStyles(): void {
        const c = current;
        setProp('--glass-blur', c.blur !== undefined ? `${c.blur}px` : null);
        setProp('--glass-transparency', c.transparency !== undefined ? String(c.transparency) : null);
        setProp('--glass-tint', c.tint ?? null);
        setProp('--glass-radius', c.radius !== undefined ? `${c.radius}px` : null);
        setProp(
            '--glass-distortion-scale',
            c.distortionScale !== undefined ? String(c.distortionScale) : null
        );
        setProp(
            '--glass-distortion-speed',
            c.distortionSpeed !== undefined ? `${c.distortionSpeed}s` : null
        );

        // SPEC §3: edgeReflection false -> data-glass-edge="off".
        // Left alone when the developer didn't set it.
        if (c.edgeReflection === false) setAttr('data-glass-edge', 'off');
        else if (c.edgeReflection === true) setAttr('data-glass-edge', null);
        else restoreAttr('data-glass-edge');

        // SPEC §1: watery only when it was asked for AND the browser supports
        // it AND the filter exists. Anything else renders frosted. The library
        // owns this attribute while attached, because watery without its
        // filter would leave the element with no blur at all.
        if (c.type === 'watery' && supportsWateryGlass()) {
            const id = ensureDisplacementFilter(
                {
                    scale: c.distortionScale ?? DEFAULT_DISTORTION_SCALE,
                    speed: c.distortionSpeed ?? DEFAULT_DISTORTION_SPEED,
                    animate: !prefersReducedMotion(doc),
                },
                doc
            );
            setProp('--glass-distortion-filter', `url(#${id})`);
            setAttr('data-glass-type', 'watery');
        } else {
            setProp('--glass-distortion-filter', null);
            setAttr('data-glass-type', null);
        }
    }

    // A click, including one from the keyboard or a tap, plays the configured
    // sound. A disabled button never receives the click, so it stays silent.
    function onClick(event: Event): void {
        if (detached) return;
        // A click that cracks or shatters plays the crack sounds instead of the click sound.
        const action = crackFromClick(event as MouseEvent);
        const cracked = action === 'crack' || action === 'shatter';
        if (current.sound && !(cracked && current.crackSound)) playSound(current.sound, current.soundVolume);
    }

    // ---- Crackable glass ----
    // Cracking is cosmetic: it never stops the element's own click, and it
    // needs no listener of its own beyond onClick and onPress.
    let crackSettings = resolveCrack(current.crack);
    let crackKey = JSON.stringify(crackSettings ?? null);
    let tracker: CrackTracker | null = crackSettings ? createCrackTracker(crackSettings) : null;
    const newVisual = (): CrackVisual | null =>
        crackSettings ? createCrackVisual(el, { reducedMotion: () => prefersReducedMotion(doc) }) : null;
    let visual: CrackVisual | null = newVisual();
    let crackEpoch = 0; // bumped when the tracker is replaced, so a late shatter ignores itself
    let healTimer: ReturnType<typeof setTimeout> | undefined;
    let pressed = false;
    let pressX = 0;
    let pressY = 0;

    function crackInfo(stage: number, point?: { x: number; y: number }): CrackInfo {
        const rect = el.getBoundingClientRect();
        return {
            stage,
            stages: crackSettings?.stages ?? 0,
            x: point ? point.x : rect.width / 2,
            y: point ? point.y : rect.height / 2,
            effect: crackSettings?.effect ?? 'fall',
        };
    }

    // A throwing callback must not break the click or the cracking.
    function tell(callback: ((info: CrackInfo) => void) | undefined, info: CrackInfo): void {
        try {
            callback?.(info);
        } catch {
            // the developer's callback is their own problem
        }
    }

    function isDisabled(): boolean {
        return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
    }

    function clearHeal(): void {
        if (healTimer !== undefined) clearTimeout(healTimer);
        healTimer = undefined;
    }

    function armHeal(): void {
        clearHeal();
        const after = crackSettings?.healAfter ?? 0;
        if (after > 0) healTimer = setTimeout(healNow, after);
    }

    function healNow(): void {
        healTimer = undefined;
        if (!tracker || tracker.shattering) return;
        const was = tracker.stage;
        tracker.heal();
        if (was > 0) {
            setAttr('data-glass-crack', null);
            visual?.heal();
            tell(options.onHeal, crackInfo(0));
        }
    }

    // Resolves when the glass is whole again.
    function playShatter(info: CrackInfo): Promise<void> {
        return visual ? visual.shatter(info.effect, info) : Promise.resolve();
    }

    function applyCrack(result: CrackResult, point?: { x: number; y: number }): void {
        if (result.action === 'none') {
            armHeal(); // idle time also forgets half-counted clicks
            return;
        }
        const info = crackInfo(result.stage, point);
        if (result.action === 'crack') {
            setAttr('data-glass-crack', String(result.stage));
            visual?.crack(result.stage, info.stages, info);
            if (current.crackSound) {
                playCrackStage(current.crackSound, result.stage, current.soundVolume ?? DEFAULT_SOUND_VOLUME);
            }
            armHeal();
            tell(options.onCrack, info);
            return;
        }
        clearHeal();
        setAttr('data-glass-crack', 'shatter');
        tell(options.onShatter, info);
        if (current.crackSound) {
            playShatterSound(
                current.crackSound,
                current.soundVolume ?? DEFAULT_SOUND_VOLUME,
                info.effect,
                crackSettings?.shatterSoundLength ?? 1,
                prefersReducedMotion(doc)
            );
        }
        const epoch = crackEpoch;
        void playShatter(info).then(() => {
            if (detached || epoch !== crackEpoch || !tracker) return;
            tracker.finishShatter();
            setAttr('data-glass-crack', null);
        });
    }

    function crackFromClick(e: MouseEvent): CrackResult['action'] | null {
        if (!tracker || isDisabled()) return null;
        // A click that ends a drag (detail 0 is the keyboard or a script) is not a click.
        const dragged =
            e.detail > 0 && pressed && Math.hypot(e.clientX - pressX, e.clientY - pressY) >= DRAG_START_DISTANCE;
        pressed = false;
        if (dragged) return null;
        let point: { x: number; y: number } | undefined;
        if (e.detail > 0) {
            const rect = el.getBoundingClientRect();
            point = {
                x: Math.min(rect.width, Math.max(0, e.clientX - rect.left)),
                y: Math.min(rect.height, Math.max(0, e.clientY - rect.top)),
            };
        }
        const result = tracker.click(now());
        applyCrack(result, point);
        return result.action;
    }

    // Called when the config changes: a different crack setting starts over
    // with intact glass.
    function configureCrack(): void {
        const next = resolveCrack(current.crack);
        const key = JSON.stringify(next ?? null);
        if (key === crackKey) return;
        crackKey = key;
        crackSettings = next;
        crackEpoch++;
        clearHeal();
        visual?.reset();
        tracker = next ? createCrackTracker(next) : null;
        visual = newVisual();
        setAttr('data-glass-crack', null);
    }

    // ---- Slide sound ----
    // One voice per drag. It is shared by the built-in drag tracking below and
    // the manual slide() / endSlide().
    let voice: SlideVoice | null = null;

    function slideVoice(): SlideVoice | null {
        if (!voice && current.slideSound) {
            voice = createSlideVoice(current.slideSound, current.soundVolume);
        }
        return voice;
    }

    function stopSlide(): void {
        voice?.end();
        voice = null;
    }

    // A press that moves further than this is a drag; less is a click with a
    // slightly unsteady finger, which stays silent.
    const DRAG_START_DISTANCE = 6;
    const SPEED_SMOOTHING = 0.35; // how much each new reading counts
    const STILL_AFTER_MS = 60; // no movement this long means slowing down
    const WATCH_EVERY_MS = 50;
    const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    interface Drag {
        startX: number;
        startY: number;
        x: number;
        y: number;
        time: number;
        speed: number;
        moved: boolean;
        timer: ReturnType<typeof setInterval>;
    }
    let drag: Drag | null = null;
    const view = doc.defaultView;

    function onDragMove(event: Event): void {
        if (!drag || detached) return;
        const e = event as MouseEvent;
        const t = now();
        const distance = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
        // Moves that arrive within a few milliseconds would read as huge speeds.
        const seconds = Math.max(t - drag.time, 8) / 1000;
        if (!drag.moved) {
            if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_START_DISTANCE) return;
            drag.moved = true;
        }
        const reading = distance / seconds;
        drag.speed = drag.speed === 0 ? reading : drag.speed * (1 - SPEED_SMOOTHING) + reading * SPEED_SMOOTHING;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.time = t;
        slideVoice()?.move(drag.speed);
    }

    // Pointer events stop arriving when the pointer holds still, so the sound
    // has to fade on its own.
    function watchDrag(): void {
        if (!drag || !drag.moved) return;
        if (now() - drag.time > STILL_AFTER_MS) {
            drag.speed = drag.speed < 10 ? 0 : drag.speed * 0.5;
            slideVoice()?.move(drag.speed);
        }
    }

    function stopDrag(): void {
        if (drag) clearInterval(drag.timer);
        drag = null;
        view?.removeEventListener('pointermove', onDragMove);
        view?.removeEventListener('pointerup', onDragEnd);
        view?.removeEventListener('pointercancel', onDragEnd);
    }

    function onDragEnd(): void {
        stopDrag();
        stopSlide();
    }

    // Pressing the button is the first chance browsers give us to start audio,
    // so recorded sounds are decoded then and are ready by the time of the click.
    function onPress(event: Event): void {
        if (detached) return;
        const press = event as MouseEvent;
        pressed = true;
        pressX = press.clientX;
        pressY = press.clientY;
        if (current.sound && typeof current.sound === 'object') warmSound(current.sound);
        if (current.crackSound && crackSettings) warmSound(current.crackSound);
        if (!current.slideSound) return;
        warmSound(current.slideSound);
        const e = event as MouseEvent;
        if (e.button !== undefined && e.button > 0) return; // only the primary button drags
        stopDrag();
        if (!view) return;
        drag = {
            startX: e.clientX,
            startY: e.clientY,
            x: e.clientX,
            y: e.clientY,
            time: now(),
            speed: 0,
            moved: false,
            timer: setInterval(watchDrag, WATCH_EVERY_MS),
        };
        view.addEventListener('pointermove', onDragMove);
        view.addEventListener('pointerup', onDragEnd);
        view.addEventListener('pointercancel', onDragEnd);
    }

    // Recorded sounds start downloading as soon as they are configured.
    function preload(): void {
        if (current.sound && typeof current.sound === 'object') preloadSound(current.sound);
        if (current.slideSound) preloadSound(current.slideSound);
        if (current.crackSound) preloadSound(current.crackSound);
    }

    function runContrast(): Promise<void> {
        const mine = ++token;
        pending = resolveBackgroundContrast(el, {
            contrastMode: current.contrastMode,
            // Only a measured result makes the text sticky near the threshold;
            // a declared mode or a first run decides from scratch.
            previous: lastMeasurement ? lastMode : undefined,
            deps: { readPixels: options.readPixels, sampleBackground: options.sampleBackground },
        }).then(
            ({ mode, measurement }) => {
                if (detached || mine !== token) return;
                lastMode = mode;
                lastMeasurement = measurement;
                el.style.setProperty('--glass-text-color', TEXT_COLORS[mode]);
            },
            () => {
                // A failed measurement leaves the CSS default text color in place.
            }
        );
        return pending;
    }

    const handle: GlassHandle = {
        element: el,
        get config() {
            return current;
        },
        get ready() {
            return pending;
        },
        get measurement() {
            return lastMeasurement;
        },
        update(next) {
            if (detached) return Promise.resolve();
            const merged: Record<string, unknown> = { ...current, ...resolveConfig(next) };
            // An explicit undefined means "back to the default".
            if (next && typeof next === 'object') {
                for (const [key, value] of Object.entries(next)) {
                    if (value === undefined) delete merged[key];
                }
            }
            current = merged as GlassConfig;
            if (!current.slideSound) {
                stopDrag();
                stopSlide();
            }
            preload();
            applyStyles();
            configureCrack();
            return runContrast();
        },
        refresh() {
            return detached ? Promise.resolve() : runContrast();
        },
        slide(speed) {
            if (detached) return;
            slideVoice()?.move(speed);
        },
        endSlide() {
            stopSlide();
        },
        get crackStage() {
            return tracker ? tracker.stage : 0;
        },
        crack() {
            if (detached || !tracker || tracker.shattering) return;
            applyCrack(tracker.crack());
        },
        heal() {
            if (detached) return;
            healNow();
        },
        detach() {
            if (detached) return;
            detached = true;
            token++;
            stopDrag();
            stopSlide();
            crackEpoch++;
            clearHeal();
            visual?.reset();
            el.removeEventListener('click', onClick);
            el.removeEventListener('pointerdown', onPress);
            for (const name of MANAGED_PROPS) setProp(name, null);
            for (const name of MANAGED_ATTRS) restoreAttr(name);
            if (!hadClass) el.classList.remove('glass');
            registry.delete(el);
        },
    };

    el.classList.add('glass');
    el.addEventListener('click', onClick);
    el.addEventListener('pointerdown', onPress);
    preload();
    applyStyles();
    registry.set(el, handle);
    runContrast();

    return handle;
}