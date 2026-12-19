import { useEffect, useState } from 'react';
import { useGameSocket } from './hooks/useGameSocket';
import { unlockJokerAudio } from './audio/jokerSound';
import { LobbyScreen } from './components/LobbyScreen';
import { TableScreen } from './components/TableScreen';
import {
  LeaderboardDialog,
  RoundResultDialog,
  RulesDialog,
} from './components/Modals';

export function App() {
  const {
    status,
    roomView,
    errorMessage,
    reconnectSocket,
    createRoom,
    joinRoom,
    updateMode,
    setSeat,
    fillBots,
    claimSeat,
    startMatch,
    placeBid,
    selectTrump,
    playCard,
    nextRound,
    playAgain,
    leaveRoom,
  } = useGameSocket();

  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  // Unlock & pre-decode /audio/joker.mp4 on the user's very first tap in Lobby or Table.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUnlock = () => {
      unlockJokerAudio();
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('touchstart', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock);
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  const isInActiveTable = roomView !== null && roomView.phase !== 'lobby';
  const mySeat =
    roomView && roomView.mySeatIndex !== null
      ? roomView.seats[roomView.mySeatIndex]
      : null;

  return (
    <div className="app-shell">
      {errorMessage && (
        <div role="alert" className="toast-banner">
          {errorMessage}
        </div>
      )}

      {!isInActiveTable ? (
        <LobbyScreen
          status={status}
          roomView={roomView}
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
          onUpdateMode={updateMode}
          onSetSeat={setSeat}
          onFillBots={fillBots}
          onClaimSeat={claimSeat}
          onStartMatch={startMatch}
          onLeaveRoom={leaveRoom}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          onReconnect={reconnectSocket}
        />
      ) : (
        <TableScreen
          room={roomView}
          onPlaceBid={placeBid}
          onSelectTrump={selectTrump}
          onPlayCard={playCard}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          onLeaveRoom={leaveRoom}
        />
      )}

      {roomView && (
        <RoundResultDialog
          open={
            roomView.phase === 'round_result' ||
            roomView.phase === 'match_over'
          }
          summary={roomView.lastRoundSummary}
          room={roomView}
          isMatchOver={roomView.phase === 'match_over'}
          matchWinnerTeam={roomView.matchWinnerTeam}
          isHost={Boolean(mySeat?.isHost)}
          onNextRound={nextRound}
          onPlayAgain={playAgain}
          onLeave={leaveRoom}
        />
      )}

      <LeaderboardDialog
        open={leaderboardOpen}
        room={roomView}
        onClose={() => setLeaderboardOpen(false)}
      />

      <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}

export default App;
