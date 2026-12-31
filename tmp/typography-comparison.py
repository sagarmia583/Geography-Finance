"""Prepare same-width upright comparisons from the real Studio renders."""

import argparse
import base64
import html
import io
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "tmp" / "voucher-comparison"
REFS = json.loads((ROOT / "public/voucher-assets/manifest.json").read_text("utf-8"))["templates"]
PAGES = json.loads((ROOT / "public/voucher-native-pages.json").read_text("utf-8"))["pages"]
SCALE = Image.Resampling.LANCZOS


def scaled(image, width):
    return image.resize((width, round(image.height * width / image.width)), SCALE)


def pdf_page(page):
    return Image.open(WORK / "pdf" / f"{page:02}.png").convert("RGB")


def reference(page):
    if page == 31:
        return ImageOps.exif_transpose(Image.open(ROOT / "tmp/islam-computers-source.jpg")).convert("RGB")
    record = REFS[page - 1]
    source = pdf_page(page)
    crop = record["crop"]
    rx = source.width / record["referencePixels"]["width"]
    ry = source.height / record["referencePixels"]["height"]
    box = (crop["x"] * rx, crop["y"] * ry, (crop["x"] + crop["width"]) * rx, (crop["y"] + crop["height"]) * ry)
    return source.crop(tuple(round(v) for v in box)).rotate(PAGES[page - 1]["copies"][0]["rotation"], expand=True)


def studio(page, phase, full=False):
    folder = WORK / phase
    data = json.loads((folder / f"{page:02}.json").read_text("utf-8"))
    capture = Image.open(folder / f"{page:02}-ui.png").convert("RGB")
    ratio = capture.width / data["viewport"]["w"]
    artwork = data["artworks"][0]
    box = data["bounds"] if full else artwork["bounds"]
    cut = tuple(round(v * ratio) for v in (box["x"], box["y"], box["x"] + box["w"], box["y"] + box["h"]))
    if cut[0] < 0 or cut[1] < 0 or cut[2] > capture.width or cut[3] > capture.height:
        raise ValueError(f"Page {page}: screenshot does not contain {cut} within {capture.size}")
    result = capture.crop(cut)
    if full:
        return result
    a, b, *_ = map(float, artwork["transform"].removeprefix("matrix(").removesuffix(")").split(","))
    rotation = round(math.degrees(math.atan2(b, a)) / 90) * 90
    return result.rotate(rotation, expand=True)


def contact(phase, pages, width, header=None):
    pairs = []
    for page in pages:
        panels = [scaled(reference(page), width), scaled(studio(page, phase), width)]
        if header:
            panels = [img.crop((0, 0, width, min(img.height, header))) for img in panels]
        pair = Image.new("RGB", (width * 2 + 20, max(p.height for p in panels) + 30), "#e9eef3")
        draw = ImageDraw.Draw(pair)
        draw.text((5, 8), f"{page:02} · SOURCE", fill="#1b2c38")
        draw.text((width + 15, 8), "STUDIO", fill="#1b2c38")
        pair.paste(panels[0], (5, 27))
        pair.paste(panels[1], (width + 15, 27))
        pairs.append(pair)
    return pairs


