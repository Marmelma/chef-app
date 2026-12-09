import type { ComponentType } from "react";
import {
  Beef,
  CakeSlice,
  Candy,
  Carrot,
  Cheese,
  Cookie,
  CookingPot,
  Croissant,
  Droplets,
  Drumstick,
  EggFried,
  Fish,
  Flame,
  Leaf,
  LeafyGreen,
  Milk,
  Salad,
  Sandwich,
  Soup,
  Wheat,
} from "lucide-react";

export type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

type GlyphProps = { className?: string };

const svgBase = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
};

export function SaltGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M9 3.5h6a1 1 0 0 1 1 1V6H8V4.5a1 1 0 0 1 1-1Z" />
      <path d="M8 6h8l1.6 13.1a1.5 1.5 0 0 1-1.5 1.9H7.9a1.5 1.5 0 0 1-1.5-1.9L8 6Z" />
      <path d="M9.5 11.5h.01M12 11.5h.01M14.5 11.5h.01M9.5 15h.01M12 15h.01M14.5 15h.01" />
    </svg>
  );
}

export function PepperGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M12 2.8v2.4" />
      <path d="M9.2 5.2h5.6l.7 3H8.5l.7-3Z" />
      <path d="M8.2 8.2h7.6l1.1 10.1A2.4 2.4 0 0 1 14.5 21h-5a2.4 2.4 0 0 1-2.4-2.7l1.1-10.1Z" />
      <path d="M9.5 13h5" />
      <path d="M10 16.5h4" />
    </svg>
  );
}

export function OnionGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M12 8.2c-3.4.4-5.8 3-5.8 6.5 0 3.8 2.6 6.3 5.8 6.3s5.8-2.5 5.8-6.3c0-3.5-2.4-6.1-5.8-6.5Z" />
      <path d="M12 8.2c0-2.2 1.1-3.8 3.2-4.7" />
      <path d="M12 8.2c-.1-2.1-1.2-3.6-3.1-4.4" />
      <path d="M9.7 10.2c-1 2.7-.8 6.3.7 9.4" />
      <path d="M14.3 10.2c1 2.7.8 6.3-.7 9.4" />
    </svg>
  );
}

export function GarlicGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M12 3.2c.4 1.9 1.5 2.8 2.8 4 1.7 1.5 2.7 3.4 2.7 6.1a5.5 5.5 0 0 1-11 0c0-2.7 1-4.6 2.7-6.1 1.3-1.2 2.4-2.1 2.8-4Z" />
      <path d="M12 3.2V2" />
      <path d="M9.7 9.5c-1.1 3-1 7.1.3 10.4" />
      <path d="M14.3 9.5c1.1 3 1 7.1-.3 10.4" />
      <path d="M12 10v10.5" />
    </svg>
  );
}

export function ButterGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <rect x="3" y="10" width="18" height="10" rx="2.5" />
      <path d="M7 10V7.5A1.5 1.5 0 0 1 8.5 6h7A1.5 1.5 0 0 1 17 7.5V10" />
      <path d="M7 14h10" />
      <path d="M7 17h6" />
    </svg>
  );
}

export function TomatoPasteGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M7 8h10l1.4 11.1A2 2 0 0 1 16.4 21H7.6a2 2 0 0 1-2-1.9L7 8Z" />
      <path d="M8 8c.2-2.3 1.8-3.7 4-3.7S15.8 5.7 16 8" />
      <path d="m12 4.3-.8-2M12 4.3l1.8-1.6M12 4.3 10.2 2.8" />
      <path d="M9.5 13h5M9.5 16.5h5" />
    </svg>
  );
}

export function MushroomGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M5 13a7 7 0 0 1 14 0c0 1.2-1 2-2.2 2H7.2C6 15 5 14.2 5 13Z" />
      <path d="M10 15c0 2.8-.7 4.5-1.8 6h7.6C14.7 19.5 14 17.8 14 15" />
      <path d="M9.2 10.2h.01M14.8 10.2h.01M12 8.2h.01" />
    </svg>
  );
}

export function PotatoGlyph({ className }: GlyphProps) {
  return (
    <svg {...svgBase} className={className}>
      <path d="M7.2 8.4c2-3.2 7.2-3.7 10.4-.8 3.3 3 2.8 8.3-.8 10.3-3.5 2-8.8 1.2-10.7-2.2-1.3-2.4-.4-5.3 1.1-7.3Z" />
      <path d="M9.4 11.2h.01M14.6 9.7h.01M13 14.8h.01M8.8 15h.01" />
    </svg>
  );
}

const basicIcons: Record<string, IconType> = {
  salt: SaltGlyph,
  pepper: PepperGlyph,
  oil: Droplets,
  onion: OnionGlyph,
  garlic: GarlicGlyph,
  spices: Flame,
  sugar: Candy,
  flour: Wheat,
  butter: ButterGlyph,
  tomatoPaste: TomatoPasteGlyph,
  soy: Milk,
  bay: Leaf,
};

export function BasicIcon({ id, className = "h-5 w-5" }: { id: string; className?: string }) {
  const Icon = basicIcons[id] ?? Leaf;
  return <Icon className={className} strokeWidth={2} />;
}

const recipeRules: Array<[RegExp, IconType]> = [
  [/сырник|творог|запеканка|вареник|чизкейк|запекан/, CakeSlice],
  [/гриб/, MushroomGlyph],
  [/картош|картофел|пюре|драник/, PotatoGlyph],
  [/паст|спагетти|макарон|лапш/, Soup],
  [/плов|рис/, Wheat],
  [/куриц|индейк|филе|окороч/, Drumstick],
  [/фарш|говя|свинин|котлет|тефтел|болоньез/, Beef],
  [/рыб|лосось|тунец|семг|сёмг|кревет/, Fish],
  [/яйц|омлет|фриттат|шакшук|яичниц/, EggFried],
  [/хлеб|тост|гренк|бутерброд|сэндвич/, Sandwich],
  [/авокадо|гуакамоле/, LeafyGreen],
  [/сыр|хачапур|лепёшк/, Cheese],
  [/салат/, Salad],
  [/суп|борщ|уха/, Soup],
  [/овощ|рагу|кабач|баклажан|морков|капуст/, Carrot],
  [/печень|печен|cookie|печенье/, Cookie],
  [/молок|кефир|йогурт/, Milk],
  [/круассан|выпечк|булоч/, Croissant],
];

export function RecipeGlyph({ title, className = "h-16 w-16" }: { title: string; className?: string }) {
  const t = title.toLowerCase();
  const match = recipeRules.find(([re]) => re.test(t));
  const Icon = match?.[1] ?? CookingPot;
  return <Icon className={className} strokeWidth={1.55} />;
}
