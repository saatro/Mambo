import React from 'react';
import { ShoppingBag, Coins, Plus, User } from 'lucide-react';

export default function VendeurHeader({ user, pendingCount = 0, onProfileClick, onBellClick, onOpenRecharge }) {
  const boutiqueNom = user?.nomBoutique || user?.enseigne || user?.nomComplet || "Ma Boutique";
  const boutiqueLogo = user?.photoURL || user?.logo || "https://ui-avatars.com/api/?name=Boutique&background=6d28d9&color=fff";
  const soldeJetons = Number(user?.jetons || 0);

  return (
    <header style={{
      background: '#ffffff',
      borderBottom: '1px solid #e2e8f0',
      padding: '55px 13px',
      position: 'sticky',
      top: '0px',
      marginBottom: '10px',
      zIndex: 100,
      boxShadow: '0 2px 10px rgba(0, 0, 0, 0.03)',
      width: '100%',
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        maxWidth: '1200px',
        margin: '0 auto',
      }}>
        {/* Profil Vendeur (Logo & Nom) */}
        <div 
          onClick={onProfileClick}
          style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
        >
          <div style={{
            position: 'relative',
            width: '50px',
            height: '50px',
            borderRadius: '12px',
            overflow: 'hidden',
            border: '1px solid #e2e8f0',
            flexShrink: 0,
          }}>
            <img src={boutiqueLogo} alt={boutiqueNom} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <span style={{
              position: 'absolute',
              bottom: '1px',
              right: '2px',
              width: '10px',
              height: '10px',
              background: '#10b981',
              border: '2px solid #ffffff',
              borderRadius: '50%',
            }}></span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <h2 style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a', margin: 0, lineHeight: 1.2 }}>{boutiqueNom}</h2>
            <span style={{ fontSize: '11px', fontWeight: '600', color: '#6d28d9' }}>Vendeur Vérifié</span>
          </div>
        </div>

        {/* Action Solde de Jetons & Notifications */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* Badge Solde Jetons */}
          <div 
            onClick={onOpenRecharge}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#f3e8ff',
              border: '1px solid #d8b4fe',
              padding: '4px 8px 4px 10px',
              borderRadius: '20px',
              cursor: 'pointer',
            }}
          >
            <Coins size={13} style={{ color: '#6d28d9' }} />
            <span style={{ fontSize: '12px', fontWeight: '800', color: '#6d28d9' }}>{soldeJetons.toLocaleString()}</span>
            <button type="button" title="Recharger avec Wave" style={{
              background: '#6d28d9',
              color: '#ffffff',
              border: 'none',
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}>
              <Plus size={12} />
            </button>
          </div>

          {/* Bouton Ventes / Notifications */}
          <button type="button" onClick={onBellClick} style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            width: '38px',
            height: '38px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            color: '#0f172a',
            cursor: 'pointer',
          }}>
            <ShoppingBag size={20} />
            {pendingCount > 0 && (
              <span style={{
                position: 'absolute',
                top: '-4px',
                right: '-4px',
                background: '#ef4444',
                color: '#ffffff',
                fontSize: '10px',
                fontWeight: '800',
                minWidth: '18px',
                height: '18px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2px solid #ffffff',
              }}>{pendingCount}</span>
            )}
          </button>

          {/* Bouton Profil */}
          <button type="button" onClick={onProfileClick} style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            width: '38px',
            height: '38px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#0f172a',
            cursor: 'pointer',
          }}>
            <User size={20} />
          </button>
        </div>
      </div>
    </header>
  );
}