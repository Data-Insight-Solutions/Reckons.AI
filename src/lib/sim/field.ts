/**
 * F285.4 — the previews of interactive mode as solid things: they fall, bounce, float, swing, and
 * can be picked up and thrown. Rapier does the physics, flattened to the plane of the screen.
 *
 * Everything here is in screen pixels with y down, because that is what the caller draws in; the
 * conversion to meters stays inside. Nothing here reads or writes a fact: where a thing comes to
 * rest is how the view looks, never a fact (kb:rapier-physics).
 */
import type { RigidBody, ImpulseJoint, World } from '@dimforge/rapier3d-compat';
import type { Behavior } from '../rdf/physics-behavior';

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Thing { key: string; x: number; y: number; w: number; h: number; behavior: Behavior; hangsFrom?: string | null }
export interface Pose { x: number; y: number; /** Radians, clockwise on screen. */ angle: number }
export interface Rope { key: string; from: { x: number; y: number }; to: { x: number; y: number } }

export const MAX_THINGS = 120;
const PX = 100; // pixels in a meter: a 96 px picture is about as big as a real framed one
const DT = 1 / 60;
const FASTEST = 22; // m/s, so a hard throw stays on the screen
/** Half the depth of a card, much more than its width: two that start in the same place are then pushed apart sideways, not front to back, which a flat view cannot do. */
const DEEP = 4;

type Rapier = typeof import('@dimforge/rapier3d-compat').default;
interface Held { thing: Thing; body: RigidBody; was: Pose; now: Pose; rope: { top: RigidBody; joint: ImpulseJoint } | null }

export class Field {
  private world: World;
  private things = new Map<string, Held>();
  private walls: RigidBody[] = [];
  private hand: { body: RigidBody; joint: ImpulseJoint; key: string; to: { x: number; y: number }; damping: number } | null = null;
  private owed = 0;
  private clock = 0;

  constructor(private R: Rapier, things: readonly Thing[], private box: Box) {
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT;
    this.buildWalls();
    for (const t of things.slice(0, MAX_THINGS)) this.add(t);
    for (const h of this.things.values()) this.hang(h);
  }

