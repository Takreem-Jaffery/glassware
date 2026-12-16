import type { ResolvedCrack } from './config';

// What a click did to the glass.
export type CrackAction = 'none' | 'crack' | 'shatter';

export interface CrackResult {
    action: CrackAction;
    // The crack level now showing: 0 is intact, 1 to stages - 1 are cracks.
    // For 'shatter' it is stages (the glass is gone).
    stage: number;
}

// The rules for crackable glass, with no DOM and no timers, so every rule can
// be tested on its own. The caller feeds it clicks (with the time of each) and
// calls heal() when the glass has been left alone long enough.
export interface CrackTracker {
    // A click. Ignored (action 'none') while the glass is shattering.
    click(now: number): CrackResult;
    // Add one stage by hand (what a click would do once cracking has started).
    // From intact it goes straight to the first crack.
    crack(): CrackResult;
    // Back to intact. Ignored while the glass is shattering.
    heal(): CrackResult;
    // The shatter animation is over: back to intact and ready for new clicks.
    finishShatter(): void;
    readonly stage: number;
    readonly shattering: boolean;
}

export function createCrackTracker(settings: ResolvedCrack): CrackTracker {
    let stage = 0;
    let shattering = false;
    let recent: number[] = []; // times of recent clicks (rapid trigger, intact glass)
    let counted = 0; // clicks so far (count trigger, intact glass)

    const advance = (): CrackResult => {
        if (stage + 1 >= settings.stages) {
            shattering = true;
            stage = 0;
            recent = [];
            counted = 0;
            return { action: 'shatter', stage: settings.stages };
        }
        stage += 1;
        return { action: 'crack', stage };
    };

    return {
        click(now) {
            if (shattering) return { action: 'none', stage: 0 };
            if (stage > 0) return advance();

            if (settings.trigger === 'count') {
                counted += 1;
                if (counted > settings.clicksUntilCrack) {
                    counted = 0;
                    return advance();
                }
                return { action: 'none', stage: 0 };
            }

            recent = recent.filter((t) => now - t <= settings.rapidWindow);
            recent.push(now);
            if (recent.length >= settings.rapidClicks) {
                recent = [];
                return advance();
            }
            return { action: 'none', stage: 0 };
        },

        crack() {
            if (shattering) return { action: 'none', stage: 0 };
            recent = [];
            counted = 0;
            return advance();
        },

        heal() {
            if (shattering) return { action: 'none', stage: 0 };
            stage = 0;
            recent = [];
            counted = 0;
            return { action: 'none', stage: 0 };
        },

        finishShatter() {
            shattering = false;
            stage = 0;
            recent = [];
            counted = 0;
        },

        get stage() {
            return stage;
        },
        get shattering() {
            return shattering;
        },
    };
}