def jpeg(image):
    data = io.BytesIO()
    image.save(data, "JPEG", quality=93, subsampling=0, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(data.getvalue()).decode("ascii")


def report(out, phase, names):
    options = []
    cards = []
    for page, name in enumerate(names, 1):
        title = html.escape(f"{page:02} · {name}")
        options.append(f'<option value="{page}">{title}</option>')
        orig, current = scaled(reference(page), 560), scaled(studio(page, phase), 560)
        a4 = ""
        if page <= 30:
            a4 = f'''<details><summary>পূর্ণ A4 ও সব কপি</summary><div class="pairs">
                <figure><figcaption>মূল PDF পৃষ্ঠা</figcaption><img loading="lazy" src="{jpeg(scaled(pdf_page(page), 720))}" alt="মূল A4 পৃষ্ঠা"></figure>
                <figure><figcaption>স্টুডিও A4, bleed ও কাটার মার্কসহ</figcaption><img loading="lazy" src="{jpeg(scaled(studio(page, phase, full=True), 720))}" alt="স্টুডিও A4 প্রিভিউ"></figure>
              </div></details>'''
        note = '<p class="note">দ্বিতীয় ফোন নম্বর ০১৭৩১-৮০৯৬৫৬ ব্যবহারকারীর দেওয়া। প্রথম নম্বরের শেষের অঙ্ক স্ক্যানে অস্পষ্ট থাকায় স্টুডিওতে আগে থাকা নম্বরটি রাখা হয়েছে।</p>' if page == 18 else ''
        cards.append(f'''<article data-page="{page}" hidden><h2>{title}</h2>{note}<div class="pairs">
          <figure><figcaption>{'মূল ছবি' if page == 31 else 'মূল PDF'}</figcaption><img loading="lazy" src="{jpeg(orig)}" alt="মূল ভাউচার"></figure>
          <figure><figcaption>সংশোধিত স্টুডিও</figcaption><img loading="lazy" src="{jpeg(current)}" alt="সম্পাদনাযোগ্য ভাউচারের প্রিভিউ"></figure>
        </div>{a4}</article>''')
    font = base64.b64encode((ROOT / "public/fonts/kalpurush.woff2").read_bytes()).decode("ascii")
    template = '''<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>ভাউচারের পাশাপাশি তুলনা</title><style>
    @font-face{font-family:Kalpurush;src:url(data:font/woff2;base64,FONT)}
    *{box-sizing:border-box}body{margin:0;background:#eaf0f5;color:#172b38;font:17px/1.5 Kalpurush,Arial,sans-serif}
    header{padding:20px max(20px,4vw) 12px;background:white}h1{font-size:29px;margin:0 0 6px}p{margin:0 0 7px;max-width:1100px}
    nav{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:9px max(20px,4vw);background:#e1eaf0;border-block:1px solid #c6d5df}
    button,select{font:inherit;color:inherit;background:white;border:1px solid #a2b8c8;padding:5px 8px;border-radius:5px}button,summary{cursor:pointer}select{max-width:76vw}button:disabled{opacity:.55}
    main{padding:10px max(14px,3vw) 22px}h2{margin:4px 0 10px}.pairs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:14px;max-width:1220px}
    figure{margin:0;background:white;border:1px solid #b5c7d4}figcaption{padding:7px 12px;background:#f6f9fb;border-bottom:1px solid #c6d5df;font-weight:bold}img{display:block;width:100%;height:auto}
    details{margin:12px 0}summary{margin-bottom:8px;font-weight:bold}.note{padding:8px 12px;background:#fff8e7;border-left:3px solid #bd8733}
    </style></head><body><header><h1>৩১টি ভাউচার পাশাপাশি</h1><p>বামে উৎস, ডানে স্টুডিওর বর্তমান রেন্ডার। তুলনার জন্য প্রথম কপি সোজা করে একই চওড়ায় দেখানো হয়েছে। উচ্চতার অনুপাত বজায় আছে।</p><p>PDF স্ক্যানের মূল টাইপফেসের বদলে সম্পাদনাযোগ্য বাংলা অক্ষর ব্যবহার করায় কিছু অক্ষরের আকৃতি ও স্ক্যানের ছাপ আলাদা। আগে বাদ দেওয়া ছাপা সিরিয়াল ও বহির্বর্ডার ফেরত আনা হয়নি।</p></header>
    <nav><button id="prev" type="button">← আগের</button><select id="page" aria-label="ভাউচার">OPTIONS</select><button id="next" type="button">পরের →</button></nav><main>CARDS</main>
    <script>const page=document.querySelector('#page');const prev=document.querySelector('#prev');const next=document.querySelector('#next');function show(n){n=Math.min(page.options.length,Math.max(1,Number(n)||1));page.value=n;for(const el of document.querySelectorAll('article'))el.hidden=Number(el.dataset.page)!==n;prev.disabled=n===1;next.disabled=n===page.options.length;history.replaceState(null,'','#'+n);window.scrollTo(0,0)}page.onchange=()=>show(page.value);prev.onclick=()=>show(Number(page.value)-1);next.onclick=()=>show(Number(page.value)+1);show(location.hash.slice(1)||5);</script></body></html>'''
    out.write_text(template.replace("FONT", font).replace("OPTIONS", "".join(options)).replace("CARDS", "".join(cards)), "utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("phase")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--pages", type=int, nargs="+")
    parser.add_argument("--width", type=int, default=235)
    parser.add_argument("--header", type=int)
    args = parser.parse_args()
    if args.report:
        report(args.report, args.phase, [r["name"] for r in REFS] + ["ইসলাম কম্পিউটার্স"])
    else:
        for page, pair in zip(args.pages, contact(args.phase, args.pages, args.width, args.header)):
            pair.save(WORK / args.phase / f"{page:02}-pair.png")
