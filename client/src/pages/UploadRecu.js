import React, { useState, useEffect } from 'react';
import { db, auth } from '../firebase';
import { doc, getDoc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft, ExternalLink, Zap, MessageCircle, Check, Loader2
} from 'lucide-react';
import './UploadRecu.css';

const ADMIN_PHONE = '0778073456';
const WAVE_LINK = 'https://pay.wave.com/m/M_ci_fAQd8MgriWne/c/ci/';
const API_BASE = (
  process.env.REACT_APP_API_URL || "https://mambo-livraison-service-web.onrender.com"
).replace(/\/+$/, '');

function extractCheckoutUrl(payload) {
  if (!payload || typeof payload !== "object") return null;
  const candidates = [
    payload.checkout_url,
    payload.checkoutUrl,
    payload.payment_url,
    payload.paymentUrl,
    payload.authorization_url,
    payload.url,
    payload.data?.checkout_url,
    payload.data?.checkoutUrl,
    payload.data?.payment_url,
    payload.data?.paymentUrl,
    payload.data?.authorization_url,
    payload.data?.url,
  ];
  const found = candidates.find((u) => typeof u === "string" && /^https?:\/\//i.test(u.trim()));
  return found ? found.trim() : null;
}

export default function UploadRecu() {
  const navigate = useNavigate();
  const [userData, setUserData] = useState(null);
  const [whatsappOpened, setWhatsappOpened] = useState(false);
  const [paymentMode, setPaymentMode] = useState('saspay'); // 'saspay' | 'wave'
  const [amount, setAmount] = useState('');
  const [isPaying, setIsPaying] = useState(false);
  const [message, setMessage] = useState(null);
  const [pendingRechargeId, setPendingRechargeId] = useState(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) return navigate('/acces');
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) setUserData({ id: user.uid, ...snap.data() });
    });
    return unsub;
  }, [navigate]);

  // Écoute crédit automatique après SasPay
  useEffect(() => {
    if (!pendingRechargeId) return;
    const unsub = onSnapshot(doc(db, 'recharges_solde', pendingRechargeId), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      if (d.status === 'credite' || d.paymentStatus === 'payment_validated') {
        setIsPaying(false);
        setMessage({
          type: 'success',
          text: `✅ ${Number(d.montant || 0).toLocaleString()} F crédités sur votre solde !`,
        });
        setAmount('');
        setPendingRechargeId(null);
      }
    });
    return () => unsub();
  }, [pendingRechargeId]);

  const openWhatsApp = () => {
    const userIdentifier = userData
      ? `\n(Livreur: ${userData.nomComplet || userData.nom || 'Inconnu'} | Tél: ${userData.telephone || 'Non renseigné'} | UID: ${userData.id})`
      : '';

    const text = `Bonjour Assistance MAMBO,\nJe prépare mon rechargement de solde via Wave.${userIdentifier}\n\nVoici le reçu de ma transaction pour le contrôle et le crédit immédiat de mon solde.`;

    window.open(`https://wa.me/225${ADMIN_PHONE}?text=${encodeURIComponent(text)}`, '_blank');
    setWhatsappOpened(true);
  };

  const handleWavePay = () => {
    window.open(WAVE_LINK, '_blank');
  };

  const handleSasPay = async () => {
    const montant = parseInt(String(amount).replace(/[^0-9]/g, ''), 10);
    if (!montant || montant <= 0) {
      setMessage({ type: 'error', text: 'Indiquez un montant valide.' });
      return;
    }
    if (!auth.currentUser || !userData) {
      setMessage({ type: 'error', text: 'Session expirée. Reconnectez-vous.' });
      return;
    }

    const phone = userData.telephone || userData.phone || auth.currentUser.phoneNumber || '';
    if (!phone) {
      setMessage({ type: 'error', text: 'Numéro de téléphone manquant dans votre profil.' });
      return;
    }

    setIsPaying(true);
    setMessage({ type: 'loading', text: 'Création du paiement SasPay…' });

    try {
      const rechargeId = `RCH_${userData.id.slice(0, 8)}_${Date.now()}`;
      await setDoc(doc(db, 'recharges_solde', rechargeId), {
        userId: userData.id,
        userName: userData.nomComplet || userData.nom || 'Livreur',
        montant,
        status: 'pending_saspay',
        paymentMethod: 'saspay_api',
        createdAt: serverTimestamp(),
      });

      const token = await auth.currentUser.getIdToken();
      const res = await fetch(`${API_BASE}/api/payments/saspay/init`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: montant,
          phone: String(phone).replace(/\s/g, ''),
          customerName: userData.nomComplet || userData.nom || 'Livreur Mambo',
          orderId: rechargeId,
          purpose: 'recharge_solde',
          userId: userData.id,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(
          typeof data?.error === 'string'
            ? data.error
            : 'Impossible de générer le paiement SasPay.'
        );
      }

      const paymentUrl = extractCheckoutUrl(data);
      setPendingRechargeId(rechargeId);
      if (paymentUrl) {
        window.open(paymentUrl, '_blank', 'noopener,noreferrer');
      }

      setMessage({
        type: 'info',
        text: paymentUrl
          ? 'Lien SasPay ouvert. Finalisez le paiement — votre solde sera crédité automatiquement.'
          : 'Paiement SasPay initié. Votre solde sera crédité automatiquement dès confirmation.',
      });
    } catch (err) {
      console.error(err);
      setMessage({ type: 'error', text: err.message || 'Erreur SasPay.' });
      setIsPaying(false);
    }
  };

  return (
    <div className="ur-root">
      <button className="ur-back" onClick={() => navigate(-1)}>
        <ChevronLeft size={20} />
      </button>

      <div className="ur-card ur-animate-in">
        <div className="ur-badge"><Zap size={12} fill="currentColor" /> Rechargement Solde</div>
        <h1 className="ur-title">Rechargement</h1>
        <p className="ur-subtitle">
          {paymentMode === 'saspay'
            ? 'Payez via SasPay — crédit automatique de votre solde.'
            : 'Ouvrez WhatsApp puis effectuez votre paiement Wave et partagez le reçu.'}
        </p>

        {/* Sélecteur mode */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => setPaymentMode('saspay')}
            style={{
              flex: 1,
              padding: '10px 8px',
              borderRadius: 12,
              border: paymentMode === 'saspay' ? '2px solid #0284c7' : '1px solid #e2e8f0',
              background: paymentMode === 'saspay' ? '#e0f2fe' : '#f8fafc',
              color: paymentMode === 'saspay' ? '#0369a1' : '#64748b',
              fontWeight: 800,
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            SasPay (auto)
          </button>
          <button
            type="button"
            onClick={() => setPaymentMode('wave')}
            style={{
              flex: 1,
              padding: '10px 8px',
              borderRadius: 12,
              border: paymentMode === 'wave' ? '2px solid #0284c7' : '1px solid #e2e8f0',
              background: paymentMode === 'wave' ? '#e0f2fe' : '#f8fafc',
              color: paymentMode === 'wave' ? '#0369a1' : '#64748b',
              fontWeight: 800,
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            Wave (reçu)
          </button>
        </div>

        {message && (
          <div
            style={{
              padding: '10px 12px',
              marginBottom: 12,
              borderRadius: 12,
              fontSize: 12,
              fontWeight: 600,
              background:
                message.type === 'error'
                  ? '#fef2f2'
                  : message.type === 'success'
                    ? '#ecfdf5'
                    : '#f0f9ff',
              color:
                message.type === 'error'
                  ? '#b91c1c'
                  : message.type === 'success'
                    ? '#047857'
                    : '#0369a1',
            }}
          >
            {message.text}
          </div>
        )}

        {paymentMode === 'saspay' ? (
          <div className="ur-timeline">
            <div className="ur-time-item ur-time-active">
              <div className="ur-time-badge">1</div>
              <div className="ur-time-content">
                <h3>1. Montant à recharger</h3>
                <p>Indiquez le montant en FCFA à créditer sur votre solde.</p>
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="Ex: 5000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))}
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: '1px solid #e2e8f0',
                    fontSize: 16,
                    fontWeight: 700,
                    marginTop: 8,
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div className={`ur-time-item ${amount ? 'ur-time-active' : 'ur-time-locked'}`}>
              <div className="ur-time-badge">2</div>
              <div className="ur-time-content">
                <h3>2. Payer avec SasPay</h3>
                <p>Validation automatique — pas besoin d&apos;envoyer de reçu.</p>
                <button
                  className="ur-wave-btn-timeline"
                  onClick={handleSasPay}
                  disabled={isPaying || !amount}
                  style={{ opacity: isPaying || !amount ? 0.6 : 1 }}
                >
                  {isPaying ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Ouverture…
                    </>
                  ) : (
                    <>
                      <ExternalLink size={14} /> Payer {amount ? `${Number(amount).toLocaleString()} F` : ''} via SasPay
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="ur-timeline">
            <div className={`ur-time-item ${whatsappOpened ? 'ur-time-done' : 'ur-time-active'}`}>
              <div className="ur-time-badge">
                {whatsappOpened ? <Check size={14} /> : 1}
              </div>
              <div className="ur-time-content">
                <h3>1. Préparer WhatsApp</h3>
                <p>Ouvrez la discussion avec l&apos;assistance pour recevoir le reçu.</p>
                <button
                  className="ur-inline-btn ur-btn-wa"
                  onClick={openWhatsApp}
                >
                  <MessageCircle size={14} /> Ouvrir la discussion WhatsApp
                </button>
              </div>
            </div>

            <div className={`ur-time-item ${!whatsappOpened ? 'ur-time-locked' : 'ur-time-active'}`}>
              <div className="ur-time-badge">2</div>
              <div className="ur-time-content">
                <h3>2. Payer et Transmettre</h3>
                <p>Payez sur Wave puis partagez directement le reçu complet dans la discussion.</p>
                <button
                  className="ur-wave-btn-timeline"
                  onClick={handleWavePay}
                  disabled={!whatsappOpened}
                >
                  <ExternalLink size={14} /> Ouvrir Wave & Payer
                </button>
              </div>
            </div>
          </div>
        )}

        <p className="ur-footer-notice">
          {paymentMode === 'saspay'
            ? 'SasPay crédite votre solde automatiquement dès confirmation du paiement.'
            : 'Le contrôle du reçu complet depuis l\'interface Wave garantit le crédit automatique et rapide de votre solde.'}
        </p>
      </div>
    </div>
  );
}
