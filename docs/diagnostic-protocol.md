# Y26a diagnostic protocol notes

## ECU and identifier

- ECU: BDC, diagnostic address `0x40` (as supplied).
- PRG label: `Umschaltventil`.
- DID: `0xD8DA`.
- Service: UDS WriteDataByIdentifier (`0x2E`).

## Known request frames

```text
Open for 60 s:  2E D8 DA 00 3C
Close for 60 s: 2E D8 DA 01 3C
```

Expected response patterns:

```text
Positive: 6E D8 DA ...
Negative: 7F 2E <NRC>
```

A positive response is not a physical feedback signal. Confirm actual actuator movement and coolant routing using independent diagnostics / temperature measurements.

## Unverified items

- Whether the supplied request bytes are complete for the exact BDC software integration in the target G05 45e.
- Whether `00` and `01` correspond to the intended hydraulic paths on this vehicle.
- Whether the final byte is a duration in seconds in all relevant software versions.
- Whether a request can be refreshed while the actuator is active.
- Whether `22 D8 DA` (ReadDataByIdentifier) is supported. Do not assume it is.
- Whether MGU has a supported and permitted route to send UDS requests to BDC.
- What the valve does on timeout, ignition transition, bus sleep, or loss of MGU communication.

## Five-minute request

`0x3C` represents 60 seconds. A 300-second value does not fit in a single byte. Do not send `01 2C` or any other guessed encoding.

Periodic refresh of the 60-second command (for example, before expiry) is an unverified strategy, not an implemented feature. It must first be tested with a diagnostic tool while monitoring ECU responses and valve behavior. A robust implementation also needs a defined close strategy if the MGU app or service stops unexpectedly.

## Validation checklist

1. Read the exact BDC PRG/job definition and confirm the data record layout.
2. On the vehicle, send one 60-second request using an approved diagnostic setup.
3. Record the full positive/negative response and any relevant BDC fault memory.
4. Verify physical valve actuation and determine each position's hydraulic routing.
5. Verify timeout behavior and whether repeated writes extend or restart the timer.
6. Only then implement an MGU transport adapter and timed control.
