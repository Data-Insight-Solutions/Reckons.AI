#!/usr/bin/env python3
"""Tethered wing-VTOL physics ANIMATION — the second airframe of Matt's design fork
("What about a tethered wing shaped vtol?" -> "Yes blender simulations").

The deliberate FOIL to balloon_physics_animation.py: the balloon floats in still air
(constant buoyant lift); the wing has ZERO lift at zero airspeed (L = 0.5*rho*U^2*S*C_L)
and is driven hard by gusts. Same scene language (sky, ground, sun, tether, anchor)
so the two GIFs read as one family; the camera differs — a chase camera, because a
horizontal wing plate is invisible edge-on to a side-on camera.

It does NOT re-derive the physics: it imports the committed force integrator
(`wing_vtol_sim.py`, same directory), runs it, and animates the result in Blender.
One source of numbers, two consumers (the JSON report and this scene).

Blender background mode swallows Python stdout (confirmed: exit 0, empty output),
so this script WRITES its status and frames to disk and never trusts print().

Usage (headless):
    /snap/bin/blender --background --python scripts/sim/wing_vtol_animation.py -- \
        --frames=48 --res=960x540 --samples=16 --out=/tmp/wing_frames

The physics is a design experiment, not a certification; the wing is drawn at an
exaggerated span so it is visible against a 122 m tether. That exaggeration is
flagged in the status file, not hidden.
"""

import sys
import os
import json
import math
import argparse

# --- import the committed physics simulator from this directory -----------------
HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import wing_vtol_sim as sim  # noqa: E402  (path set above)

import bpy  # noqa: E402  (only present under Blender)
from mathutils import Vector  # noqa: E402


# --- args -------------------------------------------------------------------
def parse_args():
    # Blender puts script args after "--" in sys.argv.
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--frames", type=int, default=48,
                   help="number of frames to render (decimates the trajectory)")
    p.add_argument("--res", type=str, default="960x540", help="WIDTHxHEIGHT")
    p.add_argument("--samples", type=int, default=16, help="Cycles samples")
    p.add_argument("--out", type=str, default="/tmp/wing_frames",
                   help="output directory for PNG frames")
    p.add_argument("--status", type=str, default="/tmp/wing_anim_status.txt",
                   help="status file path")
    p.add_argument("--wind", type=float, default=None, help="override baseline wind_mean")
    p.add_argument("--thrust", type=float, default=None, help="override baseline VTOL thrust")
    args, _ = p.parse_known_args(argv)
    return args


def write_status(path, lines):
    with open(path, "w") as f:
        f.write("\n".join(lines) + "\n")


