"""Generates synthetic receipt PNGs and expected.json files under evals/cases.

Run with any Python that has Pillow:  python evals/scripts/make_fixtures.py
"""

import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CASES_DIR = Path(__file__).resolve().parent.parent / "cases"
FONT_PATHS = [
    "/System/Library/Fonts/Menlo.ttc",
    "/System/Library/Fonts/Supplemental/Courier New.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
]
HANDWRITING_FONT_PATHS = [
    "/System/Library/Fonts/Supplemental/Bradley Hand Bold.ttf",
    "/System/Library/Fonts/Noteworthy.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
]
INK = (24, 40, 120)
WIDTH = 560
MARGIN = 28
CENTS = Decimal("0.01")


def load_font(size, paths=FONT_PATHS):
    for path in paths:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def money(value):
    return str(value.quantize(CENTS, rounding=ROUND_HALF_UP))


CASES = [
    {
        "name": "blue_door_cafe",
        "merchant": "BLUE DOOR CAFE",
        "address": ["214 Maple Street", "Portland, OR 97205"],
        "printed_date": "03/14/2026  08:42 AM",
        "iso_date": "2026-03-14",
        "items": [("Latte", 2, "4.50"), ("Croissant", 1, "4.00"), ("Egg Sandwich", 1, "8.75")],
        "tax_rate": "0.085",
        "tip": "3.00",
        "card": "4242",
        "category": "meals",
        "kinds": {"Latte": "coffee_tea", "Croissant": "dessert_bakery", "Egg Sandwich": "breakfast"},
        "currency": "USD",
        "show_qty": True,
    },
    {
        "name": "hartley_hardware",
        "merchant": "Hartley Hardware & Supply",
        "address": ["88 Industrial Way", "Tacoma, WA 98402"],
        "printed_date": "2026-02-09",
        "iso_date": "2026-02-09",
        "items": [
            ("2x4 Stud 8ft", 12, "3.98"),
            ("Deck Screws 5lb", 2, "27.49"),
            ("Work Gloves", 1, "14.99"),
            ("Utility Knife", 1, "9.49"),
        ],
        "tax_rate": "0.102",
        "tip": None,
        "card": "0087",
        "category": "supplies",
        "kinds": {"2x4 Stud 8ft": "tools_materials", "Deck Screws 5lb": "tools_materials", "Work Gloves": "tools_materials", "Utility Knife": "tools_materials"},
        "currency": "USD",
        "show_qty": True,
    },
    {
        "name": "pacific_fuel_stop",
        "merchant": "PACIFIC FUEL STOP",
        "address": ["Hwy 99 & Exit 14"],
        "printed_date": "11/03/2026 17:05",
        "iso_date": "2026-11-03",
        "items": [("Regular Unleaded 14.2 gal", 1, "52.30")],
        "printed_quantities": {"Regular Unleaded 14.2 gal": 14.2},
        "tax_rate": "0",
        "tip": None,
        "card": "1881",
        "category": "vehicle",
        "kinds": {"Regular Unleaded 14.2 gal": "fuel"},
        "currency": "USD",
        "show_qty": False,
    },
    {
        "name": "harbor_inn",
        "merchant": "The Harbor Inn",
        "address": ["1 Wharf Road", "Astoria, OR 97103"],
        "printed_date": "Jul 22, 2026",
        "iso_date": "2026-07-22",
        "items": [("Room 214 - 2 nights", 2, "129.00"), ("Parking", 2, "15.00")],
        "tax_rate": "0.11",
        "tip": None,
        "card": None,
        "category": "lodging",
        "kinds": {"Room 214 - 2 nights": "lodging", "Parking": "travel_transport"},
        "currency": "USD",
        "show_qty": True,
    },
    {
        "name": "cloudbase_hosting",
        "merchant": "Cloudbase Hosting Inc.",
        "address": ["Invoice paid online"],
        "printed_date": "05/01/2026",
        "iso_date": "2026-05-01",
        "items": [("Pro plan (monthly)", 1, "24.00"), ("Extra bandwidth 100GB", 1, "6.00")],
        "tax_rate": "0",
        "tip": None,
        "card": "9005",
        "category": "software",
        "kinds": {"Pro plan (monthly)": "software_service", "Extra bandwidth 100GB": "software_service"},
        "currency": "USD",
        "show_qty": False,
    },
    {
        "name": "green_valley_market",
        "merchant": "GREEN VALLEY MARKET",
        "address": ["88 Orchard Road", "Boise, ID 83702"],
        "printed_date": "08/23/2026  05:17 PM",
        "iso_date": "2026-08-23",
        "items": [
            ("BANANAS ORG", 1, "2.14"),
            ("AVOCADO HASS", 1, "1.79"),
            ("ROMA TOMATOES", 1, "3.42"),
            ("YELLOW ONIONS 3LB", 1, "3.99"),
            ("BABY SPINACH", 1, "4.49"),
            ("LIMES", 1, "1.50"),
            ("GARLIC HEAD", 1, "0.89"),
            ("GALA APPLES", 1, "5.27"),
            ("CHICKEN THIGH BONELESS", 1, "9.84"),
            ("GROUND BEEF 85/15", 1, "7.63"),
            ("ATLANTIC SALMON FILLET", 1, "13.20"),
            ("DELI TURKEY SLICED", 1, "6.75"),
            ("WHOLE MILK GAL", 1, "4.19"),
            ("EGGS LARGE 12CT", 1, "3.89"),
            ("CHEDDAR SHARP BLOCK", 1, "4.50"),
            ("GREEK YOGURT PLAIN", 1, "5.29"),
            ("BUTTER UNSALTED", 1, "4.99"),
            ("SPAGHETTI 16OZ", 1, "1.69"),
            ("MARINARA SAUCE", 1, "3.29"),
            ("OLIVE OIL EV 1L", 1, "11.49"),
            ("BLACK BEANS CAN", 1, "1.19"),
            ("BASMATI RICE 5LB", 1, "8.99"),
            ("PEANUT BUTTER", 1, "3.79"),
            ("SOURDOUGH LOAF", 1, "4.25"),
            ("FROZEN PEAS", 1, "2.19"),
            ("KETTLE CHIPS SEA SALT", 1, "3.49"),
            ("GRANOLA BARS 6CT", 1, "4.79"),
            ("DARK CHOCOLATE 70%", 1, "3.29"),
            ("TRAIL MIX", 1, "6.49"),
            ("COLD BREW COFFEE", 1, "4.99"),
            ("GREEN TEA BAGS 20CT", 1, "3.59"),
            ("SPARKLING WATER 12PK", 1, "5.99"),
            ("ORANGE JUICE 52OZ", 1, "4.29"),
            ("COLA 12PK", 1, "7.49"),
            ("IPA SIX PACK", 1, "10.99"),
            ("PAPER TOWELS 6RL", 1, "9.99"),
            ("DISH SOAP", 1, "3.79"),
            ("TRASH BAGS 30CT", 1, "6.49"),
            ("TOOTHPASTE", 1, "4.29"),
            ("DEODORANT", 1, "5.99"),
        ],
        "tax_rate": "0",
        "tip": None,
        "card": "5521",
        "category": "supplies",
        "kinds": {
            "BANANAS ORG": "produce",
            "AVOCADO HASS": "produce",
            "ROMA TOMATOES": "produce",
            "YELLOW ONIONS 3LB": "produce",
            "BABY SPINACH": "produce",
            "LIMES": "produce",
            "GARLIC HEAD": "produce",
            "GALA APPLES": "produce",
            "CHICKEN THIGH BONELESS": "meat_seafood",
            "GROUND BEEF 85/15": "meat_seafood",
            "ATLANTIC SALMON FILLET": "meat_seafood",
            "DELI TURKEY SLICED": "meat_seafood",
            "WHOLE MILK GAL": "dairy_eggs",
            "EGGS LARGE 12CT": "dairy_eggs",
            "CHEDDAR SHARP BLOCK": "dairy_eggs",
            "GREEK YOGURT PLAIN": "dairy_eggs",
            "BUTTER UNSALTED": "dairy_eggs",
            "SPAGHETTI 16OZ": "pantry",
            "MARINARA SAUCE": "pantry",
            "OLIVE OIL EV 1L": "pantry",
            "BLACK BEANS CAN": "pantry",
            "BASMATI RICE 5LB": "pantry",
            "PEANUT BUTTER": "pantry",
            "SOURDOUGH LOAF": "pantry",
            "FROZEN PEAS": "pantry",
            "KETTLE CHIPS SEA SALT": "snack",
            "GRANOLA BARS 6CT": "snack",
            "DARK CHOCOLATE 70%": "snack",
            "TRAIL MIX": "snack",
            "COLD BREW COFFEE": "coffee_tea",
            "GREEN TEA BAGS 20CT": "coffee_tea",
            "SPARKLING WATER 12PK": "soft_drinks",
            "ORANGE JUICE 52OZ": "soft_drinks",
            "COLA 12PK": "soft_drinks",
            "IPA SIX PACK": "alcohol",
            "PAPER TOWELS 6RL": "household",
            "DISH SOAP": "household",
            "TRASH BAGS 30CT": "household",
            "TOOTHPASTE": "personal_care",
            "DEODORANT": "personal_care",
        },
        "currency": "USD",
        "show_qty": False,
    },
    {
        "name": "copper_kettle_bistro",
        "merchant": "COPPER KETTLE BISTRO",
        "address": ["410 Alder Street", "Portland, OR 97204"],
        "printed_date": "09/18/2026  08:12 PM",
        "iso_date": "2026-09-18",
        "items": [
            ("Steak Frites", 1, "34.00"),
            ("Grilled Salmon", 1, "29.00"),
            ("Caesar Salad", 1, "13.00"),
            ("Glass Pinot Noir", 2, "9.00"),
        ],
        "tax_rate": "0.0875",
        "tip": None,
        "tip_table": [18, 20, 22],
        "tip_choice": {"checked": 20},
        "card": "3317",
        "category": "meals",
        "kinds": {
            "Steak Frites": "main_dish",
            "Grilled Salmon": "main_dish",
            "Caesar Salad": "side_appetizer",
            "Glass Pinot Noir": "alcohol",
        },
        "currency": "USD",
        "show_qty": True,
    },
    {
        "name": "lantern_noodle_house",
        "merchant": "LANTERN NOODLE HOUSE",
        "address": ["77 King Street", "Seattle, WA 98104"],
        "printed_date": "10/02/2026  12:47 PM",
        "iso_date": "2026-10-02",
        "items": [
            ("Spicy Beef Noodle", 1, "16.50"),
            ("Pork Dumplings", 1, "9.75"),
            ("Jasmine Tea", 2, "3.25"),
        ],
        "tax_rate": "0.09",
        "tip": None,
        "tip_table": [18, 20, 22],
        "tip_choice": {"handwritten": "7.00"},
        "card": "6604",
        "category": "meals",
        "kinds": {
            "Spicy Beef Noodle": "main_dish",
            "Pork Dumplings": "side_appetizer",
            "Jasmine Tea": "coffee_tea",
        },
        "currency": "USD",
        "show_qty": True,
    },
    {
        "name": "saltgrass_grill",
        "merchant": "SALTGRASS GRILL",
        "address": ["2 Pier Avenue", "Newport, OR 97365"],
        "printed_date": "06/27/2026  07:30 PM",
        "iso_date": "2026-06-27",
        "items": [
            ("Fish Tacos", 1, "15.00"),
            ("Bacon Burger", 1, "17.50"),
            ("Lemonade", 2, "3.50"),
        ],
        "tax_rate": "0.08",
        "tip": None,
        "tip_table": [18, 20, 22],
        "tip_choice": None,
        "card": "8240",
        "category": "meals",
        "kinds": {
            "Fish Tacos": "main_dish",
            "Bacon Burger": "main_dish",
            "Lemonade": "soft_drinks",
        },
        "currency": "USD",
        "show_qty": True,
    },
]


