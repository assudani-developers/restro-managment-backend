# WhatsApp automatic messages

1. Make a Meta Business account and add the **WhatsApp** product at developers.facebook.com.
2. Add your business phone number. Note its **Phone number ID**.
3. Create a **permanent access token** (System User) with `whatsapp_business_messaging`.
4. In Morihix HMS: Settings > Integrations > WhatsApp. Enter both and use **Send test**.
5. In WhatsApp Manager create these templates (category: Utility). Values are
   numbered in the same order as in your message templates in Guest messages.

| Template name | Values |
|---|---|
| `morihix_bill` | {{1}} restaurant, {{2}} bill number, {{3}} amount |
| `morihix_booking_confirmed` | in the order the BOOKING_CONFIRMED message uses them |
| `morihix_payment_received`, `morihix_checked_in`, `morihix_checked_out`, ... | same rule, `morihix_` + trigger name in small letters |

Example bill template:
`Thank you for visiting {{1}}. Bill {{2}} of {{3}} is paid.`

A message with no approved template shows as FAILED in Guest messages, with
Meta's reason. Failed messages are not retried; send them by hand from there.
The token is encrypted with the server's own secret, so enter it on each server
that should send.
