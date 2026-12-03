# Thermal Printer Setup & Alignment Guide (58mm / 80mm)

Morihix HMS supports **three ways** to print Receipts, Bills, KOTs, and open Cash Drawers:

## Option 1: USB Thermal Printer on the Billing Computer (Recommended for Cloud Hosting)
Works in **Chrome** or **Microsoft Edge** over HTTPS (or `http://localhost`).
1. Plug your 58mm or 80mm USB thermal printer (Epson, Xprinter, Rongta, TVS, etc.) into the billing computer.
2. Open **Settings → Printers**.
3. Under **Printer on this computer**, click **Choose USB printer** and select your USB printer from the browser popup.
4. Enable **Use this printer for thermal bills** (and optionally **Print the bill automatically after payment**).
5. Click **Test USB print** right in the card — a test slip prints immediately via WebUSB ESC/POS.
   - *Note for Windows:* If Chrome says *"Access denied / driver holding printer"*, see `docs/OFFLINE-SETUP.md` (WinUSB / Zadig step) or use **Option 3 (Browser Print)**.

## Option 2: Network LAN Thermal Printer (Port 9100)
Best when the printer has an Ethernet/Wi-Fi IP reachable from the backend server.
1. Open **Settings → Printers → Thermal printer**.
2. Select **Network (IP address)**, enter the printer's IP (e.g., `192.168.1.200`) and port `9100`, then save.
3. Choose Paper Width (`58mm` = 32 columns or `80mm` = 48 columns).
4. Click **Test print** or **Test KOT**.

## Option 3: Browser / OS Driver Print (Fallback for Any Printer)
Works on every OS (Windows, macOS, Android, iPad) using installed printer drivers or PDF.
1. In POS Checkout, click **Print receipt (browser)** or **Print KOT**.
2. In the print dialog, select your thermal printer and set **Margins: None** and **Headers/Footers: Off**.
3. The HTML template uses `@page { margin: 0 }` and `box-sizing: border-box` so 58mm/80mm columns stay aligned.

## Customizing Bill & Quotation Layout
Open **Settings → Bill Designer** to drag-and-drop receipt blocks (Logo, GSTIN, Guest Details, Room/Table, Itemized Table, Discount/Tax, QR Verification, Signature, Terms) and switch between `Thermal 58mm`, `Thermal 80mm`, `A5`, and `A4`.
