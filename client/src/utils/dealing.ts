import type { GameMode } from '@rong/shared';

export interface DealAnimationConfig {
  /** Delay in milliseconds between dealing two consecutive cards. */
  cardIntervalMs: number;
  /** Flight duration in milliseconds for a single card from deck to seat. */
  flightDurationMs: number;
  /** Set false to bypass dealing animation (e.g. instant mode). */
  enabled: boolean;
}

export const DEFAULT_DEAL_CONFIG: DealAnimationConfig = {
  cardIntervalMs: 55,
  flightDurationMs: 360,
  enabled: true,
};

export interface DealStep {
  stepIndex: number;
  roundCardIndex: number;
  offsetFromMe: number;
  seatIndex: number;
  cardIndexInSeatHand: number;
}

/**
 * Generates the exact clockwise dealing order starting at top-center
 * (Bot 4 -> Bot 5 -> Bot 6 -> You -> Bot 2 -> Bot 3 in 6-player mode;
 *  Bot 3 -> Bot 4 -> You -> Bot 2 in 4-player mode) until every seat
 * receives `cardsPerPlayer` cards — each card dealt once.
 */
export function buildDealSequence(
  mode: GameMode,
  mySeatIndex: number,
  cardsPerPlayer: number,
): DealStep[] {
  const topCenterOffset = mode === 6 ? 3 : 2;
  const sequence: DealStep[] = [];
  let stepIndex = 0;

  for (let roundCardIndex = 0; roundCardIndex < cardsPerPlayer; roundCardIndex += 1) {
    for (let pos = 0; pos < mode; pos += 1) {
      const offsetFromMe = (topCenterOffset + pos) % mode;
      const seatIndex = (mySeatIndex + offsetFromMe) % mode;
      sequence.push({
        stepIndex,
        roundCardIndex,
        offsetFromMe,
        seatIndex,
        cardIndexInSeatHand: roundCardIndex,
      });
      stepIndex += 1;
    }
  }

  return sequence;
}
