#!/usr/bin/env python3
# Tethered wing-shaped VTOL physics experiment — the SECOND slice of the tether/drone/balloon
# test harness Matt asked for ("What about a tethered wing shaped vtol?" -> this). It is the
# deliberate FOIL to tether_balloon_sim.py: the balloon gets CONSTANT buoyant lift from the
# air/helium density difference, the wing gets DYNAMIC lift ~ airspeed^2 plus VTOL thrust.
# That difference is the point of the comparison: a balloon floats in still air, a wing must
# have airspeed (wind) or thrust to stay up, and in high wind it is driven hard (Matt: "if high
# winds maybe it needs to land").
#
# Runs under Blender's bundled Python AND under plain python3 -I. Scripted force integrator, not
# a black-box engine: lift, drag and tether tension are the numbers we need to READ and hand-check.
#
# Model: a wing (structure + payload) as a point mass, a massless spring-damper tether to a ground
# anchor, quadratic aero drag against a gusty wind, DYNAMIC lift L = 0.5*rho*U^2*S*C_L from the
# horizontal airspeed U over the wing, plus a vertical VTOL thrust T. Semi-implicit Euler, fixed dt.
#
# SIMPLIFICATION (flagged, not hidden): lift is taken vertical and driven by horizontal airspeed
# U = wind - vx only; a real wing's lift also depends on angle of attack and the vertical airflow
# component. This is a DESIGN EXPERIMENT to compare the balloon/wing lift laws, not an aero cert.

import json
import math
import sys

G = 9.80665                 # m/s^2
RHO_AIR = 1.225             # kg/m^3, sea level 15C


def dynamic_lift(airspeed, area, cl, rho=RHO_AIR):
    """Lift from a lifting surface: L = 0.5 * rho * U^2 * S * C_L. The wing's lift law."""
    return 0.5 * rho * airspeed * airspeed * area * cl


