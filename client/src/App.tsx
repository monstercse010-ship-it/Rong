import { useEffect, useRef, useState } from 'react';
import { useGameSocket } from './hooks/useGameSocket';
import { stopJokerSound, unlockJokerAudio } from './audio/jokerSound';
import {
  DEFAULT_MUSIC_VOLUME,
  clampVolume,
  syncBgMusic,
  unlockBgMusic,
} from './audio/bgMusic';
import { LobbyScreen } from './components/LobbyScreen';
import { TableScreen } from './components/TableScreen';
import { SoundBar } from './components/SoundBar';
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
  const [audioPrefs, setAudioPrefs] = useState<{ volume: number; muted: boolean }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('rong_audio_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
          return {
            volume:
              typeof parsed.volume === 'number'
                ? clampVolume(parsed.volume)
                : DEFAULT_MUSIC_VOLUME,
            muted: Boolean(parsed.muted),
          };
        }
      } catch {
        // Ignore storage read errors.
      }
    }
    return { volume: DEFAULT_MUSIC_VOLUME, muted: false };
  });

  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('rong_audio_v1', JSON.stringify(audioPrefs));
      } catch {
        // Ignore storage write errors.
      }
    }
    syncBgMusic(audioPrefs.volume, audioPrefs.muted);
  }, [audioPrefs]);

  // Unlock & start looping BGM + pre-decode /audio/joker.mp4 on the user's very first tap anywhere.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUnlock = () => {
      unlockJokerAudio();
      unlockBgMusic(audioPrefsRef.current.volume, audioPrefsRef.current.muted);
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

  const handleVolumeChange = (nextRaw: number) => {
    const nextVol = clampVolume(nextRaw);
    const nextMuted = nextVol <= 0;
    setAudioPrefs({
      volume: nextVol === 0 ? audioPrefs.volume || DEFAULT_MUSIC_VOLUME : nextVol,
      muted: nextMuted,
    });
    syncBgMusic(nextVol, nextMuted, true);
  };

  const handleToggleMute = () => {
    setAudioPrefs((prev) => {
      const nextMuted = !prev.muted;
      const nextVol =
        !nextMuted && prev.volume <= 0 ? DEFAULT_MUSIC_VOLUME : prev.volume;
      if (nextMuted) {
        stopJokerSound();
      }
      syncBgMusic(nextVol, nextMuted, true);
      return { volume: nextVol, muted: nextMuted };
    });
  };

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
        <>
          <div className="lobby-sound-bar-wrap">
            <SoundBar
              volume={audioPrefs.volume}
              muted={audioPrefs.muted}
              onVolumeChange={handleVolumeChange}
              onToggleMute={handleToggleMute}
            />
          </div>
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
        </>
      ) : (
        <TableScreen
          room={roomView}
          musicVolume={audioPrefs.volume}
          soundMuted={audioPrefs.muted}
          onMusicVolumeChange={handleVolumeChange}
          onToggleSoundMute={handleToggleMute}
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
