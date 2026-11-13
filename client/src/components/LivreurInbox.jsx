// src/pages/LivreurInbox.jsx
import React, { useState, useEffect, useRef } from 'react';
import { db, auth } from '../firebase';
import { collection, query, where, orderBy, onSnapshot, addDoc, serverTimestamp, updateDoc, doc } from 'firebase/firestore';
import { ArrowLeft, Inbox, Send } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import './LivreurInbox.css';

export default function LivreurInbox() {
    const navigate = useNavigate();
    const currentUser = auth.currentUser;

    const [messages, setMessages] = useState([]);
    const [inputText, setInputText] = useState('');
    const [loading, setLoading] = useState(true);
    const messagesEndRef = useRef(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    // Écoute en temps réel des messages in-app pour le livreur connecté
    useEffect(() => {
        if (!currentUser) {
            setLoading(false);
            return;
        }

        const messagesRef = collection(db, 'inAppMessages');
        const q = query(
            messagesRef,
            where('receiverId', '==', currentUser.uid),
            orderBy('createdAt', 'asc')
        );

        const unsubscribe = onSnapshot(q, (snapshot) => {
            const fetchedMessages = snapshot.docs.map(docSnap => ({
                id: docSnap.id,
                ...docSnap.data()
            }));
            setMessages(fetchedMessages);
            setLoading(false);

            // Marquer les messages comme lus automatiquement
            snapshot.docs.forEach(async (document) => {
                if (document.data().read === false) {
                    try {
                        await updateDoc(doc(db, 'inAppMessages', document.id), { read: true });
                    } catch (err) {
                        console.error("Erreur mise à jour lecture message :", err);
                    }
                }
            });
        }, (error) => {
            console.error("Erreur lors de la récupération des messages Livreur :", error);
            setLoading(false);
        });

        return () => unsubscribe();
    }, [currentUser]);

    const handleSendMessage = async (e) => {
        e.preventDefault();
        if (!inputText.trim() || !currentUser) return;

        try {
            await addDoc(collection(db, 'inAppMessages'), {
                text: inputText.trim(),
                senderId: currentUser.uid,
                senderName: currentUser.displayName || 'Livreur',
                receiverId: 'support',
                read: false,
                createdAt: serverTimestamp()
            });
            setInputText('');
        } catch (error) {
            console.error("Erreur lors de l'envoi du message livreur :", error);
        }
    };

    return (
        <div className="livreur-inbox-root">
            {/* Header harmonisé Mambo */}
            <div className="livreur-inbox-header">
                <button 
                    onClick={() => navigate(-1)} 
                    className="livreur-inbox-back-btn"
                    type="button"
                >
                    <ArrowLeft size={18} /> Retour
                </button>
                <div className="livreur-inbox-title-group">
                    <Inbox size={20} />
                    <h2>Messagerie Support</h2>
                </div>
                <div style={{ width: '40px' }} /> {/* Espaceur pour centrer le titre */}
            </div>

            {/* Corps des messages */}
            <div className="livreur-inbox-messages-area">
                {loading ? (
                    <div className="livreur-inbox-loading">
                        <p>Chargement de vos messages...</p>
                    </div>
                ) : messages.length === 0 ? (
                    <div className="livreur-inbox-empty">
                        <Inbox size={48} />
                        <p>Aucun message pour le moment.</p>
                        <span>Vos échanges avec le support Mambo apparaîtront ici.</span>
                    </div>
                ) : (
                    messages.map((msg) => {
                        const isMe = msg.senderId === currentUser?.uid;

                        return (
                            <div key={msg.id} className={`livreur-msg-row ${isMe ? 'sent' : 'received'}`}>
                                <div className={`livreur-msg-bubble ${isMe ? 'sent' : 'received'}`}>
                                    {!isMe && (
                                        <span className="livreur-msg-sender">
                                            {msg.senderName || 'Support / Admin'}
                                        </span>
                                    )}
                                    <p>{msg.text}</p>
                                    <span className="livreur-msg-time">
                                        {msg.createdAt?.toDate ? new Date(msg.createdAt.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'À l\'instant'}
                                    </span>
                                </div>
                            </div>
                        );
                    })
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Formulaire d'envoi */}
            <form onSubmit={handleSendMessage} className="livreur-inbox-form">
                <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="Écrivez votre message au support..."
                />
                <button
                    type="submit"
                    className="livreur-send-btn"
                    disabled={!inputText.trim()}
                >
                    <Send size={16} />
                </button>
            </form>
        </div>
    );
}