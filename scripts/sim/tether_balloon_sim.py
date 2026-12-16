#!/usr/bin/env python3
# Tethered-balloon physics experiment — the first slice of the tether/drone/balloon
# test harness Matt asked for ("We test tether, drone/balloon in a physics powered
# engine" -> "Yes blender simulations").
#
# Runs under Blender's bundled Python (blender --background --python this.py) AND
# under plain python3 -I. The physics is a scripted force integrator, NOT a black-box
# engine solver, on purpose: buoyancy, aero drag and tether tension are the things we
# need to READ, and an engine that hides them in a constraint solver cannot hand back
# a number we can sanity-check against a hand calculation. Blender is the runtime and
# (optionally) the visualiser; the model is the physics.
#
# Model: a balloon (envelope + payload) as a point mass, a massless spring-damper
# tether to a ground anchor, quadratic aero drag against a gusty wind, buoyancy from
# the air/helium density difference. Semi-implicit Euler, fixed dt.
#
# This is a DESIGN EXPERIMENT, not a certification. Every assumption is a parameter.

import json
import math
import sys

G = 9.80665                 # m/s^2
RHO_AIR = 1.225             # kg/m^3, sea level 15C
RHO_HE = 0.1785             # kg/m^3, helium sea level
NET_LIFT_PER_M3 = RHO_AIR - RHO_HE   # ~1.0465 kg of payload per m^3 of helium


def sphere_radius(volume):
    return (3.0 * volume / (4.0 * math.pi)) ** (1.0 / 3.0)


