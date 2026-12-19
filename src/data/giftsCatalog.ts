export type GiftCategory =
  | 'all'
  | 'holiday'
  | 'toys'
  | 'luxury'
  | 'tech'
  | 'sweets'
  | 'magic';

export type GiftShapeKind =
  | 'gift_box'
  | 'teddy'
  | 'roses'
  | 'star'
  | 'diamond'
  | 'crown'
  | 'sports_car'
  | 'smartphone'
  | 'console'
  | 'chocolate'
  | 'watch'
  | 'mini_tree'
  | 'snow_globe'
  | 'trophy'
  | 'guitar'
  | 'violin'
  | 'puppy'
  | 'kitten'
  | 'necklace'
  | 'ring_box'
  | 'laptop'
  | 'headphones'
  | 'camera'
  | 'drone'
  | 'cake'
  | 'cocoa'
  | 'candle'
  | 'sleigh'
  | 'bell'
  | 'scarf'
  | 'santa_hat'
  | 'stocking'
  | 'snowman_fig'
  | 'reindeer'
  | 'penguin'
  | 'owl'
  | 'rocket'
  | 'moon_lamp'
  | 'crystal_heart'
  | 'perfume'
  | 'sunglasses'
  | 'bag'
  | 'sneaker'
  | 'football'
  | 'basketball'
  | 'spellbook'
  | 'globe'
  | 'lantern'
  | 'golden_key'
  | 'harp';

export interface GiftDefinition {
  id: string;
  index: number;
  nameUz: string;
  category: Exclude<GiftCategory, 'all'>;
  primaryColor: number;
  accentColor: number;
  emissiveColor?: number;
  metalness?: number;
  roughness?: number;
  shape: GiftShapeKind;
  hexPrimary: string;
  hexAccent: string;
}

export const GIFT_CATEGORIES: Array<{ id: GiftCategory; label: string }> = [
  { id: 'all', label: 'Barchasi (50)' },
  { id: 'holiday', label: 'Bayram' },
  { id: 'toys', label: "O'yinchoqlar" },
  { id: 'luxury', label: 'Hashamat' },
  { id: 'tech', label: 'Texnika' },
  { id: 'sweets', label: 'Shirinlik' },
  { id: 'magic', label: 'Sehrli' },
];