def build(case):
    items = []
    subtotal = Decimal("0")
    for desc, qty, unit in case["items"]:
        amount = Decimal(unit) * qty
        subtotal += amount
        items.append((desc, qty, amount))
    tax = (subtotal * Decimal(case["tax_rate"])).quantize(CENTS, rounding=ROUND_HALF_UP)
    tip = Decimal(case["tip"]) if case["tip"] else None
    choice = case.get("tip_choice") or {}
    if "checked" in choice:
        tip = suggested_tip(subtotal, choice["checked"])
    elif "handwritten" in choice:
        tip = Decimal(choice["handwritten"])
    total = subtotal + tax + (tip or Decimal("0"))
    return items, subtotal, tax, tip, total


def suggested_tip(subtotal, percent):
    return (subtotal * percent / 100).quantize(CENTS, rounding=ROUND_HALF_UP)


def draw_receipt(case, items, subtotal, tax, tip, total):
    body, bold = load_font(20), load_font(26)
    lines = []
    lines.append((case["merchant"], None, bold, 0))
    for row in case["address"]:
        lines.append((row, None, body, 0))
    lines.append((case["printed_date"], None, body, 14))
    for desc, qty, amount in items:
        left = f"{qty} x {desc}" if case["show_qty"] and qty > 1 else desc
        lines.append((left, money(amount), body, 6 if lines[-1][1] else 22))
    lines.append(("SUBTOTAL", money(subtotal), body, 20))
    if tax > 0:
        lines.append(("TAX", money(tax), body, 6))
    if case["tip"] is not None:
        lines.append(("TIP", money(tip), body, 6))
    printed_total = subtotal + tax + (Decimal(case["tip"]) if case["tip"] else Decimal("0"))
    lines.append(("TOTAL", money(printed_total), bold, 14))
    if case["card"]:
        lines.append((f"VISA ************{case['card']}", None, body, 26))
    else:
        lines.append(("PAID IN CASH", None, body, 26))
    tip_rows = {}
    if case.get("tip_table"):
        lines.append(("Suggested Gratuity", None, body, 22))
        for percent in case["tip_table"]:
            option_tip = suggested_tip(subtotal, percent)
            text = f"[ ] {percent}%: (Tip ${money(option_tip)} Total ${money(printed_total + option_tip)})"
            tip_rows[percent] = len(lines)
            lines.append((text, "", body, 6))
        tip_rows["tip"] = len(lines)
        lines.append(("TIP:", "____________", body, 22))
        tip_rows["total"] = len(lines)
        lines.append(("TOTAL:", "____________", body, 14))
        lines.append(("x________________________", None, body, 30))
        lines.append(("CUSTOMER COPY", None, body, 10))
    lines.append(("THANK YOU", None, body, 26))

    height = MARGIN * 2 + sum(f.size + 8 + gap for _, _, f, gap in lines) + 20
    image = Image.new("RGB", (WIDTH, height), "white")
    draw = ImageDraw.Draw(image)
    y = MARGIN
    row_top = []
    for left, right, font, gap in lines:
        y += gap
        row_top.append(y)
        if right is None:
            width = draw.textlength(left, font=font)
            draw.text(((WIDTH - width) / 2, y), left, font=font, fill="black")
        else:
            draw.text((MARGIN, y), left, font=font, fill="black")
            width = draw.textlength(right, font=font)
            draw.text((WIDTH - MARGIN - width, y), right, font=font, fill="black")
        y += font.size + 8

    choice = case.get("tip_choice") or {}
    if "checked" in choice:
        draw_check(draw, MARGIN, row_top[tip_rows[choice["checked"]]], body)
    if "handwritten" in choice:
        pen = load_font(34, HANDWRITING_FONT_PATHS)
        for key, value in (("tip", tip), ("total", total)):
            write_by_hand(image, money(value), row_top[tip_rows[key]], pen)
    return image