  private buildWalls() {
    for (const w of this.walls) this.world.removeRigidBody(w);
    const { left, top, right, bottom } = this.box, R = this.R, T = 5; // thick, so nothing gets through
    const w = Math.max(1, right - left) / PX, h = Math.max(1, bottom - top) / PX, cx = (left + right) / 2 / PX, cy = -(top + bottom) / 2 / PX;
    const wall = (x: number, y: number, hx: number, hy: number) => {
      const b = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x, y, 0));
      this.world.createCollider(R.ColliderDesc.cuboid(hx, hy, 5).setFriction(0.6), b);
      return b;
    };
    this.walls = [wall(cx, cy - h / 2 - T, w / 2 + 2 * T, T), wall(cx, cy + h / 2 + T, w / 2 + 2 * T, T), wall(cx - w / 2 - T, cy, T, h / 2 + 2 * T), wall(cx + w / 2 + T, cy, T, h / 2 + 2 * T)];
  }

  private inside(x: number, y: number, w = 0, h = 0) {
    const { left, top, right, bottom } = this.box, mid = (v: number, a: number, b: number) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)));
    return { x: mid(x, left + w / 2, right - w / 2), y: mid(y, top + h / 2, bottom - h / 2) };
  }

  private add(t: Thing) {
    const R = this.R, at = this.inside(t.x, t.y, t.w, t.h);
    const thing = { ...t, ...at };
    const body = this.world.createRigidBody((t.behavior === 'still' ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic())
      .setTranslation(at.x / PX, -at.y / PX, 0).enabledTranslations(true, true, false).enabledRotations(false, false, true).setCcdEnabled(true));
    const round = Math.min(0.06, t.w / PX / 6, t.h / PX / 6);
    this.world.createCollider(R.ColliderDesc.roundCuboid(t.w / 2 / PX - round, t.h / 2 / PX - round, DEEP, round).setDensity(1).setFriction(0.5), body);
    const pose = { ...at, angle: 0 }, held: Held = { thing, body, was: pose, now: pose, rope: null };
    this.things.set(t.key, held);
    this.behave(held);
  }

  /** The parts of a behavior that can change while it runs. */
  private behave(h: Held) {
    const b = h.thing.behavior, floats = b === 'float';
    h.body.setGravityScale(floats ? 0 : 1, true);
    h.body.setLinearDamping(floats ? 0.9 : b === 'swing' ? 0.25 : 0.05);
    h.body.setAngularDamping(floats ? 1.2 : b === 'swing' ? 0.8 : 0.4);
    const c = h.body.collider(0);
    c.setRestitution(b === 'bounce' ? 0.85 : floats ? 0.5 : 0.12);
    // A bouncy thing bounces off an ordinary floor, and not only off another bouncy thing.
    c.setRestitutionCombineRule(this.R.CoefficientCombineRule.Max);
  }

  private hang(h: Held) {
    if (h.rope) { this.world.removeImpulseJoint(h.rope.joint, true); if (h.rope.top.userData === 'peg') this.world.removeRigidBody(h.rope.top); h.rope = null; }
    if (h.thing.behavior !== 'swing') return;
    const R = this.R, up = h.thing.h / 2 / PX, other = h.thing.hangsFrom && h.thing.hangsFrom !== h.thing.key ? this.things.get(h.thing.hangsFrom) : undefined;
    let top: RigidBody, a = { x: 0, y: 0, z: 0 };
    const p = h.body.translation();
    if (other && !this.loops(h.thing.key, other)) { top = other.body; a = { x: 0, y: -other.thing.h / 2 / PX, z: 0 }; }
    else {
      const peg = this.inside(p.x * PX, -p.y * PX - h.thing.h / 2 - 90);
      top = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(peg.x / PX, -peg.y / PX, 0)); top.userData = 'peg';
    }
    const t = top.translation(), long = Math.max(0.15, Math.hypot(t.x + a.x - p.x, t.y + a.y - (p.y + up)));
    h.rope = { top, joint: this.world.createImpulseJoint(R.JointData.rope(long, a, { x: 0, y: up, z: 0 }), top, h.body, true) };
    // Off its rest by a little, so that a thing that swings is seen to swing.
    if (h.thing.behavior === 'swing') h.body.setLinvel({ x: h.thing.key.length % 2 ? 1.1 : -1.1, y: 0, z: 0 }, true);
  }

  private loops(key: string, from: Held): boolean {
    for (let h: Held | undefined = from, n = 0; h && n < MAX_THINGS; n++) { if (h.thing.key === key) return true; h = h.thing.behavior === 'swing' && h.thing.hangsFrom ? this.things.get(h.thing.hangsFrom) : undefined; }
    return false;
  }

  /** Move time on. Returns false when everything has come to rest and there is nothing to draw. */
  step(seconds: number): boolean {
    this.owed = Math.min(this.owed + Math.max(0, seconds), 5 * DT); // after a pause, carry on; do not catch up
    while (this.owed >= DT) {
      this.owed -= DT; this.clock += DT;
      if (this.hand) {
        const p = this.hand.body.translation(), dx = this.hand.to.x / PX - p.x, dy = -this.hand.to.y / PX - p.y, d = Math.hypot(dx, dy), k = d > FASTEST * DT ? (FASTEST * DT) / d : 1;
        this.hand.body.setNextKinematicTranslation({ x: p.x + dx * k, y: p.y + dy * k, z: 0 });
      }
      for (const h of this.things.values()) {
        const b = h.body;
        if (h.thing.behavior === 'float' && this.hand?.key !== h.thing.key) {
          // Drifts about its own place, and finds its way back there after it was thrown.
          const p = b.translation(), m = b.mass(), s = h.thing.key.length * 1.7, t = this.clock;
          b.resetForces(true); b.resetTorques(true);
          b.addForce({ x: m * (0.5 * (h.thing.x / PX - p.x) + 0.12 * Math.sin(0.7 * t + s)), y: m * (0.5 * (-h.thing.y / PX - p.y) + 0.16 * Math.cos(0.9 * t + s)), z: 0 }, true);
          const r = b.rotation(), turn = 2 * Math.atan2(r.z, r.w);
          b.addTorque({ x: 0, y: 0, z: -0.02 * m * Math.atan2(Math.sin(turn), Math.cos(turn)) }, true);
        }
        const v = b.linvel(), fast = Math.hypot(v.x, v.y);
        if (fast > FASTEST) b.setLinvel({ x: (v.x / fast) * FASTEST, y: (v.y / fast) * FASTEST, z: 0 }, true);
      }
      this.world.step();
      for (const h of this.things.values()) { h.was = h.now; h.now = this.read(h.body); }
    }
    return this.hand !== null || [...this.things.values()].some((h) => h.body.isDynamic() && !h.body.isSleeping());
  }

  private read(b: RigidBody): Pose { const p = b.translation(), r = b.rotation(); return { x: p.x * PX, y: -p.y * PX, angle: -2 * Math.atan2(r.z, r.w) }; }

  /** Where a thing is now, smoothed between two steps so it is even on any screen. */
  pose(key: string): Pose | null {
    const h = this.things.get(key); if (!h) return null;
    const k = this.owed / DT, turn = Math.atan2(Math.sin(h.now.angle - h.was.angle), Math.cos(h.now.angle - h.was.angle));
    return { x: h.was.x + (h.now.x - h.was.x) * k, y: h.was.y + (h.now.y - h.was.y) * k, angle: h.was.angle + turn * k };
  }

  ropes(): Rope[] {
    const out: Rope[] = [];
    for (const h of this.things.values()) {
      if (!h.rope) continue;
      const end = (p: Pose, up: number) => ({ x: p.x + Math.sin(p.angle) * up, y: p.y - Math.cos(p.angle) * up });
      const other = [...this.things.values()].find((o) => o.body === h.rope!.top || o.body.handle === h.rope!.top.handle);
      const from = other ? end(this.pose(other.thing.key)!, -other.thing.h / 2) : this.read(h.rope.top);
      out.push({ key: h.thing.key, from: { x: from.x, y: from.y }, to: end(this.pose(h.thing.key)!, h.thing.h / 2) });
    }
    return out;
  }

  /** Pick a thing up at a point on it. It hangs from the hand there, so a corner swings. */
  grab(key: string, x: number, y: number): boolean {
    const h = this.things.get(key); if (!h || !h.body.isDynamic()) return false;
    this.release();
    const R = this.R, p = this.pose(key)!, dx = (x - p.x) / PX, dy = -(y - p.y) / PX, a = p.angle; // undo a clockwise turn
    const local = { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a), z: 0 };
    const body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x / PX, -y / PX, 0));
    const joint = this.world.createImpulseJoint(R.JointData.spherical({ x: 0, y: 0, z: 0 }, local), body, h.body, true);
    const damping = h.body.angularDamping(); h.body.setAngularDamping(4);
    this.hand = { body, joint, key, to: { x, y }, damping };
    return true;
  }
  drag(x: number, y: number) { if (this.hand) this.hand.to = this.inside(x, y); }
  /** Let go; the thing keeps the speed the hand gave it. */
  release() {
    if (!this.hand) return;
    const { body, joint, key, damping } = this.hand; this.hand = null;
    this.world.removeImpulseJoint(joint, true); this.world.removeRigidBody(body);
    this.things.get(key)?.body.setAngularDamping(damping);
  }

  /** Push one thing, for the arrow keys. */
  push(key: string, x: number, y: number) { const b = this.things.get(key)?.body; if (b?.isDynamic()) b.applyImpulse({ x: x * b.mass() * 3, y: -y * b.mass() * 5, z: 0 }, true); }

  shake(random: () => number = Math.random) {
    for (const { body: b } of this.things.values()) if (b.isDynamic()) { const m = b.mass(); b.applyImpulse({ x: (random() - 0.5) * 10 * m, y: (2 + random() * 5) * m, z: 0 }, true); b.applyTorqueImpulse({ x: 0, y: 0, z: (random() - 0.5) * 0.6 * m }, true); }
  }

  setBehavior(key: string, behavior: Behavior) {
    const h = this.things.get(key); if (!h || h.thing.behavior === behavior) return;
    if (this.hand?.key === key) this.release();
    const p = this.read(h.body); h.thing = { ...h.thing, x: p.x, y: p.y, behavior };
    h.body.setBodyType(behavior === 'still' ? this.R.RigidBodyType.Fixed : this.R.RigidBodyType.Dynamic, true);
    h.body.resetForces(true); h.body.resetTorques(true);
    this.behave(h); this.hang(h);
    // Whatever was resting on it, or hanging from it, has to notice.
    for (const o of this.things.values()) if (o.body.isDynamic()) o.body.wakeUp();
  }

  setBox(box: Box) {
    // The page measures its panels often; the same answer again must not wake what is at rest.
    if (box.left === this.box.left && box.top === this.box.top && box.right === this.box.right && box.bottom === this.box.bottom) return;
    this.box = box; this.buildWalls();
    for (const h of this.things.values()) {
      const p = this.read(h.body), at = this.inside(p.x, p.y, h.thing.w, h.thing.h);
      if (at.x !== p.x || at.y !== p.y) h.body.setTranslation({ x: at.x / PX, y: -at.y / PX, z: 0 }, true);
      else if (h.body.isDynamic()) h.body.wakeUp();
    }
  }

  free() { this.world.free(); }
}
