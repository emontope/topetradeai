import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { TrendingUp, TrendingDown } from "lucide-react";
import { fetchCandles } from "@/lib/candles.functions";

export const Route = createFileRoute("/_authenticated/history")({
  component: HistoryPage,
});

interface Row {
  id: string;
  pair: string;
  direction: "UP" | "DOWN";
  confidence: number;
  result: string;
  created_at: string;
  entry_price: number | null;
}

const RESET_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
const EXPIRE_AFTER_MS = 2 * 60 * 1000; // 2 minutes

function HistoryPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const rowsRef = useRef<Row[]>([]);
  rowsRef.current = rows;

  // Load + 3-day auto-reset
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      // Ensure profile row + check reset timestamp
      const { data: prof } = await supabase
        .from("profiles")
        .select("history_reset_at")
        .eq("id", user.id)
        .maybeSingle();

      let resetAt = prof?.history_reset_at ? new Date(prof.history_reset_at).getTime() : 0;
      if (!resetAt || Date.now() - resetAt > RESET_INTERVAL_MS) {
        const newReset = new Date().toISOString();
        await supabase.from("profiles").update({ history_reset_at: newReset }).eq("id", user.id);
        resetAt = new Date(newReset).getTime();
      }

      const { data } = await supabase
        .from("signals")
        .select("id, pair, direction, confidence, result, created_at, entry_price")
        .gte("created_at", new Date(resetAt).toISOString())
        .order("created_at", { ascending: false })
        .limit(200);

      if (cancelled) return;
      setRows((data as Row[]) ?? []);
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [user]);

  // Background resolver: every 10s, settle pendings
  useEffect(() => {
    if (!user) return;
    let stopped = false;

    const resolve = async () => {
      const now = Date.now();
      const pendings = rowsRef.current.filter((r) => r.result === "PENDING");
      if (pendings.length === 0) return;

      // Expire those older than 2 minutes
      const expired = pendings.filter((r) => now - new Date(r.created_at).getTime() > EXPIRE_AFTER_MS);
      for (const r of expired) {
        await supabase.from("signals").update({ result: "EXPIRED" }).eq("id", r.id);
        if (!stopped) setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, result: "EXPIRED" } : x)));
      }

      // Group remaining by pair
      const remaining = pendings.filter((r) => !expired.includes(r));
      const byPair = new Map<string, Row[]>();
      for (const r of remaining) {
        const targetClose = Math.floor(new Date(r.created_at).getTime() / 60000) * 60000 + 120000;
        if (now < targetClose) continue; // candle not closed yet
        if (!byPair.has(r.pair)) byPair.set(r.pair, []);
        byPair.get(r.pair)!.push(r);
      }

      for (const [pair, list] of byPair) {
        try {
          const { candles } = await fetchCandles({ data: { pair, limit: 60 } });
          for (const r of list) {
            const createdMs = new Date(r.created_at).getTime();
            const targetOpen = Math.floor(createdMs / 60000) * 60000 + 60000;
            const c = candles.find((k) => k.time === targetOpen);
            if (!c) continue;
            const entry = r.entry_price ?? c.open;
            const won = r.direction === "UP" ? c.close > entry : c.close < entry;
            const result = won ? "WIN" : "LOSS";
            await supabase.from("signals").update({ result }).eq("id", r.id);
            if (!stopped) setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, result } : x)));
          }
        } catch { /* ignore */ }
      }
    };

    resolve();
    const id = setInterval(resolve, 10_000);
    return () => { stopped = true; clearInterval(id); };
  }, [user]);

  const wins = rows.filter((r) => r.result === "WIN").length;
  const losses = rows.filter((r) => r.result === "LOSS").length;
  const total = wins + losses;
  const winRate = total ? Math.round((wins / total) * 100) : 0;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Signal History</h1>
        <p className="text-sm text-muted-foreground mt-1">History resets every 3 days</p>
      </header>

      <div className="grid sm:grid-cols-3 gap-4">
        <Card label="Total signals" value={rows.length.toString()} />
        <Card label="Win rate" value={`${winRate}%`} accent />
        <Card label="W / L" value={`${wins} / ${losses}`} />
      </div>

      <div className="glass rounded-2xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-secondary/40 text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="text-left px-4 py-3">Pair</th>
              <th className="text-left px-4 py-3">Direction</th>
              <th className="text-left px-4 py-3">Confidence</th>
              <th className="text-left px-4 py-3">Result</th>
              <th className="text-left px-4 py-3">Time</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">Loading...</td></tr>
            )}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No signals yet.</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border/40">
                <td className="px-4 py-3 font-mono">{r.pair}</td>
                <td className="px-4 py-3">
                  <span className={`inline-flex items-center gap-1 font-semibold ${r.direction === "UP" ? "text-signal-up" : "text-signal-down"}`}>
                    {r.direction === "UP" ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {r.direction}
                  </span>
                </td>
                <td className="px-4 py-3">{r.confidence}%</td>
                <td className="px-4 py-3">
                  <ResultBadge result={r.result} />
                </td>
                <td className="px-4 py-3 text-muted-foreground text-xs">
                  {new Date(r.created_at).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Card({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="glass rounded-2xl p-5">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-1 text-3xl font-bold ${accent ? "text-gradient-orange" : ""}`}>{value}</div>
    </div>
  );
}

function ResultBadge({ result }: { result: string }) {
  const cls =
    result === "WIN" ? "bg-signal-up/15 text-signal-up border-signal-up/30"
    : result === "LOSS" ? "bg-signal-down/15 text-signal-down border-signal-down/30"
    : "bg-secondary text-muted-foreground border-border";
  return <span className={`inline-block px-2 py-0.5 rounded text-xs border ${cls}`}>{result}</span>;
}