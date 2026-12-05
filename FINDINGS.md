# G2 IMU: findings

From two runs on 2026-12-05: G2 firmware 2.5.0.14, Even Realities App 2.5.0 on an iPhone 12 mini (iOS 18.7), SDK 0.0.16. Logs are kept local, not in git:
- **Run 1:** `logs/2026-12-05T17-07-26-934Z.jsonl`. Pace sweep, then poses at 1 Hz.
- **Run 2:** `logs/2026-12-05T17-18-38-637Z.jsonl`. Poses at 10 Hz, plus taking the glasses off and putting them back on. Analysed from 32.9 s, because the start had mixed-up swipes.

To reproduce: `python3 -I analysis/analyze.py logs/<session>.jsonl [analysis] [--from SECONDS]`.

Run 2 (10 Hz):

![timeline run 2](analysis/2026-12-05T17-18-38-637Z-timeline.png)

Run 1 (1 Hz after the sweep):

![timeline run 1](analysis/2026-12-05T17-07-26-934Z-timeline.png)

## Summary

| Question | Answer |
|---|---|
| What is it? | **An accelerometer only.** No gyroscope or computed orientation appears in the stream. Both runs agree. |
| Head motion at 10 Hz | **Nods** show as pitch dips of 20–35°. **Shakes** show as a strong 2 Hz swing on x and y of about ±0.5 g. Both are detectable. |
| Wear detection | **Not usable.** `isWearing` never tracked the glasses. It was stuck `true` with the setting off and stuck `false` with it on, even while worn. There are no change events. |
| Phone locked | **The IMU stream stops after about 3 min; the app keeps running.** Readings kept coming for 182 s, then stopped with no event, while the app and its display kept working. Readings during the gap were lost. It resumed when the phone screen woke. |
| Units | **g.** \|v\| = 1.000 ± 0.01 in every held pose. |
| Axes (worn) | **x = forward, y = left, z = up.** Right-handed. Reads +1 g on the up axis at rest. |
| Pace code | **The interval between readings in ms.** P100 = 10 Hz (the maximum), P1000 = 1 Hz. |
| Timing | One reading per event, evenly spaced, no batching. At P100: median 91 ms, range 57–150 ms. |
| Noise at rest | About 0.005–0.007 g standard deviation per axis. Values are float32; resolution is not the limit. |
| Payload | `{"eventType":8,"iMUData":{"x","y","z"}}`. There's no sensor timestamp, so time = arrival in the WebView. |

## Details

### Sensor type
- **Gravity magnitude:** \|v\| stays at 1.000 g in every held pose (still, look down/up, tilt, turn, on the table, held in the hand).
- **Gravity direction:** the 1 g vector moves between axes as the head pitches and rolls.
- **Turn left 90°:** no change at all (x −0.03, y −0.04, z +0.99, the same as facing forward). An accelerometer can't see turning about the vertical axis. A gyroscope or computed heading would have shown it.
- **Nodding and shaking at 1 Hz (run 1):** only small blips (\|v\| up to 1.05). This was badly undersampled.
- **Nodding and shaking at 10 Hz (run 2):** see the next section. Held poses read 0 again once the motion stops, which is what an accelerometer does.

### Axes
In the worn frame, each pose gives:

| Pose | x | y | z | Tilt from gravity |
|---|---|---|---|---|
| Still, face forward | −0.11 | −0.04 | +0.99 | about 6° pitched down. This is the frame's resting angle. |
| Look down | −0.66 | +0.08 | +0.71 | 43° down |
| Look up | +0.60 | −0.13 | +0.66 | 42° up |
| Tilt right ear to shoulder | +0.18 | +0.50 | +0.81 | 32° roll right |

- **Look down → x goes negative:** the forward axis tilts toward the floor, so +x points forward.
- **Roll right → y goes positive:** the right side dips, so +y points left.
- **Reading at rest:** +1 on z, so +z points up and the reading is the upward reaction to gravity, the usual accelerometer convention.

Tilt from one reading, as used in `analyze.py`:
- pitch down = atan2(−x, z)
- roll right = atan2(y, z)

### Second run (10 Hz): repeatability

