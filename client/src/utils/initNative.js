import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';

export async function initNativeApp() {
  // Ne rien faire si on est dans un navigateur web classique
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  // 1. Configuration de la barre de statut (empêche le chevauchement sur le logo)
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: '#FFFFFF' });
    await StatusBar.setStyle({ style: Style.Light });
  } catch (err) {
    console.warn('StatusBar init error:', err);
  }

  // 2. Demande d'autorisation pour les notifications locales
  try {
    const localPerm = await LocalNotifications.checkPermissions();
    if (localPerm.display !== 'granted') {
      await LocalNotifications.requestPermissions();
    }
  } catch (err) {
    console.warn('LocalNotifications init error:', err);
  }

  // 3. Listeners push (enregistrés en amont pour ne rien perdre)
  try {
    PushNotifications.addListener('registration', (token) => {
      console.log('Push registration token:', token.value);
      // À envoyer à votre backend si vous gérez les push ciblés par utilisateur/livreur
    });

    PushNotifications.addListener('registrationError', (error) => {
      console.error('Push registration error:', error);
    });

    PushNotifications.addListener('pushNotificationReceived', (notification) => {
      console.log('Notification reçue au premier plan:', notification);
    });

    PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
      console.log('Action sur notification:', notification);
    });
  } catch (err) {
    console.warn('PushNotifications listeners error:', err);
  }

  // 4. Demande d'autorisation et enregistrement FCM (protégé individuellement)
  try {
    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt') {
      permStatus = await PushNotifications.requestPermissions();
    }

    if (permStatus.receive === 'granted') {
      await PushNotifications.register();
    }
  } catch (err) {
    console.warn('PushNotifications register error:', err);
  }
}