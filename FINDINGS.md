# G2 IMU: findings

From one run on 2026-12-05: G2 firmware 2.5.0.14, Even Realities App 2.5.0 on an iPhone 12 mini (iOS 18.7), SDK 0.0.16. Log: `logs/2026-12-05T17-07-26-934Z.jsonl` (kept local, not in git). To reproduce: `python3 -I analysis/analyze.py logs/<session>.jsonl`.

![timeline](analysis/2026-12-05T17-07-26-934Z-timeline.png)

## Summary

| Question | Answer |
|---|---|
| What is it? | **An accelerometer only.** No gyroscope or computed orientation appears in the stream. |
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
- **Nodding and shaking:** only small blips (\|v\| up to 1.05). At 1 Hz this was badly undersampled (see the limits below), but nothing looks like angular rate.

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
- **Turning isn't possible:** there's no heading or yaw at all. Turning the head, a "no" shake, or which way you face can't be detected from this stream. Use the phone's location heading if that's needed.
- **Fast motion is limited:** 10 Hz at most, with arrival jitter of tens of ms and no sensor timestamps. Taps on the frame, step counting or nod detection are marginal. A nod (pitch change) should show at P100, while a shake (yaw) only shows as small sideways acceleration.
- **Calibration:** the glasses sit about 6° pitched down on this wearer. Read a baseline when the user is facing forward, and measure tilt relative to it.

## Other observations
- **Double-tap exit:** `shutDownPageContainer(1)` shows the system exit-confirmation dialog. After the double-tap, `FOREGROUND_ENTER` arrived 200 ms later and the app kept running. That suggests the dialog was dismissed. The first version stopped the IMU and froze the display on double-tap. That's now fixed: it only asks the host to exit, and cleans up on the actual exit events.
- **Wearing status:** `isWearing` stayed `true` in every `deviceStatus` report. That includes one at t = 189 s, when the readings show the glasses rolled about 54° and not moving. That's unlikely to be on a head. Wear detection may not report through this path. This needs a targeted test.
- **Ring long press:** the ring produced several long-press / release pairs (event 9/10, source 2) shortly before swipes. Either these were deliberate, or some swipe attempts register as long presses.
- **Pose recording rate:** the sweep finished on P1000, so steps 2–8 were recorded at 1 Hz (6–18 readings per pose). Held poses are fine, but nod and shake are undersampled. The app now goes back to P100 after a sweep.

## Open questions
- **Table pose:** step 8 reads x = −0.94, z = +0.31, which means the front of the glasses points down toward the table. Were they placed lens-down?
- **Wearing status:** does `isWearing` ever turn `false` on take-off? Test it with the glasses fully off and on the table for 30 s.
- **Head motion at 10 Hz:** how well do nods and shakes show at P100? Rerun steps 6–7 with the new build.
