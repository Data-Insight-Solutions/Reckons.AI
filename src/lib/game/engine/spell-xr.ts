import * as THREE from 'three';

export interface XRStatus { available: boolean; presenting: boolean; pending: boolean; message: string }
export interface XRAction { id: string; label: string; run(): void; disabled?: boolean }

/** The headset owns the frame loop. Every essential control also exists as geometry;
 * DOM overlays are optional in WebXR and cannot be the only way to resume or exit. */
export function createSpellXR(renderer: THREE.WebGLRenderer, scene: THREE.Scene, options: {
  enabled: boolean;
  onState(state: XRStatus): void;
  onStart(): void;
  onPoint(ray: THREE.Raycaster): void;
  targets(): THREE.Object3D[];
  status(): string;
  actions(): XRAction[];
}) {
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFramebufferScaleFactor(1);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 90);
  const rig = new THREE.Group(); rig.position.set(0, 0, 5.7); rig.add(camera); scene.add(rig);
  const panel = new THREE.Group(); panel.position.set(0, 1.2, 3.7); panel.visible = false; scene.add(panel);
  const ray = new THREE.Raycaster(), direction = new THREE.Vector3(), position = new THREE.Vector3();
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.018, 24), new THREE.MeshBasicMaterial({ color: '#f6df9f', depthTest: false }));
  reticle.renderOrder = 30; reticle.visible = false; scene.add(reticle);
  let disposed = false, session: XRSession | null = null, signature = '', dwelling = '', dwellTime = 0, fired = false;
  let state: XRStatus = { available: false, presenting: false, pending: false, message: 'Checking headset support…' };
  const buttons: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  const resources: { texture: THREE.CanvasTexture; canvas: HTMLCanvasElement }[] = [];
  function label(width: number, height: number) {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 128;
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false }));
    mesh.renderOrder = 25; panel.add(mesh); resources.push({ texture, canvas }); return mesh;
  }
  const heading = label(3.5, 0.32); heading.position.y = 0.98;
  for (let i = 0; i < 8; i++) { const b = label(1.7, 0.25); b.position.set(i % 2 ? 0.89 : -0.89, 0.62 - Math.floor(i / 2) * 0.3, 0); buttons.push(b); }
  function draw(index: number, text: string, muted = false) {
    const { canvas, texture } = resources[index], ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#111c2dea'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = muted ? '#47515b' : '#b7aa7d'; ctx.lineWidth = 5; ctx.strokeRect(3, 3, 1018, 122);
    ctx.font = '48px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = muted ? '#89949f' : '#fff1ce';
    ctx.fillText(text, 512, 64, 970); texture.needsUpdate = true;
  }
  function emit(next: Partial<XRStatus>) { state = { ...state, ...next }; if (!disposed) options.onState(state); }
  const controllers = [0, 1].map(index => {
    const controller = renderer.xr.getController(index); rig.add(controller);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: '#e8d7a7' }));
    line.scale.z = 8; controller.add(line);
    const select = () => {
      if (!renderer.xr.isPresenting || session?.visibilityState !== 'visible') return;
      controller.updateWorldMatrix(true, false);
      ray.ray.origin.setFromMatrixPosition(controller.matrixWorld);
      ray.ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
      activate(ray);
    };
    controller.addEventListener('select', select); return { controller, line, select };
  });
  function menuHit(caster: THREE.Raycaster) {
    const hit = caster.intersectObjects(buttons.filter(b => b.visible), false)[0];
    return hit ? { hit, action: options.actions()[buttons.indexOf(hit.object as typeof buttons[number])] } : undefined;
  }
  function activate(caster: THREE.Raycaster) {
    const item = menuHit(caster);
    if (item) { if (!item.action?.disabled) item.action?.run(); }
    else options.onPoint(caster);
  }
  function end() {
    session?.removeEventListener('end', end); session = null;
    panel.visible = reticle.visible = false; previous = 0; dwelling = ''; fired = false;
    emit({ presenting: false, pending: false, message: 'Headset session ended.' });
  }
  let previous = 0;
  function update(now: number) {
    if (!renderer.xr.isPresenting) return;
    const dt = previous ? Math.min(0.1, (now - previous) / 1000) : 0; previous = now;
    panel.visible = true;
    const actions = options.actions(), title = options.status();
    const next = JSON.stringify([title, actions.map(a => [a.label, a.disabled])]);
    if (signature !== next) {
      signature = next; draw(0, title);
      buttons.forEach((button, i) => { button.visible = !!actions[i]; if (actions[i]) draw(i + 1, actions[i].label, actions[i].disabled); });
    }
    // Without a tracked pointing controller, dwell on a menu item or scene target. Leaving
    // the target is required before another activation; staring cannot machine-gun a spell.
    const pointing = [...(session?.inputSources ?? [])].some(input => input.targetRayMode === 'tracked-pointer');
    reticle.visible = !pointing && session?.visibilityState === 'visible';
    if (!reticle.visible) { dwelling = ''; dwellTime = 0; return; }
    rig.updateMatrixWorld(true); renderer.xr.updateCamera(camera);
    const view = renderer.xr.getCamera();
    // The ArrayCamera has no parent even though WebXR multiplies in our rig. Calling
    // getWorldPosition() would recompute matrixWorld and discard that translation.
    position.setFromMatrixPosition(view.matrixWorld); direction.set(0, 0, -1).transformDirection(view.matrixWorld);
    ray.set(position, direction);
    const item = menuHit(ray);
    const target = item ? `menu:${item.action?.id}` : sceneTarget(ray)?.id ?? '';
    const distance = item?.hit.distance ?? sceneTarget(ray)?.distance ?? 3;
    reticle.position.copy(position).addScaledVector(direction, distance - 0.025); reticle.quaternion.setFromRotationMatrix(view.matrixWorld);
    if (!target || target !== dwelling) { dwelling = target; dwellTime = 0; fired = false; }
    else if (!fired && (dwellTime += dt) >= 1.2) { fired = true; activate(ray); }
    reticle.scale.setScalar(1 + Math.min(1, dwellTime / 1.2) * 0.6);
  }
  // Use the same addressable targets as controller and pointer casting, including
  // targets nested inside room groups such as the moonlit window.
  function sceneTarget(caster: THREE.Raycaster) {
    const hit = caster.intersectObjects(options.targets(), true)[0]; if (!hit) return;
    let node: THREE.Object3D | null = hit.object;
    while (node && !node.userData.id) node = node.parent;
    return node ? { id: node.userData.id as string, distance: hit.distance } : undefined;
  }
  async function probe() {
    if (!options.enabled) { emit({ message: 'VR is available in the Moon Study first.' }); return; }
    if (!window.isSecureContext) { emit({ message: 'VR needs HTTPS or localhost.' }); return; }
    if (!navigator.xr) { emit({ message: 'No WebXR headset support in this browser.' }); return; }
    try { const available = await navigator.xr.isSessionSupported('immersive-vr'); emit({ available, message: available ? 'Headset ready. Aim and trigger to cast; gaze dwell is available without a controller.' : 'No immersive VR headset detected.' }); }
    catch { emit({ message: 'Headset support could not be checked.' }); }
  }
  navigator.xr?.addEventListener('devicechange', probe); void probe();
  return {
    camera, update,
    get presenting() { return renderer.xr.isPresenting; },
    get visible() { return !session || session.visibilityState === 'visible'; },
    async enter() {
      if (disposed || state.pending || session || !state.available || !navigator.xr) return false;
      emit({ pending: true, message: 'Opening headset…' });
      let acquired: XRSession | undefined;
      try {
        // Keep requestSession in the caller's click gesture, before any asynchronous work.
        acquired = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
        if (disposed) { await acquired.end(); return false; }
        session = acquired; session.addEventListener('end', end);
        await renderer.xr.setSession(session);
        if (disposed) { await acquired.end(); return false; }
        options.onStart(); emit({ presenting: true, pending: false, message: 'In VR. Aim and trigger, or dwell with your gaze.' }); return true;
      } catch (error) {
        await acquired?.end().catch(() => {}); end();
        emit({ pending: false, message: `Could not enter VR: ${error instanceof Error ? error.message : String(error)}` }); return false;
      }
    },
    async exit() { await session?.end(); },
    dispose() {
      disposed = true; navigator.xr?.removeEventListener('devicechange', probe);
      session?.removeEventListener('end', end); void session?.end().catch(() => {}); session = null;
      for (const { controller, line, select } of controllers) { controller.removeEventListener('select', select); controller.remove(line); line.geometry.dispose(); line.material.dispose(); }
      for (const button of [heading, ...buttons]) { button.geometry.dispose(); button.material.dispose(); }
      resources.forEach(r => r.texture.dispose()); reticle.geometry.dispose(); reticle.material.dispose();
      scene.remove(rig, panel, reticle);
    },
  };
}
