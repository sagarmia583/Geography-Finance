# Voucher proofreading: templates 11–20

Reviewed every printed label in native templates 11, 12, 13, 14, 16, 17, 18, 19 and 20, including their second native copies. Shared source pages 10, 15 and 28 inherit the same corrected content.

## Implemented

- Updated 124 printed label defaults in `scripts/voucher-reference-11-20.json`; the full map now contains 137 existing stable keys. This count includes punctuation and text spacing changes as well as spelling corrections.
- Restaurant vocabulary: রেস্তোরাঁ, খাদ্যসামগ্রী, সবজি, ডাল, মুরগি, মোসাল্লাম, বিরিয়ানি, খিচুড়ি, শাহি, পরোটা, পুরি and বোরহানি. Slash-separated food items now use one space on each side.
- General business language: দেশি-বিদেশি, কাচ, অ্যালুমিনিয়াম, গাড়ির, পাইকারি, বিক্রীত, ফেরতযোগ্য, স্টেশনারি (generic descriptors), পেস্ট, নম্বর and ল্যামিনেটিং.
- English: Stationery, Prop., consistent Kumar capitalization, Qty., Unit Price, Taka in words, Bill No., and a grammatical complete warranty condition.
- Names and contacts were retained. The second Chefat native header/menu/signature now agrees with its independently verified first copy rather than retaining older digit transpositions and unrelated menu labels.
- Colon spacing and generic phone labels now consistently use no preceding space and one following space; contact numbers themselves remain unchanged apart from that verified Chefat duplicate restoration.
- The two Sotota signature bands now use separate spans and CSS flex positioning, preserving their single editable key and opposite-end alignment without artificial whitespace.
- The inserted page 20 no-return note now reads `বি. দ্র.: বিক্রীত মাল ফেরত নেওয়া হয় না।`.

## Validation

- All 137 JSON keys exist in the generated keyed native templates.
- `node --check scripts/voucher-reference-11-20.mjs` passed.
- Full regeneration, loaded-Kalpurush geometry review and browser verification are coordinated by the root agent after all ranges are merged.

## Deliberately unresolved compressed-source tokens

- Page 11 fish name `বাইয়েম` is ambiguous in the low-resolution original; no inferred fish name was substituted.
- Page 12 product token `সেলোলাইট`, page 13 food token `তন্দুল`, and page 20 products `এমাইল` / `অ্যালুনেট` retain their source readings because identifying a different product or dish would require guessing.
- Page 18's second mobile number was already omitted as unreadable rather than fabricated; the first verified mobile remains unchanged.
- The shop names retain their established `স্টেশনারী`, `এন্ড` and `রেস্টুরেন্ট` branding per the root agent's direction; generic descriptors use modern standard spelling.
