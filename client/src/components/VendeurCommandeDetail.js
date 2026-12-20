import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, onSnapshot, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { ChevronLeft, MapPin, Package, UserX, PhoneOff, PlusCircle } from 'lucide-react';
import { toast } from 'react-toastify';
import './VendeurCommandeDetail.css';

/**
 * Fonction utilitaire pour masquer les chiffres centraux du téléphone
 */
const maskPhoneNumber = (phone) => {
  if (!phone) return 'Non renseigné';
  const str = String(phone).trim();
  if (str.length < 8) return '********';

  const firstPart = str.slice(0, 5);
  const lastPart = str.slice(-4);
  const maskedLength = Math.max(str.length - 9, 4);

  return `${firstPart}${'*'.repeat(maskedLength)}${lastPart}`;
};

/**
 * Fonction utilitaire pour masquer le nom du client (ex: "KUIE GIRARD" -> "K*** G*****")
 */
const maskClientName = (name) => {
  if (!name) return 'Client masqué';
  const parts = String(name).trim().split(' ');
  return parts
    .map((part) => {
      if (part.length <= 1) return part;
      return part[0] + '*'.repeat(part.length - 1);
    })
    .join(' ');
};

export default function VendeurCommandeDetail({ orderId, onBack }) {
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!orderId) return;

    const unsub = onSnapshot(
      doc(db, 'orders', orderId),
      (docSnap) => {
        if (docSnap.exists()) {
          setOrder({ id: docSnap.id, ...docSnap.data() });
        } else {
          toast.error('Commande introuvable');
          onBack();
        }
        setLoading(false);
      },
      (error) => {
        console.error('Erreur Firestore :', error);
        setLoading(false);
      }
    );

    return () => unsub();
  }, [orderId, onBack]);

  const safeNumber = (val) => {
    if (val == null) return 0;
    const num = typeof val === 'string' ? parseFloat(val.replace(/[^0-9.-]/g, '')) : Number(val);
    return isNaN(num) ? 0 : num;
  };

  const totalCommande = safeNumber(order?.amount ?? order?.total);
  const fraisLivraison = safeNumber(order?.deliveryFee ?? order?.fraisLivraison ?? order?.frais);

  const handleLaunchTiers = useCallback(async () => {
    if (!order) return toast.error('Commande non chargée');

    let clientName = order.clientName || order.nomClient || order.nom || '';
    let clientPhone = order.clientPhone || order.telephoneClient || order.telephone || '';
    let deliveryAddress = order.deliveryAddress || order.adresseLivraison || order.adresse || '';

    let vendeurNom = order.vendeurNom || order.nomBoutique || 'Boutique';
    let departAdresse = order.departAdresse || '';

    try {
      if (!clientName || !clientPhone || !deliveryAddress) {
        const clientUid = order.clientId || order.userId;
        if (clientUid) {
          const clientSnap = await getDoc(doc(db, 'users', clientUid));
          if (clientSnap.exists()) {
            const c = clientSnap.data();
            clientName = clientName || c.nom || c.nomComplet || '';
            clientPhone = clientPhone || c.telephone || '';
            deliveryAddress = deliveryAddress || c.adresse || '';
          }
        }
      }

      if (!departAdresse && order.vendorId) {
        const vendeurSnap = await getDoc(doc(db, 'users', order.vendorId));
        if (vendeurSnap.exists()) {
          const v = vendeurSnap.data();
          departAdresse = v.adresse || '';
          vendeurNom = order.vendeurNom || v.nomBoutique || v.enseigne || v.nomComplet || vendeurNom;
        }
      }
    } catch (e) {
      console.warn('Erreur récupération profils client/vendeur :', e);
    }

    if (!deliveryAddress) {
      toast.warn('Adresse de livraison introuvable — merci de la saisir manuellement.');
    }

    const stateData = {
      isTiersOrder: true,
      fromVendeur: true,
      orderId: order.id,
      customOrderId: order.orderId || '',

      // Vendeur (expéditeur)
      vendeurId: order.vendorId,
      vendeurNom,
      departAdresse,

      // Client (destinataire) transmis en entier pour la course
      prefillName: clientName,
      prefillPhone: clientPhone,
      targetDestination: deliveryAddress,
      targetAddress: deliveryAddress,

      montantArticles: totalCommande,
      montantLivraison: fraisLivraison,
      items: order.items || [],
    };

    navigate('/client-home', { state: stateData });
  }, [order, totalCommande, fraisLivraison, navigate]);

  if (loading) return <div className="vcd-loader">Chargement des détails...</div>;
  if (!order) return null;

  const rawName = order.clientName || order.nomClient || order.nom || '';
  const rawPhone = order.clientPhone || order.telephoneClient || order.telephone || '';

  return (
    <div className="vcd-container">
      {/* En-tête */}
      <div className="vcd-header">
        <button type="button" onClick={onBack} className="vcd-back-btn" aria-label="Retour">
          <ChevronLeft size={24} />
        </button>
        <div className="vcd-title-group">
          <h3 className="vcd-order-title">
            COMMANDE #{order.orderId || order.id.substring(0, 8).toUpperCase()}
          </h3>
          <span className="vcd-order-status">
            Status: {order.status || 'En attente'}
          </span>
        </div>
      </div>

      {/* Articles */}
      <div className="vcd-card">
        <div className="vcd-card-header">
          <Package size={18} />
          <h4 className="vcd-card-title">ARTICLES À PRÉPARER</h4>
        </div>

        {order.items &&
          order.items.map((item, idx) => (
            <div key={idx} className="vcd-item-row">
              <div className="vcd-item-left">
                <span className="vcd-qty-badge">
                  {parseInt(item.quantity ?? item.quantite ?? 1, 10)}
                </span>
                <span className="vcd-item-name">
                  {item.nom || item.title || 'Article'}
                </span>
              </div>
              <span className="vcd-item-price">
                {safeNumber(item.prix ?? item.price).toLocaleString()} F
              </span>
            </div>
          ))}
      </div>

      {/* Section Destination */}
      <div className="vcd-card">
        <div className="vcd-card-header">
          <MapPin size={18} />
          <h4 className="vcd-card-title">DESTINATION</h4>
        </div>

        <div className="vcd-destination-list">
          {/* Nom du client masqué */}
          <div className="vcd-info-row">
            <div className="vcd-info-left">
              <UserX size={16} color="#dc2626" />
              <span className="vcd-masked-name">{maskClientName(rawName)}</span>
            </div>
            <span className="vcd-protected-badge">Nom protégé</span>
          </div>

          {/* Téléphone du client masqué */}
          <div className="vcd-info-row">
            <div className="vcd-info-left">
              <PhoneOff size={16} color="#dc2626" />
              <span className="vcd-masked-phone">{maskPhoneNumber(rawPhone)}</span>
            </div>
            <span className="vcd-protected-badge">Numéro protégé</span>
          </div>

          <div className="vcd-address-row">
            <MapPin size={16} color="#6d28d9" className="vcd-address-icon" />
            <span className="vcd-address-text">
              {order.deliveryAddress || order.adresseLivraison || order.adresse || 'Adresse non renseignée'}
            </span>
          </div>

          {fraisLivraison > 0 && (
            <div className="vcd-delivery-fee">
              Frais de livraison : {fraisLivraison.toLocaleString()} F CFA
            </div>
          )}
        </div>
      </div>

      {/* Résumé Global */}
      <div className="vcd-total-card">
        <span className="vcd-total-label">TOTAL FINAL</span>
        <span className="vcd-total-amount">
          {(totalCommande + fraisLivraison).toLocaleString()} F CFA
        </span>
      </div>

      {/* Bouton Tiers */}
      <button type="button" onClick={handleLaunchTiers} className="vcd-action-btn">
        <PlusCircle size={18} />
        COMMANDER UNE COURSE POUR CE CLIENT
      </button>
    </div>
  );
}