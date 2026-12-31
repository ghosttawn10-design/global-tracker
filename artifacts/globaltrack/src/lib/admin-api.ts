const configuredApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

export const API_BASE =
  (configuredApiBase
    ? configuredApiBase.replace(/\/+$/, "").replace(/\/api$/, "")
    : window.location.origin.replace(/\/+$/, "")) + "/api";

export function getAdminAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  try {
    const token = localStorage.getItem("admin_token");
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // ignore storage errors
  }
  return headers;
}

export async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const baseHeaders =
    init.headers instanceof Headers
      ? Object.fromEntries(init.headers.entries())
      : (init.headers as Record<string, string> | undefined);

  return fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: getAdminAuthHeaders(baseHeaders),
  });
}

export async function uploadStorageFile(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_BASE}/storage/uploads`, {
    method: "POST",
    credentials: "include",
    body: formData,
  });
  if (!res.ok) throw new Error("Failed to upload file");
  const { id, publicUrl, url } = await res.json();
  return id ? `${API_BASE}/storage/public-objects/${id}` : publicUrl ?? url;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeAdminPush(): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error("Push notifications are not supported on this browser.");
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was denied. Please enable it in your browser settings.");
  }

  const reg = (await registerServiceWorker()) ?? (await navigator.serviceWorker.ready);
  await navigator.serviceWorker.ready;

  const keyRes = await fetch(`${API_BASE}/push/public-key`);
  if (!keyRes.ok) throw new Error("Could not fetch push notification key.");
  const { publicKey } = (await keyRes.json()) as { publicKey: string };

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = sub.toJSON();
  const saveRes = await adminFetch("/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: json.keys,
    }),
  });

  if (!saveRes.ok) {
    throw new Error("Failed to save push subscription on server.");
  }

  return sub;
}

export async function unsubscribeAdminPush(): Promise<void> {
  const sub = await getCurrentPushSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  try {
    await adminFetch("/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    });
  } finally {
    await sub.unsubscribe();
  }
}

export async function getAdminPushStatus(): Promise<{
  configured: boolean;
  publicKey: string;
  subscriptionCount: number;
  currentSubscribed: boolean;
}> {
  const sub = await getCurrentPushSubscription();
  const q = sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : "";
  const res = await adminFetch(`/push/status${q}`);
  if (!res.ok) throw new Error("Failed to load push status");
  return res.json();
}

export async function sendTestAdminPush(): Promise<{ sent: number; failed: number; removed: number }> {
  const res = await adminFetch("/push/test", { method: "POST" });
  if (!res.ok) throw new Error("Failed to send test notification");
  return res.json();
}