# --- scene ------------------------------------------------------------------
def build_scene(traj, params, res, samples):
    # Empty scene.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    # Renderer: Cycles CPU is the reliable headless path (EEVEE needs an EGL surface).
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = max(1, samples)
    scene.cycles.use_denoising = True

    w, h = (int(v) for v in res.lower().split("x"))
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False

    # World: same sky-blue as the balloon GIF, so the two read as one family.
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.35, 0.5, 0.75, 1.0)  # sky blue
        bg.inputs[1].default_value = 0.6

    # Ground plane (large, at z=0).
    bpy.ops.mesh.primitive_plane_add(size=600, location=(75, 0, 0))
    ground = bpy.context.active_object
    ground.name = "Ground"
    gm = bpy.data.materials.new("GroundMat")
    gm.use_nodes = True
    bsdf = gm.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.16, 0.32, 0.14, 1.0)  # grass green
        bsdf.inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(gm)

    # Sun for a clean directional light + soft shadow.
    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.0
    sun_data.angle = math.radians(2.0)
    sun = bpy.data.objects.new("Sun", sun_data)
    sun.location = (0, 0, 200)
    sun.rotation_euler = (math.radians(45), 0, math.radians(30))
    scene.collection.objects.link(sun)

    # Wing: a thin plate, exaggerated span so it reads against a 122 m tether.
    # Real planform: S=0.5 m^2, aspect~4 -> span ~1.4 m, chord ~0.35 m. Drawn at
    # span 5.6 m (x4), flagged in the status file. The plate is pitched a few
    # degrees nose-up (angle of attack) about the span axis (y).
    S = params["S"]
    aspect = 4.0
    real_span = math.sqrt(S * aspect)
    real_chord = S / real_span
    draw_span = max(real_span * 6.0, 6.0)
    draw_chord = draw_span / aspect
    draw_thick = max(draw_chord * 0.06, 0.05)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0))
    wing = bpy.context.active_object
    wing.name = "Wing"
    wing.scale = (draw_chord, draw_span, draw_thick)
    # Angle of attack: nose (leading edge, -x, upwind) pitched up.
    wing.rotation_euler = (0.0, math.radians(6.0), 0.0)
    wm = bpy.data.materials.new("WingMat")
    wm.use_nodes = True
    wb = wm.node_tree.nodes.get("Principled BSDF")
    if wb:
        wb.inputs["Base Color"].default_value = (0.9, 0.55, 0.1, 1.0)  # amber
        wb.inputs["Roughness"].default_value = 0.35
        wb.inputs["Metallic"].default_value = 0.2
    wing.data.materials.append(wm)

    # Payload: a small box slung under the wing (the node+battery+IMU+camera). NOT
    # parented to the wing: the wing carries a non-uniform object scale (chord, span,
    # thickness) and parenting would stretch the pod into a sliver. It is keyframed
    # independently in keyframe_motion, hanging pod_drop below the wing.
    pod_drop = draw_thick * 3.0 + 1.0
    bpy.ops.mesh.primitive_cube_add(size=max(draw_chord * 0.8, 1.0), location=(0, 0, -pod_drop))
    payload = bpy.context.active_object
    payload.name = "Payload"
    pm = bpy.data.materials.new("PayloadMat")
    pm.use_nodes = True
    pb = pm.node_tree.nodes.get("Principled BSDF")
    if pb:
        pb.inputs["Base Color"].default_value = (0.1, 0.1, 0.12, 1.0)
        pb.inputs["Metallic"].default_value = 0.6
        pb.inputs["Roughness"].default_value = 0.4
    payload.data.materials.append(pm)

    # Tether: a cylinder from the anchor (origin) to the wing. Default cylinder is
    # along +Z, radius 1, depth 2 (spans z=-1..+1). We stretch/rotate it per frame.
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.12, depth=2.0,
                                         location=(0, 0, 0))
    tether = bpy.context.active_object
    tether.name = "Tether"
    tm = bpy.data.materials.new("TetherMat")
    tm.use_nodes = True
    tb = tm.node_tree.nodes.get("Principled BSDF")
    if tb:
        tb.inputs["Base Color"].default_value = (0.9, 0.9, 0.85, 1.0)  # mono-filament
        tb.inputs["Roughness"].default_value = 0.3
    tether.data.materials.append(tm)

    # Anchor marker at the origin.
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=1.2, depth=0.4,
                                         location=(0, 0, 0.2))
    anchor = bpy.context.active_object
    anchor.name = "Anchor"
    am = bpy.data.materials.new("AnchorMat")
    am.use_nodes = True
    ab = am.node_tree.nodes.get("Principled BSDF")
    if ab:
        ab.inputs["Base Color"].default_value = (0.3, 0.3, 0.32, 1.0)
    anchor.data.materials.append(am)

    # Camera: a CHASE camera, keyframed per frame in keyframe_motion. Two fixed-camera
    # framings were tried and both failed legibility: side-on sees the horizontal wing
    # plate edge-on (a speck), and a top-down 3/4 view fills the frame with flat grass
    # (no horizon, no sky) with the wing small at the frame edge. Chasing the wing keeps
    # it centered and large, the ground scrolls beneath (motion reads), and the horizon
    # stays at the top of frame (sky reads).
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 35
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    return scene, wing, payload, tether, cam, pod_drop


