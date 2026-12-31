import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import {
  Search,
  Send,
  Loader2,
  MessageCircle,
  Bell,
  BellOff,
  BellRing,
  ArrowLeft,
  ExternalLink,
  Trash2,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  adminFetch,
  isPushSupported,
  isIosDevice,
  isStandalonePwa,
  getAdminPushStatus,
  subscribeAdminPush,
  unsubscribeAdminPush,
  sendTestAdminPush,
} from "@/lib/admin-api";

interface ConversationSummary {
  shipmentId: number;
  trackingNumber: string;
  recipientName: string;
  senderName: string;
  origin: string;
  destination: string;
  currentStatus: string;
  currentLocation: string;
  unreadCount: number;
  messageCount: number;
  lastMessage: string | null;
  lastSenderType: string | null;
  lastMessageAt: string | null;
  updatedAt: string;
}

interface ChatMessage {
  id: number;
  shipmentId: number;
  trackingNumber: string;
  senderType: "customer" | "support" | string;
  message: string;
  readByCustomer: boolean;
  readByAdmin: boolean;
  createdAt: string;
}

interface ThreadResponse {
  shipment: {
    id: number;
    trackingNumber: string;
    recipientName: string;
    senderName: string;
    origin: string;
    destination: string;
    currentStatus: string;
    currentLocation: string;
  };
  messages: ChatMessage[];
}

const STATUS_BADGES: Record<string, string> = {
  pending: "bg-yellow-500/15 text-yellow-500 border-yellow-500/25",
  in_transit: "bg-blue-500/15 text-blue-500 border-blue-500/25",
  out_for_delivery: "bg-orange-500/15 text-orange-500 border-orange-500/25",
  delivered: "bg-primary/15 text-primary border-primary/25",
  delayed: "bg-red-500/15 text-red-500 border-red-500/25",
  stopped: "bg-slate-500/15 text-slate-500 border-slate-500/25",
};

function formatTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function AdminChat() {
  const { toast } = useToast();
  const [location] = useLocation();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedTracking, setSelectedTracking] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("number") ?? "";
  });
  const [thread, setThread] = useState<ThreadResponse | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "active">("all");
  const [draft, setDraft] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);

  // Push notification state
  const pushSupported = isPushSupported();
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushSubCount, setPushSubCount] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const prevMsgCountRef = useRef(0);

  // Sync URL query param if navigated from push notification click or shipments page
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const num = params.get("number");
    if (num) setSelectedTracking(num);
  }, [location]);

  const loadConversations = useCallback(async (showLoading = false) => {
    if (showLoading) setLoadingList(true);
    try {
      const res = await adminFetch("/chat/admin/conversations");
      if (!res.ok) return;
      const data = (await res.json()) as { conversations: ConversationSummary[] };
      setConversations(data.conversations ?? []);
    } catch {
      // ignore poll failure
    } finally {
      if (showLoading) setLoadingList(false);
    }
  }, []);

  const loadThread = useCallback(
    async (trackingNumber: string, markRead = true, showLoading = false) => {
      if (!trackingNumber) {
        setThread(null);
        return;
      }
      if (showLoading) setLoadingThread(true);
      try {
        const res = await adminFetch(
          `/chat/admin/threads/${encodeURIComponent(trackingNumber)}${markRead ? "?markRead=1" : ""}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as ThreadResponse;
        setThread(data);
        if (markRead) {
          setConversations((prev) =>
            prev.map((c) =>
              c.trackingNumber === trackingNumber ? { ...c, unreadCount: 0 } : c,
            ),
          );
          window.dispatchEvent(new Event("gt-chat-unread-updated"));
        }
      } catch {
        // ignore poll failure
      } finally {
        if (showLoading) setLoadingThread(false);
      }
    },
    [],
  );

  const loadPushStatus = useCallback(async () => {
    if (!pushSupported) return;
    try {
      const status = await getAdminPushStatus();
      setPushSubscribed(status.currentSubscribed);
      setPushSubCount(status.subscriptionCount);
    } catch {
      // ignore
    }
  }, [pushSupported]);

  useEffect(() => {
    loadConversations(true);
    loadPushStatus();
  }, [loadConversations, loadPushStatus]);

  useEffect(() => {
    if (selectedTracking) {
      prevMsgCountRef.current = 0;
      loadThread(selectedTracking, true, true);
    } else {
      setThread(null);
    }
  }, [selectedTracking, loadThread]);

  // Poll inbox + active thread
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadConversations(false);
      if (selectedTracking) {
        loadThread(selectedTracking, true, false);
      }
    }, 6000);
    return () => window.clearInterval(id);
  }, [selectedTracking, loadConversations, loadThread]);

  // Auto-scroll active thread
  useEffect(() => {
    const count = thread?.messages?.length ?? 0;
    if (count !== prevMsgCountRef.current) {
      const el = scrollRef.current;
      if (el) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
      prevMsgCountRef.current = count;
    }
  }, [thread?.messages?.length]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || !selectedTracking || sending) return;

    setSending(true);
    try {
      const res = await adminFetch(
        `/chat/admin/threads/${encodeURIComponent(selectedTracking)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        },
      );
      if (!res.ok) {
        toast({ title: "Failed to send message", variant: "destructive" });
        return;
      }
      const data = (await res.json()) as { message: ChatMessage };
      setThread((prev) =>
        prev ? { ...prev, messages: [...prev.messages, data.message] } : prev,
      );
      setDraft("");
      loadConversations(false);
      window.dispatchEvent(new Event("gt-chat-unread-updated"));
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: number) => {
    if (!confirm("Delete this message?")) return;
    try {
      const res = await adminFetch(`/chat/admin/messages/${msgId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setThread((prev) =>
          prev
            ? { ...prev, messages: prev.messages.filter((m) => m.id !== msgId) }
            : prev,
        );
        loadConversations(false);
      }
    } catch {
      toast({ title: "Could not delete message", variant: "destructive" });
    }
  };

  const handleTogglePush = async () => {
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        await unsubscribeAdminPush();
        toast({ title: "Push notifications disabled on this device" });
      } else {
        await subscribeAdminPush();
        toast({
          title: "Push notifications enabled",
          description: "You'll be alerted whenever a customer sends a message.",
        });
      }
      await loadPushStatus();
    } catch (err: any) {
      toast({
        title: "Notification setup failed",
        description: err?.message ?? "Please allow notifications in your browser settings.",
        variant: "destructive",
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushBusy(true);
    try {
      const res = await sendTestAdminPush();
      toast({
        title: res.sent > 0 ? "Test notification sent" : "No subscribed devices",
        description:
          res.sent > 0
            ? `Delivered to ${res.sent} device${res.sent === 1 ? "" : "s"}.`
            : "Enable push notifications on this device first.",
      });
    } catch {
      toast({ title: "Test failed", variant: "destructive" });
    } finally {
      setPushBusy(false);
    }
  };

  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  const filtered = conversations.filter((c) => {
    if (filter === "unread" && c.unreadCount === 0) return false;
    if (filter === "active" && c.messageCount === 0) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.trackingNumber.toLowerCase().includes(q) ||
      c.recipientName.toLowerCase().includes(q) ||
      c.senderName.toLowerCase().includes(q) ||
      c.destination.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-4 md:p-6 h-[calc(100vh-3.5rem)] flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap shrink-0">
        <div>
          <h1 className="text-xl md:text-2xl font-bold flex items-center gap-2">
            Live Chat
            {totalUnread > 0 && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-red-500 text-white">
                {totalUnread}
              </span>
            )}
          </h1>
          <p className="text-muted-foreground text-sm">
            Message any tracking code — customers see replies as Support (never "Admin").
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {pushSupported ? (
            <>
              <Button
                type="button"
                variant={pushSubscribed ? "outline" : "default"}
                size="sm"
                onClick={handleTogglePush}
                disabled={pushBusy}
                className="gap-1.5"
              >
                {pushBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : pushSubscribed ? (
                  <BellRing className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <BellOff className="h-3.5 w-3.5" />
                )}
                {pushSubscribed ? "Alerts On" : "Enable Alerts"}
              </Button>
              {pushSubscribed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleTestPush}
                  disabled={pushBusy}
                  className="gap-1.5 text-xs"
                  title={`${pushSubCount} device(s) subscribed`}
                >
                  <Bell className="h-3.5 w-3.5" />
                  Test
                </Button>
              )}
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                toast({
                  title:
                    isIosDevice() && !isStandalonePwa()
                      ? "Add to Home Screen first"
                      : "Push alerts unavailable",
                  description:
                    isIosDevice() && !isStandalonePwa()
                      ? "On iPhone/iPad, tap Share → Add to Home Screen, then open GlobalTrack from your Home Screen and hold the logo for 5 seconds to open Admin and enable alerts."
                      : "Your current browser does not support Web Push notifications. Try Chrome, Edge, or Safari (installed PWA).",
                })
              }
              className="gap-1.5 text-xs"
            >
              <BellOff className="h-3.5 w-3.5" />
              Alerts Info
            </Button>
          )}
        </div>
      </div>

      {!pushSubscribed && (
        <div className="rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="text-xs text-foreground/90 flex items-center gap-2 min-w-0">
            <Bell className="h-4 w-4 text-primary shrink-0" />
            <span>
              {pushSupported
                ? "Turn on push notifications to get instant alerts whenever a customer messages you."
                : isIosDevice() && !isStandalonePwa()
                ? "On iPhone/iPad: tap Share → Add to Home Screen, open the app icon, then hold the logo 5s for Admin to turn on push alerts."
                : "Push notifications are not available in this browser window."}
            </span>
          </div>
          {pushSupported && (
            <Button
              type="button"
              size="sm"
              onClick={handleTogglePush}
              disabled={pushBusy}
              className="h-7 text-xs shrink-0 gap-1"
            >
              {pushBusy && <Loader2 className="h-3 w-3 animate-spin" />}
              Allow Alerts
            </Button>
          )}
        </div>
      )}

      {/* Main Inbox Container */}
      <div className="flex-1 min-h-0 rounded-2xl border border-border bg-card overflow-hidden grid md:grid-cols-[340px_1fr]">
        {/* Conversation List */}
        <div
          className={`flex flex-col min-h-0 border-r border-border ${
            selectedTracking ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="p-3 border-b border-border space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tracking code or name..."
                className="pl-8 h-9 text-xs"
              />
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  { id: "all", label: "All Shipments" },
                  { id: "active", label: "With Chat" },
                  { id: "unread", label: `Unread${totalUnread > 0 ? ` (${totalUnread})` : ""}` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    filter === tab.id
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/50">
            {loadingList ? (
              <div className="p-8 flex items-center justify-center text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No matching shipments found.
              </div>
            ) : (
              filtered.map((c) => {
                const isSelected = c.trackingNumber === selectedTracking;
                return (
                  <button
                    key={c.shipmentId}
                    type="button"
                    onClick={() => setSelectedTracking(c.trackingNumber)}
                    className={`w-full text-left px-3.5 py-3 hover:bg-muted/40 transition-colors flex flex-col gap-1 ${
                      isSelected ? "bg-primary/10 border-l-2 border-l-primary" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-xs truncate">
                        {c.trackingNumber}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {c.lastMessageAt && (
                          <span className="text-[10px] text-muted-foreground">
                            {formatTime(c.lastMessageAt)}
                          </span>
                        )}
                        {c.unreadCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                            {c.unreadCount > 9 ? "9+" : c.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground truncate">
                        {c.recipientName}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[9px] px-1.5 py-0 capitalize border ${STATUS_BADGES[c.currentStatus] ?? ""}`}
                      >
                        {c.currentStatus.replace(/_/g, " ")}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {c.lastMessage
                        ? `${c.lastSenderType === "support" ? "Support: " : ""}${c.lastMessage}`
                        : "No messages yet — tap to leave a note"}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Thread */}
        <div
          className={`flex flex-col min-h-0 ${
            selectedTracking ? "flex" : "hidden md:flex"
          }`}
        >
          {!selectedTracking ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-muted-foreground">
              <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mb-3">
                <MessageCircle className="h-7 w-7" />
              </div>
              <p className="font-semibold text-foreground mb-1">Select a shipment</p>
              <p className="text-xs max-w-xs">
                Pick any tracking code from the left to read customer replies or leave a message waiting for them before they open the tracking page.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3 shrink-0 bg-card">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 md:hidden shrink-0"
                    onClick={() => setSelectedTracking("")}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Package className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm truncate">
                        {selectedTracking}
                      </span>
                      {thread?.shipment && (
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-1.5 py-0 capitalize border ${
                            STATUS_BADGES[thread.shipment.currentStatus] ?? ""
                          }`}
                        >
                          {thread.shipment.currentStatus.replace(/_/g, " ")}
                        </Badge>
                      )}
                    </div>
                    {thread?.shipment && (
                      <p className="text-xs text-muted-foreground truncate">
                        {thread.shipment.recipientName} · {thread.shipment.destination}
                      </p>
                    )}
                  </div>
                </div>
                <a
                  href={`/track?number=${encodeURIComponent(selectedTracking)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0"
                >
                  <Button variant="outline" size="sm" className="gap-1.5 text-xs h-8">
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">View Tracking</span>
                  </Button>
                </a>
              </div>

              {/* Messages */}
              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto p-4 space-y-3 bg-background/50"
              >
                {loadingThread && !thread ? (
                  <div className="h-full flex items-center justify-center text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : (thread?.messages.length ?? 0) === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6">
                    <p className="text-sm font-medium text-foreground mb-1">
                      Start a message for {selectedTracking}
                    </p>
                    <p className="text-xs text-muted-foreground max-w-sm">
                      Any message you send here will be waiting immediately with a red unread badge when the customer opens this tracking code.
                    </p>
                  </div>
                ) : (
                  thread!.messages.map((msg) => {
                    const isSupport = msg.senderType === "support";
                    return (
                      <div
                        key={msg.id}
                        className={`group flex flex-col ${
                          isSupport ? "items-end" : "items-start"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-1 px-1">
                          <span className="text-[10px] font-medium text-muted-foreground">
                            {isSupport ? "Sent as Support" : "Customer"}
                          </span>
                          <span className="text-[10px] text-muted-foreground/60">
                            · {formatTime(msg.createdAt)}
                          </span>
                          {isSupport && (
                            <span className="text-[10px] text-muted-foreground/70">
                              · {msg.readByCustomer ? "Seen" : "Waiting"}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 max-w-[85%]">
                          {isSupport && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(msg.id)}
                              className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity p-1 shrink-0"
                              title="Delete message"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <div
                            className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                              isSupport
                                ? "bg-primary text-white rounded-br-md"
                                : "bg-card border border-border text-foreground rounded-bl-md"
                            }`}
                          >
                            {msg.message}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSend}
                className="p-3 border-t border-border bg-card shrink-0"
              >
                <div className="flex items-center gap-2">
                  <Input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={`Send a support update for ${selectedTracking}...`}
                    maxLength={2000}
                    className="h-10 rounded-xl text-sm"
                    disabled={sending}
                  />
                  <Button
                    type="submit"
                    className="h-10 px-4 rounded-xl gap-1.5 shrink-0"
                    disabled={sending || !draft.trim()}
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    <span className="hidden sm:inline">Send</span>
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
