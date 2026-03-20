import { useState, useEffect } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { supabase } from '../../lib/supabase';
import { useCountdown } from '../../hooks/useCountdown';
import Confetti from '../../components/Confetti';

const VOTED_KEY    = id => `choosix:voted:${id}`;
const REACTED_KEY  = id => `choosix:reacted:${id}`;
const NICKNAME_KEY = 'choosix:nickname';
const REACTIONS    = [{ key: 'fire', emoji: '🔥' }, { key: 'heart', emoji: '❤️' }, { key: 'skull', emoji: '💀' }];

export default function VotingPage() {
  const router  = useRouter();
  const { id }  = router.query;

  const [event, setEvent]           = useState(null);
  const [tracks, setTracks]         = useState([]);
  const [voteCounts, setVoteCounts] = useState({});
  const [reactions, setReactions]   = useState({});   // { trackId: { fire: N, heart: N, skull: N } }
  const [votedIds, setVotedIds]     = useState(new Set());
  const [reactedIds, setReactedIds] = useState({});   // { `${trackId}-${type}`: true }
  const [nickname, setNickname]     = useState('');
  const [showNick, setShowNick]     = useState(false);
  const [voting, setVoting]         = useState(null);
  const [loading, setLoading]       = useState(true);
  const [toast, setToast]           = useState('');
  const [confetti, setConfetti]     = useState(false);

  const secondsLeft = useCountdown(event?.timer_end);
  const timerActive = secondsLeft !== null && secondsLeft > 0;
  const timerDone   = secondsLeft === 0;

  // ── Load ────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    try {
      const v = JSON.parse(localStorage.getItem(VOTED_KEY(id)) || '[]');
      setVotedIds(new Set(v));
      const r = JSON.parse(localStorage.getItem(REACTED_KEY(id)) || '{}');
      setReactedIds(r);
      const n = localStorage.getItem(NICKNAME_KEY) || '';
      setNickname(n);
    } catch {}

    const load = async () => {
      const [{ data: ev }, { data: tr }] = await Promise.all([
        supabase.from('events').select('*').eq('id', id).single(),
        supabase.from('tracks').select('*').eq('event_id', id).eq('active', true).order('created_at'),
      ]);
      if (!ev) { router.push('/'); return; }
      setEvent(ev);
      setTracks(tr || []);
      if (tr?.length) {
        await Promise.all([
          refreshVoteCounts(tr.map(t => t.id)),
          refreshReactions(tr.map(t => t.id)),
        ]);
      }
      setLoading(false);
    };
    load();
  }, [id]);

  // ── Realtime ─────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;

    const channel = supabase.channel(`vote-page-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'votes' }, () => {
        if (tracks.length) refreshVoteCounts(tracks.map(t => t.id));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reactions' }, () => {
        if (tracks.length) refreshReactions(tracks.map(t => t.id));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${id}` }, (payload) => {
        setEvent(prev => ({ ...prev, ...payload.new }));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tracks', filter: `event_id=eq.${id}` }, async () => {
        const { data: tr } = await supabase.from('tracks').select('*').eq('event_id', id).eq('active', true).order('created_at');
        setTracks(tr || []);
        if (tr?.length) {
          await Promise.all([refreshVoteCounts(tr.map(t => t.id)), refreshReactions(tr.map(t => t.id))]);
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tracks', filter: `event_id=eq.${id}` }, async () => {
        const { data: tr } = await supabase.from('tracks').select('*').eq('event_id', id).eq('active', true).order('created_at');
        setTracks(tr || []);
      })
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, [id, tracks.length]);

  // ── Winner confetti when timer ends ───────────────────────
  useEffect(() => {
    if (timerDone && tracks.length > 0) {
      setConfetti(true);
      setTimeout(() => setConfetti(false), 100);
    }
  }, [timerDone]);

  // ── Helpers ───────────────────────────────────────────────
  const refreshVoteCounts = async (ids) => {
    const { data } = await supabase.from('votes').select('track_id').in('track_id', ids);
    const counts = {};
    (data || []).forEach(({ track_id }) => { counts[track_id] = (counts[track_id] || 0) + 1; });
    setVoteCounts(counts);
  };

  const refreshReactions = async (ids) => {
    const { data } = await supabase.from('reactions').select('track_id, type').in('track_id', ids);
    const r = {};
    (data || []).forEach(({ track_id, type }) => {
      if (!r[track_id]) r[track_id] = {};
      r[track_id][type] = (r[track_id][type] || 0) + 1;
    });
    setReactions(r);
  };

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(''), 2200); };

  const handleVote = async (trackId) => {
    if (votedIds.has(trackId) || !event?.voting_open || voting) return;
    setVoting(trackId);

    const { error } = await supabase.from('votes').insert({
      track_id: trackId,
      voter_name: nickname || null,
    });

    if (error) { showToast('Vote échoué — réessaie'); setVoting(null); return; }

    setVoteCounts(prev => ({ ...prev, [trackId]: (prev[trackId] || 0) + 1 }));
    const nv = new Set(votedIds); nv.add(trackId); setVotedIds(nv);
    try { localStorage.setItem(VOTED_KEY(id), JSON.stringify([...nv])); } catch {}

    showToast('🔥 Vote enregistré !');
    setVoting(null);
  };

  const handleReaction = async (trackId, type) => {
    const key = `${trackId}-${type}`;
    if (reactedIds[key]) return;

    await supabase.from('reactions').insert({ track_id: trackId, type });

    setReactions(prev => ({
      ...prev,
      [trackId]: { ...prev[trackId], [type]: ((prev[trackId] || {})[type] || 0) + 1 },
    }));
    const nr = { ...reactedIds, [key]: true };
    setReactedIds(nr);
    try { localStorage.setItem(REACTED_KEY(id), JSON.stringify(nr)); } catch {}
  };

  const saveNickname = () => {
    try { localStorage.setItem(NICKNAME_KEY, nickname); } catch {}
    setShowNick(false);
    showToast('Pseudo enregistré !');
  };

  // ── Derived ───────────────────────────────────────────────
  const sortedTracks    = [...tracks].sort((a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0));
  const topTrack        = sortedTracks[0];
  const isVotingClosed  = !event?.voting_open || event?.status === 'finished';
  const isTimerDone     = timerDone && event?.timer_end;

  const timerClass = secondsLeft <= 5
    ? 'urgent'
    : secondsLeft <= 10
    ? 'warning'
    : '';

  if (loading) return (
    <div className="container">
      <div className="loading-center"><div className="spinner" /><p>Chargement…</p></div>
    </div>
  );

  return (
    <>
      <Head>
        <title>{event.event_name} — Vote · CHOOSIX</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <meta name="theme-color" content="#070709" />
      </Head>

      <Confetti active={confetti} />

      <div className="container page-enter">
        {/* Logo */}
        <div className="logo" style={{ marginBottom: 24 }}>
          <span className="logo-icon">🎧</span>
          CHOOSIX
        </div>

        {/* Event info */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1rem', color: 'var(--red)', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 4 }}>
            ▶ {event.dj_name}
          </div>
          <h2>{event.event_name}</h2>
        </div>

        {/* Status pills */}
        <div className="flex items-center gap-8 mb-16" style={{ flexWrap: 'wrap' }}>
          {event.status === 'pre_event' && (
            <span className="pill pill-pre"><span className="pulse-dot" />Vote pré-event</span>
          )}
          {event.status === 'live' && !isVotingClosed && (
            <span className="pill pill-live"><span className="pulse-dot" />Vote ouvert</span>
          )}
          {isVotingClosed && (
            <span className="pill pill-closed">🔒 Vote fermé</span>
          )}
          {nickname && (
            <span className="pill" style={{ color: 'var(--muted)', borderColor: 'var(--border)', cursor: 'pointer' }}
              onClick={() => setShowNick(true)}>
              👤 {nickname}
            </span>
          )}
          {!nickname && (
            <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', fontSize: '0.72rem', textDecoration: 'underline', fontFamily: 'var(--font-mono)' }}
              onClick={() => setShowNick(true)}>
              + Ajouter un pseudo
            </button>
          )}
        </div>

        {/* DJ Message */}
        {event.dj_message && (
          <div className="dj-message">
            <span>🎤</span>
            <span>{event.dj_message}</span>
          </div>
        )}

        {/* Timer */}
        {timerActive && (
          <div className="timer-section">
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--muted)', marginBottom: 8 }}>
              Temps restant pour voter
            </div>
            <div className={`timer-display ${timerClass}`}>
              {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
            </div>
          </div>
        )}

        {/* Winner banner (timer ended) */}
        {isTimerDone && topTrack && (
          <div className="winner-banner mb-20">
            <div className="winner-label">🏆 Track gagnant</div>
            <div className="winner-title">{topTrack.title}</div>
            <div style={{ color: 'var(--yellow)', fontSize: '0.75rem', marginTop: 6 }}>
              {voteCounts[topTrack.id] || 0} votes
            </div>
          </div>
        )}

        {/* Voting closed */}
        {isVotingClosed && !isTimerDone && (
          <div className="status-banner closed">
            🔒 Le vote est fermé pour le moment.
          </div>
        )}

        {/* Nickname modal */}
        {showNick && (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 100, padding: 20,
          }}>
            <div className="card" style={{ width: '100%', maxWidth: 340 }}>
              <h3 style={{ marginBottom: 16 }}>Ton pseudo</h3>
              <div className="field">
                <label>Pseudo (optionnel)</label>
                <input type="text" placeholder="DJ fan, rave kid…"
                  value={nickname} onChange={e => setNickname(e.target.value)} maxLength={30}
                  autoFocus />
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="btn btn-outline btn-sm" onClick={() => setShowNick(false)}>Annuler</button>
                <button className="btn btn-primary btn-sm" onClick={saveNickname} style={{ flex: 1 }}>Enregistrer</button>
              </div>
            </div>
          </div>
        )}

        {/* Tracks */}
        <h3 style={{ marginBottom: 14 }}>Choisis un track</h3>

        {tracks.map((track) => {
          const hasVoted   = votedIds.has(track.id);
          const isVoting   = voting === track.id;
          const count      = voteCounts[track.id] || 0;
          const isNowPlay  = event.now_playing_id === track.id;
          const isWinner   = isTimerDone && topTrack?.id === track.id;
          const trackReact = reactions[track.id] || {};

          return (
            <div key={track.id}
              className={`track-vote-card ${hasVoted ? 'voted' : ''} ${isNowPlay ? 'now-playing' : ''} ${isWinner ? 'winner' : ''}`}>
              <div className="flex items-center justify-between gap-8">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="track-vote-title">{track.title}</div>
                  <div className="track-vote-meta">
                    {count > 0 && <span>{count} vote{count !== 1 ? 's' : ''}</span>}
                    {isNowPlay && (
                      <span className="now-playing-badge">
                        <span className="now-playing-dot" />
                        En cours
                      </span>
                    )}
                    {isWinner && <span style={{ color: 'var(--yellow)', fontSize: '0.65rem' }}>🏆 GAGNANT</span>}
                  </div>
                </div>

                <button
                  className={`vote-btn ${hasVoted ? 'voted-btn' : ''}`}
                  onClick={() => handleVote(track.id)}
                  disabled={isVoting || isVotingClosed}
                >
                  {isVoting ? '…' : hasVoted ? '✓ Voté' : 'VOTER'}
                </button>
              </div>

              {/* Reactions */}
              <div className="reactions-row">
                {REACTIONS.map(({ key, emoji }) => {
                  const rKey    = `${track.id}-${key}`;
                  const reacted = !!reactedIds[rKey];
                  return (
                    <button key={key}
                      className={`reaction-btn ${reacted ? 'reacted' : ''}`}
                      onClick={() => handleReaction(track.id, key)}>
                      {emoji} {trackReact[key] || 0}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        <p className="text-center mt-32" style={{ fontSize: '0.68rem' }}>
          Les votes s'affichent en temps réel sur le dashboard du DJ
        </p>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
