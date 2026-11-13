import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { doc, getDoc, updateDoc, onSnapshot } from "firebase/firestore";
import { updateProfile } from "firebase/auth";
import { auth, db } from "../firebase";
import { toast } from "react-toastify";
import { 
  User, Mail, Phone, MapPin, Edit2, Save, X, 
  ChevronLeft, Camera, ShieldCheck, Clock, Award, Wallet, ArrowRight
} from "lucide-react";
import ClientFooter from "../components/ClientFooter";
import "./ProfilClient.css";

export default function ProfilClient() {
  const navigate = useNavigate();
  const [userData, setUserData] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clientSolde, setClientSolde] = useState(0);

  const [formData, setFormData] = useState({
    nomComplet: "",
    telephone: "",
    email: "",
    adresse: ""
  });

  // Écoute en temps réel du solde client
  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    const unsubscribeSolde = onSnapshot(doc(db, "users", user.uid), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setClientSolde(Number(data.solde || data.jetons || 0));
      }
    });

    return () => unsubscribeSolde();
  }, []);

  useEffect(() => {
    const loadUserData = async () => {
      try {
        const user = auth.currentUser;
        if (!user) {
          navigate("/acces");
          return;
        }

        const userDoc = await getDoc(doc(db, "users", user.uid));
        
        if (userDoc.exists()) {
          const data = userDoc.data();
          setUserData(data);
          setFormData({
            nomComplet: data.nomComplet || data.nom || "",
            telephone: data.telephone || "",
            email: data.email || "",
            adresse: data.adresse || ""
          });
        }

        setLoading(false);
      } catch (error) {
        console.error("Erreur chargement profil:", error);
        toast.error("Erreur lors du chargement du profil");
        setLoading(false);
      }
    };

    loadUserData();
  }, [navigate]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const user = auth.currentUser;

      const trimmedName = formData.nomComplet.trim().toUpperCase();

      await updateDoc(doc(db, "users", user.uid), {
        nomComplet: trimmedName,
        telephone: formData.telephone,
        adresse: formData.adresse
      });

      await updateProfile(user, {
        displayName: trimmedName
      });

      setUserData({
        ...userData,
        ...formData,
        nomComplet: trimmedName
      });

      setIsEditing(false);
      toast.success("Profil mis à jour avec succès !");
    } catch (error) {
      console.error("Erreur sauvegarde:", error);
      toast.error("Erreur lors de la sauvegarde");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setFormData({
      nomComplet: userData?.nomComplet || userData?.nom || "",
      telephone: userData?.telephone || "",
      email: userData?.email || "",
      adresse: userData?.adresse || ""
    });
    setIsEditing(false);
  };

  if (loading) {
    return (
      <div className="profil-loading">
        <div className="spinner-large"></div>
        <p>Chargement du profil...</p>
      </div>
    );
  }

  return (
    <div className="profil-client-page">
      {/* HEADER */}
      <div className="profil-header">
        <button onClick={() => navigate("/client-home")} className="back-btn" title="Retour">
          <ChevronLeft size={20} />
        </button>
        <h1>Mon Profil Client</h1>
        {!isEditing ? (
          <button onClick={() => setIsEditing(true)} className="edit-btn" title="Modifier">
            <Edit2 size={16} />
          </button>
        ) : (
          <button onClick={handleCancel} className="cancel-btn" title="Annuler">
            <X size={16} />
          </button>
        )}
      </div>

      <div className="profil-scroll-zone">
        {/* AVATAR SECTION */}
        <div className="profile-avatar-card">
          <div className="avatar-wrapper">
            <div className="avatar">
              {userData?.photoProfileURL ? (
                <img src={userData.photoProfileURL} alt="Profile" />
              ) : (
                <User size={32} />
              )}
            </div>
            {isEditing && (
              <button className="change-photo-btn">
                <Camera size={14} />
              </button>
            )}
          </div>
          <div className="profile-info-text">
            <h2 className="profile-name">
              {userData?.nomComplet || userData?.nom || "Client Mambo"}
            </h2>
            <div className="profile-badge">
              <ShieldCheck size={14} />
              <span>Client Vérifié</span>
            </div>
          </div>
        </div>

        {/* BLOC SOLDE & RECHARGEMENT */}
        <div className="profil-solde-card" onClick={() => navigate("/upload-recu")}>
          <div className="solde-left">
            <div className="solde-icon-box">
              <Wallet size={20} />
            </div>
            <div>
              <span className="solde-title">Mon Solde Disponible</span>
              <div className="solde-amount">{clientSolde.toLocaleString()} F ⚡</div>
            </div>
          </div>
          <button className="solde-recharge-action">
            <span>Recharger</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {/* STATISTIQUES */}
        <div className="stats-grid">
          <div className="stat-card">
            <Clock size={22} />
            <div>
              <div className="stat-value">12</div>
              <div className="stat-label">Courses</div>
            </div>
          </div>
          <div className="stat-card">
            <Award size={22} />
            <div>
              <div className="stat-value">4.8</div>
              <div className="stat-label">Note globale</div>
            </div>
          </div>
        </div>

        {/* FORMULAIRE */}
        <div className="profile-form">
          <div className="glass-card">
            <div className="card-header">
              <User size={14} />
              <span>INFORMATIONS PERSONNELLES</span>
            </div>
            
            <div className="input-group">
              <label>Nom et Prénoms</label>
              <div className="input-wrap">
                <User size={16} className="input-icon" />
                <input
                  type="text"
                  className="pro-input"
                  value={formData.nomComplet}
                  onChange={(e) => setFormData({ ...formData, nomComplet: e.target.value.toUpperCase() })}
                  disabled={!isEditing}
                  placeholder="VOTRE NOM COMPLET"
                />
              </div>
            </div>

            <div className="input-group">
              <label>Adresse Email</label>
              <div className="input-wrap">
                <Mail size={16} className="input-icon" />
                <input
                  type="email"
                  className="pro-input disabled"
                  value={formData.email}
                  disabled
                />
              </div>
              <small>L'adresse email ne peut pas être modifiée.</small>
            </div>

            <div className="input-group">
              <label>Téléphone WhatsApp</label>
              <div className="input-wrap">
                <Phone size={16} className="input-icon" />
                <input
                  type="tel"
                  className="pro-input"
                  value={formData.telephone}
                  onChange={(e) => setFormData({ ...formData, telephone: e.target.value })}
                  disabled={!isEditing}
                  placeholder="0700000000"
                />
              </div>
            </div>

            <div className="input-group">
              <label>Adresse de livraison principale</label>
              <div className="input-wrap">
                <MapPin size={16} className="input-icon" />
                <input
                  type="text"
                  className="pro-input"
                  value={formData.adresse}
                  onChange={(e) => setFormData({ ...formData, adresse: e.target.value })}
                  disabled={!isEditing}
                  placeholder="Votre adresse (ex: Cocody)"
                />
              </div>
            </div>
          </div>

          {isEditing && (
            <button 
              onClick={handleSave} 
              disabled={saving}
              className="btn-sticky"
            >
              {saving ? (
                <>
                  <div className="spinner-small"></div>
                  <span>Enregistrement...</span>
                </>
              ) : (
                <>
                  <Save size={18} />
                  <span>Enregistrer les modifications</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <ClientFooter />
    </div>
  );
}