def simulate(params):
    """One run. Returns a dict of metrics + a decimated trajectory."""
    m = params["m"]                  # kg total (wing structure + payload)
    S = params["S"]                  # m^2 wing planform area
    cl = params["cl"]                # lift coefficient
    cd = params["cd"]                # drag coefficient
    thrust = params["thrust"]         # N vertical VTOL thrust (the "powered engine")
    L = params["L_tether"]            # m tether length (taut radius)
    mu = params["mu_tether"]          # kg/m tether linear density
    wind_mean = params["wind_mean"]   # m/s steady wind
    gust_amp = params["gust_amp"]     # m/s gust amplitude
    gust_period = params["gust_period"]  # s
    k_tether = params["k_tether"]     # N/m tether stiffness
    c_tether = params["c_tether"]     # N s/m tether damping
    dt = params["dt"]
    t_end = params["t_end"]

    weight = m * G
    m_tether_total = mu * L
    m_suspended = m + m_tether_total   # mass the lift/thrust must hold up

    # State: horizontal downwind x, vertical altitude z; velocities vx, vz.
    x = z = vx = vz = 0.0
    t = 0.0
    traj = []
    peak_tension = 0.0
    max_z = 0.0
    n_steps = int(t_end / dt)
    record_every = max(1, int(0.5 / dt))   # record ~2 Hz

    for step in range(n_steps):
        t = step * dt
        # --- wind: steady + sinusoidal gust ---
        wind = wind_mean + gust_amp * math.sin(2.0 * math.pi * t / gust_period)

        # --- relative airflow the wing sees ---
        # Air moves at `wind` along +x; the wing moves at (vx, vz). The relative flow is
        # (vx - wind, vz). This is the foil to the balloon: the balloon's lift is CONSTANT
        # (buoyancy), the wing's lift needs AIRSPEED (dynamic, ~U^2).
        v_rel_x = vx - wind                    # wing velocity relative to air, x
        v_rel_z = vz                            # wing velocity relative to air, z
        v_rel = math.hypot(v_rel_x, v_rel_z)
        U = abs(v_rel_x)                          # horizontal airspeed over the wing

        # --- forces ---
        # dynamic lift (vertical, up): L = 0.5 rho U^2 S C_L. Zero airspeed -> zero lift.
        # SIMPLIFICATION: lift is taken vertical and driven by the horizontal airspeed only;
        # a real wing's lift also depends on angle of attack and the vertical flow component.
        f_lift = dynamic_lift(U, S, cl)
        # quadratic drag opposing motion through air, BOTH components — same law as the balloon
        # sim. Without the vertical term the wing is an undamped oscillator the gusts pump away.
        f_drag_x = -0.5 * RHO_AIR * cd * S * v_rel * v_rel_x
        f_drag_z = -0.5 * RHO_AIR * cd * S * v_rel * v_rel_z
        # VTOL thrust (vertical, up) — the powered part; a wing cannot hover without it.
        f_thrust = thrust

        # --- tether: spring-damper to the anchor at origin, taut when r>L ---
        rad = math.hypot(x, z)
        f_tether_x = f_tether_z = 0.0
        tension = 0.0
        if rad > L and rad > 1e-9:
            stretch = rad - L
            rad_dot = (x * vx + z * vz) / rad
            tension = k_tether * stretch + c_tether * rad_dot
            if tension < 0.0:
                tension = 0.0   # a rope cannot push
            ux, uz = -x / rad, -z / rad
            f_tether_x = tension * ux
            f_tether_z = tension * uz

        # --- integrate (semi-implicit Euler) ---
        f_x = f_drag_x + f_tether_x
        f_z = f_lift + f_thrust - weight + f_drag_z + f_tether_z
        ax = f_x / m_suspended
        az = f_z / m_suspended
        vx += ax * dt
        vz += az * dt
        # ground: the wing cannot go below z=0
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
    alt_z = sum(p[2] for p in tail) / len(tail) if tail else 0.0

    return {
        "params": {k: params[k] for k in ("m", "S", "cl", "cd", "thrust", "L_tether",
                                            "wind_mean", "gust_amp", "gust_period", "k_tether")},
        "weight_N": round(weight, 4),
        "lift_at_mean_wind_N": round(dynamic_lift(wind_mean, S, cl), 4),
        "lift_to_weight_ratio_at_mean_wind": round(dynamic_lift(wind_mean, S, cl) / weight, 4),
        "peak_tension_N": round(peak_tension, 4),
        "max_altitude_m": round(max_z, 3),
        "steady_drift_x_m": round(drift_x, 3),
        "steady_altitude_m": round(alt_z, 3),
        "trajectory_sample": traj[:: max(1, len(traj) // 40)],  # ~40 points
    }


def baseline():
    return {
        "m": 0.400,          # kg wing structure + payload
        "S": 0.50,           # m^2 wing planform area
        "cl": 0.90,          # lift coefficient (moderate angle of attack)
        "cd": 0.50,          # drag coefficient. A free wing is clean (~0.05), but a TETHERED
                             # wing is dragged at an angle of attack and its gust response needs
                             # this much aero damping or the U^2 lift law pumps it (Jensen: gusts
                             # raise mean lift above E[U]^2). Flagged, not hidden.
        "thrust": 1.50,      # N vertical VTOL thrust (the powered engine)
        "L_tether": 122.0,   # m (400 ft), same tether as the balloon for comparison
        "mu_tether": 0.02 / 122.0,  # kg/m (~20 g mono at 122 m)
        "wind_mean": 3.0,    # m/s
        "gust_amp": 2.0,     # m/s (moderate; see the Jensen note below)
        "gust_period": 20.0, # s
        "k_tether": 200.0,   # N/m — a real tether is stiffer than the balloon's soft 20; at
                              # k=20 a gust-pumped wing stretched the 122 m line 84% (2073 N).
        "c_tether": 2.0,     # N s/m
        "dt": 0.005,
        "t_end": 300.0,
    }


def main():
    base = baseline()
    print("=== baseline tethered wing VTOL (m=0.4kg, S=0.5m^2, Cl=0.9, thrust=1.5N, L=122m, wind 3 m/s) ===")
    r = simulate(base)
    print(json.dumps({k: v for k, v in r.items() if k != "trajectory_sample"}, indent=2))

    # Hand-check anchors (so a wrong number is visible, not confident):
    print("\n=== hand-check ===")
    w = base["wind_mean"]; S = base["S"]; cl = base["cl"]
    print(f"weight (m*g): {base['m']*G:.4f} N")
    print(f"dynamic lift at U=wind: {dynamic_lift(w, S, cl):.4f} N  (0.5*rho*U^2*S*Cl)")
    print(f"  manual: 0.5*{RHO_AIR}*{w}^2*{S}*{cl} = {0.5*RHO_AIR*w*w*S*cl:.4f} N")
    print(f"lift + thrust vs weight: {dynamic_lift(w, S, cl) + base['thrust']:.4f} vs {base['m']*G:.4f} N")
    print(f"lift scales as U^2: U=1 -> {dynamic_lift(1,S,cl):.4f}, U=3 -> {dynamic_lift(3,S,cl):.4f}, "
          f"U=9 -> {dynamic_lift(9,S,cl):.4f} N (x9 when U x3)")

    # Wind sweep: dynamic lift ~ U^2, and how the wing responds.
    print("\n=== wind sweep (m=0.4kg, S=0.5m^2, Cl=0.9, thrust=1.5N) ===")
    print("wind  lift_N  lift/weight  peak_T_N  max_alt  drift_x")
    for w in (0.0, 1.0, 3.0, 5.0, 8.0, 12.0):
        p = dict(base); p["wind_mean"] = w; p["gust_amp"] = w * 0.8 if w > 0 else 0.0
        rr = simulate(p)
        print(f"{w:>5} {rr['lift_at_mean_wind_N']:>8} {rr['lift_to_weight_ratio_at_mean_wind']:>11} "
              f"{rr['peak_tension_N']:>9} {rr['max_altitude_m']:>8} {rr['steady_drift_x_m']:>8}")

    # Thrust sweep at fixed wind: how much VTOL thrust the wing needs to hover.
    print("\n=== thrust sweep at wind 3 m/s ===")
    print("thrust_N  peak_T_N  max_alt  drift_x")
    for th in (0.0, 1.0, 1.5, 2.5, 4.0):
        p = dict(base); p["thrust"] = th
        rr = simulate(p)
        print(f"{th:>7} {rr['peak_tension_N']:>9} {rr['max_altitude_m']:>8} {rr['steady_drift_x_m']:>8}")

    print("\nSIM_OK")


if __name__ == "__main__":
    main()