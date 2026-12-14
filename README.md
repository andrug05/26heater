# 26Heater

MGU ID7 / BMW G05 project for controlled diagnostics of the Y26a auxiliary-heater changeover valve (Umschaltventil).

> **Safety status: prototype / not ready to control the vehicle.** The repository currently documents the known diagnostic interface. It does not yet send commands from MGU.

## Target vehicle

Initial target: BMW X5 G05 45e (2021), MGU ID7.

## Planned MGU interface

- Russian UI.
- **ОТКРЫТЬ — 5 МИН** action with a visible countdown.
- **ЗАКРЫТЬ** action.
- Display of the diagnostic request, ECU response, and errors.
- Safe test mode that does not transmit actuator commands.

## Known diagnostic information

The supplied BDC PRG information identifies the actuator as `Umschaltventil`, DID `0xD8DA`, BDC diagnostic address `0x40`.

Known requests:

| Action | UDS request | Meaning |
|---|---|---|
| Open | `2E D8 DA 00 3C` | Set value 00, duration 60 seconds |
| Close | `2E D8 DA 01 3C` | Set value 01, duration 60 seconds |

Expected positive response prefix: `6E D8 DA`. A negative response has the form `7F 2E xx`.

These details are recorded from the PRG information supplied for this project and still require an on-vehicle validation. In particular, a positive UDS response only confirms diagnostic acceptance; it does **not** prove the valve physically moved or that coolant is routed through the engine.

## Five-minute operation: unresolved

The duration field in the known request is one byte (`3C` = 60 seconds). A value for 300 seconds cannot safely be assumed to fit this field. Reissuing the 60-second request periodically is only a hypothesis and must be validated before implementation. The app must not silently claim a five-minute valve-open period until the timing behavior and fail-safe close behavior are proven.

## Development gates

1. Confirm the MGU-to-BDC diagnostic transport and permissions on this head unit.
2. Validate the DID, accepted values, duration semantics, and positive/negative responses with a diagnostic tool.
3. Confirm physical valve movement and actual coolant-flow direction independently.
4. Implement a read-only / dry-run UI first.
5. Add actuator control only after the above checks, with explicit close handling and communication-loss behavior.
6. Build and validate the RHMI/OAP package on the target MGU before publishing a Store release.

## Repository layout

- `docs/diagnostic-protocol.md` — known UDS information and open questions.
- `apps/` — planned MGU RHMI/OAP application (not implemented yet).

## Important

Do not use this prototype as an engine pre-heating or thermal-management controller. It does not currently establish that the auxiliary electric heater can safely heat the B58 engine circuit in the requested operating conditions.
