export interface TeamSeed {
  id: string;
  name: string;
  seed: number;
}

export interface ScheduledMatchDraft {
  tempId: string;
  stage: 'group' | 'knockout';
  groupName: string | null;
  roundNumber: number;
  matchOrder: number;
  label: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  isThirdPlace?: boolean;
  nextTempId: string | null;
  nextSlot: 'home' | 'away' | null;
  loserNextTempId?: string | null;
  loserNextSlot?: 'home' | 'away' | null;
  pitch?: string;
  scheduledAt?: Date;
}

/**
 * Snake-draft balanced seeding across N groups (e.g. 1->A, 2->B, 3->B, 4->A...)
 * so top seeds are evenly distributed across groups.
 */
export function assignBalancedGroups(
  teams: TeamSeed[],
  groupCount: number,
): Map<string, TeamSeed[]> {
  const safeGroups = Math.max(1, groupCount);
  const sorted = [...teams].sort((a, b) => a.seed - b.seed);
  const groups = new Map<string, TeamSeed[]>();
  const labels = Array.from({ length: safeGroups }, (_, i) =>
    String.fromCharCode(65 + i),
  );
  for (const label of labels) groups.set(label, []);

  sorted.forEach((team, idx) => {
    const row = Math.floor(idx / safeGroups);
    const col = idx % safeGroups;
    const groupIdx = row % 2 === 0 ? col : safeGroups - 1 - col;
    groups.get(labels[groupIdx]!)!.push(team);
  });

  return groups;
}

/**
 * Berger Circle Method Round-Robin scheduler.
 * Supports both single (legs = 1) and double home-and-away (legs = 2) schedules,
 * handling even and odd team counts cleanly with BYE rotation.
 */
export function generateBergerRoundRobin(
  teams: TeamSeed[],
  groupName: string | null,
  legs: 1 | 2 = 1,
): ScheduledMatchDraft[] {
  if (teams.length < 2) return [];

  const list: Array<TeamSeed | null> = [...teams];
  if (list.length % 2 === 1) {
    list.push(null); // BYE sentinel
  }

  const n = list.length;
  const totalRounds = n - 1;
  const half = n / 2;
  const rotating = list.slice(1);
  const firstLeg: ScheduledMatchDraft[] = [];
  let order = 1;

  for (let round = 1; round <= totalRounds; round++) {
    const circle = [list[0], ...rotating];
    for (let i = 0; i < half; i++) {
      const a = circle[i];
      const b = circle[n - 1 - i];
      if (!a || !b) continue; // Skip BYE slot

      // Alternate home/away for slot 0 across rounds for fairness
      const flip = i === 0 && round % 2 === 0;
      const home = flip ? b : a;
      const away = flip ? a : b;

      firstLeg.push({
        tempId: `rr-${groupName ?? 'league'}-r${round}-m${order}`,
        stage: 'group',
        groupName,
        roundNumber: round,
        matchOrder: order++,
        label: groupName ? `Group ${groupName} · R${round}` : `Round ${round}`,
        homeTeamId: home.id,
        awayTeamId: away.id,
        nextTempId: null,
        nextSlot: null,
      });
    }
    // Rotate clockwise while keeping circle[0] fixed
    const last = rotating.pop()!;
    rotating.unshift(last);
  }

  if (legs !== 2) {
    return firstLeg;
  }

  // Leg 2: mirror every fixture with inverted Home/Away across rounds (totalRounds + 1 .. 2 * totalRounds)
  const secondLeg: ScheduledMatchDraft[] = firstLeg.map((m) => {
    const leg2Round = m.roundNumber + totalRounds;
    return {
      tempId: `rr-${groupName ?? 'league'}-r${leg2Round}-m${order}`,
      stage: 'group',
      groupName,
      roundNumber: leg2Round,
      matchOrder: order++,
      label: groupName
        ? `Group ${groupName} · R${leg2Round} (Leg 2)`
        : `Round ${leg2Round} (Leg 2)`,
      homeTeamId: m.awayTeamId,
      awayTeamId: m.homeTeamId,
      nextTempId: null,
      nextSlot: null,
    };
  });

  return [...firstLeg, ...secondLeg];
}

