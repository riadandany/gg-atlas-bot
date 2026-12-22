/**
 * Centralized theme, Three.js point-cloud shader palette, and asset paths.
 * Edit values here to remix Kin OS's brand palette, point-cloud model, or media.
 */

export interface ColorStopHex {
  pos: number;
  hex: string;
}

export interface PointCloudThemeConfig {
  modelUrl: string;
  fov: number;
  size: number;
  bleed: number;
  wide: number;
  pointSize: number;
  streak: number;
  grain: number;
  radius: number;
  saturation: number;
  goldenStops: readonly ColorStopHex[];
  faceYaw: number;
  facePitch: number;
  headShare: number;
  headY: number;
  glowStrength: number;
  glowRadius: number;
  glowThreshold: number;
  glowGamma: number;
  touchStrength: number;
  veilFace: number;
  veilEdge: number;
  veilSide: number;
  scatter: number;
  drift: number;
  dustRatio: number;
  dustSize: number;
}

export interface GroundTransitionConfig {
  darkRgb: readonly [number, number, number];
  lightRgb: readonly [number, number, number];
}

export const themeConfig: {
  assets: {
    modelUrl: string;
    galleryPeopleUrl: string;
    galleryPlacesUrl: string;
    faviconUrl: string;
  };
  cloud: PointCloudThemeConfig;
  ground: GroundTransitionConfig;
} = {
  assets: {
    modelUrl: "/media/Zaghetto.pcd",
    galleryPeopleUrl: "/media/gallery-people.webp",
    galleryPlacesUrl: "/media/gallery-places.webp",
    faviconUrl: "/favicon.svg",
  },
  cloud: {
    modelUrl: "/media/Zaghetto.pcd",
    fov: 30,
    size: 0.78,
    bleed: 0.07,
    wide: 1.3,
    pointSize: 5e-3,
    streak: 0.8,
    grain: 0.335,
    radius: 0.4,
    saturation: 0.6,
    goldenStops: [
      { pos: 0, hex: "#17130D" },
      { pos: 32, hex: "#76531E" },
      { pos: 68, hex: "#C49A4A" },
      { pos: 100, hex: "#E7D29A" },
    ],
    faceYaw: 0.05,
    facePitch: 0.19,
    headShare: 0.45,
    headY: 0.1,
    glowStrength: 0.02,
    glowRadius: 0.9,
    glowThreshold: 0,
    glowGamma: 0.6,
    touchStrength: 0.6,
    veilFace: 0.1,
    veilEdge: 0.6,
    veilSide: 0.45,
    scatter: 0.05,
    drift: 0.01,
    dustRatio: 0.7,
    dustSize: -0.45,
  },
  ground: {
    darkRgb: [12, 10, 8],
    lightRgb: [231, 217, 180],
  },
};
