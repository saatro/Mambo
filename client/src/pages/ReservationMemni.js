// src/pages/ReservationMemni.js
import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  Store,
  User,
  Phone,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Package,
  Plus,
  Minus,
  Route,
  Navigation,
  Truck,
} from "lucide-react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { toast } from "react-toastify";
import { auth, db } from "../firebase";
import { useCart } from "../Context/CartContext";

const DELIVERY_SLOTS = [
  { id: "matin", label: "Matin (08h – 11h)", note: "Départ matinal de Memni" },
  { id: "midi", label: "Midi (11h – 14h)", note: "Idéal repas / paniers frais" },
  { id: "apres_midi", label: "Après-midi (14h – 18h)", note: "Livraison fin de journée" },
];

const MEMNI_ORIGIN_COORDS = [5.5089, -3.741]; // Grand Marché de Memni

const QUICK_ABIDJAN_DESTINATIONS = [
  { label: "Cocody Angré 8e Tranche", lat: 5.3985, lng: -3.9742 },
  { label: "Abidjan Plateau", lat: 5.3265, lng: -4.0205 },
  { label: "Yopougon Siporex", lat: 5.3492, lng: -4.0846 },
  { label: "Marcory Zone 4", lat: 5.2932, lng: -3.9756 },
];

function getIsoDateOffset(daysOffset = 1) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().split("T")[0];
}

function getUnitPrice(product) {
  if (!product) return 0;
  const isPromo =
    product.isPromo &&
    product.prixPromo &&
    Number(product.prixPromo) < Number(product.prix);
  return Number(isPromo ? product.prixPromo : product.prix ?? product.price ?? 0) || 0;
}

function calculateHaversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function ReservationMemni() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = useMemo(() => location.state || {}, [location.state]);
  const cartCtx = useCart();

  const initialProduct = state.product || null;

  const cartItems = useMemo(() => {
    if (!cartCtx) return [];
    if (Array.isArray(cartCtx.items)) return cartCtx.items;
    if (Array.isArray(cartCtx.cart)) return cartCtx.cart;
    return [];
  }, [cartCtx]);

  const reservedItems = useMemo(() => {
    if (initialProduct) {
      return [
        {
          id: initialProduct.id || "item-memni",
          nom: initialProduct.nom || initialProduct.name || "Panier d'attiéké · Memni",
          prix: getUnitPrice(initialProduct),
          unite: initialProduct.unite || "unité",
          image:
            initialProduct.images?.[0] ||
            initialProduct.imageUrl ||
            initialProduct.image ||
            "https://placehold.co/300x300/1e293b/94a3b8/png?text=Memni",
          boutique: initialProduct.nomBoutique || initialProduct.enseigne || "Boutique Memni",
          localisation:
            state.originLocation ||
            initialProduct.localisation ||
            initialProduct.secteur ||
            initialProduct.commune ||
            "Memni (Secteur Alépé)",
          vendeurId:
            state.vendorId ||
            initialProduct.vendeurId ||
            initialProduct.vendorId ||
            initialProduct.uid ||
            null,
          dateLivraisonGroupee:
            initialProduct.dateLivraisonGroupee ||
            initialProduct.groupDeliveryDate ||
            state.dateLivraisonGroupee ||
            state.scheduledDeliveryDate ||
            "",
          destinationGroupee:
            initialProduct.destinationGroupee ||
            initialProduct.groupDestination ||
            state.destinationGroupee ||
            "",
          quantity: Number(state.quantity) > 0 ? Number(state.quantity) : 1,
        },
      ];
    }

    const filteredCart = cartItems.filter((item) => {
      const txt = `${item.localisation || ""} ${item.secteur || ""} ${item.commune || ""} ${item.nomBoutique || ""}`.toLowerCase();
      return Boolean(
        item.isOutsideAbidjan ||
          item.requiresScheduledDelivery ||
          item.isReservationOnly ||
          item.surReservation ||
          item.reservationOnly ||
          txt.includes("memni") ||
          txt.includes("alepe") ||
          txt.includes("alépé")
      );
    });

    if (filteredCart.length > 0) {
      return filteredCart.map((item, idx) => ({
        id: item.id || `cart-${idx}`,
        nom: item.nom || item.name || "Produit Memni",
        prix: getUnitPrice(item),
        unite: item.unite || "unité",
        image:
          item.images?.[0] ||
          item.imageUrl ||
          item.image ||
          "https://placehold.co/300x300/1e293b/94a3b8/png?text=Memni",
        boutique: item.nomBoutique || item.enseigne || "Boutique Memni",
        localisation: item.localisation || item.secteur || item.commune || "Memni",
        vendeurId: item.vendeurId || item.vendorId || null,
        dateLivraisonGroupee:
          item.dateLivraisonGroupee || item.groupDeliveryDate || item.scheduledDeliveryDate || "",
        destinationGroupee:
          item.destinationGroupee || item.groupDestination || "",
        quantity: Number(item.quantity || item.qty || 1),
      }));
    }

    return [
      {
        id: "panier-attieke-memni",
        nom: "Panier d'attiéké frais de Memni",
        prix: 2500,
        unite: "panier",
        image: "https://placehold.co/300x300/1e293b/94a3b8/png?text=Attieke+Memni",
        boutique: "Producteurs & Restos de Memni",
        localisation: "Memni · Hors d'Abidjan",
        vendeurId: null,
        dateLivraisonGroupee: "",
        destinationGroupee: "",
        quantity: 1,
      },
    ];
  }, [initialProduct, cartItems, state]);

  const [quantities, setQuantities] = useState(() => {
    const map = {};
    reservedItems.forEach((it) => {
      map[it.id] = it.quantity || 1;
    });
    return map;
  });

  const groupDateFromSource =
    state.dateLivraisonGroupee ||
    state.scheduledDeliveryDate ||
    reservedItems[0]?.dateLivraisonGroupee ||
    "";

  const groupDestinationFromSource =
    state.destinationGroupee ||
    reservedItems[0]?.destinationGroupee ||
    state.dropoffAddress ||
    state.destination ||
    "";

  const minDate = useMemo(() => {
    const tomorrow = getIsoDateOffset(1);
    if (groupDateFromSource && groupDateFromSource < tomorrow) {
      return groupDateFromSource;
    }
    return tomorrow;
  }, [groupDateFromSource]);

  const [deliveryDate, setDeliveryDate] = useState(
    groupDateFromSource || getIsoDateOffset(1)
  );
  const [deliverySlot, setDeliverySlot] = useState(DELIVERY_SLOTS[0].id);
  const [deliveryAddress, setDeliveryAddress] = useState(groupDestinationFromSource);
  const [destCoords, setDestCoords] = useState(() => {
    const loc = state.dropoffLocation || state.destinationCoords;
    if (loc && typeof loc === "object" && loc.lat != null && loc.lng != null) {
      return { lat: Number(loc.lat), lng: Number(loc.lng) };
    }
    return null;
  });
  const [distanceKm, setDistanceKm] = useState(() => Number(state.distanceKm) || 0);
  const [geocodingDest, setGeocodingDest] = useState(false);

  const [recipientName, setRecipientName] = useState(
    auth.currentUser?.displayName || state.clientName || ""
  );
  const [recipientPhone, setRecipientPhone] = useState(
    auth.currentUser?.phoneNumber || state.clientPhone || ""
  );
  const [notes, setNotes] = useState(state.notes || state.delaiReservation || "");
  const [submitting, setSubmitting] = useState(false);
  const [confirmedReservation, setConfirmedReservation] = useState(null);

  const originLabel = reservedItems[0]?.localisation || "Memni (Secteur Alépé)";
  const originCoords = useMemo(() => {
    const pLoc = state.pickupLocation;
    if (pLoc && typeof pLoc === "object" && pLoc.lat != null && pLoc.lng != null) {
      return [Number(pLoc.lat), Number(pLoc.lng)];
    }
    return MEMNI_ORIGIN_COORDS;
  }, [state.pickupLocation]);

  useEffect(() => {
    if (!destCoords) {
      setDistanceKm(0);
      return undefined;
    }
    let cancelled = false;
    fetch(
      `https://router.project-osrm.org/route/v1/driving/${originCoords[1]},${originCoords[0]};${destCoords.lng},${destCoords.lat}?overview=false`
    )
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.routes?.[0]?.distance) {
          setDistanceKm(Number((d.routes[0].distance / 1000).toFixed(1)));
        } else {
          const direct = calculateHaversineKm(originCoords[0], originCoords[1], destCoords.lat, destCoords.lng);
          setDistanceKm(Number((direct * 1.2).toFixed(1)));
        }
      })
      .catch(() => {
        if (cancelled) return;
        const direct = calculateHaversineKm(originCoords[0], originCoords[1], destCoords.lat, destCoords.lng);
        setDistanceKm(Number((direct * 1.2).toFixed(1)));
      });
    return () => {
      cancelled = true;
    };
  }, [originCoords, destCoords]);

  const handleGeocodeDestination = async (customAddr) => {
    const queryAddr = (customAddr ?? deliveryAddress).trim();
    if (!queryAddr) {
      toast.info("Saisissez d'abord une adresse ou choisissez un raccourci.");
      return;
    }
    setGeocodingDest(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=ci&limit=1&q=${encodeURIComponent(
          `${queryAddr} Côte d'Ivoire`
        )}`,
        { headers: { "Accept-Language": "fr" } }
      );
      const data = await res.json();
      if (data?.[0]) {
        setDestCoords({ lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) });
        toast.success("Destination localisée et distance calculée.");
      } else {
        toast.warning("Adresse non trouvée sur la carte, la réservation reste possible avec l'adresse saisie.");
      }
    } catch {
      toast.info("Impossible de vérifier l'adresse pour le moment.");
    } finally {
      setGeocodingDest(false);
    }
  };

  const updateQty = (id, delta) => {
    setQuantities((prev) => {
      const current = prev[id] ?? 1;
      const next = Math.max(1, current + delta);
      return { ...prev, [id]: next };
    });
  };

  const subtotal = useMemo(() => {
    return reservedItems.reduce((sum, item) => {
      const q = quantities[item.id] ?? item.quantity ?? 1;
      return sum + item.prix * q;
    }, 0);
  }, [reservedItems, quantities]);

  const interSectorFee = useMemo(() => {
    if (distanceKm > 0) {
      return Math.max(1500, Math.ceil((1000 + distanceKm * 120) / 100) * 100);
    }
    return 1500;
  }, [distanceKm]);

  const totalEstimated = subtotal + interSectorFee;

  const selectedSlotObj =
    DELIVERY_SLOTS.find((s) => s.id === deliverySlot) || DELIVERY_SLOTS[0];

  const buildConfirmationState = (reservationRecord) => {
    const mappedItems = reservedItems.map((it) => ({
      id: it.id,
      nom: it.nom,
      prix: it.prix,
      unite: it.unite,
      boutique: it.boutique,
      vendeurId: it.vendeurId,
      quantity: quantities[it.id] ?? it.quantity ?? 1,
    }));

    return {
      reservationId: reservationRecord.id,
      orderId: state.orderId || null,
      vendeurId: mappedItems[0]?.vendeurId || state.vendeurId || null,
      coursierId: state.coursierId || null,
      assignedCoursierId: mappedItems[0]?.vendeurId || state.coursierId || null,
      pickupAddress: originLabel,
      departAdresse: originLabel,
      pickupLocation: { lat: originCoords[0], lng: originCoords[1] },
      destination: reservationRecord.deliveryAddress,
      dropoffAddress: reservationRecord.deliveryAddress,
      targetDestination: reservationRecord.deliveryAddress,
      dropoffLocation: destCoords,
      distanceKm,
      vehicle: "moto",
      mode: "Moto",
      price: interSectorFee,
      proposedPrice: interSectorFee,
      estimatedPrice: totalEstimated,
      subtotal,
      interSectorFee,
      totalEstimated,
      scheduledDeliveryDate: deliveryDate,
      dateLivraisonGroupee: deliveryDate,
      destinationGroupee: groupDestinationFromSource || reservationRecord.deliveryAddress,
      scheduledDeliverySlot: selectedSlotObj.label,
      clientName: recipientName.trim(),
      clientPhone: recipientPhone.trim(),
      thirdPartyName: recipientName.trim(),
      thirdPartyPhone: recipientPhone.trim(),
      isForThirdParty: Boolean(state.isForThirdParty),
      isTiersOrder: Boolean(state.isForThirdParty),
      isRuralMode: true,
      isRuralCourse: true,
      ruralSector: "alepe",
      currentSectorKey: "alepe",
      items: mappedItems,
      notes: notes.trim(),
      fromReservationMemni: true,
    };
  };

  const handleConfirmReservation = async (e) => {
    e.preventDefault();

    if (!deliveryDate || deliveryDate < minDate) {
      toast.warning("Veuillez choisir une date de livraison valide.");
      return;
    }
    if (!deliveryAddress.trim()) {
      toast.warning("Veuillez indiquer votre quartier / adresse de livraison.");
      return;
    }
    if (!recipientName.trim() || !recipientPhone.trim()) {
      toast.warning("Veuillez renseigner le nom et le téléphone de réception.");
      return;
    }

    setSubmitting(true);
    const payload = {
      type: "reservation_hors_abidjan",
      originSector: "memni",
      originLabel,
      pickupLocation: { lat: originCoords[0], lng: originCoords[1] },
      destinationSector: "abidjan",
      deliveryAddress: deliveryAddress.trim(),
      dropoffLocation: destCoords,
      distanceKm,
      scheduledDeliveryDate: deliveryDate,
      dateLivraisonGroupee: deliveryDate,
      destinationGroupee: groupDestinationFromSource || deliveryAddress.trim(),
      scheduledDeliverySlot: selectedSlotObj.label,
      recipientName: recipientName.trim(),
      recipientPhone: recipientPhone.trim(),
      notes: notes.trim(),
      items: reservedItems.map((it) => ({
        id: it.id,
        nom: it.nom,
        prix: it.prix,
        unite: it.unite,
        boutique: it.boutique,
        vendeurId: it.vendeurId,
        quantity: quantities[it.id] ?? it.quantity ?? 1,
      })),
      subtotal,
      interSectorFee,
      totalEstimated,
      clientId: auth.currentUser?.uid || null,
      status: "pending_reservation",
      createdAt: serverTimestamp(),
    };

    let savedRecord = { ...payload, id: `RES-${Date.now().toString().slice(-6)}` };
    try {
      const docRef = await addDoc(collection(db, "reservations_memni"), payload);
      savedRecord = { ...payload, id: docRef.id };
      toast.success("Réservation enregistrée ! Redirection vers la confirmation...");
    } catch (err) {
      console.warn("Enregistrement réservation Firestore:", err);
      toast.info("Réservation préparée. Redirection vers la confirmation...");
    } finally {
      setSubmitting(false);
    }

    setConfirmedReservation(savedRecord);
    navigate("/confirmation", { state: buildConfirmationState(savedRecord) });
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f8fafc",
        color: "#0f172a",
        paddingBottom: 36,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          background: "#ffffff",
          borderBottom: "1px solid #e2e8f0",
          padding: "12px 16px",
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        <button
          type="button"
          onClick={() => navigate(-1)}
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            border: "1px solid #e2e8f0",
            background: "#f8fafc",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
          aria-label="Retour"
        >
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
            Réservation · Boutique à Memni
          </h1>
          <span style={{ fontSize: 12, color: "#b45309", fontWeight: 600 }}>
            Commande hors d&apos;Abidjan · Livraison programmée
          </span>
        </div>
      </div>

      <div style={{ maxWidth: 640, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div
          style={{
            background: "#fffbeb",
            border: "1px solid #f59e0b",
            borderRadius: 14,
            padding: 14,
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
          }}
        >
          <AlertTriangle size={20} color="#d97706" style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ fontSize: 13, color: "#78350f", lineHeight: 1.45 }}>
            <strong>Cette commande provient de Memni (hors d&apos;Abidjan) ou est disponible sous réservation.</strong>
            <br />
            Vérifiez ou ajustez la <strong>date de livraison groupée</strong>, la <strong>destination</strong> et le <strong>créneau horaire</strong> afin d&apos;organiser le transport.
            {(groupDateFromSource || groupDestinationFromSource) && (
              <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: "#0369a1" }}>
                Livraison groupée prévue :{" "}
                {groupDateFromSource ? `le ${groupDateFromSource}` : ""}
                {groupDateFromSource && groupDestinationFromSource ? " · " : ""}
                {groupDestinationFromSource ? `vers ${groupDestinationFromSource}` : ""}
              </div>
            )}
          </div>
        </div>

        {confirmedReservation ? (
          <div
            style={{
              background: "#ffffff",
              border: "1px solid #bbf7d0",
              borderRadius: 16,
              padding: 20,
              boxShadow: "0 4px 16px rgba(15, 23, 42, 0.05)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#15803d", marginBottom: 12 }}>
              <CheckCircle2 size={24} />
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Réservation enregistrée</h2>
            </div>
            <p style={{ fontSize: 13, color: "#334155", margin: "0 0 12px 0" }}>
              Référence : <strong>{confirmedReservation.id}</strong>
            </p>
            <div style={{ fontSize: 13, color: "#0f172a", display: "grid", gap: 6, marginBottom: 16 }}>
              <div>
                <strong>Origine :</strong> {confirmedReservation.originLabel}
              </div>
              <div>
                <strong>Date livraison groupée :</strong> {confirmedReservation.scheduledDeliveryDate} ({confirmedReservation.scheduledDeliverySlot})
              </div>
              <div>
                <strong>Destination groupée / Livraison :</strong> {confirmedReservation.deliveryAddress}
                {confirmedReservation.distanceKm > 0 ? ` (~${confirmedReservation.distanceKm} km)` : ""}
              </div>
              <div>
                <strong>Destinataire :</strong> {confirmedReservation.recipientName} ({confirmedReservation.recipientPhone})
              </div>
              <div>
                <strong>Total estimé :</strong> {Number(confirmedReservation.totalEstimated).toLocaleString()} FCFA
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => navigate("/confirmation", { state: buildConfirmationState(confirmedReservation) })}
                style={{
                  flex: 1,
                  minWidth: 160,
                  padding: "12px 16px",
                  borderRadius: 12,
                  border: "none",
                  background: "#0f172a",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Truck size={16} /> Poursuivre vers confirmation
              </button>
              <button
                type="button"
                onClick={() => setConfirmedReservation(null)}
                style={{
                  padding: "12px 16px",
                  borderRadius: 12,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Modifier
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirmReservation} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 16,
                padding: 14,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
                <Package size={16} color="#ea580c" />
                <span>Articles réservés</span>
              </div>

              {reservedItems.map((item) => {
                const qty = quantities[item.id] ?? item.quantity ?? 1;
                return (
                  <div
                    key={item.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "8px 0",
                      borderBottom: "1px solid #f1f5f9",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <img
                        src={item.image}
                        alt={item.nom}
                        style={{ width: 52, height: 52, borderRadius: 10, objectFit: "cover", flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {item.nom}
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b", display: "flex", alignItems: "center", gap: 4 }}>
                          <Store size={11} />
                          <span>{item.boutique}</span>
                          <span>·</span>
                          <MapPin size={11} />
                          <span>{item.localisation}</span>
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#ea580c", marginTop: 2 }}>
                          {Number(item.prix).toLocaleString()} F / {item.unite}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, -1)}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          border: "1px solid #cbd5e1",
                          background: "#f8fafc",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                        }}
                        aria-label="Diminuer quantité"
                      >
                        <Minus size={14} />
                      </button>
                      <span style={{ minWidth: 22, textAlign: "center", fontWeight: 700, fontSize: 13 }}>{qty}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, 1)}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          border: "1px solid #cbd5e1",
                          background: "#f8fafc",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                        }}
                        aria-label="Augmenter quantité"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 16,
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700 }}>
                <Calendar size={16} color="#2563eb" />
                <span>Date &amp; créneau de livraison groupée</span>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {groupDateFromSource && (
                  <button
                    type="button"
                    onClick={() => setDeliveryDate(groupDateFromSource)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 8,
                      border: deliveryDate === groupDateFromSource ? "1.5px solid #0284c7" : "1px solid #cbd5e1",
                      background: deliveryDate === groupDateFromSource ? "#f0f9ff" : "#ffffff",
                      color: "#0369a1",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Date groupée ({groupDateFromSource})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeliveryDate(getIsoDateOffset(1))}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 8,
                    border: deliveryDate === getIsoDateOffset(1) ? "1.5px solid #2563eb" : "1px solid #cbd5e1",
                    background: deliveryDate === getIsoDateOffset(1) ? "#eff6ff" : "#ffffff",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Demain
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryDate(getIsoDateOffset(2))}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 8,
                    border: deliveryDate === getIsoDateOffset(2) ? "1.5px solid #2563eb" : "1px solid #cbd5e1",
                    background: deliveryDate === getIsoDateOffset(2) ? "#eff6ff" : "#ffffff",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Après-demain
                </button>
                <input
                  type="date"
                  min={minDate}
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                />
              </div>

              <div style={{ display: "grid", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "#475569" }}>
                  <Clock size={14} />
                  <span>Créneau horaire</span>
                </div>
                {DELIVERY_SLOTS.map((slot) => {
                  const active = deliverySlot === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => setDeliverySlot(slot.id)}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: 10,
                        border: active ? "1.5px solid #2563eb" : "1px solid #e2e8f0",
                        background: active ? "#eff6ff" : "#ffffff",
                        cursor: "pointer",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{slot.label}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{slot.note}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 16,
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  Destination groupée &amp; livraison
                </span>
                {distanceKm > 0 && (
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#2563eb", display: "flex", alignItems: "center", gap: 4 }}>
                    <Route size={13} /> ~{distanceKm} km
                  </span>
                )}
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {QUICK_ABIDJAN_DESTINATIONS.map((qDest) => (
                  <button
                    key={qDest.label}
                    type="button"
                    onClick={() => {
                      setDeliveryAddress(qDest.label);
                      setDestCoords({ lat: qDest.lat, lng: qDest.lng });
                    }}
                    style={{
                      padding: "5px 9px",
                      borderRadius: 8,
                      border: deliveryAddress === qDest.label ? "1.5px solid #ea580c" : "1px solid #cbd5e1",
                      background: deliveryAddress === qDest.label ? "#fff7ed" : "#f8fafc",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#334155",
                      cursor: "pointer",
                    }}
                  >
                    {qDest.label}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #cbd5e1", borderRadius: 10, padding: "6px 10px" }}>
                <MapPin size={16} color="#ea580c" />
                <input
                  type="text"
                  placeholder="Ex: Cocody Angré 8e Tranche, Yopougon..."
                  value={deliveryAddress}
                  onChange={(e) => {
                    setDeliveryAddress(e.target.value);
                    setDestCoords(null);
                  }}
                  style={{ border: "none", outline: "none", width: "100%", fontSize: 13 }}
                />
                <button
                  type="button"
                  onClick={() => handleGeocodeDestination()}
                  disabled={geocodingDest}
                  style={{
                    padding: "5px 9px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    background: "#f1f5f9",
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    flexShrink: 0,
                  }}
                >
                  <Navigation size={12} />
                  {geocodingDest ? "..." : "Calculer"}
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #cbd5e1", borderRadius: 10, padding: "8px 10px" }}>
                  <User size={15} color="#64748b" />
                  <input
                    type="text"
                    placeholder="Nom du destinataire"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    style={{ border: "none", outline: "none", width: "100%", fontSize: 13 }}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #cbd5e1", borderRadius: 10, padding: "8px 10px" }}>
                  <Phone size={15} color="#64748b" />
                  <input
                    type="tel"
                    placeholder="Téléphone (ex: 07...)"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    style={{ border: "none", outline: "none", width: "100%", fontSize: 13 }}
                  />
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #cbd5e1", borderRadius: 10, padding: "8px 10px" }}>
                <FileText size={15} color="#64748b" />
                <input
                  type="text"
                  placeholder="Précisions (ex: 3 paniers d'attiéké garba, appeler à l'arrivée)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  style={{ border: "none", outline: "none", width: "100%", fontSize: 13 }}
                />
              </div>
            </div>

            <div
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 16,
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                fontSize: 13,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", color: "#475569" }}>
                <span>Sous-total produits</span>
                <span>{subtotal.toLocaleString()} FCFA</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", color: "#475569" }}>
                <span>Transport ({originLabel}{distanceKm > 0 ? ` · ${distanceKm} km` : ""})</span>
                <span>{interSectorFee.toLocaleString()} FCFA</span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontWeight: 800,
                  fontSize: 15,
                  paddingTop: 8,
                  borderTop: "1px solid #f1f5f9",
                }}
              >
                <span>Total estimé</span>
                <span>{totalEstimated.toLocaleString()} FCFA</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{
                width: "100%",
                padding: "14px 18px",
                borderRadius: 14,
                border: "none",
                background: "#0f172a",
                color: "#ffffff",
                fontSize: 14,
                fontWeight: 800,
                cursor: submitting ? "wait" : "pointer",
              }}
            >
              {submitting
                ? "Enregistrement de la réservation..."
                : `Valider & passer à la confirmation (${totalEstimated.toLocaleString()} FCFA)`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