def keyframe_motion(scene, wing, payload, tether, cam, traj, frames, pod_drop):
    """Decimate the trajectory to `frames` and keyframe wing + payload + tether + camera."""
    n = len(traj)
    if n == 0:
        return
    # Map frame index -> trajectory index.
    for i in range(frames):
        frac = i / max(1, frames - 1)
        ti = int(round(frac * (n - 1)))
        ti = min(ti, n - 1)
        t, x, z, tension = traj[ti]
        frame = i + 1

        # Wing position (exaggerated span, but real x/z from the physics).
        wing.location = (x, 0, max(z, 0.0))
        wing.keyframe_insert(data_path="location", frame=frame)

        # Payload pod: hangs pod_drop below the wing, same x. Keyframed independently
        # (not parented) so the wing's non-uniform scale never stretches it.
        payload.location = (x, 0, max(z, 0.0) - pod_drop)
        payload.keyframe_insert(data_path="location", frame=frame)

        # Chase camera: behind, left and above the wing, looking slightly ahead of it.
        cam.location = (x - 28.0, -38.0, max(z, 0.0) + 20.0)
        direction = Vector((x + 8.0, 0.0, max(z, 0.0))) - Vector(cam.location)
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        cam.keyframe_insert(data_path="location", frame=frame)
        cam.keyframe_insert(data_path="rotation_euler", frame=frame)

        # Tether: stretch a unit cylinder (along +Z, depth 2) from origin to wing.
        length = math.hypot(x, max(z, 0.0))
        if length < 1e-6:
            length = 1e-6
        tether.location = (x / 2.0, 0, max(z, 0.0) / 2.0)
        tether.rotation_euler = (Vector((x, 0, max(z, 0.0))).to_track_quat("Z", "Y").to_euler())
        tether.scale = (1.0, 1.0, length / 2.0)
        tether.keyframe_insert(data_path="location", frame=frame)
        tether.keyframe_insert(data_path="rotation_euler", frame=frame)
        tether.keyframe_insert(data_path="scale", frame=frame)


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)

    params = sim.baseline()
    if args.wind is not None:
        params["wind_mean"] = args.wind
        params["gust_amp"] = args.wind * 0.8
    if args.thrust is not None:
        params["thrust"] = args.thrust

    result = sim.simulate(params)
    traj = result["trajectory_sample"]

    # Persist the numbers next to the frames (the JSON report is the source of truth).
    with open(os.path.join(args.out, "physics.json"), "w") as f:
        json.dump(result, f, indent=2)

    scene, wing, payload, tether, cam, pod_drop = build_scene(traj, params, args.res, args.samples)
    keyframe_motion(scene, wing, payload, tether, cam, traj, args.frames, pod_drop)

    scene.frame_start = 1
    scene.frame_end = args.frames
    scene.render.filepath = os.path.join(args.out, "frame_")

    # Render each frame explicitly (more robust than animation=True in background).
    for i in range(1, args.frames + 1):
        scene.frame_set(i)
        scene.render.filepath = os.path.join(args.out, f"frame_{i:04d}.png")
        bpy.ops.render.render(write_still=True)

    write_status(args.status, [
        "ANIM_OK",
        f"frames={args.frames} res={args.res} samples={args.samples}",
        f"out={args.out}",
        f"wind_mean={params['wind_mean']} m/s gust_amp={params['gust_amp']} m/s "
        f"thrust={params['thrust']} N",
        f"lift_at_mean_wind_N={result['lift_at_mean_wind_N']} "
        f"lift_to_weight={result['lift_to_weight_ratio_at_mean_wind']}",
        f"peak_tension_N={result['peak_tension_N']} "
        f"max_altitude_m={result['max_altitude_m']}",
        f"steady_drift_x_m={result['steady_drift_x_m']} "
        f"steady_altitude_m={result['steady_altitude_m']}",
        f"wing_draw_span_m={max(math.sqrt(params['S']*4.0)*6.0,6.0):.2f} "
        f"(EXAGGERATED for visibility; real span "
        f"{math.sqrt(params['S']*4.0):.3f} m)",
    ])


if __name__ == "__main__":
    main()