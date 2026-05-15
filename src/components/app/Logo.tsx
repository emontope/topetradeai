import { Sparkles } from "lucide-react";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2">
      <div
        className="relative flex items-center justify-center rounded-xl"
        style={{
          width: size + 8,
          height: size + 8,
          background: "var(--gradient-orange)",
          boxShadow: "var(--shadow-glow-orange)",
        }}
      >
        <Sparkles className="text-primary-foreground" size={size * 0.6} />
      </div>
      <div className="leading-tight">
        <div className="font-bold tracking-tight text-foreground" style={{ fontSize: size * 0.7 }}>
          Tope Trade <span className="text-gradient-orange">AI</span>
        </div>
      </div>
    </div>
  );
}