import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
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
}

function HistoryPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase
        .from("signals")
        .select("id, pair, direction, confidence, result, created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      const initial = (data as Row[]) ?? [];
      setRows(initial);
      setLoading(false);

      // Auto-settle PENDING signals whose target candle has already closed
      const now = Date.now();
      const pendings = initial.filter((r) => r.result === "PENDING");
      const byPair = new Map<string, Row[]>();
      for (const r of pendings) {
        const createdMs = new Date(r.created_at).getTime();
        const targetOpen = Math.floor(createdMs / 60000) * 60000 + 60000;
        const targetClose = targetOpen + 60000;
        if (now < targetClose + 5000) continue; // not yet settled
        if (!byPair.has(r.pair)) byPair.set(r.pair, []);
        byPair.get(r.pair)!.push(r);
      }
      for (const [pair, list] of byPair) {
        try {
          const { candles } = await fetchCandles({ data: { pair, limit: 120 } });
          for (const r of list) {
            const createdMs = new Date(r.created_at).getTime();
            const targetOpen = Math.floor(createdMs / 60000) * 60000 + 60000;
            const c = candles.find((k) => k.time === targetOpen);
            if (!c) continue;
            const won = r.direction === "UP" ? c.close > c.open : c.close < c.open;
            const result = won ? "WIN" : "LOSS";
            await supabase.from("signals").update({ result }).eq("id", r.id);
            setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, result } : x)));
          }
        } catch { /* ignore */ }
      }
    })();
  }, [user]);

  const wins = rows.filter((r) => r.result === "WIN").length;
  const losses = rows.filter((r) => r.result === "LOSS").length;
  const total = wins + losses;
  const winRate = total ? Math.round((wins / total) * 100) : 0;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Signal History</h1>
        <p className="text-sm text-muted-foreground mt-1">Your last 100 generated signals.</p>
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