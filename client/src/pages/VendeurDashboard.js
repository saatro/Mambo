// ==========================================
// 1. IMPORTS ET CONFIGURATION (Partie 1/2)
// ==========================================
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth, db } from '../firebase';
import {
  doc, collection, query, where,
  onSnapshot, serverTimestamp, writeBatch, increment, addDoc
} from 'firebase/firestore';
import { uploadToCloudinary } from '../utils/cloudinary';
import { signOut } from 'firebase/auth';
import {
  Package, Plus, ShoppingBag, LogOut, Loader2, X,
  ChevronRight, User, Search, Coins, MessageSquare, ExternalLink,
  CreditCard, Clock, CheckCircle2, Truck, Calendar
} from 'lucide-react';
import { toast, ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

import CategorieDynamique, {
  getSubCategories,
  normalizeCategoryId,
} from '../components/CategorieDynamique';
import VendeurCommandeDetail from '../components/VendeurCommandeDetail';
import VendeurHeader from '../components/VendeurHeader';
import PhoneVerifyGate from '../components/PhoneVerifyGate';
import './VendeurDashboard.css';

// ── 🧪 LECTURE DES NUMÉROS DE TEST DEPUIS LE .ENV ────────────────────────
const getEnvTestBypassNumbers = () => {
  const envNumbers = process.env.REACT_APP_TEST_BYPASS_NUMBERS || process.env.TEST_BYPASS_NUMBERS || "";
  if (!envNumbers) {
    return [
      "0713265370", "0701020304", "0702179075", "0702030405",
      "0778073456", "0703040506", "0708340834", "0704050607",
      "0564028263", "0705060708", "0709080706", "0706070809"
    ];
  }
  return envNumbers.split(',').map(n => n.trim()).filter(Boolean);
};

const toLocalCiPhone = (raw) => {
  if (!raw) return "";
  let d = String(raw).replace(/\D/g, "");
  if (d.startsWith("225") && d.length >= 12) d = d.slice(3);
  if (d.length === 10 && d.startsWith("0")) return d;
  if (d.length === 9) return "0" + d;
  return d;
};

const isTestBypassPhone = (rawPhone) => {
  const local = toLocalCiPhone(rawPhone);
  const bypassList = getEnvTestBypassNumbers();
  return bypassList.includes(local);
};

// ── 🔒 Fonctions utilitaires pour masquer (hasher) nom et numéro ──────────
const hashPhoneNumber = (phone) => {
  if (!phone) return 'Non renseigné';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return 'Non renseigné';
  const local = digits.startsWith('225') && digits.length >= 12 ? digits.slice(3) : digits;
  if (local.length <= 4) return '••••';
  return `${local.slice(0, 2)} •••• ${local.slice(-2)}`;
};

const hashPersonName = (fullName) => {
  if (!fullName) return 'Client Mambo';
  const clean = String(fullName).trim().replace(/\s+/g, ' ');
  if (!clean) return 'Client Mambo';
  const parts = clean.split(' ');
  return parts
    .map((part, idx) => {
      if (part.length <= 1) return part.toUpperCase();
      if (idx === 0) {
        return part.slice(0, 2).toUpperCase() + '•'.repeat(Math.max(2, part.length - 2));
      }
      return part.charAt(0).toUpperCase() + '•'.repeat(Math.max(2, part.length - 1));
    })
    .join(' ');
};

// ── Traduction propre des statuts de commande ──────────────────────────────────
const formatOrderStatus = (rawStatus) => {
  const s = String(rawStatus || '').toLowerCase();
  const map = {
    en_attente_paiement: { label: 'Attente paiement', variant: 'warning' },
    pending: { label: 'En attente', variant: 'warning' },
    attente: { label: 'En attente', variant: 'warning' },
    paye: { label: 'Payée', variant: 'info' },
    paye_ia_valide: { label: 'Paiement validé', variant: 'info' },
    attente_livreur: { label: 'Recherche livreur', variant: 'warning' },
    en_attente_livreur: { label: 'Recherche livreur', variant: 'warning' },
    en_attente_coursier: { label: 'Recherche coursier', variant: 'warning' },
    en_attente_commission: { label: 'Attente commission', variant: 'warning' },
    preparation: { label: 'En préparation', variant: 'info' },
    en_preparation: { label: 'En préparation', variant: 'info' },
    ready_for_pickup: { label: 'Prête au retrait', variant: 'info' },
    accepted: { label: 'Livreur assigné', variant: 'info' },
    in_transit: { label: 'En cours de livraison', variant: 'info' },
    arrived_at_client: { label: 'Livreur arrivé', variant: 'info' },
    delivered: { label: 'Livrée', variant: 'success' },
    completed: { label: 'Terminée', variant: 'success' },
    livre: { label: 'Livrée', variant: 'success' },
    cancelled: { label: 'Annulée', variant: 'danger' },
    annule: { label: 'Annulée', variant: 'danger' },
  };
  return map[s] || { label: s.replace(/_/g, ' ') || 'En cours', variant: 'info' };
};

// ── Constantes ─────────────────────────────────────────────────────────────────
const DEFAULT_LOGO    = 'https://ui-avatars.com/api/?name=Boutique&background=6d28d9&color=fff';
const DEFAULT_PRODUCT = 'https://placehold.jp/24/6d28d9/ffffff/200x200.png?text=Aperçu';
const ADMIN_PHONE     = process.env.REACT_APP_ADMIN_PHONE;
const WAVE_LINK       = 'https://pay.wave.com/m/M_ci_fAQd8MgriWne/c/ci/';

const styles = {
  bottomNav: {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    height: '64px',
    backgroundColor: '#ffffff',
    borderTop: '1px solid #e2e8f0',
    display: 'flex',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingBottom: 'env(safe-area-inset-bottom)',
    boxShadow: '0 -4px 20px rgba(15, 23, 42, 0.05)',
    zIndex: 999,
  },
  navButton: {
    background: 'transparent',
    border: 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    height: '100%',
    color: '#94a3b8',
    cursor: 'pointer',
    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
    gap: '4px',
  },
  activeNavButton: {
    color: '#6d28d9',
    transform: 'translateY(-1px)',
  },
  navLabel: {
    fontSize: '10px',
    fontWeight: '700',
    letterSpacing: '0.02em',
  },
};

const FormField = ({ label, children }) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display:'block', fontSize:10, fontWeight:700, color:'#64748b', marginBottom:6, textTransform:'uppercase', letterSpacing:'0.03em' }}>{label}</label>
    {React.cloneElement(children, {
      className: `m-input ${children.props.className || ''}`,
      style: {
        width: '100%',
        padding: '12px',
        borderRadius: 12,
        border: '1px solid #e2e8f0',
        background: '#f8fafc',
        color: '#0f172a',
        fontSize: '14px',
        fontWeight: '500',
        outline: 'none',
        transition: 'all 0.2s ease',
        ...children.props.style
      },
    })}
  </div>
);

