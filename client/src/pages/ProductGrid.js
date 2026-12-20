/* eslint-disable no-unused-vars */
import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ShoppingCart, Store, Zap, AlertTriangle, ChevronRight, PhoneCall, MapPin, Calendar } from "lucide-react";
import { useCart } from "../Context/CartContext";
import { auth } from "../firebase";
import { toast } from "react-toastify";
import "./ProductGrid.css";

const CATEGORY_META = {
  boutique:         { label: "Boutique",      emoji: "📦", color: "#10b981" },
  deal_particulier: { label: "Particulier",   emoji: "🤝", color: "#6366f1" },
  en_ligne:         { label: "En Ligne",      emoji: "💻", color: "#7c3aed" },
  resto:            { label: "Resto (Plats)", emoji: "🍲", color: "#f97316" },
  "fast-food":      { label: "Fast-Food",     emoji: "🍔", color: "#f59e0b" },
  supermarket:      { label: "Supermarché",   emoji: "🛒", color: "#0ea5e9" },
  vehicule:         { label: "Véhicules",     emoji: "🚗", color: "#1c93e4" },
  immobilier:       { label: "Immobilier",    emoji: "🏠", color: "#ec4899" },
  sante:            { label: "Santé",         emoji: "💊", color: "#14b8a6" },
};

const CATEGORY_ORDER = [
  "boutique",
  "resto",
  "fast-food",
  "supermarket",
  "deal_particulier",
  "en_ligne",
  "sante",
  "vehicule",
  "immobilier",
];

function getProductLocation(product) {
  const rawLoc =
    product?.localisation ||
    product?.locationLabel ||
    product?.secteur ||
    product?.commune ||
    product?.ville ||
    product?.quartier ||
    product?.adresse ||
    "";
  return String(rawLoc).trim();
}

function getProductFormatLabel(product) {
  if (product?.conditionnement) return String(product.conditionnement).trim();
  if (product?.format) return String(product.format).trim();

  const val = product?.valeurUnite ? String(product.valeurUnite).trim() : "";
  const unit = product?.unite ? String(product.unite).trim() : "";

  if (!unit || unit.toLowerCase() === "n/a") return "";
  if (val) {
    return `${val} ${unit}`;
  }
  return unit;
}

function getGroupDeliveryDate(product, scheduledDate = "") {
  return (
    product?.dateLivraisonGroupee ||
    product?.groupDeliveryDate ||
    product?.scheduledDeliveryDate ||
    scheduledDate ||
    ""
  );
}

function getGroupDeliveryDestination(product) {
  return (
    product?.destinationGroupee ||
    product?.groupDestination ||
    product?.destination ||
    ""
  );
}

function isReservationOnlyProduct(product) {
  if (!product) return false;
  return (
    product.surReservation === true ||
    product.reservationOnly === true ||
    product.sousReservation === true
  );
}

function normalizeType(p) {
  const raw = (p?.type || p?.categorie || "").toLowerCase().trim();

  if (raw.includes("supermarche") || raw.includes("supermarket") || raw.includes("epicerie") || raw.includes("courses")) {
    return "supermarket";
  }
  if (
    raw.includes("fastfood") ||
    raw.includes("fast-food") ||
    raw.includes("fast_food") ||
    raw.includes("burger") ||
    raw.includes("sandwich") ||
    raw.includes("tacos") ||
    raw.includes("pizza") ||
    raw.includes("shawarma")
  ) {
    return "fast-food";
  }
  if (
    raw.includes("resto") ||
    raw.includes("restaurant") ||
    raw.includes("plat") ||
    raw.includes("foutou") ||
    raw.includes("attieke") ||
    raw.includes("riz") ||
    raw.includes("foufou") ||
    raw.includes("placali")
  ) {
    return "resto";
  }
  if (raw.includes("particulier") || raw.includes("deal") || raw.includes("occasion")) {
    return "deal_particulier";
  }
  if (raw.includes("online") || raw.includes("en_ligne") || raw.includes("web")) {
    return "en_ligne";
  }
  if (
    raw.includes("sante") ||
    raw.includes("pharmacie") ||
    raw.includes("parapharmacie") ||
    raw.includes("health") ||
    raw.includes("medical") ||
    raw.includes("indigena") ||
    raw.includes("autre")
  ) {
    return "sante";
  }
  if (
    raw.includes("vehicule") ||
    raw.includes("voiture") ||
    raw.includes("moto") ||
    raw.includes("antara") ||
    raw.includes("saloni") ||
    raw.includes("auto")
  ) {
    return "vehicule";
  }
  if (
    raw.includes("immobilier") ||
    raw.includes("maison") ||
    raw.includes("appartement") ||
    raw.includes("studio") ||
    raw.includes("location")
  ) {
    return "immobilier";
  }
  if (
    raw.includes("boutique") ||
    raw.includes("shop") ||
    raw.includes("store") ||
    raw.includes("vetement") ||
    raw.includes("mode")
  ) {
    return "boutique";
  }

  if (CATEGORY_META[raw]) return raw;
  if (!raw || raw === "autre") return "sante";
  return "boutique";
}