| Pose | Run 1 | Run 2 |
|---|---|---|
| Still: pitch from gravity | 6° down | 3.5° down. After putting the glasses back on: 8.6° down. |
| Look down | 43° | 31° |
| Look up | 42° | 36° |
| Tilt right | 32° roll | 24° roll |
| Turn left 90° | no change | no change |
| Noise at rest (sd per axis) | 0.005–0.007 g | 0.005–0.009 g |

- **Axes and signs:** the same in both runs.
- **Angles:** they differ between runs because of how far the head moved and how the glasses sit. Putting the glasses back on moved the resting angle by about 5°. Apps should take a fresh baseline every time the glasses go on, not once per user.

### Head motion at 10 Hz (run 2)

| Window | Axis | sd (g) | Peak-to-peak (g) | Main frequency |
|---|---|---|---|---|
| Nod | x | 0.095 | 0.42 | — |
| Nod | z | 0.046 | 0.22 | — |
| Shake | x | 0.165 | 0.96 | 2.0 Hz |
| Shake | y | 0.163 | 0.95 | 2.0 Hz |
| Still | any | ≤ 0.009 | ≤ 0.06 | — |

- **Nods:** clear pitch dips of 20–35°, done in short bursts.
- **Shakes:** a strong 2 Hz swing on both x and y. The sensor sits away from the neck's rotation axis, so a shake moves it sideways and back. The turning itself (heading) still can't be measured, but the movement of a shake is easy to detect.
- **Separating the two:** a nod mainly moves x and z (pitch). A shake moves x and y about equally, with z almost flat.

### Rate per pace code (pace sweep, head still)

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

- **Fits 1000/pace:** every speed setting matches this formula to within 1%.
- **Startup delay:** the first reading after `imuControl(true, …)` arrives 30–600 ms later. Once, at P800, it took 2.3 s.
- **Restarting:** `imuControl(false)` then `imuControl(true, pace)` changes the setting cleanly. Both return `true`.

### What this means for apps
- **Tilt and gestures are possible:**
  - Head pitch and roll (look up/down, tilt) are reliable from a single reading, ±1–2°.
  - Detecting "looking down at something" or a head-tilt gesture is easy.
- **Heading isn't possible:** there's no yaw angle. A slow head turn, or which way you face, can't be detected. Use the phone's location heading if that's needed.
- **Nod and shake gestures work at P100:** a nod gives a pitch dip of 20°+, a shake a 2 Hz x/y swing of about ±0.5 g. A simple threshold-and-count detector should be enough. Tune it with more people before relying on it.
- **Fast motion is limited:** 10 Hz at most, with arrival jitter of tens of ms and no sensor timestamps. Taps on the frame or step counting are marginal.
- **Calibration:** the glasses sit 3–9° pitched down, and that changes each time they're put on. Take a baseline after each put-on while the user faces forward, and measure tilt relative to it.
- **Wear detection:** don't rely on `onDeviceStatusChanged` for take-off. A steady orientation that isn't head-like, like the table plateau, is a rough stand-in.

## Other observations
- **Double-tap exit:** `shutDownPageContainer(1)` shows the system exit-confirmation dialog. After the double-tap, `FOREGROUND_ENTER` arrived 200 ms later and the app kept running. That suggests the dialog was dismissed. The first version stopped the IMU and froze the display on double-tap. That's now fixed: it only asks the host to exit, and cleans up on the actual exit events.
- **Wearing status:** `isWearing` stayed `true` in every `deviceStatus` report. That includes one at t = 189 s, when the readings show the glasses rolled about 54° and not moving. That's unlikely to be on a head. Wear detection may not report through this path. This needs a targeted test.
- **Ring long press:** the ring produced several long-press / release pairs (event 9/10, source 2) shortly before swipes. Either these were deliberate, or some swipe attempts register as long presses.
- **Pose recording rate:** the sweep finished on P1000, so steps 2–8 were recorded at 1 Hz (6–18 readings per pose). Held poses are fine, but nod and shake are undersampled. The app now goes back to P100 after a sweep.

