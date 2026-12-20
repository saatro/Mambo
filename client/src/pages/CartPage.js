import confetti from 'canvas-confetti';
import { onAuthStateChanged } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ArrowLeft,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
  ShieldAlert,
  Navigation,
  Loader2,
  Store,
  CreditCard,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { useCart } from '../Context/CartContext';
import { auth, db } from '../firebase';
import './CartPage.css';

import headerImg from '../assets/mon-header.jpg';
import qrCodeImg from '../assets/ton-qr-wave.png';

const API_BASE_URL = (
  process.env.REACT_APP_API_URL || 'https://mambo-livraison-service-web.onrender.com'
).replace(/\/+$/, '');

function hashOrMaskData(str) {
  if (!str) return '';
  const clean = String(str).trim();
  if (clean.length > 4) {
    return clean.slice(0, 3) + '****' + clean.slice(-2);
  }
  return '****';
}

const determineInitialStatus = (type, { payOnDelivery = false } = {}) => {
  if (payOnDelivery) return 'attente_livreur';
  return 'en_attente_paiement';
};

async function creerNotificationAutomatique(orderId, userId) {
  try {
    const body = `Votre commande ${orderId} a bien été enregistrée. Mambo vous informera de l'évolution de votre livraison.`;
    await addDoc(collection(db, 'inAppMessages'), {
      orderId,
      senderId: 'system_mambo',
      senderName: 'Mambo',
      receiverId: userId,
      title: 'Commande enregistrée',
      body,
      text: body,
      type: 'order_created',
      read: false,
      whatsappRelayed: false,
      timestamp: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error('Erreur notification automatique :', error);
  }
}

function extractCheckoutUrl(payload) {
  if (!payload || typeof payload !== 'object') return null;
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
  const found = candidates.find((u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim()));
  return found ? found.trim() : null;
}

export default function CartPage() {
  const navigate = useNavigate();
  const { cart, removeFromCart, clearCart } = useCart();

  const [isProcessing, setIsProcessing] = useState(false);
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [showWaveModal, setShowWaveModal] = useState(false);
  const [activeTab, setActiveTab] = useState('link');
  const [currentOrderDocIds, setCurrentOrderDocIds] = useState([]);

  // Choix du canal de paiement en ligne : 'saspay' ou 'wave'
  const [onlineProvider, setOnlineProvider] = useState('saspay');

  // Filtrage ou mode multi-boutique
  const [selectedVendorId, setSelectedVendorId] = useState('ALL');
  const [vendorsStatusMap, setVendorsStatusMap] = useState({});
  const [loadingVendors, setLoadingVendors] = useState(false);

  // Commandes déjà créées (réutilisées si le paiement échoue et que l'utilisateur réessaie)
  const pendingOrdersRef = useRef({ key: null, docIds: [], totalAmount: 0 });
  const payingItemsRef = useRef([]);

  // COD
  const [payOnDelivery, setPayOnDelivery] = useState(false);

  // Infos livraison & GPS Carte
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryName, setDeliveryName] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [userGps, setUserGps] = useState({ lat: null, lng: null });
  const [isLocating, setIsLocating] = useState(false);

  const vendorsInCart = useMemo(() => {
    const map = new Map();
    cart.forEach((item) => {
      const vId = item.vendorId || item.vendeurId || 'default';
      const vName = item.nomBoutique || 'Boutique Partenaire';
      if (!map.has(vId)) {
        map.set(vId, { id: vId, name: vName, items: [], total: 0 });
      }
      const vendorObj = map.get(vId);
      vendorObj.items.push(item);
      vendorObj.total += Number(item.prix || 0) * (item.quantity || 1);
    });
    return Array.from(map.values());
  }, [cart]);

  useEffect(() => {
    if (vendorsInCart.length === 0) {
      setVendorsStatusMap({});
      return;
    }

    let cancelled = false;
    setLoadingVendors(true);

    (async () => {
      const newStatusMap = {};
      for (const vendor of vendorsInCart) {
        if (vendor.id === 'default') {
          newStatusMap[vendor.id] = { isVerified: true, isActive: true, legalCertified: false };
          continue;
        }
        try {
          const snap = await getDoc(doc(db, 'users', vendor.id));
          if (snap.exists()) {
            const d = snap.data();
            newStatusMap[vendor.id] = {
              isVerified: d.isVerified === true,
              pendingAdminReview: d.pendingAdminReview === true,
              nomBoutique: d.nomBoutique || d.enseigne || vendor.name,
              categorie: d.categorie || '',
              isActive: d.isActive !== false,
              legalCertified: d.legalCertified === true,
            };
          } else {
            newStatusMap[vendor.id] = { isVerified: false, isActive: false, legalCertified: false };
          }
        } catch (e) {
          console.warn(`Erreur statut vendeur ${vendor.id}:`, e);
          newStatusMap[vendor.id] = { isVerified: false, isActive: false, legalCertified: false };
        }
      }
      if (!cancelled) {
        setVendorsStatusMap(newStatusMap);
        setLoadingVendors(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [vendorsInCart]);

  const filteredCart = useMemo(() => {
    if (selectedVendorId === 'ALL') return cart;
    return cart.filter((item) => {
      const vId = item.vendorId || item.vendeurId || 'default';
      return vId === selectedVendorId;
    });
  }, [cart, selectedVendorId]);

  const isAddressFilled = useMemo(() => deliveryAddress.trim().length > 0, [deliveryAddress]);

  const total = useMemo(() => {
    return filteredCart.reduce((acc, item) => acc + Number(item.prix || 0) * (item.quantity || 1), 0);
  }, [filteredCart]);

  const activeVendorsList = useMemo(() => {
    if (selectedVendorId === 'ALL') return vendorsInCart;
    return vendorsInCart.filter((v) => v.id === selectedVendorId);
  }, [vendorsInCart, selectedVendorId]);

  const allVendorsAllowed = useMemo(() => {
    if (loadingVendors || activeVendorsList.length === 0) return false;
    return activeVendorsList.every((v) => {
      const st = vendorsStatusMap[v.id];
      if (!st) return false;
      return st.isActive && (st.isVerified || st.legalCertified || st.pendingAdminReview);
    });
  }, [activeVendorsList, vendorsStatusMap, loadingVendors]);

  const forceCodOnly = useMemo(() => {
    if (loadingVendors || !allVendorsAllowed) return false;
    return activeVendorsList.some((v) => {
      const st = vendorsStatusMap[v.id];
      return !st?.legalCertified;
    });
  }, [activeVendorsList, vendorsStatusMap, loadingVendors, allVendorsAllowed]);

  useEffect(() => {
    if (forceCodOnly && !payOnDelivery) setPayOnDelivery(true);
  }, [forceCodOnly, payOnDelivery]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (!u) {
        setUserProfile(null);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'users', u.uid));
        if (snap.exists()) {
          const data = snap.data();
          setUserProfile(data);

          const resolvedClientName =
            data.nomComplet ||
            data.fullName ||
            data.name ||
            data.nom ||
            (data.prenom && data.nom ? `${data.prenom} ${data.nom}` : '');

          const resolvedClientPhone = data.telephone || data.phone || u.phoneNumber || '';
          const resolvedClientAddress = data.adresse || data.address || '';

          setDeliveryName(resolvedClientName);
          setDeliveryPhone(resolvedClientPhone);
          setDeliveryAddress(resolvedClientAddress);

          if (data.geoloc && data.geoloc.lat && data.geoloc.lng) {
            setUserGps({ lat: data.geoloc.lat, lng: data.geoloc.lng });
          }
        }
      } catch (e) {
        console.warn('Erreur chargement profil client :', e);
      }
    });
    return unsubscribe;
  }, []);

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      return toast.error("La géolocalisation n'est pas supportée par votre navigateur.");
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setIsLocating(false);
        toast.success('Position GPS enregistrée sur la carte !');
      },
      (err) => {
        setIsLocating(false);
        console.error('Erreur GPS:', err);
        toast.error('Impossible de récupérer votre position GPS actuelle.');
      },
      { enableHighAccuracy: true }
    );
  };

  const buildRecipientFields = () => {
    const profileName = userProfile?.nomComplet || userProfile?.fullName || userProfile?.name || '';
    const clientName = deliveryName.trim() || profileName || user?.displayName || 'Client Mambo';
    const clientPhone = deliveryPhone.trim() || userProfile?.telephone || userProfile?.phone || user?.phoneNumber || '';
    const address = deliveryAddress.trim();

    return {
      clientName,
      nomClient: clientName,
      clientPhone,
      telephoneClient: clientPhone,
      deliveryAddress: address,
      adresseLivraison: address,
      adresse: address,
    };
  };

  const removePaidItemsFromCart = (items) => {
    const itemsToRemove = Array.isArray(items) ? items : [];
    if (itemsToRemove.length >= cart.length && typeof clearCart === 'function') {
      clearCart();
      return;
    }
    itemsToRemove.forEach((it) => removeFromCart(it));
  };

  useEffect(() => {
    if (currentOrderDocIds.length === 0) return undefined;

    const paidIds = new Set();
    let done = false;
    const paidStatuses = [
      'en_attente_coursier',
      'paye',
      'paye_ia_valide',
      'paye_api_valide',
      'payment_validated',
    ];

    const unsubs = currentOrderDocIds.map((docId) => {
      return onSnapshot(doc(db, 'orders', docId), (docSnap) => {
        if (!docSnap.exists() || done) return;
        const orderData = docSnap.data();
        if (paidStatuses.includes(orderData.status) || orderData.paymentStatus === 'payment_validated') {
          paidIds.add(docId);
        }
        if (paidIds.size === currentOrderDocIds.length) {
          done = true;
          setIsProcessing(false);
          setShowWaveModal(false);
          if (typeof confetti === 'function') confetti({ particleCount: 150, spread: 70 });
          removePaidItemsFromCart(payingItemsRef.current);
          payingItemsRef.current = [];
          pendingOrdersRef.current = { key: null, docIds: [], totalAmount: 0 };
          toast.success('Paiement validé ! Vos commandes ont été transmises aux vendeurs.');
          navigate('/client-home');
        }
      });
    });

    return () => unsubs.forEach((unsub) => unsub());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrderDocIds, navigate]);

  const ensureDeliveryInfo = () => {
    if (!deliveryAddress.trim()) {
      toast.error('Veuillez indiquer votre adresse de livraison.');
      return false;
    }
    if (!deliveryPhone.trim()) {
      toast.error('Veuillez indiquer un numéro de téléphone.');
      return false;
    }
    return true;
  };

  const ensureVendorVerified = () => {
    if (!allVendorsAllowed) {
      toast.error('Une ou plusieurs boutiques sélectionnées ne sont pas valides.');
      return false;
    }
    return true;
  };

  const createPendingOrders = async (methodLabel = 'wave_receipt') => {
    const recipient = buildRecipientFields();
    const createdDocIds = [];
    const multiGroupId = `MULTI-${Math.random().toString(36).toUpperCase().substring(2, 8)}`;
    let totalAmount = 0;

    for (const vendorGroup of activeVendorsList) {
      const orderRef = `MG-${Math.random().toString(36).toUpperCase().substring(2, 8)}`;
      const isSupermarket = vendorGroup.items.some(
        (i) =>
          (i.type || '').toLowerCase() === 'supermarche' ||
          (i.categorie || '').toLowerCase().includes('supermarche')
      );
      const orderType = isSupermarket ? 'supermarche' : 'boutique';
      totalAmount += Number(vendorGroup.total) || 0;

      const orderData = {
        orderId: orderRef,
        groupId: activeVendorsList.length > 1 ? multiGroupId : null,
        amount: vendorGroup.total,
        status: determineInitialStatus(orderType, { payOnDelivery: false }),
        paymentStatus: methodLabel === 'saspay' ? 'pending_saspay' : 'pending_wave',
        paymentMethod: methodLabel,
        userId: user.uid,
        clientId: user.uid,
        createdAt: serverTimestamp(),
        items: vendorGroup.items,
        type: orderType,
        vendorIds: [vendorGroup.id],
        vendorId: vendorGroup.id,
        vendeurId: vendorGroup.id,
        nomBoutique: vendorGroup.name,
        vendorVerifiedAtOrder: true,
        pickupLocation: { address: vendorGroup.name },
        dropoffLocation: {
          address: recipient.deliveryAddress,
          lat: userGps.lat,
          lng: userGps.lng,
        },
        ...recipient,
      };

      const docRef = await addDoc(collection(db, 'orders'), orderData);
      createdDocIds.push(docRef.id);
      await creerNotificationAutomatique(orderRef, user.uid);
    }

    return { createdDocIds, totalAmount, recipient };
  };

  const getOrCreatePendingOrders = async (methodLabel) => {
    const key = [
      methodLabel,
      deliveryName.trim(),
      deliveryPhone.trim(),
      deliveryAddress.trim(),
      activeVendorsList.map((v) => `${v.id}:${v.total}:${v.items.length}`).join(','),
    ].join('|');

    if (pendingOrdersRef.current.key === key && pendingOrdersRef.current.docIds.length > 0) {
      return {
        createdDocIds: pendingOrdersRef.current.docIds,
        totalAmount: pendingOrdersRef.current.totalAmount,
        recipient: buildRecipientFields(),
      };
    }

    const created = await createPendingOrders(methodLabel);
    pendingOrdersRef.current = {
      key,
      docIds: created.createdDocIds,
      totalAmount: created.totalAmount,
    };
    return created;
  };

  const handleInitiateSasPayPayment = async () => {
    if (!user || filteredCart.length === 0) return;
    if (!ensureDeliveryInfo()) return;
    if (!ensureVendorVerified()) return;

    setIsProcessing(true);
    try {
      const { createdDocIds, totalAmount, recipient } = await getOrCreatePendingOrders('saspay');
      payingItemsRef.current = activeVendorsList.flatMap((v) => v.items);
      setCurrentOrderDocIds(createdDocIds);

      const idToken = await user.getIdToken();
      const res = await fetch(`${API_BASE_URL}/api/payments/saspay/init`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          orderId: createdDocIds[0],
          orderIds: createdDocIds,
          amount: totalAmount,
          phone: recipient.clientPhone,
          customerName: recipient.clientName,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success === false) {
        throw new Error(
          typeof payload?.error === 'string'
            ? payload.error
            : "Impossible d'initialiser le paiement SasPay."
        );
      }

      const checkoutUrl = extractCheckoutUrl(payload);
      if (checkoutUrl) {
        window.open(checkoutUrl, '_blank', 'noopener,noreferrer');
      }

      toast.info(
        checkoutUrl
          ? 'Page de paiement SasPay ouverte. Finalisez le paiement, la validation est automatique.'
          : 'Demande SasPay envoyée. Validation automatique dès confirmation du paiement.'
      );
    } catch (e) {
      console.error(e);
      toast.error(e.message || 'Erreur lors du paiement SasPay.');
      setIsProcessing(false);
    }
  };

  const handleInitiateWavePayment = async () => {
    if (!user || filteredCart.length === 0) return;
    if (!ensureDeliveryInfo()) return;
    if (!ensureVendorVerified()) return;

    setIsProcessing(true);
    try {
      const { createdDocIds, totalAmount } = await getOrCreatePendingOrders('wave_receipt');
      payingItemsRef.current = activeVendorsList.flatMap((v) => v.items);
      setCurrentOrderDocIds(createdDocIds);
      setShowWaveModal(true);
      return totalAmount;
    } catch (e) {
      console.error(e);
      toast.error(e.message || "Erreur lors de l'initialisation de la commande.");
      setIsProcessing(false);
    }
  };

  const handleCashOnDelivery = async () => {
    if (!user || filteredCart.length === 0) return;
    if (!ensureDeliveryInfo()) return;
    if (!ensureVendorVerified()) return;

    setIsProcessing(true);

    try {
      const recipient = buildRecipientFields();
      const safePhone = hashOrMaskData(recipient.clientPhone);
      const safeName = recipient.clientName ? recipient.clientName.charAt(0) + '***' : 'Client';
      const multiGroupId = `MULTI-COD-${Math.random().toString(36).toUpperCase().substring(2, 8)}`;

      for (const vendorGroup of activeVendorsList) {
        const orderRef = `MG-COD-${Math.random().toString(36).toUpperCase().substring(2, 8)}`;
        const isSupermarket = vendorGroup.items.some(
          (i) =>
            (i.type || '').toLowerCase() === 'supermarche' ||
            (i.categorie || '').toLowerCase().includes('supermarche')
        );
        const orderType = isSupermarket ? 'supermarche' : 'boutique';

        const orderData = {
          orderId: orderRef,
          groupId: activeVendorsList.length > 1 ? multiGroupId : null,
          amount: vendorGroup.total,
          status: 'attente_livreur',
          userId: user.uid,
          clientId: user.uid,
          createdAt: serverTimestamp(),
          items: vendorGroup.items,
          type: orderType,
          vendorIds: [vendorGroup.id],
          vendorId: vendorGroup.id,
          vendeurId: vendorGroup.id,
          paymentMethod: 'cash_on_delivery',
          payOnDelivery: true,
          note: 'Paiement à la livraison',
          nomBoutique: vendorGroup.name,
          vendorVerifiedAtOrder: true,
          courseRequested: true,
          pickupLocation: { address: vendorGroup.name },
          dropoffLocation: {
            address: recipient.deliveryAddress,
            lat: userGps.lat,
            lng: userGps.lng,
          },
          ...recipient,
          safeClientPhone: safePhone,
          safeClientName: safeName,
        };

        await addDoc(collection(db, 'orders'), orderData);
        await creerNotificationAutomatique(orderRef, user.uid);
      }

      toast.success(
        activeVendorsList.length > 1
          ? `${activeVendorsList.length} commandes créées et envoyées aux boutiques respectives !`
          : 'Commande enregistrée ! Le vendeur prépare votre colis.'
      );

      removePaidItemsFromCart(activeVendorsList.flatMap((v) => v.items));
      navigate('/client-home');
    } catch (e) {
      console.error(e);
      toast.error('Erreur lors de la création des commandes.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleOpenWhatsAppAssist = () => {
    const phone = '2250778073456';
    const text = encodeURIComponent(
      'Bonjour Mambo Assist, voici mon reçu de paiement Wave complet pour mes commandes.'
    );
    window.open(`https://wa.me/${phone}?text=${text}`, '_blank');
  };

  const canCheckout = isAddressFilled && allVendorsAllowed && !loadingVendors;
  const isCodMode = forceCodOnly || payOnDelivery;

  return (
    <div className="cart-page" style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <ToastContainer theme="dark" position="top-center" />

      <header className="cart-header-immersive" style={{ flexShrink: 0 }}>
        <img src={headerImg} alt="Header" className="header-img" />
        <button className="back-btn-blur" onClick={() => navigate(-1)}>
          <ArrowLeft />
        </button>
        <div className="header-content">
          <h1>Mon Panier</h1>
          <p>
            {cart.length} article{cart.length > 1 ? 's' : ''} au total
          </p>
        </div>
      </header>

      <main className="cart-content" style={{ flex: 1, overflowY: 'auto', paddingBottom: '300px' }}>
        {cart.length === 0 ? (
          <div className="empty-cart" style={{ padding: '40px 20px', textAlign: 'center' }}>
            <p>Votre panier est vide</p>
            <button onClick={() => navigate('/espacecoursier')}>Retour aux commandes</button>
          </div>
        ) : (
          <>
            {vendorsInCart.length > 1 && (
              <div
                style={{
                  background: '#f8fafc',
                  padding: '12px 16px',
                  borderRadius: '16px',
                  marginBottom: '16px',
                  border: '1px solid #e2e8f0',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px', color: '#0284c7' }}>
                  <Store size={18} />
                  <span style={{ fontSize: '11px', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Commandes multi-boutiques ({vendorsInCart.length} enseignes)
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedVendorId('ALL')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '10px',
                      fontSize: '12px',
                      fontWeight: '700',
                      border: selectedVendorId === 'ALL' ? '2px solid #0284c7' : '1px solid #cbd5e1',
                      background: selectedVendorId === 'ALL' ? '#0284c7' : '#ffffff',
                      color: selectedVendorId === 'ALL' ? '#ffffff' : '#334155',
                      cursor: 'pointer',
                    }}
                  >
                    Toutes ({cart.length})
                  </button>
                  {vendorsInCart.map((vendor) => {
                    const isActive = vendor.id === selectedVendorId;
                    return (
                      <button
                        type="button"
                        key={vendor.id}
                        onClick={() => setSelectedVendorId(vendor.id)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '10px',
                          fontSize: '12px',
                          fontWeight: '700',
                          border: isActive ? '2px solid #0284c7' : '1px solid #cbd5e1',
                          background: isActive ? '#0284c7' : '#ffffff',
                          color: isActive ? '#ffffff' : '#334155',
                          cursor: 'pointer',
                        }}
                      >
                        {vendor.name} ({vendor.items.length})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!loadingVendors && !allVendorsAllowed && (
              <div
                style={{
                  background: '#fef2f2',
                  border: '1.5px solid #fecaca',
                  borderRadius: 16,
                  padding: '14px 16px',
                  marginBottom: 16,
                  display: 'flex',
                  gap: 12,
                  alignItems: 'flex-start',
                }}
              >
                <ShieldAlert size={22} color="#ef4444" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 900, color: '#991b1b' }}>Boutique non disponible</p>
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: '#b91c1c', lineHeight: 1.45, fontWeight: 600 }}>
                    La boutique sélectionnée est actuellement inactive.
                  </p>
                </div>
              </div>
            )}

            <div className="cart-items-list">
              {filteredCart.map((item, idx) => (
                <div key={idx} className="cart-item-card premium-card">
                  <div className="cart-item-main" style={{ display: 'flex', alignItems: 'center', width: '100%', gap: '16px' }}>
                    <img src={item.image || item.imageUrl} className="item-thumb-large" alt="" />
                    <div className="item-details-rich">
                      <h3>{item.nom}</h3>
                      <p style={{ fontSize: '11px', color: '#64748b', fontWeight: '600', marginBottom: '2px' }}>
                        Enseigne : {item.nomBoutique || 'Boutique Partenaire'}
                      </p>
                      <p>
                        {item.quantity || 1} x {Number(item.prix).toLocaleString()} F CFA
                      </p>
                    </div>
                    <button type="button" onClick={() => removeFromCart(item)} className="trash-mini">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <section
              className="delivery-info-section"
              style={{
                padding: '14px',
                background: '#fff',
                borderRadius: '16px',
                margin: '16px 0',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                  color: '#475569',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MapPin size={18} color="#0284c7" />
                  <h4 style={{ margin: 0, fontSize: '12px', fontWeight: '800' }}>ADRESSE & GÉOLOCALISATION CARTE</h4>
                </div>
                <button
                  type="button"
                  onClick={handleGetLocation}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: userGps.lat ? '#f0fdf4' : '#f1f5f9',
                    border: userGps.lat ? '1px solid #10b981' : '1px solid #cbd5e1',
                    color: userGps.lat ? '#10b981' : '#475569',
                    padding: '4px 8px',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontWeight: '700',
                    cursor: 'pointer',
                  }}
                >
                  {isLocating ? <Loader2 size={13} className="animate-spin" /> : <Navigation size={13} />}
                  {userGps.lat ? 'GPS OK' : 'Localiser'}
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="Nom complet *"
                  value={deliveryName}
                  onChange={(e) => setDeliveryName(e.target.value)}
                  style={{ padding: '10px', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                />
                <input
                  type="tel"
                  placeholder="Numéro de téléphone *"
                  value={deliveryPhone}
                  onChange={(e) => setDeliveryPhone(e.target.value)}
                  style={{ padding: '10px', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                />
                <input
                  type="text"
                  placeholder="Adresse précise de livraison (Repère, Rue, Quartier) *"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  style={{ padding: '10px', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                />
              </div>
            </section>
          </>
        )}
      </main>

      {cart.length > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            background: '#ffffff',
            padding: '12px 16px',
            boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.08)',
            borderTop: '1px solid #e2e8f0',
            zIndex: 1000,
          }}
        >
          <div style={{ maxWidth: '600px', margin: '0 auto' }}>
            <div className="cart-summary-section" style={{ margin: 0, padding: 0, background: 'transparent', boxShadow: 'none' }}>
              <div className="total-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <div className="total-label" style={{ fontSize: '12px', fontWeight: '800', color: '#64748b' }}>
                  TOTAL ({filteredCart.length} art.)
                </div>
                <div className="total-amount" style={{ fontSize: '18px', fontWeight: '900', color: '#0f172a' }}>
                  {total.toLocaleString()} F CFA
                </div>
              </div>

              {forceCodOnly ? (
                <div
                  style={{
                    background: '#fff7ed',
                    border: '1px solid #fed7aa',
                    borderRadius: '12px',
                    padding: '10px 12px',
                    marginBottom: '8px',
                  }}
                >
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      color: '#c2410c',
                      cursor: 'default',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={true}
                      disabled
                      style={{ width: '16px', height: '16px', accentColor: '#ea580c' }}
                    />
                    <span>Paiement à la livraison obligatoire (Boutique sans documentation légale)</span>
                  </label>
                </div>
              ) : (
                allVendorsAllowed && (
                  <>
                    <label
                      className="cod-checkbox"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '8px',
                        fontSize: '12px',
                        fontWeight: '600',
                        color: '#334155',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={payOnDelivery}
                        onChange={(e) => setPayOnDelivery(e.target.checked)}
                        style={{ width: '16px', height: '16px', accentColor: '#0284c7' }}
                      />
                      <span>Payer à la livraison (COD)</span>
                    </label>

                    {!payOnDelivery && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setOnlineProvider('saspay')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            padding: '8px',
                            borderRadius: '10px',
                            fontSize: '12px',
                            fontWeight: '800',
                            border: onlineProvider === 'saspay' ? '2px solid #4f46e5' : '1px solid #cbd5e1',
                            background: onlineProvider === 'saspay' ? '#eef2ff' : '#f8fafc',
                            color: onlineProvider === 'saspay' ? '#3730a3' : '#475569',
                            cursor: 'pointer',
                          }}
                        >
                          <CreditCard size={14} /> SasPay
                        </button>
                        <button
                          type="button"
                          onClick={() => setOnlineProvider('wave')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            padding: '8px',
                            borderRadius: '10px',
                            fontSize: '12px',
                            fontWeight: '800',
                            border: onlineProvider === 'wave' ? '2px solid #0284c7' : '1px solid #cbd5e1',
                            background: onlineProvider === 'wave' ? '#e0f2fe' : '#f8fafc',
                            color: onlineProvider === 'wave' ? '#0369a1' : '#475569',
                            cursor: 'pointer',
                          }}
                        >
                          <ShieldCheck size={14} /> Wave (Reçu)
                        </button>
                      </div>
                    )}
                  </>
                )
              )}

              <button
                type="button"
                className={`checkout-btn-main ${!canCheckout ? 'disabled-btn' : ''}`}
                onClick={
                  isCodMode
                    ? handleCashOnDelivery
                    : onlineProvider === 'saspay'
                    ? handleInitiateSasPayPayment
                    : handleInitiateWavePayment
                }
                disabled={isProcessing || !canCheckout}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  fontWeight: '800',
                  fontSize: '13px',
                  opacity: canCheckout ? 1 : 0.55,
                  cursor: canCheckout ? 'pointer' : 'not-allowed',
                }}
              >
                {loadingVendors
                  ? 'VÉRIFICATION EN COURS...'
                  : !allVendorsAllowed
                  ? 'BOUTIQUE INDISPONIBLE'
                  : isProcessing
                  ? 'TRAITEMENT EN COURS...'
                  : isCodMode
                  ? `VALIDER LA COMMANDE (${activeVendorsList.length} BOUTIQUE${activeVendorsList.length > 1 ? 'S' : ''})`
                  : onlineProvider === 'saspay'
                  ? `PAYER PAR SASPAY (${total.toLocaleString()} F)`
                  : `PAYER PAR WAVE (${total.toLocaleString()} F)`}
              </button>

              {allVendorsAllowed && !isAddressFilled && (
                <p
                  className="address-hint-msg"
                  style={{ fontSize: '11px', color: '#ef4444', textAlign: 'center', marginTop: '4px', fontWeight: '600' }}
                >
                  Veuillez renseigner l&apos;adresse de livraison.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {showWaveModal && (
        <div className="wave-modal-overlay">
          <div className="wave-modal-content">
            <div className="modal-header-brand">
              <div className="modal-header-left">
                <ShieldCheck className="text-sky-400 shrink-0" size={18} />
                <span className="main-title text-[10px] tracking-wider text-slate-300 font-bold uppercase truncate">
                  WAVE — PAIEMENT PAR REÇU
                </span>
              </div>
              <div className="modal-header-right">
                <span className="text-xs font-black text-sky-400 whitespace-nowrap">{total.toLocaleString()} F CFA</span>
                <X
                  onClick={() => {
                    setShowWaveModal(false);
                    setIsProcessing(false);
                  }}
                  className="cursor-pointer close-x text-slate-400 hover:text-white shrink-0"
                  size={20}
                />
              </div>
            </div>

            <div className="p-4 text-center wave-body">
              <div className="p-4 mb-4 text-left border bg-sky-500/10 border-sky-500/30 rounded-2xl">
                <p className="text-[10px] font-black text-sky-400 uppercase mb-1 flex items-center gap-1.5 tracking-wider">
                  <UserPlus size={15} /> ÉTAPE 1 : ENREGISTRER LE CONTACT ASSISTANCE
                </p>
                <p className="text-[12px] text-slate-100 font-medium leading-normal mb-2">
                  Enregistrez ce contact d&apos;assistance dans votre répertoire pour confirmer votre paiement par contrôle du reçu complet :
                </p>
                <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-700/50 flex justify-between items-center mb-3">
                  <span className="font-mono text-white text-[13px] font-bold select-all">+225 07 78 07 34 56</span>
                  <span className="text-[9px] bg-sky-500 text-slate-950 px-2 py-0.5 rounded-md font-extrabold uppercase">
                    Mambo Assist
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenWhatsAppAssist}
                  className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-sky-700 text-white font-bold py-2.5 px-4 rounded-xl text-[13px] transition-colors shadow-md"
                >
                  <MessageSquare size={16} />
                  Ouvrir WhatsApp Mambo Assist
                </button>
              </div>

              <div className="p-4 mb-4 text-center border border-slate-700/50 bg-slate-900/40 rounded-2xl">
                <p className="text-[10px] font-black text-sky-400 uppercase mb-3 tracking-wider">MOYEN DE PAIEMENT WAVE</p>
                <div className="inline-flex w-full p-1 mb-4 payment-toggle bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                      activeTab === 'link' ? 'bg-sky-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
                    }`}
                    onClick={() => setActiveTab('link')}
                  >
                    Lien Direct
                  </button>
                  <button
                    type="button"
                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                      activeTab === 'qr' ? 'bg-sky-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
                    }`}
                    onClick={() => setActiveTab('qr')}
                  >
                    QR Code Marchand
                  </button>
                </div>

                {activeTab === 'link' ? (
                  <button
                    type="button"
                    className="w-full px-4 py-3 text-xs font-black tracking-wider uppercase transition-colors shadow-lg wave-link-btn bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-xl"
                    onClick={() => window.open('https://pay.wave.com/m/M_ci_fAQd8MgriWne/c/ci/', '_blank')}
                  >
                    OUVRIR WAVE ET PAYER
                  </button>
                ) : (
                  <div className="inline-block p-4 bg-white shadow-inner rounded-2xl">
                    <img src={qrCodeImg} alt="QR Code Wave" className="w-32 h-32 mx-auto" />
                  </div>
                )}
              </div>

              <div className="p-4 text-left border bg-slate-800/40 border-slate-700/50 rounded-2xl">
                <p className="text-[10px] font-black text-sky-400 uppercase mb-1 flex items-center gap-1.5 tracking-wider">
                  <MessageSquare size={15} /> ÉTAPE 2 : PARTAGER LE REÇU OFFICIEL COMPLET
                </p>
                <p className="text-[12px] text-slate-200 leading-relaxed">
                  Une fois le paiement effectué, partagez le reçu à <strong>Mambo Assist</strong>. Votre paiement sera immédiatement validé.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}