def simulate(params):
    """One run. Returns a dict of metrics + a decimated trajectory."""
    V = params["V_he"]                 # m^3 helium
    m_env = params["m_env"]            # kg envelope
    m_pay = params["m_pay"]            # kg payload
    L = params["L_tether"]             # m tether length (taut radius)
    mu = params["mu_tether"]           # kg/m tether linear density
    cd = params["cd"]                  # drag coefficient
    wind_mean = params["wind_mean"]    # m/s steady wind
    gust_amp = params["gust_amp"]      # m/s gust amplitude
    gust_period = params["gust_period"]  # s
    k_tether = params["k_tether"]      # N/m tether stiffness (when taut)
    c_tether = params["c_tether"]      # N s/m tether damping
    dt = params["dt"]
    t_end = params["t_end"]

    m_balloon = m_env + m_pay
    m_tether_total = mu * L
    # Suspended mass the lift must carry: balloon + the tether it holds up.
    m_suspended = m_balloon + m_tether_total

    r = sphere_radius(V)
    A = math.pi * r * r               # frontal area

    # State: horizontal downwind x, vertical altitude z. Velocities vx, vz.
    x = z = vx = vz = 0.0
    t = 0.0
    traj = []
    peak_tension = 0.0
    max_z = 0.0
    n_steps = int(t_end / dt)
    record_every = max(1, int(0.5 / dt))   # record ~2 Hz

    for step in range(n_steps):
        t = step * dt
        # --- wind: steady + sinusoidal gust, plus a little noise-free variety ---
        wind = wind_mean + gust_amp * math.sin(2.0 * math.pi * t / gust_period)

        # --- relative velocity of balloon through the air ---
        # wind blows along +x; balloon velocity is (vx, vz)
        v_rel_x = vx - wind
        v_rel_z = vz
        v_rel = math.hypot(v_rel_x, v_rel_z)

        # --- forces ---
        # buoyancy (up) minus weight (down): net lift force
        f_net_lift = NET_LIFT_PER_M3 * V * G - m_suspended * G
        # quadratic drag, opposing motion through air
        f_drag_x = -0.5 * RHO_AIR * cd * A * v_rel * v_rel_x
        f_drag_z = -0.5 * RHO_AIR * cd * A * v_rel * v_rel_z

        # --- tether: spring-damper to the anchor at origin, taut when r>L ---
        rad = math.hypot(x, z)
        f_tether_x = f_tether_z = 0.0
        tension = 0.0
        if rad > L and rad > 1e-9:
            stretch = rad - L
            # radial velocity (rate the tether is paying out / coming taut)
            rad_dot = (x * vx + z * vz) / rad
            tension = k_tether * stretch + c_tether * rad_dot
            if tension < 0.0:
                tension = 0.0   # a rope cannot push
            # direction from balloon toward anchor
            ux, uz = -x / rad, -z / rad
            f_tether_x = tension * ux
            f_tether_z = tension * uz

        # --- integrate (semi-implicit Euler) ---
        f_x = f_drag_x + f_tether_x
        f_z = f_net_lift + f_drag_z + f_tether_z - 0.0  # weight already in f_net_lift
        ax = f_x / m_suspended
        az = f_z / m_suspended
        vx += ax * dt
        vz += az * dt
        # ground: the balloon cannot go below z=0
        x += vx * dt
        z += vz * dt
        if z < 0.0:
            z = 0.0
            if vz < 0.0:
                vz = 0.0

        if tension > peak_tension:
            peak_tension = tension
        if z > max_z:
            max_z = z

        if step % record_every == 0:
            traj.append((round(t, 2), round(x, 3), round(z, 3), round(tension, 4)))

    # steady-state drift: average x over the last 20% of the run
    tail = traj[int(len(traj) * 0.8):]
    drift_x = sum(p[1] for p in tail) / len(tail) if tail else 0.0
    # steady altitude: average z over the last 20%
    alt_z = sum(p[2] for p in tail) / len(tail) if tail else 0.0

    return {
        "params": {k: params[k] for k in ("V_he", "m_pay", "L_tether", "wind_mean",
                                            "gust_amp", "gust_period", "k_tether")},
        "net_lift_force_N": round(NET_LIFT_PER_M3 * V * G - m_suspended * G, 4),
        "net_lift_mass_g": round((NET_LIFT_PER_M3 * V - m_suspended) * 1000.0, 2),
        "peak_tension_N": round(peak_tension, 4),
        "max_altitude_m": round(max_z, 3),
        "steady_drift_x_m": round(drift_x, 3),
        "steady_altitude_m": round(alt_z, 3),
        "trajectory_sample": traj[:: max(1, len(traj) // 40)],  # ~40 points
    }


def baseline():
    return {
        "V_he": 0.15,        # m^3 helium (~ one 3-ft balloon is ~0.4; this is smaller)
        "m_env": 0.003,      # kg envelope
        "m_pay": 0.100,      # kg payload (node+battery+IMU+weather)
        "L_tether": 122.0,   # m (400 ft)
        "mu_tether": 0.02 / 122.0,  # kg/m (~20 g mono at 122 m)
        "cd": 0.5,           # sphere
        "wind_mean": 3.0,    # m/s
        "gust_amp": 4.0,     # m/s
        "gust_period": 20.0, # s
        "k_tether": 20.0,    # N/m (soft on purpose; mono is stiffer)
        "c_tether": 1.0,     # N s/m
        "dt": 0.005,
        "t_end": 300.0,
    }


def main():
    base = baseline()
    print("=== baseline tethered balloon (V=0.15 m^3, pay=100 g, L=122 m, wind 3 m/s) ===")
    r = simulate(base)
    print(json.dumps({k: v for k, v in r.items() if k != "trajectory_sample"}, indent=2))

    # Hand-check anchors (so a wrong number is visible, not confident):
    print("\n=== hand-check ===")
    print(f"net lift per m^3 helium: {NET_LIFT_PER_M3:.4f} kg/m^3")
    print(f" displaced-air mass for V=0.15: {RHO_AIR*0.15*1000:.1f} g")
    print(f" helium mass for V=0.15: {RHO_HE*0.15*1000:.1f} g")
    print(f" net lift mass (V=0.15): {(NET_LIFT_PER_M3*0.15)*1000:.1f} g")
    print(f" suspended mass (env+pay+tether 20g): {(0.003+0.100+0.02)*1000:.1f} g")
    print(f" radio horizon at 122 m: {4.12*math.sqrt(122):.1f} km")

    # Wind sweep: how does drift/tension scale with wind?
    print("\n=== wind sweep (V=0.15, pay=100g, L=122m) ===")
    print("wind_mean  gust  peak_T_N  max_alt  drift_x")
    for w in (1.0, 2.0, 3.0, 5.0, 8.0):
        p = dict(base); p["wind_mean"] = w; p["gust_amp"] = w * 0.8
        rr = simulate(p)
        print(f"{w:>6} {w*0.8:>6} {rr['peak_tension_N']:>9} {rr['max_altitude_m']:>8} {rr['steady_drift_x_m']:>8}")

    # Volume sweep: what helium volume tames the drift at a given wind?
    print("\n=== volume sweep at wind 3 m/s ===")
    print("V_m3   netlift_g  peak_T_N  max_alt  drift_x")
    for v in (0.15, 0.3, 0.5, 1.0):
        p = dict(base); p["V_he"] = v
        rr = simulate(p)
        print(f"{v:>5} {rr['net_lift_mass_g']:>9} {rr['peak_tension_N']:>9} {rr['max_altitude_m']:>8} {rr['steady_drift_x_m']:>8}")

    print("\nSIM_OK")


if __name__ == "__main__":
    main()