/**
 * Standard tournament bracket seed order (e.g. size=8 -> [1,8,4,5,2,7,3,6])
 * so #1 and #2 seeds can only meet in the Final.
 */
export function standardBracketSeedOrder(bracketSize: number): number[] {
  let order = [1, 2];
  while (order.length < bracketSize) {
    const nextSize = order.length * 2;
    const expanded: number[] = [];
    for (const seed of order) {
      expanded.push(seed, nextSize + 1 - seed);
    }
    order = expanded;
  }
  return order;
}

function knockoutRoundLabel(matchesInRound: number, roundIndex: number): string {
  if (matchesInRound === 1) return 'Final';
  if (matchesInRound === 2) return 'Semifinals';
  if (matchesInRound === 4) return 'Quarterfinals';
  if (matchesInRound === 8) return 'Round of 16';
  return `Knockout R${roundIndex}`;
}

/**
 * Builds a complete single-elimination knockout tree wired with nextTempId + nextSlot.
 * Automatically resolves BYEs when team count is not a power of 2, and optionally
 * wires a 3rd-Place Playoff fed by the two Semifinal losers.
 */
export function generateKnockoutTree(
  seededTeams: TeamSeed[],
  includeThirdPlace = false,
): ScheduledMatchDraft[] {
  if (seededTeams.length < 2) return [];

  let bracketSize = 2;
  while (bracketSize < seededTeams.length) {
    bracketSize *= 2;
  }
  const totalRounds = Math.log2(bracketSize);
  const seedPositions = standardBracketSeedOrder(bracketSize);
  const sorted = [...seededTeams].sort((a, b) => a.seed - b.seed);

  const byRound: ScheduledMatchDraft[][] = [];
  let matchOrder = 1;

  for (let r = 1; r <= totalRounds; r++) {
    const count = bracketSize / Math.pow(2, r);
    const label = knockoutRoundLabel(count, r);
    const roundMatches: ScheduledMatchDraft[] = [];
    for (let i = 0; i < count; i++) {
      roundMatches.push({
        tempId: `ko-r${r}-m${i + 1}`,
        stage: 'knockout',
        groupName: null,
        roundNumber: r,
        matchOrder: matchOrder++,
        label: count === 1 ? label : `${label} #${i + 1}`,
        homeTeamId: null,
        awayTeamId: null,
        isThirdPlace: false,
        nextTempId: null,
        nextSlot: null,
        loserNextTempId: null,
        loserNextSlot: null,
      });
    }
    byRound.push(roundMatches);
  }

  // Wire winner progression pointers
  for (let r = 0; r < totalRounds - 1; r++) {
    const current = byRound[r]!;
    const next = byRound[r + 1]!;
    current.forEach((m, idx) => {
      const parent = next[Math.floor(idx / 2)]!;
      m.nextTempId = parent.tempId;
      m.nextSlot = idx % 2 === 0 ? 'home' : 'away';
    });
  }

  // Optional 3rd-Place Playoff when at least Semifinals exist (bracketSize >= 4)
  let thirdPlaceNode: ScheduledMatchDraft | null = null;
  if (includeThirdPlace && totalRounds >= 2) {
    thirdPlaceNode = {
      tempId: `ko-r${totalRounds}-third-place`,
      stage: 'knockout',
      groupName: null,
      roundNumber: totalRounds,
      matchOrder: matchOrder++,
      label: '3rd Place Playoff',
      homeTeamId: null,
      awayTeamId: null,
      isThirdPlace: true,
      nextTempId: null,
      nextSlot: null,
      loserNextTempId: null,
      loserNextSlot: null,
    };
    const semifinals = byRound[totalRounds - 2]!;
    if (semifinals[0]) {
      semifinals[0].loserNextTempId = thirdPlaceNode.tempId;
      semifinals[0].loserNextSlot = 'home';
    }
    if (semifinals[1]) {
      semifinals[1].loserNextTempId = thirdPlaceNode.tempId;
      semifinals[1].loserNextSlot = 'away';
    }
  }

  // Populate Round 1 pairs using standard seeding & auto-advance BYEs into Round 2
  const firstRound = byRound[0]!;
  for (let i = 0; i < firstRound.length; i++) {
    const homeSeed = seedPositions[i * 2]!;
    const awaySeed = seedPositions[i * 2 + 1]!;
    const home = sorted[homeSeed - 1] ?? null;
    const away = sorted[awaySeed - 1] ?? null;
    const match = firstRound[i]!;
    match.homeTeamId = home?.id ?? null;
    match.awayTeamId = away?.id ?? null;

    if (match.nextTempId && ((home && !away) || (!home && away))) {
      const autoWinner = home ?? away;
      const r2 = byRound[1]!;
      const parent = r2.find((m) => m.tempId === match.nextTempId);
      if (parent && autoWinner) {
        if (match.nextSlot === 'home') parent.homeTeamId = autoWinner.id;
        else parent.awayTeamId = autoWinner.id;
      }
    }
  }

  const all = byRound.flat();
  if (thirdPlaceNode) {
    // Schedule 3rd place match just before or alongside Final
    all.push(thirdPlaceNode);
  }
  return all;
}

