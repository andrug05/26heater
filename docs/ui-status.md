# MGU ID7 UI scaffold

Version: 0.1.0

This is the first RHMI/OAP UI scaffold for the 26 Heater project.

## Included
- ID7 OnlineApp entry point.
- Russian RHMI screen.
- Test-only 5-minute countdown.
- Stop/reset test button.
- Explicit warning that the actuator is not controlled.

## Safety boundary
The current source contains no CAN, DoIP, SOME/IP diagnostic transport and sends no UDS requests. The five-minute timer is a local UI simulation only. It does not open or close Y26a and must not be interpreted as actuator feedback.

## Next engineering gates
1. Validate packaging and installation on the target MGU ID7.
2. Identify a supported and permitted MGU-to-BDC diagnostic transport.
3. Verify DID D8DA request format and response on the vehicle with a proper diagnostic tool.
4. Verify physical valve movement and coolant routing independently.
5. Only then implement actuator control with timeout, cancellation, retries and clear fault reporting.
