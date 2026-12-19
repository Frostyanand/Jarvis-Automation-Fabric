export interface Palette {
  label: string;
  hair: string;
  hairShade: string;
  hoodie: string;
  hoodieShade: string;
  blanket: string;
  blanketShade: string;
  accent: string;
}

export const PALETTES: Record<string, Palette> = {
  strawberry: {
    label: "Strawberry Milk",
    hair: "#5b3a37",
    hairShade: "#432a28",
    hoodie: "#ffc2cf",
    hoodieShade: "#f4a3b5",
    blanket: "#fff1d6",
    blanketShade: "#f6dfb5",
    accent: "#ff8fab",
  },
  lavender: {
    label: "Lavender Dream",
    hair: "#3b2f4f",
    hairShade: "#2a2139",
    hoodie: "#d9c8ff",
    hoodieShade: "#bea8f2",
    blanket: "#e9f3ff",
    blanketShade: "#cfe1f7",
    accent: "#a98bf0",
  },
  matcha: {
    label: "Matcha Latte",
    hair: "#6b4a2e",
    hairShade: "#523822",
    hoodie: "#c9ebcf",
    hoodieShade: "#a9d9b2",
    blanket: "#fff6e8",
    blanketShade: "#f3e1c3",
    accent: "#7cc79a",
  },
  peach: {
    label: "Peach Soda",
    hair: "#d88f5f",
    hairShade: "#b97247",
    hoodie: "#ffd8b8",
    hoodieShade: "#f9bd91",
    blanket: "#e6f7f4",
    blanketShade: "#c6ebe4",
    accent: "#ff9e6d",
  },
  midnight: {
    label: "Midnight Blue",
    hair: "#1e1d2b",
    hairShade: "#12111b",
    hoodie: "#8fa3d9",
    hoodieShade: "#7287c4",
    blanket: "#f1ecff",
    blanketShade: "#d9cff5",
    accent: "#6f86d6",
  },
};

export interface SkinTone {
  label: string;
  skin: string;
  skinShade: string;
  blush: string;
}

export const SKIN_TONES: Record<string, SkinTone> = {
  fair: { label: "Fair", skin: "#ffe6d8", skinShade: "#f6cdb8", blush: "#ff9db0" },
  light: { label: "Light", skin: "#fcd9c0", skinShade: "#efbd9e", blush: "#ff8fa3" },
  tan: { label: "Tan", skin: "#e4b08a", skinShade: "#cf946c", blush: "#e9757f" },
  brown: { label: "Brown", skin: "#b9805a", skinShade: "#9d6845", blush: "#d0606a" },
  deep: { label: "Deep", skin: "#7d5038", skinShade: "#653e2a", blush: "#b5505a" },
};
