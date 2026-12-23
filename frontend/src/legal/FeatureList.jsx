import { Check, X } from 'lucide-react';
import '../styles/plan-features.css';

// The bullet list of a plan card, drawn from planFeatures()/freeFeatures() (legal/planFeatures.js). A tick is "included", a cross is "not included";
// both are decorative, so each line also says which one it is to a screen reader.
export default function FeatureList({ items }) {
  return (
    <ul className="pf">
      {items.map(f => (
        <li key={f.id} className={f.ok ? 'pf-ok' : 'pf-no'}>
          {f.ok ? <Check size={16} strokeWidth={2.5} aria-hidden="true" /> : <X size={16} strokeWidth={2.5} aria-hidden="true" />}
          <span><span className="pf-sr">{f.ok ? 'Included: ' : 'Not included: '}</span>{f.text}</span>
        </li>
      ))}
    </ul>
  );
}
