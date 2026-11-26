/* CampusPulse OS — Native Capacitor Bridge (bundled via esbuild, safe no-op on web) */

import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Keyboard } from '@capacitor/keyboard';
import { Network } from '@capacitor/network';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

export function isNative() {
  return Capacitor.isNativePlatform();
}

export function getPlatform() {
  return Capacitor.getPlatform(); // 'android' | 'ios' | 'web'
}

export function getDefaultApiOrigin() {
  const platform = getPlatform();
  if (platform === 'android') {
    return 'http://10.0.2.2:8000';
  }
  if (platform === 'ios') {
    return 'http://127.0.0.1:8000';
  }
  return window.location.origin;
}

export async function initNativeShell({ onBackButton, onNetworkChange, onDeepLink } = {}) {
  if (!isNative()) {
    window.addEventListener('online', () => onNetworkChange?.(true));
    window.addEventListener('offline', () => onNetworkChange?.(false));
    return;
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {}

  try {
    const status = await Network.getStatus();
    onNetworkChange?.(status.connected);
    Network.addListener('networkStatusChange', (s) => {
      onNetworkChange?.(s.connected);
    });
  } catch {}

  try {
    Keyboard.addListener('keyboardWillShow', (info) => {
      document.body.classList.add('keyboard-open');
      document.documentElement.style.setProperty('--keyboard-height', `${info.keyboardHeight || 0}px`);
      const active = document.activeElement;
      if (active && typeof active.scrollIntoView === 'function') {
        setTimeout(() => active.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      }
    });
    Keyboard.addListener('keyboardWillHide', () => {
      document.body.classList.remove('keyboard-open');
      document.documentElement.style.setProperty('--keyboard-height', '0px');
    });
  } catch {}

  try {
    App.addListener('backButton', ({ canGoBack }) => {
      if (onBackButton) {
        const handled = onBackButton();
        if (handled) return;
      }
      if (canGoBack) {
        window.history.back();
      } else {
        App.exitApp();
      }
    });

    App.addListener('appUrlOpen', ({ url }) => {
      if (url && onDeepLink) {
        onDeepLink(url);
      }
    });
  } catch {}

  try {
    await SplashScreen.hide();
  } catch {}
}

export async function syncStatusBarTheme(isDark) {
  if (!isNative()) return;
  try {
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    if (getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: isDark ? '#020617' : '#f8fafc' });
    }
  } catch {}
}

export async function captureEvidencePhoto(source = 'prompt') {
  if (!isNative()) return null;
  const srcMap = {
    camera: CameraSource.Camera,
    photos: CameraSource.Photos,
    prompt: CameraSource.Prompt,
  };
  const photo = await Camera.getPhoto({
    quality: 85,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: srcMap[source] || CameraSource.Prompt,
    correctOrientation: true,
    width: 1600,
  });
  if (!photo || !photo.dataUrl) return null;

  const res = await fetch(photo.dataUrl);
  const blob = await res.blob();
  const ext = photo.format === 'png' ? 'png' : photo.format === 'webp' ? 'webp' : 'jpg';
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return new File([blob], `evidence_${Date.now()}.${ext}`, { type: mime });
}

export async function shareContent({ title, text, url }) {
  if (isNative()) {
    await Share.share({ title, text, url });
    return true;
  }
  if (navigator.share) {
    await navigator.share({ title, text, url });
    return true;
  }
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(`${title}\n${text}${url ? `\n${url}` : ''}`);
    return 'copied';
  }
  return false;
}
