# The documents

Which file to read for what, and which ones are history. When a file here disagrees with
the code, the code is right and the file needs fixing.

## How the app works now

Keep these current when you change what they describe.

| File                  | What it is                                                                             |
| --------------------- | -------------------------------------------------------------------------------------- |
| `APP-STATE.md`        | What every part of the app does today. Section 16 is the go-live runbook               |
| `ARCHITECTURE.md`     | How the code is laid out, layer by layer, and why                                      |
| `SCHEMA.md`           | Every table, list and check, and the data migration (sections 8 to 13)                 |
| `BUSINESS-RULES.md`   | The business rules the app is built on, with the default for each open one             |
| `PORTALS.md`          | The admin, owner and broker portals                                                    |
| `UI-GUIDE.md`         | How staff, owner and broker screens should look and behave                             |
| `DESIGN.md`           | The look of the guest's screens (profile, trips, messages)                             |
| `BACKLOG.md`          | What is left to do, in order. It opens with the road from here                         |
| `WORKING-TOGETHER.md` | How Aidan and Luke work on the app together: the loop and the rules                    |
| `TRIAL-GUIDE.md`      | A walk-through for trying the rebuilt app, page by page                                |
| `FLOW-TEST-PLAN.md`   | Every way a booking can be made and what can happen to it, to tick off                 |
| `TWILIO-REGISTRATION.md` | What KOS tells the carriers about its texts, ready to send in                       |
| `MOBILE.md`           | The iPhone app trial (its code is in `~/kos-mobile` on Aidan's Mac, not on GitHub yet) |

## Plans that are not built

| File      | What it is              |
| --------- | ----------------------- |
| `CLUB.md` | The KOS Yacht Club plan |

## Background and history

Kept for the reasoning. Don't build from these: each one says at its top what replaced
it.

| File                                   | What it was                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `BUSINESS-MODEL.md`                    | The questions behind the business rules, with the answers                          |
| `DATA-MODEL.md`                        | The draft data model. `SCHEMA.md` replaced it                                      |
| `GAP-ANALYSIS.md`                      | The gaps between the old app and the rules. The rebuild closed them                |
| `SCHEMA-REVIEW.md`                     | A review of the schema on 2026-10-30                                               |
| `CHARTER_DATA_MODEL_AND_OPERATIONS.md` | A plan for the old app's booking tables                                            |
| `INQUIRY_UNIFICATION_PLAN.md`          | A plan for the old app's inquiries                                                 |
| `UNIFIED_BOOKINGS_PLAN.md`             | A plan for the old app's one bookings table                                        |
| `MARKETPLACE_LEAD_INGESTION_PLAN.md`   | The plan for leads from marketplace emails. It is built                            |
| `OWNER_MARKETPLACE_AUDIT.md`           | An audit of the old app before owner accounts. It is built                         |
| `../design.md`                         | The look of the old landing page (April 2026). The public pages were rebuilt since |

`design/refs/` holds the reference screenshots `DESIGN.md` points at. It is on Aidan's
machine only and is not in git.