export const GIFTS_CATALOG: GiftDefinition[] = [
  // Holiday (10)
  { id: 'gift_red_box', index: 1, nameUz: 'Qizil sovg‘a qutisi', category: 'holiday', primaryColor: 0xb91c1c, accentColor: 0xf6d475, metalness: 0.25, roughness: 0.42, shape: 'gift_box', hexPrimary: '#b91c1c', hexAccent: '#f6d475' },
  { id: 'gift_gold_box', index: 2, nameUz: 'Oltin sovg‘a qutisi', category: 'holiday', primaryColor: 0xd9a84e, accentColor: 0x581c87, metalness: 0.86, roughness: 0.22, shape: 'gift_box', hexPrimary: '#d9a84e', hexAccent: '#581c87' },
  { id: 'gift_mini_tree', index: 3, nameUz: 'Kichik archa', category: 'holiday', primaryColor: 0x166534, accentColor: 0xf6d475, metalness: 0.12, roughness: 0.78, shape: 'mini_tree', hexPrimary: '#166534', hexAccent: '#f6d475' },
  { id: 'gift_snow_globe', index: 4, nameUz: 'Qor shari', category: 'holiday', primaryColor: 0xbae6fd, accentColor: 0xd9a84e, emissiveColor: 0x38bdf8, metalness: 0.35, roughness: 0.15, shape: 'snow_globe', hexPrimary: '#bae6fd', hexAccent: '#d9a84e' },
  { id: 'gift_sleigh', index: 5, nameUz: 'Sehrli chana', category: 'holiday', primaryColor: 0x991b1b, accentColor: 0xf6d475, metalness: 0.45, roughness: 0.35, shape: 'sleigh', hexPrimary: '#991b1b', hexAccent: '#f6d475' },
  { id: 'gift_bell', index: 6, nameUz: 'Oltin qo‘ng‘iroq', category: 'holiday', primaryColor: 0xf5c85b, accentColor: 0xdc2626, metalness: 0.92, roughness: 0.18, shape: 'bell', hexPrimary: '#f5c85b', hexAccent: '#dc2626' },
  { id: 'gift_scarf', index: 7, nameUz: 'Baxmal sharf', category: 'holiday', primaryColor: 0x7e22ce, accentColor: 0xf6d475, metalness: 0.05, roughness: 0.85, shape: 'scarf', hexPrimary: '#7e22ce', hexAccent: '#f6d475' },
  { id: 'gift_santa_hat', index: 8, nameUz: 'Qorbobo qalpog‘i', category: 'holiday', primaryColor: 0xdc2626, accentColor: 0xf8fafc, metalness: 0.05, roughness: 0.85, shape: 'santa_hat', hexPrimary: '#dc2626', hexAccent: '#f8fafc' },
  { id: 'gift_stocking', index: 9, nameUz: 'Bayram paypog‘i', category: 'holiday', primaryColor: 0xb91c1c, accentColor: 0xf1f5f9, metalness: 0.05, roughness: 0.82, shape: 'stocking', hexPrimary: '#b91c1c', hexAccent: '#f1f5f9' },
  { id: 'gift_snowman_fig', index: 10, nameUz: 'Qorbobo haykalchasi', category: 'holiday', primaryColor: 0xf1f5f9, accentColor: 0xf97316, metalness: 0.08, roughness: 0.65, shape: 'snowman_fig', hexPrimary: '#f1f5f9', hexAccent: '#f97316' },

  // Toys & Cute Animals (10)
  { id: 'gift_teddy_brown', index: 11, nameUz: 'Yumshoq ayiqcha', category: 'toys', primaryColor: 0x9c6b43, accentColor: 0xdc2626, metalness: 0.02, roughness: 0.92, shape: 'teddy', hexPrimary: '#9c6b43', hexAccent: '#dc2626' },
  { id: 'gift_teddy_white', index: 12, nameUz: 'Oq qutb ayiqchasi', category: 'toys', primaryColor: 0xede9fe, accentColor: 0x6d28d9, metalness: 0.02, roughness: 0.9, shape: 'teddy', hexPrimary: '#ede9fe', hexAccent: '#6d28d9' },
  { id: 'gift_puppy', index: 13, nameUz: 'Shirin kuchukcha', category: 'toys', primaryColor: 0xd4a373, accentColor: 0x3b82f6, metalness: 0.02, roughness: 0.88, shape: 'puppy', hexPrimary: '#d4a373', hexAccent: '#3b82f6' },
  { id: 'gift_kitten', index: 14, nameUz: 'Oq mushukcha', category: 'toys', primaryColor: 0xf8fafc, accentColor: 0xf472b6, metalness: 0.02, roughness: 0.86, shape: 'kitten', hexPrimary: '#f8fafc', hexAccent: '#f472b6' },
  { id: 'gift_reindeer', index: 15, nameUz: 'Shimol bug‘usi', category: 'toys', primaryColor: 0x8b5a2b, accentColor: 0xef4444, metalness: 0.08, roughness: 0.78, shape: 'reindeer', hexPrimary: '#8b5a2b', hexAccent: '#ef4444' },
  { id: 'gift_penguin', index: 16, nameUz: 'Shirin pingvin', category: 'toys', primaryColor: 0x1e293b, accentColor: 0xf59e0b, metalness: 0.05, roughness: 0.65, shape: 'penguin', hexPrimary: '#1e293b', hexAccent: '#f59e0b' },
  { id: 'gift_owl', index: 17, nameUz: 'Qor boyo‘g‘lisi', category: 'toys', primaryColor: 0xe2e8f0, accentColor: 0xf59e0b, metalness: 0.05, roughness: 0.8, shape: 'owl', hexPrimary: '#e2e8f0', hexAccent: '#f59e0b' },
  { id: 'gift_football', index: 18, nameUz: 'Oltin futbol to‘pi', category: 'toys', primaryColor: 0xeab308, accentColor: 0x1e1b4b, metalness: 0.82, roughness: 0.25, shape: 'football', hexPrimary: '#eab308', hexAccent: '#1e1b4b' },
  { id: 'gift_basketball', index: 19, nameUz: 'Basketbol to‘pi', category: 'toys', primaryColor: 0xea580c, accentColor: 0x1c1917, metalness: 0.08, roughness: 0.75, shape: 'basketball', hexPrimary: '#ea580c', hexAccent: '#1c1917' },
  { id: 'gift_rocket', index: 20, nameUz: 'Yangi yil raketasi', category: 'toys', primaryColor: 0xe2e8f0, accentColor: 0xe11d48, metalness: 0.55, roughness: 0.3, shape: 'rocket', hexPrimary: '#e2e8f0', hexAccent: '#e11d48' },

  // Luxury & Jewelry (10)
  { id: 'gift_roses_red', index: 21, nameUz: 'Qizil atirgul guldastasi', category: 'luxury', primaryColor: 0xe11d48, accentColor: 0x15803d, metalness: 0.05, roughness: 0.65, shape: 'roses', hexPrimary: '#e11d48', hexAccent: '#15803d' },
  { id: 'gift_diamond', index: 22, nameUz: 'Moviy olmos', category: 'luxury', primaryColor: 0x7dd3fc, accentColor: 0xe0f2fe, emissiveColor: 0x0284c7, metalness: 0.25, roughness: 0.05, shape: 'diamond', hexPrimary: '#7dd3fc', hexAccent: '#e0f2fe' },
  { id: 'gift_crown', index: 23, nameUz: 'Qirollik toji', category: 'luxury', primaryColor: 0xf6c959, accentColor: 0xc026d3, metalness: 0.94, roughness: 0.16, shape: 'crown', hexPrimary: '#f6c959', hexAccent: '#c026d3' },
  { id: 'gift_sports_car', index: 24, nameUz: 'Sport avtomobil', category: 'luxury', primaryColor: 0xdc2626, accentColor: 0xfacc15, metalness: 0.8, roughness: 0.18, shape: 'sports_car', hexPrimary: '#dc2626', hexAccent: '#facc15' },
  { id: 'gift_watch', index: 25, nameUz: 'Hashamatli soat', category: 'luxury', primaryColor: 0xe6b953, accentColor: 0x1e1b4b, metalness: 0.92, roughness: 0.18, shape: 'watch', hexPrimary: '#e6b953', hexAccent: '#1e1b4b' },
  { id: 'gift_necklace', index: 26, nameUz: 'Marvarid marjon', category: 'luxury', primaryColor: 0xf8fafc, accentColor: 0xf6d475, metalness: 0.65, roughness: 0.18, shape: 'necklace', hexPrimary: '#f8fafc', hexAccent: '#f6d475' },
  { id: 'gift_ring_box', index: 27, nameUz: 'Brilliant uzuk', category: 'luxury', primaryColor: 0x4c1d95, accentColor: 0x7dd3fc, metalness: 0.3, roughness: 0.55, shape: 'ring_box', hexPrimary: '#4c1d95', hexAccent: '#7dd3fc' },
  { id: 'gift_perfume', index: 28, nameUz: 'Nafis atir', category: 'luxury', primaryColor: 0xfde68a, accentColor: 0xd9a84e, emissiveColor: 0x92400e, metalness: 0.45, roughness: 0.15, shape: 'perfume', hexPrimary: '#fde68a', hexAccent: '#d9a84e' },
  { id: 'gift_bag', index: 29, nameUz: 'Dizayner sumkasi', category: 'luxury', primaryColor: 0x831843, accentColor: 0xf6d475, metalness: 0.25, roughness: 0.48, shape: 'bag', hexPrimary: '#831843', hexAccent: '#f6d475' },
  { id: 'gift_sunglasses', index: 30, nameUz: 'Oltin ko‘zoynak', category: 'luxury', primaryColor: 0x111827, accentColor: 0xf6d475, metalness: 0.85, roughness: 0.15, shape: 'sunglasses', hexPrimary: '#111827', hexAccent: '#f6d475' },

  // Tech & Music (10)
  { id: 'gift_smartphone', index: 31, nameUz: 'Zamonaviy smartfon', category: 'tech', primaryColor: 0x1e1b4b, accentColor: 0xa855f7, metalness: 0.85, roughness: 0.15, shape: 'smartphone', hexPrimary: '#1e1b4b', hexAccent: '#a855f7' },
  { id: 'gift_console', index: 32, nameUz: 'O‘yin konsoli', category: 'tech', primaryColor: 0xf1f5f9, accentColor: 0x3b82f6, metalness: 0.25, roughness: 0.3, shape: 'console', hexPrimary: '#f1f5f9', hexAccent: '#3b82f6' },
  { id: 'gift_laptop', index: 33, nameUz: 'Yangi noutbuk', category: 'tech', primaryColor: 0x94a3b8, accentColor: 0x6366f1, metalness: 0.88, roughness: 0.2, shape: 'laptop', hexPrimary: '#94a3b8', hexAccent: '#6366f1' },
  { id: 'gift_headphones', index: 34, nameUz: 'Studiya quloqchini', category: 'tech', primaryColor: 0x18181b, accentColor: 0xe2b85b, metalness: 0.55, roughness: 0.32, shape: 'headphones', hexPrimary: '#18181b', hexAccent: '#e2b85b' },
  { id: 'gift_camera', index: 35, nameUz: 'Professional kamera', category: 'tech', primaryColor: 0x27272a, accentColor: 0xd4d4d8, metalness: 0.72, roughness: 0.28, shape: 'camera', hexPrimary: '#27272a', hexAccent: '#d4d4d8' },
  { id: 'gift_drone', index: 36, nameUz: 'Uchuvchi dron', category: 'tech', primaryColor: 0x475569, accentColor: 0x38bdf8, metalness: 0.65, roughness: 0.32, shape: 'drone', hexPrimary: '#475569', hexAccent: '#38bdf8' },
  { id: 'gift_guitar', index: 37, nameUz: 'Akustik gitara', category: 'tech', primaryColor: 0xb45309, accentColor: 0xfde68a, metalness: 0.15, roughness: 0.45, shape: 'guitar', hexPrimary: '#b45309', hexAccent: '#fde68a' },
  { id: 'gift_violin', index: 38, nameUz: 'Mumtoz skripka', category: 'tech', primaryColor: 0x7c2d12, accentColor: 0x1c1917, metalness: 0.18, roughness: 0.36, shape: 'violin', hexPrimary: '#7c2d12', hexAccent: '#1c1917' },
  { id: 'gift_sneaker', index: 39, nameUz: 'Trend krossovka', category: 'tech', primaryColor: 0xf8fafc, accentColor: 0x7c3aed, metalness: 0.08, roughness: 0.72, shape: 'sneaker', hexPrimary: '#f8fafc', hexAccent: '#7c3aed' },
  { id: 'gift_harp', index: 40, nameUz: 'Oltin arfa', category: 'tech', primaryColor: 0xf5c85b, accentColor: 0xfef3c7, metalness: 0.92, roughness: 0.18, shape: 'harp', hexPrimary: '#f5c85b', hexAccent: '#fef3c7' },

  // Sweets & Cozy (5)
  { id: 'gift_chocolate', index: 41, nameUz: 'Shokolad to‘plami', category: 'sweets', primaryColor: 0x5c2d16, accentColor: 0xe6b953, metalness: 0.25, roughness: 0.38, shape: 'chocolate', hexPrimary: '#5c2d16', hexAccent: '#e6b953' },
  { id: 'gift_cake', index: 42, nameUz: 'Bayram torti', category: 'sweets', primaryColor: 0xfdf2f8, accentColor: 0xf43f5e, metalness: 0.05, roughness: 0.68, shape: 'cake', hexPrimary: '#fdf2f8', hexAccent: '#f43f5e' },
  { id: 'gift_cocoa', index: 43, nameUz: 'Issiq kakao', category: 'sweets', primaryColor: 0x9f1239, accentColor: 0xfef3c7, metalness: 0.18, roughness: 0.38, shape: 'cocoa', hexPrimary: '#9f1239', hexAccent: '#fef3c7' },
  { id: 'gift_candle', index: 44, nameUz: 'Oltin shamchiroq', category: 'sweets', primaryColor: 0xfef3c7, accentColor: 0xd9a84e, emissiveColor: 0xf59e0b, metalness: 0.25, roughness: 0.4, shape: 'candle', hexPrimary: '#fef3c7', hexAccent: '#d9a84e' },
  { id: 'gift_roses_purple', index: 45, nameUz: 'Binafsha guldasta', category: 'sweets', primaryColor: 0xa855f7, accentColor: 0x166534, metalness: 0.05, roughness: 0.65, shape: 'roses', hexPrimary: '#a855f7', hexAccent: '#166534' },

  // Magic & Symbols (5)
  { id: 'gift_star', index: 46, nameUz: 'Oltin yulduz', category: 'magic', primaryColor: 0xfde047, accentColor: 0xf59e0b, emissiveColor: 0xf59e0b, metalness: 0.9, roughness: 0.16, shape: 'star', hexPrimary: '#fde047', hexAccent: '#f59e0b' },
  { id: 'gift_trophy', index: 47, nameUz: 'Oltin kubok', category: 'magic', primaryColor: 0xf6c959, accentColor: 0x4c1d95, metalness: 0.95, roughness: 0.14, shape: 'trophy', hexPrimary: '#f6c959', hexAccent: '#4c1d95' },
  { id: 'gift_moon_lamp', index: 48, nameUz: 'Oy chirog‘i', category: 'magic', primaryColor: 0xfef08a, accentColor: 0xd9a84e, emissiveColor: 0xfacc15, metalness: 0.35, roughness: 0.28, shape: 'moon_lamp', hexPrimary: '#fef08a', hexAccent: '#d9a84e' },
  { id: 'gift_crystal_heart', index: 49, nameUz: 'Billur yurak', category: 'magic', primaryColor: 0xf43f5e, accentColor: 0xfda4af, emissiveColor: 0xbe123c, metalness: 0.35, roughness: 0.08, shape: 'crystal_heart', hexPrimary: '#f43f5e', hexAccent: '#fda4af' },
  { id: 'gift_lantern_key', index: 50, nameUz: 'Sehrli oltin kalit', category: 'magic', primaryColor: 0xf6d475, accentColor: 0x7c3aed, emissiveColor: 0xd97706, metalness: 0.92, roughness: 0.18, shape: 'golden_key', hexPrimary: '#f6d475', hexAccent: '#7c3aed' },
];

