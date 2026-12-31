import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { MessageCircle, X, Send, Loader2, Headset } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_BASE } from "@/lib/admin-api";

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

interface ChatResponse {
  trackingNumber: string;
  shipmentId: number;
  companyName: string;
  unreadCount: number;
  messages: ChatMessage[];
}

function formatMessageTime(iso: string): string {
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
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TrackingLiveChat({ trackingNumber }: { trackingNumber: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [companyName, setCompanyName] = useState("Support");
  const [unreadCount, setUnreadCount] = useState(0);
  const [dismissedTeaser, setDismissedTeaser] = useState(false);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openRef = useRef(open);
  openRef.current = open;
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);

  const fetchMessages = useCallback(
    async (markRead: boolean, showLoading = false) => {
      if (!trackingNumber) return;
      if (showLoading) setLoading(true);
      try {
        const res = await fetch(
          `${API_BASE}/chat/${encodeURIComponent(trackingNumber)}${markRead ? "?markRead=1" : ""}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as ChatResponse;
        setMessages(data.messages ?? []);
        if (data.companyName) setCompanyName(data.companyName);
        setUnreadCount(markRead ? 0 : data.unreadCount ?? 0);
        if (!markRead && (data.unreadCount ?? 0) > 0) {
          setDismissedTeaser(false);
        }
        setError(null);
      } catch {
        // silent background poll failure
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [trackingNumber],
  );

  // Reset state when tracking number changes
  useEffect(() => {
    setOpen(false);
    setMessages([]);
    setUnreadCount(0);
    setDismissedTeaser(false);
    setDraft("");
    setError(null);
    prevCountRef.current = 0;
    fetchMessages(false, true);
  }, [trackingNumber, fetchMessages]);

  // Poll messages (faster when open, slower when closed to keep unread badge fresh)
  useEffect(() => {
    if (!trackingNumber) return;
    const intervalMs = open ? 5000 : 12000;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchMessages(openRef.current, false);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [trackingNumber, open, fetchMessages]);

  // Mark read immediately when opening chat
  useEffect(() => {
    if (open && unreadCount > 0) {
      fetchMessages(true, false);
    }
  }, [open, unreadCount, fetchMessages]);

  // Auto-scroll to newest message
  useEffect(() => {
    if (open && (messages.length !== prevCountRef.current || prevCountRef.current === 0)) {
      const el = scrollRef.current;
      if (el) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    }
    prevCountRef.current = messages.length;
  }, [open, messages.length]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_BASE}/chat/${encodeURIComponent(trackingNumber)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.message ?? "Failed to send message. Please try again.");
        return;
      }
      const data = (await res.json()) as { message: ChatMessage };
      setMessages((prev) => [...prev, data.message]);
      setDraft("");
      setUnreadCount(0);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const latestSupportMsg = [...messages]
    .reverse()
    .find((m) => m.senderType === "support");

  return (
    <div className="fixed bottom-6 right-5 z-[1200] flex flex-col items-end gap-3">
      {/* Chat Panel */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className="w-[calc(100vw-2.5rem)] sm:w-[370px] h-[500px] max-h-[75vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3.5 bg-primary text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <Headset className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm leading-tight truncate">
                    {companyName}
                  </div>
                  <div className="text-[11px] text-white/85 flex items-center gap-1.5 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-200 inline-block" />
                    <span className="font-mono truncate">{trackingNumber}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
                aria-label="Close chat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Messages */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-3 bg-background/60"
            >
              {loading && messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6">
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-3">
                    <MessageCircle className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold mb-1">Questions about your package?</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Send a message about shipment{" "}
                    <span className="font-mono font-medium text-foreground">{trackingNumber}</span>{" "}
                    and our support team will reply right here.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isCustomer = msg.senderType === "customer";
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isCustomer ? "items-end" : "items-start"}`}
                    >
                      {!isCustomer && (
                        <span className="text-[10px] font-medium text-muted-foreground mb-1 px-1">
                          Support Reply
                        </span>
                      )}
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                          isCustomer
                            ? "bg-primary text-white rounded-br-md"
                            : "bg-card border border-border text-foreground rounded-bl-md"
                        }`}
                      >
                        {msg.message}
                      </div>
                      <span className="text-[10px] text-muted-foreground/75 mt-1 px-1">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="p-3 border-t border-border bg-card shrink-0 space-y-1.5"
            >
              {error && (
                <p className="text-[11px] text-destructive px-1">{error}</p>
              )}
              <div className="flex items-center gap-2">
                <Input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a message..."
                  maxLength={2000}
                  className="h-10 rounded-xl text-sm"
                  disabled={sending}
                />
                <Button
                  type="submit"
                  size="icon"
                  className="h-10 w-10 rounded-xl shrink-0"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Unread Message Teaser Pill */}
      <AnimatePresence>
        {!open && unreadCount > 0 && !dismissedTeaser && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            className="relative max-w-[260px] bg-card border border-border rounded-2xl rounded-br-md shadow-xl p-3 pr-7 cursor-pointer"
            onClick={() => setOpen(true)}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDismissedTeaser(true);
              }}
              className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center"
              aria-label="Dismiss preview"
            >
              <X className="h-3 w-3" />
            </button>
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-[11px] font-semibold text-foreground">
                {unreadCount === 1
                  ? "New message for your package"
                  : `${unreadCount} new messages waiting`}
              </span>
            </div>
            {latestSupportMsg && (
              <p className="text-xs text-muted-foreground line-clamp-2 leading-snug">
                {latestSupportMsg.message}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toggle Button */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setOpen((prev) => !prev)}
        className="relative h-14 w-14 rounded-full bg-primary text-white shadow-xl hover:shadow-2xl transition-all flex items-center justify-center emerald-glow"
        aria-label={
          unreadCount > 0
            ? `Open live chat (${unreadCount} unread messages)`
            : "Open live chat"
        }
      >
        {open ? (
          <X className="h-6 w-6" />
        ) : (
          <MessageCircle className="h-6 w-6" />
        )}
        {!open && unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center border-2 border-background shadow-md">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </motion.button>
    </div>
  );
}
