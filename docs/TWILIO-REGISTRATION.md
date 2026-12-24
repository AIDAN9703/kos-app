# The Twilio registration

US carriers only deliver texts from a registered business, for the uses it registered. This is
what KOS registers for the rebuilt site, ready to paste. The one from 2025 says no links and
no phone numbers, can't be edited, and trip texts have links, so it's a new one.

**Not sent in yet.** It costs $15 once and $1.50 a month, takes up to 5 business days, and
needs Aidan's yes. Send it only once the two boxes and the privacy page are on the live site:
the reviewers open the pages. The steps after it are in `BACKLOG.md`.

After it's approved, the boxes' words (`features/marketing/domain/text-words.ts`) and the
kinds of text below can't change without registering again (BUSINESS-RULES 14.9).

## The form

| Field                      | Value                                            |
| -------------------------- | ------------------------------------------------ |
| Use case                   | Low Volume Mixed (customer care and marketing)   |
| Links in messages          | Yes                                              |
| Phone numbers in messages  | Yes                                              |
| Age-gated content, lending | No                                               |
| Privacy policy             | `https://www.kosyachts.com/privacy`              |
| Terms and conditions       | `https://www.kosyachts.com/terms-of-service`     |
| Opt-out keywords           | STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT    |
| Help keywords              | HELP, INFO                                       |

**Description**

> KOS Yachts arranges private yacht charters. We send two kinds of texts, each with its own
> consent. (1) Customer care: replies to a charter request, trip confirmations and changes,
> payment reminders and receipts, meeting details, and new messages about a trip. The owner and
> the captain of a chartered boat get texts about that charter. (2) Marketing: offers and news
> about our charters, a few times a year, only to customers who separately agreed to them.

**How people agree**

> On kosyachts.com, the request form on the home page (https://www.kosyachts.com) and the term
> charters form (https://www.kosyachts.com/experiences/term-charters) have two separate
> checkboxes: "Text me about my request and trips" and "Text me offers
> and news". Both are empty by default, neither is required to send the form, and one does not
> stand in for the other. Under them: "Automated texts from KOS Yachts to the number above.
> Consent is not a condition of purchase. Message frequency varies. Message and data rates may
> apply. Reply STOP to opt out, HELP for help.", next to links to our Privacy Policy and Terms.
> Signed-in customers can also turn either one on or off in their account's notification
> settings, with the same words. We record the time, the form, the number and the exact words
> agreed to. Mobile numbers and consent are never shared for marketing.

**Sample messages**

> KOS Yachts: your trip KOS-1042 on the 45ft Cantius is confirmed. Details:
> https://www.kosyachts.com/profile/trips/1042
> Reply STOP to opt out.

> KOS Yachts: $1,250.00 for KOS-1042 is due Jan 8. Pay here:
> https://www.kosyachts.com/profile/trips/1042
> Reply STOP to opt out.

> KOS Yachts: your trip on the 45ft Cantius, Sat, Jan 16, 2:00 PM. Meet at: Bal Harbour
> Marina. Bring ID, sunscreen and a towel. Gratuity isn't included in your price.
> Reply STOP to opt out.

> KOS Yachts: 10% off your next charter.
> Use code HOLIDAY by Jan 30.
> https://www.kosyachts.com/offer/HOLIDAY
> Reply STOP to opt out.

**Replies**

- To STOP: "KOS Yachts: you are unsubscribed and will get no more texts from us. Reply START to
  get texts about your requests and trips again."
- To HELP: "KOS Yachts: for help, email contact@kosyachts.com or visit
  https://www.kosyachts.com/faq. Message and data rates may apply. Reply STOP to opt out."
- To START: "KOS Yachts: you will get texts about your requests and trips again. Reply STOP to
  opt out."
