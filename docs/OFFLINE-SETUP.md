# Restaurant computer par offline setup

Internet band ho tab bhi billing chale, iske liye software restaurant ke ek
computer par chalta hai. Baaki phone aur tablet usi ke WiFi se judte hain.

## Chahiye
- Ek computer jo din bhar on rahe (Ubuntu Linux sabse achha; Mac bhi chalega)
- Docker (Windows par pehle WSL2: `shared/scripts/quickstart.ps1` dekhein)
- WiFi router, aur ho sake toh UPS

## Install
```bash
./install.sh --local
```
Aakhir mein do address dikhenge: is computer ke liye `http://localhost:1995`
aur baaki devices ke liye `http://<computer-ka-IP>:1995`.
Router mein is computer ka IP fixed (DHCP reservation) kar dein.

Pehli baar `.env` ke `MASTER_ADMIN_EMAIL` / `MASTER_ADMIN_PASSWORD` se login
hota hai. Apne do admin banane ke liye:
```bash
docker exec -it restrocore-backend node dist/src/auth/set-admins.js
```

## Cloud ke saath sync
1. Cloud server par same version chalayein aur `.env` mein `SYNC_API_KEY` rakhein.
2. Local computer par Settings > Server Sync mein cloud ka `https` address aur key dalein.

Net aate hi data apne aap sync hota hai.

## Backup
`backups/` folder mein roz ek copy banti hai. Purani copies apne aap delete
**nahi** hoti; folder bada ho jaye toh haath se hatayein. Hafte mein ek baar
copy pendrive ya Drive par bhi rakhein; computer kharab hua toh folder bhi jayega.

Restore karne se maujooda data **hat jata hai**, isliye soch kar chalayein:
```bash
docker compose stop backend
gunzip -c backups/FILE.sql.gz | docker exec -i restrocore-postgres psql -U restrocore -d restrocore_restaurant
docker compose start backend
```

## Thermal printer
Jo tareeka aapke printer par chale:

1. **Network/LAN printer (sabse aasaan):** Settings > Thermal printer > Network,
   printer ka IP aur port 9100. Kisi bhi device se print hota hai.
2. **USB printer server (Linux) mein laga ho:** Connection = USB.
3. **USB printer billing counter ke computer mein laga ho:** us computer par
   Chrome/Edge mein Settings > "Printer on this computer" > Choose USB printer.
   Yeh sirf `https://` ya `http://localhost` par chalta hai, `http://192.168...` par nahi.
   Windows par printer ka apna driver USB pakad leta hai. Tab ya toh Zadig se
   WinUSB driver lagayein (phir Windows ki normal printing us printer par band
   ho jayegi), ya tareeka 4 use karein.
4. **Normal printer driver, bina dialog ke print:** printer ko default banayein
   aur Chrome ko `--kiosk-printing` flag ke saath kholein. Settings mein
   "Print the bill automatically after payment" on karein aur
   "Use this printer for thermal bills" off rakhein.

## Monitoring
- Settings > Errors (platform admin) mein recent errors dikhte hain.
- `.env` mein `ALERT_WEBHOOK_URL` (Slack/Discord webhook) dalne par naye server error ka message aata hai.
- Server hi band ho jaye toh software khud nahi bata sakta. Cloud ke liye
  UptimeRobot jaisi service se `https://<domain>/api/health` check karwayein.