export interface TimeSlotOptions {
  pitches: string[];
  startTime: Date;
  matchDurationMin: number;
  breakMin: number;
  minRestSlots?: number; // 1 = no back-to-back consecutive time slots for the same team
}

/**
 * Constraint-based pitch & time-slot scheduler:
 * - Zero double-booked pitches within any time slot
 * - Zero team appearing twice in the same time slot
 * - Respects round dependency ordering (later knockout rounds never precede earlier rounds)
 * - Enforces `minRestSlots` rest gap between a team's matches whenever feasible
 */
export function assignPitchTimeSlots(
  matches: ScheduledMatchDraft[],
  options: TimeSlotOptions,
): ScheduledMatchDraft[] {
  const pitches = options.pitches.length > 0 ? options.pitches : ['Pitch A'];
  const slotStepMs = (options.matchDurationMin + options.breakMin) * 60_000;
  const minRest = options.minRestSlots ?? 1;

  const remaining = [...matches].sort((a, b) => {
    if (a.stage !== b.stage) return a.stage === 'group' ? -1 : 1;
    if (a.roundNumber !== b.roundNumber) return a.roundNumber - b.roundNumber;
    if (Boolean(a.isThirdPlace) !== Boolean(b.isThirdPlace)) return a.isThirdPlace ? -1 : 1;
    return a.matchOrder - b.matchOrder;
  });

  const lastSlotByTeam = new Map<string, number>();
  const pitchUsedInSlot = new Map<string, boolean>();
  const teamUsedInSlot = new Map<string, boolean>();
  const maxSlotByStageRound = new Map<string, number>();

  const result: ScheduledMatchDraft[] = [];

  for (const match of remaining) {
    let minAllowedSlot = 0;
    if (match.stage === 'knockout') {
      const prevRoundKey = `knockout:${match.roundNumber - 1}`;
      const prevRoundMax = maxSlotByStageRound.get(prevRoundKey);
      if (prevRoundMax !== undefined) {
        minAllowedSlot = prevRoundMax + 1;
      }
    }

    let assignedSlot = -1;
    let assignedPitch = pitches[0]!;

    for (const enforceRest of [true, false]) {
      for (let slot = minAllowedSlot; slot < 300; slot++) {
        const teams = [match.homeTeamId, match.awayTeamId].filter(Boolean) as string[];
        let teamConflict = false;
        for (const tid of teams) {
          if (teamUsedInSlot.get(`${slot}:${tid}`)) {
            teamConflict = true;
            break;
          }
          if (enforceRest) {
            const prev = lastSlotByTeam.get(tid);
            if (prev !== undefined && slot - prev <= minRest) {
              teamConflict = true;
              break;
            }
          }
        }
        if (teamConflict) continue;

        const freePitch = pitches.find((p) => !pitchUsedInSlot.get(`${slot}:${p}`));
        if (!freePitch) continue;

        assignedSlot = slot;
        assignedPitch = freePitch;
        break;
      }
      if (assignedSlot !== -1) break;
    }

    const finalSlot = Math.max(minAllowedSlot, assignedSlot);
    pitchUsedInSlot.set(`${finalSlot}:${assignedPitch}`, true);
    for (const tid of [match.homeTeamId, match.awayTeamId]) {
      if (!tid) continue;
      teamUsedInSlot.set(`${finalSlot}:${tid}`, true);
      const prev = lastSlotByTeam.get(tid) ?? -999;
      if (finalSlot > prev) lastSlotByTeam.set(tid, finalSlot);
    }

    const srKey = `${match.stage}:${match.roundNumber}`;
    const prevSr = maxSlotByStageRound.get(srKey) ?? -1;
    if (finalSlot > prevSr) maxSlotByStageRound.set(srKey, finalSlot);

    result.push({
      ...match,
      pitch: assignedPitch,
      scheduledAt: new Date(options.startTime.getTime() + finalSlot * slotStepMs),
    });
  }

  return result;
}

