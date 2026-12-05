# Even G2 IMU: final findings

**What we tested:** what the G2's `imuControl` stream actually reports, how fast it runs, what it can detect, and how it behaves when the glasses come off or the phone locks. The Even Hub docs leave all of this open. They say "accelerometer / gyroscope", give a single `{x, y, z}` per event, call the pace codes "not Hz", and list the units as TBD.

**Setup:** G2 (S280) on firmware 2.5.0.14, R1 ring, Even Realities App 2.5.0 on an iPhone 12 mini (iOS 18.7), `@evenrealities/even_hub_sdk` 0.0.16. The app was sideloaded from the Vite dev server over Wi-Fi. Four runs on 2026-12-05, one wearer.

## Summary

| Question | Answer |
|---|---|
| What is the sensor? | **An accelerometer only.** There's no gyroscope, compass heading, or fused orientation. |
| Units | **g.** \|v\| = 1.000 ± 0.01 in every held pose. |
| Axes (worn) | **x = forward, y = left, z = up.** Right-handed. Reads +1 g on the up axis at rest. |
| Pace code | **The interval between readings in ms.** P100 = 10 Hz (the maximum) … P1000 = 1 Hz. Rate = 1000 / pace, to within 1%. |
| Timing | One reading per event, evenly spaced, no batching. At P100: median 91 ms between readings, range 57–150 ms. There's **no sensor timestamp**. |
| Noise at rest | 0.005–0.009 g standard deviation per axis. Values are float32. |
| Tilt | Pitch and roll from a single reading, good to about ±1–2°. |
| Heading / turning | **Not measurable.** A 90° head turn doesn't change the readings. |
| Nod / shake | **Both detectable at P100.** A nod gives a pitch dip of 20–35°. A shake gives a 2 Hz swing on x and y of about ±0.5 g. |
| Wear status (`isWearing`) | **Not usable.** It's stuck `true` with wear detection off and stuck `false` with it on, even while worn. There are no change events. |
| Phone locked | **The app keeps running, but IMU events stop after about 3 min.** Readings during the gap are lost. They resume by themselves when the phone screen wakes. No event marks the stop or the resume. |
| Simulator | **No IMU.** Simulator 0.9.5 rejects `imuControl` with "unknown variant". |

## Method

The `imu-probe` app streams the IMU and shows the latest value, plus a 2 s mean and sd, on the glasses. It tags every reading with a protocol step, which you move through by swiping on the ring. Every reading and event goes to `logs/<session>.jsonl` on the Mac through a dev-server middleware. The phone page has controls and an automatic **pace sweep** (5 s at each pace code). `analysis/analyze.py` computes the rate for each pace code and statistics for each step, and draws the charts.

| Run | Log | Contents |
|---|---|---|
| 1 | `2026-12-05T17-07-26-934Z` | Pace sweep P100–P1000. Poses at 1 Hz, because the sweep ended on P1000. |
| 2 | `2026-12-05T17-18-38-637Z` | All poses at 10 Hz, then the glasses off for 50 s and back on. Analysed from 32.9 s; the start had mixed-up swipes. |
| 3 | `2026-12-05T17-29-53-372Z` | Wear detection just switched on. Glasses off for 34 s, then the phone locked for about 20 s. Too short to conclude anything. |
| 4 | `2026-12-05T17-36-04-967Z` | Even Realities App restarted first. Glasses off for about 95 s, then the phone locked for about 3.3 min. |

The logs aren't in git. Reproduce the analysis with:

```bash
python3 -I analysis/analyze.py logs/<session>.jsonl analysis [--from SECONDS]
```

## Results

### 1. What the sensor measures, units and axes

Run 2, at 10 Hz:

![timeline run 2](analysis/2026-12-05T17-18-38-637Z-timeline.png)

