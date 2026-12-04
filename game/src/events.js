// Encounter events: the choices a captain faces on first arrival at certain
// systems, and what each choice does. Pure data + pure resolution, no DOM.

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
];

export const EVENT_DEFS = {
  derelict: {
    title: 'Derelict Ship',
    icon: '⚠',
    body: 'A silent survey ship drifts here, its beacon still blinking. Board it, tow it home for salvage rights, or leave it be?',
    choices: [
      { id: 'board', label: 'Board it', detail: 'Risky — could hold salvage, could be a trap' },
      { id: 'tow', label: 'Tow it (−4 fuel)', detail: 'Slow but safe: claim +3 star charts' },
      { id: 'leave', label: 'Leave it', detail: 'No cost, no gain' },
    ],
  },
  storm: {
    title: 'Solar Storm',
    icon: '☀',
    body: 'A solar storm is rolling through this system. Ride it out, detour around it, or burn shields to slip through?',
    choices: [
      { id: 'ride', label: 'Ride it out', detail: '−12 hull, no fuel spent' },
      { id: 'detour', label: 'Detour', detail: '−9 fuel, hull untouched' },
      { id: 'shields', label: 'Burn shields', detail: '−4 fuel and −5 hull' },
    ],
  },
  beacon: {
    title: 'Alien Beacon',
    icon: '◉',
    body: 'An ancient beacon wakes as you arrive and poses a riddle. Answer well and it shares its charts.',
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
      detail: 'Choose this answer',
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
 * Returns { fuel, hull, charts, message, kind } where kind drives sound/toast colour.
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
