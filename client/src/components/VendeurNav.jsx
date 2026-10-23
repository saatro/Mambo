import React from 'react';
import { Package, ShoppingBag, MessageSquare, User } from 'lucide-react';

const styles = {
  bottomNav: {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    height: '64px',
    backgroundColor: '#ffffff',
    borderTop: '1px solid #f1f5f9',
    display: 'flex',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingBottom: 'env(safe-area-inset-bottom)',
    boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.05)',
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
    position: 'relative',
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
  badgeCount: {
    position: 'absolute',
    top: '-4px',
    right: '-6px',
    background: '#ef4444',
    color: '#ffffff',
    fontSize: '8px',
    fontWeight: '900',
    borderRadius: '8px',
    padding: '2px 3px',
    border: '2px solid #ffffff',
    minWidth: '17px',
    boxShadow: '0 2px 6px rgba(239, 68, 68, 0.4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    inset: '-1px',
    borderRadius: '12px',
    border: '2px solid #ff9800',
    animation: 'mambo-ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite',
    opacity: 0.5,
  }
};

export default function VendeurNav({ activeTab, setActiveTab, unreadCount = 0 }) {
  return (
    <nav style={styles.bottomNav}>
      <button 
        style={{ ...styles.navButton, ...(activeTab === 'stock' ? styles.activeNavButton : {}) }} 
        onClick={() => setActiveTab('stock')}
      >
        <Package size={22} strokeWidth={activeTab === 'stock' ? 2.5 : 1.8} />
        <span style={styles.navLabel}>Stock</span>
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
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {unreadCount > 0 && <span style={styles.pulseRing}></span>}
          <MessageSquare size={22} strokeWidth={activeTab === 'messagerie' ? 2.5 : 1.8} />
          {unreadCount > 0 && (
            <span style={styles.badgeCount}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>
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
  );
}