import { TEAM_NAMES, getTeamName, type TeamId } from '@rong/shared';

export const WARBRINGERS_COLOR = '#2f6fe4';
export const HOWLERS_COLOR = '#d93a3a';

export const TEAM_COLORS: Record<TeamId, string> = {
  0: WARBRINGERS_COLOR,
  1: HOWLERS_COLOR,
};

export { TEAM_NAMES, getTeamName };

export function getTeamColor(team: TeamId): string {
  return TEAM_COLORS[team];
}