export default function VendeurDashboard() {
  return <VendeurDashboardContent />;
}

// ==========================================
// 2. COMPOSANTS ET VUES DU DASHBOARD (Partie 2/2)
// ==========================================
function VendeurDashboardContent() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('stock');
  const [userProfile, setUserProfile] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [completedOrders, setCompletedOrders] = useState([]);
  const [stats, setStats] = useState({ totalProduits: 0, totalVentes: 0, chiffreAffaires: 0 });
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showRechargeModal, setShowRechargeModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);

  useEffect(() => {
    let unsubU = () => {};
    let unsubP = () => {};
    let unsubO = () => {};
    let unsubC = () => {};

    const unsubAuth = auth.onAuthStateChanged((user) => {
      if (!user) {
        navigate('/vendeur-login');
        return;
      }
      const vId = user.uid;

      unsubU = onSnapshot(doc(db, 'users', vId), (uSnap) => {
        if (uSnap.exists()) {
          const uData = uSnap.data();
          setUserProfile({
            id: vId,
            ...uData,
            nomBoutique:  uData?.nomBoutique || uData?.enseigne || uData?.nomComplet,
            logo:         uData?.photoURL    || uData?.logo    || DEFAULT_LOGO,
            telephone:    uData?.telephone   || '',
            jetons:       uData?.jetons      || 0,
            categorie:    uData?.categorie   || 'boutique',
          });
        }
      }, (error) => {
        console.error("Erreur écoute profil vendeur :", error);
      });

      unsubP = onSnapshot(
        query(collection(db, 'products'), where('vendorId', '==', vId)),
        snap => {
          const prods = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          setProducts(prods);
          setStats(s => ({ ...s, totalProduits: prods.length }));
          setLoading(false);
        }
      );

      unsubO = onSnapshot(
        query(collection(db, 'orders'), where('vendorId', '==', vId)),
        async (snap) => {
          const actives = [];
          for (const d of snap.docs) {
            const order = { id: d.id, ...d.data() };
            if (['delivered', 'completed', 'livre'].includes((order.status || '').toLowerCase())) {
              try {
                const batch = writeBatch(db);
                batch.set(doc(db, 'orders_completed', order.id), { ...order, status: 'completed', archivedAt: serverTimestamp() });
                batch.delete(doc(db, 'orders', order.id));
                await batch.commit();
              } catch (e) {
                console.warn("Échec archivage :", e);
              }
            } else {
              actives.push(order);
            }
          }
          setOrders(actives.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
        }
      );

      unsubC = onSnapshot(
        query(collection(db, 'orders_completed'), where('vendorId', '==', vId)),
        snap => {
          const done = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          setCompletedOrders(done);
          setStats(s => ({
            ...s,
            totalVentes:     done.length,
            chiffreAffaires: done.reduce((a, o) => a + Number(o.amount || o.total || 0), 0),
          }));
        }
      );
    });

    return () => {
      unsubAuth();
      unsubU();
      unsubP();
      unsubO();
      unsubC();
    };
  }, [navigate]);

  const pendingCount = useMemo(() =>
    orders.filter(o =>
      [
        'paye',
        'paye_ia_valide',
        'attente_livreur',
        'en_attente_livreur',
        'en_attente_coursier',
        'en_attente_commission',
        'preparation',
        'attente'
      ].includes((o.status || '').toLowerCase())
    ).length,
  [orders]);

  if (loading) return <div className="m-loader"><Loader2 className="animate-spin" size={42} color="#6d28d9"/></div>;

  const userPhone = userProfile?.telephone || userProfile?.phone || userProfile?.telephoneE164;
  const isBypassedUser = isTestBypassPhone(userPhone);

  return (
    <div className="m-dashboard">
      <ToastContainer theme="dark" position="top-center" autoClose={3000}/>

      {!isBypassedUser && <PhoneVerifyGate userData={userProfile} />}

      <VendeurHeader
        user={userProfile}
        pendingCount={pendingCount}
        onProfileClick={() => setActiveTab('profil')}
        onBellClick={() => setActiveTab('ventes')}
        onOpenRecharge={() => setShowRechargeModal(true)}
      />

      <main className="m-main-content">
        {selectedOrderId ? (
          <VendeurCommandeDetail orderId={selectedOrderId} onBack={() => setSelectedOrderId(null)}/>
        ) : (
          <>
            {activeTab === 'stock' && (
              <div className="fade-in">
                <div className="m-search-container" style={{ padding:'16px', display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <div className="m-search-bar" style={{ flex: 1 }}>
                    <Search size={18} color="#94a3b8"/>
                    <input placeholder="Article / Bien / Véhicule…" onChange={e => setSearchTerm(e.target.value)}/>
                  </div>
                  <button
                    className="m-add-fab"
                    onClick={() => {
                      if (products.length >= 5 && (userProfile?.jetons || 0) < 100) {
                        toast.error("Limite de 5 articles gratuits atteinte. Rechargez votre compte jetons (100 F requis).");
                        setShowRechargeModal(true);
                        return;
                      }
                      setEditingProduct(null);
                      setShowModal(true);
                    }}
                  >
                    <Plus size={24}/>
                  </button>
                </div>

                <div className="m-product-grid">
                  {products.filter(p => p.nom?.toLowerCase().includes(searchTerm.toLowerCase())).map(p => {
                    const isResOnly = Boolean(p.surReservation || p.reservationOnly);
                    const groupDate = p.dateLivraisonGroupee || p.groupDeliveryDate || "";
                    const groupDest = p.destinationGroupee || p.groupDestination || "";

                    return (
                      <div key={p.id} className="m-product-card" onClick={() => { setEditingProduct(p); setShowModal(true); }}>
                        <div className="m-card-img-wrapper" style={{ position: 'relative' }}>
                          <img src={p.images?.[0] || p.image || DEFAULT_PRODUCT} alt={p.nom} onError={(e) => { e.target.src = DEFAULT_PRODUCT; }} />
                          {isResOnly && (
                            <span style={{
                              position: 'absolute',
                              top: 6,
                              left: 6,
                              background: '#fef3c7',
                              color: '#92400e',
                              border: '1px solid #f59e0b',
                              fontSize: '9px',
                              fontWeight: '800',
                              padding: '2px 6px',
                              borderRadius: '6px'
                            }}>
                              Sur réservation
                            </span>
                          )}
                          {p.type === 'immobilier' ? (
                            <span style={{ position: 'absolute', bottom: 6, right: 6, background: 'rgba(15, 23, 42, 0.75)', color: '#fff', fontSize: '9px', fontWeight: '800', padding: '2px 6px', borderRadius: '6px' }}>
                              {p.pieces ? `${p.pieces} p.` : ''} {p.superficie ? `/ ${p.superficie}` : ''}
                            </span>
                          ) : p.type === 'vehicule' ? (
                            <span style={{ position: 'absolute', bottom: 6, right: 6, background: 'rgba(15, 23, 42, 0.75)', color: '#fff', fontSize: '9px', fontWeight: '800', padding: '2px 6px', borderRadius: '6px' }}>
                              {p.annee || ''} {p.kilometrage ? `• ${p.kilometrage}` : ''}
                            </span>
                          ) : (p.valeurUnite || p.unite) && (
                            <span style={{ position: 'absolute', bottom: 6, right: 6, background: 'rgba(15, 23, 42, 0.75)', color: '#fff', fontSize: '9px', fontWeight: '800', padding: '2px 6px', borderRadius: '6px' }}>
                              {p.valeurUnite ? `${p.valeurUnite} ` : ''}/{p.unite || 'pièce'}
                            </span>
                          )}
                        </div>
                        <div className="m-p-info">
                          <h4>{p.nom}</h4>
                          {(groupDate || groupDest) && (
                            <div style={{
                              fontSize: '10px',
                              color: '#0369a1',
                              background: '#f0f9ff',
                              border: '1px solid #bae6fd',
                              borderRadius: '6px',
                              padding: '3px 6px',
                              marginBottom: '6px',
                              fontWeight: 700,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 2
                            }}>
                              {groupDate && <span>📅 {groupDate}</span>}
                              {groupDest && <span>📍 {groupDest}</span>}
                            </div>
                          )}
                          <div className="m-p-footer">
                            <div>
                              <strong style={{ fontSize: '13px', color: '#6d28d9' }}>{Number(p.prix || 0).toLocaleString()} F</strong>
                              <span style={{ fontSize: '10px', color: '#64748b', display: 'block' }}>
                                {p.type === 'immobilier' ? (p.categorie || 'Immobilier') : p.type === 'vehicule' ? (p.marque || 'Véhicule') : (p.valeurUnite ? `${p.valeurUnite} / ${p.unite || 'pièce'}` : (p.unite || 'pièce'))}
                              </span>
                            </div>
                            <ChevronRight size={16} className="m-chevron-icon"/>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'ventes' && (
              <OrdersView
                orders={orders}
                completedOrders={completedOrders}
                onOrderClick={setSelectedOrderId}
              />
            )}

            {activeTab === 'messagerie' && (
              <VendorMessagingView user={userProfile} />
            )}

            {activeTab === 'profil' && (
              <ProfileView
                user={userProfile}
                stats={stats}
                onOpenRecharge={() => setShowRechargeModal(true)}
              />
            )}
          </>
        )}
      </main>

      <nav style={styles.bottomNav}>
        <button
          style={{ ...styles.navButton, ...(activeTab === 'stock' ? styles.activeNavButton : {}) }}
          onClick={() => setActiveTab('stock')}
        >
          <Package size={22} strokeWidth={activeTab === 'stock' ? 2.5 : 1.8} />
          <span style={styles.navLabel}>Articles</span>
        </button>

        <button
          style={{ ...styles.navButton, ...(activeTab === 'ventes' ? styles.activeNavButton : {}) }}
          onClick={() => setActiveTab('ventes')}
        >
          <ShoppingBag size={22} strokeWidth={activeTab === 'ventes' ? 2.5 : 1.8} />
          <span style={styles.navLabel}>Ventes</span>
        </button>

        <button
          style={{ ...styles.navButton, ...(activeTab === 'messagerie' ? styles.activeNavButton : {}) }}
          onClick={() => setActiveTab('messagerie')}
        >
          <MessageSquare size={22} strokeWidth={activeTab === 'messagerie' ? 2.5 : 1.8} />
          <span style={styles.navLabel}>Messagerie</span>
        </button>

        <button
          style={{ ...styles.navButton, ...(activeTab === 'profil' ? styles.activeNavButton : {}) }}
          onClick={() => setActiveTab('profil')}
        >
          <User size={22} strokeWidth={activeTab === 'profil' ? 2.5 : 1.8} />
          <span style={styles.navLabel}>Profil</span>
        </button>
      </nav>

      {showModal && (
        <ProductModal
          user={userProfile}
          product={editingProduct}
          productCount={products.length}
          onClose={() => setShowModal(false)}
          onRequireRecharge={() => setShowRechargeModal(true)}
        />
      )}

      {showRechargeModal && (
        <RechargeModal
          user={userProfile}
          onClose={() => setShowRechargeModal(false)}
        />
      )}
    </div>
  );
}

// ── Messagerie Vendeur ────────────────────────────────────────────────────────
function VendorMessagingView({ user }) {
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loadingMsg, setLoadingMsg] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    const q = query(collection(db, 'inAppMessages'), where('receiverId', '==', user.id));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setMessages(msgs.sort((a, b) => (b.timestamp?.seconds || b.createdAt?.seconds || 0) - (a.timestamp?.seconds || a.createdAt?.seconds || 0)));
      setLoadingMsg(false);
    }, (error) => {
      console.error("Erreur écoute messages vendeur :", error);
      setLoadingMsg(false);
    });

    return () => unsubscribe();
  }, [user]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim() || !user?.id) return;

    try {
      await addDoc(collection(db, 'inAppMessages'), {
        senderId: user.id,
        receiverId: 'support',
        vendorId: user.id,
        text: newMessage,
        timestamp: serverTimestamp(),
        read: false,
      });
      setNewMessage('');
    } catch (error) {
      console.error("Erreur lors de l'envoi du message :", error);
      toast.error("Erreur lors de l'envoi du message.");
    }
  };

  const handleCoursierPaymentQuery = () => {
    const hashedPhone = hashPhoneNumber(user?.telephone);
    const hashedName = hashPersonName(user?.nomBoutique || 'Boutique');
    const text = `Bonjour Assistance Mambo,\nJe souhaite confirmer le paiement de ma commission de coursier.\n(Vendeur: ${hashedName} | Tél: ${hashedPhone})\n\nVoici mon reçu complet Wave pour vérification.`;
    window.open(`https://wa.me/225${ADMIN_PHONE}?text=${encodeURIComponent(text)}`, '_blank');
  };

  return (
    <div className="fade-in" style={{ padding: '16px', maxWidth: 600, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ background: '#ffffff', borderRadius: 16, padding: 16, border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.02)' }}>
        <h3 style={{ fontSize: 16, fontWeight: 800, color: '#0f172a', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
          <MessageSquare size={18} color="#6d28d9" /> Messagerie & Commissions Coursier
        </h3>
        <p style={{ fontSize: 12, color: '#64748b', lineHeight: 1.4, marginBottom: 14 }}>
          Retrouvez ici les messages échangés avec les clients et l'assistance. Vous pouvez également valider et transmettre directement votre reçu Wave pour le paiement de la commission du coursier.
        </p>
        <button
          onClick={handleCoursierPaymentQuery}
          style={{
            width: '100%',
            padding: '12px',
            background: '#25D366',
            color: '#fff',
            border: 'none',
            borderRadius: 12,
            fontWeight: 700,
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            cursor: 'pointer'
          }}
        >
          <ExternalLink size={16} /> Confirmer commission coursier (WhatsApp Wave)
        </button>
      </div>

      <div style={{ background: '#ffffff', borderRadius: 16, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', height: '400px', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,0.02)' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid #f1f5f9', background: '#f8fafc' }}>
          <h4 style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', margin: 0 }}>Boîte de réception des messages</h4>
        </div>

        <div style={{ flex: 1, padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {loadingMsg ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#94a3b8' }}>Chargement des messages...</div>
          ) : messages.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b', margin: 'auto' }}>
              <MessageSquare size={36} color="#cbd5e1" style={{ marginBottom: 10 }} />
              <p style={{ fontSize: 13, fontWeight: 600, margin: 0 }}>Aucun message pour le moment</p>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>Les notifications et messages de vos clients apparaîtront ici.</span>
            </div>
          ) : (
            messages.map(msg => {
              const isMe = msg.senderId === user?.id;
              return (
                <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', alignItems: isMe ? 'flex-end' : 'flex-start' }}>
                  <div style={{
                    maxWidth: '80%',
                    padding: '10px 14px',
                    borderRadius: 12,
                    fontSize: 13,
                    background: isMe ? '#6d28d9' : '#f1f5f9',
                    color: isMe ? '#fff' : '#0f172a',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                  }}>
                    <p style={{ margin: 0, lineHeight: 1.4 }}>{msg.text}</p>
                  </div>
                  <span style={{ fontSize: 10, color: '#94a3b8', marginTop: 4, padding: '0 4px' }}>
                    {msg.timestamp?.toDate ? new Date(msg.timestamp.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Récemment'}
                  </span>
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSendMessage} style={{ display: 'flex', padding: 12, borderTop: '1px solid #f1f5f9', background: '#fff', gap: 8 }}>
          <input
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="Écrire un message..."
            style={{
              flex: 1,
              padding: '10px 14px',
              borderRadius: 10,
              border: '1px solid #e2e8f0',
              fontSize: 13,
              outline: 'none',
              background: '#f8fafc'
            }}
          />
          <button
            type="submit"
            style={{
              background: '#6d28d9',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              padding: '0 16px',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            Envoyer
          </button>
        </form>
      </div>
    </div>
  );
}

// ── Modal de Rechargement ──────────────────────────────────────────────────────
function RechargeModal({ user, onClose }) {
  const [whatsappOpened, setWhatsappOpened] = useState(false);
  const [showWaveFallback, setShowWaveFallback] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const API_BASE = process.env.REACT_APP_API_URL || "https://mambo-livraison-service-web.onrender.com";

  const handleGeniusPay = async () => {
    if (!user?.id) {
      toast.error("Utilisateur non identifié.");
      return;
    }

    setIsLoading(true);
    try {
      const token = await auth.currentUser.getIdToken();

      const res = await fetch(`${API_BASE}/api/payment/geniuspay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: 500,
          customerPhone: String(user.telephone || "").replace(/\s/g, ""),
          customerName: user.nomBoutique || user.nomComplet || "Vendeur",
          orderId: `RECHARGE_${user.id}_${Date.now()}`,
          paymentType: "recharge_jetons",
          userId: user.id,
        }),
      });

      const textResponse = await res.text();
      let data;
      try {
        data = JSON.parse(textResponse);
      } catch (parseError) {
        console.error("Réponse non-JSON du serveur :", textResponse.substring(0, 200));
        throw new Error("Le serveur de paiement est en cours de démarrage. Veuillez patienter 30 secondes et réessayer.");
      }

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Impossible de générer le lien GeniusPay.");
      }

      if (data.paymentUrl) {
        const newWindow = window.open(data.paymentUrl, "_blank", "noopener,noreferrer");
        if (!newWindow || newWindow.closed || typeof newWindow.closed === 'undefined') {
          toast.warning("Veuillez autoriser les pop-ups pour être redirigé vers GeniusPay.");
        }
        toast.info("Lien GeniusPay ouvert. Finalisez le paiement pour recharger vos jetons.");
        onClose();
      } else {
        throw new Error("Lien de paiement introuvable.");
      }
    } catch (err) {
      console.error("Erreur GeniusPay:", err);
      toast.error(err?.message || "Erreur lors du paiement. Veuillez réessayer.");
    } finally {
      setIsLoading(false);
    }
  };

  const openWhatsApp = () => {
    const hashedPhone = hashPhoneNumber(user?.telephone);
    const hashedName = hashPersonName(user?.nomBoutique || user?.nomComplet || 'Inconnu');
    const userIdentifier = user
      ? `\n(Vendeur: ${hashedName} | Tél: ${hashedPhone} | UID: ${user.id.slice(0, 8)})`
      : '';

    const text = `Bonjour Assistance MAMBO,\nJe prépare mon rechargement de solde via Wave.${userIdentifier}\n\nVoici le reçu de ma transaction pour le contrôle et le crédit immédiat de mon solde.`;

    window.open(`https://wa.me/225${ADMIN_PHONE}?text=${encodeURIComponent(text)}`, '_blank');
    setWhatsappOpened(true);
  };

  const handleWavePay = () => {
    window.open(WAVE_LINK, '_blank');
  };

  return (
    <div className="m-modal-fs fade-in" style={{ zIndex: 1100, background: '#f8fafc', overflowY: 'auto', paddingBottom: 30 }}>
      <div className="m-modal-header" style={{ background: '#fff', borderBottom: '1px solid #e2e8f0', padding: '16px 20px' }}>
        <button type="button" onClick={onClose}><X size={24}/></button>
        <h3 style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>Rechargement de solde</h3>
        <div></div>
      </div>

      <div style={{ padding: 20, maxWidth: 500, margin: '0 auto' }}>
        <div style={{ background: '#fff', borderRadius: 16, padding: 20, border: '2px solid #6d28d9', boxShadow: '0 4px 12px rgba(109,40,217,0.1)', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#6d28d9', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CreditCard size={18} />
            </div>
            <h4 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a' }}>Paiement instantané (GeniusPay)</h4>
          </div>
          <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5, marginBottom: 16 }}>
            Payez par Wave, Orange Money, MTN, Moov ou carte bancaire. Vos jetons seront crédités automatiquement après confirmation.
          </p>
          <button
            onClick={handleGeniusPay}
            disabled={isLoading}
            style={{
              width: '100%',
              padding: '14px',
              background: isLoading ? '#cbd5e1' : '#6d28d9',
              color: '#fff',
              border: 'none',
              borderRadius: 12,
              fontWeight: 800,
              fontSize: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              cursor: isLoading ? 'not-allowed' : 'pointer'
            }}
          >
            {isLoading ? <Loader2 className="animate-spin" size={20} /> : <CreditCard size={20} />}
            {isLoading ? 'Traitement...' : 'Payer avec GeniusPay'}
          </button>
        </div>

        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <button
            onClick={() => setShowWaveFallback(!showWaveFallback)}
            style={{ background: 'none', border: 'none', color: '#64748b', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}
          >
            {showWaveFallback ? 'Masquer l\'alternative manuelle' : 'Problème avec GeniusPay ? Payer manuellement via Wave'}
          </button>
        </div>

        {showWaveFallback && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{
              background: '#fff',
              borderRadius: 16,
              padding: 16,
              border: whatsappOpened ? '1px solid #16a34a' : '2px solid #0284c7',
              boxShadow: '0 4px 12px rgba(0,0,0,0.03)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <div style={{
                  width: 24, height: 24, borderRadius: '50%', background: whatsappOpened ? '#16a34a' : '#0284c7',
                  color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700
                }}>
                  {whatsappOpened ? '✓' : '1'}
                </div>
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#0f172a' }}>Préparer WhatsApp</h4>
              </div>
              <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px 34px', lineHeight: 1.4 }}>
                Ouvrez la discussion avec l'assistance pour pouvoir y partager votre reçu Wave.
              </p>
              <div style={{ marginLeft: 34 }}>
                <button
                  onClick={openWhatsApp}
                  style={{
                    width: '100%',
                    padding: '12px',
                    background: '#25D366',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 10,
                    fontWeight: 700,
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: 'pointer'
                  }}
                >
                  <MessageSquare size={16} /> Ouvrir la discussion WhatsApp
                </button>
              </div>
            </div>

            <div style={{
              background: '#fff',
              borderRadius: 16,
              padding: 16,
              border: '1px solid #e2e8f0',
              opacity: whatsappOpened ? 1 : 0.6,
              boxShadow: '0 4px 12px rgba(0,0,0,0.03)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <div style={{
                  width: 24, height: 24, borderRadius: '50%', background: '#64748b',
                  color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700
                }}>
                  2
                </div>
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#0f172a' }}>Payer sur Wave & Transmettre</h4>
              </div>
              <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px 34px', lineHeight: 1.4 }}>
                Effectuez votre paiement sur Wave puis partagez directement le reçu complet dans la discussion.
              </p>
              <div style={{ marginLeft: 34 }}>
                <button
                  onClick={handleWavePay}
                  disabled={!whatsappOpened}
                  style={{
                    width: '100%',
                    padding: '12px',
                    background: whatsappOpened ? '#16a34a' : '#cbd5e1',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 10,
                    fontWeight: 700,
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: whatsappOpened ? 'pointer' : 'not-allowed'
                  }}
                >
                  <ExternalLink size={16} /> Ouvrir Wave & Payer
                </button>
              </div>
            </div>
          </div>
        )}

        <p style={{ fontSize: 11, color: '#64748b', textAlign: 'center', marginTop: 20, lineHeight: 1.5 }}>
          Le contrôle du reçu complet depuis l'interface Wave garantit le crédit automatique et rapide de votre solde.
        </p>
      </div>
    </div>
  );
}

// ── Modal Produit & Services ──────────────────────────────────────────────────
function ProductModal({ user, product, productCount, onClose, onRequireRecharge }) {
  const defaultCategory = normalizeCategoryId(user?.categorie || 'boutique');

  const [type, setType]       = useState(defaultCategory);
  const [loading, setLoading] = useState(false);
  const [images, setImages]   = useState([]);
  const [f, setF]             = useState({
    nom: '', prix: '', stock: '1', description: '', categorie: '', unite: 'pièce', valeurUnite: '1',
    pieces: '', superficie: '', localisationBien: '', annee: '', kilometrage: '', transmission: '',
    surReservation: false, delaiReservation: '', dateLivraisonGroupee: '', destinationGroupee: ''
  });

  const subCats = useMemo(() => getSubCategories(type), [type]);

  useEffect(() => {
    if (product) {
      const t = normalizeCategoryId(product.type || defaultCategory);
      setType(t);
      const existingImages = product.images || (product.image ? [product.image] : []);
      setImages(existingImages.map((url) =>
        typeof url === 'string' ? { preview: url, url } : url
      ));
      setF({
        ...product,
        categorie: product.categorie || getSubCategories(t)[0],
        unite: product.unite || 'pièce',
        valeurUnite: product.valeurUnite || '1',
        pieces: product.pieces || '',
        superficie: product.superficie || '',
        localisationBien: product.localisationBien || '',
        annee: product.annee || '',
        kilometrage: product.kilometrage || '',
        transmission: product.transmission || '',
        surReservation: Boolean(product.surReservation || product.reservationOnly),
        delaiReservation: product.delaiReservation || '',
        dateLivraisonGroupee: product.dateLivraisonGroupee || product.groupDeliveryDate || '',
        destinationGroupee: product.destinationGroupee || product.groupDestination || ''
      });
    } else {
      const cats = getSubCategories(defaultCategory);
      setType(defaultCategory);
      setImages([]);
      setF({
        nom: '', prix: '', stock: '1', description: '', categorie: cats[0], unite: 'pièce', valeurUnite: '1',
        pieces: '', superficie: '', localisationBien: '', annee: '', kilometrage: '', transmission: '',
        surReservation: false, delaiReservation: '', dateLivraisonGroupee: '', destinationGroupee: ''
      });
    }
  }, [product, defaultCategory]);

  const handleTypeChange = (val) => {
    const resolved = normalizeCategoryId(val);
    setType(resolved);
    const cats = getSubCategories(resolved);
    setF((prev) => ({ ...prev, categorie: cats[0] }));
  };

  const handleSave = async () => {
    if (!f.nom || !f.prix || images.length === 0) {
      toast.error('Nom, Prix et au moins une photo sont obligatoires');
      return;
    }

    const isNew = !product?.id;
    const requiresFee = isNew && productCount >= 5;

    if (requiresFee) {
      const currentJetons = user?.jetons || 0;
      if (currentJetons < 100) {
        toast.error("Solde de jetons insuffisant (100 jetons requis pour cet article supplémentaire).");
        onClose();
        onRequireRecharge();
        return;
      }
    }

    setLoading(true);

    try {
      const urls = [];
      for (let i = 0; i < images.length; i++) {
        const item = images[i];
        if (typeof item === 'string' && item.startsWith('http')) {
          urls.push(item);
          continue;
        }
        const fileTarget = (typeof item === 'object' && item !== null) ? (item.file || item.raw || item) : item;
        try {
          const secureUrl = await uploadToCloudinary(fileTarget);
          if (secureUrl) urls.push(secureUrl);
        } catch (uploadErr) {
          console.error("Échec upload image", uploadErr);
        }
      }

      if (urls.length === 0) {
        throw new Error("Impossible d'uploader les images.");
      }

      const reservationFlag = Boolean(f.surReservation);

      const baseData = {
        nom:                  f.nom || '',
        prix:                 Number(f.prix) || 0,
        stock:                f.stock || '1',
        valeurUnite:          f.valeurUnite || '1',
        unite:                f.unite || 'pièce',
        description:          f.description || '',
        categorie:            f.categorie || '',
        type,
        images:               urls,
        image:                urls[0] || DEFAULT_PRODUCT,
        vendorId:             user.id,
        vendeurId:            user.id,
        nomBoutique:          user?.nomBoutique || user?.enseigne || user?.nomComplet || '',
        surReservation:       reservationFlag,
        reservationOnly:      reservationFlag,
        delaiReservation:     reservationFlag ? (f.delaiReservation || 'Réservation requise') : '',
        dateLivraisonGroupee: f.dateLivraisonGroupee || '',
        destinationGroupee:   f.destinationGroupee || '',
        updatedAt:            serverTimestamp(),
        ...(type === 'immobilier' && {
          pieces: f.pieces || '',
          superficie: f.superficie || '',
          localisationBien: f.localisationBien || ''
        }),
        ...(type === 'vehicule' && {
          annee: f.annee || '',
          kilometrage: f.kilometrage || '',
          transmission: f.transmission || ''
        })
      };

      const batch = writeBatch(db);

      if (isNew) {
        const newDocRef = doc(collection(db, 'products'));
        batch.set(newDocRef, { ...baseData, createdAt: serverTimestamp() });

        if (requiresFee) {
          const userRef = doc(db, 'users', user.id);
          batch.update(userRef, { jetons: increment(-100) });
        }
      } else {
        const prodRef = doc(db, 'products', product.id);
        batch.update(prodRef, baseData);
      }

      await batch.commit();

      onClose();
      toast.success(requiresFee ? 'Article publié ! 100 jetons ont été déduits de votre compte.' : 'Article enregistré avec succès !');
    } catch (err) {
      toast.error(err.message || "Erreur lors de l'enregistrement");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="m-modal-fs fade-in">
      <div className="m-modal-header">
        <button type="button" onClick={onClose}><X size={24}/></button>
        <h3>{product ? 'Modifier' : 'Nouvel Article'} {productCount >= 5 && !product ? '(Facturé 100 jetons)' : ''}</h3>
        <button type="button" onClick={handleSave} className="m-save-btn" disabled={loading}>
          {loading ? <Loader2 className="animate-spin" size={20}/> : 'Publier'}
        </button>
      </div>

      <div className="m-modal-scroll-body" style={{ padding: 20, overflowY: 'auto', maxHeight: 'calc(100vh - 70px)' }}>
        <CategorieDynamique mode="selection" categorie={type} onSelect={handleTypeChange}/>
        <CategorieDynamique mode="photos-only" categorie={type} images={images} setImages={setImages}/>

        <div style={{ marginTop: 12 }}>
          <div
            style={{
              background: f.surReservation ? '#fffbeb' : '#f8fafc',
              border: f.surReservation ? '1.5px solid #f59e0b' : '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 12,
              marginBottom: 14,
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: 13,
                color: '#0f172a',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Calendar size={16} color="#d97706" />
                <span>Disponible seulement sous réservation</span>
              </span>
              <input
                type="checkbox"
                checked={Boolean(f.surReservation)}
                onChange={(e) =>
                  setF((prev) => ({
                    ...prev,
                    surReservation: e.target.checked,
                    delaiReservation: e.target.checked
                      ? prev.delaiReservation || "Réservation 24h à l'avance"
                      : '',
                  }))
                }
                style={{ width: 18, height: 18, accentColor: '#6d28d9', cursor: 'pointer' }}
              />
            </label>

            {f.surReservation && (
              <div style={{ marginTop: 10 }}>
                <FormField label="Délai / condition de réservation">
                  <input
                    type="text"
                    value={f.delaiReservation || ''}
                    onChange={(e) => setF({ ...f, delaiReservation: e.target.value })}
                    placeholder="Ex: Réservation 24h à l'avance, panier d'attiéké..."
                  />
                </FormField>
              </div>
            )}

            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <FormField label="Date livraison groupée">
                <input
                  type="date"
                  value={f.dateLivraisonGroupee || ''}
                  onChange={(e) => setF({ ...f, dateLivraisonGroupee: e.target.value })}
                />
              </FormField>
              <FormField label="Destination groupée (même zone)">
                <input
                  type="text"
                  value={f.destinationGroupee || ''}
                  onChange={(e) => setF({ ...f, destinationGroupee: e.target.value })}
                  placeholder="Ex: Cocody Angré, Yopougon..."
                />
              </FormField>
            </div>
          </div>

          {type === 'immobilier' ? (
            <FormField label="Titre du bien (Ex: Villa 4 pièces avec piscine) *">
              <input type="text" value={f.nom || ''} onChange={e => setF({ ...f, nom: e.target.value })} placeholder="Ex: Appartement meublé 2 pièces..." />
            </FormField>
          ) : type === 'vehicule' ? (
            <FormField label="Modèle et marque du véhicule *">
              <input type="text" value={f.nom || ''} onChange={e => setF({ ...f, nom: e.target.value })} placeholder="Ex: Toyota RAV4 2020..." />
            </FormField>
          ) : (
            <FormField label="Nom de l'article *">
              <input type="text" value={f.nom || ''} onChange={e => setF({ ...f, nom: e.target.value })} placeholder="Ex: Huile de palme, Riz local..." />
            </FormField>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <FormField label={type === 'immobilier' ? 'Loyer / Prix (F CFA) *' : type === 'vehicule' ? 'Prix de vente / Location *' : 'Prix (F CFA) *'}>
              <input type="number" value={f.prix || ''} onChange={e => setF({ ...f, prix: e.target.value })} placeholder="0" />
            </FormField>

            {type === 'immobilier' ? (
              <FormField label="Superficie (m²)">
                <input type="text" value={f.superficie || ''} onChange={e => setF({ ...f, superficie: e.target.value })} placeholder="Ex: 150 m²" />
              </FormField>
            ) : type === 'vehicule' ? (
              <FormField label="Année de fabrication">
                <input type="number" value={f.annee || ''} onChange={e => setF({ ...f, annee: e.target.value })} placeholder="Ex: 2021" />
              </FormField>
            ) : (
              <FormField label="Stock disponible">
                <input type="text" value={f.stock || ''} onChange={e => setF({ ...f, stock: e.target.value })} placeholder="1" />
              </FormField>
            )}
          </div>

          {type === 'immobilier' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <FormField label="Nombre de pièces">
                <input type="text" value={f.pieces || ''} onChange={e => setF({ ...f, pieces: e.target.value })} placeholder="Ex: 3 Pièces" />
              </FormField>
              <FormField label="Quartier / Localisation">
                <input type="text" value={f.localisationBien || ''} onChange={e => setF({ ...f, localisationBien: e.target.value })} placeholder="Ex: Cocody Riviera 2" />
              </FormField>
            </div>
          )}

          {type === 'vehicule' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <FormField label="Kilométrage">
                <input type="text" value={f.kilometrage || ''} onChange={e => setF({ ...f, kilometrage: e.target.value })} placeholder="Ex: 45 000 km" />
              </FormField>
              <FormField label="Transmission">
                <select value={f.transmission || 'Automatique'} onChange={e => setF({ ...f, transmission: e.target.value })}>
                  <option value="Automatique">Automatique</option>
                  <option value="Manuelle">Manuelle</option>
                </select>
              </FormField>
            </div>
          )}

          {type !== 'immobilier' && type !== 'vehicule' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <FormField label="Quantité / Contenance">
                <input
                  type="number"
                  step="any"
                  value={f.valeurUnite || ''}
                  onChange={e => setF({ ...f, valeurUnite: e.target.value })}
                  placeholder="Ex: 1, 5, 500..."
                />
              </FormField>
              <FormField label="Unité de mesure">
                <select value={f.unite || 'pièce'} onChange={e => setF({ ...f, unite: e.target.value })}>
                  <option value="pièce">Pièce</option>
                  <option value="kg">Kilogramme (kg)</option>
                  <option value="g">Gramme (g)</option>
                  <option value="litre">Litre (L)</option>
                  <option value="ml">Millilitre (ml)</option>
                  <option value="paquet">Paquet</option>
                  <option value="botte">Botte</option>
                  <option value="portion">Portion</option>
                </select>
              </FormField>
            </div>
          )}

          <FormField label="Catégorie *">
            <select value={f.categorie || ''} onChange={e => setF({ ...f, categorie: e.target.value })}>
              {subCats.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </FormField>

          <FormField label={type === 'immobilier' ? 'Description détaillée du bien' : type === 'vehicule' ? 'État et options du véhicule' : 'Description'}>
            <textarea rows={3} value={f.description || ''} onChange={e => setF({ ...f, description: e.target.value })} placeholder="Précisions sur l'article, commodités ou conditions..."/>
          </FormField>
        </div>
      </div>
    </div>
  );
}

// ── Vue des Commandes (Design soigné + Nom & Numéro masqués) ─────────────────
function OrdersView({ orders, completedOrders, onOrderClick }) {
  const [filter, setFilter] = useState('actives');
  const list = filter === 'actives' ? orders : completedOrders;

  return (
    <div className="m-orders-view fade-in">
      <div className="m-tabs-pills">
        <button className={filter === 'actives' ? 'active' : ''} onClick={() => setFilter('actives')}>
          <Clock size={14} /> En cours ({orders.length})
        </button>
        <button className={filter === 'terminees' ? 'active' : ''} onClick={() => setFilter('terminees')}>
          <CheckCircle2 size={14} /> Historique ({completedOrders.length})
        </button>
      </div>

      <div style={{ padding: '0 16px' }}>
        {list.length === 0 && (
          <div style={{
            textAlign: 'center',
            padding: '34px 20px',
            background: '#ffffff',
            borderRadius: 16,
            border: '1px dashed #cbd5e1',
            color: '#94a3b8',
            fontSize: 13,
            fontWeight: 700
          }}>
            <ShoppingBag size={32} color="#cbd5e1" style={{ marginBottom: 8 }} />
            <div>{filter === 'actives' ? 'Aucune commande en cours' : 'Aucune vente dans l\'historique'}</div>
          </div>
        )}

        {list.map(o => {
          const statusInfo = formatOrderStatus(o.status);
          const maskedClientName = hashPersonName(o.nom || o.clientName || 'Client');
          const rawClientPhone = o.telephoneClient || o.clientPhone || o.telephone || o.phone;
          const maskedClientPhone = rawClientPhone ? hashPhoneNumber(rawClientPhone) : null;

          return (
            <div key={o.id} className="m-order-item-container">
              <div className="m-order-item" onClick={() => onOrderClick(o.id)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <div style={{
                      width: 42,
                      height: 42,
                      borderRadius: 12,
                      background: '#f3e8ff',
                      color: '#6d28d9',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      <Truck size={20} />
                    </div>
                    <div>
                      <h4 style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', margin: 0 }}>
                        {maskedClientName}
                      </h4>
                      {maskedClientPhone && (
                        <p style={{ fontSize: 11, color: '#475569', fontWeight: 600, margin: '2px 0 0' }}>
                          📱 {maskedClientPhone}
                        </p>
                      )}
                      <p style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace', margin: '3px 0 0' }}>
                        #{o.orderId || o.id.substring(0, 8).toUpperCase()}
                      </p>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>
                      {Number(o.amount || o.total || 0).toLocaleString()} F
                    </div>
                    <span className={`m-status-badge ${statusInfo.variant}`}>
                      {statusInfo.label}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Vue du Profil ────────────────────────────────────────────────────────────
function ProfileView({ user, stats, onOpenRecharge }) {
  const boutiqueNom = user?.nomBoutique || user?.enseigne || user?.nomComplet;
  const boutiqueLogo = user?.photoURL || user?.logo || DEFAULT_LOGO;

  return (
    <div className="m-profile-view fade-in" style={{ padding: 16 }}>
      <div className="m-profile-hero" style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
        <img
          src={boutiqueLogo}
          alt={boutiqueNom || "Boutique"}
          style={{ width: 80, height: 80, borderRadius: '20px', objectFit: 'cover', border: '1px solid #e2e8f0' }}
        />
        <div>
          {boutiqueNom && <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>{boutiqueNom}</h3>}
          {user?.telephone && (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b', fontWeight: 600 }}>
              📱 {hashPhoneNumber(user.telephone)}
            </p>
          )}
        </div>
      </div>

      <div style={{
        background: 'linear-gradient(135deg, #6d28d9 0%, #4c1d95 100%)',
        borderRadius: 16,
        padding: 20,
        color: '#fff',
        marginBottom: 20,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        boxShadow: '0 10px 20px rgba(109, 40, 217, 0.2)'
      }}>
        <div>
          <span style={{ fontSize: 13, opacity: 0.9, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Coins size={16} /> Solde de Jetons
          </span>
          <h2 style={{ fontSize: 21, margin: '6px 0 0', fontWeight: 800 }}>
            {Number(user?.jetons || 0).toLocaleString()} <span style={{ fontSize: 14, fontWeight: 400 }}>jetons</span>
          </h2>
        </div>

        <button
          onClick={onOpenRecharge}
          style={{
            background: '#ffffff',
            color: '#6d28d9',
            border: 'none',
            padding: '10px 13px',
            borderRadius: 10,
            fontWeight: 700,
            fontSize: 12,
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
          }}
        >
          Payer (Wave)
        </button>
      </div>

      <div className="m-stats-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 20 }}>
        <div className="stat-card" style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: 12, borderRadius: 12, textAlign: 'center' }}>
          <small style={{ fontSize: 10, color: '#64748b', fontWeight: 700 }}>CA</small>
          <strong style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{Number(stats.chiffreAffaires || 0).toLocaleString()} F</strong>
        </div>
        <div className="stat-card" style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: 12, borderRadius: 12, textAlign: 'center' }}>
          <small style={{ fontSize: 10, color: '#64748b', fontWeight: 700 }}>Ventes</small>
          <strong style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{stats.totalVentes || 0}</strong>
        </div>
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: 12, borderRadius: 12, textAlign: 'center' }}>
          <small style={{ fontSize: 10, color: '#64748b', fontWeight: 700 }}>Articles</small>
          <strong style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{stats.totalProduits || 0}</strong>
        </div>
      </div>

      <button className="m-btn-logout-large" onClick={() => signOut(auth)} style={{ width: '100%', padding: '12px', background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer' }}>
        <LogOut size={18}/> Déconnexion
      </button>
    </div>
  );
}