| Pose | x | y | z | \|v\| | Tilt (run 1 / run 2) |
|---|---|---|---|---|---|
| Still, face forward | −0.06 | −0.05 | +1.00 | 1.001 | 6° / 3.5° pitched down: the frame's resting angle |
| Look down | −0.51 | +0.01 | +0.86 | 1.001 | 43° / 31° down |
| Look up | +0.54 | −0.12 | +0.74 | 0.996 | 42° / 36° up |
| Tilt, right ear to shoulder | +0.24 | +0.39 | +0.86 | 1.000 | 32° / 24° roll right |
| Turn head left 90° | −0.02 | −0.05 | +1.00 | 1.001 | no change |

The x/y/z values are from run 2.

- **Accelerometer:** the overall magnitude stays at 1 g in every held pose, and the 1 g vector moves between axes with pitch and roll. Turning about the vertical axis leaves it unchanged, which only an accelerometer would do.
- **Axis directions:**
  - Looking down makes x negative, so +x points forward.
  - Rolling right makes y positive, so +y points left.
  - At rest z reads +1, so +z points up. This is the usual accelerometer convention: the sensor reads the upward reaction to gravity.
- **Both runs agree:** axes and signs are identical. The angles differ only because of how far the head moved and how the glasses sat.
- **Tilt formulas** (used in `analyze.py`):
  - pitch down = atan2(−x, z)
  - roll right = atan2(y, z)

### 2. Rate and timing

| Pace | Measured ev/s | Median interval |
|---|---|---|
| P100 | 10.0 | 91 ms |
| P200 | 5.0 | 209 ms |
| P300 | 3.4 | 300 ms |
| P400 | 2.5 | 390 ms |
| P500 | 2.0 | 509 ms |
| P600 | 1.7 | 600 ms |
| P700 | 1.4 | 705 ms |
| P800 | 1.3 | 808 ms |
| P900 | 1.1 | 900 ms |
| P1000 | 1.0 | 991 ms |

![rate](analysis/2026-12-05T17-07-26-934Z-rate.png)

- **Raw payload:** `{"eventType":8,"iMUData":{"x":…,"y":…,"z":…}}`. Nothing else is in it: no timestamp, no sequence number, no other sensors.
- **Startup delay:** the first reading arrives 30–600 ms after `imuControl(true, pace)`, and once took 2.3 s. `imuControl(false)` followed by `imuControl(true, newPace)` changes the speed cleanly. Both calls return `true`.
- **Timing source:** arrival time in the WebView is the only clock. Its jitter (tens of ms) includes Bluetooth and the phone, so it limits anything faster than about 5 Hz.

### 3. Head motion at 10 Hz (run 2)

| Window | Axis | sd (g) | Peak-to-peak (g) | Main frequency |
|---|---|---|---|---|
| Still | any | ≤ 0.009 | ≤ 0.06 | — |
| Nod | x | 0.095 | 0.42 | bursts |
| Nod | z | 0.046 | 0.22 | bursts |
| Shake | x | 0.165 | 0.96 | 2.0 Hz |
| Shake | y | 0.163 | 0.95 | 2.0 Hz |

- **Nods:** clear pitch dips of 20–35°, mostly on x and z.
- **Shakes:** a strong 2 Hz swing on x and y, with z almost flat. The sensor sits away from the neck's pivot, so turning the head moves it sideways and back. The heading itself still can't be measured, but the movement of a shake is very visible.
- **Telling them apart:** x and z together means a nod; x and y together means a shake.
- **At 1 Hz (run 1):** both were badly undersampled and barely showed.

### 4. Baseline changes each time the glasses go on

The resting pitch was 6° in run 1 and 3.5° at the start of run 2. After taking the glasses off and putting them back on in run 2, it was 8.6°. Each time the glasses sit on the head differently, so tilt needs a baseline taken after every put-on, not one per user.

### 5. Phone locked (runs 3–4)

Run 4:

![timeline run 4](analysis/2026-12-05T17-36-04-967Z-timeline.png)

| Time (run 4) | What happened |
|---|---|
| 151.7 s | The phone locked. Readings had a 0.4 s hitch, and run 3 showed the same hitch when locking. |
| 151.7–333.9 s | Readings kept arriving at the full 10 Hz for **182 s**. |
| 333.9–350.6 s | **No readings for 16.7 s.** The glasses display kept updating, and the rate counted down to `0.0/s`. |
| 350.6 s | Readings came back at full rate when the phone was picked up and its screen woke. The phone has no passcode, and the app made no new `imuControl` call. |

