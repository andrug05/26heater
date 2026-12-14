# MGU ID7 → BDC diagnostics: InternalTasu

Research note for 26 Heater, 2026-12-14.

## Finding

The MGU ID7 has an in-car diagnostic gateway exposed to OAP applications through the SOME/IP service:

`com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu`

Instance:

`SystemFunctionsInternalTasuInst1`

This is preferable to opening a raw CAN socket, implementing DoIP from scratch, or adding an external ENET adapter. The head unit forwards UDS requests to addressed ECUs and publishes replies as a SOME/IP event.

Reference implementation:
- `cauliflowermossgrape/idrive7-apps/kit/runtime/diag.js`
- `cauliflowermossgrape/idrive7-apps/apps/live_adjustments/diaglink.js`
- `cauliflowermossgrape/idrive7-apps/apps/live_adjustments/app.json`
- `cauliflowermossgrape/idrive7-apps/apps/live_adjustments/README.md`

## SOME/IP contract (as used by the reference implementation)

Subscribe to event:
- `sendTasuResponse`

Call method:
- `sendTasuRequest`

Request object:
- `sourceAddress: 0xF2` (tester)
- `targetAddress: 0x40` (BDC, physical target; confirm on this vehicle)
- `serviceID: 0x2E` (WriteDataByIdentifier)
- `subroutineID: 0`
- `udsDataLength: 4`
- `udsData: Buffer.from([0xD8, 0xDA, 0x00, 0x3C])`
- `deadlockTime: 0`

The service ID is passed separately; `udsData` contains the bytes after the service ID.

The reference implementation uses `sendTasuResponse{udsResponse, errorCode}`. It treats the first 9 bytes of `udsResponse` as a transport header, with answering ECU address at byte 6 and the UDS payload beginning at byte 9. A positive UDS reply for this write should therefore be `6E D8 DA`; a negative reply is `7F 2E <NRC>`. The method return value is the transport verdict, not by itself proof that the ECU accepted or physically performed the operation.

## Proposed validation sequence

1. Confirm that the app can obtain the InternalTasu proxy and subscribe to `sendTasuResponse`. Do not send an actuator request during startup.
2. Send a harmless, read-only identification request to physical target `0x40` (for example UDS `22 F1 50`, if the BDC supports that DID) and check that the reply's ECU address is `0x40`.
3. If identification is successful, test the known DID read `22 D8 DA` only if PRG/diagnostic evidence confirms that read is implemented. Do not assume it is supported.
4. Only after transport and addressing are confirmed, make a separately armed, explicit user action send the known valve command. Capture both the transport verdict and the UDS response.
5. Verify the valve and coolant routing physically/thermally. A positive `6E D8 DA` means the ECU accepted the write; it does not prove coolant flow changed as intended.

## Known Y26a request bytes from the project notes

These values are vehicle/PRG findings supplied for this project; they are not yet validated through InternalTasu on the target car:

- Open, requested duration 60 s: `2E D8 DA 00 3C`
- Close, requested duration 60 s: `2E D8 DA 01 3C`

Because `0x3C` is one byte and equals 60, it cannot encode 300 seconds in this field. Do not invent a 300-second byte value. A periodic refresh before expiry (for example, re-sending the 60-second open request) is only a hypothesis until tested on the car. Do not implement the refresh loop until one-shot behavior, timer semantics, and safe cancellation are confirmed.

## Required app permission/configuration

The reference MGU app declares InternalTasu in its app-level SOME/IP signal manifest:
```json
"com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu": {
  "_instances": "SystemFunctionsInternalTasuInst1",
  "_methods": ["sendTasuRequest"],
  "_broadcasts": ["sendTasuResponse"]
}
```

The app installer/packager generates the per-app SOME/IP interface configuration and ACL from the app manifest and the unit's own service catalog. Do not assume the OAP RHMI/joynr proxy list alone grants access to InternalTasu. The 26 Heater packaging format must be aligned with the actual MGU Store/OAP build pipeline before adding this declaration.

## Safety requirements

- No diagnostic writes at app startup, on tile open, or from a background timer.
- Explicit user action and a separate real-control arm switch.
- One physical UDS request at a time; correlate replies by ECU address and service/DID echo.
- Display transport result, UDS result, and physical state as three separate statuses.
- Stop sending when vehicle/head-unit state indicates parked sleep; repeated diagnostics can prevent vehicle networks from sleeping and cause standby-current faults.
- Never label the valve OPEN/CLOSED based only on a positive write response.
- Do not retry a write automatically after timeout until it is known whether the first write reached the ECU.

## Important references

- MGU app / diagnostic gateway architecture and InternalTasu overview: https://github.com/cauliflowermossgrape/idrive7-apps
- UDS transport implementation: https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/kit/runtime/diag.js
- Physical UDS request wrapper: https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/live_adjustments/diaglink.js
- App SOME/IP declaration and real-write safety gate: https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/live_adjustments/app.json
