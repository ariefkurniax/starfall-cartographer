// Encounter events: the choices a captain faces on first arrival at certain
// systems, and what each choice does. Pure data + pure resolution, no DOM.
// Every choice carries a stakes preview (detail + tags) so the decision —
// and its price — reads at a glance in the event panel and in screenshots.

export const RIDDLES = [
  {
    prompt: 'The beacon pulses a sequence: 2, 4, 8, 16 … What comes next?',
    choices: ['20', '32', '24'],
    correct: 1,
    hint: 'Each pulse doubles the last.',
  },
  {
    prompt: 'Three glyphs glow: SUN, MOON, STAR. Which one gives light but is not a star?',
    choices: ['The Sun', 'The Moon', 'The Star'],
    correct: 1,
    hint: 'One of them only reflects light.',
  },
  {
    prompt: 'The beacon asks: “I have cities but no houses, rivers but no water. What am I?”',
    choices: ['A map', 'A dream', 'A mirror'],
    correct: 0,
    hint: 'Cartographers carry one everywhere.',
  },
  {
    prompt: 'The beacon blinks: “What grows the more you take away from it?”',
    choices: ['A hole', 'A shadow', 'A debt'],
    correct: 0,
    hint: 'Digging makes it bigger.',
  },
];

// tags: short stakes pills shown on the choice button, e.g. '+3✦' / '−4 fuel'.
// tone: 'good' | 'bad' | 'risk' | 'neutral' — colours the pill in the UI.
export const EVENT_DEFS = {
  derelict: {
    title: 'Derelict Ship',
    icon: '⚠',
    body: 'A silent survey ship drifts here, its beacon still blinking. Board it, tow it home for salvage rights, or leave it be?',
    choices: [
      { id: 'board', label: 'Board it', detail: 'Gamble: salvage cache — or a plasma trap', tags: [{ text: '? +20 fuel +2✦', tone: 'risk' }, { text: '? −14 hull', tone: 'risk' }] },
      { id: 'tow', label: 'Tow it', detail: 'Slow but safe: claim the salvage rights', tags: [{ text: '−4 fuel', tone: 'bad' }, { text: '+3✦', tone: 'good' }] },
      { id: 'leave', label: 'Leave it', detail: 'No cost, no gain — keep flying', tags: [{ text: 'no change', tone: 'neutral' }] },
    ],
  },
  storm: {
    title: 'Solar Storm',
    icon: '☀',
    body: 'A solar storm is rolling through this system. Ride it out, detour around it, or burn shields to slip through?',
    choices: [
      { id: 'ride', label: 'Ride it out', detail: 'Save fuel, take the beating', tags: [{ text: '−12 hull', tone: 'bad' }, { text: '0 fuel', tone: 'good' }] },
      { id: 'detour', label: 'Detour', detail: 'Burn fuel, keep the hull pristine', tags: [{ text: '−9 fuel', tone: 'bad' }, { text: 'hull safe', tone: 'good' }] },
      { id: 'shields', label: 'Burn shields', detail: 'Split the cost both ways', tags: [{ text: '−4 fuel', tone: 'bad' }, { text: '−5 hull', tone: 'bad' }] },
    ],
  },
  comet: {
    title: 'Ice Comet',
    icon: '☄',
    body: 'A bright ice comet crosses this system, shedding glittering shards. Harvest its ice for fuel, chart its path, or watch it pass?',
    choices: [
      { id: 'harvest', label: 'Harvest the ice', detail: 'Refine comet ice into fuel — shards bite back', tags: [{ text: '+18 fuel', tone: 'good' }, { text: '−6 hull', tone: 'bad' }] },
      { id: 'follow', label: 'Chart its path', detail: 'Track the orbit: pure cartography, no risk', tags: [{ text: '+3✦', tone: 'good' }] },
      { id: 'ignore', label: 'Watch it pass', detail: 'Beautiful. Worthless. Safe.', tags: [{ text: 'no change', tone: 'neutral' }] },
    ],
  },
  distress: {
    title: 'Distress Signal',
    icon: '⚑',
    body: 'An escape pod drifts here, its beacon stuttering SOS. Its crew waves a crate of relics. Tow them in, relay their signal, or fly on?',
    choices: [
      { id: 'rescue', label: 'Rescue the pod', detail: 'Burn fuel to tow them in — relics + charts', tags: [{ text: '−5 fuel', tone: 'bad' }, { text: '+2✦', tone: 'good' }, { text: '+1 relic cargo', tone: 'good' }] },
      { id: 'relay', label: 'Relay their beacon', detail: 'Boost the SOS home — small reward', tags: [{ text: '−2 fuel', tone: 'bad' }, { text: '+2✦', tone: 'good' }] },
      { id: 'pass', label: 'Fly on', detail: 'No cost, no gain — the pod drifts on', tags: [{ text: 'no change', tone: 'neutral' }] },
    ],
  },
  beacon: {
    title: 'Alien Beacon',
    icon: '◉',
    body: 'An ancient beacon wakes as you arrive and poses a riddle. Answer well and it shares its charts; answer badly and it stings.',
    choices: [], // filled from RIDDLES at resolution time
  },
};

