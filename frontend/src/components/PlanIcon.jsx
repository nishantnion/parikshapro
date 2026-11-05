import { Zap, Sparkles, Rocket, Medal, Crown, Gem, Package } from 'lucide-react';

// The icon tile of a plan card. One glyph per tier, going up with the pack; an id this build does not know still gets a
// real icon (Package), never an empty coloured box.
const ICONS = { starter: Zap, monthly: Sparkles, plus: Rocket, semester: Medal, annual: Crown, elite: Gem };

export default function PlanIcon({ id, color, size = 36 }) {
  const Icon = ICONS[id] || Package;
  return (
    <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', width: size, height: size, flexShrink: 0, borderRadius: 10, background: `color-mix(in srgb, ${color} 13%, transparent)`, color }}>
      <Icon size={Math.round(size * 0.55)} strokeWidth={2} />
    </span>
  );
}
