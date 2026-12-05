# IMU Probe

An Even G2 app that finds out what the G2 IMU actually reports. The docs say "accelerometer / gyroscope" but give one `{x, y, z}` per event, with no units and no meaning for the `ImuReportPace` codes. This app streams the IMU, shows live values and statistics, and logs every sample, tagged with a head pose, to the dev Mac.

Built from the `minimal` template in `even-realities/evenhub-templates`, on SDK 0.0.16.

## Run on the glasses

```bash
npm install
npm run dev
```
```bash
npx evenhub qr --url http://<mac-lan-ip>:5173/
```

Scan the QR code from the Even Realities App's Developer Mode. The phone and the Mac must be on the same Wi-Fi. Keep the phone unlocked during a run, because iOS may suspend the WebView when it locks.

Samples go to `logs/<session>.jsonl` on the Mac through the dev server (see `vite.config.ts`). The phone page also shows upload status.

## Controls

| Input | Glasses / R1 ring | Phone page |
|---|---|---|
| Next pace (P100 → P1000) | tap | Pace − / Pace + |
| Next / previous pose step | swipe down / up | Step − / Step + |
| Automatic pace sweep (5 s per pace) | — | Pace sweep |
| IMU on / off | — | IMU on / off |
| Exit | double tap | — |

During the "Off: on table" step, use the ring to move between steps.

## Protocol

1. Start on step 1 (Still). Press **Pace sweep** and keep your head still for 50 s. The table shows the real events per second for each pace code. At the end the app goes back to P100 (10 Hz).
2. Swipe through steps 2–8 and hold each pose for about 5 s.
3. Read the per pace × step table on the phone, or send `logs/*.jsonl` for analysis.

How to read the result:
- **Accelerometer:** |v| stays at a constant value (≈1 g or ≈9.8 m/s²) when still, and the gravity vector moves between axes as you look down, look up or tilt.
- **Gyroscope:** values are about 0 when still, spike while nodding or shaking, and return to 0 while a pose is held.
- **Fused orientation (angles):** values change with the pose and stay steady while it is held, and |v| is not constant.

## Results

See [FINDINGS.md](FINDINGS.md) for the final report. In short:
- **Sensor:** a 10 Hz accelerometer in g; axes x forward, y left, z up.
- **Pace code:** the interval between readings in ms.
- **Motion:** nods and shakes are detectable; heading isn't.
- **Wear status:** `isWearing` is unusable.
- **Phone lock:** the IMU stream stops about 3 min after the phone locks.

Analyse a run with `python3 -I analysis/analyze.py logs/<session>.jsonl analysis [--from SECONDS]`.

## Simulator

The simulator (0.9.5) has no `imuControl`. Run it with synthetic data to check the layout:

```bash
npx evenhub-simulator --automation-port 9898 "http://localhost:5173/?fake"
```

## Log format

One JSON object per line. `k` is the record kind. `t` is milliseconds since the app started, measured when the event reached the WebView.

- `{"k":"imu","t":…,"pace":500,"step":1,"x":…,"y":…,"z":…}`
- `rawImu`: the host's raw payload for the first 5 IMU events, before the SDK maps it to models
- `imuControl`, `step`, `sweep`, `event` (gestures and lifecycle), `deviceInfo`, `deviceStatus`, `page`, `meta`
