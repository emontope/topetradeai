import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Send, MessageCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/support")({
  component: SupportPage,
});

function SupportPage() {
  return (
    <div className="space-y-6 max-w-2xl">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Support</h1>
        <p className="text-sm text-muted-foreground mt-1">We're here to help.</p>
      </header>
      <div className="glass rounded-2xl p-8 text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
          <MessageCircle size={28} />
        </div>
        <h2 className="mt-4 text-xl font-semibold">Chat with us on Telegram</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Get fast answers from the Tope Trade AI team. Contact <span className="text-foreground font-medium">@Emontope</span>.
        </p>
        <a href="https://t.me/Emontope" target="_blank" rel="noreferrer" className="inline-block mt-5">
          <Button className="bg-primary text-primary-foreground hover:bg-primary/90"
            style={{ boxShadow: "var(--shadow-glow-orange)" }}>
            <Send size={16} className="mr-1.5" /> Message @Emontope
          </Button>
        </a>
      </div>
    </div>
  );
}