def draw_check(draw, x, y, font):
    box = draw.textlength("[ ]", font=font)
    points = [
        (x + box * 0.15, y + font.size * 0.45),
        (x + box * 0.42, y + font.size * 0.95),
        (x + box * 1.05, y - font.size * 0.45),
    ]
    draw.line(points, fill=INK, width=4, joint="curve")


def write_by_hand(image, text, y, font):
    layer = Image.new("RGBA", (220, 60), (0, 0, 0, 0))
    ImageDraw.Draw(layer).text((8, 4), text, font=font, fill=INK + (255,))
    layer = layer.rotate(4, resample=Image.BICUBIC, expand=False)
    image.paste(layer, (WIDTH - MARGIN - 165, int(y) - 22), layer)


def expected(case, items, subtotal, tax, tip, total):
    return {
        "merchant": case["merchant"].title() if case["merchant"].isupper() else case["merchant"],
        "purchased_on": case["iso_date"],
        "currency": case["currency"],
        "subtotal": money(subtotal),
        "tax": money(tax) if tax > 0 else None,
        "tip": money(tip) if tip is not None else None,
        "total": money(total),
        "payment_last4": case["card"],
        "category": case["category"],
        "line_items": [
            {
                "description": desc,
                "quantity": case.get("printed_quantities", {}).get(desc)
                or (qty if case["show_qty"] and qty > 1 else None),
                "amount": money(amount),
                "kind": case["kinds"][desc],
            }
            for desc, qty, amount in items
        ],
    }


def main():
    for case in CASES:
        items, subtotal, tax, tip, total = build(case)
        out = CASES_DIR / case["name"]
        out.mkdir(parents=True, exist_ok=True)
        draw_receipt(case, items, subtotal, tax, tip, total).save(out / "image.png")
        (out / "expected.json").write_text(
            json.dumps(expected(case, items, subtotal, tax, tip, total), indent=2) + "\n"
        )
        print("wrote", out)


if __name__ == "__main__":
    main()
