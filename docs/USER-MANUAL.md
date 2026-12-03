# MORIHIX HMS — Client Quick-Start & User Manual

## 1. Access & Login
- **Main Portal:** `https://hms.morix.com` (or property subdomain `<slug>.hms.morix.com`)
- Every password field includes a **Show/Hide (eye)** icon.
- Staff sessions stay active until explicit logout or admin revocation.

## 2. Role Workflows
- **Super Admin (`/superadmin`):** Create new clients (Hotel, Resort, Cafe, Restaurant, or Combo), configure modules, manage subscriptions, and set master bill templates.
- **Owner / Admin:** Full access to Dashboard, Analytics, POS, Front Desk, Staff/Roles, Settings, and **Bill Deletion** (only Owner/authorized role can delete/void bills). Bell alerts are **silent** on Owner/SuperAdmin screens while still visible in the notification feed.
- **Receptionist (`/front-desk`):** Room allotment, guest check-in/check-out, guest ID/document upload, folio billing.
- **Waiter (`/tables`, `/pos`):** Take table orders, view live kitchen progress, and handle guest requests with a **2-step Approve → Resolve** flow and 10s/25s/30s SLA timer.
- **Kitchen Staff (`/kds`):** Real-time Kitchen Display System with station filtering, bump/ready status, and KOT thermal printing.
- **Housekeeping (`/housekeeping`):** Update room cleaning and maintenance statuses in real time.
- **Guest Portals:**
  - Table/Room QR Menu (`/menu/...`, `/room/...`)
  - Loyalty Coins & Tier Portal (`/loyalty`) — guests check Silver/Gold/Platinum tier, coin balance, recent bills, and marketing opt-in/out.

## 3. Offline & PWA Mode
- Install Morihix HMS as an app from Chrome/Edge/Safari (**Add to Home Screen / Install App**).
- Offline-queued orders sync automatically via **Settings → Sync** when internet connectivity returns.
