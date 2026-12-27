#!/usr/bin/env python3
"""Tethered-balloon physics ANIMATION — the first visual deliverable for the
drone/balloon planning project ("tell me when we can see some great 3d assets ...
with real physics animations" -> "Yes blender simulations").

It does NOT re-derive the physics: it imports the committed force integrator
(`tether_balloon_sim.py`, same directory), runs it, and animates the result in
Blender. One source of numbers, two consumers (the JSON report and this scene).

Blender background mode swallows Python stdout (confirmed: exit 0, empty output),
so this script WRITES its status and frames to disk and never trusts print().

Usage (headless):
    /snap/bin/blender --background --python scripts/sim/balloon_physics_animation.py -- \
        --frames=120 --res=960x540 --samples=16 --out=/tmp/balloon_frames

The physics is a design experiment, not a certification; the balloon is drawn at an
exaggerated radius so it is visible against a 122 m tether. That exaggeration is
flagged in the scene, not hidden.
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
import tether_balloon_sim as sim  # noqa: E402  (path set above)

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
    p.add_argument("--frames", type=int, default=8,
                   help="number of frames to render (decimates the trajectory)")
    p.add_argument("--res", type=str, default="640x360", help="WIDTHxHEIGHT")
    p.add_argument("--samples", type=int, default=8, help="Cycles samples")
    p.add_argument("--out", type=str, default="/tmp/balloon_frames",
                   help="output directory for PNG frames")
    p.add_argument("--status", type=str, default="/tmp/balloon_anim_status.txt",
                   help="status file path")
    p.add_argument("--wind", type=float, default=None, help="override baseline wind_mean")
    p.add_argument("--volume", type=float, default=None, help="override baseline V_he")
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

    # World: simple sky-ish background.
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

    # Balloon: a UV sphere, exaggerated radius so it reads against a 122 m tether.
    real_r = sim.sphere_radius(params["V_he"])
    draw_r = max(real_r * 4.0, 2.0)  # exaggerate; flagged in the status file
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=draw_r,
                                         location=(0, 0, 0))
    balloon = bpy.context.active_object
    balloon.name = "Balloon"
    bm = bpy.data.materials.new("BalloonMat")
    bm.use_nodes = True
    bbsdf = bm.node_tree.nodes.get("Principled BSDF")
    if bbsdf:
        bbsdf.inputs["Base Color"].default_value = (0.85, 0.15, 0.15, 1.0)  # red
        bbsdf.inputs["Roughness"].default_value = 0.4
    balloon.data.materials.append(bm)
    bpy.ops.object.shade_smooth()

    # Payload: a small box slung under the balloon (the node+battery+IMU+weather).
    bpy.ops.mesh.primitive_cube_add(size=draw_r * 0.8, location=(0, 0, -draw_r * 1.6))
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
    payload.parent = balloon

    # Tether: a cylinder from the anchor (origin) to the balloon. Default cylinder is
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

    # Camera: side-on perspective so altitude + drift read as 3D.
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 35
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    # Frame the scene: x 0..~160, z 0..~160. Put the camera downwind (-Y) and a touch
    # high, looking at the middle of the action.
    cam.location = (80, -220, 70)
    # Point it at (80, 0, 45).
    direction = Vector((80, 0, 45)) - Vector(cam.location)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    return scene, balloon, tether


def keyframe_motion(scene, balloon, tether, traj, frames):
    """Decimate the trajectory to `frames` and keyframe balloon + tether."""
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

        # Balloon position (exaggerated radius, but real x/z from the physics).
        balloon.location = (x, 0, max(z, 0.0))
        balloon.keyframe_insert(data_path="location", frame=frame)

        # Tether: stretch a unit cylinder (along +Z, depth 2) from origin to balloon.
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
    if args.volume is not None:
        params["V_he"] = args.volume

    result = sim.simulate(params)
    traj = result["trajectory_sample"]

    # Persist the numbers next to the frames (the JSON report is the source of truth).
    with open(os.path.join(args.out, "physics.json"), "w") as f:
        json.dump(result, f, indent=2)

    scene, balloon, tether = build_scene(traj, params, args.res, args.samples)
    keyframe_motion(scene, balloon, tether, traj, args.frames)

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
        f"V_he={params['V_he']} m^3 wind_mean={params['wind_mean']} m/s",
        f"net_lift_force_N={result['net_lift_force_N']} "
        f"net_lift_mass_g={result['net_lift_mass_g']}",
        f"peak_tension_N={result['peak_tension_N']} "
        f"max_altitude_m={result['max_altitude_m']}",
        f"steady_drift_x_m={result['steady_drift_x_m']} "
        f"steady_altitude_m={result['steady_altitude_m']}",
        f"balloon_draw_radius_m={max(sim.sphere_radius(params['V_he'])*4.0,2.0):.2f} "
        f"(EXAGGERATED for visibility; real radius "
        f"{sim.sphere_radius(params['V_he']):.3f} m)",
    ])


if __name__ == "__main__":
    main()