/* eslint-disable no-unused-vars */
import React, { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { doc, getDoc, collection, query, where, getDocs, updateDoc, serverTimestamp } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "../firebase";
import {
  MapPin, Search, Plus, ChevronLeft, Loader2, ShoppingBag, ArrowRight, PhoneCall, CreditCard
} from "lucide-react";
import { toast, ToastContainer } from "react-toastify";
import { useCart } from "../Context/CartContext";
import "./StorePage.css";

function normalizeType(p) {
  const raw = (p?.type || p?.categorie || "").toLowerCase().trim();
  return raw;
}

export default function StorePage() {
  const { vendorId, productId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const { cart, addToCart } = useCart();

  const [vendor, setVendor] = useState(null);
  const [products, setProducts] = useState([]);
  const [heroProduct, setHeroProduct] = useState(null);
  const [categories, setCategories] = useState(["Tous"]);
  const [activeCategory, setActiveCategory] = useState("Tous");
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeImgIndex, setActiveImgIndex] = useState(0);
  const [currentUser, setCurrentUser] = useState(null);

  // États pour le déblocage payant du contact (500 F)
  const [showVendorPhone, setShowVendorPhone] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  const touchStartX = useRef(0);
  const touchEndX = useRef(0);

  const totalAmount = useMemo(() => {
    return cart.reduce((acc, item) => acc + Number(item.prix || 0) * (item.quantity || 1), 0);
  }, [cart]);

  const heroImages = useMemo(() => {
    if (!heroProduct) return [];
    if (Array.isArray(heroProduct.images) && heroProduct.images.length) return heroProduct.images;
    const one = heroProduct.image || heroProduct.imageUrl;
    return one ? [one] : [];
  }, [heroProduct]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setCurrentUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    setActiveImgIndex(0);
    setShowVendorPhone(false);
  }, [heroProduct?.id]);

  useEffect(() => {
    let isMounted = true;
    const fetchStoreData = async () => {
      try {
        setLoading(true);
        let vDoc = await getDoc(doc(db, "users", vendorId));
        let vendorData = vDoc.exists() ? { id: vDoc.id, ...vDoc.data() } : null;

        if (!vendorData) {
          vendorData = {
            id: vendorId,
            nom: "Boutique Partenaire",
            statut: "Vendeur Vérifié",
            avatar: "https://placehold.co/100x100/7c3aed/ffffff/png?text=Boutique",
          };
        }

        if (isMounted) setVendor(vendorData);

        const q = query(collection(db, "products"), where("vendorId", "==", vendorId));
        const snap = await getDocs(q);
        let prods = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

        if (prods.length === 0) {
          const qAlt = query(collection(db, "products"), where("vendeurId", "==", vendorId));
          const snapAlt = await getDocs(qAlt);
          prods = snapAlt.docs.map((d) => ({ id: d.id, ...d.data() }));
        }

        if (isMounted) {
          setProducts(prods);
          const uniqueCats = ["Tous", ...new Set(prods.map((p) => p.categorie).filter(Boolean))];
          setCategories(uniqueCats);
        }

        if (location.state?.hideHero) {
          if (isMounted) setHeroProduct(null);
        } else if (productId) {
          const found = prods.find((p) => p.id === productId);
          if (found && isMounted) setHeroProduct(found);
          else {
            const pDoc = await getDoc(doc(db, "products", productId));
            if (pDoc.exists() && isMounted) setHeroProduct({ id: pDoc.id, ...pDoc.data() });
          }
        }
      } catch (e) {
        console.error("ERREUR STOREPAGE :", e);
        toast.error("Erreur de chargement.");
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    fetchStoreData();
    return () => { isMounted = false; };
  }, [vendorId, productId, location.state]);

  const handleScroll = (e) => {
    setIsScrolled(e.target.scrollTop > 50);
  };

  const handleAddToCart = (p) => {
    addToCart({
      ...p,
      quantity: 1,
      prix: Number(p.prix || 0),
      image: p.images?.[0] || p.image || p.imageUrl || "https://placehold.co/150",
    });
    toast.success(`${p.nom} ajouté au panier !`);
  };

  // Logique payante 500 F pour obtenir le contact (Immobilier, Véhicules, Particulier) -> Redirection vers /upload-recu si solde insuffisant
  const handleGetContact = async () => {
    if (!currentUser) {
      toast.info("Veuillez vous connecter pour obtenir le contact.");
      navigate("/login-marketplace");
      return;
    }

    setIsProcessingPayment(true);
    try {
      const clientRef = doc(db, "users", currentUser.uid);
      const clientSnap = await getDoc(clientRef);

      if (!clientSnap.exists()) {
        toast.error("Profil client introuvable.");
        setIsProcessingPayment(false);
        return;
      }

      const clientData = clientSnap.data();
      const currentSolde = Number(clientData.solde || clientData.jetons || 0);
      const COST = 500;

      if (currentSolde < COST) {
        toast.error(`Solde insuffisant (${currentSolde} F). Redirection vers le rechargement...`);
        setTimeout(() => navigate("/upload-recu"), 1500);
        setIsProcessingPayment(false);
        return;
      }

      const newSolde = currentSolde - COST;
      await updateDoc(clientRef, {
        solde: newSolde,
        updatedAt: serverTimestamp(),
      });

      toast.success("Paiement de 500 F validé ! Numéro débloqué.");
      setShowVendorPhone(true);
    } catch (err) {
      console.error("Erreur transaction solde :", err);
      toast.error("Erreur lors du traitement. Réessayez.");
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handleOpenVendorWhatsApp = () => {
    const phoneToCall = vendor?.telephone || heroProduct?.telephone || "0778073456";
    const msg = encodeURIComponent(`Bonjour, je suis intéressé(e) par votre annonce "${heroProduct?.nom}" vue sur Mambo.`);
    window.open(`https://wa.me/225${phoneToCall}?text=${msg}`, "_blank");
  };

  // Gestion du Swipe tactile sur l'image principale
  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchMove = (e) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (!touchStartX.current || !touchEndX.current || heroImages.length <= 1) return;
    const distance = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 50;

    if (distance > minSwipeDistance) {
      setActiveImgIndex((prev) => (prev + 1) % heroImages.length);
    } else if (distance < -minSwipeDistance) {
      setActiveImgIndex((prev) => (prev - 1 + heroImages.length) % heroImages.length);
    }

    touchStartX.current = 0;
    touchEndX.current = 0;
  };

  const headerBg = vendor?.logo || vendor?.photoURL || null;
  const storeName = vendor?.nomBoutique || vendor?.enseigne || vendor?.nomComplet || "Boutique";

  if (loading) {
    return (
      <div className="s-loader-full">
        <Loader2 className="spinner-large animate-spin" size={30} />
        <p>Chargement de la boutique...</p>
      </div>
    );
  }

  const filteredProducts = products
    .filter((p) => p.id !== heroProduct?.id)
    .filter((p) => (activeCategory === "Tous" || p.categorie === activeCategory) && (p.nom || "").toLowerCase().includes(searchTerm.toLowerCase()));

  const heroType = normalizeType(heroProduct);
  const isDirectContactHero = ["immobilier", "vehicule", "deal_particulier", "particulier"].includes(heroType);

  return (
    <div className="s-page-wrapper">
      <ToastContainer theme="dark" position="top-center" autoClose={1200} hideProgressBar />

      {/* --- HEADER --- */}
      <header
        className={`s-dynamic-header ${isScrolled ? "shrunk" : "large"} ${headerBg ? "has-bg" : ""}`}
        style={headerBg && !isScrolled ? { backgroundImage: `linear-gradient(90deg, rgba(15,13,42,0.4) 0%, rgba(15,13,42,0.8) 200%), url(${headerBg})` } : undefined}
      >
        <div className="s-header-content">
          <button type="button" className="s-icon-btn s-icon-btn--glass" onClick={() => navigate(-1)}>
            <ChevronLeft size={22} />
          </button>

          <div className="s-vendor-brand" onClick={() => navigate(`/store/${vendorId}`, { state: { hideHero: true } })}>
            <img
              src={headerBg || "https://placehold.co/80x80/7c3aed/ffffff/png?text=Store"}
              alt="Logo"
              className="s-brand-logo"
            />
            <div className="s-brand-info">
              <h1>{storeName}</h1>
              <span><MapPin size={10} /> {vendor?.adresse || "Côte d'Ivoire"}</span>
            </div>
          </div>

          {!isDirectContactHero && (
            <button type="button" className="s-icon-btn s-icon-btn--glass" onClick={() => navigate("/cart")}>
              <ShoppingBag size={20} />
              {cart && cart.length > 0 && <span className="s-badge-dot">{cart.length}</span>}
            </button>
          )}
        </div>
      </header>

      {/* --- CONTENU --- */}
      <main className="s-main-scroll" onScroll={handleScroll}>
        <div className="s-content-buffer" />

        <div className="s-store-container">
          {/* COLONNE 1 : ARTICLE EN VEDETTE (HERO) */}
          {heroProduct && (
            <section className="s-hero-card">
              <div className="s-hero-inner">
                <div
                  className="s-hero-visual"
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                >
                  {heroImages.length > 0 ? (
                    <div className="s-modern-gallery">
                      <div className="s-main-image-wrapper">
                        <img src={heroImages[activeImgIndex]} alt={heroProduct.nom} />
                        {heroImages.length > 1 && (
                          <span className="s-slider-counter">{activeImgIndex + 1} / {heroImages.length}</span>
                        )}
                        {heroProduct.unite && !isDirectContactHero && (
                          <span className="s-unit-badge">/{heroProduct.unite}</span>
                        )}
                      </div>

                      {heroImages.length > 1 && (
                        <div className="s-thumbs-grid">
                          {heroImages.map((img, i) => (
                            <button
                              key={i}
                              type="button"
                              className={`s-thumb-btn ${i === activeImgIndex ? "active" : ""}`}
                              onClick={() => setActiveImgIndex(i)}
                            >
                              <img src={img} alt={`miniature ${i + 1}`} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <img src="https://placehold.co/400" alt={heroProduct.nom} style={{ width: "100%", borderRadius: "16px" }} />
                  )}
                </div>

                <div className="s-hero-meta">
                  <div className="s-hero-top-row">
                    {heroProduct.categorie && <span className="s-category-tag">{heroProduct.categorie}</span>}
                  </div>
                  <h2>{heroProduct.nom}</h2>

                  {heroProduct.description && (
                    <div className="s-hero-description">{heroProduct.description}</div>
                  )}

                  <div className="s-hero-price-group">
                    <span className="s-hero-price">{Number(heroProduct.prix || 0).toLocaleString()} F</span>
                    {!isDirectContactHero && <span className="s-hero-unit">/ {heroProduct.unite || 'pièce'}</span>}
                  </div>

                  {/* Bouton adapté : Obtenir le contact (500 F) ou Ajouter au panier */}
                  {isDirectContactHero ? (
                    showVendorPhone ? (
                      <button
                        type="button"
                        className="s-hero-btn"
                        style={{ background: "#25D366" }}
                        onClick={handleOpenVendorWhatsApp}
                      >
                        <PhoneCall size={16} /> Contacter : {vendor?.telephone || heroProduct?.telephone || "Disponible"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="s-hero-btn"
                        style={{ background: "#7c3aed" }}
                        onClick={handleGetContact}
                        disabled={isProcessingPayment}
                      >
                        {isProcessingPayment ? <Loader2 className="animate-spin" size={16} /> : <CreditCard size={16} />}
                        OBTENIR LE CONTACT (500 F)
                      </button>
                    )
                  ) : (
                    <button type="button" className="s-hero-btn" onClick={() => handleAddToCart(heroProduct)}>
                      AJOUTER AU PANIER <Plus size={15} />
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* COLONNE 2 : EXPLORATION DU CATALOGUE */}
          <div className="s-explore-zone">
            <div className="s-sticky-bar">
              <div className="s-search-input">
                <Search size={16} />
                <input
                  type="text"
                  placeholder="Rechercher dans la boutique…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              <div className="s-chips-row">
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`s-chip ${activeCategory === c ? "active" : ""}`}
                    onClick={() => setActiveCategory(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="s-products-grid">
              {filteredProducts.map((p) => {
                const itemType = normalizeType(p);
                const isDirectItem = ["immobilier", "vehicule", "deal_particulier", "particulier"].includes(itemType);

                return (
                  <div key={p.id} className="s-item-card" onClick={() => navigate(`/store/${vendorId}/${p.id}`)}>
                    <div className="s-item-img">
                      <img src={p.images?.[0] || p.image || "https://placehold.co/200"} alt={p.nom} />
                      {p.unite && !isDirectItem && (
                        <span className="s-unit-badge">/{p.unite}</span>
                      )}
                    </div>
                    <div className="s-item-info">
                      <div className="s-item-header">
                        <span className="s-item-cat">{p.categorie}</span>
                      </div>
                      <h3>{p.nom}</h3>
                      <div className="s-item-price-row">
                        <div>
                          <span className="s-price-current">{Number(p.prix || 0).toLocaleString()} F</span>
                          {!isDirectItem && <span className="s-item-unit">/ {p.unite || 'pièce'}</span>}
                        </div>
                        {!isDirectItem && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleAddToCart(p); }}
                            className="s-add-small"
                          >
                            <Plus size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </main>

      {!isDirectContactHero && cart && cart.length > 0 && (
        <div className="s-cart-floating-card" onClick={() => navigate("/cart")}>
          <div className="s-cart-preview">
            <ShoppingBag size={20} />
            <span className="s-cart-total">{totalAmount.toLocaleString()} F</span>
          </div>
          <button type="button" className="s-cart-cta">
            <span>Finaliser</span>
            <ArrowRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}