export interface RescheduleCandidate {
  matchId: string;
  pitch: string;
  scheduledAt: Date;
  homeTeamId: string | null;
  awayTeamId: string | null;
}

export interface ExistingScheduledMatch {
  id: string;
  label: string;
  pitch: string | null;
  scheduledAt: Date | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  status: string;
}

export interface ScheduleConflict {
  type: 'pitch' | 'team';
  conflictingMatchId: string;
  conflictingLabel: string;
  detail: string;
}

/**
 * Checks whether placing `candidate` onto `(pitch, scheduledAt)` violates
 * either Pitch exclusivity or Team exclusivity across `[start, start + duration + break)`.
 */
export function detectScheduleConflicts(
  candidate: RescheduleCandidate,
  existingMatches: ExistingScheduledMatch[],
  matchDurationMin: number,
  breakMin: number,
): ScheduleConflict[] {
  const windowMs = Math.max(1, matchDurationMin + breakMin) * 60_000;
  const candStart = candidate.scheduledAt.getTime();
  const candEnd = candStart + windowMs;
  const candTeams = new Set(
    [candidate.homeTeamId, candidate.awayTeamId].filter((id): id is string => Boolean(id)),
  );
  const normalizedPitch = candidate.pitch.trim().toLowerCase();

  const conflicts: ScheduleConflict[] = [];

  for (const m of existingMatches) {
    if (m.id === candidate.matchId || !m.scheduledAt) continue;
    const mStart = m.scheduledAt.getTime();
    const mEnd = mStart + windowMs;
    const overlaps = candStart < mEnd && mStart < candEnd;
    if (!overlaps) continue;

    if (m.pitch && m.pitch.trim().toLowerCase() === normalizedPitch) {
      conflicts.push({
        type: 'pitch',
        conflictingMatchId: m.id,
        conflictingLabel: m.label,
        detail: `Pitch "${candidate.pitch}" is already booked by ${m.label} at ${m.scheduledAt.toISOString()}`,
      });
    }

    for (const tid of [m.homeTeamId, m.awayTeamId]) {
      if (tid && candTeams.has(tid)) {
        conflicts.push({
          type: 'team',
          conflictingMatchId: m.id,
          conflictingLabel: m.label,
          detail: `Team conflict: overlapping with ${m.label} at ${m.scheduledAt.toISOString()}`,
        });
        break;
      }
    }
  }

  return conflicts;
}
