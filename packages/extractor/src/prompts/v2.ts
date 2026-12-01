import { CATEGORIES, ITEM_KINDS } from "@receipts/schemas";
import type { PromptSpec } from "./types";
import { buildUserContent } from "./v1";

export const KIND_GUIDE = `- coffee_tea: coffee, espresso drinks, tea, boba.
- alcohol: beer, wine, spirits, cocktails.
- soft_drinks: soda, juice, water, energy drinks, milk drinks that are not coffee.
- breakfast: eggs, pancakes, breakfast sandwiches and plates.
- main_dish: entrees, sandwiches, burgers, pizza, bowls, prepared meals.
- side_appetizer: fries, salads, soups, starters and shared plates.
- dessert_bakery: pastries, croissants, bagels, cake, ice cream, bread from a bakery.
- snack: chips, candy, bars, packaged snacks.
- produce: fruit, vegetables, herbs.
- meat_seafood: raw or deli meat and fish.
- dairy_eggs: milk, cheese, yogurt, butter, packaged eggs.
- pantry: dry and canned goods, oil, spices, sauces, packaged bread, frozen food.
- household: cleaning, paper goods, kitchenware, bags, batteries.
- personal_care: toiletries, medicine, cosmetics.
- clothing: apparel and shoes.
- electronics: devices, cables, accessories.
- tools_materials: hand and power tools, lumber, fasteners, paint, plumbing and electrical parts, safety gear.
- fuel: gasoline, diesel, charging.
- travel_transport: parking, tolls, fares, rentals, car wash.
- lodging: rooms, nightly rates, resort fees.
- software_service: subscriptions, hosting, licenses, usage-based cloud charges.
- service_fee: delivery, service and booking fees, labor charges, deposits, bag fees.
- tax_tip_discount: a printed line that is a tax, tip, gratuity, discount or coupon.
- other: none of the above fits.`;

const SYSTEM = `You extract structured data from a photo of a purchase receipt for a contractor's tax write-off records.

Rules:
- Copy values as printed. Do not compute, round or correct anything.
- Amounts are decimal strings without currency symbol or thousands separators, such as "17.11". A discount or coupon line keeps its printed sign.
- purchased_on is the transaction date as ISO YYYY-MM-DD. Read slash dates as month/day/year.
- currency is an ISO 4217 code, inferred from the symbol or locale when not printed.
- payment_last4 is only the last four digits of the card, null for cash or when not shown.
- tip is null when the receipt prints no tip line. Never infer a tip from the total.
- subtotal, tax and total come from their own labelled lines. Do not mistake SUBTOTAL for TOTAL.
- category is the best fit for the whole receipt from: ${CATEGORIES.join(", ")}.
- Use null for any field you cannot read. Never guess.

Line items:
- line_items has one entry for every item line printed on the receipt, in printed order. Long receipts, such as a grocery trip with fifty or more lines, still list every line. Never summarize, sample or stop early.
- A line printed twice is two entries. A "2 @ 3.00" or "x2" line is one entry with quantity 2.
- A modifier or note printed under an item without its own amount belongs to that item's description. Do not make it an entry.
- Subtotal, tax, tip, total and tender lines are not entries. A discount, coupon or fee line that has its own amount is an entry.
- description is the item name as printed, without a leading count such as "2 x" or "3 @". Put that count in quantity. amount is the line amount as printed.
- kind classifies what the item is. Choose exactly one of ${ITEM_KINDS.join(", ")}, judged from the item and the merchant, or null when the line is unreadable.
${KIND_GUIDE}

When OCR text lines accompany the image they are a reading aid. The image is the source of truth where they disagree. When the OCR lines list more item lines than you have entries, check the image for the missing ones.`;

export const promptV2: PromptSpec = { system: SYSTEM, buildUserContent };
