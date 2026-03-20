import { useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabase';

export default function Home() {
  const router = useRouter();
  const [djName, setDjName]       = useState('');
  const [eventName, setEventName] = useState('');
  const [status, setStatus]       = useState('live');
  const [djMessage, setDjMessage] = useState('');
  const [tracks, setTracks]       = useState(['', '', '']);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState('');

  const updateTrack = (i, val) => {
    const c = [...tracks]; c[i] = val; setTracks(c);
  };
  const addTrack    = () => tracks.length < 6 && setTracks([...tracks, '']);
  const removeTrack = (i) => tracks.length > 2 && setTracks(tracks.filter((_, idx) => idx !== i));

  const handleCreate = async () => {
    setError('');
    const validTracks = tracks.map(t => t.trim()).filter(Boolean);
    if (!djName.trim())         return setError('Entre ton nom de DJ.');
    if (!eventName.trim())      return setError("Entre le nom de l'événement.");
    if (validTracks.length < 2) return setError('Ajoute au moins 2 tracks.');
    setLoading(true);

    try {
      const { data: event, error: evErr } = await supabase
        .from('events')
        .insert({
          dj_name: djName.trim(),
          event_name: eventName.trim(),
          status,
          voting_open: true,
          dj_message: djMessage.trim() || null,
        })
        .select().single();
      if (evErr) throw evErr;

      const { error: trErr } = await supabase.from('tracks').insert(
        validTracks.map(title => ({ event_id: event.id, title, active: true }))
      );
      if (trErr) throw trErr;

      router.push(`/dashboard/${event.id}`);
    } catch (err) {
      console.error(err);
      setError('Erreur — vérifie ta config Supabase.');
      setLoading(false);
    }
  };

  return (
    <>
      <Head>
        <title>CHOOSIX — Créer un événement</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#070709" />
      </Head>

      <div className="container page-enter">
        <div className="logo">
          <span className="logo-icon">🎧</span>
          CHOOSIX
        </div>

        <h1 style={{ marginBottom: 8 }}>
          Lance ton<br />
          <span className="text-red">vote live.</span>
        </h1>
        <p className="mt-8 mb-24">
          Crée ton event, partage le QR code, laisse le public choisir le prochain track.
        </p>

        {/* DJ Info */}
        <div className="field">
          <label>Ton nom de DJ</label>
          <input type="text" placeholder="DJ Shadow, Peggy Gou…" value={djName}
            onChange={e => setDjName(e.target.value)} maxLength={60} />
        </div>
        <div className="field">
          <label>Nom de l'événement</label>
          <input type="text" placeholder="Fabric Friday, Boiler Room…" value={eventName}
            onChange={e => setEventName(e.target.value)} maxLength={80} />
        </div>
        <div className="field">
          <label>Mode de l'événement</label>
          <select value={status} onChange={e => setStatus(e.target.value)}>
            <option value="live">🔴 Live — voting en cours ce soir</option>
            <option value="pre_event">🔵 Pré-event — vote avant la soirée</option>
          </select>
        </div>
        <div className="field">
          <label>Message aux fans (optionnel)</label>
          <textarea
            placeholder="Ex: Votez pour le prochain track — vous avez 60 secondes 🔥"
            value={djMessage}
            onChange={e => setDjMessage(e.target.value)}
            maxLength={160}
          />
        </div>

        <hr className="divider" />

        <h3 style={{ marginBottom: 14 }}>
          Tracks{' '}
          <span className="text-muted" style={{ fontSize: '0.75rem' }}>
            ({tracks.length}/6)
          </span>
        </h3>

        {tracks.map((t, i) => (
          <div className="track-input-row" key={i}>
            <span className="track-num">{i + 1}</span>
            <input
              type="text"
              placeholder={`Track ${i + 1}…`}
              value={t}
              onChange={e => updateTrack(i, e.target.value)}
              maxLength={100}
              style={{
                background: 'var(--bg-input)', border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)', color: 'var(--white)',
                fontFamily: 'var(--font-mono)', fontSize: '0.88rem',
                padding: '11px 13px', outline: 'none', width: '100%',
                transition: 'border-color 0.15s, box-shadow 0.15s',
              }}
              onFocus={e => { e.target.style.borderColor = 'var(--red)'; e.target.style.boxShadow = '0 0 0 3px rgba(255,32,53,0.12)'; }}
              onBlur={e => { e.target.style.borderColor = 'var(--border)'; e.target.style.boxShadow = 'none'; }}
            />
            {tracks.length > 2 && (
              <button onClick={() => removeTrack(i)} style={{
                background: 'none', border: 'none', color: 'var(--muted)',
                cursor: 'pointer', fontSize: '1.1rem', padding: '4px 6px',
                transition: 'color 0.15s',
              }}
                onMouseEnter={e => e.target.style.color = 'var(--red)'}
                onMouseLeave={e => e.target.style.color = 'var(--muted)'}
              >×</button>
            )}
          </div>
        ))}

        {tracks.length < 6 && (
          <button className="btn btn-ghost mt-8" onClick={addTrack}>+ Ajouter un track</button>
        )}

        {error && <p style={{ color: 'var(--red)', marginTop: 14, fontSize: '0.8rem' }}>⚠ {error}</p>}

        <button className="btn btn-primary mt-24" onClick={handleCreate} disabled={loading}>
          {loading
            ? <span className="spinner" style={{ width: 18, height: 18, borderWidth: 2 }} />
            : 'Créer l\'event & QR Code →'
          }
        </button>

        <p className="text-center mt-16">
          Aucun login requis. Le public vote en 1 tap.
        </p>
      </div>
    </>
  );
}