### Run 2 lifecycle and wear
- **Exit works:** double-tap → `shutDownPageContainer(1)` returned `true` → `FOREGROUND_ENTER` (4) right away (a spurious event; the app restarts the IMU, which does no harm) → `FOREGROUND_EXIT` (5) about 2.3 s later, once the user confirmed → `SYSTEM_EXIT` (7). The log flushed in time. On exit the host sends one final `deviceStatus` with `connectType: none`, `isWearing: false` and `sn: ""`. That's a "disconnected" placeholder, not a wear reading.
- **No wear events:** `deviceStatus` arrived at 1.5 s and at 103 s (`isWearing: true`, while worn). Nothing arrived during the 50 s off on the table (108–158 s) or after putting them back on.

### Table pose
- **The instruction was impossible:** "arms open, lenses facing the ceiling" can't lie flat, because the arms would point into the table.
- **What the glasses actually did:** in run 2 they settled at x +0.05, y +0.75, z +0.67, which is tilted about 48° onto the right side (+y = left side facing up). In run 1 they read x −0.94, which is the front facing down.
- **Effect:** neither changes the axis results, which come from the head poses.

## Runs 3–4: wear detection on, phone locked

- **Run 3:** `logs/2026-12-05T17-29-53-372Z.jsonl`. Wear detection had just been turned on. Glasses off for 34 s, then about 20 s with the phone locked. Not long enough to conclude anything.
- **Run 4:** `logs/2026-12-05T17-36-04-967Z.jsonl`. Even Realities App restarted first. Glasses off for about 95 s, then the phone locked for about 3.3 min.

Run 4:

![timeline run 4](analysis/2026-12-05T17-36-04-967Z-timeline.png)

### Phone locked: the IMU stream stops after about 3 minutes
| Time (run 4) | What happened |
|---|---|
| 148.6 s | Ring long press: the marker for "locking now" |
| 151.7 s | A 0.4 s hitch in the readings: the moment the phone locked. Run 3 showed the same hitch when locking. |
| 151.7–333.9 s | Readings kept arriving at the full 10 Hz while locked, for **182 s** |
| 333.9–350.6 s | **No readings for 16.7 s.** |
| 350.6 s | Readings came back at full rate. That was when the phone was picked up and the screen woke; the phone has no passcode. |
| 388.9 s | Ring long press: the marker for "unlocked" |

- **Readings are lost, not delayed:** none arrive late after resuming, so anything measured during the gap is gone.
- **No lifecycle signal:** no foreground or background event arrived at lock, at the stop, or at the resume. An app can only notice the gap from the readings' arrival times.
- **About 3 minutes** fits iOS's usual limit on background running time. Apps that need continuous motion data while the phone is locked can't rely on this.
- **The app kept running; only the IMU events stopped.** During the gap the glasses display kept updating, and the rate counted down to `0.0/s` as the 2 s window emptied. So the WebView's JavaScript and its display updates to the glasses were still working. The phone app (or the glasses) stopped delivering IMU events, and restarted them by itself when the screen woke, with no new `imuControl` call.
- **For apps:** watch the time since the last IMU reading (for example, more than 1 s at P100) and treat that as "motion data paused". Calling `imuControl(true, …)` again during a gap might restart it. That's untested.

### Wear status doesn't follow the glasses
- **Setting off (runs 1–2):** `isWearing` was always `true`, including while off on the table.
- **Setting on, run 4:** `isWearing` was always `false`, from the first status at 0.4 s while the glasses were on, through about 95 s off, and after putting them back on.
- **Run 3:** reported `true` throughout. The Even Realities App hadn't been restarted since the setting change.
- **Status updates are not change events:** `deviceStatus` came about every 117 s (83 s, 200 s, 317 s) and on a battery change. None came when the glasses went on or off.
- **For apps:** don't use `isWearing`. To guess whether the glasses are worn, use the IMU: a head-like angle with small movements means worn; a fixed, non-head angle (for example x/y/z = +0.03/+0.81/+0.59 on the table) with sd ≈ 0.003 g means off.

## Open questions
- **Wear display:** with wear detection on, does the glasses display itself turn off when the glasses come off? That would show the glasses can detect wearing but the bridge doesn't pass it on.
- **Gesture detectors:** test nod and shake detection on more people and at different speeds.
