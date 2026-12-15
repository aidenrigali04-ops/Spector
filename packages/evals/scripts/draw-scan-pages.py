"""Draws typed medical-record pages as 150 DPI grayscale "scans" for the record cost test (record-cost.ts).

Usage: uv run --project services/verify python -I draw-scan-pages.py <out_dir> <count>
Writes scan-<n>.raw (1275x1650, 8-bit gray, row-major) and truth-<n>.txt (the text drawn) for n = 1..count.
Deterministic: the same count gives the same pages.
"""

import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1275, 1650
PROVIDERS = [
    "Riverside Orthopedics",
    "St. Mary's Medical Center",
    "Lakeview Physical Therapy",
    "Northgate Imaging",
]
COMPLAINTS = [
    "lower back pain",
    "neck pain and stiffness",
    "left shoulder pain",
    "headaches",
    "right knee pain",
]
FINDINGS = [
    "Tenderness to palpation over the lumbar paraspinals.",
    "Range of motion limited in flexion and extension.",
    "Strength 5/5 in all extremities. Sensation intact.",
    "Positive straight leg raise on the left at 40 degrees.",
    "No acute distress. Gait antalgic.",
]
PLANS = [
    "Continue physical therapy twice weekly.",
    "Ibuprofen 600 mg three times daily as needed.",
    "Follow up in four weeks.",
    "Referral to pain management for evaluation.",
    "Work restriction: no lifting over 20 pounds.",
]


def page_text(rng: random.Random, n: int) -> list[str]:
    month, day = rng.randint(3, 11), rng.randint(1, 28)
    lines = [
        rng.choice(PROVIDERS),
        f"Progress note    Date of service: {month:02d}/{day:02d}/2026    Page {n}",
        "Patient: Jordan Rivera    DOB: 05/12/1984    MRN: 448" + str(1000 + n),
        "",
        f"Chief complaint: {rng.choice(COMPLAINTS)} following motor vehicle collision on 03/03/2026.",
        f"Pain rated {rng.randint(3, 9)}/10. Reports {rng.choice(['improvement', 'no change', 'worsening'])} since last visit.",
        f"Vitals: BP {rng.randint(110, 140)}/{rng.randint(70, 90)}, HR {rng.randint(60, 95)}, Temp 98.{rng.randint(0, 9)} F.",
        "",
        "Exam:",
    ]
    lines += [f"  {f}" for f in rng.sample(FINDINGS, 3)]
    lines += [
        "",
        "Assessment: "
        + rng.choice(
            [
                "Lumbar strain.",
                "Cervical strain.",
                "Lumbar radiculopathy.",
                "Post-traumatic headache.",
            ]
        ),
        "",
        "Plan:",
    ]
    lines += [f"  {p}" for p in rng.sample(PLANS, 3)]
    lines += [
        "",
        f"Electronically signed by {rng.choice(['A. Patel, MD', 'L. Chen, DO', 'M. Okafor, PT', 'R. Silva, MD'])}",
    ]
    return lines


def main() -> None:
    out, count = Path(sys.argv[1]), int(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    font = ImageFont.load_default(size=26)
    for n in range(1, count + 1):
        rng = random.Random(n)
        lines = page_text(rng, n)
        img = Image.new("L", (W, H), 238)
        draw = ImageDraw.Draw(img)
        y = 110
        for line in lines:
            draw.text((110, y), line, fill=30, font=font)
            y += 40
        # A scanner's look: a slight turn, softening and speckle.
        img = img.rotate(rng.uniform(-0.8, 0.8), fillcolor=238).filter(
            ImageFilter.GaussianBlur(0.6)
        )
        px = img.load()
        for _ in range(4000):
            px[rng.randrange(W), rng.randrange(H)] = rng.randint(120, 200)
        (out / f"scan-{n}.raw").write_bytes(img.tobytes())
        (out / f"truth-{n}.txt").write_text("\n".join(lines))


if __name__ == "__main__":
    main()
