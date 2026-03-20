import { useState, useEffect, useRef } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import { supabase } from '../../lib/supabase';
import { useCountdown } from '../../hooks/useCountdown';
import Confetti from '../../components/Confetti';

const QRCode = dynamic(() => import('qrcode.react').then(m => m.QRCodeSVG), { ssr: false });

const TIMER_OPTIONS = [30, 60, 90, 120];

export default function Dashboard() {
  const router = useRouter();
  const { id } = router.query;

  const [event, setEvent]           = useState(null);
  const [tracks, setTracks]         = useState([]);
  const [voteCounts, setVoteCounts] = useState({});
  const [reactions, setReactions]   = useState({});
  const [loading, setLoading]       = useState(true);
  const [tab, setTab]               = useState('results');   // 'results' | 'controls' | 'qr'
  const [toast, setToast]           = useState('');
  const [baseUrl, setBaseUrl]       = useState('');
  const [bumpedIds, setBumpedIds]   = useState(new Set());
  const [confetti, setConfetti]     = useState(false);
  const [newTrack, setNewTrack]     = useState('');
  const [addingTrack, setAddingTrack] = useState(false);
  const [aiLoading, setAiLoading]   = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState([]);
  const [showAI, setShowAI]         = useState(false);

  const prevTimerEnd = useRef(null);
  const secondsLeft  = useCountdown(event?.timer_end);
  const timerActive  = secondsLeft !== null && secondsLeft > 0;
  const timerDone    = secondsLeft === 0 && event?.timer_end;

  useEffect(() => { setBaseUrl(window.location.origin); }, []);

  // ── Load ────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    const load = async () => {
      const [{ data: ev }, { data: tr }] = await Promise.all([
        supabase.from('events').select('*').eq('id', id).single(),
        supabase.from('tracks').select('*').eq('event_id', id).order('created_at'),
      ]);
      if (!ev) { router.push('/'); return; }
      setEvent(ev);
      setTracks(tr || []);
      if (tr?.length) {
        await Promise.all([refreshVotes(tr.map(t => t.id)), refreshReactions(tr.map(t => t.id))]);
      }
      setLoading(false);
    };
    load();
  }, [id]);

  // ── Realtime ─────────────────────────────────────────────
  useEffect(() => {
    if (!id || tracks.length === 0) return;

    const channel = supabase.channel(`dashboard-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'votes' }, (payload) => {
        const tid = payload.new.track_id;
        setBumpedIds(prev => { const n = new Set(prev); n.add(tid); return n; });
        setTimeout(() => setBumpedIds(prev => { const n = new Set(prev); n.delete(tid); return n; }), 400);
        setVoteCounts(prev => ({ ...prev, [tid]: (prev[tid] || 0) + 1 }));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reactions' }, () => {
        refreshReactions(tracks.map(t => t.id));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tracks', filter: `event_id=eq.${id}` }, async () => {
        const { data: tr } = await supabase.from('tracks').select('*').eq('event_id', id).order('created_at');
        setTracks(tr || []);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tracks' }, async () => {
        const { data: tr } = await supabase.from('tracks').select('*').eq('event_id', id).order('created_at');
        setTracks(tr || []);
      })
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, [id, tracks.length]);

  // ── Confetti when timer ends ──────────────────────────────
  useEffect(() => {
    if (timerDone && !prevTimerEnd.current) {
      setConfetti(true);
      setTimeout(() => setConfetti(false), 100);
    }
    prevTimerEnd.current = timerDone;
  }, [timerDone]);

  // ── Helpers ───────────────────────────────────────────────
  const refreshVotes = async (ids) => {
    const { data } = await supabase.from('votes').select('track_id').in('track_id', ids);
    const c = {};
    (data || []).forEach(({ track_id }) => { c[track_id] = (c[track_id] || 0) + 1; });
    setVoteCounts(c);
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

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(''), 2000); };

  const updateEvent = async (fields) => {
    const { data, error } = await supabase.from('events').update(fields).eq('id', id).select().single();
    if (!error) setEvent(data);
    return !error;
  };

  // ── DJ Controls ───────────────────────────────────────────
  const toggleVoting = () => updateEvent({ voting_open: !event.voting_open })
    .then(ok => ok && showToast(event.voting_open ? '🔒 Vote fermé' : '✅ Vote ouvert'));

  const setStatus = (status) => updateEvent({ status })
    .then(ok => ok && showToast(`Mode: ${status}`));

  const setNowPlaying = (trackId) => {
    const newId = event.now_playing_id === trackId ? null : trackId;
    updateEvent({ now_playing_id: newId })
      .then(ok => ok && showToast(newId ? '▶ En cours de lecture' : '⏹ Arrêté'));
  };

  const startTimer = async (seconds) => {
    const end = new Date(Date.now() + seconds * 1000).toISOString();
    await updateEvent({ timer_end: end, voting_open: true });
    showToast(`⏱ Timer ${seconds}s lancé !`);
  };

  const stopTimer = () => updateEvent({ timer_end: null }).then(() => showToast('Timer arrêté'));

  const resetVotes = async () => {
    if (!confirm('Remettre tous les votes à zéro ?')) return;
    const trackIds = tracks.map(t => t.id);
    await supabase.from('votes').delete().in('track_id', trackIds);
    setVoteCounts({});
    showToast('Votes remis à zéro');
  };

  const addTrack = async () => {
    if (!newTrack.trim()) return;
    setAddingTrack(true);
    await supabase.from('tracks').insert({ event_id: id, title: newTrack.trim(), active: true });
    setNewTrack('');
    setAddingTrack(false);
    showToast('Track ajouté !');
  };

  const toggleTrackActive = async (track) => {
    await supabase.from('tracks').update({ active: !track.active }).eq('id', track.id);
    showToast(track.active ? 'Track masqué' : 'Track affiché');
  };

  const copyUrl = (url) => { navigator.clipboard.writeText(url).catch(() => {}); showToast('Lien copié !'); };

  // ── AI Track Suggestions ──────────────────────────────────
  const fetchAISuggestions = async () => {
    setAiLoading(true);
    setShowAI(true);
    setAiSuggestions([]);
    try {
      const trackList = tracks.map(t => t.title).join(', ');
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1000,
          messages: [{
            role: 'user',
            content: `Tu es un assistant pour DJ. Le DJ s'appelle "${event.dj_name}" et l'événement s'appelle "${event.event_name}". 
Les tracks déjà dans la setlist sont: ${trackList || 'aucun encore'}.

Propose 5 tracks musicaux cohérents avec ce contexte. Réponds UNIQUEMENT en JSON valide, sans backticks, sans preamble, dans ce format exact:
{"tracks": ["Nom Artiste - Titre 1", "Nom Artiste - Titre 2", "Nom Artiste - Titre 3", "Nom Artiste - Titre 4", "Nom Artiste - Titre 5"]}

Assure-toi que les suggestions sont des vrais morceaux de musique électronique/dance cohérents avec l'ambiance nightclub.`
          }]
        })
      });
      const data = await response.json();
      const text = data.content?.[0]?.text || '';
      const cleaned = text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      setAiSuggestions(parsed.tracks || []);
    } catch (err) {
      console.error(err);
      showToast('Erreur IA — réessaie');
      setShowAI(false);
    }
    setAiLoading(false);
  };

  const addAISuggestion = async (title) => {
    await supabase.from('tracks').insert({ event_id: id, title, active: true });
    showToast('Track ajouté depuis l\'IA !');
  };

  // ── Derived ───────────────────────────────────────────────
  const activeTracks  = tracks.filter(t => t.active);
  const sortedTracks  = [...activeTracks].sort((a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0));
  const maxVotes      = Math.max(1, ...sortedTracks.map(t => voteCounts[t.id] || 0));
  const totalVotes    = Object.values(voteCounts).reduce((a, b) => a + b, 0);
  const topTrack      = sortedTracks[0];
  const voteUrl       = baseUrl ? `${baseUrl}/event/${id}` : '';
  const timerClass    = secondsLeft <= 5 ? 'urgent' : secondsLeft <= 10 ? 'warning' : '';

  if (loading) return (
    <div className="container">
      <div className="loading-center"><div className="spinner" /><p>Chargement…</p></div>
    </div>
  );

  return (
    <>
      <Head>
        <title>{event.event_name} — Dashboard · CHOOSIX</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#070709" />
      </Head>

      <Confetti active={confetti} />

      <div className="container-wide page-enter">
        {/* Header */}
        <div className="flex items-center justify-between mb-24" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="logo" style={{ marginBottom: 0 }}>
            <span className="logo-icon">🎧</span>
            CHOOSIX
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => router.push('/')}>
            + Nouvel event
          </button>
        </div>

        {/* Event info */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1rem', color: 'var(--red)', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 4 }}>
            ▶ {event.dj_name}
          </div>
          <h2>{event.event_name}</h2>
        </div>

        {/* Stats row */}
        <div className="flex items-center gap-8 mb-20" style={{ flexWrap: 'wrap' }}>
          <span className={`pill ${event.status === 'live' ? 'pill-live' : event.status === 'pre_event' ? 'pill-pre' : 'pill-done'}`}>
            <span className="pulse-dot" />
            {event.status === 'live' ? 'Live' : event.status === 'pre_event' ? 'Pré-event' : 'Terminé'}
          </span>
          <span className={`pill ${event.voting_open ? 'pill-open' : 'pill-closed'}`}>
            {event.voting_open ? '✅ Vote ouvert' : '🔒 Vote fermé'}
          </span>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem', color: 'var(--red)' }}>
            {totalVotes}
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: 'var(--muted)', marginLeft: 6, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
              votes
            </span>
          </span>
        </div>

        {/* Timer display (if active) */}
        {timerActive && (
          <div className="timer-section">
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--muted)', marginBottom: 8 }}>
              Timer en cours
            </div>
            <div className={`timer-display ${timerClass}`}>
              {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
            </div>
            <button className="btn btn-danger btn-sm mt-12" onClick={stopTimer} style={{ margin: '12px auto 0' }}>
              Arrêter le timer
            </button>
          </div>
        )}

        {/* Winner banner */}
        {timerDone && topTrack && (
          <div className="winner-banner mb-20">
            <div className="winner-label">🏆 Track gagnant</div>
            <div className="winner-title">{topTrack.title}</div>
            <div style={{ color: 'var(--yellow)', fontSize: '0.75rem', marginTop: 4 }}>
              {voteCounts[topTrack.id] || 0} votes · Appuie sur ▶ pour le marquer comme en cours
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="tabs">
          <button className={`tab ${tab === 'results' ? 'active' : ''}`} onClick={() => setTab('results')}>Résultats</button>
          <button className={`tab ${tab === 'controls' ? 'active' : ''}`} onClick={() => setTab('controls')}>Contrôles</button>
          <button className={`tab ${tab === 'qr' ? 'active' : ''}`} onClick={() => setTab('qr')}>QR Code</button>
        </div>

        {/* ── TAB: Results ── */}
        {tab === 'results' && (
          <>
            {sortedTracks.map((track, i) => {
              const count     = voteCounts[track.id] || 0;
              const pct       = Math.round((count / maxVotes) * 100);
              const isBump    = bumpedIds.has(track.id);
              const isTop     = i === 0 && count > 0;
              const isNowPlay = event.now_playing_id === track.id;
              const trackReact = reactions[track.id] || {};

              return (
                <div key={track.id} className={`dash-track ${isTop ? 'top-track' : ''} ${isNowPlay ? 'now-playing-track' : ''}`}>
                  <div className="dash-track-header">
                    <span className={`rank-badge ${isTop ? 'top' : ''}`}>#{i + 1}</span>
                    <span className="dash-track-title">
                      {isNowPlay && <span style={{ color: 'var(--green)', marginRight: 6 }}>▶</span>}
                      {track.title}
                      {!track.active && <span style={{ color: 'var(--muted)', fontSize: '0.7rem', marginLeft: 6 }}>(masqué)</span>}
                    </span>
                    <span className={`vote-count ${isBump ? 'bump' : ''}`}>{count}</span>
                  </div>

                  <div className="progress-bar mb-8">
                    <div className="progress-fill" style={{ width: `${count === 0 ? 0 : pct}%` }} />
                  </div>

                  {/* Reactions */}
                  {(trackReact.fire || trackReact.heart || trackReact.skull) ? (
                    <div style={{ display: 'flex', gap: 8, marginBottom: 8, fontSize: '0.72rem', color: 'var(--muted)' }}>
                      {trackReact.fire > 0  && <span>🔥 {trackReact.fire}</span>}
                      {trackReact.heart > 0 && <span>❤️ {trackReact.heart}</span>}
                      {trackReact.skull > 0 && <span>💀 {trackReact.skull}</span>}
                    </div>
                  ) : null}

                  <div className="dash-track-actions">
                    <button className={`btn btn-xs ${isNowPlay ? 'btn-success' : 'btn-outline'}`}
                      onClick={() => setNowPlaying(track.id)}>
                      {isNowPlay ? '▶ En cours' : '▶ Jouer'}
                    </button>
                    <button className="btn btn-xs btn-outline" onClick={() => toggleTrackActive(track)}>
                      {track.active ? 'Masquer' : 'Afficher'}
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Add track inline */}
            <div className="card mt-16">
              <h3 style={{ marginBottom: 12, fontSize: '1rem' }}>Ajouter un track</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  placeholder="Nom du track…"
                  value={newTrack}
                  onChange={e => setNewTrack(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && addTrack()}
                  maxLength={100}
                  style={{
                    flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)', color: 'var(--white)',
                    fontFamily: 'var(--font-mono)', fontSize: '0.88rem', padding: '11px 13px', outline: 'none',
                  }}
                  onFocus={e => { e.target.style.borderColor = 'var(--red)'; }}
                  onBlur={e => { e.target.style.borderColor = 'var(--border)'; }}
                />
                <button className="btn btn-primary btn-sm" onClick={addTrack} disabled={addingTrack || !newTrack.trim()}>
                  {addingTrack ? '…' : '+'}
                </button>
              </div>

              {/* AI suggestions */}
              <button className="btn btn-ghost mt-12" style={{ width: '100%', gap: 8 }} onClick={fetchAISuggestions} disabled={aiLoading}>
                {aiLoading ? <><span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Génération…</> : '✨ Suggestions IA'}
              </button>

              {showAI && aiSuggestions.length > 0 && (
                <div className="suggest-box mt-8">
                  <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--cyan)', marginBottom: 8 }}>
                    Suggestions IA pour {event.event_name}
                  </div>
                  {aiSuggestions.map((s, i) => (
                    <div key={i} className="suggest-track-item">
                      <span style={{ flex: 1, color: 'var(--white)', fontSize: '0.82rem' }}>{s}</span>
                      <button className="btn btn-xs btn-outline" onClick={() => addAISuggestion(s)}>+ Ajouter</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── TAB: Controls ── */}
        {tab === 'controls' && (
          <>
            {/* Vote control */}
            <div className="card mb-12">
              <h3 style={{ marginBottom: 14, fontSize: '1.1rem' }}>Vote</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className={`btn ${event.voting_open ? 'btn-danger' : 'btn-success'}`} style={{ flex: 1 }}
                  onClick={toggleVoting}>
                  {event.voting_open ? '🔒 Fermer le vote' : '✅ Ouvrir le vote'}
                </button>
                <button className="btn btn-outline" style={{ flex: 1 }} onClick={resetVotes}>
                  🗑 Reset votes
                </button>
              </div>
            </div>

            {/* Status */}
            <div className="card mb-12">
              <h3 style={{ marginBottom: 14, fontSize: '1.1rem' }}>Mode de l'événement</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {['pre_event', 'live', 'finished'].map(s => (
                  <button key={s}
                    className={`btn btn-sm ${event.status === s ? 'btn-primary' : 'btn-outline'}`}
                    style={{ flex: 1 }}
                    onClick={() => setStatus(s)}>
                    {s === 'pre_event' ? '🔵 Pré-event' : s === 'live' ? '🔴 Live' : '⬛ Terminé'}
                  </button>
                ))}
              </div>
            </div>

            {/* Timer */}
            <div className="card mb-12">
              <h3 style={{ marginBottom: 14, fontSize: '1.1rem' }}>⏱ Timer</h3>
              {timerActive ? (
                <div style={{ textAlign: 'center' }}>
                  <div className={`timer-display ${timerClass}`} style={{ fontSize: '3rem' }}>
                    {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
                  </div>
                  <button className="btn btn-danger mt-12" onClick={stopTimer}>Arrêter</button>
                </div>
              ) : (
                <>
                  <p style={{ marginBottom: 12 }}>Lance un countdown — le vote s'ouvre automatiquement</p>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    {TIMER_OPTIONS.map(s => (
                      <button key={s} className="btn btn-outline" onClick={() => startTimer(s)}>
                        {s}s
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* DJ Message */}
            <div className="card mb-12">
              <h3 style={{ marginBottom: 14, fontSize: '1.1rem' }}>🎤 Message aux fans</h3>
              <div className="field" style={{ marginBottom: 8 }}>
                <textarea
                  placeholder="Message affiché sur la page de vote…"
                  defaultValue={event.dj_message || ''}
                  maxLength={160}
                  id="dj-msg-input"
                />
              </div>
              <button className="btn btn-outline btn-sm" onClick={() => {
                const val = document.getElementById('dj-msg-input').value;
                updateEvent({ dj_message: val || null }).then(() => showToast('Message mis à jour'));
              }}>
                Enregistrer le message
              </button>
            </div>
          </>
        )}

        {/* ── TAB: QR Code ── */}
        {tab === 'qr' && (
          <div className="qr-section">
            {voteUrl && (
              <div className="qr-wrapper">
                <QRCode value={voteUrl} size={210} bgColor="#ffffff" fgColor="#070709" level="M" />
              </div>
            )}
            <div>
              <p style={{ color: 'var(--white)', marginBottom: 4, fontSize: '0.85rem' }}>
                Scanne pour voter depuis n'importe quel téléphone
              </p>
              <p>Aucune app requise.</p>
            </div>
            <div className="url-box" onClick={() => copyUrl(voteUrl)}>
              {voteUrl}
            </div>
            <div style={{ display: 'flex', gap: 8, width: '100%' }}>
              <button className="btn btn-outline" style={{ flex: 1 }} onClick={() => copyUrl(voteUrl)}>
                Copier le lien
              </button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => window.open(voteUrl, '_blank')}>
                Prévisualiser →
              </button>
            </div>
            <p style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
              Event ID: <span style={{ color: 'var(--white)' }}>{id}</span>
            </p>
          </div>
        )}
      </div>

      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