- **Only the IMU events stopped:** the app's code and its display updates to the glasses kept working, which is how the display could count down to `0.0/s`. Either the Even Realities App or the glasses stopped sending IMU events.
- **Readings were lost, not delayed:** nothing arrived late after the gap.
- **No warning:** no lifecycle event arrived at the lock, the stop, or the resume.
- **About 3 minutes** fits iOS's usual limit on background running time. We tested one lock of 3.3 minutes; longer locks haven't been tested.

### 6. Wear status

| Condition | `isWearing` reported |
|---|---|
| Wear detection off (runs 1–2) | always `true`, including 50 s off on the table |
| Wear detection on, phone app not restarted (run 3) | always `true` |
| Wear detection on, phone app restarted (run 4) | always `false`, including while worn |

- **No change events:** `deviceStatus` arrived at startup, about every 117 s after that, and when the battery level changed. It never arrived when the glasses came off or went on.
- **On exit:** one last status arrives with `connectType: "none"`, `isWearing: false` and an empty serial number. That's a disconnection placeholder.
- **Off vs on is obvious in the IMU:**
  - On the table: a fixed angle that isn't head-like, with sd ≈ 0.003 g. For example x/y/z = +0.03/+0.81/+0.59, or upside down at z = −0.99.
  - Worn: a head-like angle (z ≈ +1, pitch 0–10°) with constant small movement.

### 7. Exit and input
- **Double-tap exit:** `shutDownPageContainer(1)` (returns `true`) → `FOREGROUND_ENTER` right away (spurious) → the system confirmation dialog → `FOREGROUND_EXIT` → `SYSTEM_EXIT` once the user confirms. If the user cancels, the app keeps running. So nothing should be torn down on the double-tap itself. The first build stopped the IMU on double-tap and froze the display when the user cancelled; that's fixed. Clean up on `FOREGROUND_EXIT` / `SYSTEM_EXIT` instead.
- **Ring swipes:** these were unreliable as markers. Several swipe attempts came through as long-press / release pairs (event 9/10, source 2).
- **Ring long presses:** these were always delivered, and harmless to the app.

## Guidance for G2 apps

- **Sensor:** treat `imuControl` as a 10 Hz accelerometer in g, with axes x forward, y left, z up. Use P100 unless the power cost matters.
- **Tilt:** compute pitch = atan2(−x, z) and roll = atan2(y, z). Measure them relative to a baseline taken after each put-on, while the user faces forward. "Looking down" and head-tilt gestures are straightforward.
- **Gestures:**
  - A **nod** is a pitch dip of ≥ 20° and back.
  - A **shake** is several sign changes in about a second on x and y, at about ±0.3 g or more, with z nearly flat.
  - Tune thresholds on more people before relying on them.
- **Don't promise heading, step counting, or frame taps.** There's no yaw, and the rate is too low and too jittery.
- **Detect gaps yourself:** after more than about 1 s with no reading at P100, show "motion paused". Expect this about 3 min after the phone locks, with no event.
- **Wearing:** infer it from the IMU (a still, non-head angle means off). Don't use `isWearing`.
- **Exit:** call `shutDownPageContainer(1)` on double-tap and clean up only on the exit events.
- **Development:** the simulator has no IMU. Use a fake data source (see `?fake` in this app) and confirm on the glasses.

## Limitations and open questions
- **One wearer, one phone, one firmware:** gesture amplitudes and the 3-minute lock behaviour may vary.
- **Long locks and restarting the stream:** locks longer than 3.3 min aren't tested, and neither is whether calling `imuControl(true, …)` again during a gap brings readings back.
- **Wear detection and the display:** does the glasses display turn off on take-off with wear detection on? If so, the glasses can sense wearing, but the bridge doesn't pass it on.
- **Battery cost:** the battery cost of streaming at P100 hasn't been measured.