// Bonus lookup helpers
export function getGiftById(id: string): GiftDefinition {
  return GIFTS_CATALOG.find((g) => g.id === id) || GIFTS_CATALOG[0];
}

/**
 * Computes a deterministic, naturally spaced, non-overlapping 3D coordinate
 * around the base of the central Christmas tree using concentric arcs.
 */
export function computeNonOverlappingGiftPosition(slotIndex: number): {
  posX: number;
  posY: number;
  posZ: number;
  rotY: number;
} {
  // Golden-angle concentric ring distribution starting outside the tree trunk & inner skirt
  const baseRadius = 2.05;
  const ringStep = 0.72;
  let remaining = Math.max(0, slotIndex);
  let ring = 0;

  while (true) {
    const r = baseRadius + ring * ringStep;
    const capacity = Math.floor((2 * Math.PI * r) / 0.88);
    if (remaining < capacity) {
      const phase = (ring * 0.618) % 1;
      const angle = ((remaining + phase) / capacity) * Math.PI * 2;
      const jitterR = Math.sin(slotIndex * 12.9898) * 0.08;
      const finalR = r + jitterR;
      return {
        posX: Number((Math.cos(angle) * finalR).toFixed(3)),
        posY: 0.12,
        posZ: Number((Math.sin(angle) * finalR).toFixed(3)),
        rotY: Number((-angle + Math.PI / 2).toFixed(3)),
      };
    }
    remaining -= capacity;
    ring += 1;
  }
}