/** The three clickable choices for an event at a given system. */
export function eventChoices(eventType, system) {
  if (eventType === 'beacon') {
    const riddle = RIDDLES[system.riddleIndex % RIDDLES.length];
    return riddle.choices.map((label, i) => ({
      id: `answer-${i}`,
      label,
      detail: 'Answer the beacon',
      tags: [{ text: 'right: +4✦', tone: 'good' }, { text: 'wrong: −6 hull', tone: 'bad' }],
    }));
  }
  return EVENT_DEFS[eventType].choices;
}

/** The riddle shown for a beacon system (prompt text for the modal). */
export function riddleFor(system) {
  return RIDDLES[system.riddleIndex % RIDDLES.length];
}

/**
 * Resolve one event choice into resource deltas and a log message.
 * Returns { fuel, hull, charts, cargo, message, kind } — cargo names a cargo
 * type the hold gains (or null); kind drives sound/toast colour.
 */
export function resolveEventChoice(eventType, choiceId, system) {
  if (eventType === 'derelict') {
    if (choiceId === 'board') {
      if (system.derelictTrap) {
        return { fuel: 0, hull: -14, charts: 0, kind: 'bad', message: `Trap! The derelict at ${system.name} vented plasma — hull −14.` };
      }
      return { fuel: 20, hull: 0, charts: 2, kind: 'good', message: `Salvaged the derelict at ${system.name}: +20 fuel, +2 charts.` };
    }
    if (choiceId === 'tow') {
      return { fuel: -4, hull: 0, charts: 3, kind: 'good', message: `Towed the derelict at ${system.name} clear: −4 fuel, +3 charts.` };
    }
    return { fuel: 0, hull: 0, charts: 0, kind: 'info', message: `Left the derelict at ${system.name} drifting.` };
  }
  if (eventType === 'storm') {
    if (choiceId === 'ride') {
      return { fuel: 0, hull: -12, charts: 0, kind: 'bad', message: `Rode out the storm at ${system.name}: hull −12.` };
    }
    if (choiceId === 'detour') {
      return { fuel: -9, hull: 0, charts: 0, kind: 'info', message: `Detoured around the storm at ${system.name}: −9 fuel.` };
    }
    return { fuel: -4, hull: -5, charts: 0, kind: 'info', message: `Burned shields through the storm at ${system.name}: −4 fuel, −5 hull.` };
  }
  if (eventType === 'comet') {
    if (choiceId === 'harvest') {
      return { fuel: 18, hull: -6, charts: 0, kind: 'info', message: `Harvested comet ice at ${system.name}: +18 fuel, hull −6 from shards.` };
    }
    if (choiceId === 'follow') {
      return { fuel: 0, hull: 0, charts: 3, kind: 'good', message: `Charted the comet's path at ${system.name}: +3 charts.` };
    }
    return { fuel: 0, hull: 0, charts: 0, kind: 'info', message: `Watched the comet cross ${system.name} and let it go.` };
  }
  if (eventType === 'distress') {
    if (choiceId === 'rescue') {
      return { fuel: -5, hull: 0, charts: 2, cargo: 'relics', kind: 'good', message: `Rescued the pod at ${system.name}: −5 fuel, +2 charts, and a crate of relics for the hold.` };
    }
    if (choiceId === 'relay') {
      return { fuel: -2, hull: 0, charts: 2, cargo: null, kind: 'good', message: `Relayed the SOS from ${system.name} to Home Port: −2 fuel, +2 charts for the fix.` };
    }
    return { fuel: 0, hull: 0, charts: 0, cargo: null, kind: 'info', message: `Flew on past the pod at ${system.name}. Its beacon fades behind you.` };
  }
  if (eventType === 'beacon') {
    const riddle = riddleFor(system);
    const picked = Number(String(choiceId).split('-')[1]);
    if (picked === riddle.correct) {
      return { fuel: 0, hull: 0, charts: 4, kind: 'good', message: `The beacon at ${system.name} approves: +4 charts.` };
    }
    return { fuel: 0, hull: -6, charts: 0, kind: 'bad', message: `Wrong answer at ${system.name}: hull −6. Hint: ${riddle.hint}` };
  }
  return { fuel: 0, hull: 0, charts: 0, kind: 'info', message: 'Nothing happened.' };
}
