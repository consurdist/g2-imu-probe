"""Analyse an IMU Probe session log.

Usage: python3 -I analysis/analyze.py logs/<session>.jsonl [out_dir] [--from SECONDS]

--from drops everything before that time (e.g. a botched start).

Prints the rate per pace segment and the per-step statistics, and writes
<out_dir>/<session>-timeline.png and <session>-rate.png (default out_dir:
analysis/).
"""

import json
import math
import statistics as st
import sys
from pathlib import Path

STEP_NAMES = ["free", "still", "look down", "look up", "tilt right", "turn left", "nod", "shake", "table"]
TRIM_MS = 1000  # ignore the first/last second of each step (moving into / out of the pose)


def load(path, start_ms=0.0):
    rows = [json.loads(line) for line in open(path)]
    rows = [r for r in rows if r.get("t", 0) >= start_ms or r["k"] in ("meta", "rawImu")]
    imu = [r for r in rows if r["k"] == "imu"]
    return rows, imu


def pace_segments(rows, imu):
    """One segment per imuControl(open) call, up to the next one."""
    opens = [(r["t"], r["data"]["pace"]) for r in rows if r["k"] == "imuControl" and r["data"].get("open")]
    out = []
    for i, (t, pace) in enumerate(opens):
        t2 = opens[i + 1][0] if i + 1 < len(opens) else math.inf
        seg = [r for r in imu if t <= r["t"] < t2]
        if len(seg) < 2:
            out.append({"pace": pace, "t": t, "n": len(seg)})
            continue
        dts = [b["t"] - a["t"] for a, b in zip(seg, seg[1:])]
        span = (seg[-1]["t"] - seg[0]["t"]) / 1000
        out.append({
            "pace": pace, "t": t, "n": len(seg),
            "rate": (len(seg) - 1) / span,
            "dt_med": st.median(dts), "dt_min": min(dts), "dt_max": max(dts),
            "first_ms": seg[0]["t"] - t,
        })
    return out


def step_segments(rows, imu):
    """Steps as logged by step changes; the run starts on step 1."""
    first = next((r for r in rows if r["k"] == "imu"), None)
    start = (first["t"], first["step"]) if first else (0, 1)
    changes = [start] + [(r["t"], r["data"]["step"]) for r in rows if r["k"] == "step" and r["t"] > start[0]]
    out = []
    for i, (t, step) in enumerate(changes):
        t2 = changes[i + 1][0] if i + 1 < len(changes) else math.inf
        seg = [r for r in imu if t + TRIM_MS <= r["t"] < t2 - TRIM_MS]
        if not seg:
            continue
        d = {"step": step, "t0": t, "t1": min(t2, imu[-1]["t"]), "n": len(seg)}
        for k in "xyz":
            v = [r[k] for r in seg]
            d[k] = st.mean(v)
            d[k + "_sd"] = st.stdev(v) if len(v) > 1 else 0.0
        mag = [math.hypot(r["x"], r["y"], r["z"]) for r in seg]
        d["mag"] = st.mean(mag)
        d["mag_sd"] = st.stdev(mag) if len(mag) > 1 else 0.0
        # Tilt from gravity, assuming x forward, y left, z up (see FINDINGS.md).
        d["pitch_down_deg"] = math.degrees(math.atan2(-d["x"], d["z"]))
        d["roll_right_deg"] = math.degrees(math.atan2(d["y"], d["z"]))
        out.append(d)
    return out


def main():
    args = sys.argv[1:]
    start_ms = 0.0
    if "--from" in args:
        i = args.index("--from")
        start_ms = float(args[i + 1]) * 1000
        del args[i : i + 2]
    path = Path(args[0])
    out_dir = Path(args[1]) if len(args) > 1 else Path(__file__).parent
    rows, imu = load(path, start_ms)
    print(f"{path.name}: {len(imu)} IMU samples over {(imu[-1]['t'] - imu[0]['t']) / 1000:.1f} s")

    raw = [r["data"]["raw"] for r in rows if r["k"] == "rawImu"]
    if raw:
        print("raw payload example:", json.dumps(raw[0]))

    print("\nRate per pace segment")
    print(f"{'pace':>6} {'n':>5} {'ev/s':>7} {'dt med':>7} {'dt min':>7} {'dt max':>7} {'1st ms':>7}")
    paces = pace_segments(rows, imu)
    for p in paces:
        if "rate" not in p:
            print(f"P{p['pace']:<5} {p['n']:>5}  (too few samples)")
            continue
        print(f"P{p['pace']:<5} {p['n']:>5} {p['rate']:7.2f} {p['dt_med']:7.0f} {p['dt_min']:7.0f} {p['dt_max']:7.0f} {p['first_ms']:7.0f}")

    print(f"\nPer step (first/last {TRIM_MS} ms trimmed)")
    print(f"{'step':<12} {'n':>4} {'x':>14} {'y':>14} {'z':>14} {'|v|':>14} {'pitch↓':>7} {'roll→':>7}")
    steps = step_segments(rows, imu)
    for s in steps:
        cols = " ".join(f"{s[k]:+.3f}±{s[k + '_sd']:.3f}" for k in ("x", "y", "z", "mag"))
        print(f"{s['step']} {STEP_NAMES[s['step']]:<10} {s['n']:>4} {cols} {s['pitch_down_deg']:7.1f} {s['roll_right_deg']:7.1f}")

    plot(path, out_dir, imu, steps, paces)


def plot(path, out_dir, imu, steps, paces):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("matplotlib not installed: skipping charts")
        return
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = path.stem

    t = [r["t"] / 1000 for r in imu]
    fig, ax = plt.subplots(figsize=(12, 4.5))
    for k, c in zip("xyz", ("#d1495b", "#00798c", "#edae49")):
        ax.plot(t, [r[k] for r in imu], ".-", ms=2, lw=0.8, color=c, label=k)
    ax.plot(t, [math.hypot(r["x"], r["y"], r["z"]) for r in imu], "-", lw=0.8, color="#555", label="|v|")
    for i, s in enumerate(steps):
        ax.axvspan(s["t0"] / 1000, s["t1"] / 1000, color="#000", alpha=0.04 if i % 2 else 0.0)
        ax.text((s["t0"] + s["t1"]) / 2000, 1.32, STEP_NAMES[s["step"]], ha="center", fontsize=8)
    ax.set_ylim(-1.2, 1.45)
    ax.set_xlabel("time since app start (s)")
    ax.set_ylabel("g")
    ax.set_title(f"G2 IMU, {stem}")
    ax.legend(loc="lower left", ncol=4, fontsize=8)
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(out_dir / f"{stem}-timeline.png", dpi=130)

    seen = {}
    for p in paces:
        if "rate" in p and p["pace"] not in seen:
            seen[p["pace"]] = p["rate"]
    fig, ax = plt.subplots(figsize=(6, 3.5))
    xs = sorted(seen)
    ax.plot(xs, [seen[x] for x in xs], "o", color="#00798c", label="measured")
    ax.plot(xs, [1000 / x for x in xs], "-", color="#999", lw=1, label="1000 / pace")
    ax.set_xlabel("ImuReportPace code")
    ax.set_ylabel("events / s")
    ax.set_title("IMU rate per pace code")
    ax.legend()
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(out_dir / f"{stem}-rate.png", dpi=130)
    print(f"\ncharts: {out_dir / (stem + '-timeline.png')}, {out_dir / (stem + '-rate.png')}")


if __name__ == "__main__":
    main()
