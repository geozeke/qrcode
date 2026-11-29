# QR Code Generator

<img
  src="assets/qr-logo.png"
  alt="QR code encoding message"
  width="180"
/>

QR Code Generator is a focused, self-hostable web utility for creating
Standard QR, Micro QR, Data Matrix, PDF417, and Aztec codes. Standard
QR accepts website URLs, geographic coordinates, plain text, WiFi
network details, and digital business cards. Micro QR supports short
URLs, locations, and plain text. Data Matrix, PDF417, and Aztec support
website URLs and plain text.

Standard QR supports dot modules and optional logos. Both QR formats
support custom colors and frames. Data Matrix, PDF417, and Aztec use
black symbols on white backgrounds. Exports are available as PNG, JPG,
SVG, and PDF.

## Privacy model

The application is stateless:

- Payloads, uploaded logos, render tokens, and generated files are not
  persisted.
- Rendering happens in bounded, disposable worker processes.
- Application logs exclude request bodies and other submitted private
  data.
- The application does not include analytics or external error
  reporting.

Anyone who can reach an instance can use it. Restrict access through
private networking, a firewall, VPN, or reverse-proxy controls when
appropriate.

## Continue

- [Install and run the application](getting-started.md)
- [Create and export codes](user-guide.md)
- [Deploy behind a reverse proxy](deployment.md)
- [Set up a development environment](development.md)
- [Read the active changelog](https://github.com/geozeke/qrcode/blob/main/CHANGELOG.md)
- [Browse archived changelogs](https://github.com/geozeke/qrcode/tree/main/changelogs)
