import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GiftDefinition } from '../data/giftsCatalog.ts';
import { buildGift3DModel } from './giftModels3D.ts';

export function GiftPreview3D({ gift }: { gift: GiftDefinition }) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    const w = el.clientWidth || 220;
    const h = el.clientHeight || 180;
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room, 0.05).texture;
    room.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 20);
    camera.position.set(0.85, 0.72, 1.35);
    camera.lookAt(0, 0.25, 0);

    scene.add(new THREE.HemisphereLight(0xd8c8ff, 0x201540, 1.1));
    const key = new THREE.DirectionalLight(0xffe4aa, 2.2);
    key.position.set(3, 5, 4);
    scene.add(key);

    const model = buildGift3DModel(gift);
    scene.add(model);

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      model.rotation.y = t * 0.9;
      model.position.y = Math.sin(t * 2.2) * 0.03;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [gift]);

  return (
    <div
      ref={ref}
      className="w-full h-44 rounded-xl bg-gradient-to-b from-[#23154f] to-[#110a29] border border-[#e2b85b]/30 flex items-center justify-center overflow-hidden"
    />
  );
}