function getVendorId(product) {
  return (
    product.vendeurId ||
    product.vendorId ||
    product.uid ||
    product.storeId ||
    product.sellerId ||
    product.userId ||
    null
  );
}

export default function ProductGrid({
  products,
  onProductClick,
  onBuyClick,
  groupByCategory = false,
  scheduledDate = "",
}) {
  const navigate = useNavigate();
  const { addToCart } = useCart();

  const groupedByCategory = useMemo(() => {
    const map = {};
    (products || []).forEach((p) => {
      const key = normalizeType(p);
      if (!map[key]) map[key] = [];
      map[key].push(p);
    });
    const keys = [
      ...CATEGORY_ORDER.filter((k) => map[k]?.length),
      ...Object.keys(map).filter((k) => !CATEGORY_ORDER.includes(k) && map[k]?.length),
    ];
    return keys.map((key) => ({
      key,
      meta: CATEGORY_META[key] || {
        label: key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " "),
        emoji: "✨",
        color: "#64748b",
      },
      products: map[key],
    }));
  }, [products]);

  if (!products || products.length === 0) {
    return (
      <div className="no-products-found">
        <ShoppingCart size={48} strokeWidth={1.5} />
        <p>Aucun produit disponible pour le moment</p>
      </div>
    );
  }

  const handleProductClick = (product) => {
    if (onProductClick) {
      onProductClick(product);
      return;
    }
    const vendorId = getVendorId(product);
    if (vendorId && product.id) navigate(`/store/${vendorId}/${product.id}`);
    else if (product.id) navigate(`/product/${product.id}`);
    else toast.error("Produit introuvable");
  };

  const buildCartPayload = (product) => {
    const vid = getVendorId(product);
    const needsReservation = isReservationOnlyProduct(product);
    const locationLabel = getProductLocation(product);
    const groupDate = getGroupDeliveryDate(product, scheduledDate);
    const groupDest = getGroupDeliveryDestination(product);

    return {
      ...product,
      vendorId: vid,
      vendeurId: vid,
      requiresScheduledDelivery: needsReservation,
      isReservationOnly: needsReservation,
      directOrder: !needsReservation,
      originLocation: locationLabel || null,
      scheduledDeliveryDate: groupDate || null,
      dateLivraisonGroupee: groupDate || null,
      destinationGroupee: groupDest || null,
    };
  };

  const handleQuickAdd = (e, product) => {
    e.stopPropagation();

    if (!auth.currentUser) {
      toast.info("Veuillez vous connecter pour ajouter des articles au panier.");
      navigate("/login-marketplace");
      return;
    }

    if (product.stock !== undefined && Number(product.stock) <= 0) return;
    const needsReservation = isReservationOnlyProduct(product);
    addToCart(buildCartPayload(product), 1);

    toast.success(
      <div>
        <strong>{product.nom}</strong>
        <br />
        <small>
          {needsReservation
            ? "Ajouté au panier · Disponible sous réservation"
            : "Ajouté au panier · Commande directe disponible"}
        </small>
      </div>,
      { icon: <ShoppingCart size={20} />, theme: "dark" }
    );
  };

  const handleQuickBuy = (e, product) => {
    e.stopPropagation();

    if (!auth.currentUser) {
      toast.info("Veuillez vous connecter pour passer commande.");
      navigate("/login-marketplace");
      return;
    }

    if (product.stock !== undefined && Number(product.stock) <= 0) return;

    const needsReservation = isReservationOnlyProduct(product);
    const locationLabel = getProductLocation(product);
    const vendorId = getVendorId(product);
    const groupDate = getGroupDeliveryDate(product, scheduledDate);
    const groupDest = getGroupDeliveryDestination(product);

    addToCart(buildCartPayload(product), 1);

    if (needsReservation) {
      navigate("/reservation-memni", {
        state: {
          product,
          vendorId,
          originLocation: locationLabel || null,
          isReservationOnly: true,
          delaiReservation: product.delaiReservation || "",
          scheduledDeliveryDate: groupDate || null,
          dateLivraisonGroupee: groupDate || null,
          destinationGroupee: groupDest || null,
          dropoffAddress: groupDest || "",
        },
      });
      return;
    }

    if (onBuyClick) {
      onBuyClick(product);
    }

    navigate("/cart", {
      state: {
        directOrder: true,
        isReservationOnly: false,
        product,
        vendorId,
        originLocation: locationLabel || null,
        scheduledDeliveryDate: groupDate || null,
        destinationGroupee: groupDest || null,
      },
    });
  };

  const renderCard = (product) => {
    const pType = normalizeType(product);
    const needsReservation = isReservationOnlyProduct(product);
    const isDirectContactType =
      ["immobilier", "vehicule"].includes(pType) ||
      (["deal_particulier", "particulier"].includes(pType) && needsReservation);
    const locationLabel = getProductLocation(product);
    const formatLabel = getProductFormatLabel(product);
    const groupDate = getGroupDeliveryDate(product, scheduledDate);
    const groupDest = getGroupDeliveryDestination(product);

    const isOutOfStock =
      product.stock !== undefined && Number(product.stock) <= 0;
    const isPromo =
      product.isPromo &&
      product.prixPromo &&
      Number(product.prixPromo) < Number(product.prix);
    const currentPrice = isPromo ? product.prixPromo : product.prix;
    const discountPercent = isPromo
      ? Math.round(
          ((Number(product.prix) - Number(product.prixPromo)) /
            Number(product.prix)) *
            100
        )
      : 0;
    const displayImage =
      product.images?.[0] ||
      product.imageUrl ||
      product.image ||
      "https://placehold.co/300x300/1e293b/94a3b8/png?text=Produit";
    const boutique = product.nomBoutique || product.enseigne || null;

    return (
      <article
        key={product.id}
        className={`product-card ${isOutOfStock && !isDirectContactType ? "out-of-stock" : ""}`}
        onClick={() => handleProductClick(product)}
        role="button"
        tabIndex={0}
      >
        <div className="product-image-wrapper">
          {isPromo && <span className="promo-badge">-{discountPercent}%</span>}
          {needsReservation && (
            <span
              className="reservation-only-badge"
              style={{
                position: "absolute",
                top: 8,
                left: 8,
                zIndex: 2,
                background: "#fef3c7",
                color: "#92400e",
                border: "1px solid #f59e0b",
                borderRadius: 6,
                padding: "2px 5px",
                fontSize: 9,
                fontWeight: 600,
              }}
            >
              Sur réservation
            </span>
          )}
          {isOutOfStock && !isDirectContactType && (
            <div className="stock-overlay">
              <AlertTriangle size={20} />
              <span>Rupture</span>
            </div>
          )}
          <img
            src={displayImage}
            alt={product.nom}
            className="product-image"
            loading="lazy"
            onError={(e) => {
              e.target.onerror = null;
              e.target.src =
                "https://placehold.co/300x300/1e293b/94a3b8/png?text=Produit";
            }}
          />
        </div>
        <div className="product-content">
          {boutique && (
            <div className="product-vendor-line">
              <Store size={10} />
              <span>{boutique}</span>
            </div>
          )}
          {locationLabel && (
            <div
              className="product-location-line"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                fontSize: 10,
                fontWeight: 600,
                color: "#64748b",
                marginBottom: 4,
              }}
            >
              <MapPin size={10} />
              <span>{locationLabel}</span>
            </div>
          )}
          <h3 className="product-title">{product.nom || "Article sans nom"}</h3>

          {formatLabel && !isDirectContactType && (
            <div
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: "#475569",
                background: "#f1f5f9",
                padding: "2px 6px",
                borderRadius: 6,
                display: "inline-block",
                marginBottom: 6,
              }}
            >
              {formatLabel}
            </div>
          )}

          {(needsReservation || groupDate || groupDest) && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 2,
                fontSize: 10,
                color: "#0369a1",
                background: "#f0f9ff",
                border: "1px solid #bae6fd",
                padding: "4px 6px",
                borderRadius: 6,
                marginBottom: 6,
              }}
            >
              {needsReservation && (
                <div style={{ display: "flex", alignItems: "center", gap: 4, fontWeight: 700 }}>
                  <Calendar size={11} />
                  <span>
                    {product.delaiReservation || "Réservation / date requise"}
                  </span>
                </div>
              )}
              {groupDate && (
                <div style={{ display: "flex", alignItems: "center", gap: 4, fontWeight: needsReservation ? 500 : 700 }}>
                  <Calendar size={11} />
                  <span>Livraison groupée : {groupDate}</span>
                </div>
              )}
              {groupDest && (
                <div style={{ display: "flex", alignItems: "center", gap: 4, color: "#0c4a6e" }}>
                  <MapPin size={10} />
                  <span>Destination groupée : {groupDest}</span>
                </div>
              )}
            </div>
          )}

          <div className="product-meta-row">
            {product.totalVentes > 0 && !isDirectContactType && (
              <span className="sales-count">{product.totalVentes} vendus</span>
            )}
          </div>
          <div className="price-block">
            <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap" }}>
              <span className="current-price" style={{ marginRight: 4 }}>
                {Number(currentPrice || 0).toLocaleString()}
                <small> F</small>
              </span>
            </div>
            {isPromo && (
              <div className="old-price">
                {Number(product.prix || 0).toLocaleString()} F
              </div>
            )}
          </div>

          {isDirectContactType ? (
            <div className="card-actions" style={{ gridTemplateColumns: "1fr" }}>
              <button
                type="button"
                className="btn-buy"
                style={{ background: "#7c3aed", width: "100%", justifyContent: "center" }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleProductClick(product);
                }}
              >
                <PhoneCall size={14} />
                <span>Obtenir le contact</span>
              </button>
            </div>
          ) : (
            <div className="card-actions">
              <button
                type="button"
                className="btn-cart"
                onClick={(e) => handleQuickAdd(e, product)}
                disabled={isOutOfStock}
                title="Ajouter au panier"
              >
                <ShoppingCart size={16} />
              </button>
              <button
                type="button"
                className="btn-buy"
                onClick={(e) => handleQuickBuy(e, product)}
                disabled={isOutOfStock}
              >
                <Zap size={14} />
                <span>{needsReservation ? "Réserver" : "Commander"}</span>
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  if (groupByCategory) {
    return (
      <div className="product-grid-container product-grid-by-category">
        {groupedByCategory.map(({ key, meta, products: list }) => (
          <section key={key} className="vendor-section category-section">
            <div className="vendor-section-header category-section-header">
              <h3 className="vendor-section-title" style={{ color: meta.color }}>
                <span className="category-row-emoji">{meta.emoji}</span>
                <span>{meta.label}</span>
                <span
                  className="category-row-count"
                  style={{ background: `${meta.color}18`, color: meta.color }}
                >
                  {list.length}
                </span>
              </h3>
              <span className="category-row-hint" style={{ color: meta.color }}>
                glisser <ChevronRight size={14} />
              </span>
            </div>
            <div className="vendor-scroll-row">{list.map(renderCard)}</div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="product-grid-container product-grid-flat">
      <div className="vendor-scroll-row vendor-scroll-row-wrap">
        {products.map(renderCard)}
      </div>
    </div>
  );
}