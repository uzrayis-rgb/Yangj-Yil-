import * as THREE from 'three';
import type { GiftDefinition } from '../data/giftsCatalog.ts';

function makeMat(
  color: number,
  opts: {
    metalness?: number;
    roughness?: number;
    emissive?: number;
    emissiveIntensity?: number;
    clearcoat?: number;
    transparent?: boolean;
    opacity?: number;
  } = {},
) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: opts.metalness ?? 0.2,
    roughness: opts.roughness ?? 0.4,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    clearcoat: opts.clearcoat ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

function addPart(
  parent: THREE.Group,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Creates a distinct, multi-part procedural 3D model for each of the 50 gifts.
 * Pivot is always grounded at bottom-center (y = 0) with approximate footprint ~0.58m.
 */
export function buildGift3DModel(def: GiftDefinition): THREE.Group {
  const group = new THREE.Group();
  const primary = makeMat(def.primaryColor, {
    metalness: def.metalness ?? 0.25,
    roughness: def.roughness ?? 0.35,
    emissive: def.emissiveColor ?? 0x000000,
    emissiveIntensity: def.emissiveColor ? 0.45 : 0,
    clearcoat: (def.metalness ?? 0) > 0.5 ? 0.7 : 0.2,
  });
  const accent = makeMat(def.accentColor, {
    metalness: 0.75,
    roughness: 0.25,
    clearcoat: 0.6,
  });
  const darkMat = makeMat(0x161224, { metalness: 0.3, roughness: 0.4 });
  const whiteMat = makeMat(0xf8fafc, { metalness: 0.05, roughness: 0.75 });
  const goldMat = makeMat(0xf6cf65, { metalness: 0.94, roughness: 0.16, clearcoat: 0.8 });

  switch (def.shape) {
    case 'gift_box': {
      addPart(group, new THREE.BoxGeometry(0.46, 0.36, 0.46), primary, 0, 0.18, 0);
      addPart(group, new THREE.BoxGeometry(0.48, 0.37, 0.08), accent, 0, 0.185, 0);
      addPart(group, new THREE.BoxGeometry(0.08, 0.37, 0.48), accent, 0, 0.185, 0);
      addPart(group, new THREE.BoxGeometry(0.5, 0.1, 0.5), accent, 0, 0.4, 0);
      addPart(group, new THREE.TorusGeometry(0.095, 0.028, 8, 18), accent, -0.08, 0.5, 0, 0, 0, 0.45);
      addPart(group, new THREE.TorusGeometry(0.095, 0.028, 8, 18), accent, 0.08, 0.5, 0, 0, 0, -0.45);
      break;
    }
    case 'teddy':
    case 'puppy': {
      addPart(group, new THREE.SphereGeometry(0.19, 16, 16), primary, 0, 0.19, 0); // body
      addPart(group, new THREE.SphereGeometry(0.15, 16, 16), primary, 0, 0.43, 0.02); // head
      addPart(group, new THREE.SphereGeometry(0.055, 10, 10), primary, -0.11, 0.56, 0.01); // ear L
      addPart(group, new THREE.SphereGeometry(0.055, 10, 10), primary, 0.11, 0.56, 0.01); // ear R
      addPart(group, new THREE.SphereGeometry(0.06, 12, 12), whiteMat, 0, 0.4, 0.14); // snout
      addPart(group, new THREE.SphereGeometry(0.022, 8, 8), darkMat, 0, 0.42, 0.19); // nose
      addPart(group, new THREE.SphereGeometry(0.018, 8, 8), darkMat, -0.055, 0.47, 0.14);
      addPart(group, new THREE.SphereGeometry(0.018, 8, 8), darkMat, 0.055, 0.47, 0.14);
      addPart(group, new THREE.SphereGeometry(0.07, 12, 12), primary, -0.13, 0.07, 0.1);
      addPart(group, new THREE.SphereGeometry(0.07, 12, 12), primary, 0.13, 0.07, 0.1);
      addPart(group, new THREE.TorusGeometry(0.1, 0.025, 8, 16), accent, 0, 0.31, 0, Math.PI / 2, 0, 0);
      break;
    }
    case 'kitten': {
      addPart(group, new THREE.SphereGeometry(0.17, 16, 16), primary, 0, 0.18, 0);
      addPart(group, new THREE.SphereGeometry(0.14, 16, 16), primary, 0, 0.41, 0.02);
      addPart(group, new THREE.ConeGeometry(0.055, 0.11, 8), primary, -0.09, 0.56, 0.02, 0, 0, 0.25);
      addPart(group, new THREE.ConeGeometry(0.055, 0.11, 8), primary, 0.09, 0.56, 0.02, 0, 0, -0.25);
      addPart(group, new THREE.SphereGeometry(0.02, 8, 8), accent, 0, 0.4, 0.15);
      addPart(group, new THREE.SphereGeometry(0.016, 8, 8), darkMat, -0.05, 0.45, 0.13);
      addPart(group, new THREE.SphereGeometry(0.016, 8, 8), darkMat, 0.05, 0.45, 0.13);
      addPart(group, new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8), primary, 0.14, 0.16, -0.14, -0.5, 0, -0.5);
      break;
    }
    case 'roses': {
      // Wrapped bouquet cone + multiple rose blossoms
      addPart(group, new THREE.ConeGeometry(0.18, 0.34, 12, 1, true), makeMat(0xefe6d5, { roughness: 0.78 }), 0, 0.2, 0, Math.PI, 0, 0);
      addPart(group, new THREE.TorusGeometry(0.07, 0.02, 8, 16), goldMat, 0, 0.12, 0, Math.PI / 2, 0, 0);
      const offsets: Array<[number, number, number]> = [
        [0, 0.44, 0],
        [-0.1, 0.41, 0.07],
        [0.1, 0.41, 0.07],
        [-0.08, 0.4, -0.08],
        [0.08, 0.4, -0.08],
      ];
      offsets.forEach(([x, y, z]) => {
        addPart(group, new THREE.CylinderGeometry(0.014, 0.014, 0.28, 6), accent, x * 0.5, 0.28, z * 0.5);
        addPart(group, new THREE.DodecahedronGeometry(0.075, 0), primary, x, y, z);
      });
      break;
    }
    case 'star': {
      const sShape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.26 : 0.11;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) sShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else sShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      sShape.closePath();
      const sGeo = new THREE.ExtrudeGeometry(sShape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02 });
      sGeo.center();
      addPart(group, new THREE.CylinderGeometry(0.14, 0.18, 0.08, 18), darkMat, 0, 0.04, 0);
      addPart(group, sGeo, primary, 0, 0.34, 0);
      break;
    }
    case 'diamond': {
      addPart(group, new THREE.CylinderGeometry(0.16, 0.2, 0.09, 20), darkMat, 0, 0.045, 0);
      const gem = addPart(
        group,
        new THREE.OctahedronGeometry(0.22, 0),
        makeMat(def.primaryColor, { metalness: 0.15, roughness: 0.05, clearcoat: 1, emissive: def.emissiveColor, emissiveIntensity: 0.5, transparent: true, opacity: 0.92 }),
        0,
        0.34,
        0,
      );
      gem.scale.set(1, 1.2, 1);
      break;
    }
    case 'crown': {
      addPart(group, new THREE.CylinderGeometry(0.23, 0.2, 0.16, 20), primary, 0, 0.1, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addPart(group, new THREE.ConeGeometry(0.06, 0.2, 6), primary, Math.cos(a) * 0.2, 0.26, Math.sin(a) * 0.2);
        addPart(group, new THREE.SphereGeometry(0.032, 10, 10), accent, Math.cos(a) * 0.2, 0.37, Math.sin(a) * 0.2);
      }
      addPart(group, new THREE.SphereGeometry(0.15, 16, 12), makeMat(0x5b21b6, { roughness: 0.85 }), 0, 0.14, 0);
      break;
    }
    case 'sports_car': {
      addPart(group, new THREE.BoxGeometry(0.62, 0.13, 0.3), primary, 0, 0.13, 0);
      addPart(group, new THREE.BoxGeometry(0.32, 0.12, 0.25), makeMat(0x111827, { metalness: 0.85, roughness: 0.15 }), -0.02, 0.24, 0);
      addPart(group, new THREE.BoxGeometry(0.05, 0.09, 0.3), accent, -0.28, 0.24, 0); // spoiler
      [[-0.2, 0.075, 0.15], [0.2, 0.075, 0.15], [-0.2, 0.075, -0.15], [0.2, 0.075, -0.15]].forEach(([x, y, z]) => {
        addPart(group, new THREE.CylinderGeometry(0.075, 0.075, 0.06, 14), darkMat, x, y, z, Math.PI / 2, 0, 0);
        addPart(group, new THREE.CylinderGeometry(0.04, 0.04, 0.065, 10), goldMat, x, y, z, Math.PI / 2, 0, 0);
      });
      addPart(group, new THREE.BoxGeometry(0.03, 0.04, 0.07), makeMat(0xfef08a, { emissive: 0xfef08a, emissiveIntensity: 1.4 }), 0.31, 0.14, 0.09);
      addPart(group, new THREE.BoxGeometry(0.03, 0.04, 0.07), makeMat(0xfef08a, { emissive: 0xfef08a, emissiveIntensity: 1.4 }), 0.31, 0.14, -0.09);
      break;
    }
    case 'smartphone': {
      addPart(group, new THREE.BoxGeometry(0.24, 0.46, 0.032), primary, 0, 0.26, 0);
      addPart(group, new THREE.BoxGeometry(0.21, 0.42, 0.036), makeMat(0x0f172a, { emissive: def.accentColor, emissiveIntensity: 0.45, roughness: 0.1, metalness: 0.3 }), 0, 0.26, 0);
      addPart(group, new THREE.BoxGeometry(0.28, 0.04, 0.16), goldMat, 0, 0.02, 0);
      break;
    }
    case 'console': {
      addPart(group, new THREE.BoxGeometry(0.14, 0.44, 0.32), primary, 0, 0.22, 0);
      addPart(group, new THREE.BoxGeometry(0.1, 0.4, 0.28), darkMat, 0, 0.22, 0);
      addPart(group, new THREE.BoxGeometry(0.015, 0.32, 0.025), makeMat(def.accentColor, { emissive: def.accentColor, emissiveIntensity: 1.2 }), 0.068, 0.24, 0.13);
      addPart(group, new THREE.BoxGeometry(0.18, 0.06, 0.12), whiteMat, 0.18, 0.04, 0.12);
      break;
    }
    case 'laptop': {
      addPart(group, new THREE.BoxGeometry(0.46, 0.028, 0.32), primary, 0, 0.016, 0.06);
      addPart(group, new THREE.BoxGeometry(0.46, 0.3, 0.025), primary, 0, 0.17, -0.09, -0.2, 0, 0);
      addPart(group, new THREE.BoxGeometry(0.42, 0.25, 0.029), makeMat(0x1e1b4b, { emissive: def.accentColor, emissiveIntensity: 0.55 }), 0, 0.17, -0.088, -0.2, 0, 0);
      break;
    }
    case 'headphones': {
      addPart(group, new THREE.TorusGeometry(0.18, 0.028, 10, 24, Math.PI), primary, 0, 0.22, 0);
      addPart(group, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 16), accent, -0.18, 0.17, 0, 0, 0, Math.PI / 2);
      addPart(group, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 16), accent, 0.18, 0.17, 0, 0, 0, Math.PI / 2);
      addPart(group, new THREE.BoxGeometry(0.28, 0.03, 0.16), darkMat, 0, 0.015, 0);
      break;
    }
    case 'camera': {
      addPart(group, new THREE.BoxGeometry(0.42, 0.26, 0.18), primary, 0, 0.15, 0);
      addPart(group, new THREE.CylinderGeometry(0.095, 0.11, 0.14, 18), accent, 0, 0.15, 0.13, Math.PI / 2, 0, 0);
      addPart(group, new THREE.CylinderGeometry(0.065, 0.065, 0.16, 16), darkMat, 0, 0.15, 0.14, Math.PI / 2, 0, 0);
      addPart(group, new THREE.BoxGeometry(0.14, 0.06, 0.1), accent, 0, 0.3, 0);
      break;
    }
    case 'drone': {
      addPart(group, new THREE.BoxGeometry(0.18, 0.07, 0.22), primary, 0, 0.22, 0);
      [[-0.2, 0.24, 0.18], [0.2, 0.24, 0.18], [-0.2, 0.24, -0.18], [0.2, 0.24, -0.18]].forEach(([x, y, z]) => {
        addPart(group, new THREE.CylinderGeometry(0.018, 0.018, 0.26, 8), primary, x * 0.5, 0.22, z * 0.5, Math.PI / 2, Math.atan2(x, z), 0);
        addPart(group, new THREE.CylinderGeometry(0.095, 0.095, 0.012, 16), accent, x, y + 0.02, z);
      });
      addPart(group, new THREE.CylinderGeometry(0.08, 0.1, 0.03, 12), darkMat, 0, 0.015, 0);
      break;
    }
    case 'watch': {
      addPart(group, new THREE.BoxGeometry(0.32, 0.1, 0.32), makeMat(0x2e1065, { roughness: 0.7 }), 0, 0.05, 0);
      addPart(group, new THREE.TorusGeometry(0.13, 0.032, 12, 24), primary, 0, 0.22, 0, Math.PI / 2, 0, 0);
      addPart(group, new THREE.CylinderGeometry(0.14, 0.14, 0.06, 20), primary, 0, 0.28, 0, 0.45, 0, 0);
      addPart(group, new THREE.CircleGeometry(0.115, 20), accent, 0, 0.312, 0.01, -Math.PI / 2 + 0.45, 0, 0);
      break;
    }
    case 'ring_box': {
      addPart(group, new THREE.BoxGeometry(0.28, 0.14, 0.28), primary, 0, 0.07, 0);
      addPart(group, new THREE.BoxGeometry(0.28, 0.06, 0.28), primary, 0, 0.22, -0.1, -0.9, 0, 0);
      addPart(group, new THREE.TorusGeometry(0.075, 0.016, 10, 20), goldMat, 0, 0.2, 0);
      addPart(group, new THREE.OctahedronGeometry(0.055, 0), makeMat(def.accentColor, { emissive: 0x38bdf8, emissiveIntensity: 0.9, roughness: 0.05 }), 0, 0.29, 0);
      break;
    }
    case 'necklace': {
      addPart(group, new THREE.ConeGeometry(0.16, 0.34, 16), darkMat, 0, 0.17, 0);
      for (let i = 0; i < 11; i++) {
        const t = (i / 10) * Math.PI;
        addPart(group, new THREE.SphereGeometry(0.028, 10, 10), primary, Math.cos(t) * 0.13, 0.29 - Math.sin(t) * 0.14, 0.11);
      }
      addPart(group, new THREE.OctahedronGeometry(0.05, 0), accent, 0, 0.11, 0.13);
      break;
    }
    case 'perfume': {
      addPart(group, new THREE.CylinderGeometry(0.15, 0.13, 0.32, 16), makeMat(def.primaryColor, { transparent: true, opacity: 0.85, roughness: 0.08, clearcoat: 1, emissive: def.emissiveColor, emissiveIntensity: 0.35 }), 0, 0.16, 0);
      addPart(group, new THREE.CylinderGeometry(0.05, 0.05, 0.08, 12), goldMat, 0, 0.36, 0);
      addPart(group, new THREE.BoxGeometry(0.11, 0.11, 0.11), goldMat, 0, 0.45, 0);
      break;
    }
    case 'bag': {
      addPart(group, new THREE.BoxGeometry(0.4, 0.28, 0.18), primary, 0, 0.14, 0);
      addPart(group, new THREE.TorusGeometry(0.11, 0.02, 8, 18, Math.PI), accent, 0, 0.28, 0);
      addPart(group, new THREE.BoxGeometry(0.08, 0.06, 0.04), goldMat, 0, 0.19, 0.1);
      break;
    }
    case 'sunglasses': {
      addPart(group, new THREE.BoxGeometry(0.24, 0.04, 0.16), darkMat, 0, 0.02, 0);
      addPart(group, new THREE.CylinderGeometry(0.09, 0.09, 0.025, 16), primary, -0.11, 0.18, 0, Math.PI / 2, 0, 0);
      addPart(group, new THREE.CylinderGeometry(0.09, 0.09, 0.025, 16), primary, 0.11, 0.18, 0, Math.PI / 2, 0, 0);
      addPart(group, new THREE.TorusGeometry(0.095, 0.012, 8, 20), accent, -0.11, 0.18, 0);
      addPart(group, new THREE.TorusGeometry(0.095, 0.012, 8, 20), accent, 0.11, 0.18, 0);
      addPart(group, new THREE.BoxGeometry(0.06, 0.015, 0.02), accent, 0, 0.2, 0);
      break;
    }
    case 'snow_globe': {
      addPart(group, new THREE.CylinderGeometry(0.18, 0.21, 0.13, 20), accent, 0, 0.065, 0);
      addPart(group, new THREE.ConeGeometry(0.09, 0.2, 10), makeMat(0x166534, { roughness: 0.8 }), 0, 0.22, 0);
      addPart(group, new THREE.SphereGeometry(0.22, 20, 20), makeMat(0xdbeafe, { transparent: true, opacity: 0.42, roughness: 0.05, clearcoat: 1 }), 0, 0.29, 0);
      break;
    }
    case 'mini_tree': {
      addPart(group, new THREE.CylinderGeometry(0.08, 0.06, 0.12, 10), makeMat(0x991b1b), 0, 0.06, 0);
      addPart(group, new THREE.ConeGeometry(0.22, 0.24, 12), primary, 0, 0.22, 0);
      addPart(group, new THREE.ConeGeometry(0.16, 0.22, 12), primary, 0, 0.36, 0);
      addPart(group, new THREE.ConeGeometry(0.1, 0.18, 12), primary, 0, 0.48, 0);
      addPart(group, new THREE.OctahedronGeometry(0.055, 0), accent, 0, 0.59, 0);
      break;
    }
    case 'trophy': {
      addPart(group, new THREE.BoxGeometry(0.22, 0.09, 0.22), accent, 0, 0.045, 0);
      addPart(group, new THREE.CylinderGeometry(0.035, 0.07, 0.16, 12), primary, 0, 0.17, 0);
      addPart(group, new THREE.CylinderGeometry(0.16, 0.07, 0.22, 18), primary, 0, 0.34, 0);
      addPart(group, new THREE.TorusGeometry(0.07, 0.015, 8, 16), primary, -0.15, 0.34, 0);
      addPart(group, new THREE.TorusGeometry(0.07, 0.015, 8, 16), primary, 0.15, 0.34, 0);
      break;
    }
    case 'chocolate':
    case 'cake': {
      if (def.shape === 'chocolate') {
        addPart(group, new THREE.BoxGeometry(0.46, 0.12, 0.34), primary, 0, 0.06, 0);
        addPart(group, new THREE.BoxGeometry(0.48, 0.04, 0.36), accent, 0, 0.125, 0);
        for (let ix = -1; ix <= 1; ix++) {
          for (let iz = -1; iz <= 1; iz += 2) {
            addPart(group, new THREE.SphereGeometry(0.042, 10, 10), makeMat(0x3e1d0f, { roughness: 0.3 }), ix * 0.12, 0.15, iz * 0.07);
          }
        }
      } else {
        addPart(group, new THREE.CylinderGeometry(0.25, 0.25, 0.16, 22), primary, 0, 0.08, 0);
        addPart(group, new THREE.CylinderGeometry(0.18, 0.18, 0.14, 22), whiteMat, 0, 0.23, 0);
        addPart(group, new THREE.CylinderGeometry(0.015, 0.015, 0.12, 8), accent, 0, 0.35, 0);
        addPart(group, new THREE.SphereGeometry(0.032, 8, 8), makeMat(0xfef08a, { emissive: 0xf59e0b, emissiveIntensity: 1.8 }), 0, 0.43, 0);
      }
      break;
    }
    case 'cocoa': {
      addPart(group, new THREE.CylinderGeometry(0.16, 0.14, 0.28, 18), primary, 0, 0.14, 0);
      addPart(group, new THREE.TorusGeometry(0.08, 0.02, 8, 16), primary, 0.16, 0.15, 0);
      addPart(group, new THREE.CircleGeometry(0.14, 18), makeMat(0x451a03, { roughness: 0.25 }), 0, 0.27, 0, -Math.PI / 2, 0, 0);
      addPart(group, new THREE.SphereGeometry(0.04, 10, 10), accent, -0.04, 0.29, 0.03);
      addPart(group, new THREE.SphereGeometry(0.04, 10, 10), accent, 0.05, 0.29, -0.02);
      break;
    }
    case 'candle': {
      addPart(group, new THREE.CylinderGeometry(0.14, 0.18, 0.06, 18), accent, 0, 0.03, 0);
      addPart(group, new THREE.CylinderGeometry(0.09, 0.09, 0.32, 16), primary, 0, 0.22, 0);
      addPart(group, new THREE.ConeGeometry(0.04, 0.12, 10), makeMat(0xfde047, { emissive: 0xf59e0b, emissiveIntensity: 2.0 }), 0, 0.44, 0);
      break;
    }
    case 'bell': {
      addPart(group, new THREE.ConeGeometry(0.2, 0.28, 18), primary, 0, 0.18, 0);
      addPart(group, new THREE.SphereGeometry(0.055, 10, 10), primary, 0, 0.04, 0);
      addPart(group, new THREE.TorusGeometry(0.07, 0.022, 8, 16), accent, 0, 0.34, 0);
      break;
    }
    case 'guitar':
    case 'violin': {
      addPart(group, new THREE.CylinderGeometry(0.14, 0.16, 0.07, 16), primary, 0, 0.16, 0, Math.PI / 2, 0, 0);
      addPart(group, new THREE.CylinderGeometry(0.1, 0.11, 0.07, 16), primary, 0, 0.31, 0, Math.PI / 2, 0, 0);
      addPart(group, new THREE.BoxGeometry(0.05, 0.28, 0.03), accent, 0, 0.48, 0);
      addPart(group, new THREE.BoxGeometry(0.08, 0.08, 0.035), darkMat, 0, 0.62, 0);
      addPart(group, new THREE.CircleGeometry(0.045, 12), darkMat, 0, 0.22, 0.038);
      break;
    }
    case 'crystal_heart': {
      addPart(group, new THREE.CylinderGeometry(0.14, 0.18, 0.07, 18), darkMat, 0, 0.035, 0);
      addPart(group, new THREE.SphereGeometry(0.12, 16, 16), primary, -0.09, 0.36, 0);
      addPart(group, new THREE.SphereGeometry(0.12, 16, 16), primary, 0.09, 0.36, 0);
      addPart(group, new THREE.ConeGeometry(0.19, 0.24, 16), primary, 0, 0.21, 0, Math.PI, 0, 0);
      break;
    }
    case 'moon_lamp': {
      addPart(group, new THREE.CylinderGeometry(0.14, 0.18, 0.08, 16), accent, 0, 0.04, 0);
      addPart(group, new THREE.SphereGeometry(0.19, 20, 20), makeMat(def.primaryColor, { emissive: 0xfacc15, emissiveIntensity: 0.75, roughness: 0.3 }), 0, 0.28, 0);
      break;
    }
    case 'rocket': {
      addPart(group, new THREE.CylinderGeometry(0.09, 0.11, 0.36, 14), primary, 0, 0.22, 0);
      addPart(group, new THREE.ConeGeometry(0.09, 0.18, 14), accent, 0, 0.49, 0);
      addPart(group, new THREE.BoxGeometry(0.28, 0.1, 0.03), accent, 0, 0.08, 0);
      addPart(group, new THREE.BoxGeometry(0.03, 0.1, 0.28), accent, 0, 0.08, 0);
      break;
    }
    case 'football':
    case 'basketball': {
      addPart(group, new THREE.SphereGeometry(0.19, 20, 20), primary, 0, 0.2, 0);
      addPart(group, new THREE.TorusGeometry(0.19, 0.01, 6, 20), accent, 0, 0.2, 0);
      addPart(group, new THREE.TorusGeometry(0.19, 0.01, 6, 20), accent, 0, 0.2, 0, Math.PI / 2, 0, 0);
      break;
    }
    case 'golden_key': {
      addPart(group, new THREE.TorusGeometry(0.11, 0.03, 10, 20), primary, 0, 0.42, 0);
      addPart(group, new THREE.CylinderGeometry(0.025, 0.025, 0.32, 10), primary, 0, 0.18, 0);
      addPart(group, new THREE.BoxGeometry(0.11, 0.04, 0.03), primary, 0.055, 0.1, 0);
      addPart(group, new THREE.BoxGeometry(0.08, 0.04, 0.03), primary, 0.04, 0.18, 0);
      addPart(group, new THREE.OctahedronGeometry(0.055, 0), accent, 0, 0.42, 0);
      break;
    }
    case 'penguin':
    case 'owl': {
      addPart(group, new THREE.SphereGeometry(0.17, 16, 16), primary, 0, 0.21, 0);
      addPart(group, new THREE.SphereGeometry(0.125, 16, 16), whiteMat, 0, 0.19, 0.08);
      addPart(group, new THREE.SphereGeometry(0.12, 14, 14), primary, 0, 0.39, 0);
      addPart(group, new THREE.ConeGeometry(0.035, 0.09, 8), accent, 0, 0.38, 0.12, Math.PI / 2, 0, 0);
      addPart(group, new THREE.SphereGeometry(0.018, 8, 8), darkMat, -0.045, 0.42, 0.1);
      addPart(group, new THREE.SphereGeometry(0.018, 8, 8), darkMat, 0.045, 0.42, 0.1);
      addPart(group, new THREE.BoxGeometry(0.09, 0.04, 0.1), accent, -0.07, 0.02, 0.07);
      addPart(group, new THREE.BoxGeometry(0.09, 0.04, 0.1), accent, 0.07, 0.02, 0.07);
      break;
    }
    default: {
      // Sculpted decorative pedestal + unique hero silhouette for remaining items
      // (sleigh, scarf, santa_hat, stocking, snowman_fig, reindeer, sneaker, harp, etc.)
      if (def.shape === 'snowman_fig') {
        addPart(group, new THREE.SphereGeometry(0.15, 14, 14), whiteMat, 0, 0.15, 0);
        addPart(group, new THREE.SphereGeometry(0.11, 14, 14), whiteMat, 0, 0.34, 0);
        addPart(group, new THREE.SphereGeometry(0.08, 14, 14), whiteMat, 0, 0.48, 0);
        addPart(group, new THREE.ConeGeometry(0.02, 0.09, 8), accent, 0, 0.48, 0.09, Math.PI / 2, 0, 0);
        addPart(group, new THREE.CylinderGeometry(0.08, 0.09, 0.1, 12), darkMat, 0, 0.58, 0);
      } else if (def.shape === 'santa_hat') {
        addPart(group, new THREE.TorusGeometry(0.18, 0.055, 10, 20), accent, 0, 0.08, 0, Math.PI / 2, 0, 0);
        addPart(group, new THREE.ConeGeometry(0.18, 0.36, 14), primary, 0, 0.28, 0);
        addPart(group, new THREE.SphereGeometry(0.06, 10, 10), accent, 0.05, 0.47, 0);
      } else if (def.shape === 'reindeer') {
        addPart(group, new THREE.BoxGeometry(0.32, 0.16, 0.16), primary, 0, 0.22, 0);
        addPart(group, new THREE.SphereGeometry(0.095, 12, 12), primary, 0.18, 0.38, 0);
        addPart(group, new THREE.SphereGeometry(0.03, 8, 8), accent, 0.27, 0.37, 0);
        addPart(group, new THREE.CylinderGeometry(0.02, 0.02, 0.18, 6), primary, -0.1, 0.09, 0.05);
        addPart(group, new THREE.CylinderGeometry(0.02, 0.02, 0.18, 6), primary, 0.1, 0.09, 0.05);
        addPart(group, new THREE.CylinderGeometry(0.015, 0.015, 0.15, 6), goldMat, 0.16, 0.49, 0.06, 0.3, 0, 0);
        addPart(group, new THREE.CylinderGeometry(0.015, 0.015, 0.15, 6), goldMat, 0.16, 0.49, -0.06, -0.3, 0, 0);
      } else if (def.shape === 'sleigh') {
        addPart(group, new THREE.BoxGeometry(0.46, 0.18, 0.26), primary, 0, 0.18, 0);
        addPart(group, new THREE.BoxGeometry(0.52, 0.03, 0.03), accent, 0, 0.04, 0.11);
        addPart(group, new THREE.BoxGeometry(0.52, 0.03, 0.03), accent, 0, 0.04, -0.11);
        addPart(group, new THREE.BoxGeometry(0.08, 0.2, 0.26), primary, -0.22, 0.28, 0);
      } else if (def.shape === 'harp') {
        addPart(group, new THREE.CylinderGeometry(0.14, 0.16, 0.06, 16), primary, 0, 0.03, 0);
        addPart(group, new THREE.TorusGeometry(0.18, 0.025, 10, 20, Math.PI * 1.2), primary, 0, 0.28, 0, 0, 0, -0.4);
        for (let i = -2; i <= 2; i++) {
          addPart(group, new THREE.CylinderGeometry(0.005, 0.005, 0.32, 6), accent, i * 0.038, 0.25, 0);
        }
      } else if (def.shape === 'sneaker') {
        addPart(group, new THREE.BoxGeometry(0.46, 0.07, 0.18), primary, 0, 0.035, 0);
        addPart(group, new THREE.BoxGeometry(0.38, 0.12, 0.16), primary, -0.02, 0.12, 0);
        addPart(group, new THREE.BoxGeometry(0.16, 0.1, 0.165), accent, -0.12, 0.17, 0);
      } else {
        // scarf, stocking, etc.
        addPart(group, new THREE.BoxGeometry(0.32, 0.28, 0.26), primary, 0, 0.14, 0);
        addPart(group, new THREE.TorusGeometry(0.14, 0.055, 10, 18), accent, 0, 0.31, 0, Math.PI / 2, 0, 0);
        addPart(group, new THREE.BoxGeometry(0.12, 0.2, 0.05), accent, 0.06, 0.2, 0.15);
      }
      break;
    }
  }

  // Subtle glowing ground halo ring so every placed gift feels precious under the tree
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.012, 6, 24),
    makeMat(def.accentColor, { emissive: def.accentColor, emissiveIntensity: 0.45, roughness: 0.2 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.015;
  group.add(ring);

  return group;
}
