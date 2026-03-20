import Head from 'next/head';
import { useRouter } from 'next/router';
export default function NotFound() {
  const router = useRouter();
  return (
    <>
      <Head><title>404 — CHOOSIX</title></Head>
      <div className="container" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: '100dvh', paddingTop: 0 }}>
        <div className="logo"><span className="logo-icon">🎧</span>CHOOSIX</div>
        <h1>404<br /><span className="text-red">Lost in the mix.</span></h1>
        <p className="mt-16 mb-24">Cet événement n&apos;existe pas ou a été supprimé.</p>
        <button className="btn btn-primary" onClick={() => router.push('/')}>Retour à l&apos;accueil</button>
      </div>
    </>
  );
}
