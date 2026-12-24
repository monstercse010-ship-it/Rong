import { useEffect, useRef, useState } from 'react';
import type { RoomTheme } from '@rong/shared';
import { useGameSocket } from './hooks/useGameSocket';
import { stopJokerSound, unlockJokerAudio } from './audio/jokerSound';
import {
  stopFirstTrumpSound,
  unlockFirstTrumpAudio,
} from './audio/firstTrumpSound';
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
    lastEmojiReaction,
    errorMessage,
    reconnectSocket,
    createRoom,
    joinRoom,
    updateMode,
    setSeat,
    setAvatar,
    fillBots,
    claimSeat,
    giveSeatToObserver,
    enterObserverMode,
    startMatch,
    placeBid,
    selectTrump,
    playCard,
    skipRound,
    startSurrender,
    castSurrenderVote,
    sendEmoji,
    decideNumberOnly,
    nextRound,
    playAgain,
    leaveRoom,
  } = useGameSocket();

  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [preRoomTheme, setPreRoomTheme] = useState<RoomTheme>('default');
  const [myAvatar, setMyAvatar] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      try {
        return window.localStorage.getItem('rong_avatar_v1') ?? '';
      } catch {
        return '';
      }
    }
    return '';
  });
  const [localSeatAvatars, setLocalSeatAvatars] = useState<Record<number, string>>({});
  const [audioPrefs, setAudioPrefs] = useState<{
    volume: number;
    musicMuted: boolean;
    soundMuted: boolean;
  }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('rong_audio_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as {
            volume?: unknown;
            muted?: unknown;
            musicMuted?: unknown;
            soundMuted?: unknown;
          };
          return {
            volume:
              typeof parsed.volume === 'number'
                ? clampVolume(parsed.volume)
                : DEFAULT_MUSIC_VOLUME,
            musicMuted: Boolean(parsed.musicMuted ?? parsed.muted),
            soundMuted: Boolean(parsed.soundMuted),
          };
        }
      } catch {
        // Ignore storage read errors.
      }
    }
    return { volume: DEFAULT_MUSIC_VOLUME, musicMuted: false, soundMuted: false };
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
    syncBgMusic(audioPrefs.volume, audioPrefs.musicMuted);
  }, [audioPrefs]);

  // Unlock & start looping BGM + pre-decode /audio/joker.mp4 on the user's very first tap anywhere.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUnlock = () => {
      unlockJokerAudio();
      unlockFirstTrumpAudio();
      unlockBgMusic(
        audioPrefsRef.current.volume,
        audioPrefsRef.current.musicMuted,
      );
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
    const nextMusicMuted = nextVol <= 0;
    setAudioPrefs((prev) => ({
      ...prev,
      volume: nextVol === 0 ? prev.volume || DEFAULT_MUSIC_VOLUME : nextVol,
      musicMuted: nextMusicMuted,
    }));
    syncBgMusic(nextVol, nextMusicMuted, true);
  };

  const handleToggleMusicMute = () => {
    setAudioPrefs((prev) => {
      const nextMusicMuted = !prev.musicMuted;
      const nextVol =
        !nextMusicMuted && prev.volume <= 0 ? DEFAULT_MUSIC_VOLUME : prev.volume;
      syncBgMusic(nextVol, nextMusicMuted, true);
      return { ...prev, volume: nextVol, musicMuted: nextMusicMuted };
    });
  };

  const handleToggleSoundMute = () => {
    setAudioPrefs((prev) => {
      const nextSoundMuted = !prev.soundMuted;
      if (nextSoundMuted) {
        stopJokerSound();
        stopFirstTrumpSound();
      }
      return { ...prev, soundMuted: nextSoundMuted };
    });
  };

  const handleSelectMyAvatar = (nextAvatar: string) => {
    setMyAvatar(nextAvatar);
    if (typeof window !== 'undefined') {
      try {
        if (nextAvatar) {
          window.localStorage.setItem('rong_avatar_v1', nextAvatar);
        } else {
          window.localStorage.removeItem('rong_avatar_v1');
        }
      } catch {
        // Ignore storage errors.
      }
    }
  };

  const handleSetSeatAvatar = (nextAvatar: string, targetSeatIndex?: number) => {
    const resolvedSeat = targetSeatIndex ?? roomView?.mySeatIndex ?? 0;
    if (roomView && resolvedSeat === roomView.mySeatIndex) {
      handleSelectMyAvatar(nextAvatar);
    }
    setLocalSeatAvatars((prev) => ({
      ...prev,
      [resolvedSeat]: nextAvatar,
    }));
    if (roomView) {
      setAvatar(nextAvatar, resolvedSeat);
    }
  };

  const mySeatRaw =
    roomView && roomView.mySeatIndex !== null
      ? roomView.seats[roomView.mySeatIndex]
      : null;
  const resolvedRoomTheme: RoomTheme =
    roomView?.theme ?? (mySeatRaw?.isHost ? preRoomTheme : 'default');

  const roomViewWithAvatars =
    roomView === null
      ? null
      : {
          ...roomView,
          theme: resolvedRoomTheme,
          seats: roomView.seats.map((seat) => {
            const override = localSeatAvatars[seat.seatIndex];
            const effectiveAvatar =
              override !== undefined
                ? override || undefined
                : seat.avatar ??
                  (seat.seatIndex === roomView.mySeatIndex && myAvatar
                    ? myAvatar
                    : undefined);
            return {
              ...seat,
              avatar: effectiveAvatar,
            };
          }),
        };

  const isInActiveTable =
    roomViewWithAvatars !== null && roomViewWithAvatars.phase !== 'lobby';
  const mySeat =
    roomViewWithAvatars && roomViewWithAvatars.mySeatIndex !== null
      ? roomViewWithAvatars.seats[roomViewWithAvatars.mySeatIndex]
      : null;
  const activeTheme: RoomTheme = roomViewWithAvatars?.theme ?? preRoomTheme;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = activeTheme;
    }
  }, [activeTheme]);

  return (
    <div className="app-shell" data-theme={activeTheme}>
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
              muted={audioPrefs.musicMuted}
              onVolumeChange={handleVolumeChange}
              onToggleMute={handleToggleMusicMute}
            />
          </div>
          <LobbyScreen
            status={status}
            roomView={roomViewWithAvatars}
            myAvatar={myAvatar}
            preRoomTheme={preRoomTheme}
            onSelectPreRoomTheme={setPreRoomTheme}
            onSelectMyAvatar={handleSelectMyAvatar}
            onSetSeatAvatar={handleSetSeatAvatar}
            onCreateRoom={(name, m, rName, theme) =>
              createRoom(name, m, rName, myAvatar || undefined, theme ?? preRoomTheme)
            }
            onJoinRoom={(code, name) => {
              setPreRoomTheme('default');
              joinRoom(code, name, myAvatar || undefined);
            }}
            onUpdateMode={updateMode}
            onSetSeat={setSeat}
            onFillBots={fillBots}
            onClaimSeat={claimSeat}
            onEnterObserverMode={enterObserverMode}
            onStartMatch={startMatch}
            onLeaveRoom={() => {
              setLocalSeatAvatars({});
              leaveRoom();
            }}
            onOpenLeaderboard={() => setLeaderboardOpen(true)}
            onOpenRules={() => setRulesOpen(true)}
            onReconnect={reconnectSocket}
          />
        </>
      ) : (
        <TableScreen
          room={roomViewWithAvatars}
          lastEmojiReaction={lastEmojiReaction}
          onSendEmoji={sendEmoji}
          onSetSeatAvatar={handleSetSeatAvatar}
          musicVolume={audioPrefs.volume}
          musicMuted={audioPrefs.musicMuted}
          soundMuted={audioPrefs.soundMuted}
          onMusicVolumeChange={handleVolumeChange}
          onToggleMusicMute={handleToggleMusicMute}
          onToggleSoundMute={handleToggleSoundMute}
          onPlaceBid={placeBid}
          onSelectTrump={selectTrump}
          onPlayCard={playCard}
          onSkipRound={skipRound}
          onStartSurrender={startSurrender}
          onCastSurrenderVote={castSurrenderVote}
          onNumberOnlyDecision={decideNumberOnly}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          onLeaveRoom={() => {
            setLocalSeatAvatars({});
            leaveRoom();
          }}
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
          onGiveSeatToObserver={() => giveSeatToObserver()}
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
